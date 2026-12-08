<<<<<<< HEAD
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
=======
const db = {
  payrollPolicy: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
  payrollRun: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
  employee: { findMany: jest.fn(), findFirst: jest.fn() },
  account: { findMany: jest.fn() },
  payrollLine: { findMany: jest.fn(), findFirst: jest.fn() },
  bankAccount: { findFirst: jest.fn() },
  payrollDisbursement: { findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn(), updateMany: jest.fn() },
  employeePayrollProfile: { findMany: jest.fn(), create: jest.fn() },
  $transaction: jest.fn(async (fn: (tx: typeof db) => Promise<unknown>) => fn(db)),
};
jest.mock("@/lib/db", () => ({ prisma: db }));
jest.mock("@/server/services/accounting", () => ({ postJournal: jest.fn() }));
import { Decimal } from "decimal.js";
import { postJournal } from "@/server/services/accounting";
import * as payroll from "../payroll";

type Tax = (input: { gross: string; pension: string; status: string; month: number; prior: { gross: string; pension: string; tax: string; month: number }[] }) => { tax: string; annualTax?: string; pkp?: string };
const tax = (input: Parameters<Tax>[0]) => (payroll as unknown as { calculatePph21: Tax }).calculatePph21(input);
type Bpjs = (input: { wage: string; program: string; riskClass?: string; effective: string }) => { employer: string; employee: string };
// Synthetic, explicitly supplied fixture; not a verified regulatory ceiling.
const confirmedPolicy = () => {
  const config = payroll.defaultPolicyConfig();
  return { ...config, bpjs: { ...config.bpjs, JP: { ...config.bpjs.JP, ceilings: [{ from: "2025-01-01", cap: "11086300" }] } } };
};
const bpjs = (input: Parameters<Bpjs>[0]) => payroll.calculateBpjs({ ...input, policy: confirmedPolicy() });

it("requires explicit BPJS policy; never silently assumes an unverified JP ceiling", () => {
  expect(() => payroll.calculateBpjs({ wage: "20000000", program: "JP", effective: "2026-05-01" })).toThrow(/kebijakan|policy/i);
  expect(() => payroll.calculateBpjs({ wage: "20000000", program: "JP", effective: "2026-05-01", policy: payroll.defaultPolicyConfig() })).toThrow(/ceiling|batas|konfigurasi/i);
});

it("rejects malformed pasal17 bracket structure", () => {
  const config = confirmedPolicy();
  const cap = (overrides: unknown) => payroll.calculatePph21({ gross: "15000000", pension: "0", status: "K/0", month: 1, prior: [], policy: { ...config, pph21: { ...config.pph21, pasal17: overrides } } });
  expect(() => cap([[190000000, 0.05], [60000000, 0.15], [250000000, 0.25], [4500000000, 0.3], [null, 0.35]])).toThrow(/Pasal 17/);
  expect(() => cap([[60000000, 0.05], [190000000, 0.15], [250000000, 0.25], [4500000000, 0.3], [5000000000, 0.35]])).toThrow(/Pasal 17/);
  expect(() => cap([[60000000, 0.05], [190000000, 1.5], [250000000, 0.25], [4500000000, 0.3], [null, 0.35]])).toThrow(/Pasal 17|Tarif/);
});
it("rejects unsafe numeric rates and malformed tax brackets", () => {
  for (const rate of ["NaN", "-0.1", "Infinity", "1.1"]) {
    const config = confirmedPolicy();
    const unsafe = { ...config, bpjs: { ...config.bpjs, JHT: { ...config.bpjs.JHT, employer: rate } } };
    expect(() => payroll.calculateBpjs({ wage: "10000000", program: "JHT", effective: "2026-01-01", policy: unsafe })).toThrow();
  }
  const config = confirmedPolicy();
  expect(() => payroll.calculatePph21({ gross: "15000000", pension: "0", status: "K/0", month: 1, prior: [], policy: { ...config, pph21: { ...config.pph21, terTables: { A: [[2, 1], [0]] } } } })).toThrow();
});

it("requires a dated JP ceiling covering the calculation date", () => {
  const config = confirmedPolicy();
  config.bpjs.JP.ceilings = [{ from: "2026-03-01", cap: "11086300" }];
  expect(() => payroll.calculateBpjs({ wage: "20000000", program: "JP", effective: "2026-01-01", policy: config })).toThrow(/ceiling|batas/i);
});

// PP 58/2023 explanation Pasal 2: Tuan R; DJP TER leaflet.
it("reproduces official Tuan R Jan-Nov TER and December Pasal 17 reconciliation", () => {
  const prior: Parameters<Tax>[0]["prior"] = [];
  for (let month = 1; month <= 11; month++) {
    const result = tax({ gross: "15000000", pension: "150000", status: "K/0", month, prior });
    expect(result.tax).toBe("900000.00");
    prior.push({ month, gross: "15000000", pension: "150000", tax: result.tax });
  }
  expect(tax({ gross: "15000000", pension: "150000", status: "K/0", month: 12, prior })).toEqual(expect.objectContaining({ tax: "1155000.00", annualTax: "11055000.00", pkp: "113700000.00" }));
});
it("uses Pasal 17 30% bracket through 5 billion, then 35%, floors PKP to thousands", () => {
  const prior = Array.from({ length: 11 }, (_, i) => ({ month: i + 1, gross: "100000000", pension: "0", tax: "24000000" }));
  expect(tax({ gross: "100000000", pension: "0", status: "TK/0", month: 12, prior }).annualTax).toBe("286000000.00");
});
// SE BPJS Ketenagakerjaan B/1226/022026; PP 6/2025; Perpres 64/2020 & 59/2024; BPJS TK artikel iuran PU.
it("applies dated JP ceilings and current BPJS rates with caps", () => {
  expect(bpjs({ wage: "20000000", program: "JP", effective: "2026-05-01" })).toEqual({ employer: "221726.00", employee: "110863.00" });
  expect(bpjs({ wage: "9000000", program: "JP", effective: "2026-02-01" })).toEqual({ employer: "180000.00", employee: "90000.00" });
  expect(bpjs({ wage: "15000000", program: "JHT", effective: "2026-05-01" })).toEqual({ employer: "555000.00", employee: "300000.00" });
  expect(bpjs({ wage: "20000000", program: "KESEHATAN", effective: "2026-05-01" })).toEqual({ employer: "480000.00", employee: "120000.00" });
  expect(bpjs({ wage: "10000000", program: "JKK", riskClass: "SEDANG", effective: "2026-05-01" })).toEqual({ employer: "89000.00", employee: "0.00" });
  expect(bpjs({ wage: "10000000", program: "JKM", effective: "2026-05-01" })).toEqual({ employer: "30000.00", employee: "0.00" });
});
it("fails closed on unsupported dates, programs, and risk classes", () => {
  expect(() => bpjs({ wage: "10000000", program: "JP", effective: "2024-06-01" })).toThrow(/konfigurasi|config/i);
  expect(() => bpjs({ wage: "10000000", program: "JKP", effective: "2026-05-01" })).toThrow(/tidak didukung|unsupported|tidak ada/i);
  expect(() => bpjs({ wage: "10000000", program: "JKK", riskClass: "NUKLIR", effective: "2026-05-01" })).toThrow();
});

const iso = (d: string) => new Date(d);
const policyRow = { id: "pol", effectiveFrom: iso("2025-03-01"), config: confirmedPolicy() };
const emp = (id: string, name: string, salary: string) => ({ id, name, isActive: true, joinDate: iso("2020-01-01"), endDate: null, baseSalary: salary, code: id.toUpperCase() });
const profile = (status: string, risk = "SANGAT_RENDAH") => ({ employmentType: "PERMANENT", taxStatus: status, jkkRiskClass: risk, bpjsPrograms: null, effectiveFrom: iso("2025-01-01") });

describe("payroll run lifecycle (May 2026, Tuan R profile)", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    db.$transaction.mockImplementation(async fn => fn(db));
    db.account.findMany.mockResolvedValue(["5200", "5300", "2105", "2106", "2101", "2107"].map(code => ({ code, type: code.startsWith("5") ? "EXPENSE" : "LIABILITY" })));
    db.employeePayrollProfile.findMany.mockResolvedValue([profile("K/0")]);
    db.payrollLine.findMany.mockResolvedValue(Array.from({ length: 4 }, (_, i) => ({ taxAmount: "1089270", detail: { taxableGross: "15561000", pension: "410863" }, payrollRun: { periodStart: iso(`2026-0${i+1}-01`) } })));
    db.payrollRun.create.mockImplementation(({ data }) => ({ ...data, id: "run" }));
  });
  it("prepares a run from policy snapshot with BPJS detail, net pay, and maker recorded", async () => {
    db.payrollPolicy.findFirst.mockResolvedValueOnce(policyRow).mockResolvedValueOnce(null).mockResolvedValueOnce(null); // policy, mid-month policy change, duplicate period
    db.payrollRun.findFirst.mockResolvedValue(null);
    db.payrollRun.create.mockImplementation(({ data }) => ({ ...data, id: "run", number: "PR/1", lines: [] }));
    db.employee.findMany.mockResolvedValue([emp("e1", "Tuan R", "15000000")]);
    const run = await payroll.preparePayrollRun({ companyId: "c", userId: "maker", periodStart: iso("2026-05-01"), periodEnd: iso("2026-05-31") });
    expect(db.payrollRun.create).toHaveBeenCalled();
    const data = db.payrollRun.create.mock.calls[0][0].data;
    const line = data.lines.create[0];
    expect(line.taxAmount.toString()).toBe("1089270"); // gross includes employer JKK/JKM/Kesehatan
    expect(line.bpjsAmount.toString()).toBe("530863");
    expect(line.employerBpjs.toString()).toBe("1337726");
    expect(line.netPay.toString()).toBe(String(15000000 - 1089270 - 530863));
    expect(data.createdById).toBe("maker");
    expect(data.status).toBe("DRAFT");
    expect(run.id).toBe("run");
  });
  it("includes fixed allowance, regular/irregular THR bonus and profile-rated overtime in TER gross", async () => {
    db.payrollPolicy.findFirst.mockResolvedValue(policyRow);
    db.payrollRun.findFirst.mockResolvedValue(null);
    db.employee.findMany.mockResolvedValue([emp("e1", "Tuan R", "15000000")]);
    db.employeePayrollProfile.findMany.mockResolvedValue([{ ...profile("K/0"), fixedAllowance: "1000000", overtimeRate: "100000" }]);
    await payroll.preparePayrollRun({ companyId: "c", userId: "maker", periodStart: iso("2026-05-01"), periodEnd: iso("2026-05-31"), components: [{ employeeId: "e1", thr: "15000000", bonusRegular: "1000000", bonusIrregular: "2000000", overtimeHours: "2", voluntaryDeduction: "100000" }] });
    const line = db.payrollRun.create.mock.calls[0][0].data.lines.create[0];
    expect(line.grossPay.toString()).toBe("34200000");
    expect(line.allowances.toString()).toBe("1000000");
    expect(line.overtime.toString()).toBe("200000");
    expect(line.detail.components.thr).toBe("15000000.00");
    // PTKP K/0 remains category A; the combined monthly gross selects its TER band.
    expect(line.taxAmount.toString()).toBe("4867296");
    expect(line.deductions.toString()).toBe(String(Number(line.bpjsAmount) + 4867296 + 100000));
  });
  it("carries THR into December annual Pasal17 reconciliation and saved payslip detail", async () => {
    db.payrollPolicy.findFirst.mockResolvedValue(policyRow);
    db.payrollRun.findFirst.mockResolvedValue(null);
    db.employee.findMany.mockResolvedValue([emp("e1", "Tuan R", "15000000")]);
    db.payrollLine.findMany.mockResolvedValue(Array.from({ length: 11 }, (_, i) => ({ taxAmount: "1089270", detail: { taxableGross: "15561000", pension: "410863" }, payrollRun: { periodStart: new Date(Date.UTC(2026, i, 1)) } })));
    await payroll.preparePayrollRun({ companyId: "c", userId: "maker", periodStart: iso("2026-12-01"), periodEnd: iso("2026-12-31"), components: [{ employeeId: "e1", thr: "15000000" }] });
    const line = db.payrollRun.create.mock.calls[0][0].data.lines.create[0];
    expect(line.detail.components.thr).toBe("15000000.00");
    expect(line.detail.tax.annualTax).toBe("13845150.00");
    expect(line.taxAmount.toString()).toBe("1863180");
  });
  it("rejects duplicate overlapping period and missing policy, before creating anything", async () => {
    db.payrollRun.findFirst.mockResolvedValue({ id: "old" });
    await expect(payroll.preparePayrollRun({ companyId: "c", userId: "u", periodStart: iso("2026-05-01"), periodEnd: iso("2026-05-31") })).rejects.toThrow(/periode/i);
    db.payrollRun.findFirst.mockResolvedValue(null);
    db.payrollPolicy.findFirst.mockResolvedValue(null);
    await expect(payroll.preparePayrollRun({ companyId: "c", userId: "u", periodStart: iso("2026-05-01"), periodEnd: iso("2026-05-31") })).rejects.toThrow(/kebijakan|policy|konfigurasi/i);
    expect(db.payrollRun.create).not.toHaveBeenCalled();
  });
  it("blocks self-approval, approves different checker, rejects wrong tenant", async () => {
    db.payrollRun.findFirst.mockResolvedValueOnce({ id: "run", createdById: "maker", status: "DRAFT" }).mockResolvedValueOnce({ id: "run", createdById: "maker", status: "DRAFT" }).mockResolvedValueOnce(null);
    await expect(payroll.approvePayrollRun("c", "run", "maker")).rejects.toThrow(/Maker-checker/i);
    db.payrollRun.update = jest.fn().mockResolvedValue({ id: "run", status: "APPROVED" });
    await expect(payroll.approvePayrollRun("c", "run", "checker")).resolves.toEqual(expect.objectContaining({ status: "APPROVED" }));
    expect(db.payrollRun.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ approvedById: "checker" }) }));
    await expect(payroll.approvePayrollRun("foreign", "run", "checker")).rejects.toThrow();
  });
  it("posts balanced journal atomically, excludes duplicate post", async () => {
    const run = { id: "run", companyId: "c", status: "APPROVED", number: "PAY/2026-05", periodEnd: iso("2026-05-31"), totalGross: new Decimal("15000000"), totalNet: new Decimal("13379867"), totalEmployerBpjs: new Decimal("1337726"), lines: [{ bpjsAmount: new Decimal("530863"), taxAmount: new Decimal("1089270") }] };
    db.payrollRun.findFirst.mockResolvedValueOnce(run).mockResolvedValueOnce(null);
    db.payrollRun.updateMany.mockResolvedValue({ count: 1 });
    postJournal.mockResolvedValue({ id: "journal" });
    await expect(payroll.postPayrollRun({ companyId: "c", userId: "u", id: "run" })).resolves.toEqual(expect.objectContaining({ status: "POSTED" }));
    const journal = postJournal.mock.calls[0][1];
    expect(journal.lines.reduce((n: number, l: { debit?: string; credit?: string }) => n + Number(l.debit ?? 0) - Number(l.credit ?? 0), 0)).toBe(0);
    expect(journal.idempotencyKey).toBe("payroll_run:run");
    await expect(payroll.postPayrollRun({ companyId: "c", userId: "u", id: "run" })).rejects.toThrow();
    expect(postJournal).toHaveBeenCalledTimes(1);
  });
  it("retains voluntary deductions as a separate payable so accrual journal balances", async () => {
    db.payrollRun.findFirst.mockResolvedValue({ id: "run", status: "APPROVED", number: "PAY/1", periodEnd: iso("2026-05-31"), totalGross: new Decimal(1000), totalNet: new Decimal(850), totalEmployerBpjs: new Decimal(0), lines: [{ bpjsAmount: new Decimal(0), taxAmount: new Decimal(100), detail: { components: { voluntaryDeduction: "50" } } }] });
    db.payrollRun.updateMany.mockResolvedValue({ count: 1 });
    await payroll.postPayrollRun({ companyId: "c", userId: "checker", id: "run" });
    expect(postJournal.mock.calls[0][1].lines.reduce((n: number, l: { debit?: string; credit?: string }) => n + Number(l.debit ?? 0) - Number(l.credit ?? 0), 0)).toBe(0);
  });
  it("posts December refund as debit to PPh liability without clamping employee net", async () => {
    const run = { id: "refund", companyId: "c", status: "APPROVED", number: "PAY/2026-12", periodEnd: iso("2026-12-31"), totalGross: new Decimal("10000000"), totalNet: new Decimal("10500000"), totalEmployerBpjs: new Decimal("0"), lines: [{ bpjsAmount: new Decimal("0"), taxAmount: new Decimal("-500000") }] };
    db.payrollRun.findFirst.mockResolvedValue(run);
    db.payrollRun.updateMany.mockResolvedValue({ count: 1 });
    await payroll.postPayrollRun({ companyId: "c", userId: "u", id: "refund" });
    const lines = postJournal.mock.calls[0][1].lines;
    expect(lines.find((l: { accountCode: string }) => l.accountCode === "2106")).toEqual(expect.objectContaining({ debit: "500000" }));
    expect(lines.some((l: { credit?: string }) => l.credit && Number(l.credit) < 0)).toBe(false);
    expect(lines.reduce((n: number, l: { debit?: string; credit?: string }) => n + Number(l.debit ?? 0) - Number(l.credit ?? 0), 0)).toBe(0);
  });
  it("rejects wrong account types before posting", async () => {
    db.payrollRun.findFirst.mockResolvedValue({ id: "run", companyId: "c", status: "APPROVED", lines: [] });
    db.account.findMany.mockResolvedValue(["5200", "5300", "2105", "2106", "2101", "2107"].map(code => ({ code, type: "ASSET" })));
    await expect(payroll.postPayrollRun({ companyId: "c", userId: "u", id: "run" })).rejects.toThrow(/EXPENSE|LIABILITY/i);
    expect(db.payrollRun.updateMany).not.toHaveBeenCalled();
  });
  it("fails closed with actionable missing account codes before posting", async () => {
    db.payrollRun.findFirst.mockResolvedValue({ id: "run", companyId: "c", status: "APPROVED", lines: [] });
    db.account.findMany.mockResolvedValue([]);
    await expect(payroll.postPayrollRun({ companyId: "c", userId: "u", id: "run" })).rejects.toThrow(/5200.*5300.*2105.*2106.*2101.*manajemen akun/i);
    expect(db.payrollRun.updateMany).not.toHaveBeenCalled();
  });
  it("fails closed when an active permanent employee lacks a payroll profile or is non-permanent", async () => {
    db.payrollPolicy.findFirst.mockResolvedValue(policyRow);
    db.payrollRun.findFirst.mockResolvedValue(null);
    db.employee.findMany.mockResolvedValue([emp("e1", "Tanpa Profil", "10000000")]);
    db.employeePayrollProfile.findMany.mockResolvedValueOnce([]);
    await expect(payroll.preparePayrollRun({ companyId: "c", userId: "u", periodStart: iso("2026-05-01"), periodEnd: iso("2026-05-31") })).rejects.toThrow(/profil/i);
    db.account.findMany.mockResolvedValue(["5200", "5300", "2105", "2106", "2101", "2107"].map(code => ({ code, type: code.startsWith("5") ? "EXPENSE" : "LIABILITY" })));
    db.employeePayrollProfile.findMany.mockResolvedValue([profile("K/0")]);
    await expect(payroll.preparePayrollRun({ companyId: "c", userId: "u", periodStart: iso("2026-05-01"), periodEnd: iso("2026-05-31") })).resolves.toBeDefined();
  });
  it("rejects prior history gaps, duplicates, and out-of-range months", () => {
    const base = { gross: "15000000", pension: "150000", status: "K/0" };
    expect(() => tax({ ...base, month: 5, prior: [] })).toThrow(/lengkap/i); // fresh company cannot start mid-year
    expect(() => tax({ ...base, month: 3, prior: [{ month: 1, ...base, tax: "900000.00" }, { month: 1, ...base, tax: "900000.00" }] })).toThrow(/unik|valid/i);
    expect(() => tax({ ...base, month: 2, prior: [{ month: 5, ...base, tax: "900000.00" }] })).toThrow(/valid|unik/i);
  });
});

describe("payroll settlement", () => {
  beforeEach(() => { jest.resetAllMocks(); db.$transaction.mockImplementation(async fn => fn(db)); });
  it("limits requested payment to posted payroll liabilities and idempotent key", async () => {
    db.payrollRun.findFirst.mockResolvedValue({ id: "run", totalNet: new Decimal(1000), totalEmployerBpjs: new Decimal(200), lines: [{ bpjsAmount: new Decimal(50), taxAmount: new Decimal(100) }] });
    db.payrollDisbursement.findFirst.mockResolvedValue(null);
    db.payrollDisbursement.findMany.mockResolvedValue([]);
    db.payrollDisbursement.create.mockImplementation(({ data }) => data);
    await expect(payroll.createPayrollDisbursement({ companyId: "c", userId: "maker", payrollRunId: "run", accountCode: "2101", bankAccountCode: "1102", amount: "1001", paymentDate: iso("2026-05-31"), idempotencyKey: "payment1" })).rejects.toThrow(/utang|melebihi/i);
    const input = { companyId: "c", userId: "maker", payrollRunId: "run", accountCode: "2101", bankAccountCode: "1102", amount: "1000", paymentDate: iso("2026-05-31"), idempotencyKey: "payment1" };
    await payroll.createPayrollDisbursement(input);
    expect(db.payrollDisbursement.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "PENDING_APPROVAL", amount: "1000" }) }));
  });
  it("posts each payable once with a balanced bank journal; retry returns existing", async () => {
    const row = { id: "d", companyId: "c", payrollRunId: "run", accountCode: "2105", amount: new Decimal("150"), bankAccountCode: "1102", paymentDate: iso("2026-05-31"), status: "PENDING_APPROVAL", createdById: "maker" };
    db.payrollDisbursement.findFirst.mockResolvedValueOnce(row).mockResolvedValueOnce(row).mockResolvedValueOnce({ ...row, status: "POSTED" });
    db.payrollDisbursement.updateMany.mockResolvedValue({ count: 1 });
    db.account.findMany.mockResolvedValue([{ id: "payable", code: "2105", type: "LIABILITY" }, { id: "asset", code: "1102", type: "ASSET" }]);
    db.bankAccount.findFirst.mockResolvedValue({ id: "bank", glAccountId: "asset" });
    await expect(payroll.settlePayrollDisbursement({ companyId: "c", userId: "maker", id: "d" })).rejects.toThrow(/Maker-checker/);
    await payroll.settlePayrollDisbursement({ companyId: "c", userId: "checker", id: "d" });
    expect(postJournal.mock.calls[0][1].lines).toEqual([{ accountCode: "2105", debit: "150" }, { accountCode: "1102", credit: "150" }]);
    await payroll.settlePayrollDisbursement({ companyId: "c", userId: "checker", id: "d" });
    expect(postJournal).toHaveBeenCalledTimes(1);
  });
});
describe("private payslips", () => {
  beforeEach(() => jest.resetAllMocks());
  it("scopes self-service to explicit linked user; foreign employee is indistinguishable from missing", async () => {
    db.payrollLine.findMany.mockResolvedValue([]);
    await payroll.getPayslips({ companyId: "c", userId: "self", sensitive: false, employeeId: "other" });
    expect(db.payrollLine.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ employeeId: "other", employee: { payrollUserId: "self", companyId: "c" }, payrollRun: { companyId: "c", status: "POSTED" } }) }));
    await payroll.getPayslips({ companyId: "c", userId: "hr", sensitive: true, employeeId: "e1" });
    expect(db.payrollLine.findMany.mock.calls[1][0].where.employee).toBeUndefined();
  });
});
describe("payroll policy maker-checker and immutability", () => {
  beforeEach(() => { jest.resetAllMocks(); db.$transaction.mockImplementation(async fn => fn(db)); });
  it("creates PENDING policy requiring human JP ceiling, never auto-APPROVED", async () => {
    await expect(payroll.createPayrollPolicy({ companyId: "c", userId: "maker", effectiveFrom: iso("2026-01-01"), config: payroll.defaultPolicyConfig() })).rejects.toThrow(/ceiling|JP/i);
    const withCeiling = confirmedPolicy();
    await payroll.createPayrollPolicy({ companyId: "c", userId: "maker", effectiveFrom: iso("2026-01-01"), config: withCeiling });
    expect(db.payrollPolicy.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "PENDING_APPROVAL", createdById: "maker" }) }));
  });
  it("policy maker cannot approve own policy; checker can", async () => {
    db.payrollPolicy.findFirst.mockResolvedValueOnce({ id: "p1", createdById: "maker", config: confirmedPolicy() });
    await expect(payroll.approvePayrollPolicy("c", "p1", "maker")).rejects.toThrow(/Maker-checker/i);
    db.payrollPolicy.findFirst.mockResolvedValue({ id: "p1", createdById: "maker", config: confirmedPolicy() });
    db.payrollPolicy.update.mockResolvedValue({ id: "p1", status: "APPROVED" });
    await expect(payroll.approvePayrollPolicy("c", "p1", "checker")).resolves.toEqual(expect.objectContaining({ status: "APPROVED" }));
    db.payrollPolicy.findFirst.mockResolvedValue(null);
    await expect(payroll.approvePayrollPolicy("c", "missing", "checker")).rejects.toThrow();
  });
  it("profile creation rejects non-permanent, bad tax status, bad risk class, foreign employee", async () => {
    const ok = { companyId: "c", userId: "u", employeeId: "e1", effectiveFrom: iso("2026-01-01"), employmentType: "PERMANENT", taxStatus: "K/0", jkkRiskClass: "SEDANG" };
    await expect(payroll.createPayrollProfile({ ...ok, employmentType: "CONTRACT" })).rejects.toThrow(/PERMANENT/i);
    await expect(payroll.createPayrollProfile({ ...ok, taxStatus: "XX/9" })).rejects.toThrow(/PTKP/i);
    await expect(payroll.createPayrollProfile({ ...ok, jkkRiskClass: "NUKLIR" })).rejects.toThrow(/JKK/i);
    db.employee.findFirst.mockResolvedValue(null);
    await expect(payroll.createPayrollProfile(ok)).rejects.toThrow();
    db.employee.findFirst.mockResolvedValue(emp("e1", "Tuan R", "15000000"));
    await payroll.createPayrollProfile(ok);
    expect(db.employeePayrollProfile.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ employmentType: "PERMANENT", taxStatus: "K/0" }) }));
  });
});

>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
