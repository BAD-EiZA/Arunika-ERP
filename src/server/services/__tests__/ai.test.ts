import { runForecastAndAnomaly } from "@/server/services/ai";

const db = {
  product: { findMany: jest.fn() },
  stockMovement: { findMany: jest.fn() },
  salesInvoice: { findMany: jest.fn() },
  salesOrderItem: { findMany: jest.fn() },
  aiInsight: { create: jest.fn() },
};
jest.mock("@/lib/db", () => ({ get prisma() { return db; } }));

beforeEach(() => {
  jest.resetAllMocks();
  delete process.env.GEMINI_API_KEY;
  db.product.findMany.mockResolvedValue([{ id: "p1" }]);
  db.stockMovement.findMany.mockResolvedValue([
    { type: "SALES_DELIVERY", quantity: "5", product: { sku: "SKU1" } },
  ]);
  db.salesInvoice.findMany.mockResolvedValue([
    ...Array.from({ length: 5 }, () => ({ number: "INV-1", total: "100", status: "ISSUED" })),
    { number: "INV-2", total: "1000", status: "ISSUED" },
  ]);
  db.salesOrderItem.findMany.mockResolvedValue([
    { quantity: "3", quantityDelivered: "1", product: { sku: "SKU1" } },
  ]);
  db.aiInsight.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "ai-1", ...data }));
});

test("falls back locally when GEMINI_API_KEY missing and flags anomaly", async () => {
  const result = await runForecastAndAnomaly("c1");
  expect(result.model).toBe("local-fallback");
  expect(result.severity).toBe("warning");
  expect(result.summary).toContain("Fallback lokal");
  expect(db.aiInsight.create).toHaveBeenCalledWith({
    data: expect.objectContaining({
      companyId: "c1",
      insightType: "FORECAST_ANOMALY",
      severity: "warning",
      model: "local-fallback",
    }),
  });
});
