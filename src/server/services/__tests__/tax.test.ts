import { createHash } from "node:crypto";
import {
  closeTaxPeriod,
  recordTaxPayment,
  readPayments,
  exportEfakturCsv,
  correctTaxDocument,
  createTaxDocument,
  exportTaxPeriod,
  getEffectiveTaxCode,
} from "@/server/services/tax";

const prismaMock = {
  taxRegistration: { findFirst: jest.fn() },
  taxCode: { findFirst: jest.fn() },
  taxDocument: {
    findFirst: jest.fn(),
    create: jest.fn(),
    updateMany: jest.fn(),
    findMany: jest.fn(),
  },
  $transaction: jest.fn(),
};

jest.mock("@/lib/db", () => ({
  prisma: {
    taxRegistration: { findFirst: (...a: unknown[]) => prismaMock.taxRegistration.findFirst(...a) },
    taxCode: {
      findFirst: (...a: unknown[]) => prismaMock.taxCode.findFirst(...a),
    },
    taxDocument: {
      findFirst: (...a: unknown[]) => prismaMock.taxDocument.findFirst(...a),
      updateMany: (...a: unknown[]) => prismaMock.taxDocument.updateMany(...a),
      create: (...a: unknown[]) => prismaMock.taxDocument.create(...a),
      findMany: (...a: unknown[]) => prismaMock.taxDocument.findMany(...a),
    },
    $transaction: (fn: (tx: unknown) => Promise<unknown>) =>
      prismaMock.$transaction(fn),
  },
}));

jest.mock("@/lib/document-number", () => ({
  nextDocumentNumber: jest.fn(async () => "TAX/202607/000001"),
}));

describe("tax", () => {
  beforeEach(() => jest.clearAllMocks());

  it("getEffectiveTaxCode", async () => {
    prismaMock.taxCode.findFirst.mockResolvedValue({ code: "PPN" });
    await expect(getEffectiveTaxCode("c", "PPN")).resolves.toEqual({
      code: "PPN",
    });
    await getEffectiveTaxCode("c", "PPN", new Date("2026-01-01"));
    expect(prismaMock.taxCode.findFirst).toHaveBeenCalled();
  });

  it("createTaxDocument validates and creates", async () => {
    await expect(
      createTaxDocument({
        companyId: "c",
        docType: "F",
        taxType: "PPN",
        dpp: -1,
        taxAmount: 0,
      }),
    ).rejects.toThrow("DPP/pajak tidak valid");

    await expect(
      createTaxDocument({
        companyId: "c",
        docType: "F",
        taxType: "PPN",
        dpp: 0,
        taxAmount: -1,
      }),
    ).rejects.toThrow("DPP/pajak tidak valid");

    prismaMock.$transaction.mockImplementation(async (fn) =>
      fn({
        taxDocument: {
          create: jest.fn(async ({ data }: { data: unknown }) => ({
            id: "t1",
            ...(data as object),
          })),
        },
      }),
    );

    const doc = await createTaxDocument({
      companyId: "c",
      docType: "FAKTUR",
      taxType: "PPN",
      dpp: 100,
      taxAmount: 11,
      partnerName: "A",
      partnerNpwp: "1",
      taxPeriod: "202607",
      sourceDocType: "INV",
      sourceDocId: "i1",
      notes: "n",
      documentDate: new Date("2026-07-01"),
    });
    expect(doc.id).toBe("t1");

    await createTaxDocument({
      companyId: "c",
      docType: "F",
      taxType: "PPN",
      dpp: 1,
      taxAmount: 0,
    });
  });

  it("correctTaxDocument", async () => {
    prismaMock.taxDocument.findFirst.mockResolvedValue(null);
    await expect(
      correctTaxDocument({
        companyId: "c",
        taxDocumentId: "x",
        dpp: 1,
        taxAmount: 1,
      }),
    ).rejects.toThrow("Dokumen pajak tidak ditemukan");

    prismaMock.taxDocument.findFirst.mockResolvedValue({
      id: "old",
      number: "T1",
      docType: "F",
      taxType: "PPN",
      partnerName: "A",
      partnerNpwp: "1",
      taxPeriod: "202607",
      sourceDocType: "INV",
      sourceDocId: "i1",
      version: 1,
    });
    prismaMock.taxDocument.create.mockResolvedValue({ id: "new", version: 2 });
    await correctTaxDocument({
      companyId: "c",
      taxDocumentId: "old",
      dpp: 2,
      taxAmount: 2,
      notes: "fix",
    });
    expect(prismaMock.taxDocument.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ version: 2, notes: "fix" }),
      }),
    );

    await correctTaxDocument({
      companyId: "c",
      taxDocumentId: "old",
      dpp: 2,
      taxAmount: 2,
    });
    expect(prismaMock.taxDocument.create).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ notes: "Koreksi v2" }),
      }),
    );
  });

  it("exportTaxPeriod", async () => {
    prismaMock.taxDocument.findMany.mockResolvedValue([
      {
        number: "T1",
        version: 1,
        docType: "F",
        taxType: "PPN",
        partnerName: "A",
        partnerNpwp: "1",
        dpp: { toString: () => "100" },
        taxAmount: { toString: () => "11" },
        documentDate: new Date("2026-07-01T00:00:00.000Z"),
      },
    ]);
    const exp = await exportTaxPeriod("c", "202607");
    expect(exp.count).toBe(1);
    expect(exp.rows[0].dpp).toBe("100");
    expect(exp.taxPeriod).toBe("202607");
  });
  it("records allocated payment, rejects overpayment and concurrent updates", async () => {
    const doc = { id: "d1", status: "ISSUED", taxAmount: 100, notes: "original", updatedAt: new Date() };
    prismaMock.taxDocument.findFirst.mockResolvedValue(doc);
    await expect(recordTaxPayment({ companyId: "c", taxDocumentId: "d1", amount: 101 })).rejects.toThrow("Alokasi melebihi sisa");
    await expect(recordTaxPayment({ companyId: "c", taxDocumentId: "d1", amount: 0 })).rejects.toThrow("Jumlah pembayaran pajak harus > 0");
    prismaMock.taxDocument.updateMany.mockResolvedValue({ count: 1 });
    await recordTaxPayment({ companyId: "c", taxDocumentId: "d1", amount: 40 });
    const partial = prismaMock.taxDocument.updateMany.mock.calls[0][0];
    expect(partial.data.status).toBe("PARTIALLY_PAID");
    expect(readPayments(partial.data.notes)[0].amount).toBe("40.00");
    expect(JSON.parse(partial.data.notes.slice(9, -1)).originalNotes).toBe("original");
    prismaMock.taxDocument.findFirst.mockResolvedValue({ ...doc, status: "PARTIALLY_PAID", notes: partial.data.notes });
    await recordTaxPayment({ companyId: "c", taxDocumentId: "d1", amount: 60 });
    expect(prismaMock.taxDocument.updateMany.mock.calls[1][0].data.status).toBe("PAID");
    expect(readPayments(prismaMock.taxDocument.updateMany.mock.calls[1][0].data.notes)).toHaveLength(2);
    prismaMock.taxDocument.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(recordTaxPayment({ companyId: "c", taxDocumentId: "d1", amount: 1 })).rejects.toThrow("Dokumen berubah");
  });

  it("checks close readiness, cannot persist without TaxPeriod model", async () => {
    await expect(closeTaxPeriod("c", "2026-13")).rejects.toThrow("Masa pajak tidak valid");
    const doc = { id: "d1", number: "T1", version: 1, dpp: 100, taxAmount: 11, documentDate: new Date(), notes: null };
    prismaMock.taxDocument.findMany.mockResolvedValue([doc]);
    const unpaid = await closeTaxPeriod("c", "202607");
    expect(unpaid.canClose).toBe(false);
    expect(unpaid.persisted).toBe(false);
    expect(unpaid.closedAt).toBeNull();
    prismaMock.taxDocument.findMany.mockResolvedValue([{ ...doc, notes: '[PAYMENT:{"payments":[{"amount":"11.00"}]}]' }]);
    const ready = await closeTaxPeriod("c", "202607");
    expect(ready.canClose).toBe(true);
    expect(ready.totals).toEqual({ dpp: "100.00", taxAmount: "11.00" });
    prismaMock.taxDocument.findMany.mockResolvedValue([doc, doc]);
    expect((await closeTaxPeriod("c", "202607")).validation.issueCount).toBe(1);
  });

  it("export CSV validates and hashes exact bytes", async () => {
    await expect(exportEfakturCsv("c", "invalid")).rejects.toThrow("Masa pajak tidak valid");
    prismaMock.taxDocument.findMany.mockResolvedValue([{ id: "d1", number: "T/1", version: 1, docType: "FAKTUR_KELUARAN", taxType: "PPN", status: "ISSUED", partnerName: "A", partnerNpwp: "1", dpp: 100, taxAmount: 11, documentDate: new Date("2026-07-01"), notes: null }]);
    prismaMock.taxRegistration.findFirst.mockResolvedValue(null);
    const out = await exportEfakturCsv("c", "202607");
    expect(out.csv).toContain("FK,01,0,T1,07,2026,");
    expect(out.sha256).toBe(createHash("sha256").update(out.csv, "utf8").digest("hex"));
    expect(out.validation).toEqual({ checked: 1, issueCount: 0, issues: [] });
    expect(out.persisted).toBe(false);
  });

  it("exportTaxPeriod rejects invalid period format", async () => {
    await expect(exportTaxPeriod("c", "invalid")).rejects.toThrow("Masa pajak tidak valid");
  });

  it("handles payment corruption and validation issues", async () => {
    expect(readPayments(null)).toEqual([]);
    expect(readPayments("some regular notes")).toEqual([]);
    expect(() => readPayments("[PAYMENT:{corrupt-json}]")).toThrow("Catatan pembayaran pajak rusak");
    expect(() => readPayments('[PAYMENT:{"payments":[{"amount":"-5"}]}]')).toThrow("Catatan pembayaran pajak rusak");
  });
});
