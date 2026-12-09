import {
  approveLeaveRequest,
  createEmployee,
  createLeaveRequest,
  recordAttendance,
  updateEmployee,
  deactivateEmployee,
} from "@/server/services/hr";

const prismaMock = {
  employee: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
  attendanceRecord: { upsert: jest.fn(), findFirst: jest.fn() },
  leaveRequest: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
  payrollPolicy: { findFirst: jest.fn() },
  leaveLedger: { findMany: jest.fn(), create: jest.fn() },
  $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn(prismaMock)),
};

jest.mock("@/lib/db", () => ({
  get prisma() {
    return prismaMock;
  },
}));

const leaveInput = {
  companyId: "company-a",
  employeeId: "employee-a",
  leaveType: "ANNUAL",
  startDate: new Date("2026-01-05"),
  endDate: new Date("2026-01-06"),
  days: 2,
};

describe("hr", () => {
  beforeEach(() => jest.clearAllMocks());

  it("requires employee code and name without writing", async () => {
    await expect(createEmployee({ companyId: "company-a", code: " ", name: "Ada" })).rejects.toThrow("Kode dan nama karyawan wajib");
    await expect(createEmployee({ companyId: "company-a", code: "E1", name: " " })).rejects.toThrow("Kode dan nama karyawan wajib");
    expect(prismaMock.employee.create).not.toHaveBeenCalled();
  });

  it("creates a company-scoped employee with normalized fields", async () => {
    prismaMock.employee.create.mockResolvedValue({ id: "employee-a" });
    await expect(createEmployee({ companyId: "company-a", code: " E1 ", name: " Ada ", baseSalary: "125.50" })).resolves.toEqual({ id: "employee-a" });
    expect(prismaMock.employee.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ companyId: "company-a", code: "E1", name: "Ada", baseSalary: "125.50" }),
    });
  });

  it("upserts attendance with company on creation and check-in/out/notes on both paths", async () => {
    const workDate = new Date("2026-01-05");
    const checkIn = new Date("2026-01-05T09:00:00Z");
    const checkOut = new Date("2026-01-05T17:00:00Z");
    prismaMock.attendanceRecord.findFirst.mockResolvedValue(null);
    prismaMock.employee.findFirst.mockResolvedValue({ id: "employee-a", companyId: "company-a" });
    prismaMock.attendanceRecord.upsert.mockResolvedValue({ id: "attendance-a" });
    await expect(recordAttendance({ companyId: "company-a", employeeId: "employee-a", workDate, checkIn, checkOut, notes: "On site" })).resolves.toEqual({ id: "attendance-a" });
    expect(prismaMock.attendanceRecord.upsert).toHaveBeenCalledWith({
      where: { companyId: "company-a", employeeId_workDate: { employeeId: "employee-a", workDate } },
      create: expect.objectContaining({ companyId: "company-a", employeeId: "employee-a", checkIn, checkOut, notes: "On site", status: "PRESENT" }),
      update: { checkIn, checkOut, notes: "On site", status: "PRESENT" },
    });
  });

  it("rejects attendance for unknown employee", async () => {
    prismaMock.employee.findFirst.mockResolvedValue(null);
    await expect(recordAttendance({ companyId: "company-a", employeeId: "ghost", workDate: new Date("2026-01-05") })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(prismaMock.attendanceRecord.upsert).not.toHaveBeenCalled();
  });

  it("correction preserves omitted check-in/out and keeps recorded status", async () => {
    const workDate = new Date("2026-01-05");
    const checkIn = new Date("2026-01-05T08:30:00Z");
    prismaMock.employee.findFirst.mockResolvedValue({ id: "employee-a", companyId: "company-a" });
    prismaMock.attendanceRecord.findFirst.mockResolvedValue({ companyId: "company-a", checkIn, checkOut: null, status: "LATE" });
    prismaMock.attendanceRecord.upsert.mockResolvedValue({ id: "attendance-a" });
    await recordAttendance({ companyId: "company-a", employeeId: "employee-a", workDate, checkOut: new Date("2026-01-05T18:00:00Z") });
    expect(prismaMock.attendanceRecord.upsert).toHaveBeenCalledWith(expect.objectContaining({
      update: { checkIn, checkOut: new Date("2026-01-05T18:00:00Z"), notes: undefined, status: "LATE" },
    }));
  });

  it("rejects check-out before check-in on correction", async () => {
    prismaMock.employee.findFirst.mockResolvedValue({ id: "employee-a", companyId: "company-a" });
    prismaMock.attendanceRecord.findFirst.mockResolvedValue({ companyId: "company-a", checkIn: new Date("2026-01-05T09:00:00Z"), checkOut: null, status: "PRESENT" });
    await expect(recordAttendance({ companyId: "company-a", employeeId: "employee-a", workDate: new Date("2026-01-05"), checkOut: new Date("2026-01-05T08:00:00Z") })).rejects.toMatchObject({ code: "VALIDATION" });
    expect(prismaMock.attendanceRecord.upsert).not.toHaveBeenCalled();
  });

  it("rejects non-positive leave days before writing", async () => {
    for (const days of [0, -1]) {
      await expect(createLeaveRequest({ ...leaveInput, days })).rejects.toThrow(/Hari cuti harus/);
    }
    expect(prismaMock.leaveRequest.create).not.toHaveBeenCalled();
  });

  it.each([
    { startDate: new Date(NaN) },
    { endDate: new Date("2026-01-04") },
    { days: 2.5 },
    { days: 0.001 },
    { days: NaN },
    { days: "not-a-number" },
  ])("rejects invalid leave dates or days before writing: %p", async (override) => {
    await expect(createLeaveRequest({ ...leaveInput, ...override })).rejects.toMatchObject({ code: "VALIDATION" });
    expect(prismaMock.leaveRequest.create).not.toHaveBeenCalled();
  });

  it("accepts a half-day within the requested calendar range", async () => {
    await createLeaveRequest({ ...leaveInput, days: 0.5 });
    expect(prismaMock.leaveRequest.create).toHaveBeenCalledWith({ data: expect.objectContaining({ days: "0.50" }) });
  });

  it("creates a company-scoped pending leave request", async () => {
    prismaMock.leaveRequest.create.mockResolvedValue({ id: "leave-a" });
    await expect(createLeaveRequest({ ...leaveInput, reason: "Holiday" })).resolves.toEqual({ id: "leave-a" });
    expect(prismaMock.leaveRequest.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ companyId: "company-a", employeeId: "employee-a", days: "2.00", status: "PENDING_APPROVAL", reason: "Holiday" }),
    });
  });

  it("does not approve a leave request missing from this company", async () => {
    prismaMock.leaveRequest.findFirst.mockResolvedValue(null);
    await expect(approveLeaveRequest("company-a", "leave-b", "checker")).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(prismaMock.leaveRequest.findFirst).toHaveBeenCalledWith({ where: { id: "leave-b", companyId: "company-a" } });
    expect(prismaMock.leaveRequest.update).not.toHaveBeenCalled();
  });

  it("does not reapprove a non-pending leave request", async () => {
    prismaMock.leaveRequest.findFirst.mockResolvedValue({ id: "leave-a", status: "APPROVED" });
    await expect(approveLeaveRequest("company-a", "leave-a", "checker")).rejects.toMatchObject({ code: "CONFLICT" });
    expect(prismaMock.leaveRequest.updateMany).not.toHaveBeenCalled();
  });

  it("requires a checker before approving leave", async () => {
    await expect(approveLeaveRequest("company-a", "leave-a")).rejects.toThrow("Checker cuti wajib");
    expect(prismaMock.leaveRequest.findFirst).not.toHaveBeenCalled();
  });

  it("approves pending leave after company-scoped lookup", async () => {
    prismaMock.leaveRequest.findFirst.mockResolvedValue({ id: "leave-a", status: "PENDING_APPROVAL", employeeId: "employee-a", leaveType: "ANNUAL", startDate: new Date("2026-01-05"), days: "2" });
    prismaMock.payrollPolicy.findFirst.mockResolvedValue({ config: { leave: { ANNUAL: { allowNegative: false } } } });
    prismaMock.leaveLedger.findMany.mockResolvedValue([{ days: "12" }]);
    prismaMock.leaveRequest.updateMany.mockResolvedValue({ count: 1 });
    await expect(approveLeaveRequest("company-a", "leave-a", "checker")).resolves.toMatchObject({ status: "APPROVED" });
    expect(prismaMock.leaveRequest.findFirst).toHaveBeenCalledWith({ where: { id: "leave-a", companyId: "company-a" } });
    expect(prismaMock.leaveRequest.updateMany).toHaveBeenCalledWith({ where: { id: "leave-a", companyId: "company-a", status: "PENDING_APPROVAL" }, data: { status: "APPROVED", approvedAt: expect.any(Date) } });
    expect(prismaMock.leaveLedger.create).toHaveBeenCalledWith({ data: expect.objectContaining({ days: "-2", sourceKey: "leave:leave-a", createdById: "checker" }) });
  });

  it("does not update an employee from another company", async () => {
    prismaMock.employee.findFirst.mockResolvedValue(null);
    await expect(updateEmployee({ companyId: "company-a", id: "emp-x", name: "Baru" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(prismaMock.employee.update).not.toHaveBeenCalled();
  });

  it("rejects empty name and invalid salary before update", async () => {
    prismaMock.employee.findFirst.mockResolvedValue({ id: "emp-a", joinDate: null });
    await expect(updateEmployee({ companyId: "company-a", id: "emp-a", name: " " })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(updateEmployee({ companyId: "company-a", id: "emp-a", baseSalary: -5 })).rejects.toMatchObject({ code: "VALIDATION" });
    expect(prismaMock.employee.update).not.toHaveBeenCalled();
  });

  it("updates employee fields with normalized salary", async () => {
    prismaMock.employee.findFirst.mockResolvedValue({ id: "emp-a", joinDate: new Date("2025-01-01") });
    prismaMock.employee.update.mockResolvedValue({ id: "emp-a" });
    await expect(updateEmployee({ companyId: "company-a", id: "emp-a", name: " Ada ", baseSalary: "2500", endDate: new Date("2026-06-30") })).resolves.toEqual({ id: "emp-a" });
    expect(prismaMock.employee.update).toHaveBeenCalledWith({
      where: { id: "emp-a", companyId: "company-a" },
      data: expect.objectContaining({ name: "Ada", baseSalary: "2500.00", endDate: new Date("2026-06-30") }),
    });
  });

  it("rejects end date before join date on deactivate", async () => {
    prismaMock.employee.findFirst.mockResolvedValue({ id: "emp-a", joinDate: new Date("2026-01-01"), notes: null });
    await expect(deactivateEmployee({ companyId: "company-a", id: "emp-a", endDate: new Date("2025-12-01") })).rejects.toMatchObject({ code: "VALIDATION" });
    expect(prismaMock.employee.update).not.toHaveBeenCalled();
  });

  it("deactivates with end date and preserved notes", async () => {
    prismaMock.employee.findFirst.mockResolvedValue({ id: "emp-a", joinDate: null, notes: "old" });
    prismaMock.employee.update.mockResolvedValue({ id: "emp-a", isActive: false });
    await expect(deactivateEmployee({ companyId: "company-a", id: "emp-a" })).resolves.toMatchObject({ isActive: false });
    expect(prismaMock.employee.update).toHaveBeenCalledWith({
      where: { id: "emp-a", companyId: "company-a" },
      data: { isActive: false, endDate: expect.any(Date), notes: "old" },
    });
  });
});

