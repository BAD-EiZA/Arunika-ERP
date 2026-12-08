import { prisma } from "@/lib/db";
import { nextDocumentNumber } from "@/lib/document-number";
import { conflict, notFound, validationError } from "@/lib/errors";
import { money, sumMoney, toPrismaMoney } from "@/lib/money";
import { postFromRule } from "@/server/services/accounting";

/** Zero defaults, not statutory assessments; configure flat rates per run. ponytail: PPh 21 TER/PTKP
 *  need statutory brackets + employee tax status — add a dedicated tax module
 *  when required; until then use explicit amounts or per-run rates here. */
const DEFAULT_BPJS_RATE = 0;
const DEFAULT_TAX_RATE = 0;

type AmountInput = number | string;
export type PayrollEmployeeOverride = {
  employeeId: string;
  allowances?: AmountInput;
  overtime?: AmountInput;
  deductions?: AmountInput; // Additional deductions, excluding BPJS and tax.
  bpjsAmount?: AmountInput;
  taxAmount?: AmountInput;
};

function parseAmount(label: string, value: AmountInput | undefined) {
  if (value === undefined) return money(0);
  if ((typeof value !== "string" && typeof value !== "number") || (typeof value === "string" && !value.trim())) throw validationError(`Nilai ${label} tidak valid`);
  try {
    const parsed = money(value);
    if (parsed.isFinite() && parsed.gte(0) && parsed.lt("10000000000000000")) return parsed;
  } catch { /* Invalid decimal. */ }
  throw validationError(`Nilai ${label} tidak valid`);
}

function parseRate(label: string, value: AmountInput | undefined, fallback: number) {
  const rate = parseAmount(label, value ?? fallback);
  if (rate.gt(1)) throw validationError(`${label} harus antara 0 dan 1`);
  return rate;
}

export type PreparePayrollRunInput = {
  companyId: string;
  userId: string;
  periodStart: Date;
  periodEnd: Date;
  /** Per-employee amounts. Fields left out fall back to rate-based calc / 0. */
  employeeOverrides?: PayrollEmployeeOverride[];
  /** Rates as fractions of base salary, e.g. 0.04 = 4%. */
  bpjsRate?: AmountInput;
  taxRate?: AmountInput;
};

export async function preparePayrollRun(input: PreparePayrollRunInput) {
  if (!Number.isFinite(input.periodStart.getTime()) || !Number.isFinite(input.periodEnd.getTime()) || input.periodEnd < input.periodStart) {
    throw validationError("Periode payroll tidak valid");
  }

  const bpjsRate = parseRate("bpjsRate", input.bpjsRate, DEFAULT_BPJS_RATE);
  const taxRate = parseRate("taxRate", input.taxRate, DEFAULT_TAX_RATE);

  const employees = await prisma.employee.findMany({
    where: { companyId: input.companyId, isActive: true },
  });
  if (!employees.length) throw validationError("Tidak ada karyawan aktif");

  const overrides = new Map(
    (input.employeeOverrides ?? []).map((o) => [o.employeeId, o]),
  );
  for (const id of overrides.keys()) {
    if (!employees.some((e) => e.id === id)) {
      throw validationError(`Override untuk karyawan tidak ditemukan: ${id}`);
    }
  }

  return prisma.$transaction(async (tx) => {
    // Lock a row that exists even before the company's first payroll run.
    await tx.$queryRaw`SELECT id FROM "Company" WHERE id = ${input.companyId} FOR NO KEY UPDATE`;
    const overlap = await tx.payrollRun.findFirst({
      where: {
        companyId: input.companyId,
        periodStart: { lte: input.periodEnd },
        periodEnd: { gte: input.periodStart },
        status: { notIn: ["CANCELLED", "VOID", "REJECTED", "REVERSED"] },
      },
      select: { id: true },
    });
    if (overlap) throw conflict("Periode payroll tumpang tindih");
    const number = await nextDocumentNumber(tx, input.companyId, "PAY");
    const lines = employees.map((e) => {
      const base = money(e.baseSalary);
      const o = overrides.get(e.id);
      const allowances = parseAmount("allowances", o?.allowances);
      const overtime = parseAmount("overtime", o?.overtime);
      const extraDeductions = parseAmount("deductions", o?.deductions);
      const bpjs =
        o?.bpjsAmount !== undefined
          ? parseAmount("bpjsAmount", o.bpjsAmount)
          : base.mul(bpjsRate);
      const tax =
        o?.taxAmount !== undefined
          ? parseAmount("taxAmount", o.taxAmount)
          : base.mul(taxRate);
      const deductions = money(toPrismaMoney(bpjs))
        .plus(toPrismaMoney(tax)).plus(toPrismaMoney(extraDeductions));
      const gross = money(toPrismaMoney(base))
        .plus(toPrismaMoney(allowances)).plus(toPrismaMoney(overtime));
      const net = gross.minus(deductions);
      if (net.isNegative()) {
        throw validationError(
          `Total potongan melebihi gaji karyawan: ${e.name ?? e.id}`,
        );
      }
      return {
        employeeId: e.id,
        baseSalary: toPrismaMoney(base),
        allowances: toPrismaMoney(allowances),
        overtime: toPrismaMoney(overtime),
        deductions: toPrismaMoney(deductions),
        taxAmount: toPrismaMoney(tax),
        bpjsAmount: toPrismaMoney(bpjs),
        grossPay: toPrismaMoney(gross),
        netPay: toPrismaMoney(net),
      };
    });

    const totalGross = sumMoney(lines.map((l) => l.grossPay));
    const totalDeduction = sumMoney(lines.map((l) => l.deductions));
    const totalNet = sumMoney(lines.map((l) => l.netPay));

    return tx.payrollRun.create({
      data: {
        companyId: input.companyId,
        number,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        status: "DRAFT",
        totalGross: toPrismaMoney(totalGross),
        totalDeduction: toPrismaMoney(totalDeduction),
        totalNet: toPrismaMoney(totalNet),
        createdById: input.userId,
        lines: { create: lines },
      },
      include: { lines: true },
    });
  }, { isolationLevel: "ReadCommitted" });
}

export async function approvePayrollRun(
  companyId: string,
  id: string,
) {
  const run = await prisma.payrollRun.findFirst({ where: { id, companyId } });
  if (!run) throw notFound("Payroll run tidak ditemukan");
  if (run.status !== "DRAFT" && run.status !== "REVIEW") {
    throw conflict("Payroll harus dalam status draft atau review");
  }
  return prisma.payrollRun.update({
    where: { id },
    data: { status: "APPROVED" },
  });
}

export async function reviewPayrollRun(
  companyId: string,
  id: string,
) {
  const run = await prisma.payrollRun.findFirst({ where: { id, companyId } });
  if (!run) throw notFound("Payroll run tidak ditemukan");
  if (run.status !== "DRAFT") throw conflict("Hanya draft yang bisa direview");
  return prisma.payrollRun.update({
    where: { id },
    data: { status: "REVIEW" },
  });
}

/** Correction of a single line before approval; recomputes line and run totals. */
export async function adjustPayrollRun(input: {
  companyId: string;
  id: string;
  lineId: string;
  allowances?: AmountInput;
  overtime?: AmountInput;
  deductions?: AmountInput;
  bpjsAmount?: AmountInput;
  taxAmount?: AmountInput;
}) {
  return prisma.$transaction(async (tx) => {
    const run = await tx.payrollRun.findFirst({
      where: { id: input.id, companyId: input.companyId },
      include: { lines: true },
    });
    if (!run) throw notFound("Payroll run tidak ditemukan");
    if (run.status !== "DRAFT" && run.status !== "REVIEW") {
      throw conflict("Koreksi hanya sebelum disetujui");
    }
    const line = run.lines.find((l) => l.id === input.lineId);
    if (!line) throw notFound("Baris payroll tidak ditemukan");

    const allowances = parseAmount("allowances", input.allowances ?? line.allowances.toString());
    const overtime = parseAmount("overtime", input.overtime ?? line.overtime.toString());
    const bpjs = parseAmount("bpjsAmount", input.bpjsAmount ?? line.bpjsAmount.toString());
    const tax = parseAmount("taxAmount", input.taxAmount ?? line.taxAmount.toString());
    // deductions input is the extra amount; stored deductions also include tax and BPJS.
    const extraDeductions = input.deductions === undefined
      ? money(line.deductions).minus(line.bpjsAmount).minus(line.taxAmount)
      : parseAmount("deductions", input.deductions);
    const deductions = bpjs.plus(tax).plus(extraDeductions);
    const gross = money(line.baseSalary).plus(allowances).plus(overtime);
    const net = gross.minus(deductions);
    if (net.isNegative()) throw validationError("Total potongan melebihi gaji karyawan");

    const oldGross = money(line.grossPay), oldNet = money(line.netPay);
    const updated = await tx.payrollLine.update({
      where: { id: line.id },
      data: {
        allowances: toPrismaMoney(allowances), overtime: toPrismaMoney(overtime),
        deductions: toPrismaMoney(deductions), taxAmount: toPrismaMoney(tax),
        bpjsAmount: toPrismaMoney(bpjs), grossPay: toPrismaMoney(gross), netPay: toPrismaMoney(net),
      },
    });
    const runUpdate = await tx.payrollRun.update({
      where: { id: run.id },
      data: {
        totalGross: toPrismaMoney(money(run.totalGross).minus(oldGross).plus(gross)),
        totalDeduction: toPrismaMoney(money(run.totalDeduction).minus(line.deductions).plus(deductions)),
        totalNet: toPrismaMoney(money(run.totalNet).minus(oldNet).plus(net)),
      },
    });
    return { line: updated, run: runUpdate };
  });
}

export async function postPayrollRun(input: {
  companyId: string;
  userId: string;
  id: string;
}) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Company" WHERE id = ${input.companyId} FOR NO KEY UPDATE`;
    const run = await tx.payrollRun.findFirst({
      where: { id: input.id, companyId: input.companyId },
      include: { lines: true },
    });
    if (!run) throw notFound("Payroll run tidak ditemukan");
    if (run.status !== "APPROVED") {
      throw conflict("Payroll harus disetujui dulu");
    }
    const overlap = await tx.payrollRun.findFirst({
      where: {
        id: { not: run.id },
        companyId: input.companyId,
        status: { in: ["POSTED", "PAID"] },
        periodStart: { lte: run.periodEnd },
        periodEnd: { gte: run.periodStart },
      },
      select: { id: true },
    });
    if (overlap) throw conflict("Periode payroll tumpang tindih dengan payroll yang sudah diposting");

    await postFromRule(tx, {
      companyId: input.companyId,
      sourceEvent: "payroll.post",
      sourceDocType: "PayrollRun",
      sourceDocId: run.id,
      description: `Payroll ${run.number}`,
      amount: run.totalGross.toString(),
      taxAmount: run.totalDeduction.toString(),
      idempotencyKey: `je:payroll:${run.id}`,
      postedById: input.userId,
    });

    return tx.payrollRun.update({
      where: { id: run.id },
      data: { status: "POSTED", postedAt: new Date() },
    });
  }, { isolationLevel: "ReadCommitted" });
}




/** Only released payroll is visible as a payslip. Self-service needs a stable User↔Employee link. */
export async function getPayrollPayslip(companyId: string, runId: string, employeeId: string) {
  const run = await prisma.payrollRun.findFirst({
    where: { id: runId, companyId, status: "POSTED" },
    select: {
      number: true, periodStart: true, periodEnd: true, status: true,
      lines: {
        where: { employeeId, employee: { companyId } },
        select: { employeeId: true, baseSalary: true, allowances: true, overtime: true,
          deductions: true, taxAmount: true, bpjsAmount: true, grossPay: true, netPay: true },
      },
    },
  });
  if (!run || !run.lines.length) throw notFound("Payslip tidak ditemukan");
  const line = run.lines[0];
  return {
    number: run.number, periodStart: run.periodStart, periodEnd: run.periodEnd,
    employeeId: line.employeeId,
    baseSalary: line.baseSalary.toString(), allowances: line.allowances.toString(),
    overtime: line.overtime.toString(), deductions: line.deductions.toString(),
    taxAmount: line.taxAmount.toString(), bpjsAmount: line.bpjsAmount.toString(),
    grossPay: line.grossPay.toString(), netPay: line.netPay.toString(),
  };
}

// ponytail: Generic UTF-8 CSV is not a bank-specific transfer format; add bank adapters after bank specs exist.
function csvCell(value: string) {
  const safe = /^[\s]*[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export async function exportPayrollBankCsv(companyId: string, runId: string) {
  const run = await prisma.payrollRun.findFirst({
    where: { id: runId, companyId, status: "POSTED" },
    select: {
      number: true, lines: {
        select: { netPay: true, employee: { select: { companyId: true, code: true, name: true, bankAccount: true } } },
      },
    },
  });
  if (!run) throw notFound("Payroll posted tidak ditemukan");
  if (!run.lines.length || run.lines.some((line) =>
    line.employee.companyId !== companyId || !line.employee.bankAccount?.trim() || money(line.netPay).lt(0))) {
    throw validationError("Nomor rekening karyawan tidak lengkap atau data payroll tidak valid");
  }
  return ["payroll_number,employee_code,employee_name,bank_account,net_amount",
    ...run.lines.map((line) => [run.number, line.employee.code, line.employee.name,
      line.employee.bankAccount!, line.netPay.toString()].map(csvCell).join(",")),
  ].join("\r\n") + "\r\n";
}
