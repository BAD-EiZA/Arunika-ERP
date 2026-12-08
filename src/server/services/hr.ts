import { prisma } from "@/lib/db";
import { conflict, notFound, validationError } from "@/lib/errors";
import { money, qty, toPrismaMoney } from "@/lib/money";

export async function createEmployee(input: {
  companyId: string;
  code: string;
  name: string;
  email?: string;
  phone?: string;
  position?: string;
  baseSalary?: string | number;
  bankAccount?: string;
  joinDate?: Date;
}) {
  if (!input.code.trim() || !input.name.trim()) {
    throw validationError("Kode dan nama karyawan wajib");
  }
  return prisma.employee.create({
    data: {
      companyId: input.companyId,
      code: input.code.trim(),
      name: input.name.trim(),
      email: input.email,
      phone: input.phone,
      position: input.position,
      baseSalary: toPrismaMoney(money(input.baseSalary ?? 0)),
      bankAccount: input.bankAccount,
      joinDate: input.joinDate,
    },
  });
}

export async function updateEmployee(input: {
  companyId: string;
  id: string;
  name?: string;
  email?: string | null;
  phone?: string | null;
  position?: string | null;
  bankAccount?: string | null;
  baseSalary?: string | number;
  endDate?: Date;
  isActive?: boolean;
}) {
  const employee = await prisma.employee.findFirst({ where: { id: input.id, companyId: input.companyId } });
  if (!employee) throw notFound("Karyawan tidak ditemukan");
  if (input.name !== undefined && !input.name.trim()) throw validationError("Nama karyawan wajib");
  if (input.endDate !== undefined && (!Number.isFinite(input.endDate.getTime()) || (employee.joinDate && input.endDate < employee.joinDate))) {
    throw validationError("Tanggal keluar tidak valid");
  }
  if (input.isActive === true && input.endDate !== undefined) throw validationError("Karyawan aktif tidak boleh memiliki tanggal keluar");
  let baseSalary: string | undefined;
  if (input.baseSalary !== undefined) {
    try {
      const amount = money(input.baseSalary);
      if (!amount.isFinite() || amount.lt(0) || amount.gte("10000000000000000")) throw new Error();
      baseSalary = toPrismaMoney(amount);
    } catch { throw validationError("Gaji pokok tidak valid"); }
  }
  return prisma.employee.update({
    where: { id: input.id, companyId: input.companyId },
    data: {
      name: input.name?.trim(), email: input.email, phone: input.phone,
      position: input.position, bankAccount: input.bankAccount, baseSalary,
      isActive: input.isActive, endDate: input.endDate,
    },
  });
}

export async function deactivateEmployee(input: {
  companyId: string;
  id: string;
  endDate?: Date;
  notes?: string;
}) {
  const employee = await prisma.employee.findFirst({ where: { id: input.id, companyId: input.companyId } });
  if (!employee) throw notFound("Karyawan tidak ditemukan");
  const endDate = input.endDate ?? new Date();
  if (!Number.isFinite(endDate.getTime()) || (employee.joinDate && endDate < employee.joinDate)) {
    throw validationError("Tanggal keluar tidak boleh mendahului tanggal masuk");
  }
  return prisma.employee.update({
    where: { id: input.id, companyId: input.companyId },
    data: {
      isActive: false,
      endDate,
      notes: input.notes !== undefined ? input.notes : employee.notes,
    },
  });
}

export async function recordAttendance(input: {
  companyId: string;
  employeeId: string;
  workDate: Date;
  checkIn?: Date;
  checkOut?: Date;
  status?: string;
  notes?: string;
}) {
  if (![input.workDate, input.checkIn, input.checkOut].every((date) => date === undefined || date === null || Number.isFinite(date.getTime()))) {
    throw validationError("Tanggal absensi tidak valid");
  }
  const employee = await prisma.employee.findFirst({ where: { id: input.employeeId, companyId: input.companyId } });
  if (!employee) throw notFound("Karyawan tidak ditemukan");
  const existing = await prisma.attendanceRecord.findFirst({ where: { employeeId: input.employeeId, workDate: input.workDate } });
  if (existing && existing.companyId !== input.companyId) throw notFound("Absensi tidak ditemukan");
  const checkIn = input.checkIn === undefined ? existing?.checkIn : input.checkIn;
  const checkOut = input.checkOut === undefined ? existing?.checkOut : input.checkOut;
  if (checkIn && checkOut && checkOut < checkIn) throw validationError("Jam keluar mendahului jam masuk");
  return prisma.attendanceRecord.upsert({

    where: {
      employeeId_workDate: {
        employeeId: input.employeeId,
        workDate: input.workDate,
      },
    },
    create: {
      companyId: input.companyId,
      employeeId: input.employeeId,
      workDate: input.workDate,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      status: input.status ?? "PRESENT",
      notes: input.notes,
    },
    update: {
      checkIn,
      checkOut,
      status: input.status ?? existing?.status ?? "PRESENT",
      notes: input.notes,
    },
  });
}

export async function createLeaveRequest(input: {
  companyId: string;
  employeeId: string;
  leaveType: string;
  startDate: Date;
  endDate: Date;
  days: string | number;
  reason?: string;
}) {
  const start = input.startDate.getTime();
  const end = input.endDate.getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    throw validationError("Rentang tanggal cuti tidak valid");
  }
  let days;
  try {
    days = qty(input.days);
  } catch {
    throw validationError("Jumlah hari cuti tidak valid");
  }
  if (!days.isFinite() || days.lte(0)) throw validationError("Hari cuti harus > 0");
  const calendarDays = Math.floor(end / 86_400_000) - Math.floor(start / 86_400_000) + 1;
  if (days.decimalPlaces() > 2 || days.gt(calendarDays)) {
    throw validationError("Jumlah hari cuti melebihi rentang tanggal atau memiliki lebih dari dua desimal");
  }
  return prisma.leaveRequest.create({
    data: {
      companyId: input.companyId,
      employeeId: input.employeeId,
      leaveType: input.leaveType,
      startDate: input.startDate,
      endDate: input.endDate,
      days: toPrismaMoney(days),
      status: "PENDING_APPROVAL",
      reason: input.reason,
    },
  });
}

export async function approveLeaveRequest(
  companyId: string,
  id: string,
) {
  const leave = await prisma.leaveRequest.findFirst({
    where: { id, companyId },
  });
  if (!leave) throw notFound("Pengajuan cuti tidak ditemukan");
  if (leave.status !== "PENDING_APPROVAL") {
    throw conflict("Cuti tidak dalam status pending");
  }
  return prisma.leaveRequest.update({
    where: { id },
    data: { status: "APPROVED", approvedAt: new Date() },
  });
}
