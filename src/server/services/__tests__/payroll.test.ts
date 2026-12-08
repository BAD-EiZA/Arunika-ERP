import { preparePayrollRun, approvePayrollRun, postPayrollRun, reviewPayrollRun, adjustPayrollRun, exportPayrollBankCsv, getPayrollPayslip } from "../payroll";
import { postFromRule } from "../accounting";
const db = {
  employee: { findMany: jest.fn() },
  payrollRun: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
  payrollLine: { update: jest.fn(async ({ data }) => data) },
  $transaction: jest.fn(),
  $queryRaw: jest.fn(),
};
jest.mock("@/lib/db", () => ({ get prisma() { return db; } }));
jest.mock("@/lib/document-number", () => ({ nextDocumentNumber: jest.fn(async () => "PAY/001") }));
jest.mock("../accounting", () => ({ postFromRule: jest.fn(async () => ({ id: "journal" })) }));
const input = { companyId: "c", userId: "u", periodStart: new Date("2026-01-01"), periodEnd: new Date("2026-01-31") };
beforeEach(() => {
  jest.clearAllMocks();
  db.payrollRun.findFirst.mockReset().mockResolvedValue(null);
  db.$transaction.mockImplementation(async (fn) => fn(db));
  db.employee.findMany.mockResolvedValue([{ id: "e", baseSalary: "1000" }]);
  db.payrollRun.create.mockImplementation(async ({ data }) => data);
  db.payrollRun.update.mockImplementation(async ({ data }) => data);
});
test("prepare defaults zero, totals consistent", async () => {
  const run = await preparePayrollRun(input);
  expect(run).toMatchObject({ totalGross: "1000.00", totalDeduction: "0.00", totalNet: "1000.00" });
  expect(db.payrollRun.create.mock.calls[0][0].data.lines.create[0]).toMatchObject({ allowances: "0.00", overtime: "0.00", bpjsAmount: "0.00", taxAmount: "0.00" });
});
test("prepare explicit amounts override rates; deductions are additional", async () => {
  await preparePayrollRun({ ...input, bpjsRate: "0.04", taxRate: 0.05, employeeOverrides: [{ employeeId: "e", allowances: "100", overtime: 50, deductions: 10, bpjsAmount: 20, taxAmount: "30" }] });
  expect(db.payrollRun.create.mock.calls[0][0].data).toMatchObject({ totalGross: "1150.00", totalDeduction: "60.00", totalNet: "1090.00" });
});
test("prepare configured fractional rates", async () => {
  await preparePayrollRun({ ...input, bpjsRate: "0.04", taxRate: 0.05 });
  expect(db.payrollRun.create.mock.calls[0][0].data).toMatchObject({ totalDeduction: "90.00", totalNet: "910.00" });
});
test("rounds components before computing totals", async () => {
  await preparePayrollRun({ ...input, employeeOverrides: [{ employeeId: "e", allowances: "0.005", overtime: "0.005", taxAmount: "0.005", bpjsAmount: "0.005" }] });
  expect(db.payrollRun.create.mock.calls[0][0].data).toMatchObject({ totalGross: "1000.02", totalDeduction: "0.02", totalNet: "1000.00" });
});
test("invalid period", async () => {
  await expect(preparePayrollRun({ ...input, periodEnd: new Date("2025-01-01") })).rejects.toMatchObject({ code: "VALIDATION" });
});
test("prepare blocks an inclusive overlap before creating a run", async () => {
  const existing = { id: "other", periodStart: new Date("2025-12-01"), periodEnd: input.periodStart, status: "DRAFT" };
  db.payrollRun.findFirst.mockImplementationOnce(async ({ where }) => (
    where.companyId === input.companyId && existing.periodStart <= where.periodStart.lte &&
    existing.periodEnd >= where.periodEnd.gte && !where.status.notIn.includes(existing.status) ? existing : null
  ));
  await expect(preparePayrollRun(input)).rejects.toMatchObject({ code: "CONFLICT" });
  expect(db.payrollRun.create).not.toHaveBeenCalled();
});
test.each([
  { companyId: "c", status: "POSTED", periodEnd: new Date("2025-12-31") },
  { companyId: "other", status: "POSTED", periodEnd: input.periodStart },
  { companyId: "c", status: "CANCELLED", periodEnd: input.periodStart },
])("prepare allows runs outside the overlap scope: %j", async (existing) => {
  db.payrollRun.findFirst.mockImplementationOnce(async ({ where }) => (
    where.companyId === existing.companyId && existing.periodEnd >= where.periodEnd.gte &&
    !where.status.notIn.includes(existing.status) ? { id: "prior" } : null
  ));
  await expect(preparePayrollRun(input)).resolves.toMatchObject({ status: "DRAFT" });
});
test("post blocks a legacy overlap with a released run before journaling", async () => {
  db.payrollRun.findFirst.mockResolvedValueOnce({ id: "p", number: "PAY/001", status: "APPROVED", totalGross: "100", totalDeduction: "0", ...input });
  db.payrollRun.findFirst.mockImplementationOnce(async ({ where }) => (
    where.companyId === input.companyId && where.id.not === "p" && where.status.in.includes("POSTED") &&
    where.periodStart.lte === input.periodEnd && where.periodEnd.gte === input.periodStart ? { id: "released" } : null
  ));
  await expect(postPayrollRun({ ...input, id: "p" })).rejects.toMatchObject({ code: "CONFLICT" });
  expect(postFromRule).not.toHaveBeenCalled();
});
test("no active employees", async () => {
  db.employee.findMany.mockResolvedValue([]);
  await expect(preparePayrollRun(input)).rejects.toThrow("Tidak ada karyawan aktif");
});
test.each([-1, "abc", "NaN", "Infinity", ""])("invalid amount %s", async (allowances) => {
  await expect(preparePayrollRun({ ...input, employeeOverrides: [{ employeeId: "e", allowances }] })).rejects.toMatchObject({ code: "VALIDATION" });
});
test("approve not found", async () => {
  db.payrollRun.findFirst.mockResolvedValue(null);
  await expect(approvePayrollRun("c", "p")).rejects.toMatchObject({ code: "NOT_FOUND" });
});
test("approve draft only", async () => {
  db.payrollRun.findFirst.mockResolvedValue({ status: "POSTED" });
  await expect(approvePayrollRun("c", "p")).rejects.toMatchObject({ code: "CONFLICT" });
});
test("approve success from draft", async () => {
  db.payrollRun.findFirst.mockResolvedValue({ status: "DRAFT" });
  await expect(approvePayrollRun("c", "p")).resolves.toMatchObject({ status: "APPROVED" });
});
test("approve success from review", async () => {
  db.payrollRun.findFirst.mockResolvedValue({ status: "REVIEW" });
  await expect(approvePayrollRun("c", "p")).resolves.toMatchObject({ status: "APPROVED" });
});
test("review draft only", async () => {
  db.payrollRun.findFirst.mockResolvedValue({ status: "APPROVED" });
  await expect(reviewPayrollRun("c", "p")).rejects.toMatchObject({ code: "CONFLICT" });
  db.payrollRun.findFirst.mockResolvedValue({ status: "DRAFT" });
  await expect(reviewPayrollRun("c", "p")).resolves.toMatchObject({ status: "REVIEW" });
});
test("adjust rejects missing line and posted run", async () => {
  db.payrollRun.findFirst.mockResolvedValue({ id: "p", status: "POSTED", lines: [] });
  await expect(adjustPayrollRun({ companyId: "c", id: "p", lineId: "l", allowances: 1 })).rejects.toMatchObject({ code: "CONFLICT" });
  db.payrollRun.findFirst.mockResolvedValue({ id: "p", status: "DRAFT", lines: [] });
  await expect(adjustPayrollRun({ companyId: "c", id: "p", lineId: "l", allowances: 1 })).rejects.toMatchObject({ code: "NOT_FOUND" });
});
test("adjust recomputes line and run totals", async () => {
  // stored line: base 1000, allowances 100, overtime 50, deductions 60 (bpjs 20 + tax 30 + extra 10)
  db.payrollRun.findFirst.mockResolvedValue({
    id: "p", companyId: "c", status: "REVIEW",
    totalGross: "1150.00", totalDeduction: "60.00", totalNet: "1090.00",
    lines: [{ id: "l", baseSalary: "1000.00", allowances: "100.00", overtime: "50.00", deductions: "60.00", bpjsAmount: "20.00", taxAmount: "30.00", grossPay: "1150.00", netPay: "1090.00" }],
  });

  await adjustPayrollRun({ companyId: "c", id: "p", lineId: "l", overtime: 100 });
  expect(db.payrollLine.update).toHaveBeenCalledWith({ where: { id: "l" }, data: expect.objectContaining({ overtime: "100.00", grossPay: "1200.00", netPay: "1140.00" }) });
  expect(db.payrollRun.update).toHaveBeenCalledWith({ where: { id: "p" }, data: expect.objectContaining({ totalGross: "1200.00", totalDeduction: "60.00", totalNet: "1140.00" }) });
});
test("adjust rejects negative net", async () => {
  db.payrollRun.findFirst.mockResolvedValue({
    id: "p", companyId: "c", status: "DRAFT", totalGross: "1000.00", totalDeduction: "0.00", totalNet: "1000.00",
    lines: [{ id: "l", baseSalary: "1000.00", allowances: "0.00", overtime: "0.00", deductions: "0.00", bpjsAmount: "0.00", taxAmount: "0.00", grossPay: "1000.00", netPay: "1000.00" }],
  });
  await expect(adjustPayrollRun({ companyId: "c", id: "p", lineId: "l", taxAmount: "9999" })).rejects.toMatchObject({ code: "VALIDATION" });
});
test("post requires approval", async () => {
  db.payrollRun.findFirst.mockResolvedValue({ status: "DRAFT" });
  await expect(postPayrollRun({ ...input, id: "p" })).rejects.toMatchObject({ code: "CONFLICT" });
  expect(postFromRule).not.toHaveBeenCalled();
});
test("post journals persisted amounts", async () => {
  db.payrollRun.findFirst.mockResolvedValueOnce({ id: "p", number: "PAY/001", status: "APPROVED", totalGross: "1150.00", totalDeduction: "60.00", ...input });
  await expect(postPayrollRun({ ...input, id: "p" })).resolves.toMatchObject({ status: "POSTED" });
  expect(postFromRule).toHaveBeenCalledWith(db, expect.objectContaining({ sourceEvent: "payroll.post", amount: "1150.00", taxAmount: "60.00", idempotencyKey: "je:payroll:p" }));
});

describe("payslip privacy", () => {
  test("payslip only for posted run + company employee", async () => {
    db.payrollRun.findFirst.mockResolvedValueOnce({ status: "DRAFT", lines: [] });
    await expect(getPayrollPayslip("c", "p", "e")).rejects.toMatchObject({ code: "NOT_FOUND" });
    db.payrollRun.findFirst.mockImplementationOnce(async ({ select }: { select: { lines: { where: { employeeId: string } } } }) => ({
      status: "POSTED", number: "PAY/001", periodStart: new Date("2026-01-01"), periodEnd: new Date("2026-01-31"),
      lines: [{ employeeId: "e", baseSalary: "1000.00", allowances: "100.00", overtime: "50.00", deductions: "60.00", taxAmount: "30.00", bpjsAmount: "20.00", grossPay: "1150.00", netPay: "1090.00" }].filter((line) => line.employeeId === select.lines.where.employeeId),
    }));
    await expect(getPayrollPayslip("c", "p", "other")).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(db.payrollRun.findFirst).toHaveBeenNthCalledWith(2, expect.objectContaining({ where: expect.objectContaining({ id: "p", companyId: "c", status: "POSTED" }) }));
  });
  test("payslip returns line without bank account", async () => {
    db.payrollRun.findFirst.mockResolvedValueOnce({
      status: "POSTED", number: "PAY/001", periodStart: new Date("2026-01-01"), periodEnd: new Date("2026-01-31"),
      lines: [{ employeeId: "e", baseSalary: "1000.00", allowances: "100.00", overtime: "50.00", deductions: "60.00", taxAmount: "30.00", bpjsAmount: "20.00", grossPay: "1150.00", netPay: "1090.00" }],
    });
    await expect(getPayrollPayslip("c", "p", "e")).resolves.toMatchObject({ number: "PAY/001", employeeId: "e", netPay: "1090.00" });
  });
});

describe("bank csv export", () => {
  const postedRun = {
    number: "PAY/001", lines: [
      { netPay: "1090.00", employee: { companyId: "c", code: "E1", name: "Ada Lovelace", bankAccount: "1234567890" } },
      { netPay: "500.00", employee: { companyId: "c", code: "E2", name: 'Bob "The Builder", Jr', bankAccount: "9876543210" } },
    ],
  };
  test("requires posted run", async () => {
    db.payrollRun.findFirst.mockResolvedValueOnce(null);
    await expect(exportPayrollBankCsv("c", "p")).rejects.toMatchObject({ code: "NOT_FOUND" });
    db.payrollRun.findFirst.mockResolvedValueOnce({ number: "PAY/001", lines: [] });
    await expect(exportPayrollBankCsv("c", "p")).rejects.toMatchObject({ code: "VALIDATION" });
  });
  test("rejects foreign line, missing bank account, negative net", async () => {
    db.payrollRun.findFirst.mockResolvedValueOnce({ number: "PAY/001", lines: [{ netPay: "1.00", employee: { companyId: "x", code: "E", name: "X", bankAccount: "1" } }] });
    await expect(exportPayrollBankCsv("c", "p")).rejects.toMatchObject({ code: "VALIDATION" });
    db.payrollRun.findFirst.mockResolvedValueOnce({ number: "PAY/001", lines: [{ netPay: "1.00", employee: { companyId: "c", code: "E", name: "X", bankAccount: " " } }] });
    await expect(exportPayrollBankCsv("c", "p")).rejects.toMatchObject({ code: "VALIDATION" });
    db.payrollRun.findFirst.mockResolvedValueOnce({ number: "PAY/001", lines: [{ netPay: "-1.00", employee: { companyId: "c", code: "E", name: "X", bankAccount: "1" } }] });
    await expect(exportPayrollBankCsv("c", "p")).rejects.toMatchObject({ code: "VALIDATION" });
  });
  test("escapes quotes, commas, formula injection", async () => {
    db.payrollRun.findFirst.mockResolvedValueOnce(postedRun);
    const csv = await exportPayrollBankCsv("c", "p");
    expect(csv).toBe('payroll_number,employee_code,employee_name,bank_account,net_amount\r\n' +
      '"PAY/001","E1","Ada Lovelace","1234567890","1090.00"\r\n' +
      '"PAY/001","E2","Bob ""The Builder"", Jr","9876543210","500.00"\r\n');
    expect(csv.startsWith("payroll_number")).toBe(true);
  });
  test("neutralizes leading formula characters", async () => {
    db.payrollRun.findFirst.mockResolvedValueOnce({ number: "=SUM(A1)", lines: [{ netPay: "1.00", employee: { companyId: "c", code: "E", name: "+EVIL", bankAccount: "1" } }] });
    const csv = await exportPayrollBankCsv("c", "p");
    expect(csv).toContain('"\'=SUM(A1)"');
    expect(csv).toContain('"\'+EVIL"');
  });
});
