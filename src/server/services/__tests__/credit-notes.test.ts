import { postFromRule } from "@/server/services/accounting";
import { createCreditNoteFromReturn } from "@/server/services/credit-notes";
import { POST } from "@/app/api/erp/credit-notes/route";
import { requirePermission } from "@/lib/auth";

const prismaMock = {
  $transaction: jest.fn(),
  salesReturn: { findFirst: jest.fn() },
};

jest.mock("@/lib/db", () => ({
  get prisma() {
    return prismaMock;
  },
}));

jest.mock("@/lib/auth", () => ({
  requirePermission: jest.fn(async () => ({ companyId: "c", user: { id: "u" } })),
}));
jest.mock("@/lib/api-view", () => ({ requireView: jest.fn() }));

jest.mock("@/lib/document-number", () => ({
  nextDocumentNumber: jest.fn(async () => "CN/001"),
}));

jest.mock("@/server/services/accounting", () => ({
  postFromRule: jest.fn(async () => ({ id: "je1" })),
}));

const noteTx = (note: Record<string, unknown>) => ({
  $queryRaw: jest.fn<Promise<unknown[]>, [TemplateStringsArray, ...unknown[]]>(async () => []),
  creditNote: {
    findFirst: jest.fn(async () => null as { id: string } | null),
    create: jest.fn(async () => ({ id: "cn1", number: "CN/001", ...note })),
  },
});

describe("credit-notes", () => {
  beforeEach(() => {
    prismaMock.$transaction.mockReset();
    prismaMock.salesReturn.findFirst.mockReset();
    jest.mocked(postFromRule).mockClear();
    jest.mocked(requirePermission).mockClear();
  });

  it("createCreditNoteFromReturn requires POSTED return", async () => {
    prismaMock.salesReturn.findFirst.mockResolvedValueOnce(null);
    await expect(
      createCreditNoteFromReturn({ companyId: "c", userId: "u", salesReturnId: "sr" }),
    ).rejects.toThrow("Sales return tidak ditemukan");

    prismaMock.salesReturn.findFirst.mockResolvedValueOnce({
      id: "sr",
      status: "DRAFT",
      customerId: "cu",
      items: [],
    });
    await expect(
      createCreditNoteFromReturn({ companyId: "c", userId: "u", salesReturnId: "sr" }),
    ).rejects.toThrow("Sales return harus POSTED dulu");
  });

  it("createCreditNoteFromReturn rejects an existing active note before writing", async () => {
    prismaMock.salesReturn.findFirst.mockResolvedValue({ id: "sr", status: "POSTED", salesInvoiceId: "inv1" });
    const tx = noteTx({});
    tx.creditNote.findFirst.mockResolvedValue({ id: "existing" });
    prismaMock.$transaction.mockImplementationOnce(async (fn) => fn(tx));
    jest.mocked(postFromRule).mockClear();

    await expect(
      createCreditNoteFromReturn({ companyId: "c", userId: "u", salesReturnId: "sr" }),
    ).rejects.toMatchObject({ status: 409, message: "Credit note untuk retur ini sudah dibuat" });
    expect(tx.$queryRaw.mock.calls[1][0].join("?")).toContain('SELECT id FROM "SalesReturn" WHERE id = ? AND "companyId" = ? FOR UPDATE');
    expect(tx.$queryRaw.mock.calls[1].slice(1)).toEqual(["sr", "c"]);
    expect(tx.$queryRaw.mock.invocationCallOrder[1]).toBeLessThan(tx.creditNote.findFirst.mock.invocationCallOrder[0]);
    expect(tx.creditNote.findFirst).toHaveBeenCalledWith({
      where: {
        companyId: "c",
        salesReturnId: "sr",
        status: { notIn: ["VOID", "CANCELLED", "REJECTED"] },
      },
    });
    expect(tx.creditNote.create).not.toHaveBeenCalled();
    expect(postFromRule).not.toHaveBeenCalled();
  });

  it("rejects issuing an unallocated credit from a return with no invoice", async () => {
    prismaMock.salesReturn.findFirst.mockResolvedValue({ id: "sr", status: "POSTED", customerId: "cu", subtotal: "20", taxAmount: "0", items: [] });
    await expect(createCreditNoteFromReturn({ companyId: "c", userId: "u", salesReturnId: "sr" })).rejects.toMatchObject({ code: "VALIDATION" });
    expect(postFromRule).not.toHaveBeenCalled();
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    ["100", "ISSUED", "45.00", "ISSUED"],
    ["55", "PARTIALLY_PAID", "0.00", "PAID"],
  ])("applies a gross credit against invoice balance %s without changing cash paid", async (balance, status, remaining, nextStatus) => {
    prismaMock.salesReturn.findFirst.mockResolvedValueOnce({
      id: "sr",
      status: "POSTED",
      customerId: "cu",
      salesInvoiceId: "inv1",
      reason: "rusak",
      subtotal: "50",
      taxAmount: "5",
      total: "55",
      items: [{ productId: "p1", quantity: "1", unitPrice: "50", total: "50" }],
    });
    const tx = {
      ...noteTx({ subtotal: "50", taxAmount: "5", total: "55" }),
      salesInvoice: {
        findFirst: jest.fn(async () => ({ id: "inv1", balance, status, amountPaid: "10" })),
        update: jest.fn(),
      },
    };
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) => fn(tx));
    const note = await createCreditNoteFromReturn({
      companyId: "c",
      userId: "u",
      salesReturnId: "sr",
    });
    expect(note.id).toBe("cn1");
    expect(tx.salesInvoice.update).toHaveBeenCalledWith({ where: { id: "inv1" }, data: { balance: remaining, status: nextStatus } });
    const invoiceLock = tx.$queryRaw.mock.calls.find(([sql]) => sql.join("?").includes('FROM "SalesInvoice"'))!;
    expect(invoiceLock[0].join("?")).toContain('WHERE id = ? AND "companyId" = ? FOR NO KEY UPDATE');
    expect(invoiceLock.slice(1)).toEqual(["inv1", "c"]);
    expect(tx.$queryRaw.mock.invocationCallOrder[tx.$queryRaw.mock.calls.indexOf(invoiceLock)]).toBeLessThan(tx.salesInvoice.findFirst.mock.invocationCallOrder[0]);
    expect(tx.salesInvoice.findFirst).toHaveBeenCalledWith({ where: { id: "inv1", companyId: "c", customerId: "cu" } });
    expect(tx.creditNote.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ salesInvoiceId: "inv1", salesReturnId: "sr" }) }));
    expect(postFromRule).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ amount: "50", taxAmount: "5", idempotencyKey: `je:cn:cn1` }),
    );
  });

  it.each([
    [null, "55", "55", 404, "tidak ditemukan"],
    ["PAID", "0", "55", 409, "tidak dapat menerima"],
    ["PARTIALLY_PAID", "54.99", "55", 409, "melebihi saldo"],
    ["ISSUED", "100", "54", 422, "tidak valid"],
  ])("rejects an ineligible credit (%s, balance %s, total %s) before writing", async (status, balance, total, httpStatus, message) => {
    prismaMock.salesReturn.findFirst.mockResolvedValueOnce({
      id: "sr", status: "POSTED", customerId: "cu", salesInvoiceId: "inv1",
      subtotal: "50", taxAmount: "5", total, items: [],
    });
    const tx = {
      ...noteTx({}),
      salesInvoice: { findFirst: jest.fn(async () => status === null ? null : { id: "inv1", status, balance }), update: jest.fn() },
    };
    prismaMock.$transaction.mockImplementationOnce(async (fn) => fn(tx));
    await expect(createCreditNoteFromReturn({ companyId: "c", userId: "u", salesReturnId: "sr" }))
      .rejects.toMatchObject({ status: httpStatus, message: expect.stringContaining(message) });
    expect(tx.creditNote.create).not.toHaveBeenCalled();
    expect(tx.salesInvoice.update).not.toHaveBeenCalled();
    expect(postFromRule).not.toHaveBeenCalled();
  });

  it("propagates journal failure after staging the note without settling the invoice", async () => {
    prismaMock.salesReturn.findFirst.mockResolvedValueOnce({
      id: "sr", status: "POSTED", customerId: "cu", salesInvoiceId: "inv1",
      subtotal: "50", taxAmount: "5", total: "55", items: [],
    });
    const tx = {
      ...noteTx({}),
      salesInvoice: { findFirst: jest.fn(async () => ({ id: "inv1", status: "ISSUED", balance: "100" })), update: jest.fn() },
    };
    prismaMock.$transaction.mockImplementationOnce(async (fn) => fn(tx));
    const failure = new Error("Journal unavailable");
    jest.mocked(postFromRule).mockRejectedValueOnce(failure);
    await expect(createCreditNoteFromReturn({ companyId: "c", userId: "u", salesReturnId: "sr" })).rejects.toBe(failure);
    expect(tx.creditNote.create).toHaveBeenCalledTimes(1);
    expect(postFromRule).toHaveBeenCalledWith(tx, expect.objectContaining({ sourceDocId: "cn1" }));
    expect(tx.salesInvoice.update).not.toHaveBeenCalled();
  });

  it.each([
    ["manual", "credit_note:create", "alokasi invoice"],
    ["from_purchase_return", "debit_note:create", "alokasi tagihan pemasok"],
  ])("rejects unsupported %s posting at the API", async (action, permission, message) => {
    const response = await POST(new Request("http://localhost/api/erp/credit-notes", {
      method: "POST", body: JSON.stringify({ action, purchaseReturnId: "pr", customerId: "cu",
        items: [{ description: "refund", quantity: 1, unitPrice: 80 }] }),
    }));
    expect(requirePermission).toHaveBeenCalledWith(permission);
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ code: "VALIDATION", error: expect.stringContaining(message) });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(postFromRule).not.toHaveBeenCalled();
  });
});
