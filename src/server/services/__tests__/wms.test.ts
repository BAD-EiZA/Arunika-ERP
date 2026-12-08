<<<<<<< HEAD
import { createWarehouseBin, pickFromBin, putawayToBin } from "@/server/services/wms";

const db = {
  $transaction: jest.fn(),
  $queryRaw: jest.fn(),
  warehouse: { findFirst: jest.fn() },
  warehouseBin: { findFirst: jest.fn(), create: jest.fn() },
  stockBalance: { findUnique: jest.fn() },
  stockBinBalance: { aggregate: jest.fn(), findUnique: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
};
jest.mock("@/lib/db", () => ({ get prisma() { return db; } }));
const bin = { companyId: "c1", warehouseId: "w1", code: " A ", name: " Shelf " };
const stock = { companyId: "c1", warehouseId: "w1", binId: "b1", productId: "p1", quantity: 3 };
const pick = { companyId: "c1", binId: "b1", productId: "p1", quantity: 2 };

beforeEach(() => {
  jest.resetAllMocks();
  db.$transaction.mockImplementation((fn: (tx: typeof db) => unknown) => fn(db));
  db.warehouse.findFirst.mockResolvedValue({ id: "w1" });
  db.warehouseBin.findFirst.mockResolvedValue({ id: "b1" });
  db.stockBalance.findUnique.mockResolvedValue({ quantityOnHand: "10" });
  db.stockBinBalance.aggregate.mockResolvedValue({ _sum: { quantity: "2" } });
  db.stockBinBalance.findUnique.mockResolvedValue(null);
  db.stockBinBalance.findFirst.mockResolvedValue({ id: "s1", warehouseId: "w1", quantity: "4" });
  db.stockBinBalance.create.mockImplementation(async ({ data }) => data);
  db.stockBinBalance.update.mockImplementation(async ({ data }) => data);
});

describe("concurrency guards", () => {
  it("keeps capacity reads and writes on the ReadCommitted transaction client", async () => {
    const tx = {
      $queryRaw: jest.fn(),
      warehouseBin: { findFirst: jest.fn().mockResolvedValue({ id: "b1" }) },
      stockBalance: { findUnique: jest.fn().mockResolvedValue({ quantityOnHand: "10" }) },
      stockBinBalance: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { quantity: "2" } }),
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: "s1" }),
      },
    };
    db.$transaction.mockImplementation(async (fn) => fn(tx));
    await putawayToBin(stock);
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "ReadCommitted" });
    expect(tx.stockBalance.findUnique).toHaveBeenCalledTimes(1);
    expect(tx.stockBinBalance.aggregate).toHaveBeenCalledWith({
      where: { companyId: "c1", warehouseId: "w1", productId: "p1" },
      _sum: { quantity: true },
    });
    expect(tx.stockBinBalance.create).toHaveBeenCalledTimes(1);
    expect(db.warehouseBin.findFirst).not.toHaveBeenCalled();
    expect(db.stockBalance.findUnique).not.toHaveBeenCalled();
    expect(db.stockBinBalance.aggregate).not.toHaveBeenCalled();
    expect(db.stockBinBalance.create).not.toHaveBeenCalled();
  });

  it("keeps pick reads and atomic decrements on the ReadCommitted transaction client", async () => {
    const tx = { $queryRaw: jest.fn(), stockBalance: { findUnique: jest.fn().mockResolvedValue({ quantityOnHand: "10" }) }, stockBinBalance: {
      findFirst: jest.fn().mockResolvedValue({ id: "s1", warehouseId: "w1", quantity: "4" }),
      update: jest.fn().mockResolvedValue({ id: "s1", quantity: "2" }),
    } };
    db.$transaction.mockImplementation(async (fn) => fn(tx));
    await pickFromBin(pick);
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "ReadCommitted" });
    expect(tx.stockBinBalance.update).toHaveBeenCalledWith({
      where: { id: "s1" }, data: { quantity: { decrement: "2.0000" } },
    });
    expect(db.stockBinBalance.findFirst).not.toHaveBeenCalled();
    expect(db.stockBinBalance.update).not.toHaveBeenCalled();
  });

  it.each(["putaway", "pick"])("takes the product lock before %s reads stock or bin quantities", async (operation) => {
    const lock = jest.fn();
    db.$transaction.mockImplementationOnce(async (fn) => fn({ ...db, $queryRaw: lock }));
    await (operation === "putaway" ? putawayToBin(stock) : pickFromBin(pick));
    expect(lock).toHaveBeenCalledWith(expect.arrayContaining([expect.stringContaining('FROM "Product"')]), "p1", "c1");
    const binRead = operation === "putaway" ? db.stockBinBalance.aggregate : db.stockBinBalance.findFirst;
    expect(lock.mock.invocationCallOrder[0]).toBeLessThan(binRead.mock.invocationCallOrder[0]);
    expect(lock.mock.invocationCallOrder[0]).toBeLessThan(db.stockBalance.findUnique.mock.invocationCallOrder[0]);
  });

  it.each(["putaway", "pick"])("maps %s serialization failures to HTTP 409; preserves other errors", async (operation) => {
    const run = () => operation === "putaway" ? putawayToBin(stock) : pickFromBin(pick);
    db.$transaction.mockRejectedValueOnce({ code: "P2034" });
    await expect(run()).rejects.toMatchObject({ code: "CONFLICT", status: 409 });
    db.$transaction.mockRejectedValueOnce({ code: "P2002" });
    await expect(run()).rejects.toMatchObject({ code: "CONFLICT", status: 409 });
    const error = new Error("database unavailable");
    db.$transaction.mockRejectedValueOnce(error);
    await expect(run()).rejects.toBe(error);
  });
});

describe("bins", () => {
  it("validates and scopes bin creation", async () => {
    await expect(createWarehouseBin({ ...bin, code: " " })).rejects.toThrow("Kode dan nama");
    db.warehouse.findFirst.mockResolvedValueOnce(null);
    await expect(createWarehouseBin(bin)).rejects.toThrow("Gudang tidak ditemukan");
    await createWarehouseBin(bin);
    expect(db.warehouse.findFirst).toHaveBeenCalledWith({ where: { id: "w1", companyId: "c1" } });
    expect(db.warehouseBin.create).toHaveBeenCalledWith({ data: expect.objectContaining({ code: "A", name: "Shelf", companyId: "c1" }) });
  });
  it("putaway validates active tenant bin and available warehouse quantity", async () => {
    await expect(putawayToBin({ ...stock, quantity: 0 })).rejects.toThrow("Qty putaway");
    db.warehouseBin.findFirst.mockResolvedValueOnce(null);
    await expect(putawayToBin(stock)).rejects.toThrow("Bin tidak ditemukan");
    expect(db.warehouseBin.findFirst).toHaveBeenCalledWith({ where: expect.objectContaining({ companyId: "c1", warehouseId: "w1", isActive: true }) });
    await expect(putawayToBin({ ...stock, quantity: 9 })).rejects.toThrow("melebihi stok");
    expect((await putawayToBin(stock)).quantity).toBe("3.0000");
    db.stockBinBalance.findUnique.mockResolvedValueOnce({ id: "s1", quantity: "2" });
    await putawayToBin(stock);
    expect(db.stockBinBalance.update).toHaveBeenCalledWith({
      where: { id: "s1" }, data: { quantity: { increment: "3.0000" } },
    });
  });
  it("rejects a selected warehouse that does not match the chosen bin balance", async () => {
    db.stockBinBalance.findFirst.mockImplementationOnce(async ({ where }) =>
      where.warehouseId === "w2" ? null : { id: "s1", warehouseId: "w1", quantity: "4" },
    );
    await expect(pickFromBin({ ...pick, warehouseId: "w2" })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(db.stockBinBalance.update).not.toHaveBeenCalled();
  });

  it("rejects picks above physical on-hand even if a stale bin shows more", async () => {
    db.stockBalance.findUnique.mockResolvedValueOnce({ quantityOnHand: "1" });
    await expect(pickFromBin(pick)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(db.stockBinBalance.update).not.toHaveBeenCalled();
  });

  it.each(["0.00001", "1.23456", "invalid", "Infinity"])("rejects invalid bin quantity %s before any write", async (quantity) => {
    await expect(putawayToBin({ ...stock, quantity })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(pickFromBin({ ...pick, quantity })).rejects.toMatchObject({ code: "VALIDATION" });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("pick scopes tenant, bin tenant, active bin; rejects foreign and short balances", async () => {
    await expect(pickFromBin({ ...pick, quantity: 0 })).rejects.toThrow("Qty pick");
    db.stockBinBalance.findFirst.mockResolvedValueOnce(null);
    await expect(pickFromBin(pick)).rejects.toThrow("Stok bin tidak cukup");
    db.stockBinBalance.findFirst.mockResolvedValueOnce({ id: "s1", quantity: "1" });
    await expect(pickFromBin(pick)).rejects.toThrow("Stok bin tidak cukup");
    await pickFromBin(pick);
    expect(db.stockBinBalance.update).toHaveBeenCalledWith({
      where: { id: "s1" }, data: { quantity: { decrement: "2.0000" } },
    });
    expect(db.stockBinBalance.findFirst).toHaveBeenCalledWith({ where: {
      companyId: "c1", binId: "b1", productId: "p1", bin: { companyId: "c1", isActive: true },
    } });
    expect(db.stockBinBalance.update).toHaveBeenCalledTimes(1);
=======
const db = {
  warehouse: { findFirst: jest.fn(async () => ({ id: "w1", companyId: "c1", branchId: "br1" })) },
  product: { findFirst: jest.fn(async () => ({ id: "p1", companyId: "c1", type: "STOCK" })) },
  warehouseBin: {
    findFirst: jest.fn(),
    create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "bin1", ...data })),
  },
  stockBalance: {
    findUnique: jest.fn(async () => ({ id: "b1", quantityOnHand: "10", quantityReserved: "0", averageCost: "0" })),
  },
  stockBinBalance: {
    aggregate: jest.fn(async () => ({ _sum: { quantity: "0" } })),
    findUnique: jest.fn(async () => null),
    create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "sbb1", ...data })),
    update: jest.fn(),
  },
  $transaction: jest.fn(),
};

jest.mock("@/lib/db", () => ({
  prisma: new Proxy({}, { get: (_, key) => db[key as keyof typeof db] }),
}));

import { createWarehouseBin, pickFromBin, putawayToBin } from "@/server/services/wms";

describe("wms tenant guards", () => {
  it("serializes putaway capacity checks within a transaction", async () => {
    const tx = { ...db, $executeRaw: jest.fn(async () => 1) };
    db.$transaction.mockImplementation(async (run) => run(tx));
    db.warehouseBin.findFirst.mockResolvedValueOnce({ id: "bin1", companyId: "c1", warehouseId: "w1" });
    await putawayToBin({ companyId: "c1", warehouseId: "w1", binId: "bin1", productId: "p1", quantity: 3 });
    expect(db.$transaction).toHaveBeenCalled();
    expect(tx.$executeRaw).toHaveBeenCalled();
    expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(db.stockBinBalance.aggregate.mock.invocationCallOrder[0]);
    expect(db.stockBinBalance.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ quantity: "3.0000" }) }));
  });
  it("serializes bin picks before reading quantity", async () => {
    const tx = { ...db, $executeRaw: jest.fn(async () => 1) };
    db.$transaction.mockImplementation(async (run) => run(tx));
    db.warehouseBin.findFirst.mockResolvedValueOnce({ id: "bin1", companyId: "c1", warehouseId: "w1" });
    db.stockBinBalance.findUnique.mockResolvedValueOnce({ id: "sbb1", companyId: "c1", warehouseId: "w1", quantity: "4" });
    await pickFromBin({ companyId: "c1", binId: "bin1", productId: "p1", quantity: 3 });
    expect(db.$transaction).toHaveBeenCalled();
    expect(tx.$executeRaw).toHaveBeenCalled();
    expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(db.stockBinBalance.findUnique.mock.invocationCallOrder[0]);
    expect(db.stockBinBalance.update).toHaveBeenCalledWith({ where: { id: "sbb1" }, data: { quantity: "1.0000" } });
  });
  beforeEach(() => jest.clearAllMocks());

  it("createWarehouseBin rejects warehouse from another company", async () => {
    db.warehouse.findFirst.mockResolvedValueOnce(null);
    await expect(createWarehouseBin({
      companyId: "c1", warehouseId: "foreign", code: "A1", name: "Aisle 1",
    })).rejects.toThrow("Gudang tidak ditemukan");
    expect(db.warehouseBin.create).not.toHaveBeenCalled();
  });

  it("createWarehouseBin rejects warehouse outside user access", async () => {
    await expect(createWarehouseBin({
      companyId: "c1", warehouseId: "w1", code: "A1", name: "A1",
      access: { branchIds: ["br1"], warehouseIds: ["other"] },
    })).rejects.toThrow();
    expect(db.warehouseBin.create).not.toHaveBeenCalled();
  });

  it("putaway rejects a product outside the company", async () => {
    db.product.findFirst.mockResolvedValueOnce(null);
    db.warehouseBin.findFirst.mockResolvedValueOnce({ id: "bin1", companyId: "c1", warehouseId: "w1" });
    await expect(putawayToBin({
      companyId: "c1", warehouseId: "w1", binId: "bin1", productId: "foreign", quantity: 1,
    })).rejects.toThrow("Produk tidak ditemukan");
    expect(db.stockBinBalance.create).not.toHaveBeenCalled();
  });

  it("putawayToBin rejects when warehouse not owned by company", async () => {
    db.warehouse.findFirst.mockResolvedValueOnce(null);
    await expect(putawayToBin({
      companyId: "c1", warehouseId: "foreign", binId: "bin1", productId: "p1", quantity: 1,
    })).rejects.toThrow("Gudang tidak ditemukan");
    expect(db.stockBinBalance.create).not.toHaveBeenCalled();
  });

  it("pickFromBin rejects when bin warehouse not owned by company", async () => {
    db.warehouseBin.findFirst.mockResolvedValueOnce(null);
    await expect(pickFromBin({
      companyId: "c1", binId: "foreignBin", productId: "p1", quantity: 1,
    })).rejects.toThrow("Bin tidak ditemukan");
    expect(db.stockBinBalance.update).not.toHaveBeenCalled();
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
  });
});
