import { exportPayrollBankCsv, getPayrollPayslip } from "../payroll";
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
beforeEach(() => {
  jest.clearAllMocks();
  db.payrollRun.findFirst.mockReset().mockResolvedValue(null);
  db.$transaction.mockImplementation(async (fn) => fn(db));
  db.employee.findMany.mockResolvedValue([{ id: "e", baseSalary: "1000" }]);
  db.payrollRun.create.mockImplementation(async ({ data }) => data);
  db.payrollRun.update.mockImplementation(async ({ data }) => data);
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
