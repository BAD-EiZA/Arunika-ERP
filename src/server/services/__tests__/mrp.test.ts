<<<<<<< HEAD
const mrpPrismaMock = {
  stockBalance: { findMany: jest.fn() },
  salesOrderItem: { findMany: jest.fn() },
  purchaseOrderItem: { findMany: jest.fn() },
  productionOrder: { findMany: jest.fn() },
  billOfMaterials: { findMany: jest.fn() },
  mrpRun: { create: jest.fn() },
  $transaction: jest.fn(),
};

jest.mock("@/lib/db", () => ({
  get prisma() {
    return mrpPrismaMock;
  },
}));

jest.mock("@/lib/document-number", () => ({
  nextDocumentNumber: jest.fn(async () => "MRP/001"),
}));

jest.mock("@/lib/errors", () => {
  class HttpError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  }
  return {
    HttpError,
    notFound: (m: string) => new HttpError(404, m),
    conflict: (m: string) => new HttpError(409, m),
    validationError: (m: string) => new HttpError(422, m),
  };
});

const { runMrp } = jest.requireActual("@/server/services/mrp");

describe("mrp horizon filtering", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mrpPrismaMock.stockBalance.findMany.mockResolvedValue([]);
    mrpPrismaMock.salesOrderItem.findMany.mockResolvedValue([]);
    mrpPrismaMock.purchaseOrderItem.findMany.mockResolvedValue([]);
    mrpPrismaMock.productionOrder.findMany.mockResolvedValue([]);
    mrpPrismaMock.billOfMaterials.findMany.mockResolvedValue([]);
    mrpPrismaMock.$transaction.mockImplementation(async (fn) => fn(mrpPrismaMock));
    mrpPrismaMock.mrpRun.create.mockResolvedValue({ id: "run", lines: [] });
  });

  it("plans early shortages even when later supply covers horizon totals", async () => {
    const first = new Date(Date.now() + 86_400_000);
    first.setUTCHours(0, 0, 0, 0);
    const later = new Date(first.getTime() + 86_400_000);
    mrpPrismaMock.stockBalance.findMany.mockResolvedValue([{ productId: "fg", quantityOnHand: "1" }]);
    mrpPrismaMock.salesOrderItem.findMany.mockResolvedValue([
      { productId: "fg", quantity: "5", quantityDelivered: "1", salesOrder: { deliveryDate: first } },
      { productId: "fg", quantity: "5", quantityDelivered: "0", salesOrder: { deliveryDate: later } },
    ]);
    mrpPrismaMock.purchaseOrderItem.findMany.mockResolvedValue([
      { productId: "fg", quantity: "6", quantityReceived: "1", purchaseOrder: { expectedDate: later } },
      { productId: "raw", quantity: "8", quantityReceived: "0", purchaseOrder: { expectedDate: later } },
    ]);
    mrpPrismaMock.billOfMaterials.findMany.mockResolvedValue([
      { finishedProductId: "fg", version: 1, createdAt: first, quantity: "1", items: [{ productId: "raw", quantity: "2", scrapPct: "0" }] },
    ]);
    await runMrp({ companyId: "c", userId: "u" });
    expect(mrpPrismaMock.mrpRun.create.mock.lastCall[0].data.lines.create).toEqual(expect.arrayContaining([
      expect.objectContaining({ productId: "fg", suggestionType: "PRODUCE", quantity: "3.0000", dueDate: first }),
      expect.objectContaining({ productId: "raw", suggestionType: "PURCHASE", quantity: "6.0000", dueDate: first }),
    ]));
  });

  it("plans open MO materials before the MO's out-of-horizon completion", async () => {
    const start = new Date();
    start.setUTCHours(0, 0, 0, 0);
    const finish = new Date(start.getTime() + 8 * 86_400_000);
    mrpPrismaMock.productionOrder.findMany.mockResolvedValue([{
      finishedProductId: "fg", plannedQty: "4", completedQty: "1",
      plannedStart: start, plannedEnd: finish,
      materials: [{ productId: "raw", plannedQty: "9", issuedQty: "4" }],
    }]);
    mrpPrismaMock.salesOrderItem.findMany.mockResolvedValue([
      { productId: "fg", quantity: "2", quantityDelivered: "0", salesOrder: { deliveryDate: start } },
    ]);
    await runMrp({ companyId: "c", userId: "u", horizonDays: 7 });
    expect(mrpPrismaMock.mrpRun.create.mock.lastCall[0].data.lines.create).toEqual(expect.arrayContaining([
      expect.objectContaining({ productId: "raw", quantity: "5.0000", dueDate: start }),
      expect.objectContaining({ productId: "fg", quantity: "2.0000", dueDate: start }),
    ]));
  });

  it("uses latest active BOM once regardless of version row order", async () => {
    mrpPrismaMock.salesOrderItem.findMany.mockResolvedValue([{ productId: "fg", quantity: "3", quantityDelivered: "0", salesOrder: { deliveryDate: null } }]);
    const older = { finishedProductId: "fg", version: 1, createdAt: new Date("2025-01-01"), quantity: "1", items: [{ productId: "old", quantity: "4", scrapPct: "0" }] };
    const newer = { finishedProductId: "fg", version: 2, createdAt: new Date("2025-02-01"), quantity: "1", items: [{ productId: "new", quantity: "2", scrapPct: "0" }] };
    for (const order of [[newer, older], [older, newer]]) {
      mrpPrismaMock.billOfMaterials.findMany.mockResolvedValue(order);
      await runMrp({ companyId: "c", userId: "u" });
      const lines = mrpPrismaMock.mrpRun.create.mock.lastCall[0].data.lines.create;
      expect(lines.find((line: { productId: string }) => line.productId === "new")).toMatchObject({ quantity: "6.0000", suggestionType: "PURCHASE" });
      expect(lines.find((line: { productId: string }) => line.productId === "old")).toBeUndefined();
    }
  });

  it("explodes three levels independently of BOM order without repeating intermediate demand", async () => {
    mrpPrismaMock.salesOrderItem.findMany.mockResolvedValue([{ productId: "top", quantity: "2", quantityDelivered: "0", salesOrder: { deliveryDate: null } }]);
    const boms = [
      { finishedProductId: "top", version: 1, createdAt: new Date(), quantity: "1", items: [{ productId: "mid", quantity: "3", scrapPct: "0" }] },
      { finishedProductId: "mid", version: 1, createdAt: new Date(), quantity: "1", items: [{ productId: "low", quantity: "2", scrapPct: "0" }] },
      { finishedProductId: "low", version: 1, createdAt: new Date(), quantity: "1", items: [{ productId: "raw", quantity: "4", scrapPct: "0" }] },
    ];
    for (const order of [boms, [...boms].reverse()]) {
      mrpPrismaMock.billOfMaterials.findMany.mockResolvedValue(order);
      await runMrp({ companyId: "c", userId: "u" });
      const lines = mrpPrismaMock.mrpRun.create.mock.lastCall[0].data.lines.create;
      expect(Object.fromEntries(lines.map((line: { productId: string; quantity: string }) => [line.productId, line.quantity])))
        .toEqual({ top: "2.0000", mid: "6.0000", low: "12.0000", raw: "48.0000" });
    }
  });

  it.each(["cycle", "depth"])("rejects pending explosion from %s before persisting", async (kind) => {
    mrpPrismaMock.salesOrderItem.findMany.mockResolvedValue([{ productId: "p0", quantity: "1", quantityDelivered: "0", salesOrder: { deliveryDate: null } }]);
    const boms = Array.from({ length: kind === "cycle" ? 2 : 11 }, (_, index) => ({
      finishedProductId: `p${index}`, version: 1, createdAt: new Date(), quantity: "1",
      items: [{ productId: kind === "cycle" && index === 1 ? "p0" : `p${index + 1}`, quantity: "1", scrapPct: "0" }],
    }));
    for (const order of [boms, [...boms].reverse()]) {
      mrpPrismaMock.billOfMaterials.findMany.mockResolvedValue(order);
      await expect(runMrp({ companyId: "c", userId: "u" })).rejects.toThrow("BOM bersiklus atau melebihi kedalaman 10");
    }
    expect(mrpPrismaMock.$transaction).not.toHaveBeenCalled();
    expect(mrpPrismaMock.mrpRun.create).not.toHaveBeenCalled();
  });

  it("accepts exactly ten levels ending in a purchase item", async () => {
    mrpPrismaMock.salesOrderItem.findMany.mockResolvedValue([{ productId: "p0", quantity: "1", quantityDelivered: "0", salesOrder: { deliveryDate: null } }]);
    mrpPrismaMock.billOfMaterials.findMany.mockResolvedValue(Array.from({ length: 10 }, (_, index) => ({
      finishedProductId: `p${index}`, version: 1, createdAt: new Date(), quantity: "1",
      items: [{ productId: `p${index + 1}`, quantity: "1", scrapPct: "0" }],
    })).reverse());
    await runMrp({ companyId: "c", userId: "u" });
    expect(mrpPrismaMock.mrpRun.create.mock.lastCall[0].data.lines.create).toContainEqual(expect.objectContaining({
      productId: "p10", quantity: "1.0000", suggestionType: "PURCHASE",
    }));
  });

  it("rejects non-positive / non-integer horizon", async () => {
    await expect(runMrp({ companyId: "c", userId: "u", horizonDays: 0 })).rejects.toThrow("Horizon");
    await expect(runMrp({ companyId: "c", userId: "u", horizonDays: 2.5 })).rejects.toThrow("Horizon");
  });

  it("filters SO demand, PO supply, and MOs to horizon window", async () => {
    await runMrp({ companyId: "c", userId: "u", horizonDays: 7 });

    const soWhere = mrpPrismaMock.salesOrderItem.findMany.mock.calls[0][0].where.salesOrder;
    expect(soWhere.OR).toEqual([
      { deliveryDate: null },
      { deliveryDate: { lte: expect.any(Date) } },
    ]);

    const poWhere = mrpPrismaMock.purchaseOrderItem.findMany.mock.calls[0][0].where.purchaseOrder;
    expect(poWhere.OR).toEqual([
      { expectedDate: null },
      { expectedDate: { lte: expect.any(Date) } },
    ]);

    const moWhere = mrpPrismaMock.productionOrder.findMany.mock.calls[0][0].where;
    expect(moWhere.status).toEqual({ in: ["RELEASED", "IN_PROGRESS"] });
    expect(moWhere.OR).toEqual([
      { plannedEnd: null },
      { plannedEnd: { lte: expect.any(Date) } },
      { plannedStart: { lte: expect.any(Date) } },
    ]);

    const until = poWhere.OR[1].expectedDate.lte as Date;
    expect(until.getTime() - Date.now()).toBeGreaterThan(6 * 24 * 3600 * 1000);
    expect(until.getTime() - Date.now()).toBeLessThan(8 * 24 * 3600 * 1000);
  });
=======
import { runMrp } from "../mrp";
const db = {
  stockBalance:{findMany:jest.fn(async()=>[])}, salesOrderItem:{findMany:jest.fn(async()=>[{productId:"fg",quantity:"2",quantityDelivered:"0"}])},
  purchaseOrderItem:{findMany:jest.fn(async()=>[])}, productionOrder:{findMany:jest.fn(async()=>[])},
  billOfMaterials:{findMany:jest.fn()}, mrpRun:{create:jest.fn(async (args)=>args.data)},
  stockReservation:{findMany:jest.fn(async()=>[])}, $queryRaw:jest.fn(async()=>[{locked:true}]),
  $transaction:jest.fn(async(fn:(tx:typeof db)=>Promise<unknown>)=>fn(db)),
};
jest.mock("@/lib/db",()=>({get prisma(){return db;}}));
jest.mock("@/lib/document-number",()=>({nextDocumentNumber:jest.fn(async()=>"MRP/1")}));
it("explodes unordered multilevel BOM once using latest version",async()=>{
  db.billOfMaterials.findMany.mockResolvedValue([
    {finishedProductId:"sub",version:1,quantity:"1",items:[{productId:"raw",quantity:"3",scrapPct:"0"}]},
    {finishedProductId:"fg",version:1,quantity:"1",items:[{productId:"sub",quantity:"99",scrapPct:"0"}]},
    {finishedProductId:"fg",version:2,quantity:"1",items:[{productId:"sub",quantity:"2",scrapPct:"0"}]},
  ]);
  const result=await runMrp({companyId:"c",userId:"u",planning:{calendar:{workingDays:[0,1,2,3,4,5,6],holidays:[]},products:["fg","sub","raw"].map(productId=>({productId,leadTimeDays:0,lotSize:"1",safetyStock:"0"}))}});
  expect(result.lines.create.find((l:{productId:string})=>l.productId==="raw")?.quantity).toBe("12.0000");
  expect(result.lines.create.find((l:{productId:string})=>l.productId==="sub")?.quantity).toBe("4.0000");
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
});
