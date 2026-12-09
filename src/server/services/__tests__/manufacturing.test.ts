import {
  closeProductionOrder,
  createBom,
  createRouting,
  createWorkCenter,
  createProductionOrder,
  issueProductionMaterials,
  completeProductionOrder,
  releaseProductionOrder,
} from "@/server/services/manufacturing";

const prismaMock = {
  product: { findMany: jest.fn(async () => [{ id: "fg" }, { id: "rm" }]), findFirst: jest.fn(async () => ({ id: "fg" })) },
  warehouse: { findFirst: jest.fn(async () => ({ id: "w" })) },
  workCenter: { create: jest.fn(), findMany: jest.fn() },
  billOfMaterials: { create: jest.fn(), findMany: jest.fn() },
  routing: { findFirst: jest.fn(), create: jest.fn() },
  productionOrder: {
    findFirst: jest.fn(),
    update: jest.fn(),
    create: jest.fn(),
  },
  productionMaterial: { update: jest.fn(), findMany: jest.fn() },
  productionCostEntry: { aggregate: jest.fn(async () => ({ _sum: { amount: "0" } })), create: jest.fn(), createMany: jest.fn() },
  productionStep: { update: jest.fn() },
  $transaction: jest.fn(),
};

jest.mock("@/lib/db", () => ({
  get prisma() {
    return prismaMock;
  },
}));

jest.mock("@/lib/audit", () => ({
  writeAudit: jest.fn(async () => undefined),
}));

jest.mock("@/lib/document-number", () => ({
  nextDocumentNumber: jest.fn(async () => "MO/001"),
}));

jest.mock("@/server/services/inventory", () => ({
  postStockMovement: jest.fn(async () => ({ id: "m1" })),
}));

jest.mock("@/server/services/accounting", () => ({
  postFromRule: jest.fn(async () => null),
}));

jest.mock("@/lib/idempotency", () => ({
  newIdempotencyKey: (p: string) => `${p}-k`,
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

describe("manufacturing", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.billOfMaterials.findMany.mockResolvedValue([]);
    prismaMock.$transaction.mockImplementation((fn) => fn(prismaMock));
  });

  it("rejects indirect BOM cycles, scopes graph to company", async () => {
    prismaMock.billOfMaterials.findMany.mockResolvedValue([
      { finishedProductId: "rm", items: [{ productId: "mid" }] },
      { finishedProductId: "mid", items: [{ productId: "fg" }] },
    ]);
    await expect(createBom({ companyId: "c", code: "B", name: "B",
      finishedProductId: "fg", items: [{ productId: "rm", quantity: 1 }],
    })).rejects.toThrow("BOM circular");
    expect(prismaMock.billOfMaterials.create).not.toHaveBeenCalled();
    expect(prismaMock.billOfMaterials.findMany).toHaveBeenCalledWith({
      where: { companyId: "c" }, include: { items: true },
    });
  });

  it("rejects inactive routing, snapshots configurable rates including zero", async () => {
    const input = { companyId: "c", userId: "u", finishedProductId: "fg",
      routingId: "r", plannedQty: 2, laborRate: 0, overheadRate: 12000 };
    prismaMock.routing.findFirst.mockResolvedValue({ isActive: false });
    await expect(createProductionOrder(input)).rejects.toThrow("Routing tidak aktif");
    prismaMock.routing.findFirst.mockResolvedValue({ isActive: true, steps: [
      { workCenterId: "wc", sequence: 1, name: "Cut", setupMinutes: 5, runMinutes: 10 },
    ] });
    prismaMock.productionOrder.create.mockResolvedValue({ id: "o", number: "MO/001" });
    await createProductionOrder(input);
    expect(prismaMock.productionOrder.create.mock.calls[0][0].data.steps.create[0])
      .toMatchObject({ laborRate: "0.00", overheadRate: "12000.00", plannedMinutes: "25.00" });
    await expect(createProductionOrder({ ...input, laborRate: -1 })).rejects.toThrow("Rate");
  });

  const order = () => ({ id: "o", number: "MO/001", status: "RELEASED",
    plannedQty: 2, completedQty: 0, finishedProductId: "fg",
    laborCost: 20, overheadCost: 10, company: { allowNegativeStock: false },
    materials: [{ id: "m", productId: "rm", plannedQty: 4, issuedQty: 0,
      unitCost: 25, totalCost: 100 }],
  });
  const flowInput = { companyId: "c", userId: "u", productionOrderId: "o", warehouseId: "w" };
  // Completion requires every material to be fully issued first.
  const issuedOrder = () => ({ ...order(), materials: order().materials.map((m) => ({ ...m, issuedQty: m.plannedQty })) });

  it("issues remaining materials, records costs, rejects excess", async () => {
    prismaMock.productionOrder.findFirst.mockResolvedValue(order());
    prismaMock.productionMaterial.findMany.mockResolvedValue([{ totalCost: 100 }]);
    await issueProductionMaterials(flowInput);
    expect(prismaMock.productionMaterial.update).toHaveBeenCalledWith({
      where: { id: "m" }, data: { issuedQty: "4.0000", totalCost: "200.00" },
    });
    expect(prismaMock.productionOrder.update).toHaveBeenCalledWith({
      where: { id: "o" }, data: { status: "IN_PROGRESS", materialCost: "100.00", totalCost: "130.00" },
    });
    await expect(issueProductionMaterials({ ...flowInput,
      items: [{ productId: "rm", quantity: 5 }],
    })).rejects.toThrow("Issue melebihi");
  });

  it("completes FG with costing, rejects excess, propagates posting failures", async () => {
    prismaMock.productionOrder.findFirst.mockResolvedValue(issuedOrder());
    await completeProductionOrder({ ...flowInput, quantity: 2 });
    expect(prismaMock.productionOrder.update).toHaveBeenCalledWith({
      where: { id: "o" }, data: expect.objectContaining({
        completedQty: "2.0000", status: "COMPLETED", totalCost: "130.00", unitCost: "65.00",
      }),
    });
    await expect(completeProductionOrder({ ...flowInput, quantity: 3 })).rejects.toThrow("melebihi");
    const { postFromRule } = jest.requireMock("@/server/services/accounting");
    postFromRule.mockRejectedValueOnce(new Error("posting failed"));
    await expect(completeProductionOrder({ ...flowInput, quantity: 2 })).rejects.toThrow("posting failed");
  });

  it("createRouting validates sequences and work centers", async () => {
    const steps = (seq: number[]) =>
      seq.map((sequence) => ({ workCenterId: `wc${sequence}`, sequence, name: `S${sequence}`, setupMinutes: 5, runMinutes: 10 }));
    await expect(createRouting({ companyId: "c", code: "R", name: "R", steps: [] }))
      .rejects.toThrow("Routing minimal 1 step");
    await expect(createRouting({ companyId: "c", code: "R", name: "R", steps: steps([1, 1]) }))
      .rejects.toThrow("sequence duplikat");
    await expect(createRouting({ companyId: "c", code: "R", name: "R", steps: [{ workCenterId: "wc1", sequence: 1.5, name: "S", setupMinutes: -1, runMinutes: 0 }] }))
      .rejects.toThrow("tidak valid");

    prismaMock.workCenter.findMany.mockResolvedValue([{ id: "wc1" }]);
    await expect(createRouting({ companyId: "c", code: "R", name: "R", steps: steps([1, 2]) }))
      .rejects.toThrow("Work center tidak aktif");
    expect(prismaMock.workCenter.findMany).toHaveBeenCalledWith({
      where: { companyId: "c", id: { in: ["wc1", "wc2"] }, isActive: true },
      select: { id: true },
    });

    prismaMock.workCenter.findMany.mockResolvedValue([{ id: "wc1" }, { id: "wc2" }]);
    prismaMock.routing.create.mockResolvedValue({ id: "r" });
    await createRouting({ companyId: "c", code: "R", name: "R", steps: steps([1, 2]) });
    expect(prismaMock.routing.create).toHaveBeenCalled();
  });

  it("issue rejects empty and duplicate items, negative quantity", async () => {
    prismaMock.productionOrder.findFirst.mockResolvedValue(order());
    await expect(issueProductionMaterials({ ...flowInput, items: [] }))
      .rejects.toThrow("Material issue kosong");
    await expect(issueProductionMaterials({ ...flowInput, items: [
      { productId: "rm", quantity: 1 }, { productId: "rm", quantity: 1 },
    ] })).rejects.toThrow("Material issue duplikat");
    await expect(issueProductionMaterials({ ...flowInput, items: [{ productId: "rm", quantity: 0 }] }))
      .rejects.toThrow("Qty issue harus > 0");
    await expect(issueProductionMaterials({ ...flowInput, items: [{ productId: "zz", quantity: 1 }] }))
      .rejects.toThrow("Material tidak ada di order");
    expect(prismaMock.productionMaterial.update).not.toHaveBeenCalled();
  });

  it("complete rejects negative unit cost", async () => {
    prismaMock.productionOrder.findFirst.mockResolvedValue(issuedOrder());
    await expect(completeProductionOrder({ ...flowInput, quantity: 1, unitCost: -5 }))
      .rejects.toThrow("Unit cost tidak boleh negatif");
  });

  it("createWorkCenter validates", async () => {
    await expect(
      createWorkCenter({ companyId: "c", code: " ", name: "n" }),
    ).rejects.toThrow("Kode dan nama work center wajib");
    prismaMock.workCenter.create.mockResolvedValue({ id: "wc1" });
    await createWorkCenter({ companyId: "c", code: "WC1", name: "Cutting" });
    expect(prismaMock.workCenter.create).toHaveBeenCalled();
  });

  it("createBom validates", async () => {
    await expect(
      createBom({
        companyId: "c",
        code: "B1",
        name: "BOM",
        finishedProductId: "fg",
        items: [],
      }),
    ).rejects.toThrow("BOM minimal 1 komponen");

    await expect(
      createBom({
        companyId: "c",
        code: "B1",
        name: "BOM",
        finishedProductId: "fg",
        items: [{ productId: "fg", quantity: 1 }],
      }),
    ).rejects.toThrow("Komponen tidak boleh sama");

    prismaMock.billOfMaterials.create.mockResolvedValue({ id: "bom1" });
    await createBom({
      companyId: "c",
      code: "B1",
      name: "BOM",
      finishedProductId: "fg",
      items: [{ productId: "rm", quantity: 2, scrapPct: 5 }],
    });
    expect(prismaMock.billOfMaterials.create).toHaveBeenCalled();
  });

  it("release and close production order", async () => {
    prismaMock.productionOrder.findFirst.mockResolvedValue(null);
    await expect(releaseProductionOrder("c", "u", "x")).rejects.toThrow(
      "Production order tidak ditemukan",
    );

    prismaMock.productionOrder.findFirst.mockResolvedValue({
      id: "o1",
      status: "RELEASED",
    });
    await expect(releaseProductionOrder("c", "u", "o1")).rejects.toThrow(
      "Hanya draft yang bisa di-release",
    );

    prismaMock.productionOrder.findFirst.mockResolvedValue({
      id: "o1",
      status: "DRAFT",
    });
    prismaMock.productionOrder.update.mockResolvedValue({
      id: "o1",
      status: "RELEASED",
    });
    await releaseProductionOrder("c", "u", "o1");

    prismaMock.productionOrder.findFirst.mockResolvedValue(null);
    await expect(closeProductionOrder("c", "u", "x")).rejects.toThrow(
      "Production order tidak ditemukan",
    );

    prismaMock.productionOrder.findFirst.mockResolvedValue({
      id: "o1",
      status: "DRAFT",
    });
    await expect(closeProductionOrder("c", "u", "o1")).rejects.toThrow(
      "Order belum bisa ditutup",
    );

    prismaMock.productionOrder.findFirst.mockResolvedValue({
      id: "o1",
      status: "COMPLETED", totalCost: "0", plannedQty: "10", completedQty: "10", materials: [],
    });
    prismaMock.productionOrder.update.mockResolvedValue({
      id: "o1",
      status: "CLOSED",
    });
    await closeProductionOrder("c", "u", "o1");
  });
});
