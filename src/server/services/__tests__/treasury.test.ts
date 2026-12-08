<<<<<<< HEAD
import {
  closeFiscalPeriod,
  closeFiscalYear,
  createBankAccount,
  createBudget,
  createFixedAsset,
  disposeFixedAsset,
  importBankStatement,
  lockFiscalPeriod,
  reconcileStatementLine,
  reopenFiscalPeriod,
  runStraightLineDepreciation,
} from "@/server/services/treasury";

import { postFiscalYearClosingJournal, postJournal } from "@/server/services/accounting";

jest.mock("@/server/services/accounting", () => ({
  ...jest.requireActual("@/server/services/accounting"),
  postJournal: jest.fn(),
  postFiscalYearClosingJournal: jest.fn(),
}));

const txMock = {
  fixedAsset: { update: jest.fn() },
  journal: { findFirst: jest.fn() },
};

const prismaMock = {
  $transaction: jest.fn(),
  bankAccount: {
    create: jest.fn(),
    findFirst: jest.fn(),
  },
  bankStatement: { create: jest.fn() },
  bankStatementLine: {
    findFirst: jest.fn(),
    update: jest.fn(),
  },
  budget: { create: jest.fn() },
  fixedAsset: {
    create: jest.fn(),
    findFirst: jest.fn(),
    update: jest.fn(),
  },
  fiscalPeriod: {
    findFirst: jest.fn(),
    updateMany: jest.fn(),
  },
  fiscalYear: {
    findFirst: jest.fn(),
    updateMany: jest.fn(),
  },
  journal: {
    findFirst: jest.fn(),
  },
  journalLine: { findMany: jest.fn() },
  account: { findFirst: jest.fn() },
  $queryRaw: jest.fn(),
};

jest.mock("@/lib/db", () => ({
  get prisma() { return prismaMock; },
}));

describe("treasury", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.$transaction.mockImplementation(async (callback) => callback(prismaMock));
    prismaMock.fiscalPeriod.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.journal.findFirst.mockResolvedValue(null);
    prismaMock.bankStatementLine.findFirst.mockResolvedValue(null);
    jest.mocked(postJournal).mockResolvedValue(undefined as never);
  });

  it("createBankAccount", async () => {
    await expect(
      createBankAccount({ companyId: "c", code: " ", name: "n" }),
    ).rejects.toThrow("Kode dan nama rekening wajib");
    await expect(
      createBankAccount({ companyId: "c", code: "B", name: " " }),
    ).rejects.toThrow("Kode dan nama rekening wajib");
    prismaMock.bankAccount.create.mockResolvedValue({ id: "ba" });
    await createBankAccount({
      companyId: "c",
      code: " B1 ",
      name: " Bank ",
      bankName: "BCA",
      accountNumber: "123",
    });
    expect(prismaMock.bankAccount.create).toHaveBeenCalled();
  });

  it("importBankStatement", async () => {
    prismaMock.bankAccount.findFirst.mockResolvedValue(null);
    await expect(
      importBankStatement({
        companyId: "c",
        bankAccountId: "x",
        statementDate: new Date(),
        openingBalance: 0,
        closingBalance: 0,
        lines: [],
      }),
    ).rejects.toThrow("Rekening tidak ditemukan");

    prismaMock.bankAccount.findFirst.mockResolvedValue({ id: "ba" });
    prismaMock.bankStatement.create.mockResolvedValue({ id: "st" });
    await importBankStatement({
      companyId: "c",
      bankAccountId: "ba",
      statementDate: new Date(),
      openingBalance: 10,
      closingBalance: 20,
      lines: [{ lineDate: new Date(), description: "d", amount: 5 }],
    });
    expect(prismaMock.bankStatement.create).toHaveBeenCalled();
  });

  it("reconcileStatementLine", async () => {
    prismaMock.bankStatementLine.findFirst.mockResolvedValue(null);
    await expect(reconcileStatementLine("c", "l", "ref")).rejects.toThrow(
      "Baris statement tidak ditemukan",
    );
    prismaMock.bankStatementLine.findFirst.mockResolvedValue({ id: "l" });
    prismaMock.bankStatementLine.update.mockResolvedValue({ id: "l" });
    await reconcileStatementLine("c", "l", "REF");
    expect(prismaMock.bankStatementLine.update).toHaveBeenCalledWith({
      where: { id: "l" },
      data: { isReconciled: true, matchedRef: "REF" },
    });
  });

  it("createBudget and createFixedAsset", async () => {
    prismaMock.budget.create.mockResolvedValue({ id: "b" });
    await createBudget({
      companyId: "c",
      name: "B",
      year: 2026,
      lines: [{ accountCode: "6100", period: 1, amount: 100 }],
    });
    expect(prismaMock.budget.create).toHaveBeenCalled();

    prismaMock.fixedAsset.create.mockResolvedValue({ id: "a" });
    await createFixedAsset({
      companyId: "c",
      code: "A1",
      name: "Laptop",
      acquisitionDate: new Date(),
      acquisitionCost: 1200,
      residualValue: 0,
      usefulLifeMonths: 12,
      category: "IT",
    });
    await createFixedAsset({
      companyId: "c",
      code: "A2",
      name: "Desk",
      acquisitionDate: new Date(),
      acquisitionCost: 100,
      usefulLifeMonths: 10,
    });
    expect(prismaMock.fixedAsset.create).toHaveBeenCalledTimes(2);
  });

  it("runStraightLineDepreciation", async () => {
    prismaMock.$transaction.mockImplementation(async (callback) => callback(txMock));
    prismaMock.fixedAsset.findFirst.mockResolvedValue(null);
    await expect(runStraightLineDepreciation("c", "a")).rejects.toThrow(
      "Aset tidak ditemukan",
    );

    const asset = {
      id: "a",
      code: "A1",
      name: "Laptop",
      acquisitionDate: new Date("2020-01-01"),
      acquisitionCost: "1200",
      residualValue: "0",
      usefulLifeMonths: 12,
      accumulatedDep: "0",
    };
    prismaMock.fixedAsset.findFirst.mockResolvedValue(asset);
    txMock.journal.findFirst.mockResolvedValue(null);
    txMock.fixedAsset.update.mockResolvedValue({ id: "a" });
    await expect(runStraightLineDepreciation("c", "a")).resolves.toEqual({ id: "a" });
    expect(txMock.fixedAsset.update).toHaveBeenCalled();
    expect(postJournal).toHaveBeenCalledWith(txMock, expect.objectContaining({
      journalType: "DEPRECIATION",
      sourceDocId: "a:100.00",
    }));
    expect(prismaMock.fixedAsset.update).not.toHaveBeenCalled();

    // residual floor hit
    prismaMock.fixedAsset.findFirst.mockResolvedValue({
      ...asset,
      acquisitionCost: "100",
      residualValue: "90",
      usefulLifeMonths: 12,
      accumulatedDep: "20",
    });
    const r = await runStraightLineDepreciation("c", "a");
    expect(r.accumulatedDep).toBe("20");
  });

  it("runStraightLineDepreciation rejects duplicate period", async () => {
    prismaMock.$transaction.mockImplementation(async (callback) => callback(txMock));
    prismaMock.fixedAsset.findFirst.mockResolvedValue({
      id: "a",
      code: "A1",
      name: "Laptop",
      acquisitionDate: new Date("2020-01-01"),
      acquisitionCost: "1200",
      residualValue: "0",
      usefulLifeMonths: 12,
      accumulatedDep: "0",
    });
    txMock.journal.findFirst.mockResolvedValue({ id: "j1" });

    await expect(runStraightLineDepreciation("c", "a")).rejects.toThrow(
      "Aset sudah disusutkan",
    );
    expect(txMock.fixedAsset.update).not.toHaveBeenCalled();
    expect(postJournal).not.toHaveBeenCalled();

    // explicit period param hits same guard
    const period = new Date(Date.UTC(2024, 4, 1));
    await expect(runStraightLineDepreciation("c", "a", "u1", period)).rejects.toThrow(
      "Aset sudah disusutkan untuk periode 2024-05",
    );
    expect(txMock.journal.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          idempotencyKey: "dep:a:2024-05",
        }),
      }),
    );
  });

  it("runStraightLineDepreciation rolls back when postJournal fails", async () => {
    prismaMock.fixedAsset.findFirst.mockResolvedValue({
      id: "a",
      code: "A1",
      name: "Laptop",
      acquisitionDate: new Date("2020-01-01"),
      acquisitionCost: "1200",
      residualValue: "0",
      usefulLifeMonths: 12,
      accumulatedDep: "0",
    });
    txMock.journal.findFirst.mockResolvedValue(null);

    let committed = false;
    prismaMock.$transaction.mockImplementationOnce(async (callback: (tx: typeof txMock) => Promise<unknown>) => {
      const result = await callback(txMock);
      committed = true;
      return result;
    });
    txMock.fixedAsset.update.mockResolvedValue({ id: "a" });
    jest.mocked(postJournal).mockRejectedValueOnce(new Error("GL connection refused"));

    await expect(runStraightLineDepreciation("c", "a")).rejects.toThrow(
      "GL connection refused",
    );
    expect(txMock.fixedAsset.update).toHaveBeenCalledTimes(1);
    expect(postJournal).toHaveBeenCalledTimes(1);
    expect(committed).toBe(false);
  });

  it("disposeFixedAsset propagates GL failure instead of swallowing it", async () => {
    prismaMock.fixedAsset.findFirst.mockResolvedValue({
      id: "a", code: "A1", name: "Laptop", acquisitionCost: "1200", residualValue: "0",
      usefulLifeMonths: 12, accumulatedDep: "200", bookValue: "1000",
    });
    prismaMock.fixedAsset.update.mockResolvedValue({ id: "a" });
    jest.mocked(postJournal).mockRejectedValueOnce(new Error("GL down"));

    await expect(disposeFixedAsset({ companyId: "c", userId: "u", assetId: "a" })).rejects.toThrow("GL down");
    expect(postJournal).toHaveBeenCalledWith(prismaMock, expect.objectContaining({ journalType: "DISPOSAL" }));
  });

  it("closeFiscalPeriod", async () => {
    prismaMock.fiscalPeriod.findFirst.mockResolvedValue(null);
    await expect(closeFiscalPeriod("c", "p")).rejects.toThrow(
      "Periode tidak ditemukan",
    );

    const openPeriod = {
      id: "p",
      startDate: new Date("2024-01-01"),
      endDate: new Date("2024-01-31"),
      status: "OPEN", fiscalYear: { isClosed: false },
    };

    // checklist: pending draft journal blocks close
    prismaMock.fiscalPeriod.findFirst.mockResolvedValue(openPeriod);
    prismaMock.journal.findFirst.mockResolvedValue({ id: "j_draft" });
    await expect(closeFiscalPeriod("c", "p")).rejects.toThrow(
      "Masih ada jurnal belum diposting",
    );

    // checklist: unreconciled bank statement lines block close
    prismaMock.journal.findFirst.mockResolvedValue(null);
    prismaMock.bankStatementLine.findFirst.mockResolvedValue({ id: "line_unrec" });
    await expect(closeFiscalPeriod("c", "p")).rejects.toThrow(
      "Masih ada baris bank belum direkonsiliasi",
    );

    // checklist passed
    prismaMock.bankStatementLine.findFirst.mockResolvedValue(null);
    await expect(closeFiscalPeriod("c", "p")).resolves.toEqual({ id: "p", status: "CLOSED" });
  });

  it("closeFiscalPeriod runs checklist and status flip under the ledger lock in one transaction", async () => {
    const period = { id: "p", startDate: new Date("2024-01-01"), endDate: new Date("2024-01-31"), status: "OPEN", fiscalYear: { isClosed: false } };
    prismaMock.fiscalPeriod.findFirst.mockResolvedValue(period);
    prismaMock.journal.findFirst.mockResolvedValue(null);
    prismaMock.bankStatementLine.findFirst.mockResolvedValue(null);
    prismaMock.fiscalPeriod.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.$transaction.mockImplementationOnce(async (cb) => cb({ ...txMock, ...prismaMock }));

    await closeFiscalPeriod("c", "p");

    const lockOrder = prismaMock.$queryRaw.mock.invocationCallOrder[0];
    expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(1);
    for (const m of [prismaMock.fiscalPeriod.findFirst, prismaMock.journal.findFirst, prismaMock.bankStatementLine.findFirst, prismaMock.fiscalPeriod.updateMany]) {
      expect(m.mock.invocationCallOrder[0]).toBeGreaterThan(lockOrder);
    }
    expect(prismaMock.fiscalPeriod.updateMany).toHaveBeenCalledWith({
      where: { id: "p", status: "OPEN", fiscalYear: { companyId: "c" } },
      data: { status: "CLOSED" },
    });
  });

  it("closeFiscalPeriod fails closed when the status flip matches no row", async () => {
    prismaMock.fiscalPeriod.findFirst.mockResolvedValue({ id: "p", startDate: new Date("2024-01-01"), endDate: new Date("2024-01-31"), status: "OPEN", fiscalYear: { isClosed: false } });
    prismaMock.journal.findFirst.mockResolvedValue(null);
    prismaMock.bankStatementLine.findFirst.mockResolvedValue(null);
    prismaMock.fiscalPeriod.updateMany.mockResolvedValue({ count: 0 });

    await expect(closeFiscalPeriod("c", "p")).rejects.toMatchObject({ status: 409 });
  });

  it("reopenFiscalPeriod / lockFiscalPeriod", async () => {
    prismaMock.fiscalPeriod.findFirst.mockResolvedValue(null);
    await expect(reopenFiscalPeriod("c", "p")).rejects.toThrow("Periode tidak ditemukan");
    await expect(lockFiscalPeriod("c", "p")).rejects.toThrow("Periode tidak ditemukan");

    prismaMock.fiscalPeriod.findFirst.mockResolvedValue({ id: "p", status: "LOCKED" });
    await expect(reopenFiscalPeriod("c", "p")).rejects.toThrow("Periode terkunci, tidak bisa dibuka");

    prismaMock.fiscalPeriod.findFirst.mockResolvedValue({ id: "p", status: "CLOSED", fiscalYear: { isClosed: true } });
    await expect(reopenFiscalPeriod("c", "p")).rejects.toThrow("Tahun fiskal sudah ditutup");
    expect(prismaMock.fiscalPeriod.updateMany).not.toHaveBeenCalled();

    prismaMock.fiscalPeriod.findFirst.mockResolvedValue({ id: "p", status: "CLOSED", fiscalYear: { isClosed: false } });
    prismaMock.fiscalPeriod.updateMany.mockResolvedValue({ count: 1 });
    await reopenFiscalPeriod("c", "p");
    expect(prismaMock.fiscalPeriod.updateMany).toHaveBeenCalledWith({
      where: { id: "p", status: "CLOSED", fiscalYear: { companyId: "c" } },
      data: { status: "OPEN" },
    });

    prismaMock.fiscalPeriod.findFirst.mockResolvedValue({ id: "p", status: "OPEN", fiscalYear: { isClosed: false } });
    await lockFiscalPeriod("c", "p");
    expect(prismaMock.fiscalPeriod.updateMany).toHaveBeenLastCalledWith({
      where: { id: "p", status: "OPEN", fiscalYear: { companyId: "c" } },
      data: { status: "LOCKED" },
    });
  });

  it("closeFiscalYear rejects an already-closed year", async () => {
    prismaMock.fiscalYear.findFirst.mockResolvedValue({ id: "fy", isClosed: true });
    await expect(closeFiscalYear({ companyId: "c", userId: "u", fiscalYearId: "fy" })).rejects.toThrow("Tahun fiskal sudah ditutup");
    expect(postFiscalYearClosingJournal).not.toHaveBeenCalled();
    expect(prismaMock.fiscalYear.updateMany).not.toHaveBeenCalled();
  });

  it("closeFiscalYear posts the roll-forward and flips the year atomically under the ledger lock", async () => {
    prismaMock.fiscalYear.findFirst.mockResolvedValue({
      id: "fy", name: "2024", isClosed: false, startDate: new Date("2024-01-01"), endDate: new Date("2024-12-31"),
      periods: [{ id: "p1", status: "LOCKED" }, { id: "p2", status: "OPEN" }],
    });
    prismaMock.journal.findFirst.mockResolvedValue(null);
    prismaMock.bankStatementLine.findFirst.mockResolvedValue(null);
    prismaMock.journalLine.findMany.mockResolvedValue([
      { accountId: "a1", account: { code: "4100", type: "REVENUE" }, debit: "0", credit: "1000.00" },
      { accountId: "a2", account: { code: "6100", type: "EXPENSE" }, debit: "400.00", credit: "0" },
    ]);
    prismaMock.$transaction.mockImplementationOnce(async (cb) => cb({ ...txMock, ...prismaMock }));
    prismaMock.fiscalYear.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.account.findFirst.mockResolvedValue({ id: "re" });

    const result = await closeFiscalYear({ companyId: "c", userId: "u", fiscalYearId: "fy" });

    expect(result).toMatchObject({ id: "fy", isClosed: true });
    const lockOrder = prismaMock.$queryRaw.mock.invocationCallOrder[0];
    expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(1);
    expect(prismaMock.journalLine.findMany.mock.invocationCallOrder[0]).toBeGreaterThan(lockOrder);
    expect(prismaMock.fiscalYear.updateMany.mock.invocationCallOrder[0]).toBeGreaterThan(lockOrder);

    const je = jest.mocked(postFiscalYearClosingJournal).mock.calls[0][1];
    expect(je).toMatchObject({ fiscalYearId: "fy", postingDate: new Date("2024-12-31") });
    // income 1000 closed by debit, expense 400 closed by credit, net 600 to retained earnings
    expect(je.lines).toEqual([
      { accountCode: "4100", debit: "1000.00", description: "Tutup 4100" },
      { accountCode: "6100", credit: "400.00", description: "Tutup 6100" },
      { accountCode: "3200", credit: "600.00", description: "Laba ditahan" },
    ]);
    expect(prismaMock.fiscalPeriod.updateMany).toHaveBeenCalledWith({
      where: { fiscalYearId: "fy", status: "OPEN" },
      data: { status: "CLOSED" },
    });
    expect(prismaMock.fiscalYear.updateMany).toHaveBeenCalledWith({
      where: { id: "fy", companyId: "c", isClosed: false },
      data: { isClosed: true },
    });
  });

  it("does not commit period changes or mark the year closed when the year-end journal fails", async () => {
    prismaMock.fiscalYear.findFirst.mockResolvedValue({
      id: "fy", name: "2024", isClosed: false, startDate: new Date("2024-01-01"), endDate: new Date("2024-12-31"),
      periods: [{ id: "p1", status: "OPEN" }],
    });
    prismaMock.journalLine.findMany.mockResolvedValue([
      { debit: "12.00", credit: "0", account: { code: "4100" } },
    ]);
    prismaMock.account.findFirst.mockResolvedValue({ id: "re" });
    jest.mocked(postFiscalYearClosingJournal).mockRejectedValueOnce(new Error("GL down"));
    let status = "OPEN";
    prismaMock.$transaction.mockImplementationOnce(async (callback) => {
      let stagedStatus = status;
      const result = await callback({ ...prismaMock, fiscalPeriod: { updateMany: async () => {
        stagedStatus = "CLOSED";
        return { count: 1 };
      } } });
      status = stagedStatus;
      return result;
    });
    await expect(closeFiscalYear({ companyId: "c", userId: "u", fiscalYearId: "fy" })).rejects.toThrow("GL down");
    expect(jest.mocked(postFiscalYearClosingJournal).mock.calls[0][1].lines).toEqual([
      { accountCode: "4100", credit: "12.00", description: "Tutup 4100" },
      { accountCode: "3200", debit: "12.00", description: "Rugi ditahan" },
    ]);
    expect(status).toBe("OPEN");
    expect(prismaMock.fiscalYear.updateMany).not.toHaveBeenCalled();
  });

  it("closeFiscalYear with zero P&L skips the closing entry", async () => {
    prismaMock.fiscalYear.findFirst.mockResolvedValue({
      id: "fy", name: "2024", isClosed: false, startDate: new Date("2024-01-01"), endDate: new Date("2024-12-31"),
      periods: [{ id: "p1", status: "CLOSED" }],
    });
    prismaMock.journalLine.findMany.mockResolvedValue([
      { debit: "100.00", credit: "0", account: { code: "4100" } },
      { debit: "0", credit: "100.00", account: { code: "4100" } },
    ]);
    await closeFiscalYear({ companyId: "c", userId: "u", fiscalYearId: "fy" });
    expect(postFiscalYearClosingJournal).not.toHaveBeenCalled();
    expect(prismaMock.fiscalYear.updateMany).toHaveBeenCalled();
  });

  it("closeFiscalYear refuses a non-equity retained earnings account and a failed year flag", async () => {
    prismaMock.fiscalYear.findFirst.mockResolvedValue({
      id: "fy", name: "2024", isClosed: false, startDate: new Date("2024-01-01"), endDate: new Date("2024-12-31"),
      periods: [{ id: "p1", status: "CLOSED" }],
    });
    prismaMock.journalLine.findMany.mockResolvedValue([
      { debit: "0", credit: "100.00", account: { code: "4100" } },
    ]);
    prismaMock.account.findFirst.mockResolvedValue(null);
    await expect(closeFiscalYear({ companyId: "c", userId: "u", fiscalYearId: "fy" })).rejects.toThrow("Akun laba ditahan harus akun ekuitas");
    expect(postFiscalYearClosingJournal).not.toHaveBeenCalled();

    prismaMock.account.findFirst.mockResolvedValue({ id: "re" });
    prismaMock.fiscalYear.updateMany.mockResolvedValue({ count: 0 });
    await expect(closeFiscalYear({ companyId: "c", userId: "u", fiscalYearId: "fy" })).rejects.toMatchObject({ status: 409 });
  });

  it("closeFiscalYear blocks on pending journals / unreconciled bank lines for the year", async () => {
    prismaMock.fiscalYear.findFirst.mockResolvedValue({
      id: "fy", isClosed: false, startDate: new Date("2024-01-01"), endDate: new Date("2024-12-31"), periods: [{ id: "p1", status: "CLOSED" }],
    });
    prismaMock.journal.findFirst.mockResolvedValueOnce({ id: "j_draft" });
    await expect(closeFiscalYear({ companyId: "c", userId: "u", fiscalYearId: "fy" })).rejects.toThrow("Masih ada jurnal belum diposting");

    prismaMock.journal.findFirst.mockResolvedValue(null);
    prismaMock.bankStatementLine.findFirst.mockResolvedValueOnce({ id: "l" });
    await expect(closeFiscalYear({ companyId: "c", userId: "u", fiscalYearId: "fy" })).rejects.toThrow("Masih ada baris bank belum direkonsiliasi");
    expect(postJournal).not.toHaveBeenCalled();
=======
import { closeFiscalYear, importBankStatement, reconcileStatementLine, runStraightLineDepreciation, disposeFixedAsset } from "../treasury";
const mockDb = {
  bankAccount: { findFirst: jest.fn() },
  bankStatement: { create: jest.fn() },
  bankStatementLine: { findFirst: jest.fn(), update: jest.fn() },
  fixedAsset: { findFirst: jest.fn(), update: jest.fn() },
  fiscalPeriod: { findFirst: jest.fn(), updateMany: jest.fn() },
  fiscalYear: { findFirst: jest.fn(), update: jest.fn() },
  journalLine: { findMany: jest.fn() },
  account: { findMany: jest.fn() },
  journal: { findUnique: jest.fn(), create: jest.fn() },
  $transaction: jest.fn(),
};
jest.mock("@/lib/db", () => ({ prisma: new Proxy({}, { get: (_t, k) => mockDb[k as keyof typeof mockDb] }) }));
jest.mock("@/lib/document-number", () => ({ nextDocumentNumber: jest.fn(async () => "JE/1") }));
const date = new Date("2026-01-31");
const asset = { id: "a", code: "A", name: "Asset", acquisitionDate: new Date("2025-01-01"), acquisitionCost: "1200", residualValue: "0", usefulLifeMonths: 12, accumulatedDep: "0", bookValue: "1200" };
beforeEach(() => {
  jest.resetAllMocks();
  mockDb.$transaction.mockImplementation(async fn => fn(mockDb));
  mockDb.account.findMany.mockResolvedValue(["6200", "1210", "4100", "3200", "1110", "1200", "6100"].map(code => ({ id: code, code, isActive: true })));
  mockDb.fiscalPeriod.findFirst.mockResolvedValue({ id: "p", status: "OPEN", startDate: new Date("2026-01-01"), endDate: date, fiscalYear: { isClosed: false } });
  mockDb.fixedAsset.findFirst.mockResolvedValue(asset);
  mockDb.journal.findUnique.mockResolvedValue(null);
  mockDb.journal.create.mockResolvedValue({ id: "j" });
  mockDb.fixedAsset.update.mockResolvedValue({ id: "a" });
  mockDb.fiscalYear.findFirst.mockResolvedValue({ id: "y", name: "2026", startDate: new Date("2026-01-01"), endDate: date, isClosed: false, periods: [{ id: "p", status: "OPEN" }] });
  mockDb.journalLine.findMany.mockResolvedValue([{ accountId: "4100", account: { code: "4100", type: "REVENUE" }, debit: "0", credit: "500" }]);
});
describe("depreciation", () => {
  it("rejects missing asset", async () => {
    mockDb.fixedAsset.findFirst.mockResolvedValue(null);
    await expect(runStraightLineDepreciation("c", "a", "u", date)).rejects.toThrow("Aset tidak ditemukan");
  });
  it("posts period-stable journal before asset mutation", async () => {
    await runStraightLineDepreciation("c", "a", "u", date);
    expect(mockDb.journal.create.mock.calls[0][0].data.idempotencyKey).toBe("dep:a:p");
    expect(mockDb.fixedAsset.update.mock.calls[0][0].data.accumulatedDep).toBe("100.00");
    expect(mockDb.journal.create.mock.invocationCallOrder[0]).toBeLessThan(mockDb.fixedAsset.update.mock.invocationCallOrder[0]);
    expect(mockDb.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
  });
  it("rejects duplicate period without updating asset", async () => {
    mockDb.journal.findUnique.mockResolvedValue({ id: "duplicate" });
    await expect(runStraightLineDepreciation("c", "a", "u", date)).rejects.toThrow("sudah disusutkan");
    expect(mockDb.fixedAsset.update).not.toHaveBeenCalled();
  });
  it("journal failure prevents mutation", async () => {
    mockDb.journal.create.mockRejectedValue(new Error("post fail"));
    await expect(runStraightLineDepreciation("c", "a", "u", date)).rejects.toThrow("post fail");
    expect(mockDb.fixedAsset.update).not.toHaveBeenCalled();
  });
  it("caps final depreciation at residual", async () => {
    mockDb.fixedAsset.findFirst.mockResolvedValue({ ...asset, accumulatedDep: "1199.99", bookValue: "0.01" });
    await runStraightLineDepreciation("c", "a", "u", date);
    expect(mockDb.fixedAsset.update.mock.calls[0][0].data.bookValue).toBe("0.00");
  });
  it("rejects missing period", async () => {
    mockDb.fiscalPeriod.findFirst.mockResolvedValue(null);
    await expect(runStraightLineDepreciation("c", "a", "u", date)).rejects.toThrow("Periode");
  });
});
describe("disposal", () => {
  it("journal failure prevents asset disposal", async () => {
    mockDb.journal.create.mockRejectedValue(new Error("post fail"));
    await expect(disposeFixedAsset({ companyId: "c", userId: "u", assetId: "a" })).rejects.toThrow("post fail");
    expect(mockDb.fixedAsset.update).not.toHaveBeenCalled();
  });
});
describe("fiscal closing", () => {
  const close = () => closeFiscalYear({ companyId: "c", userId: "u", fiscalYearId: "y" });
  it("posts before closing periods in single serializable transaction", async () => {
    await close();
    expect(mockDb.$transaction).toHaveBeenCalledTimes(1);
    expect(mockDb.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
    expect(mockDb.journal.create.mock.invocationCallOrder[0]).toBeLessThan(mockDb.fiscalPeriod.updateMany.mock.invocationCallOrder[0]);
    expect(mockDb.fiscalYear.update).toHaveBeenCalledWith({ where: { id: "y" }, data: { isClosed: true } });
  });
  it("posting failure leaves periods and year unchanged", async () => {
    mockDb.journal.create.mockRejectedValue(new Error("post fail"));
    await expect(close()).rejects.toThrow("post fail");
    expect(mockDb.fiscalPeriod.updateMany).not.toHaveBeenCalled();
    expect(mockDb.fiscalYear.update).not.toHaveBeenCalled();
  });
  it("closes empty year without creating empty journal", async () => {
    mockDb.journalLine.findMany.mockResolvedValue([]);
    await close();
    expect(mockDb.journal.create).not.toHaveBeenCalled();
    expect(mockDb.fiscalPeriod.updateMany).toHaveBeenCalled();
  });
  it("normalizes contra income balance without negative lines", async () => {
    mockDb.journalLine.findMany.mockResolvedValue([{ accountId: "4100", account: { code: "4100", type: "REVENUE" }, debit: "500", credit: "0" }]);
    await close();
    expect(mockDb.journal.create.mock.calls[0][0].data.lines.create[0].credit).toBe("500.00");
  });
});
describe("bank reconciliation", () => {
  beforeEach(() => {
    mockDb.bankAccount.findFirst.mockResolvedValue({ id: "b", glAccountId: "1110" });
    mockDb.bankStatementLine.findFirst.mockResolvedValue(null).mockResolvedValueOnce({ id: "s", amount: "150", isReconciled: false, statement: { bankAccount: { id: "b", glAccountId: "1110" } } });
    mockDb.journalLine.findMany.mockResolvedValue([{ id: "jl", accountId: "1110", debit: "150", credit: "0", journal: { status: "POSTED" } }]);
  });
  it("requires actual posted GL line ID with matching signed amount", async () => {
    await reconcileStatementLine("c", "s", "jl");
    expect(mockDb.bankStatementLine.update).toHaveBeenCalledWith({ where: { id: "s" }, data: { isReconciled: true, matchedRef: "jl" } });
    expect(mockDb.journalLine.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: "jl", accountId: "1110", journal: { companyId: "c", status: "POSTED" } }) }));
  });
  it("rejects nonexistent reference", async () => {
    mockDb.journalLine.findMany.mockResolvedValue([]);
    await expect(reconcileStatementLine("c", "s", "fake")).rejects.toThrow();
    expect(mockDb.bankStatementLine.update).not.toHaveBeenCalled();
  });
  it("rejects amount mismatch", async () => {
    mockDb.journalLine.findMany.mockResolvedValue([{ id: "jl", accountId: "1110", debit: "149", credit: "0" }]);
    await expect(reconcileStatementLine("c", "s", "jl")).rejects.toThrow("Jumlah");
  });
  it("rejects reused journal line", async () => {
    mockDb.bankStatementLine.findFirst.mockResolvedValueOnce({ id: "s", amount: "150", statement: { bankAccount: { glAccountId: "1110" } } }).mockResolvedValueOnce({ id: "other" });
    await expect(reconcileStatementLine("c", "s", "jl")).rejects.toThrow("sudah");
  });
  it("validates statement saldo on import", async () => {
    await expect(importBankStatement({ companyId: "c", bankAccountId: "b", statementDate: date, openingBalance: 10, closingBalance: 20, lines: [{ lineDate: date, amount: 5 }] })).rejects.toThrow("Saldo");
    expect(mockDb.bankStatement.create).not.toHaveBeenCalled();
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
  });
});
