import { GET as dashboard } from "@/app/api/erp/dashboard/route";
import { GET as recurring } from "@/app/api/erp/finance/recurring/route";
import { GET as manufacturing } from "@/app/api/erp/manufacturing/route";
import { GET as wms } from "@/app/api/erp/wms/route";
import { forbidden, unauthorized } from "@/lib/errors";
import { hasPermission, type PermissionCode } from "@/lib/permissions";

const tenant = jest.fn();
const findMany = () => jest.fn().mockResolvedValue([]);
const db = {
  recurringJournal: { findMany: findMany() },
  recurringInvoice: { findMany: findMany() },
  customer: { findMany: findMany(), count: jest.fn().mockResolvedValue(3) },
  workCenter: { findMany: findMany() },
  billOfMaterials: { findMany: findMany() },
  routing: { findMany: findMany() },
  productionOrder: { findMany: findMany() },
  product: { findMany: findMany(), count: jest.fn().mockResolvedValue(2) },
  warehouse: { findMany: findMany() },
  warehouseBin: { findMany: findMany() },
  stockBinBalance: { findMany: findMany() },
  stockBalance: { findMany: findMany() },
};
jest.mock("@/lib/db", () => ({ get prisma() { return db; } }));
jest.mock("@/lib/auth", () => ({
  get requireTenant() { return tenant; },
  async requirePermission(required: PermissionCode) {
    const ctx = await tenant();
    if (!hasPermission(ctx.permissions, required)) throw forbidden();
    return ctx;
  },
}));
jest.mock("@/server/services/recurring", () => ({}));
jest.mock("@/server/services/manufacturing", () => ({}));
jest.mock("@/server/services/wms", () => ({}));

function grant(...permissions: PermissionCode[]) {
  tenant.mockResolvedValue({ companyId: "tenant", roleCode: "CUSTOM", permissions: new Set(permissions), branchIds: [], warehouseIds: [] });
}

beforeEach(() => {
  jest.clearAllMocks();
  grant();
});

it.each([
  ["journal:view", "journals", "recurringJournal", "recurringInvoice"],
  ["invoice:view", "invoices", "recurringInvoice", "recurringJournal"],
] as const)("recurring with %s reads only its allowed templates", async (permission, key, allowed, denied) => {
  grant(permission);
  db[allowed].findMany.mockResolvedValueOnce([
    { id: "template", nextRunAt: new Date(0), customer: { name: "Customer label" } },
  ]);

  const response = await recurring();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    journals: [], invoices: [], customers: [],
    [key]: [{ id: "template", ...(key === "invoices" && { customerName: "Customer label" }) }],
  });
  expect(db[allowed].findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { companyId: "tenant" } }));
  expect(db[denied].findMany).not.toHaveBeenCalled();
  expect(db.customer.findMany).not.toHaveBeenCalled();
});

it("recurring returns the customer picker with customer:view", async () => {
  grant("invoice:view", "customer:view");
  const customer = { id: "customer", name: "Customer", code: "C" };
  db.customer.findMany.mockResolvedValueOnce([customer]);

  const response = await recurring();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ customers: [customer] });
  expect(db.customer.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { companyId: "tenant", isActive: true },
  }));
});

it("manufacturing keeps BOM rows but skips unrelated datasets for a BOM-only grant", async () => {
  grant("bom:view");
  db.billOfMaterials.findMany.mockResolvedValueOnce([
    { id: "bom", quantity: 1, finishedProduct: { id: "p", sku: "P", name: "Product label" }, items: [] },
  ]);

  const response = await manufacturing();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    boms: [{ id: "bom", finishedProduct: { sku: "P" } }],
    orders: [], routings: [], workCenters: [], products: [], warehouses: [],
  });
  expect(db.billOfMaterials.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { companyId: "tenant" } }));
  for (const model of [db.productionOrder, db.routing, db.workCenter, db.product, db.warehouse]) {
    expect(model.findMany).not.toHaveBeenCalled();
  }
});

it("manufacturing reads each additional dataset with its own grant", async () => {
  grant("production_order:view", "routing:view", "work_center:view", "product:view", "warehouse:view");

  const response = await manufacturing();
  expect(response.status).toBe(200);
  for (const model of [db.productionOrder, db.routing, db.workCenter, db.product, db.warehouse]) {
    expect(model.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ companyId: "tenant" }) }));
  }
  expect(db.billOfMaterials.findMany).not.toHaveBeenCalled();
});

it("WMS warehouse viewers get bins and warehouses, not balances or products", async () => {
  grant("warehouse:view");
  db.warehouseBin.findMany.mockResolvedValueOnce([{ id: "bin", warehouseId: "wh", code: "A" }]);
  db.warehouse.findMany.mockResolvedValueOnce([{ id: "wh", code: "WH", name: "Warehouse" }]);

  const response = await wms();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ bins: [{ id: "bin" }], warehouses: [{ id: "wh" }], balances: [], products: [] });
  expect(db.stockBinBalance.findMany).not.toHaveBeenCalled();
  expect(db.product.findMany).not.toHaveBeenCalled();
});

it("WMS stock viewers retain balances and their bin labels without warehouse grants", async () => {
  grant("stock:view");
  db.stockBinBalance.findMany.mockResolvedValueOnce([{ id: "balance", bin: { code: "A" }, productId: "p", quantity: 2 }]);

  const response = await wms();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    bins: [], warehouses: [], products: [],
    balances: [{ id: "balance", binCode: "A", productId: "p", sku: "p", quantity: "2" }],
  });
  expect(db.stockBinBalance.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { companyId: "tenant" } }));
  expect(db.warehouseBin.findMany).not.toHaveBeenCalled();
  expect(db.warehouse.findMany).not.toHaveBeenCalled();
  expect(db.product.findMany).not.toHaveBeenCalled();
});

it.each([recurring, manufacturing, wms])("rejects module access with only company:view", async (get) => {
  grant("company:view");
  expect((await get()).status).toBe(403);
  for (const model of Object.values(db)) {
    for (const query of Object.values(model)) expect(query).not.toHaveBeenCalled();
  }
});

it("dashboard requires membership but not company:view and gates widgets separately", async () => {
  grant("customer:view");
  const response = await dashboard();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    customerCount: 3, productCount: 0, arTotal: "0.00", apTotal: "0.00", stockRows: [],
  });
  expect(db.customer.count).toHaveBeenCalledWith({ where: { companyId: "tenant", isArchived: false } });
  expect(db.product.count).not.toHaveBeenCalled();
  expect(db.stockBalance.findMany).not.toHaveBeenCalled();
});

it("dashboard denies requests without membership before querying widgets", async () => {
  tenant.mockRejectedValueOnce(unauthorized());
  expect((await dashboard()).status).toBe(401);
  for (const model of Object.values(db)) {
    for (const query of Object.values(model)) expect(query).not.toHaveBeenCalled();
  }
});
