import { z } from "zod";
import { validationError } from "@/lib/errors";
import { hasPermission } from "@/lib/permissions";
import { requirePermission } from "@/lib/auth";
import { withApiHandler } from "@/lib/api-route";
import { prisma } from "@/lib/db";
import {
  approveLeaveRequest,
  createEmployee,
  createLeaveRequest,
  deactivateEmployee,
  recordAttendance,
  updateEmployee,
} from "@/server/services/hr";

const updateEmployeeSchema = z.object({
  name: z.string().trim().min(1).optional(),
  email: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  position: z.string().trim().optional(),
  bankAccount: z.string().trim().optional(),
  baseSalary: z.union([z.number(), z.string().trim().min(1)]).optional(),
  endDate: z.string().optional(),
}).strict();

const deactivateSchema = z.object({
  endDate: z.string().optional(),
  notes: z.string().max(1000).optional(),
}).strict();

export const dynamic = "force-dynamic";

export async function GET() {
  return withApiHandler(async () => {
    const ctx = await requirePermission("employee:view");
    const canReadSalary = hasPermission(ctx.permissions, "employee_sensitive:view");
    const [employees, attendance, leaves] = await Promise.all([
      prisma.employee.findMany({
        where: { companyId: ctx.companyId },
        orderBy: { createdAt: "desc" },
      }),
      prisma.attendanceRecord.findMany({
        where: { companyId: ctx.companyId },
        include: { employee: true },
        orderBy: { workDate: "desc" },
        take: 30,
      }),
      prisma.leaveRequest.findMany({
        where: { companyId: ctx.companyId },
        include: { employee: true },
        orderBy: { createdAt: "desc" },
        take: 30,
      }),
    ]);
    return {
      employees: employees.map((e) => ({
        id: e.id,
        code: e.code,
        name: e.name,
        email: e.email,
        position: e.position,
        baseSalary: canReadSalary ? e.baseSalary.toString() : null,
        isActive: e.isActive,
      })),
      attendance: attendance.map((a) => ({
        id: a.id,
        employeeName: a.employee.name,
        workDate: a.workDate.toISOString(),
        status: a.status,
      })),
      leaves: leaves.map((l) => ({
        id: l.id,
        employeeName: l.employee.name,
        leaveType: l.leaveType,
        days: l.days.toString(),
        status: l.status,
        startDate: l.startDate.toISOString(),
        endDate: l.endDate.toISOString(),
      })),
    };
  });
}

export async function POST(req: Request) {
  return withApiHandler(async () => {
    const body = (await req.json()) as {
      action?: "employee" | "update_employee" | "deactivate_employee" | "attendance" | "leave" | "approve_leave";
      id?: string;
      code?: string;
      name?: string;
      email?: string;
      phone?: string;
      position?: string;
      baseSalary?: string | number;
      employeeId?: string;
      workDate?: string;
      checkIn?: string;
      checkOut?: string;
      notes?: string;
      status?: string;
      leaveType?: string;
      startDate?: string;
      endDate?: string;
      days?: string | number;
      reason?: string;
    };

    if (body.action === "attendance") {
      const ctx = await requirePermission("attendance:manage");
      const attendanceSchema = z.object({
        checkIn: z.string().optional(),
        checkOut: z.string().optional(),
        notes: z.string().max(1000).optional(),
      }).strict();
      const parsed = attendanceSchema.safeParse(Object.fromEntries(Object.entries(body).filter(([key]) => !["action", "employeeId", "workDate", "status"].includes(key))));
      if (!parsed.success) throw validationError("Data absensi tidak valid");
      const rec = await recordAttendance({
        companyId: ctx.companyId,
        employeeId: String(body.employeeId ?? ""),
        workDate: new Date(body.workDate || Date.now()),
        checkIn: parsed.data.checkIn ? new Date(parsed.data.checkIn) : undefined,
        checkOut: parsed.data.checkOut ? new Date(parsed.data.checkOut) : undefined,
        status: body.status,
        notes: parsed.data.notes,
      });
      return { attendance: { id: rec.id } };
    }

    if (body.action === "leave") {
      const ctx = await requirePermission("leave:view");
      const leave = await createLeaveRequest({
        companyId: ctx.companyId,
        employeeId: String(body.employeeId ?? ""),
        leaveType: String(body.leaveType ?? "ANNUAL"),
        startDate: new Date(body.startDate || Date.now()),
        endDate: new Date(body.endDate || Date.now()),
        days: body.days ?? 1,
        reason: body.reason,
      });
      return { leave: { id: leave.id, status: leave.status } };
    }

    if (body.action === "approve_leave") {
      const ctx = await requirePermission("leave:approve");
      const leave = await approveLeaveRequest(ctx.companyId, String(body.id ?? ""));
      return { leave: { id: leave.id, status: leave.status } };
    }

    if (body.action === "update_employee") {
      const ctx = await requirePermission("employee:manage");
      const parsed = updateEmployeeSchema.safeParse(Object.fromEntries(Object.entries(body).filter(([key]) => key !== "action" && key !== "id")));
      if (!parsed.success) throw validationError("Data karyawan tidak valid");
      const emp = await updateEmployee({
        companyId: ctx.companyId,
        id: String(body.id ?? ""),
        name: parsed.data.name,
        email: parsed.data.email,
        phone: parsed.data.phone,
        position: parsed.data.position,
        bankAccount: parsed.data.bankAccount,
        baseSalary: parsed.data.baseSalary,
        endDate: parsed.data.endDate ? new Date(parsed.data.endDate) : undefined,
      });
      return { employee: { id: emp.id, isActive: emp.isActive } };
    }

    if (body.action === "deactivate_employee") {
      const ctx = await requirePermission("employee:manage");
      const parsed = deactivateSchema.safeParse(Object.fromEntries(Object.entries(body).filter(([key]) => key !== "action" && key !== "id")));
      if (!parsed.success) throw validationError("Data deaktivasi tidak valid");
      const emp = await deactivateEmployee({
        companyId: ctx.companyId,
        id: String(body.id ?? ""),
        endDate: parsed.data.endDate ? new Date(parsed.data.endDate) : undefined,
        notes: parsed.data.notes,
      });
      return { employee: { id: emp.id, isActive: emp.isActive, endDate: emp.endDate?.toISOString() ?? null } };
    }

    const ctx = await requirePermission("employee:manage");
    const emp = await createEmployee({
      companyId: ctx.companyId,
      code: String(body.code ?? ""),
      name: String(body.name ?? ""),
      email: body.email,
      phone: body.phone,
      position: body.position,
      baseSalary: body.baseSalary,
    });
    return { employee: { id: emp.id, code: emp.code } };
  });
}
