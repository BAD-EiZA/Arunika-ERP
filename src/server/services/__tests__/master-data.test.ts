import {
  archiveCustomer,
  archiveProduct,
  archiveSupplier,
  createCategory,
  createCustomer,
  createProduct,
  createSupplier,
  getProductOrThrow,
  updateCustomer,
  updateProduct,
  updateSupplier,
} from "@/server/services/master-data";

const prismaMock = {
  product: {
    findUnique: jest.fn(),
    create: jest.fn(),
    findFirst: jest.fn(),
    update: jest.fn(),
  },
  customer: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
  supplier: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
  productCategory: { create: jest.fn(), findFirst: jest.fn() },
};

const tx = {
  supplier: {
    findFirst: (...a: unknown[]) => prismaMock.supplier.findFirst(...a),
    update: (...a: unknown[]) => prismaMock.supplier.update(...a),
  },
  auditLog: { create: jest.fn() },
};


jest.mock("@/lib/db", () => ({
  prisma: {
    $transaction: (callback: (client: typeof tx) => unknown) => callback(tx),
    product: {
      update: (...a: unknown[]) => prismaMock.product.update(...a),
      findUnique: (...a: unknown[]) => prismaMock.product.findUnique(...a),
      create: (...a: unknown[]) => prismaMock.product.create(...a),
      findFirst: (...a: unknown[]) => prismaMock.product.findFirst(...a),
    },
    customer: {
      create: (...a: unknown[]) => prismaMock.customer.create(...a),
      findFirst: (...a: unknown[]) => prismaMock.customer.findFirst(...a),
      update: (...a: unknown[]) => prismaMock.customer.update(...a),
    },
    supplier: {
      create: (...a: unknown[]) => prismaMock.supplier.create(...a),
      findFirst: (...a: unknown[]) => prismaMock.supplier.findFirst(...a),
      update: (...a: unknown[]) => prismaMock.supplier.update(...a),
    },
    productCategory: {
      create: (...a: unknown[]) => prismaMock.productCategory.create(...a),
      findFirst: (...a: unknown[]) => prismaMock.productCategory.findFirst(...a),
    },
  },
}));

describe("master-data", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("createProduct validates and creates", async () => {
    await expect(
      createProduct({ companyId: "c", sku: " ", name: "x", unitId: "u" }),
    ).rejects.toThrow("SKU dan nama wajib");
    await expect(
      createProduct({ companyId: "c", sku: "A", name: " ", unitId: "u" }),
    ).rejects.toThrow("SKU dan nama wajib");

    prismaMock.product.findUnique.mockResolvedValue({ id: "1" });
    await expect(
      createProduct({ companyId: "c", sku: "A", name: "N", unitId: "u" }),
    ).rejects.toThrow("SKU sudah digunakan");

    prismaMock.product.findUnique.mockResolvedValue(null);
    prismaMock.product.create.mockResolvedValue({ id: "p1" });
    const p = await createProduct({
      companyId: "c",
      sku: " A ",
      name: " Name ",
      unitId: "u",
      purchasePrice: 1,
      salePrice: 2,
      minStock: 3,
      barcode: "b",
      description: "d",
      type: "SERVICE",
      categoryId: "cat",
    });
    expect(p.id).toBe("p1");
    expect(prismaMock.product.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          sku: "A",
          name: "Name",
          type: "SERVICE",
        }),
      }),
    );

    prismaMock.product.create.mockResolvedValue({ id: "p2" });
    await createProduct({ companyId: "c", sku: "B", name: "N2", unitId: "u" });
    expect(prismaMock.product.create).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ type: "STOCK" }),
      }),
    );
  });

  it("createCustomer validates and creates", async () => {
    await expect(
      createCustomer({ companyId: "c", code: " ", name: "n" }),
    ).rejects.toThrow("Kode dan nama pelanggan wajib");
    await expect(
      createCustomer({ companyId: "c", code: "C", name: " " }),
    ).rejects.toThrow("Kode dan nama pelanggan wajib");

    prismaMock.customer.create.mockResolvedValue({ id: "cu1" });
    await createCustomer({
      companyId: "c",
      code: " C1 ",
      name: " Cust ",
      email: "e",
      phone: "p",
      paymentTermDays: 14,
      creditLimit: 1000,
    });
    expect(prismaMock.customer.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          code: "C1",
          creditLimit: "1000",
          paymentTermDays: 14,
        }),
      }),
    );

    await createCustomer({ companyId: "c", code: "C2", name: "X" });
    expect(prismaMock.customer.create).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          paymentTermDays: 30,
          creditLimit: null,
        }),
      }),
    );
  });

  it("createSupplier validates and creates", async () => {
    await expect(
      createSupplier({ companyId: "c", code: " ", name: "n" }),
    ).rejects.toThrow("Kode dan nama pemasok wajib");
    await expect(
      createSupplier({ companyId: "c", code: "S", name: " " }),
    ).rejects.toThrow("Kode dan nama pemasok wajib");

    prismaMock.supplier.create.mockResolvedValue({ id: "s1" });
    await createSupplier({
      companyId: "c",
      code: " S1 ",
      name: " Sup ",
      email: "e",
      phone: "p",
    });
    expect(prismaMock.supplier.create).toHaveBeenCalled();

    await createSupplier({ companyId: "c", code: "S2", name: "Y" });
    expect(prismaMock.supplier.create).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ paymentTermDays: 30 }),
      }),
    );

    await createSupplier({
      companyId: "c",
      code: "S3",
      name: "Z",
      paymentTermDays: 7,
    });
    expect(prismaMock.supplier.create).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ paymentTermDays: 7 }),
      }),
    );
  });

  it("createCategory", async () => {
    prismaMock.productCategory.create.mockResolvedValue({ id: "cat" });
    await createCategory({
      companyId: "c",
      code: " K ",
      name: " Kat ",
      parentId: "p",
    });
    expect(prismaMock.productCategory.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ code: "K", name: "Kat", parentId: "p" }),
      }),
    );
  });

  it("getProductOrThrow", async () => {
    prismaMock.product.findFirst.mockResolvedValue(null);
    await expect(getProductOrThrow("c", "x")).rejects.toThrow(
      "Produk tidak ditemukan",
    );
    prismaMock.product.findFirst.mockResolvedValue({ id: "p1" });
    await expect(getProductOrThrow("c", "p1")).resolves.toEqual({ id: "p1" });
  });
});

describe("master-data edit/archive", () => {
  beforeEach(() => jest.resetAllMocks());

  it.each([
    ["product", archiveProduct], ["customer", archiveCustomer], ["supplier", archiveSupplier],
  ] as const)("archives %s without deleting history; rejects another tenant", async (model, archive) => {
    prismaMock[model].findFirst.mockResolvedValue(null);
    await expect(archive("other", "1")).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(prismaMock[model].update).not.toHaveBeenCalled();
    prismaMock[model].findFirst.mockResolvedValue({ id: "1" });
    await archive("c", "1");
    expect(prismaMock[model].findFirst).toHaveBeenLastCalledWith({ where: { id: "1", companyId: "c" } });
    expect(prismaMock[model].update).toHaveBeenCalledWith(expect.objectContaining({ data: { isArchived: true, isActive: false } }));
  });

  it("validates product edits, prevents implicit unit conversion", async () => {
    prismaMock.product.findFirst.mockResolvedValue({ id: "1", sku: "A", unitId: "u" });
    await expect(updateProduct({ companyId: "c", id: "1", name: " " })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(updateProduct({ companyId: "c", id: "1", salePrice: -1 })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(updateProduct({ companyId: "c", id: "1", unitId: "box" })).rejects.toMatchObject({ code: "CONFLICT" });
    expect(prismaMock.product.update).not.toHaveBeenCalled();
    await updateProduct({ companyId: "c", id: "1", name: " New ", salePrice: 0 });
    expect(prismaMock.product.update).toHaveBeenCalledWith(expect.objectContaining({ data: { name: "New", salePrice: "0" } }));
    prismaMock.product.findUnique.mockResolvedValue({ id: "duplicate" });
    await expect(updateProduct({ companyId: "c", id: "1", sku: "B" })).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("preserves zero credit, rejects invalid payment terms", async () => {
    prismaMock.customer.findFirst.mockResolvedValue({ id: "1" });
    await expect(updateCustomer({ companyId: "c", id: "1", paymentTermDays: 1.5 })).rejects.toMatchObject({ code: "VALIDATION" });
    await updateCustomer({ companyId: "c", id: "1", creditLimit: 0 });
    expect(prismaMock.customer.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ creditLimit: "0" }) }));
  });

  it("records bank clearing with note; audit failure aborts transaction", async () => {
    prismaMock.supplier.findFirst.mockResolvedValue({ id: "1", bankAccount: "123", bankName: "Bank" });
    prismaMock.supplier.update.mockResolvedValue({ id: "1", bankAccount: null, bankName: "Bank" });
    await updateSupplier({ companyId: "c", id: "1", bankAccount: null, auditNote: " Closed " });
    expect(tx.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      action: "SUPPLIER_BANK_CHANGE", beforeData: { bankAccount: "123", bankName: "Bank" },
      afterData: { bankAccount: null, bankName: "Bank" }, metadata: { note: "Closed" },
    }) });
    tx.auditLog.create.mockRejectedValue(new Error("audit unavailable"));
    await expect(updateSupplier({ companyId: "c", id: "1", bankAccount: null, auditNote: "Closed" })).rejects.toThrow("audit unavailable");
  });

  it("requires note only for actual bank change", async () => {
    prismaMock.supplier.findFirst.mockResolvedValue({ id: "1", bankAccount: "123", bankName: "Bank" });
    prismaMock.supplier.update.mockResolvedValue({ id: "1", bankAccount: "123", bankName: "Bank" });
    expect(tx.auditLog.create).not.toHaveBeenCalled();
    await expect(updateSupplier({ companyId: "c", id: "1", bankAccount: null })).rejects.toMatchObject({ code: "VALIDATION" });
  });
});
