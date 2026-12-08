import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { conflict, notFound, validationError } from "@/lib/errors";
<<<<<<< HEAD
import { money, toPrismaMoney } from "@/lib/money";
import {
  lockLedger,
  postFiscalYearClosingJournal,
  postJournal,
} from "@/server/services/accounting";
=======
import { money, sumMoney, toPrismaMoney } from "@/lib/money";
import { postJournal } from "@/server/services/accounting";
import { newIdempotencyKey } from "@/lib/idempotency";
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b

export async function createBankAccount(input: {
  companyId: string;
  code: string;
  name: string;
  bankName?: string;
  accountNumber?: string;
  glAccountCode?: string;
}) {
  if (!input.code.trim() || !input.name.trim()) {
    throw validationError("Kode dan nama rekening wajib");
  }
  let glAccountId: string | undefined;
  if (input.glAccountCode) {
    const gl = await prisma.account.findUnique({
      where: {
        companyId_code: {
          companyId: input.companyId,
          code: input.glAccountCode,
        },
      },
    });
    glAccountId = gl?.id;
  }
  return prisma.bankAccount.create({
    data: {
      companyId: input.companyId,
      code: input.code.trim(),
      name: input.name.trim(),
      bankName: input.bankName,
      accountNumber: input.accountNumber,
      glAccountId,
    },
  });
}

export async function updateBankAccount(input: {
  companyId: string;
  id: string;
  name?: string;
  bankName?: string;
  accountNumber?: string;
  glAccountCode?: string | null;
  isActive?: boolean;
}) {
  const account = await prisma.bankAccount.findFirst({
    where: { id: input.id, companyId: input.companyId },
  });
  if (!account) throw notFound("Rekening tidak ditemukan");
  let glAccountId = account.glAccountId;
  if (input.glAccountCode === null) glAccountId = null;
  else if (input.glAccountCode) {
    const gl = await prisma.account.findUnique({
      where: {
        companyId_code: {
          companyId: input.companyId,
          code: input.glAccountCode,
        },
      },
    });
    glAccountId = gl?.id ?? null;
  }
  return prisma.bankAccount.update({
    where: { id: account.id },
    data: {
      name: input.name?.trim() || account.name,
      bankName: input.bankName ?? account.bankName,
      accountNumber: input.accountNumber ?? account.accountNumber,
      glAccountId,
      isActive: input.isActive ?? account.isActive,
    },
  });
}

export async function importBankStatement(input: {
  companyId: string;
  bankAccountId: string;
  statementDate: Date;
  openingBalance: number | string;
  closingBalance: number | string;
  lines: Array<{
    lineDate: Date;
    description?: string;
    amount: number | string;
  }>;
}) {
  const account = await prisma.bankAccount.findFirst({
    where: { id: input.bankAccountId, companyId: input.companyId },
  });
  if (!account) throw notFound("Rekening tidak ditemukan");
  if (!input.lines.length) throw validationError("Minimal 1 baris statement");

  const lineSum = sumMoney(input.lines.map((l) => l.amount));
  const opening = money(input.openingBalance);
  const closing = money(input.closingBalance);
  if (!opening.plus(lineSum).equals(closing)) {
    throw validationError(
      `Saldo statement tidak balance: ${opening.toFixed(2)} + ${lineSum.toFixed(2)} != ${closing.toFixed(2)}`,
    );
  }

  return prisma.bankStatement.create({
    data: {
      bankAccountId: input.bankAccountId,
      statementDate: input.statementDate,
      openingBalance: toPrismaMoney(money(input.openingBalance)),
      closingBalance: toPrismaMoney(money(input.closingBalance)),
      lines: {
        create: input.lines.map((l) => ({
          lineDate: l.lineDate,
          description: l.description,
          amount: toPrismaMoney(money(l.amount)),
        })),
      },
    },
    include: { lines: true },
  });
}

export async function reconcileStatementLine(
  companyId: string,
  lineId: string,
  matchedRef: string,
) {
  if (!matchedRef?.trim()) throw validationError("matchedRef wajib: id journal line yang cocok");
  return prisma.$transaction(async (tx) => {
  const line = await tx.bankStatementLine.findFirst({
    where: { id: lineId, statement: { bankAccount: { companyId } } },
    include: { statement: { include: { bankAccount: true } } },
  });
  if (!line) throw notFound("Baris statement tidak ditemukan");
  if (line.isReconciled) throw conflict("Baris sudah direconcile");

  const glAccountId = line.statement.bankAccount.glAccountId;
  if (!glAccountId) {
    throw validationError("Bank account belum punya akun GL; set glAccountCode dulu");
  }

  const candidates = await tx.journalLine.findMany({
    where: {
      id: matchedRef,
      accountId: glAccountId,
      journal: { companyId, status: "POSTED" },
    },
  });
  const amount = money(line.amount);
  const match = candidates.find((c) => {
    const signed = money(c.debit).minus(money(c.credit));
    return signed.equals(amount);
  });
  if (!match) {
    throw notFound(
      `Jumlah jurnal line ${matchedRef} tidak ditemukan / tidak cocok`,
    );
  }

  const used = await tx.bankStatementLine.findFirst({
    where: { matchedRef, isReconciled: true },
  });
  if (used) throw conflict("Jurnal line sudah dipakai reconcile lain");

  return tx.bankStatementLine.update({
    where: { id: line.id },
    data: { isReconciled: true, matchedRef },
  });
  }, { isolationLevel: "Serializable" });
}

export async function listReconcilableLines(companyId: string) {
  const bankAccounts = await prisma.bankAccount.findMany({
    where: { companyId },
    select: { glAccountId: true },
  });
  const glIds = bankAccounts
    .map((b) => b.glAccountId)
    .filter((v): v is string => Boolean(v));
  if (!glIds.length) return [];
  const lines = await prisma.journalLine.findMany({
    where: { accountId: { in: glIds }, journal: { companyId, status: "POSTED" } },
    include: { journal: { select: { number: true } } },
    orderBy: { id: "asc" },
  });
  const used = await prisma.bankStatementLine.findMany({
    where: { matchedRef: { in: lines.map((l) => l.id) }, isReconciled: true },
    select: { matchedRef: true },
  });
  const usedSet = new Set(used.map((u) => u.matchedRef));
  return lines
    .filter((l) => !usedSet.has(l.id))
    .map((l) => ({
      id: l.id,
      accountId: l.accountId,
      journalNumber: l.journal.number,
      description: l.description,
      amount: money(l.debit).minus(money(l.credit)).toString(),
    }));
}

export async function unreconcileStatementLine(
  companyId: string,
  lineId: string,
) {
  const line = await prisma.bankStatementLine.findFirst({
    where: { id: lineId, statement: { bankAccount: { companyId } } },
  });
  if (!line) throw notFound("Baris statement tidak ditemukan");
  return prisma.bankStatementLine.update({
    where: { id: lineId },
    data: { isReconciled: false, matchedRef: null },
  });
}

export async function createBudget(input: {
  companyId: string;
  name: string;
  year: number;
  lines: Array<{ accountCode: string; period: number; amount: number | string }>;
}) {
  if (!input.lines.length) throw validationError("Minimal 1 baris budget");
  return prisma.budget.create({
    data: {
      companyId: input.companyId,
      name: input.name,
      year: input.year,
      status: "DRAFT",
      lines: {
        create: input.lines.map((l) => ({
          accountCode: l.accountCode,
          period: l.period,
          amount: toPrismaMoney(money(l.amount)),
        })),
      },
    },
    include: { lines: true },
  });
}

export async function approveBudget(companyId: string, id: string) {
  const budget = await prisma.budget.findFirst({
    where: { id, companyId },
  });
  if (!budget) throw notFound("Budget tidak ditemukan");
  if (budget.status !== "DRAFT") throw conflict("Hanya DRAFT yang bisa disetujui");
  return prisma.budget.update({
    where: { id },
    data: { status: "APPROVED" },
  });
}

export async function getBudgetVsActual(companyId: string, budgetId: string) {
  const budget = await prisma.budget.findFirst({
    where: { id: budgetId, companyId },
    include: { lines: true },
  });
  if (!budget) throw notFound("Budget tidak ditemukan");

  const yearStart = new Date(Date.UTC(budget.year, 0, 1));
  const yearEnd = new Date(Date.UTC(budget.year, 11, 31, 23, 59, 59, 999));
  const codes = [...new Set(budget.lines.map((l) => l.accountCode))];
  const accounts = await prisma.account.findMany({
    where: { companyId, code: { in: codes } },
  });
  const accountIds = accounts.map((a) => a.id);
  const codeById = new Map(accounts.map((a) => [a.id, a.code]));

  const lines = await prisma.journalLine.findMany({
    where: {
      accountId: { in: accountIds },
      journal: {
        companyId,
        status: "POSTED",
        postingDate: { gte: yearStart, lte: yearEnd },
      },
    },
    include: { journal: true },
  });

  const actualByCodePeriod = new Map<string, number>();
  for (const l of lines) {
    const code = codeById.get(l.accountId);
    if (!code) continue;
    const period = l.journal.postingDate.getUTCMonth() + 1;
    const key = `${code}:${period}`;
    const net = Number(l.debit) - Number(l.credit);
    actualByCodePeriod.set(key, (actualByCodePeriod.get(key) ?? 0) + Math.abs(net));
  }

  const rows = budget.lines.map((bl) => {
    const actual = actualByCodePeriod.get(`${bl.accountCode}:${bl.period}`) ?? 0;
    const budgetAmt = Number(bl.amount);
    return {
      accountCode: bl.accountCode,
      period: bl.period,
      budget: budgetAmt.toFixed(2),
      actual: actual.toFixed(2),
      variance: (budgetAmt - actual).toFixed(2),
    };
  });

  return {
    budget: {
      id: budget.id,
      name: budget.name,
      year: budget.year,
      status: budget.status,
    },
    rows,
  };
}

export async function createFixedAsset(input: {
  companyId: string;
  code: string;
  name: string;
  category?: string;
  acquisitionDate: Date;
  acquisitionCost: number | string;
  residualValue?: number | string;
  usefulLifeMonths: number;
}) {
  const cost = money(input.acquisitionCost);
  return prisma.fixedAsset.create({
    data: {
      companyId: input.companyId,
      code: input.code,
      name: input.name,
      category: input.category,
      acquisitionDate: input.acquisitionDate,
      acquisitionCost: toPrismaMoney(cost),
      residualValue: toPrismaMoney(money(input.residualValue ?? 0)),
      usefulLifeMonths: input.usefulLifeMonths,
      bookValue: toPrismaMoney(cost),
    },
  });
}

export async function runStraightLineDepreciation(
  companyId: string,
  assetId: string,
  userId?: string,
<<<<<<< HEAD
  periodInput: Date = new Date(),
) {
  if (!(periodInput instanceof Date) || !Number.isFinite(periodInput.getTime())) {
    throw validationError("Tanggal penyusutan tidak valid");
  }
  // ponytail: calendar guard uses journal keys; add multi-book ledger when AssetBook exists.
  const period = periodInput.toISOString().slice(0, 7);
  const idempotencyKey = `dep:${assetId}:${period}`;

  const asset = await prisma.fixedAsset.findFirst({
    where: { id: assetId, companyId, isActive: true },
  });
  if (!asset) throw notFound("Aset tidak ditemukan");
  return prisma.$transaction(async (tx) => {
    if (asset.disposedAt) throw conflict("Aset sudah di-dispose");

    const dupe = await tx.journal.findFirst({
      where: {
        companyId,
        sourceModule: "fixed_asset",
        sourceDocType: "FixedAssetDep",
        idempotencyKey,
      },
      select: { id: true },
    });
    if (dupe) throw conflict(`Aset sudah disusutkan untuk periode ${period}`);

    const depreciable = money(asset.acquisitionCost).minus(money(asset.residualValue));
    const monthly = depreciable.div(asset.usefulLifeMonths);
    const nextAccum = money(asset.accumulatedDep).plus(monthly);
    const nextBook = money(asset.acquisitionCost).minus(nextAccum);
    if (nextBook.lt(money(asset.residualValue))) {
      return asset;
    }

    const depAmount = monthly.toFixed(2);
    const updated = await tx.fixedAsset.update({
      where: { id: asset.id },
      data: {
        accumulatedDep: toPrismaMoney(nextAccum),
        bookValue: toPrismaMoney(nextBook),
      },
    });

    const [y, m] = period.split("-").map(Number);
    const postingDate = new Date(Date.UTC(y, m - 1, 1));

=======
  postingDate: Date = new Date(),
) {
  if (!Number.isFinite(postingDate.getTime())) throw validationError("Tanggal tidak valid");
  return prisma.$transaction(async (tx) => {
    const asset = await tx.fixedAsset.findFirst({
      where: { id: assetId, companyId, isActive: true },
    });
    if (!asset) throw notFound("Aset tidak ditemukan");
    if (asset.disposedAt) throw conflict("Aset sudah di-dispose");
    const period = await tx.fiscalPeriod.findFirst({
      where: { fiscalYear: { companyId }, startDate: { lte: postingDate }, endDate: { gte: postingDate } },
      include: { fiscalYear: true },
    });
    if (!period) throw validationError("Periode akuntansi tidak ditemukan");
    if (period.status !== "OPEN" || period.fiscalYear.isClosed) throw conflict("Periode akuntansi sudah ditutup");
    if (postingDate < asset.acquisitionDate) throw validationError("Tanggal sebelum perolehan aset");
    const idempotencyKey = `dep:${asset.id}:${period.id}`;
    if (await tx.journal.findUnique({ where: { companyId_idempotencyKey: { companyId, idempotencyKey } } })) {
      throw conflict("Aset sudah disusutkan untuk periode ini");
    }
    const cost = money(asset.acquisitionCost);
    const residual = money(asset.residualValue);
    const accum = money(asset.accumulatedDep);
    if (!Number.isInteger(asset.usefulLifeMonths) || asset.usefulLifeMonths <= 0 || !cost.isFinite() || !residual.isFinite() || !accum.isFinite() || residual.lt(0) || residual.gt(cost) || accum.lt(0)) {
      throw validationError("Nilai aset tidak valid");
    }
    const remaining = cost.minus(residual).minus(accum);
    if (remaining.lte(0)) throw conflict("Aset sudah habis disusutkan");
    const monthly = cost.minus(residual).div(asset.usefulLifeMonths).toDecimalPlaces(2);
    const amount = monthly.gt(remaining) ? remaining : monthly;
    if (amount.lte(0)) throw validationError("Nilai penyusutan harus positif");
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
    await postJournal(tx, {
      companyId, journalType: "DEPRECIATION", postingDate,
      sourceModule: "fixed_asset", sourceDocType: "FixedAssetDep",
      sourceDocId: `${asset.id}:${period.id}`,
      description: `Penyusutan ${asset.code} ${asset.name}`,
<<<<<<< HEAD
      idempotencyKey,
      postedById: userId,
      postingDate,
=======
      idempotencyKey, postedById: userId,
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
      lines: [
        { accountCode: "6200", debit: amount, description: "Beban penyusutan" },
        { accountCode: "1210", credit: amount, description: "Akumulasi penyusutan" },
      ],
    });
<<<<<<< HEAD

    return updated;
  });
=======
    return tx.fixedAsset.update({
      where: { id: asset.id },
      data: { accumulatedDep: toPrismaMoney(accum.plus(amount)), bookValue: toPrismaMoney(cost.minus(accum).minus(amount)) },
    });
  }, { isolationLevel: "Serializable" });
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
}

export async function disposeFixedAsset(input: {
  companyId: string;
  userId: string;
  assetId: string;
  disposeAmount?: number | string;
}) {
  const asset = await prisma.fixedAsset.findFirst({
    where: { id: input.assetId, companyId: input.companyId, isActive: true },
  });
  if (!asset) throw notFound("Aset tidak ditemukan");
  if (asset.disposedAt) throw conflict("Aset sudah di-dispose");

  const proceeds = money(input.disposeAmount ?? 0);
  const book = money(asset.bookValue);
  const gain = proceeds.minus(book);

  return prisma.$transaction(async (tx) => {
    const lines = [
      { accountCode: "1110", debit: proceeds.toFixed(2), description: "Penerimaan dispose" },
      {
        accountCode: "1210",
        debit: money(asset.accumulatedDep).toFixed(2),
        description: "Hapus akumulasi",
      },
      {
        accountCode: "1200",
        credit: money(asset.acquisitionCost).toFixed(2),
        description: "Hapus aset",
      },
    ];
    if (gain.gt(0)) {
      lines.push({
        accountCode: "4100",
        credit: gain.toFixed(2),
        description: "Laba dispose",
      });
    } else if (gain.lt(0)) {
      lines.push({
        accountCode: "6100",
        debit: gain.abs().toFixed(2),
        description: "Rugi dispose",
      });
    }

    await postJournal(tx, {
      companyId: input.companyId,
      journalType: "DISPOSAL",
      sourceModule: "fixed_asset",
      sourceDocType: "FixedAssetDispose",
      sourceDocId: asset.id,
      description: `Dispose ${asset.code}`,
      idempotencyKey: `dispose:${asset.id}`,
      postedById: input.userId,
<<<<<<< HEAD
      lines,
=======
      lines: lines.filter((l) => money(l.debit ?? l.credit ?? 0).gt(0)),
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
    });

    return tx.fixedAsset.update({
      where: { id: asset.id },
      data: {
        isActive: false,
        disposedAt: new Date(),
        disposeAmount: toPrismaMoney(proceeds),
        bookValue: toPrismaMoney(money(0)),
      },
    });
  });
}

// Fiscal-period status is only mutated under the company ledger lock, inside the same
// transaction as the checks that justify it. Every journal writer in accounting.ts takes the
// same lock before reading period state, so "checklist passed" and "status flipped" cannot be
// split by a concurrent post/draft/reopen.

async function setPeriodStatus(
  tx: Prisma.TransactionClient,
  companyId: string,
  periodId: string,
  from: "OPEN" | "CLOSED" | "LOCKED",
  to: "OPEN" | "CLOSED" | "LOCKED",
) {
  const { count } = await tx.fiscalPeriod.updateMany({
    where: { id: periodId, status: from, fiscalYear: { companyId } },
    data: { status: to },
  });
  if (!count) throw conflict("Status periode berubah, muat ulang dan coba lagi");
  return { id: periodId, status: to };
}

/** Close checklist for [from, to]; throws on the first unresolved item. */
async function assertNoPendingJournals(
  tx: Prisma.TransactionClient,
  companyId: string,
  from: Date,
  to: Date,
  periodIds: string[],
) {
  const pending = await tx.journal.findFirst({
    where: {
      companyId,
      status: { in: ["DRAFT", "PENDING_APPROVAL", "APPROVED"] },
      OR: [{ fiscalPeriodId: { in: periodIds } }, { postingDate: { gte: from, lte: to } }],
    },
    select: { id: true },
  });
  if (pending) throw conflict("Masih ada jurnal belum diposting");
}

async function assertBankReconciled(
  tx: Prisma.TransactionClient,
  companyId: string,
  from: Date,
  to: Date,
) {
  const unreconciled = await tx.bankStatementLine.findFirst({
    where: {
      statement: { bankAccount: { companyId } },
      lineDate: { gte: from, lte: to },
      isReconciled: false,
    },
    select: { id: true },
  });
  if (unreconciled) throw conflict("Masih ada baris bank belum direkonsiliasi");
}

async function readPeriod(tx: Prisma.TransactionClient, companyId: string, periodId: string) {
  const period = await tx.fiscalPeriod.findFirst({
    where: { id: periodId, fiscalYear: { companyId } },
    include: { fiscalYear: { select: { isClosed: true } } },
  });
  if (!period) throw notFound("Periode tidak ditemukan");
  return period;
}

export async function closeFiscalPeriod(companyId: string, periodId: string) {
  return prisma.$transaction(async (tx) => {
    await lockLedger(tx, companyId);
    const period = await readPeriod(tx, companyId, periodId);
    if (period.fiscalYear.isClosed) throw conflict("Tahun fiskal sudah ditutup");
    if (period.status === "LOCKED") throw conflict("Periode terkunci");
    // Drafts carry postingDate but no period yet, so both predicates matter.
    await assertNoPendingJournals(tx, companyId, period.startDate, period.endDate, [period.id]);
    await assertBankReconciled(tx, companyId, period.startDate, period.endDate);
    return setPeriodStatus(tx, companyId, periodId, period.status, "CLOSED");
  });
}

export async function reopenFiscalPeriod(companyId: string, periodId: string) {
  return prisma.$transaction(async (tx) => {
    await lockLedger(tx, companyId);
    const period = await readPeriod(tx, companyId, periodId);
    if (period.status === "LOCKED") throw conflict("Periode terkunci, tidak bisa dibuka");
    if (period.fiscalYear.isClosed) throw conflict("Tahun fiskal sudah ditutup");
    if (period.status === "OPEN") return { id: period.id, status: period.status };
    return setPeriodStatus(tx, companyId, periodId, "CLOSED", "OPEN");
  });
}

export async function lockFiscalPeriod(companyId: string, periodId: string) {
  return prisma.$transaction(async (tx) => {
    await lockLedger(tx, companyId);
    const period = await readPeriod(tx, companyId, periodId);
    if (period.status === "LOCKED") return { id: period.id, status: period.status };
    // Locking freezes whatever is there; pending journals block only the soft close.
    return setPeriodStatus(tx, companyId, periodId, period.status, "LOCKED");
  });
}

export async function closeFiscalYear(input: {
  companyId: string;
  userId: string;
  fiscalYearId: string;
  retainedEarningsCode?: string;
}) {
  return prisma.$transaction(async (tx) => {
<<<<<<< HEAD
    await lockLedger(tx, input.companyId);
    const year = await tx.fiscalYear.findFirst({
      where: { id: input.fiscalYearId, companyId: input.companyId },
      include: { periods: { orderBy: { startDate: "asc" } } },
    });
    if (!year) throw notFound("Tahun fiskal tidak ditemukan");
    if (year.isClosed) throw conflict("Tahun fiskal sudah ditutup");
    if (!year.periods.length) throw conflict("Tahun fiskal belum memiliki periode");
    await assertNoPendingJournals(tx, input.companyId, year.startDate, year.endDate, year.periods.map((p) => p.id));
    await assertBankReconciled(tx, input.companyId, year.startDate, year.endDate);

    const reCode = input.retainedEarningsCode || "3200";
    const plTypes = ["REVENUE", "OTHER_INCOME", "EXPENSE", "COGS", "OTHER_EXPENSE"] as const;

    const lines = await tx.journalLine.findMany({
      where: {
        journal: {
          companyId: input.companyId,
          status: "POSTED",
          postingDate: { gte: year.startDate, lte: year.endDate },
        },
        account: { companyId: input.companyId, type: { in: [...plTypes] } },
=======
  const year = await tx.fiscalYear.findFirst({
    where: { id: input.fiscalYearId, companyId: input.companyId },
    include: { periods: true },
  });
  if (!year) throw notFound("Tahun fiskal tidak ditemukan");
  if (year.isClosed) throw conflict("Tahun fiskal sudah ditutup");

  const reCode = input.retainedEarningsCode || "3200";
  const plTypes = [
    "REVENUE",
    "OTHER_INCOME",
    "EXPENSE",
    "COGS",
    "OTHER_EXPENSE",
  ] as const;

  // Per-account P&L balances for full close
  const lines = await tx.journalLine.findMany({
    where: {
      journal: {
        companyId: input.companyId,
        status: "POSTED",
        postingDate: { gte: year.startDate, lte: year.endDate },
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
      },
      select: { debit: true, credit: true, account: { select: { code: true } } },
    });

    const byAccount = new Map<string, ReturnType<typeof money>>();
    for (const line of lines) {
      const code = line.account.code;
      byAccount.set(code, (byAccount.get(code) ?? money(0)).plus(money(line.credit)).minus(money(line.debit)));
    }

<<<<<<< HEAD
    const closeLines: Array<{ accountCode: string; debit?: string; credit?: string; description: string }> = [];
    let net = money(0);
    for (const [accountCode, balance] of byAccount) {
      if (balance.isZero()) continue;
      closeLines.push({
        accountCode,
        ...(balance.gt(0) ? { debit: balance.toFixed(2) } : { credit: balance.abs().toFixed(2) }),
        description: `Tutup ${accountCode}`,
=======
  const closeLines: Array<{
    accountCode: string;
    debit?: string;
    credit?: string;
    description: string;
  }> = [];
  let net = money(0);

  for (const row of byAccount.values()) {
    if (row.balance.isZero()) continue;
    const isIncome = ["REVENUE", "OTHER_INCOME"].includes(row.type);
    if (isIncome) {
      // close income: debit income, reduce credit balance
      closeLines.push({
        accountCode: row.code,
        ...(row.balance.gt(0) ? { debit: row.balance.toFixed(2) } : { credit: row.balance.abs().toFixed(2) }),
        description: `Tutup ${row.code}`,
      });
      net = net.plus(row.balance);
    } else {
      // close expense: credit expense
      closeLines.push({
        accountCode: row.code,
        ...(row.balance.gt(0) ? { credit: row.balance.toFixed(2) } : { debit: row.balance.abs().toFixed(2) }),
        description: `Tutup ${row.code}`,
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
      });
      net = net.plus(balance);
    }
    if (net.gt(0)) {
      closeLines.push({ accountCode: reCode, credit: net.toFixed(2), description: "Laba ditahan" });
    } else if (net.lt(0)) {
      closeLines.push({ accountCode: reCode, debit: net.abs().toFixed(2), description: "Rugi ditahan" });
    }
<<<<<<< HEAD
    // Close all remaining open periods inside this transaction. Only the dedicated
    // year-end writer may post to the closing period; LOCKED periods stay immutable.
    await tx.fiscalPeriod.updateMany({
      where: { fiscalYearId: year.id, status: "OPEN" },
      data: { status: "CLOSED" },
    });
    if (closeLines.length) {
      if (!net.isZero() && !(await tx.account.findFirst({
        where: { companyId: input.companyId, code: reCode, type: "EQUITY" },
        select: { id: true },
      }))) throw validationError("Akun laba ditahan harus akun ekuitas");
      await postFiscalYearClosingJournal(tx, {
=======

    await postJournal(tx, {
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
        companyId: input.companyId,
        fiscalYearId: year.id,
        postingDate: year.endDate,
        description: `Tutup tahun ${year.name} — roll-forward P&L → ${reCode}`,
        postedById: input.userId,
        lines: closeLines,
      });
<<<<<<< HEAD
    }

    const { count } = await tx.fiscalYear.updateMany({
      where: { id: year.id, companyId: input.companyId, isClosed: false },
      data: { isClosed: true },
    });
    if (!count) throw conflict("Tahun fiskal sudah ditutup");
    return { ...year, isClosed: true };
=======
  }

  await tx.fiscalPeriod.updateMany({
    where: { fiscalYearId: year.id, status: "OPEN" },
    data: { status: "CLOSED" },
  });
  return tx.fiscalYear.update({
    where: { id: year.id },
    data: { isClosed: true },
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
  });
  }, { isolationLevel: "Serializable" });
}

export async function syncBankFeed(input: {
  companyId: string;
  bankAccountId: string;
  provider?: string;
  lines: Array<{
    lineDate: string | Date;
    description?: string;
    amount: number | string;
    externalRef?: string;
  }>;
}) {
  const account = await prisma.bankAccount.findFirst({
    where: { id: input.bankAccountId, companyId: input.companyId },
  });
  if (!account) throw notFound("Rekening bank tidak ditemukan");

  const provider = input.provider || "CSV";
  let feed = await prisma.bankFeed.findFirst({
    where: {
      companyId: input.companyId,
      bankAccountId: account.id,
      provider,
    },
  });
  if (!feed) {
    feed = await prisma.bankFeed.create({
      data: {
        companyId: input.companyId,
        bankAccountId: account.id,
        provider,
        isActive: true,
      },
    });
  }

  const statement = await importBankStatement({
    companyId: input.companyId,
    bankAccountId: account.id,
    statementDate: new Date(),
    openingBalance: 0,
    closingBalance: input.lines.reduce(
      (acc, l) => acc + Number(l.amount || 0),
      0,
    ),
    lines: input.lines.map((l) => ({
      lineDate: new Date(l.lineDate),
      description: l.description || l.externalRef || "Feed",
      amount: l.amount,
    })),
  });

  await prisma.bankFeed.update({
    where: { id: feed.id },
    data: {
      lastSyncAt: new Date(),
      meta: { lastLineCount: input.lines.length },
    },
  });

  return { feed, statement };
}
