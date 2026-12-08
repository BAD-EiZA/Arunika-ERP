import { z } from "zod";
import { forbidden, validationError } from "@/lib/errors";
import { requirePermission } from "@/lib/auth";

const amountInput = z.union([z.number(), z.string().trim().min(1)]);
const optionsSchema = z.object({
  bpjsRate: amountInput.optional(),
  taxRate: amountInput.optional(),
  employeeOverrides: z.array(z.object({
    employeeId: z.string().min(1),
    allowances: amountInput.optional(),
    overtime: amountInput.optional(),
    deductions: amountInput.optional(),
    bpjsAmount: amountInput.optional(),
    taxAmount: amountInput.optional(),
  }).strict()).optional(),
});
import { withApiHandler, jsonError } from "@/lib/api-route";
import { hasPermission } from "@/lib/permissions";
import { exportPayrollBankCsv, getPayrollPayslip } from "@/server/services/payroll";
import { prisma } from "@/lib/db";
import {
  approvePayrollRun,
  adjustPayrollRun,
  postPayrollRun,
  preparePayrollRun,
  reviewPayrollRun,
} from "@/server/services/payroll";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const runId = url.searchParams.get("runId");
  const employeeId = url.searchParams.get("employeeId");
  const format = url.searchParams.get("format");
  if (runId && format === "csv") {
    try {
      const ctx = await requirePermission("payroll:post");
      if (!hasPermission(ctx.permissions, "employee_sensitive:view")) throw forbidden("Akses data sensitif karyawan ditolak");
      const csv = await exportPayrollBankCsv(ctx.companyId, runId);
      return new Response(csv, {
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="payroll-${runId}.csv"`,
          "cache-control": "no-store",
        },
      });
    } catch (error) {
      return jsonError(error);
    }
  }
  if (runId && employeeId) {
    return withApiHandler(async () => {
      const ctx = await requirePermission(["payslip:view_all", "payroll:view"]);
      return { payslip: await getPayrollPayslip(ctx.companyId, runId, employeeId) };
    });
  }
  return withApiHandler(async () => {
    const ctx = await requirePermission("payroll:view");
    const runs = await prisma.payrollRun.findMany({
      where: { companyId: ctx.companyId },
      include: { lines: { include: { employee: true } } },
      orderBy: { createdAt: "desc" },
      take: 20,
    });
    return {
      runs: runs.map((r) => ({
        id: r.id,
        number: r.number,
        status: r.status,
        periodStart: r.periodStart.toISOString(),
        periodEnd: r.periodEnd.toISOString(),
        totalGross: r.totalGross.toString(),
        totalDeduction: r.totalDeduction.toString(),
        totalNet: r.totalNet.toString(),
        lines: hasPermission(ctx.permissions, "payslip:view_all") ? r.lines.map((l) => ({
          id: l.id,
          employeeId: l.employeeId,
          employeeName: l.employee.name,
          allowances: l.allowances.toString(),
          overtime: l.overtime.toString(),
          deductions: l.deductions.toString(),
          baseSalary: l.baseSalary.toString(),
          grossPay: l.grossPay.toString(),
          netPay: l.netPay.toString(),
          taxAmount: l.taxAmount.toString(),
          bpjsAmount: l.bpjsAmount.toString(),
        })) : [],
      })),
    };
  });
}

export async function POST(req: Request) {
  return withApiHandler(async () => {
    const body = (await req.json()) as {
      action?: "prepare" | "review" | "adjust" | "approve" | "post";
      id?: string;
      lineId?: string;
      periodStart?: string;
      periodEnd?: string;
    };

    if (body.action === "review") {
      const ctx = await requirePermission("payroll:approve");
      const run = await reviewPayrollRun(ctx.companyId, String(body.id ?? ""));
      return { payrollRun: { id: run.id, status: run.status } };
    }

    if (body.action === "adjust") {
      const ctx = await requirePermission("payroll:prepare");
      const payload = body as Record<string, unknown>;
      const result = await adjustPayrollRun({
        companyId: ctx.companyId,
        id: String(body.id ?? ""),
        lineId: String(body.lineId ?? ""),
        allowances: payload.allowances as number | string | undefined,
        overtime: payload.overtime as number | string | undefined,
        deductions: payload.deductions as number | string | undefined,
        bpjsAmount: payload.bpjsAmount as number | string | undefined,
        taxAmount: payload.taxAmount as number | string | undefined,
      });
      return { payrollRun: { id: result.run.id, status: result.run.status, totalNet: result.run.totalNet.toString() } };
    }

    if (body.action === "approve") {
      const ctx = await requirePermission("payroll:approve");
      const run = await approvePayrollRun(ctx.companyId, String(body.id ?? ""));
      return { payrollRun: { id: run.id, status: run.status } };
    }

    if (body.action === "post") {
      const ctx = await requirePermission("payroll:post");
      const run = await postPayrollRun({
        companyId: ctx.companyId,
        userId: ctx.user.id,
        id: String(body.id ?? ""),
      });
      return { payrollRun: { id: run.id, status: run.status } };
    }

    const ctx = await requirePermission("payroll:prepare");
    const start = new Date(body.periodStart || Date.now());
    const end = new Date(body.periodEnd || Date.now());
    const options = optionsSchema.safeParse(body);
    if (!options.success) throw validationError("Input payroll tidak valid");
    const run = await preparePayrollRun({
      companyId: ctx.companyId,
      userId: ctx.user.id,
      periodStart: start,
      periodEnd: end,
      employeeOverrides: options.data.employeeOverrides,
      bpjsRate: options.data.bpjsRate,
      taxRate: options.data.taxRate,
    });
    return {
      payrollRun: {
        id: run.id,
        number: run.number,
        status: run.status,
        totalNet: run.totalNet.toString(),
      },
    };
  });
}
