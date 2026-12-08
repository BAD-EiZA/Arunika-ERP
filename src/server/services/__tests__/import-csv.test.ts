import { importProductsCsv, importCustomersCsv, importSuppliersCsv, importOpeningStockCsv } from "@/server/services/import-csv";
import { createProduct, createCustomer, createSupplier } from "@/server/services/master-data";

const db = {
  unit: { findFirst: jest.fn(), create: jest.fn() },
  product: { findFirst: jest.fn() },
  warehouse: { findFirst: jest.fn() },
  $transaction: jest.fn(),
};
jest.mock("@/lib/db", () => ({ get prisma() { return db; } }));
jest.mock("@/server/services/master-data", () => ({
  createProduct: jest.fn(), createCustomer: jest.fn(), createSupplier: jest.fn(),
}));
jest.mock("@/server/services/inventory", () => ({ postStockMovement: jest.fn() }));
beforeEach(() => { jest.resetAllMocks(); db.unit.findFirst.mockResolvedValue({ id: "u" }); });

test("importers report physical CSV line numbers, skip empty lines", async () => {
  for (const [fn, mock, header] of [
    [importProductsCsv, createProduct, "sku,name"],
    [importCustomersCsv, createCustomer, "code,name"],
    [importSuppliersCsv, createSupplier, "code,name"],
  ] as const) {
    (mock as jest.Mock).mockRejectedValueOnce(new Error("invalid")).mockResolvedValue({});
    const result = await fn("c", `${header}\n\nBAD,Bad\nOK,Good`);
    expect(result).toEqual({ created: 1, errors: ["Baris 3: invalid"] });
  }
});

test("opening stock reports physical line number and continues", async () => {
  db.product.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "p", purchasePrice: "1" });
  db.warehouse.findFirst.mockResolvedValue({ id: "w" });
  db.$transaction.mockResolvedValue({});
  const result = await importOpeningStockCsv("c", "u", "sku,warehouse,quantity\n\nBAD,W,1\nOK,W,2");
  expect(result).toEqual({ created: 1, errors: ["Baris 3: SKU/gudang tidak ditemukan"] });
});
