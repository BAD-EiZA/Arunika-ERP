import { approvePurchaseReturn, approveSalesReturn, createPurchaseReturn, createSalesReturn, postPurchaseReturn, postSalesReturn } from "@/server/services/returns";

const db = {
  salesReturn: { findFirst: jest.fn(), update: jest.fn() },
  purchaseReturn: { findFirst: jest.fn(), update: jest.fn() },
  salesInvoice: { findFirst: jest.fn() },
  $transaction: jest.fn((fn: (tx: unknown) => unknown) => fn(tx)),
};
jest.mock("@/lib/db", () => ({ get prisma() { return db; } }));
jest.mock("@/lib/document-number", () => ({ nextDocumentNumber: jest.fn(async (_tx: unknown, _companyId: string, prefix: string) => `${prefix}/001`) }));
jest.mock("@/lib/idempotency", () => ({ newIdempotencyKey: jest.fn(() => "idem") }));
jest.mock("@/server/services/inventory", () => ({ postStockMovement: jest.fn(async () => ({ id: "m1" })) }));

import { postStockMovement } from "@/server/services/inventory";
import { nextDocumentNumber } from "@/lib/document-number";

const tx = {
  $queryRaw: jest.fn(),
  salesInvoice: { findFirst: jest.fn(), findMany: jest.fn() },
  stockMovement: { findMany: jest.fn() },
  stockBalance: { findFirst: jest.fn() },
  product: { findFirst: jest.fn() },
  salesReturn: {
    findMany: jest.fn(),
    updateMany: jest.fn(),
    create: jest.fn(),
    findFirst: jest.fn(),
    update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "sr1", ...data })),
  },
  purchaseReturn: {
    updateMany: jest.fn(async () => ({ count: 1 })),
    findFirst: jest.fn(),
    update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "prn1", ...data })),
  },
};

const salesInput = { companyId: "company-a", userId: "u1", customerId: "c1", items: [{ productId: "p1", quantity: 2, unitPrice: 1000 }] };

describe("returns", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    db.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(tx));
    tx.salesReturn.findMany.mockResolvedValue([]);
    tx.salesInvoice.findMany.mockResolvedValue([{ id: "inv1" }, { id: "inv2" }]);
    tx.salesReturn.updateMany.mockResolvedValue({ count: 1 });
    tx.stockBalance.findFirst.mockResolvedValue({ averageCost: "400" });
    tx.product.findFirst.mockResolvedValue({ purchasePrice: "300" });
  });

  it("requires at least one item for sales and purchase returns", async () => {
    await expect(createSalesReturn({ ...salesInput, items: [] })).rejects.toThrow("Minimal 1 item");
    await expect(createPurchaseReturn({ ...salesInput, supplierId: "s1", items: [] })).rejects.toThrow("Minimal 1 item");
    expect(nextDocumentNumber).not.toHaveBeenCalled();
  });

  it("creates DRAFT sales return with per-line totals and generated number", async () => {
    const created = { id: "sr1", number: "SR/001", status: "DRAFT", items: [] };
    const create = jest.fn(async () => created);
    db.$transaction.mockImplementation((fn: (t: unknown) => unknown) => fn({ ...tx, salesReturn: { ...tx.salesReturn, create } }));
    await expect(createSalesReturn(salesInput)).resolves.toBe(created);
    expect(nextDocumentNumber).toHaveBeenCalledWith(expect.anything(), "company-a", "SR");
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ companyId: "company-a", customerId: "c1", status: "DRAFT", subtotal: "2000.00", total: "2000.00", createdById: "u1" }) }));
  });

  it("creates DRAFT purchase return with generated number", async () => {
    const create = jest.fn(async () => ({ id: "prn1", number: "PRN/001", status: "DRAFT", items: [] }));
    db.$transaction.mockImplementation((fn: (t: unknown) => unknown) => fn({ purchaseReturn: { create } }));
    await expect(createPurchaseReturn({ ...salesInput, supplierId: "s1", items: [{ productId: "p1", quantity: 3, unitCost: 500 }] })).resolves.toMatchObject({ id: "prn1" });
    expect(nextDocumentNumber).toHaveBeenCalledWith(expect.anything(), "company-a", "PRN");
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ companyId: "company-a", supplierId: "s1", status: "DRAFT", total: "1500.00" }) }));
  });

  it("enforces multi-company isolation on sales return posting lookup", async () => {
    tx.salesReturn.findFirst.mockResolvedValue(null);
    await expect(postSalesReturn({ companyId: "company-a", userId: "u1", id: "sr-other", warehouseId: "w1" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(tx.salesReturn.findFirst).toHaveBeenCalledWith({ where: { id: "sr-other", companyId: "company-a" }, include: { items: true } });
    expect(postStockMovement).not.toHaveBeenCalled();
  });

  it("rejects quantity <= 0 on create sales return", async () => {
    await expect(createSalesReturn({ ...salesInput, items: [{ productId: "p1", quantity: 0, unitPrice: 1000 }] })).rejects.toThrow("Quantity harus lebih dari 0");
    await expect(createSalesReturn({ ...salesInput, items: [{ productId: "p1", quantity: -1, unitPrice: 1000 }] })).rejects.toThrow("Quantity harus lebih dari 0");
  });

  it("rejects quantity <= 0 on create purchase return", async () => {
    await expect(createPurchaseReturn({ ...salesInput, supplierId: "s1", items: [{ productId: "p1", quantity: 0, unitCost: 500 }] })).rejects.toThrow("Quantity harus lebih dari 0");
    await expect(createPurchaseReturn({ ...salesInput, supplierId: "s1", items: [{ productId: "p1", quantity: "-2", unitCost: 500 }] })).rejects.toThrow("Quantity harus lebih dari 0");
  });

  it("RMA eligibility: rejects invoice not matching company+customer", async () => {
    tx.salesInvoice.findFirst.mockResolvedValueOnce(null);
    await expect(createSalesReturn({ ...salesInput, salesInvoiceId: "inv-x", items: [{ productId: "p1", quantity: 1, unitPrice: 1000 }] })).rejects.toMatchObject({ code: "VALIDATION" });
    expect(tx.salesInvoice.findFirst).toHaveBeenCalledWith({ where: { id: "inv-x", companyId: "company-a", customerId: "c1" }, include: { items: true, deliveryOrder: { include: { items: true } } } });
  });

  it("RMA eligibility: rejects returned qty exceeding invoiced qty, allows within", async () => {
    tx.salesInvoice.findFirst.mockResolvedValue({ status: "ISSUED", id: "inv1", items: [{ productId: "p1", quantity: "2" }, { productId: "p1", quantity: "1" }] });
    await expect(createSalesReturn({ ...salesInput, salesInvoiceId: "inv1", items: [{ productId: "p1", quantity: 4, unitPrice: 1000 }] })).rejects.toThrow("melebihi qty invoice");

    const create = jest.fn(async () => ({ id: "sr1" }));
    db.$transaction.mockImplementation((fn: (t: unknown) => unknown) => fn({ ...tx, salesReturn: { ...tx.salesReturn, create } }));
    await expect(createSalesReturn({ ...salesInput, salesInvoiceId: "inv1", items: [{ productId: "p1", quantity: 3, unitPrice: 1000 }] })).resolves.toMatchObject({ id: "sr1" });

    await expect(createSalesReturn({ ...salesInput, salesInvoiceId: "inv1", items: [{ productId: "p1", quantity: 2, unitPrice: 1000 }, { productId: "p1", quantity: 2, unitPrice: 1000 }] })).rejects.toThrow("melebihi qty invoice");
    expect(tx.salesInvoice.findMany).not.toHaveBeenCalled();
    expect(tx.salesReturn.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ salesInvoiceId: "inv1" }),
    }));
  });

  it("uses delivered products for installment returns, enforcing quantities and prior returns", async () => {
    const create = jest.fn(async () => ({ id: "sr1" }));
    db.$transaction.mockImplementation((fn: (t: unknown) => unknown) => fn({ ...tx, salesReturn: { ...tx.salesReturn, create } }));
    tx.salesInvoice.findFirst.mockResolvedValue({ status: "ISSUED", id: "inv1", deliveryOrderId: "do1", installmentOf: 2,
      items: [{ productId: null, description: "Cicilan 1/2", quantity: "1" }],
      deliveryOrder: { items: [{ productId: "p1", quantityDelivered: "2" }, { productId: "p2", quantityDelivered: "1" }] },
    });
    tx.salesInvoice.findMany.mockResolvedValue([{ id: "inv1" }, { id: "inv2" }]);
    tx.salesReturn.findMany.mockResolvedValue([{ items: [{ productId: "p1", quantity: "1" }] }]);
    await expect(createSalesReturn({ ...salesInput, salesInvoiceId: "inv1",
      items: [{ productId: "p1", quantity: 1, unitPrice: 1000 }] })).resolves.toMatchObject({ id: "sr1" });
    expect(tx.$queryRaw.mock.calls[1][0].join("?")).toContain("DeliveryOrder");
    expect(tx.$queryRaw.mock.calls[1].slice(1)).toEqual(["do1", "company-a"]);
    expect(tx.$queryRaw.mock.invocationCallOrder[1]).toBeLessThan(tx.salesInvoice.findMany.mock.invocationCallOrder[0]);
    expect(tx.salesInvoice.findMany).toHaveBeenCalledWith({ where: { companyId: "company-a", deliveryOrderId: "do1" }, select: { id: true } });
    expect(tx.salesReturn.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ salesInvoiceId: { in: ["inv1", "inv2"] } }),
    }));
    await expect(createSalesReturn({ ...salesInput, salesInvoiceId: "inv1",
      items: [{ productId: "p1", quantity: 2, unitPrice: 1000 }] })).rejects.toThrow("melebihi qty invoice");
    await expect(createSalesReturn({ ...salesInput, salesInvoiceId: "inv1",
      items: [{ productId: "other", quantity: 1, unitPrice: 1000 }] })).rejects.toThrow("melebihi qty invoice");
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("enforces shared delivery return quota across installment sibling invoices", async () => {
    tx.salesInvoice.findFirst.mockResolvedValue({ status: "ISSUED",
      id: "inv2", deliveryOrderId: "do1", installmentOf: 2,
      items: [{ productId: "p1", description: "Product", quantity: "1" }],
      deliveryOrder: { items: [{ productId: "p1", quantityDelivered: "2" }] },
    });
    tx.salesInvoice.findMany.mockResolvedValue([{ id: "inv1" }, { id: "inv2" }]);
    // Prior return already happened on sibling inv1 for full delivered quantity.
    tx.salesReturn.findMany.mockResolvedValue([{ salesInvoiceId: "inv1", items: [{ productId: "p1", quantity: "2" }] }]);
    await expect(createSalesReturn({ ...salesInput, salesInvoiceId: "inv2", items: [{ productId: "p1", quantity: 1, unitPrice: 1000 }] }))
      .rejects.toThrow("melebihi qty invoice");
  });

  it("approves DRAFT sales return to APPROVED; rejects non-DRAFT and missing", async () => {
    tx.salesReturn.findFirst.mockResolvedValue({ id: "sr1", status: "DRAFT" });
    await expect(approveSalesReturn({ companyId: "company-a", id: "sr1" })).resolves.toMatchObject({ id: "sr1", status: "APPROVED" });

    tx.salesReturn.findFirst.mockResolvedValue({ id: "sr1", status: "POSTED" });
    await expect(approveSalesReturn({ companyId: "company-a", id: "sr1" })).rejects.toMatchObject({ code: "CONFLICT" });

    tx.salesReturn.findFirst.mockResolvedValue(null);
    await expect(approveSalesReturn({ companyId: "company-a", id: "x" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("approves DRAFT purchase return to APPROVED; rejects non-DRAFT", async () => {
    tx.purchaseReturn.findFirst.mockResolvedValue({ id: "prn1", status: "DRAFT" });
    await expect(approvePurchaseReturn({ companyId: "company-a", id: "prn1" })).resolves.toMatchObject({ id: "prn1", status: "APPROVED" });

    tx.purchaseReturn.findFirst.mockResolvedValue({ id: "prn1", status: "APPROVED" });
    await expect(approvePurchaseReturn({ companyId: "company-a", id: "prn1" })).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("posts sales return: moves stock and marks POSTED", async () => {
    tx.salesReturn.findFirst.mockResolvedValue({ id: "sr1", number: "SR/001", status: "APPROVED", items: [{ productId: "p1", id: "line1", quantity: "2", unitPrice: "1000" }] });
    const res = await postSalesReturn({ companyId: "company-a", userId: "u1", id: "sr1", warehouseId: "w1" });
    expect(res).toMatchObject({ id: "sr1", status: "POSTED", warehouseId: "w1" });
    expect(postStockMovement).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      companyId: "company-a", warehouseId: "w1", productId: "p1", type: "SALES_RETURN", quantity: "2", unitCost: "400", idempotencyKey: "sr:sr1:line1",
    }));
  });

  const posting = { companyId: "company-a", userId: "u1", id: "sr1", warehouseId: "w1" };
  const linked = { id: "sr1", number: "SR/001", status: "APPROVED", customerId: "c1", salesInvoiceId: "inv1",
    items: [{ id: "line1", productId: "p1", quantity: "2", unitPrice: "1000" }] };

  it("counts prior returns and repeated lines inside the locked creation transaction", async () => {
    tx.salesInvoice.findFirst.mockResolvedValue({ status: "ISSUED", items: [{ productId: "p1", quantity: "5" }] });
    tx.salesReturn.findMany.mockResolvedValue([{ items: [{ productId: "p1", quantity: "2" }, { productId: "p1", quantity: "1" }] }]);
    await expect(createSalesReturn({ ...salesInput, salesInvoiceId: "inv1", items: [...salesInput.items, { ...salesInput.items[0], quantity: 1 }] })).rejects.toThrow("melebihi qty invoice");
    expect(tx.salesReturn.create).not.toHaveBeenCalled();
    expect(tx.salesReturn.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {
      companyId: "company-a", salesInvoiceId: "inv1", status: { notIn: ["CANCELLED", "REJECTED", "VOID"] },
    } }));
    expect(tx.$queryRaw.mock.calls[0][0].join("?")).toContain("FOR NO KEY UPDATE");
    expect(tx.$queryRaw.mock.calls[0].slice(1)).toEqual(["inv1", "company-a", "c1"]);
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.salesInvoice.findFirst.mock.invocationCallOrder[0]);
    expect(db.salesInvoice.findFirst).not.toHaveBeenCalled();
  });

  it("revalidates old documents at posting, excluding itself", async () => {
    tx.salesReturn.findFirst.mockResolvedValue(linked);
    tx.salesInvoice.findFirst.mockResolvedValue({ status: "ISSUED", items: [{ productId: "p1", quantity: "3" }] });
    tx.salesReturn.findMany.mockResolvedValue([{ items: [{ productId: "p1", quantity: "2" }] }]);
    await expect(postSalesReturn(posting)).rejects.toThrow("melebihi qty invoice");
    expect(tx.salesReturn.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: { not: "sr1" } }) }));
    expect(tx.salesReturn.updateMany).not.toHaveBeenCalled();
    expect(postStockMovement).not.toHaveBeenCalled();
  });

  it("uses weighted delivery cost, not price; duplicate product lines keep distinct stable keys", async () => {
    tx.salesReturn.findFirst.mockResolvedValue({ ...linked, items: [...linked.items, { ...linked.items[0], id: "line2" }] });
    tx.salesInvoice.findFirst.mockResolvedValue({ status: "ISSUED", deliveryOrderId: "do1", items: [{ productId: "p1", quantity: "4" }] });
    tx.stockMovement.findMany.mockResolvedValue([{ quantity: "1", unitCost: "200" }, { quantity: "3", unitCost: "400" }]);
    await postSalesReturn(posting);
    expect(tx.stockMovement.findMany).toHaveBeenCalledWith({ where: { companyId: "company-a", productId: "p1", type: "SALES_DELIVERY", referenceType: "DeliveryOrder", referenceId: "do1" } });
    expect(postStockMovement).toHaveBeenNthCalledWith(1, tx, expect.objectContaining({ unitCost: "350", idempotencyKey: "sr:sr1:line1" }));
    expect(postStockMovement).toHaveBeenNthCalledWith(2, tx, expect.objectContaining({ unitCost: "350", idempotencyKey: "sr:sr1:line2" }));
  });

  it.each([null, "do1"])("rejects missing historical source (%s), never falls back", async (deliveryOrderId) => {
    tx.salesReturn.findFirst.mockResolvedValue(linked);
    tx.salesInvoice.findFirst.mockResolvedValue({ status: "ISSUED", deliveryOrderId, items: [{ productId: "p1", quantity: "2" }] });
    tx.stockMovement.findMany.mockResolvedValue([]);
    await expect(postSalesReturn(posting)).rejects.toThrow("Sumber biaya historis");
    expect(tx.stockBalance.findFirst).not.toHaveBeenCalled();
    expect(postStockMovement).not.toHaveBeenCalled();
  });

  it("invoice-less return falls back to purchasePrice without a warehouse balance", async () => {
    tx.salesReturn.findFirst.mockResolvedValue({ ...linked, salesInvoiceId: null });
    tx.stockBalance.findFirst.mockResolvedValue(null);
    await postSalesReturn(posting);
    expect(postStockMovement).toHaveBeenCalledWith(tx, expect.objectContaining({ unitCost: "300" }));
  });

  it("concurrent posting conditionally claims APPROVED exactly once before moving stock", async () => {
    tx.salesReturn.findFirst.mockResolvedValue({ ...linked, salesInvoiceId: null });
    let claimed = false;
    tx.salesReturn.updateMany.mockImplementation(async () => {
      if (claimed) return { count: 0 };
      claimed = true;
      return { count: 1 };
    });
    const results = await Promise.allSettled([postSalesReturn(posting), postSalesReturn(posting)]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(postStockMovement).toHaveBeenCalledTimes(1);
    expect(tx.salesReturn.updateMany).toHaveBeenCalledWith({ where: { id: "sr1", companyId: "company-a", status: "APPROVED" }, data: { status: "POSTED" } });
    expect(tx.salesReturn.updateMany.mock.invocationCallOrder[0]).toBeLessThan(jest.mocked(postStockMovement).mock.invocationCallOrder[0]);
  });

  it("enforces multi-company isolation on purchase return posting lookup", async () => {
    tx.purchaseReturn.findFirst.mockResolvedValue(null);
    await expect(postPurchaseReturn({ companyId: "company-a", userId: "u1", id: "prn-other", warehouseId: "w1" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(tx.purchaseReturn.findFirst).toHaveBeenCalledWith({ where: { id: "prn-other", companyId: "company-a" }, include: { items: true } });
    expect(postStockMovement).not.toHaveBeenCalled();
  });

  it("posts purchase return: moves stock with idempotency key and marks POSTED", async () => {
    tx.purchaseReturn.findFirst.mockResolvedValue({ id: "prn1", number: "PRN/001", status: "APPROVED", items: [{ id: "line1", productId: "p1", quantity: "3", unitCost: "500" }] });
    const res = await postPurchaseReturn({ companyId: "company-a", userId: "u1", id: "prn1", warehouseId: "w1" });
    expect(res).toMatchObject({ id: "prn1", status: "POSTED", warehouseId: "w1" });
    expect(postStockMovement).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      companyId: "company-a", warehouseId: "w1", productId: "p1", type: "PURCHASE_RETURN", quantity: "3", idempotencyKey: "prn:prn1:line1",
    }));
  });

  it.each(["DRAFT", "POSTED", "CANCELLED"])("rejects sales return status %s without stock movement", async (status) => {
    tx.salesReturn.findFirst.mockResolvedValue({ id: "sr1", status, items: [] });
    await expect(postSalesReturn({ companyId: "company-a", userId: "u1", id: "sr1", warehouseId: "w1" })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(postStockMovement).not.toHaveBeenCalled();
    expect(tx.salesReturn.update).not.toHaveBeenCalled();
  });

  it.each(["DRAFT", "POSTED", "CANCELLED", "REJECTED"])("rejects purchase return status %s without stock movement", async (status) => {
    tx.purchaseReturn.findFirst.mockResolvedValue({ id: "prn1", status, items: [] });
    await expect(postPurchaseReturn({ companyId: "company-a", userId: "u1", id: "prn1", warehouseId: "w1" })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(postStockMovement).not.toHaveBeenCalled();
    expect(tx.purchaseReturn.update).not.toHaveBeenCalled();
  });
});

test("a draft invoice cannot authorize a physical return", async () => {
  tx.salesInvoice.findFirst.mockResolvedValue({ status: "DRAFT", items: [{ productId: "p1", quantity: "2" }] });
  await expect(createSalesReturn({ ...salesInput, salesInvoiceId: "inv1" })).rejects.toMatchObject({ code: "VALIDATION" });
});
