<<<<<<< HEAD
const conversionDb = { $transaction: jest.fn() };
const conversionTx = {
  mrpSuggestion: { findFirst: jest.fn(), updateMany: jest.fn() },
  product: { findFirst: jest.fn() },
  supplier: { findFirst: jest.fn() },
  billOfMaterials: { findFirst: jest.fn() },
  purchaseOrder: { create: jest.fn() },
  productionOrder: { create: jest.fn() },
};
jest.mock("@/lib/db", () => ({ get prisma() { return conversionDb; } }));
jest.mock("@/lib/audit", () => ({ writeAudit: jest.fn() }));
jest.mock("@/lib/document-number", () => ({ nextDocumentNumber: jest.fn(async () => "DOC/001") }));
jest.mock("@/server/services/accounting", () => ({}));
jest.mock("@/server/services/inventory", () => ({}));
jest.mock("@/server/services/notifications", () => ({}));
jest.mock("@/server/services/approvals", () => ({}));

import { convertMrpSuggestion } from "@/server/services/mrp-convert";
import { writeAudit } from "@/lib/audit";
import { nextDocumentNumber } from "@/lib/document-number";

const input = { companyId: "company", userId: "user", suggestionId: "suggestion" };
let converted = false;
let documents: string[] = [];
let suggestionType = "PURCHASE";

beforeEach(() => {
  jest.resetAllMocks();
  converted = false;
  documents = [];
  suggestionType = "PURCHASE";
  conversionDb.$transaction.mockImplementation(async (fn) => {
    const before = converted;
    const previousDocuments = [...documents];
    try { return await fn(conversionTx); }
    catch (error) { converted = before; documents = previousDocuments; throw error; }
  });
  conversionTx.mrpSuggestion.findFirst.mockImplementation(async () => ({
    id: "suggestion", productId: "product", quantity: "2", isConverted: converted,
    suggestionType, mrpRun: { number: "MRP/001" },
  }));
  conversionTx.mrpSuggestion.updateMany.mockImplementation(async () => {
    if (converted) return { count: 0 };
    converted = true;
    return { count: 1 };
  });
  conversionTx.product.findFirst.mockResolvedValue({ purchasePrice: "10" });
  conversionTx.supplier.findFirst.mockResolvedValue({ id: "supplier" });
  conversionTx.billOfMaterials.findFirst.mockResolvedValue(null);
  for (const [type, model] of [["PO", conversionTx.purchaseOrder], ["MO", conversionTx.productionOrder]] as const) {
    model.create.mockImplementation(async () => {
      documents.push(type);
      return { id: "order", number: "DOC/001" };
    });
  }
  jest.mocked(nextDocumentNumber).mockResolvedValue("DOC/001");
});

it.each([["PURCHASE", "PO"], ["PRODUCE", "MO"]])("converts %s once using the same transaction", async (kind, type) => {
  suggestionType = kind;
  await expect(convertMrpSuggestion(input)).resolves.toEqual({ type, id: "order", number: "DOC/001" });
  expect(converted).toBe(true);
  expect(documents).toEqual([type]);
  expect(nextDocumentNumber).toHaveBeenCalledWith(conversionTx, "company", type, ...(type === "PO" ? [undefined] : []));
  expect(conversionDb.$transaction).toHaveBeenCalledTimes(1);
  expect(conversionTx.mrpSuggestion.updateMany).toHaveBeenCalledWith({
    where: { id: "suggestion", mrpRun: { companyId: "company" }, isConverted: false },
    data: { isConverted: true },
  });
  await expect(convertMrpSuggestion(input)).rejects.toMatchObject({ status: 409 });
  expect(documents).toEqual([type]);
});

it("rejects a lost conditional claim despite an unconverted snapshot", async () => {
  conversionTx.mrpSuggestion.updateMany.mockResolvedValue({ count: 0 });
  await expect(convertMrpSuggestion(input)).rejects.toMatchObject({ status: 409 });
  expect(documents).toEqual([]);
  expect(nextDocumentNumber).not.toHaveBeenCalled();
});

it.each(["PURCHASE", "PRODUCE"])("propagates %s creation errors, rolls back claim, permits retry", async (kind) => {
  suggestionType = kind;
  const model = kind === "PURCHASE" ? conversionTx.purchaseOrder : conversionTx.productionOrder;
  const error = new Error("creation failed");
  model.create.mockRejectedValueOnce(error);
  await expect(convertMrpSuggestion(input)).rejects.toBe(error);
  expect(converted).toBe(false);
  expect(documents).toEqual([]);
  await expect(convertMrpSuggestion(input)).resolves.toHaveProperty("id", "order");
});

it("propagates failure after document creation, rolls back document and claim", async () => {
  const error = new Error("audit failed");
  jest.mocked(writeAudit).mockRejectedValueOnce(error);
  await expect(convertMrpSuggestion(input)).rejects.toBe(error);
  expect(converted).toBe(false);
  expect(documents).toEqual([]);
=======
import { convertMrpSuggestion } from "../mrp-convert";
const db = {
  mrpSuggestion: { findFirst: jest.fn(), updateMany: jest.fn() },
  warehouse: { findFirst: jest.fn() }, branch: { findFirst: jest.fn() },
  product: { findFirst: jest.fn() }, supplier: { findFirst: jest.fn() },
  billOfMaterials: { findFirst: jest.fn() },
  purchaseOrder: { create: jest.fn() }, productionOrder: { create: jest.fn() },
  $transaction: jest.fn(async (fn: (tx: typeof db) => Promise<unknown>) => fn(db)),
};
jest.mock("@/lib/db", () => ({ get prisma() { return db; } }));
jest.mock("@/lib/document-number", () => ({nextDocumentNumber: jest.fn(async () => "PO/1")}));
it("conversion rejects foreign warehouse before creating a document", async () => {
  db.mrpSuggestion.findFirst.mockResolvedValue({id:"s",productId:"p",isConverted:false,decision:"ACCEPTED",suggestionType:"PURCHASE",quantity:"2",mrpRun:{number:"MRP/1"}});
  db.product.findFirst.mockResolvedValue({id:"p",purchasePrice:"10"});
  db.warehouse.findFirst.mockResolvedValue(null);
  db.mrpSuggestion.updateMany.mockResolvedValue({count:1});
  await expect(convertMrpSuggestion({companyId:"c",userId:"u",suggestionId:"s",warehouseId:"foreign"})).rejects.toThrow(/Warehouse/);
  expect(db.purchaseOrder.create).not.toHaveBeenCalled();
});
it("conversion rolls back document when conditional claim fails", async () => {
  db.mrpSuggestion.findFirst.mockResolvedValue({id:"s",productId:"p",isConverted:false,decision:"ACCEPTED",suggestionType:"PURCHASE",quantity:"2",mrpRun:{number:"MRP/1"}});
  db.product.findFirst.mockResolvedValue({id:"p",purchasePrice:"10"});
  db.supplier.findFirst.mockResolvedValue({id:"s1"});
  db.mrpSuggestion.updateMany.mockResolvedValue({count:0});
  await expect(convertMrpSuggestion({companyId:"c",userId:"u",suggestionId:"s"})).rejects.toThrow(/konversi|converted/i);
  expect(db.purchaseOrder.create).not.toHaveBeenCalled();
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
});
