import { getFinancialStatements, getTrialBalance } from "../reports";

const db = {
  account: { findMany: jest.fn() },
  journalLine: { findMany: jest.fn() },
};
jest.mock("@/lib/db", () => ({ get prisma() { return db; } }));
beforeEach(() => {
  jest.resetAllMocks();
  db.account.findMany.mockResolvedValue([]);
  db.journalLine.findMany.mockResolvedValue([]);
});

function ledger() {
  const types = ["ASSET", "LIABILITY", "EQUITY", "REVENUE", "OTHER_INCOME", "EXPENSE", "COGS", "OTHER_EXPENSE"];
  db.account.findMany.mockResolvedValue(types.map((type, i) => ({
    id: String(i), code: String(1000 + i), name: type, type,
  })).concat([{ id: "unused", code: "9999", name: "Unused", type: "ASSET" }]));
  db.journalLine.findMany.mockResolvedValue([
    { accountId: "0", debit: "200.10", credit: "10.10" },
    { accountId: "0", debit: "10.00", credit: "0" },
    { accountId: "1", debit: "0", credit: "40" },
    { accountId: "2", debit: "0", credit: "60" },
    { accountId: "3", debit: "0", credit: "150" },
    { accountId: "4", debit: "0", credit: "10" },
    { accountId: "5", debit: "30", credit: "0" },
    { accountId: "6", debit: "20", credit: "0" },
    { accountId: "7", debit: "10", credit: "0" },
    { accountId: "inactive", debit: "999", credit: "0" },
  ]);
}

describe("trial balance", () => {
  it("aggregates decimal amounts, nets accounts, omits zero accounts", async () => {
    ledger();
    const from = new Date("2026-01-01Z");
    const to = new Date("2026-01-31Z");
    const result = await getTrialBalance("c1", { from, to });
    expect(result).toMatchObject({ totalDebit: "260.00", totalCredit: "260.00", balanced: true, from: from.toISOString(), to: to.toISOString() });
    expect(result.rows).toHaveLength(8);
    expect(result.rows[0]).toMatchObject({ debit: "210.10", credit: "10.10", netDebit: "200.00", netCredit: "0.00" });
    expect(db.account.findMany).toHaveBeenCalledWith({ where: { companyId: "c1" }, orderBy: { code: "asc" } });
    expect(db.journalLine.findMany).toHaveBeenCalledWith({ where: { journal: { companyId: "c1", status: "POSTED", postingDate: { gte: from, lte: to } } }, include: { account: true } });
  });

  it("returns an empty balanced report without date constraints", async () => {
    await expect(getTrialBalance("c1")).resolves.toEqual({ rows: [], totalDebit: "0.00", totalCredit: "0.00", balanced: true, from: null, to: null });
    expect(db.journalLine.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { journal: { companyId: "c1", status: "POSTED" } } }));
  });

  it("flags unbalanced books", async () => {
    ledger();
    db.journalLine.findMany.mockResolvedValue([{ accountId: "0", debit: "1", credit: "0" }]);
    await expect(getTrialBalance("c1")).resolves.toMatchObject({ balanced: false, totalDebit: "1.00", totalCredit: "0.00" });
  });
});

describe("financial statements", () => {
  it("groups balance sheet and income statement account types", async () => {
    ledger();
    const result = await getFinancialStatements("c1");
    expect(result.balanceSheet).toMatchObject({ totalAssets: "200.00", totalLiabilities: "40.00", totalEquity: "60.00" });
    expect(result.incomeStatement).toMatchObject({ totalRevenue: "160.00", totalExpense: "60.00", netIncome: "100.00" });
    expect(result.incomeStatement.revenue.map((r) => r.type)).toEqual(["REVENUE", "OTHER_INCOME"]);
    expect(result.incomeStatement.expenses.map((r) => r.type)).toEqual(["EXPENSE", "COGS", "OTHER_EXPENSE"]);
  });

  it("returns zero statements for empty books", async () => {
    await expect(getFinancialStatements("c1")).resolves.toMatchObject({ balanceSheet: { assets: [], liabilities: [], equity: [], totalAssets: "0.00" }, incomeStatement: { revenue: [], expenses: [], netIncome: "0.00" } });
  });
});

it.each([getTrialBalance, getFinancialStatements])("propagates database failures: %p", async (report) => {
  const error = new Error("database unavailable");
  db.account.findMany.mockRejectedValueOnce(error);
  await expect(report("c1")).rejects.toBe(error);
  expect(db.journalLine.findMany).not.toHaveBeenCalled();
  db.journalLine.findMany.mockRejectedValueOnce(error);
  await expect(report("c1")).rejects.toBe(error);
});
