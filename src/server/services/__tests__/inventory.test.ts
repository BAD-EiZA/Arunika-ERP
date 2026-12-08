describe("transfer and stocktake", () => {
  function tx() {
    const base = makeTx();
    return {
      ...base,
      warehouse: { findMany: jest.fn(async () => [{ id: "w1" }, { id: "w2" }]), findFirst: jest.fn(async () => ({ id: "w1" })) },
      stockBalance: {
        ...base.stockBalance,
        findFirst: jest.fn(async () => ({ quantityOnHand: "10", quantityReserved: "2", averageCost: "25" })),
        findUnique: jest.fn(async () => ({ id: "b1", companyId: "c1", quantityOnHand: "10", quantityReserved: "2", averageCost: "25" })),
      },
    };
  }
  const transfer = { companyId: "c1", fromWarehouseId: "w1", toWarehouseId: "w2", productId: "p1", quantity: 2, referenceId: "t1" };
  const count = { companyId: "c1", warehouseId: "w1", productId: "p1", countedQty: 7, referenceId: "o1" };
  it("posts paired transfer movements at source cost", async () => {
    const t = tx();
    const result = await transferStock(t as never, transfer);
    expect(result.outbound.type).toBe("TRANSFER_OUT");
    expect(result.inbound.type).toBe("TRANSFER_IN");
    expect(result.inbound.unitCost).toBe("25.0000");
    expect(t.stockBalance.update).toHaveBeenCalledTimes(2);
    expect(t.warehouse.findMany).toHaveBeenCalledWith({ where: { id: { in: ["w1", "w2"] }, companyId: "c1", isActive: true } });
  });
  it("rejects same warehouse, reserved stock, missing warehouse", async () => {
    const t = tx();
    await expect(transferStock(t as never, { ...transfer, toWarehouseId: "w1" })).rejects.toThrow("Transfer tidak valid");
    await expect(transferStock(t as never, { ...transfer, quantity: 9 })).rejects.toThrow("Stok tersedia tidak mencukupi");
    t.warehouse.findMany.mockResolvedValueOnce([{ id: "w1" }]);
    await expect(transferStock(t as never, transfer)).rejects.toThrow("Gudang tidak ditemukan");
    expect(t.stockMovement.create).not.toHaveBeenCalled();
  });
  it.each([[7, "ADJUSTMENT_OUT", "3.0000"], [12, "OPNAME_CORRECTION", "2.0000"]])("posts count %s", async (countedQty, type, quantity) => {
    const result = await postStocktake(tx() as never, { ...count, countedQty });
    expect(result).toEqual(expect.objectContaining({ type, quantity, referenceType: "STOCK_OPNAME", unitCost: "25.0000" }));
  });
  it("skips equal counts; rejects negative and reserved counts", async () => {
    const t = tx();
    expect(await postStocktake(t as never, { ...count, countedQty: 10 })).toBeNull();
    await expect(postStocktake(t as never, { ...count, countedQty: -1 })).rejects.toThrow("Opname tidak valid");
    await expect(postStocktake(t as never, { ...count, countedQty: 1 })).rejects.toThrow("reservasi");
    expect(t.stockMovement.create).not.toHaveBeenCalled();
  });
});
describe("stocktake workflow", () => {
  const opname = { id: "o1", companyId: "c1", warehouseId: "w1", status: "DRAFT", items: [] };
  const stocktakeTx = (overrides: Record<string, unknown> = {}) => {
    const base = makeTx();
    return {
      ...base,
      stockOpname: {
      findFirst: jest.fn(async (): Promise<Record<string, unknown> | null> => ({ ...opname, ...(overrides.doc ?? {}) })),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...opname, ...data })),
      },
      stockOpnameItem: {
      createMany: jest.fn(async () => ({ count: 1 })),
      findFirst: jest.fn(async (): Promise<Record<string, unknown> | null> => overrides.item ?? { id: "i1", opnameId: "o1", systemQty: "10", countedQty: null }),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "i1", ...data })),
      },
      stockBalance: {
        ...base.stockBalance,
        findMany: jest.fn(async () => [{ productId: "p1", quantityOnHand: "10" }]),
        findFirst: jest.fn(async () => ({ quantityOnHand: "10", quantityReserved: "2", averageCost: "25" })),
        findUnique: jest.fn(async () => ({ id: "b1", companyId: "c1", quantityOnHand: "10", quantityReserved: "2", averageCost: "25" })),
      },
      warehouse: { findFirst: jest.fn(async () => ({ id: "w1" })) },
    };
  };
  it("snapshots stock for draft empty opname only", async () => {
    const t = stocktakeTx();
    const doc = await snapshotStocktake(t as never, { companyId: "c1", opnameId: "o1" });
    expect(doc.status).toBe("COUNTING");
    expect(t.stockOpnameItem.createMany).toHaveBeenCalledWith({ data: [{ opnameId: "o1", productId: "p1", systemQty: "10" }] });
    t.stockOpname.findFirst.mockResolvedValueOnce(null);
    await expect(snapshotStocktake(t as never, { companyId: "c2", opnameId: "o1" })).rejects.toThrow("tidak dapat dimulai");
    t.stockOpname.findFirst.mockResolvedValueOnce({ ...opname, status: "COUNTING", items: [{ id: "i1" }] });
    await expect(snapshotStocktake(t as never, { companyId: "c1", opnameId: "o1" })).rejects.toThrow("tidak dapat dimulai");
  });
  it("records counted qty with diff, scoped to COUNTING docs", async () => {
    const t = stocktakeTx();
    const item = await recordStocktakeCount(t as never, { companyId: "c1", opnameId: "o1", itemId: "i1", countedQty: 7 });
    expect(item).toEqual(expect.objectContaining({ countedQty: "7.0000", differenceQty: "-3.0000" }));
    await expect(recordStocktakeCount(t as never, { companyId: "c1", opnameId: "o1", itemId: "i1", countedQty: -1 })).rejects.toThrow("Opname tidak valid");
    t.stockOpnameItem.findFirst.mockResolvedValueOnce(null);
    await expect(recordStocktakeCount(t as never, { companyId: "c1", opnameId: "o1", itemId: "i1", countedQty: 1 })).rejects.toThrow("tidak dapat dihitung");
  });
  it("approves complete counts and posts corrections", async () => {
    const t = stocktakeTx({ doc: { status: "REVIEW", items: [{ productId: "p1", systemQty: "10", countedQty: "7" }] } });
    const doc = await approveStocktake(t as never, { companyId: "c1", opnameId: "o1", createdById: "u1" });
    expect(doc.status).toBe("POSTED");
    expect(t.stockOpname.update).toHaveBeenCalledWith({ where: { id: "o1" }, data: expect.objectContaining({ status: "POSTED" }) });
    const correction = t.stockMovement.create.mock.calls.map(([c]) => c.data).find((d) => d.type === "ADJUSTMENT_OUT");
    expect(correction).toEqual(expect.objectContaining({ quantity: "3.0000", referenceId: "o1" }));
  });
  it("approves already-posted idempotently; rejects incomplete or drifted snapshots", async () => {
    const t = stocktakeTx({ doc: { status: "POSTED" } });
    expect((await approveStocktake(t as never, { companyId: "c1", opnameId: "o1" })).status).toBe("POSTED");
    expect(t.stockMovement.create).not.toHaveBeenCalled();
    const incomplete = stocktakeTx({ doc: { status: "REVIEW", items: [{ productId: "p1", systemQty: "10", countedQty: null }] } });
    await expect(approveStocktake(incomplete as never, { companyId: "c1", opnameId: "o1" })).rejects.toThrow("belum lengkap");
    const empty = stocktakeTx({ doc: { status: "COUNTING", items: [] } });
    await expect(approveStocktake(empty as never, { companyId: "c1", opnameId: "o1" })).rejects.toThrow("belum lengkap");
    const drifted = stocktakeTx({ doc: { status: "REVIEW", items: [{ productId: "p1", systemQty: "10", countedQty: "7" }] } });
    drifted.stockBalance.findFirst = jest.fn(async () => ({ quantityOnHand: "12", quantityReserved: "0" }));
    await expect(approveStocktake(drifted as never, { companyId: "c1", opnameId: "o1" })).rejects.toThrow("hitung ulang");
    const badStatus = stocktakeTx({ doc: { status: "DRAFT", items: [{ productId: "p1", systemQty: "10", countedQty: "7" }] } });
    await expect(approveStocktake(badStatus as never, { companyId: "c1", opnameId: "o1" })).rejects.toThrow("Status opname tidak valid");
  });
});



import {
  adjustReservation,
  getAvailableQty,
  postStockMovement,
  transferStock,
  postStocktake,
  snapshotStocktake,
  recordStocktakeCount,
  approveStocktake,
} from "@/server/services/inventory";

const prismaMock = {
  stockBalance: {
    findFirst: jest.fn(),
  },
};

jest.mock("@/lib/db", () => ({
  prisma: {
    stockBalance: {
      findFirst: (...args: unknown[]) => prismaMock.stockBalance.findFirst(...args),
    },
  },
}));

function makeTx(overrides: Record<string, unknown> = {}) {
  const balanceStore: Record<string, unknown> = {};
  return {
<<<<<<< HEAD
    $queryRaw: jest.fn(),
    stockBinBalance: { aggregate: jest.fn(async () => ({ _sum: { quantity: null } })) },
=======
    $executeRaw: jest.fn(async () => 1),
    warehouse: { findFirst: jest.fn(async () => ({ id: "w1", companyId: "c1", branchId: "br1" })) },
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
    stockMovement: {
      findUnique: jest.fn(async () => null),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: "m1",
        ...data,
      })),
    },
    warehouse: {
      findFirst: jest.fn(async () => ({ id: "w1", companyId: "c1", isActive: true })),
    },
    product: {
      findFirst: jest.fn(async () => ({
        id: "p1",
        sku: "SKU1",
        type: "STOCK",
        purchasePrice: "100",
        companyId: "c1",
      })),
    },
    stockBalance: {
      findUnique: jest.fn(async () => balanceStore.current ?? null),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: "b1", ...data };
        balanceStore.current = row;
        return row;
      }),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        balanceStore.current = { ...(balanceStore.current as object), ...data };
        return balanceStore.current;
      }),
    },
    ...overrides,
  };
}

describe("inventory", () => {
<<<<<<< HEAD
  it.each(["different company", "inactive", "missing"])("rejects %s warehouse before changing stock", async (reason) => {
    const tx = makeTx();
    const row = reason === "missing" ? null : { id: "w1", companyId: reason === "different company" ? "c2" : "c1", isActive: reason !== "inactive" };
    tx.warehouse.findFirst.mockImplementationOnce(async ({ where }: { where: { id: string; companyId: string; isActive: boolean } }) =>
      row?.id === where.id && row.companyId === where.companyId && row.isActive === where.isActive ? row : null,
    );
    await expect(postStockMovement(tx as never, {
      companyId: "c1", warehouseId: "w1", productId: "p1", type: "ADJUSTMENT_IN", quantity: 1,
    })).rejects.toThrow("Gudang tidak ditemukan atau tidak aktif");
    expect(tx.warehouse.findFirst).toHaveBeenCalledWith({ where: { id: "w1", companyId: "c1", isActive: true } });
    expect(tx.stockBalance.create).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
=======
  it("rejects a warehouse outside the company before mutation", async () => {
    const tx = makeTx({ warehouse: { findFirst: jest.fn(async () => null) } });
    await expect(postStockMovement(tx as never, {
      companyId: "c1", warehouseId: "foreign", productId: "p1",
      type: "OPENING_BALANCE", quantity: 1,
    })).rejects.toThrow("Gudang tidak ditemukan");
    expect(tx.stockBalance.create).not.toHaveBeenCalled();
  });
  it("serializes balance creation per warehouse and product", async () => {
    const tx = makeTx();
    await postStockMovement(tx as never, {
      companyId: "c1", warehouseId: "w1", productId: "p1",
      type: "OPENING_BALANCE", quantity: 1,
    });
    expect(tx.$executeRaw).toHaveBeenCalled();
    expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.stockBalance.findUnique.mock.invocationCallOrder[0]);
  });
  it("locks an idempotency key before looking up its movement", async () => {
    const tx = makeTx();
    await postStockMovement(tx as never, {
      companyId: "c1", warehouseId: "w1", productId: "p1", type: "OPENING_BALANCE", quantity: 1, idempotencyKey: "same",
    });
    expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.stockMovement.findUnique.mock.invocationCallOrder[0]);
  });
  it("rejects movement outside supplied branch access", async () => {
    const tx = makeTx();
    await expect(postStockMovement(tx as never, {
      companyId: "c1", warehouseId: "w1", productId: "p1", type: "OPENING_BALANCE", quantity: 1,
      access: { branchIds: ["other"], warehouseIds: ["w1"] },
    })).rejects.toThrow("Gudang di luar akses Anda");
    expect(tx.stockBalance.create).not.toHaveBeenCalled();
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
  });
  it("returns existing movement for idempotency key", async () => {
    const existing = { id: "exist" };
    const tx = makeTx({
      stockMovement: {
        findUnique: jest.fn(async () => existing),
        create: jest.fn(),
      },
    });
    const r = await postStockMovement(tx as never, {
      companyId: "c1",
      warehouseId: "w1",
      productId: "p1",
      type: "OPENING_BALANCE",
      quantity: 1,
      idempotencyKey: "k1",
    });
    expect(r).toBe(existing);
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it("continues when idempotency key misses", async () => {
    const tx = makeTx({
      stockMovement: {
        findUnique: jest.fn(async () => null),
        create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
          id: "m2",
          ...data,
        })),
      },
    });
    const r = await postStockMovement(tx as never, {
      companyId: "c1",
      warehouseId: "w1",
      productId: "p1",
      type: "OPENING_BALANCE",
      quantity: 1,
      idempotencyKey: "missing",
    });
    expect(r.id).toBe("m2");
  });

  it("rejects non-positive quantity", async () => {
    const tx = makeTx();
    await expect(
      postStockMovement(tx as never, {
        companyId: "c1",
        warehouseId: "w1",
        productId: "p1",
        type: "OPENING_BALANCE",
        quantity: 0,
      }),
    ).rejects.toThrow("Kuantitas mutasi harus lebih dari 0");
  });

  it("rejects missing product", async () => {
    const tx = makeTx({
      product: { findFirst: jest.fn(async () => null) },
    });
    await expect(
      postStockMovement(tx as never, {
        companyId: "c1",
        warehouseId: "w1",
        productId: "p1",
        type: "OPENING_BALANCE",
        quantity: 1,
      }),
    ).rejects.toThrow("Produk tidak ditemukan");
  });

  it("rejects non-stock product", async () => {
    const tx = makeTx({
      product: {
        findFirst: jest.fn(async () => ({
          id: "p1",
          sku: "S",
          type: "SERVICE",
          purchasePrice: "0",
        })),
      },
    });
    await expect(
      postStockMovement(tx as never, {
        companyId: "c1",
        warehouseId: "w1",
        productId: "p1",
        type: "OPENING_BALANCE",
        quantity: 1,
      }),
    ).rejects.toThrow("Hanya produk stok");
  });

  it("posts inbound opening balance and creates balance", async () => {
    const tx = makeTx();
    const r = await postStockMovement(tx as never, {
      companyId: "c1",
      warehouseId: "w1",
      productId: "p1",
      type: "OPENING_BALANCE",
      quantity: 10,
      unitCost: 50,
    });
    expect(r.id).toBe("m1");
    expect(tx.stockBalance.create).toHaveBeenCalled();
    expect(tx.stockBalance.update).toHaveBeenCalled();
    expect(tx.stockMovement.create).toHaveBeenCalled();
  });

  it("posts inbound onto existing balance and recomputes avg", async () => {
    const tx = makeTx({
      stockBalance: {
        findUnique: jest.fn(async () => ({
          id: "b1",
          companyId: "c1",
          quantityOnHand: "10",
          quantityReserved: "0",
          averageCost: "100",
        })),
        create: jest.fn(),
        update: jest.fn(async ({ data }: { data: unknown }) => data),
      },
    });
    await postStockMovement(tx as never, {
      companyId: "c1",
      warehouseId: "w1",
      productId: "p1",
      type: "PURCHASE_RECEIPT",
      quantity: 10,
      unitCost: 200,
    });
    expect(tx.stockBalance.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          quantityOnHand: "20.0000",
          averageCost: "150.0000",
        }),
      }),
    );
  });

  it("protects reserved stock against unrelated outbound movement", async () => {
    const tx = makeTx({ stockBalance: {
      findUnique: jest.fn(async () => ({ id: "b1", quantityOnHand: "5", quantityReserved: "4", averageCost: "10" })),
      create: jest.fn(), update: jest.fn(),
    } });
    await expect(postStockMovement(tx as never, {
      companyId: "c1", warehouseId: "w1", productId: "p1", type: "SALES_DELIVERY", quantity: 2,
    })).rejects.toThrow("Stok tidak mencukupi");
    expect(tx.stockBalance.update).not.toHaveBeenCalled();
  });
  it("rejects outbound when insufficient stock", async () => {
    const tx = makeTx({
      stockBalance: {
        findUnique: jest.fn(async () => ({
          id: "b1",
          companyId: "c1",
          quantityOnHand: "1",
          quantityReserved: "0",
          averageCost: "10",
        })),
        create: jest.fn(),
        update: jest.fn(),
      },
    });
    await expect(
      postStockMovement(tx as never, {
        companyId: "c1",
        warehouseId: "w1",
        productId: "p1",
        type: "SALES_DELIVERY",
        quantity: 5,
      }),
    ).rejects.toThrow("Stok tidak mencukupi");
  });

  it("allows negative stock when flag set", async () => {
    const tx = makeTx({
      stockBalance: {
        findUnique: jest.fn(async () => ({
          id: "b1",
          companyId: "c1",
          quantityOnHand: "1",
          quantityReserved: "0",
          averageCost: "10",
        })),
        create: jest.fn(),
        update: jest.fn(async ({ data }: { data: unknown }) => data),
      },
    });
    await postStockMovement(tx as never, {
      companyId: "c1",
      warehouseId: "w1",
      productId: "p1",
      type: "SALES_DELIVERY",
      quantity: 5,
      allowNegative: true,
    });
    expect(tx.stockMovement.create).toHaveBeenCalled();
  });

<<<<<<< HEAD
  it("adjustReservation updates an existing balance without changing on hand", async () => {
    const tx = makeTx();
    tx.stockBalance.findUnique.mockResolvedValueOnce({ id: "b1", companyId: "c1", quantityOnHand: "5", quantityReserved: "1" });
    await adjustReservation(tx as never, { companyId: "c1", warehouseId: "w1", productId: "p1", delta: 3 });
    expect(tx.stockBalance.update).toHaveBeenCalledWith({ where: { id: "b1" }, data: { quantityReserved: "4.0000" } });
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.stockBalance.findUnique.mock.invocationCallOrder[0]);
=======
  it("rejects reservation against another company's warehouse", async () => {
    const tx = makeTx({ warehouse: { findFirst: jest.fn(async () => null) } });
    await expect(adjustReservation(tx as never, {
      companyId: "c1", warehouseId: "foreign", productId: "p1", delta: 1,
    })).rejects.toThrow("Gudang tidak ditemukan");
    expect(tx.stockBalance.create).not.toHaveBeenCalled();
  });
  it("rejects reservations for another company's product", async () => {
    const tx = makeTx({ product: { findFirst: jest.fn(async () => null) } });
    await expect(adjustReservation(tx as never, {
      companyId: "c1", warehouseId: "w1", productId: "foreign", delta: 0,
    })).rejects.toThrow("Produk tidak ditemukan");
    expect(tx.stockBalance.create).not.toHaveBeenCalled();
  });
  it("rejects reservations exceeding unreserved stock", async () => {
    const tx = makeTx({ stockBalance: {
      findUnique: jest.fn(async () => ({ id: "b1", quantityOnHand: "5", quantityReserved: "4", averageCost: "0" })),
      create: jest.fn(), update: jest.fn(),
    } });
    await expect(adjustReservation(tx as never, {
      companyId: "c1", warehouseId: "w1", productId: "p1", delta: 2,
    })).rejects.toThrow("Stok tidak mencukupi");
    expect(tx.stockBalance.update).not.toHaveBeenCalled();
  });
  it("adjustReservation creates zero balance for a zero adjustment", async () => {
    const tx = makeTx();
    await adjustReservation(tx as never, {
      companyId: "c1",
      warehouseId: "w1",
      productId: "p1",
      delta: 0,
    });
    expect(tx.stockBalance.create).toHaveBeenCalled();
    expect(tx.stockBalance.update).toHaveBeenCalled();
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
  });

  it("adjustReservation rejects negative result", async () => {
    const tx = makeTx({
      stockBalance: {
        findUnique: jest.fn(async () => ({
          id: "b1",
          companyId: "c1",
          quantityOnHand: "0",
          quantityReserved: "1",
          averageCost: "0",
        })),
        create: jest.fn(),
        update: jest.fn(),
      },
    });
    await expect(
      adjustReservation(tx as never, {
        companyId: "c1",
        warehouseId: "w1",
        productId: "p1",
        delta: -5,
      }),
    ).rejects.toThrow("Reservasi tidak valid");
  });

  it("getAvailableQty returns 0 without balance", async () => {
    prismaMock.stockBalance.findFirst.mockResolvedValue(null);
    const q = await getAvailableQty("c1", "w1", "p1");
    expect(q.toString()).toBe("0");
  });

  it("getAvailableQty subtracts reserved", async () => {
    prismaMock.stockBalance.findFirst.mockResolvedValue({
      quantityOnHand: "10",
      quantityReserved: "3",
    });
    const q = await getAvailableQty("c1", "w1", "p1");
    expect(q.toString()).toBe("7");
  });

  it("posts without idempotency key", async () => {
    const tx = makeTx();
    await postStockMovement(tx as never, {
      companyId: "c1",
      warehouseId: "w1",
      productId: "p1",
      type: "ADJUSTMENT_IN",
      quantity: 2,
    });
    expect(tx.stockMovement.findUnique).not.toHaveBeenCalled();
  });
});

test("an outbound movement cannot use stock reserved by another order", async () => {
  const tx = makeTx();
  tx.stockBalance.findUnique.mockResolvedValueOnce({ id: "b", companyId: "c1", quantityOnHand: "5", quantityReserved: "4", averageCost: "3" });
  await expect(postStockMovement(tx as never, { companyId: "c1", warehouseId: "w1", productId: "p1", type: "SALES_DELIVERY", quantity: 2, allowNegative: true })).rejects.toThrow("Stok tidak mencukupi");
  expect(tx.stockMovement.create).not.toHaveBeenCalled();
});

test.each(["SALES_DELIVERY", "TRANSFER_OUT", "ADJUSTMENT_OUT"] as const)("%s must leave enough on-hand for existing bins", async (type) => {
  const aggregate = jest.fn(async () => ({ _sum: { quantity: "8" } }));
  const tx = makeTx({ stockBinBalance: { aggregate } });
  const balance = { id: "b", companyId: "c1", quantityOnHand: "10", quantityReserved: "0", averageCost: "3" };
  const input = { companyId: "c1", warehouseId: "w1", productId: "p1", type, allowNegative: true };
  tx.stockBalance.findUnique.mockResolvedValueOnce(balance);
  await expect(postStockMovement(tx as never, { ...input, quantity: 3 })).rejects.toMatchObject({ code: "CONFLICT" });
  expect(tx.stockBalance.update).not.toHaveBeenCalled();
  expect(tx.stockMovement.create).not.toHaveBeenCalled();

  // Picking one unit first frees space for the outbound movement without modifying other bins.
  aggregate.mockResolvedValueOnce({ _sum: { quantity: "7" } });
  tx.stockBalance.findUnique.mockResolvedValueOnce(balance);
  await postStockMovement(tx as never, { ...input, quantity: 3 });
  expect(tx.stockBalance.update).toHaveBeenCalledWith({ where: { id: "b" }, data: expect.objectContaining({ quantityOnHand: "7.0000" }) });
  expect(aggregate).toHaveBeenCalledWith({ where: { companyId: "c1", warehouseId: "w1", productId: "p1" }, _sum: { quantity: true } });
  expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(aggregate.mock.invocationCallOrder[0]);
});

test("a new reservation cannot promise stock absent from the warehouse", async () => {
  const tx = makeTx();
  await expect(adjustReservation(tx as never, { companyId: "c1", warehouseId: "w1", productId: "p1", delta: 1 })).rejects.toThrow("Stok tersedia tidak mencukupi");
});
