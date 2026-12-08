import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import { nextDocumentNumber } from "@/lib/document-number";
import { notFound, validationError } from "@/lib/errors";
import { money, toPrismaMoney } from "@/lib/money";

export async function getEffectiveTaxCode(
  companyId: string,
  code: string,
  onDate = new Date(),
) {
  return prisma.taxCode.findFirst({
    where: {
      companyId,
      code,
      isActive: true,
      effectiveFrom: { lte: onDate },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: onDate } }],
    },
    orderBy: { effectiveFrom: "desc" },
  });
}

export async function createTaxDocument(input: {
  companyId: string;
  docType: string;
  taxType: "PPN" | "PPH21" | "PPH22" | "PPH23" | "PPH4_2" | "PPH26" | "OTHER";
  partnerName?: string;
  partnerNpwp?: string;
  dpp: number | string;
  taxAmount: number | string;
  documentDate?: Date;
  taxPeriod?: string;
  sourceDocType?: string;
  sourceDocId?: string;
  notes?: string;
}) {
  const dpp = money(input.dpp);
  const taxAmount = money(input.taxAmount);
  if (dpp.lt(0) || taxAmount.lt(0)) {
    throw validationError("DPP/pajak tidak valid");
  }

  return prisma.$transaction(async (tx) => {
    const number = await nextDocumentNumber(tx, input.companyId, "TAX");
    return tx.taxDocument.create({
      data: {
        companyId: input.companyId,
        number,
        docType: input.docType,
        taxType: input.taxType,
        status: "ISSUED",
        partnerName: input.partnerName,
        partnerNpwp: input.partnerNpwp,
        dpp: toPrismaMoney(dpp),
        taxAmount: toPrismaMoney(taxAmount),
        documentDate: input.documentDate ?? new Date(),
        taxPeriod: input.taxPeriod,
        sourceDocType: input.sourceDocType,
        sourceDocId: input.sourceDocId,
        notes: input.notes,
      },
    });
  });
}

export async function correctTaxDocument(input: {
  companyId: string;
  taxDocumentId: string;
  dpp: number | string;
  taxAmount: number | string;
  notes?: string;
}) {
  const original = await prisma.taxDocument.findFirst({
    where: { id: input.taxDocumentId, companyId: input.companyId },
  });
  if (!original) throw notFound("Dokumen pajak tidak ditemukan");

  return prisma.taxDocument.create({
    data: {
      companyId: input.companyId,
      number: original.number,
      docType: original.docType,
      taxType: original.taxType,
      status: "ISSUED",
      partnerName: original.partnerName,
      partnerNpwp: original.partnerNpwp,
      dpp: toPrismaMoney(money(input.dpp)),
      taxAmount: toPrismaMoney(money(input.taxAmount)),
      documentDate: new Date(),
      taxPeriod: original.taxPeriod,
      sourceDocType: original.sourceDocType,
      sourceDocId: original.sourceDocId,
      version: original.version + 1,
      replacesId: original.id,
      notes: input.notes ?? `Koreksi v${original.version + 1}`,
    },
  });
}

type TaxDoc = {
  id: string;
  number: string;
  version: number;
  docType: string;
  taxType: string;
  status: string;
  partnerName: string | null;
  partnerNpwp: string | null;
  dpp: { toString(): string };
  taxAmount: { toString(): string };
  documentDate: Date;
  notes: string | null;
};

/** ponytail: no TaxPayment model in schema (schema edits out of scope) —
 *  payment alloc info kept in TaxDocument.notes as [PAYMENT:{json}]; migrate to
 *  TaxPayment/allocations model when schema change is allowed. */
function paymentData(notes: string | null): { originalNotes: string | null; payments: Array<{ amount: string; date: string; method: string; reference?: string; notes?: string }> } {
  if (!notes?.startsWith("[PAYMENT:")) return { originalNotes: notes, payments: [] };
  try {
    const data = JSON.parse(notes.slice(9, -1));
    if (!Array.isArray(data.payments) || data.payments.some((p: { amount?: string }) => !p || !p.amount || !money(p.amount).isFinite() || money(p.amount).lte(0))) {
      throw validationError("Catatan pembayaran pajak rusak");
    }
    return { originalNotes: data.originalNotes ?? null, payments: data.payments };
  } catch {
    throw validationError("Catatan pembayaran pajak rusak");
  }
}

export function readPayments(notes: string | null) {
  return paymentData(notes).payments;
}

export async function recordTaxPayment(input: {
  companyId: string;
  taxDocumentId: string;
  amount: number | string;
  paymentDate?: Date;
  method?: string;
  reference?: string;
  notes?: string;
}) {
  const amount = money(input.amount);
  if (input.paymentDate && Number.isNaN(input.paymentDate.getTime())) throw validationError("Tanggal pembayaran tidak valid");
  if (!amount.isFinite() || amount.decimalPlaces() > 2 || amount.lte(0)) throw validationError("Jumlah pembayaran pajak harus > 0");

  const doc = await prisma.taxDocument.findFirst({
    where: { id: input.taxDocumentId, companyId: input.companyId },
  });
  if (!doc) throw notFound("Dokumen pajak tidak ditemukan");
  if (!["ISSUED", "PARTIALLY_PAID"].includes(doc.status)) throw validationError("Status dokumen tidak dapat dibayar");

  const pd = paymentData(doc.notes);
  const paid = pd.payments.reduce(
    (acc, p) => acc.plus(money(p.amount)),
    money(0),
  );
  const outstanding = money(doc.taxAmount).minus(paid);
  if (amount.gt(outstanding)) {
    throw validationError(
      `Alokasi melebihi sisa (sisa ${outstanding.toFixed(2)})`,
    );
  }

  const entry = {
    amount: amount.toFixed(2),
    date: (input.paymentDate ?? new Date()).toISOString(),
    method: input.method ?? "BANK_TRANSFER",
    reference: input.reference,
    notes: input.notes,
  };
  const updatedPayments = [...pd.payments, entry];

  const result = await prisma.taxDocument.updateMany({
    where: { id: doc.id, companyId: input.companyId, notes: doc.notes, status: doc.status, updatedAt: doc.updatedAt },
    data: {
      status: paid.plus(amount).eq(money(doc.taxAmount)) ? "PAID" : "PARTIALLY_PAID",
      notes: `[PAYMENT:${JSON.stringify({ originalNotes: pd.originalNotes, payments: updatedPayments })}]`,
    },
  });
  if (result.count !== 1) throw validationError("Dokumen berubah; ulangi pembayaran");
  return { taxDocumentId: doc.id, paid: paid.plus(amount).toFixed(2) };
}

/** ponytail: no TaxPeriod model — close computed in-memory (read-only), no
 *  persisted close marker possible; persist TaxPeriodClosedAt on docs or a
 *  TaxPeriod model when schema change is allowed. */
export async function closeTaxPeriod(companyId: string, taxPeriod: string) {
  const period = /^(19|20)\d{2}(0[1-9]|1[0-2])$/.test(taxPeriod)
    ? taxPeriod
    : null;
  if (!period) throw validationError("Masa pajak tidak valid (YYYYMM)");

  const docs = (await prisma.taxDocument.findMany({
    where: { companyId, taxPeriod, status: { not: "VOID" } },
  })) as TaxDoc[];

  const validation = validateTaxDocuments(docs);
  const unpaid = docs.filter((d) => {
    const paid = readPayments(d.notes).reduce(
      (acc, p) => acc.plus(money((p as { amount?: string }).amount ?? 0)),
      money(0),
    );
    return paid.lt(money(d.taxAmount));
  });

  const totals = docs.reduce(
    (acc, d) => ({
      dpp: acc.dpp.plus(money(d.dpp)),
      taxAmount: acc.taxAmount.plus(money(d.taxAmount)),
    }),
    { dpp: money(0), taxAmount: money(0) },
  );

  return {
    taxPeriod: period,
    closedAt: null,
    persisted: false,
    blocked: "TaxPeriod model unavailable; readiness check only",
    canClose: validation.issues.length === 0 && unpaid.length === 0,
    reason:
      unpaid.length > 0
        ? `${unpaid.length} dokumen belum lunas`
        : validation.issues.length > 0
          ? `${validation.issues.length} masalah validasi`
          : null,
    totals: { dpp: totals.dpp.toFixed(2), taxAmount: totals.taxAmount.toFixed(2) },
    unpaidNumbers: unpaid.map((d) => d.number),
    validation,
  };
}

export function validateTaxDocuments(docs: TaxDoc[]) {
  const issues: Array<{ number: string; issue: string }> = [];
  const seen = new Set<string>();
  for (const d of docs) {
    if (seen.has(`${d.number}#${d.version}`)) {
      issues.push({ number: d.number, issue: "Duplikat nomor+versi" });
    }
    seen.add(`${d.number}#${d.version}`);
    if (!money(d.taxAmount).isFinite() || !money(d.dpp).isFinite() || money(d.taxAmount).lt(0) || money(d.dpp).lt(0)) {
      issues.push({ number: d.number, issue: "DPP/pajak negatif" });
    }
    if (!(d.documentDate instanceof Date) || Number.isNaN(d.documentDate.getTime())) {
      issues.push({ number: d.number, issue: "Tanggal dokumen tidak valid" });
    }
  }
  return { checked: docs.length, issueCount: issues.length, issues };
}

export function sha256Hex(s: string) {
  return createHash("sha256").update(s, "utf8").digest("hex");
}

/** ponytail: no TaxExportBatch model in schema — checksum + validation report
 *  returned in-memory only; persist to TaxExportBatch when schema change is
 *  allowed. */
function withExportIntegrity(
  out: { csv: string; count: number },
  docs: TaxDoc[],
) {
  return {
    ...out,
    sha256: sha256Hex(out.csv),
    validation: validateTaxDocuments(docs),
    persisted: false as const,
  };
}

export async function exportTaxPeriod(companyId: string, taxPeriod: string) {
  if (!/^(19|20)\d{2}(0[1-9]|1[0-2])$/.test(taxPeriod)) throw validationError("Masa pajak tidak valid (YYYYMM)");

  const docs = (await prisma.taxDocument.findMany({
    where: { companyId, taxPeriod, status: { not: "VOID" } },
    orderBy: [{ number: "asc" }, { version: "asc" }],
  })) as TaxDoc[];

  return {
    taxPeriod,
    generatedAt: new Date().toISOString(),
    count: docs.length,



    rows: docs.map((d) => ({
      number: d.number,
      version: d.version,
      docType: d.docType,
      taxType: d.taxType,
      partnerName: d.partnerName,
      partnerNpwp: d.partnerNpwp,
      dpp: d.dpp.toString(),
      taxAmount: d.taxAmount.toString(),
      documentDate: d.documentDate.toISOString(),
    })),
  };
}

/** Draft e-Faktur-style CSV; not a verified regulator upload format or compliance certification. */
export async function exportEfakturCsv(companyId: string, taxPeriod: string) {
  if (!/^\d{4}-?(0[1-9]|1[0-2])$/.test(taxPeriod)) throw validationError("Masa pajak tidak valid");
  const docs = await prisma.taxDocument.findMany({
    where: {
      companyId,
      taxPeriod,
      taxType: "PPN",
      status: { not: "VOID" },
    },
    orderBy: [{ documentDate: "asc" }, { number: "asc" }],
  });

  const reg = await prisma.taxRegistration.findFirst({
    where: { companyId },
    orderBy: { createdAt: "desc" },
  });

  const header = [
    "FK",
    "KD_JENIS_TRANSAKSI",
    "FG_PENGGANTI",
    "NOMOR_FAKTUR",
    "MASA_PAJAK",
    "TAHUN_PAJAK",
    "TANGGAL_FAKTUR",
    "NPWP",
    "NAMA",
    "ALAMAT_LENGKAP",
    "JUMLAH_DPP",
    "JUMLAH_PPN",
    "JUMLAH_PPNBM",
    "ID_KETERANGAN_TAMBAHAN",
    "FG_UANG_MUKA",
    "UANG_MUKA_DPP",
    "UANG_MUKA_PPN",
    "UANG_MUKA_PPNBM",
    "REFERENSI",
  ];

  const normalized = taxPeriod.replace("-", "");
  const year = normalized.slice(0, 4);
  const month = normalized.slice(4);
  const rows = docs.map((d) => {
    const isOutput = d.docType.includes("KELUAR") || d.docType.includes("OUT");
    return [
      isOutput ? "FK" : "FM",
      "01",
      "0",
      d.number.replaceAll("/", ""),
      month || "",
      year || "",
      d.documentDate.toISOString().slice(0, 10),
      (d.partnerNpwp || reg?.npwp || "").replaceAll(/[^0-9]/g, ""),
      d.partnerName || "",
      "",
      Number(d.dpp).toFixed(0),
      Number(d.taxAmount).toFixed(0),
      "0",
      "",
      "0",
      "0",
      "0",
      "0",
      (d.notes?.startsWith("[PAYMENT:") ? paymentData(d.notes).originalNotes : d.notes) || "",
    ];
  });

  const esc = (v: string | number) => {
    const s = String(v ?? "");
    if (s.includes(",") || s.includes('"') || s.includes("\n") || s.includes("\r")) {
      return `"${s.replaceAll('"', '""')}"`;
    }
    return s;
  };

  const csv = [header, ...rows].map((r) => r.map(esc).join(",")).join("\n");
  return {
    taxPeriod,
    filename: `efaktur-${taxPeriod}.csv`,
    npwpPk: reg?.npwp ?? null,
    ...withExportIntegrity({ csv, count: docs.length }, docs),
  };
}

export async function upsertTaxRegistration(input: {
  companyId: string;
  npwp?: string;
  isPkp?: boolean;
  pkpDate?: Date;
  taxOffice?: string;
}) {
  const existing = await prisma.taxRegistration.findFirst({
    where: { companyId: input.companyId },
    orderBy: { createdAt: "desc" },
  });
  if (existing) {
    return prisma.taxRegistration.update({
      where: { id: existing.id },
      data: {
        npwp: input.npwp ?? existing.npwp,
        isPkp: input.isPkp ?? existing.isPkp,
        pkpDate: input.pkpDate ?? existing.pkpDate,
        taxOffice: input.taxOffice ?? existing.taxOffice,
      },
    });
  }
  return prisma.taxRegistration.create({
    data: {
      companyId: input.companyId,
      npwp: input.npwp,
      isPkp: input.isPkp ?? false,
      pkpDate: input.pkpDate,
      taxOffice: input.taxOffice,
    },
  });
}

export async function createTaxCode(input: {
  companyId: string;
  code: string;
  name: string;
  taxType: "PPN" | "PPH21" | "PPH22" | "PPH23" | "PPH4_2" | "PPH26" | "OTHER";
  direction: "INPUT" | "OUTPUT" | "WITHHOLDING";
  rate: number | string;
  glAccountCode?: string;
  effectiveFrom?: Date;
}) {
  if (!input.code.trim() || !input.name.trim()) {
    throw validationError("Kode dan nama tax code wajib");
  }
  return prisma.taxCode.create({
    data: {
      companyId: input.companyId,
      code: input.code.trim(),
      name: input.name.trim(),
      taxType: input.taxType,
      direction: input.direction,
      rate: toPrismaMoney(money(input.rate)),
      glAccountCode: input.glAccountCode,
      effectiveFrom: input.effectiveFrom ?? new Date(),
      isActive: true,
    },
  });
}
