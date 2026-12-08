import type { Prisma } from "@/generated/prisma/client";
import { nextDocumentNumber } from "@/lib/document-number";
import { conflict, notFound, validationError } from "@/lib/errors";
import { type Decimal, money, sumMoney, toPrismaMoney } from "@/lib/money";

type Tx = Prisma.TransactionClient;

type JournalLineInput = {
  accountCode: string;
  debit?: string | number | { toString(): string };
  credit?: string | number | { toString(): string };
  description?: string;
  costCenterCode?: string;
  tag?: string;
};

<<<<<<< HEAD
type NormalizedLine = JournalLineInput & { accountCode: string; debit: Decimal; credit: Decimal };

/**
 * Shared posting invariant. Every journal writer and every fiscal-period status mutator must run
 * inside one transaction and take this per-company transaction-scoped advisory lock BEFORE any
 * ledger/period read, so read-then-write sequences (period check → insert, draft claim → post,
 * close checklist → status flip) serialize across all writers. Re-check state after acquiring it.
 */
export async function lockLedger(tx: Tx, companyId: string) {
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${`arunika:ledger:${companyId}`}, 0))`;
}

async function findPostingPeriod(tx: Tx, companyId: string, postingDate: Date, fiscalYearCloseId?: string) {
  if (!Number.isFinite(postingDate.getTime())) throw validationError("Tanggal jurnal tidak valid");
  const period = await tx.fiscalPeriod.findFirst({
    where: {
      fiscalYear: { companyId, ...(fiscalYearCloseId ? { id: fiscalYearCloseId } : {}) },
      startDate: { lte: postingDate },
      endDate: { gte: postingDate },
    },
    include: { fiscalYear: { select: { isClosed: true } } },
  });
  if (!period) throw validationError("Periode akuntansi tidak ditemukan");
  if (period.fiscalYear.isClosed || period.status !== (fiscalYearCloseId ? "CLOSED" : "OPEN")) {
    throw conflict("Periode akuntansi sudah ditutup atau terkunci");
  }
  return period;
}

function normalizeExchangeRate(input: NonNullable<JournalLineInput["debit"]>) {
  const rate = parseMoney(input)?.toDecimalPlaces(8);
  if (!rate?.gt(0)) throw validationError("Kurs harus > 0");
  if (rate.gte("10000000000")) throw validationError("Kurs melebihi batas penyimpanan");
  return rate.toFixed(8);
}

function parseMoney(value: unknown): Decimal | null {
  try {
    if (typeof value === "number" && !Number.isFinite(value)) return null;
    const d = money(value as string | number);
    return d.isFinite() ? d : null;
  } catch {
    return null;
  }
}

/** Rejects malformed lines; drops empty ones; rounds each side to cents BEFORE any balance math. */
function normalizeJournalLines(input: JournalLineInput[]): NormalizedLine[] {
  const out: NormalizedLine[] = [];
  input.forEach((l, i) => {
    const invalid = (why: string) => validationError(`Nilai baris jurnal ke-${i + 1} tidak valid: ${why}`);
    const accountCode = typeof l.accountCode === "string" ? l.accountCode.trim() : "";
    if (!accountCode) throw invalid("kode akun wajib");
    const debit = parseMoney(l.debit ?? 0);
    const credit = parseMoney(l.credit ?? 0);
    if (!debit || !credit) throw invalid("nominal bukan angka");
    if (debit.lt(0) || credit.lt(0)) throw invalid("nominal negatif");
    if (debit.gt(0) && credit.gt(0)) throw invalid("debit dan credit tidak boleh terisi bersamaan");
    const d = debit.toDecimalPlaces(2);
    const c = credit.toDecimalPlaces(2);
    if (d.gte("10000000000000000") || c.gte("10000000000000000")) throw invalid("nominal melebihi batas penyimpanan");
    if (d.isZero() && c.isZero()) return;
    out.push({ ...l, accountCode, debit: d, credit: c });
  });
  return out;
}

function assertBalanced(lines: NormalizedLine[]) {
  if (lines.length < 2) throw validationError("Jurnal minimal 2 baris");
  const totalDebit = lines.reduce((acc, l) => acc.plus(l.debit), money(0));
  const totalCredit = lines.reduce((acc, l) => acc.plus(l.credit), money(0));
  if (!totalDebit.equals(totalCredit)) {
    throw validationError(`Jurnal tidak seimbang: debit ${totalDebit} != credit ${totalCredit}`);
  }
=======
function validateJournalLines(lines: JournalLineInput[]) {
  if (lines.length < 2) throw validationError("Jurnal minimal 2 baris");
  for (const line of lines) {
    const debit = money(line.debit ?? 0);
    const credit = money(line.credit ?? 0);
    if (!line.accountCode?.trim() || !debit.isFinite() || !credit.isFinite() || debit.lt(0) || credit.lt(0) || debit.gt(0) === credit.gt(0) || debit.decimalPlaces() > 2 || credit.decimalPlaces() > 2) {
      throw validationError("Baris jurnal harus memiliki satu debit/credit positif dengan maksimal 2 desimal");
    }
  }
  if (!sumMoney(lines.map(l => l.debit ?? 0)).equals(sumMoney(lines.map(l => l.credit ?? 0)))) {
    throw validationError("Jurnal tidak seimbang");
  }
  return lines;
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
}

async function resolveCostCenters(
  tx: Tx,
  companyId: string,
  lines: JournalLineInput[],
) {
  const codes = [
    ...new Set(
      lines.map((l) => l.costCenterCode?.trim()).filter(Boolean) as string[],
    ),
  ];
  if (!codes.length) return new Map<string, string>();
  const rows = await tx.costCenter.findMany({
    where: { companyId, code: { in: codes }, isActive: true },
  });
  const map = new Map(rows.map((r) => [r.code, r.id]));
  for (const code of codes) {
    if (!map.has(code)) throw validationError(`Cost center ${code} tidak ditemukan`);
  }
  return map;
}

type JournalInput = {
  companyId: string;
  journalType?: string;
  postingDate?: Date;
  sourceModule: string;
  sourceDocType: string;
  sourceDocId: string;
  description: string;
  lines: JournalLineInput[];
  idempotencyKey: string;
  postedById?: string;
  currency?: string;
  exchangeRate?: string | number;
  status?: "DRAFT" | "POSTED";
};

export async function postJournal(tx: Tx, input: JournalInput) {
  await lockLedger(tx, input.companyId);
  return createJournalUnderLock(tx, input);
}

// Dedicated year-close writer. Called only by closeFiscalYear under its ledger lock,
// after the checklist and before the year flag. Ordinary callers cannot opt in via journalType.
export function postFiscalYearClosingJournal(
  tx: Tx,
  input: Pick<JournalInput, "companyId" | "postingDate" | "description" | "lines" | "postedById"> & { fiscalYearId: string },
) {
  return createJournalUnderLock(tx, {
    ...input,
    journalType: "YEAR_END",
    sourceModule: "closing",
    sourceDocType: "FiscalYearClose",
    sourceDocId: input.fiscalYearId,
    idempotencyKey: `yec:${input.fiscalYearId}`,
  }, input.fiscalYearId);
}

async function createJournalUnderLock(tx: Tx, input: JournalInput, fiscalYearCloseId?: string) {
  if (input.idempotencyKey) {
    const existing = await tx.journal.findUnique({
      where: {
        companyId_idempotencyKey: {
          companyId: input.companyId,
          idempotencyKey: input.idempotencyKey,
        },
      },
    });
<<<<<<< HEAD
    if (existing) {
      if (fiscalYearCloseId) {
        // An open fiscal year must not already have a closing receipt. Never
        // bless a legacy partial close or a key collision as a successful close.
        throw conflict("Kunci jurnal tutup tahun sudah digunakan");
      }
      return existing;
    }
  }
=======
    if (existing) return existing;
  }

  const lines = validateJournalLines(input.lines);
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b

  const lines = normalizeJournalLines(input.lines);
  assertBalanced(lines);
  const rate = normalizeExchangeRate(input.exchangeRate ?? 1);
  const status = input.status ?? "POSTED";
  const postingDate = input.postingDate ?? new Date();
<<<<<<< HEAD
  if (!Number.isFinite(postingDate.getTime())) throw validationError("Tanggal jurnal tidak valid");
  // Drafts have no authoritative period until posting. Close checks their posting dates.
  const period = status === "POSTED"
    ? await findPostingPeriod(tx, input.companyId, postingDate, fiscalYearCloseId)
    : undefined;
=======
  if (!Number.isFinite(postingDate.getTime())) throw validationError("Tanggal tidak valid");
  const period = await tx.fiscalPeriod.findFirst({
    where: {
      fiscalYear: { companyId: input.companyId },
      startDate: { lte: postingDate },
      endDate: { gte: postingDate },
    },
    include: { fiscalYear: true },
  });
  if (!period) throw validationError("Periode akuntansi tidak ditemukan");
  if (period.fiscalYear.isClosed) throw conflict("tahun fiskal sudah ditutup");
  if (status === "POSTED" && period.status !== "OPEN") {
    throw conflict("Periode akuntansi sudah ditutup");
  }
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b

  const accountCodes = [...new Set(lines.map((l) => l.accountCode))];
  const accounts = await tx.account.findMany({
    where: { companyId: input.companyId, code: { in: accountCodes } },
  });
  const accountByCode = new Map(accounts.map((a) => [a.code, a]));
  for (const code of accountCodes) {
    if (accountByCode.get(code)?.isActive === false) throw validationError(`Akun ${code} tidak aktif`);
    if (!accountByCode.has(code)) {
      throw validationError(`Akun ${code} tidak ditemukan`);
    }
  }

  const ccMap = await resolveCostCenters(tx, input.companyId, lines);
<<<<<<< HEAD
=======
  const rate = money(input.exchangeRate ?? 1);
  if (!rate.isFinite() || rate.lte(0)) throw validationError("Kurs harus > 0");
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b

  const number = await nextDocumentNumber(tx, input.companyId, "JE");

  return tx.journal.create({
    data: {
      companyId: input.companyId,
      number,
      journalType: input.journalType ?? "AUTO",
      postingDate,
      documentDate: postingDate,
      fiscalPeriodId: period?.id,
      currency: input.currency || "IDR",
      exchangeRate: rate,
      sourceModule: input.sourceModule,
      sourceDocType: input.sourceDocType,
      sourceDocId: input.sourceDocId,
      description: input.description,
      status,
      idempotencyKey: input.idempotencyKey,
      postedById: status === "POSTED" ? input.postedById : undefined,
      postedAt: status === "POSTED" ? new Date() : undefined,
      lines: {
        create: lines.map((l) => ({
          accountId: accountByCode.get(l.accountCode)!.id,
          debit: toPrismaMoney(l.debit),
          credit: toPrismaMoney(l.credit),
          description: l.description,
          costCenterId: l.costCenterCode
            ? ccMap.get(l.costCenterCode.trim())
            : undefined,
          tag: l.tag?.trim() || undefined,
        })),
      },
    },
    include: { lines: { include: { account: true, costCenter: true } } },
  });
}

export async function postFromRule(
  tx: Tx,
  input: {
    companyId: string;
    sourceEvent: string;
    sourceDocType: string;
    sourceDocId: string;
    description: string;
    amount: string | number;
    taxAmount?: string | number;
    idempotencyKey: string;
    postedById?: string;
    /** Extra lines for COGS variance etc. */
    extraLines?: JournalLineInput[];
  },
) {
  const rule = await tx.postingRule.findFirst({
    where: {
      companyId: input.companyId,
      sourceEvent: input.sourceEvent,
      isActive: true,
    },
    include: {
      versions: {
        where: {
          effectiveFrom: { lte: new Date() },
          OR: [{ effectiveTo: null }, { effectiveTo: { gte: new Date() } }],
        },
        orderBy: { version: "desc" },
        take: 1,
      },
    },
  });

  if (!rule || rule.versions.length === 0) {
<<<<<<< HEAD
    throw validationError(`Aturan posting ${input.sourceEvent} tidak ditemukan`);
=======
    throw conflict(
      `Posting rule ${input.companyId}:${input.sourceEvent} tidak ditemukan / tidak aktif`,
    );
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
  }

  const config = rule.versions[0].config as {
    lines: Array<{
      side: "DEBIT" | "CREDIT";
      accountCode: string;
      tax?: boolean;
    }>;
  };

  const base = money(input.amount);
  const tax = money(input.taxAmount ?? 0);
  const gross = base.plus(tax);

  if (input.sourceEvent === "sales_invoice.issue") {
    return postJournal(tx, {
      companyId: input.companyId,
      sourceModule: "auto",
      sourceDocType: input.sourceDocType,
      sourceDocId: input.sourceDocId,
      description: input.description,
      idempotencyKey: input.idempotencyKey,
      postedById: input.postedById,
      lines: [
        { accountCode: "1120", debit: gross },
        { accountCode: "4100", credit: base },
        ...(tax.gt(0) ? [{ accountCode: "2120", credit: tax }] : []),
      ],
    });
  }

  if (input.sourceEvent === "supplier_bill.open") {
    return postJournal(tx, {
      companyId: input.companyId,
      sourceModule: "auto",
      sourceDocType: input.sourceDocType,
      sourceDocId: input.sourceDocId,
      description: input.description,
      idempotencyKey: input.idempotencyKey,
      postedById: input.postedById,
      lines: [
        { accountCode: "2110", debit: base },
        ...(tax.gt(0) ? [{ accountCode: "1140", debit: tax }] : []),
        { accountCode: "2100", credit: gross },
      ],
    });
  }

  if (input.sourceEvent === "credit_note.issue") {
    return postJournal(tx, {
      companyId: input.companyId,
      sourceModule: "auto",
      sourceDocType: input.sourceDocType,
      sourceDocId: input.sourceDocId,
      description: input.description,
      idempotencyKey: input.idempotencyKey,
      postedById: input.postedById,
      lines: [
        { accountCode: "4100", debit: base },
        ...(tax.gt(0) ? [{ accountCode: "2120", debit: tax }] : []),
        { accountCode: "1120", credit: gross },
      ],
    });
  }

  if (input.sourceEvent === "debit_note.issue") {
    return postJournal(tx, {
      companyId: input.companyId,
      sourceModule: "auto",
      sourceDocType: input.sourceDocType,
      sourceDocId: input.sourceDocId,
      description: input.description,
      idempotencyKey: input.idempotencyKey,
      postedById: input.postedById,
      lines: [
        { accountCode: "2100", debit: base },
        { accountCode: "1130", credit: base },
      ],
    });
  }

  // delivery_order.post: COGS with optional variance lines
  if (input.sourceEvent === "delivery_order.post") {
    const lines: JournalLineInput[] = [
      { accountCode: "5100", debit: base, description: "COGS" },
      { accountCode: "1130", credit: base, description: "Inventory out" },
      ...(input.extraLines ?? []),
    ];
    // rebalance if extra lines shift totals — fold variance into inventory
    const d = sumMoney(lines.map((l) => l.debit ?? 0));
    const c = sumMoney(lines.map((l) => l.credit ?? 0));
    if (!d.equals(c)) {
      const diff = d.minus(c);
      if (diff.gt(0)) {
        lines.push({
          accountCode: "1130",
          credit: diff,
          description: "COGS balance",
        });
      } else {
        lines.push({
          accountCode: "5100",
          debit: diff.abs(),
          description: "COGS balance",
        });
      }
    }
    return postJournal(tx, {
      companyId: input.companyId,
      sourceModule: "auto",
      sourceDocType: input.sourceDocType,
      sourceDocId: input.sourceDocId,
      description: input.description,
      lines,
      idempotencyKey: input.idempotencyKey,
      postedById: input.postedById,
    });
  }

  const lines = config.lines.filter(l => !l.tax || tax.gt(0)).map((l) => {
    const amount = l.tax ? tax : base;
    return {
      accountCode: l.accountCode,
      debit: l.side === "DEBIT" ? amount : 0,
      credit: l.side === "CREDIT" ? amount : 0,
    };
  });

  return postJournal(tx, {
<<<<<<< HEAD
    companyId: input.companyId,
    sourceModule: "auto",
    sourceDocType: input.sourceDocType,
    sourceDocId: input.sourceDocId,
    description: input.description,
    lines,
    idempotencyKey: input.idempotencyKey,
    postedById: input.postedById,
  });
=======
      companyId: input.companyId,
      sourceModule: "auto",
      sourceDocType: input.sourceDocType,
      sourceDocId: input.sourceDocId,
      description: input.description,
      lines,
      idempotencyKey: input.idempotencyKey,
      postedById: input.postedById,
    });
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
}

export async function postManualJournal(input: {
  companyId: string;
  userId: string;
  description: string;
  postingDate?: Date;
  lines: JournalLineInput[];
  idempotencyKey?: string;
  currency?: string;
  exchangeRate?: string | number;
  status?: "DRAFT" | "POSTED";
}) {
  const { prisma } = await import("@/lib/db");
  return prisma.$transaction((tx) =>
    postJournal(tx, {
      companyId: input.companyId,
      journalType: "MANUAL",
      postingDate: input.postingDate,
      sourceModule: "manual",
      sourceDocType: "ManualJournal",
      sourceDocId: input.idempotencyKey || `manual-${Date.now()}`,
      description: input.description || "Jurnal manual",
      lines: input.lines,
      idempotencyKey:
        input.idempotencyKey || `manual:${input.companyId}:${Date.now()}`,
      postedById: input.userId,
      currency: input.currency,
      exchangeRate: input.exchangeRate,
      status: input.status ?? "POSTED",
    }),
  );
}

export async function saveDraftJournal(input: {
  companyId: string;
  userId: string;
  description: string;
  postingDate?: Date;
  lines: JournalLineInput[];
  currency?: string;
  exchangeRate?: string | number;
  journalId?: string;
}) {
  const { prisma } = await import("@/lib/db");

  if (input.journalId) {
    return prisma.$transaction(async (tx) => {
<<<<<<< HEAD
      await lockLedger(tx, input.companyId);
      const existing = await readDraft(tx, input.companyId, input.journalId!);
      const lines = normalizeJournalLines(input.lines);
      assertBalanced(lines);
      const rate = normalizeExchangeRate(input.exchangeRate ?? existing.exchangeRate);
=======
      const existing = await tx.journal.findFirst({
        where: {
          id: input.journalId,
          companyId: input.companyId,
          status: "DRAFT",
        },
      });
      if (!existing) throw notFound("Draft jurnal tidak ditemukan");

      const lines = validateJournalLines(input.lines);
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b

      const accountCodes = [...new Set(lines.map((l) => l.accountCode))];
      const accounts = await tx.account.findMany({
        where: { companyId: input.companyId, code: { in: accountCodes } },
      });
      const accountByCode = new Map(accounts.map((a) => [a.code, a]));
      for (const code of accountCodes) {
        if (accountByCode.get(code)?.isActive === false) throw validationError(`Akun ${code} tidak aktif`);
        if (!accountByCode.has(code)) {
          throw validationError(`Akun ${code} tidak ditemukan`);
        }
      }
      const ccMap = await resolveCostCenters(tx, input.companyId, lines);
      const postingDate = input.postingDate ?? existing.postingDate;
<<<<<<< HEAD
      if (!Number.isFinite(postingDate.getTime())) throw validationError("Tanggal jurnal tidak valid");
=======
      if (!Number.isFinite(postingDate.getTime())) throw validationError("Tanggal tidak valid");
      const rate = money(input.exchangeRate ?? existing.exchangeRate);
      if (!rate.isFinite() || rate.lte(0)) throw validationError("Kurs harus > 0");
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b

      await tx.journalLine.deleteMany({ where: { journalId: existing.id } });
      return tx.journal.update({
        where: { id: existing.id, companyId: input.companyId, status: "DRAFT" },
        data: {
          description: input.description || existing.description,
          postingDate,
          documentDate: postingDate,
          fiscalPeriodId: null,
          currency: input.currency || existing.currency,
<<<<<<< HEAD
          exchangeRate: rate,
=======
          exchangeRate: toPrismaMoney(rate),
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
          lines: {
            create: lines.map((l) => ({
              accountId: accountByCode.get(l.accountCode)!.id,
              debit: toPrismaMoney(l.debit),
              credit: toPrismaMoney(l.credit),
              description: l.description,
              costCenterId: l.costCenterCode
                ? ccMap.get(l.costCenterCode.trim())
                : undefined,
              tag: l.tag?.trim() || undefined,
            })),
          },
        },
        include: { lines: { include: { account: true, costCenter: true } } },
      });
    });
  }

  return postManualJournal({ ...input, status: "DRAFT" });
}

async function readDraft(tx: Tx, companyId: string, id: string) {
  const draft = await tx.journal.findFirst({ where: { id, companyId }, include: { lines: true } });
  if (!draft) throw notFound("Draft jurnal tidak ditemukan");
  if (draft.status !== "DRAFT") throw conflict("Jurnal bukan draft");
  return draft;
}

export async function postDraftJournal(input: {
  companyId: string;
  userId: string;
  journalId: string;
}) {
  const { prisma } = await import("@/lib/db");
  return prisma.$transaction(async (tx) => {
<<<<<<< HEAD
    await lockLedger(tx, input.companyId);
    const draft = await readDraft(tx, input.companyId, input.journalId);
    assertBalanced(normalizeJournalLines(draft.lines.map(({ accountId, debit, credit }) => ({
      accountCode: accountId, debit, credit,
    }))));
    normalizeExchangeRate(draft.exchangeRate);
    const period = await findPostingPeriod(tx, input.companyId, draft.postingDate);
=======
    const draft = await tx.journal.findFirst({
      where: {
        id: input.journalId,
        companyId: input.companyId,
        status: "DRAFT",
      },
      include: { lines: true },
    });
    if (!draft) throw notFound("Draft jurnal tidak ditemukan");
    validateJournalLines(
      draft.lines.map((l) => ({
        accountCode: l.accountId,
        debit: l.debit,
        credit: l.credit,
      })),
    );

    const accountIds = [...new Set(draft.lines.map(l => l.accountId))];
    const accounts = await tx.account.findMany({ where: { companyId: input.companyId, id: { in: accountIds }, isActive: true } });
    if (accountIds.some(id => !accounts.some(a => a.id === id))) throw validationError("Akun jurnal tidak ditemukan / tidak aktif");
    const rate = money(draft.exchangeRate);
    if (!rate.isFinite() || rate.lte(0)) throw validationError("Kurs harus > 0");
    if (!Number.isFinite(draft.postingDate.getTime())) throw validationError("Tanggal tidak valid");
    const period = await tx.fiscalPeriod.findFirst({
      where: {
        fiscalYear: { companyId: input.companyId },
        startDate: { lte: draft.postingDate },
        endDate: { gte: draft.postingDate },
      },
      include: { fiscalYear: true },
    });
    if (!period) throw validationError("Periode akuntansi tidak ditemukan");
    if (period.fiscalYear.isClosed) throw conflict("tahun fiskal sudah ditutup");
    if (period.status !== "OPEN") {
      throw conflict("Periode akuntansi sudah ditutup");
    }
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b

    return tx.journal.update({
      where: { id: draft.id, companyId: input.companyId, status: "DRAFT" },
      data: {
        status: "POSTED",
        postedById: input.userId,
        postedAt: new Date(),
        fiscalPeriodId: period.id,
      },
      include: { lines: { include: { account: true, costCenter: true } } },
    });
  });
}

export async function reverseJournal(input: {
  companyId: string;
  userId: string;
  journalId: string;
  description?: string;
}) {
  const { prisma } = await import("@/lib/db");

  return prisma.$transaction(async (tx) => {
    await lockLedger(tx, input.companyId);
    const original = await tx.journal.findFirst({
      where: { id: input.journalId, companyId: input.companyId },
      include: {
        lines: { include: { account: true, costCenter: true } },
      },
    });
    if (!original) throw notFound("Jurnal tidak ditemukan");
    if (original.status !== "POSTED") {
      throw conflict("Hanya jurnal POSTED yang bisa direverse");
    }
    if (original.sourceDocType === "FiscalYearClose" && original.sourceModule === "closing") {
      throw conflict("Jurnal tutup tahun tidak dapat direverse");
    }
    // Subledger must move through its own service, not a bare GL reversal.
    if (original.sourceDocType && ["CreditNote", "CustomerPayment", "SupplierPayment"].includes(original.sourceDocType)) {
      throw conflict("Jurnal subledger harus direverse dari dokumen sumber");
    }
    const existing = await tx.journal.findFirst({
      where: { companyId: input.companyId, reversalOfId: original.id },
    });
    if (existing) throw conflict("Jurnal sudah direverse");

    const reverse = await createJournalUnderLock(tx, {
      companyId: input.companyId,
      journalType: "REVERSAL",
      postingDate: new Date(),
      sourceModule: "manual",
      sourceDocType: "JournalReversal",
      sourceDocId: original.id,
      description:
        input.description ||
        `Reversal ${original.number}: ${original.description || ""}`,
      idempotencyKey: `rev:${original.id}`,
      postedById: input.userId,
      currency: original.currency,
      exchangeRate: original.exchangeRate.toString(),
      lines: original.lines.map((l) => ({
        accountCode: l.account.code,
        debit: l.credit,
        credit: l.debit,
        description: `REV ${l.description || ""}`.trim(),
        costCenterCode: l.costCenter?.code,
        tag: l.tag || undefined,
      })),
    });

    await tx.journal.update({
      where: { id: reverse.id },
      data: { reversalOfId: original.id },
    });

    return reverse;
  });
}

export async function getJournalDetail(companyId: string, id: string) {
  const { prisma } = await import("@/lib/db");
  const journal = await prisma.journal.findFirst({
    where: { id, companyId },
    include: {
      lines: {
        include: { account: true, costCenter: true },
        orderBy: { id: "asc" },
      },
      fiscalPeriod: true,
      reversalOf: true,
      reversals: true,
    },
  });
  if (!journal) throw notFound("Jurnal tidak ditemukan");
  return journal;
}
