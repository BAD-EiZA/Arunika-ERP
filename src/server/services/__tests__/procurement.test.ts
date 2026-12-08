import { postFromRule } from "@/server/services/accounting";
import {
  approvePurchaseOrder,
  approvePurchaseRequest,
  awardRfq,
  createPurchaseOrder,
  createPurchaseRequest,
  createRfq,
  createSupplierBill,
  postGoodsReceipt,
  postSupplierPayment,
  reviewThreeWayMatch,
  matchThreeWayLines,
  scoreQuotations,
  submitPurchaseOrder,
  submitVendorQuotation,
} from "@/server/services/procurement";

const prismaMock: Record<string, jest.Mock> = {
  $transaction: jest.fn(),
  purchaseOrder: Object.assign(jest.fn(), {
    findFirst: jest.fn(),
    update: jest.fn(),
  }),
  purchaseRequest: Object.assign(jest.fn(), {
    findFirst: jest.fn(),
    update: jest.fn(),
  }),
  vendorQuotation: Object.assign(jest.fn(), {
    create: jest.fn(),
  }),
  goodsReceipt: Object.assign(jest.fn(), {
    findFirst: jest.fn(),
  }),
  supplierBill: Object.assign(jest.fn(), {
    findFirst: jest.fn(),
  }),
  threeWayMatch: Object.assign(jest.fn(), {
    create: jest.fn(),
  }),
};

// rebuild with nested methods
Object.assign(prismaMock, {
  purchaseOrder: {
    findFirst: jest.fn(),
    update: jest.fn(),
  },
  purchaseRequest: {
    findFirst: jest.fn(),
    update: jest.fn(),
  },
  vendorQuotation: {
    create: jest.fn(),
  },
  goodsReceipt: {
    findFirst: jest.fn(),
  },
  supplierBill: {
    findFirst: jest.fn(),
  },
  threeWayMatch: {
    create: jest.fn(),
  },
  $transaction: jest.fn(),
});

// Shared per-test transaction client: $queryRaw lock + tenant-scoped delegates.
const makeTx = () => ({
  $queryRaw: jest.fn(async () => [{ id: "c" }]),
  supplier: { findFirst: jest.fn(async () => ({ id: "s" })) },
  product: { count: jest.fn(async ({ where }: { where: { id: { in: string[] } } }) => where.id.in.length) },
  warehouse: { findFirst: jest.fn(async () => ({ id: "w" })) },
  auditLog: { create: jest.fn(async ({ data }) => data) },
});

jest.mock("@/lib/db", () => ({
  get prisma() {
    return prismaMock;
  },
}));

jest.mock("@/lib/audit", () => ({
  writeAudit: jest.fn(async () => undefined),
}));

jest.mock("@/lib/document-number", () => ({
  nextDocumentNumber: jest.fn(async (_tx: unknown, _c: string, type: string) =>
    `${type}/001`,
  ),
}));

jest.mock("@/lib/idempotency", () => ({
  newIdempotencyKey: jest.fn(() => "idem-1"),
}));

jest.mock("@/server/services/accounting", () => ({
  postFromRule: jest.fn(async () => ({ id: "journal" })),
}));

jest.mock("@/server/services/inventory", () => ({
  postStockMovement: jest.fn(async () => ({ id: "m1" })),
}));

jest.mock("@/server/services/notifications", () => ({
  notifyUser: jest.fn(async () => ({ id: "n1" })),
}));

jest.mock("@/server/services/approvals", () => ({ assertApprovalRole: jest.fn(async () => undefined) }));

describe("procurement", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(postFromRule).mockClear();
    prismaMock.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => {
      const tx = {
        ...makeTx(),
        purchaseOrder: {
          create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
            id: "po1",
            number: "PO/001",
            ...data,
            items: [{ id: "poi1", productId: "p1", quantity: "10", quantityReceived: "0", unitPrice: "100" }],
            supplier: { id: "s1", name: "Sup" },
          })),
<<<<<<< HEAD
          findFirst: jest.fn(async () => ({ id: "po", supplierId: "s", status: "APPROVED" })),
=======
          findFirst: jest.fn(async () => ({ id: "po", supplierId: "s" })),
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
          update: jest.fn(async ({ data }: { data: unknown }) => data),
          item: {},
        },
        purchaseOrderItem: {
          findMany: jest.fn(async () => [
            { id: "poi1", productId: "p1", quantity: "10", quantityReceived: "10" },
          ]),
          update: jest.fn(async () => ({})),
        },
        goodsReceipt: {
          findMany: jest.fn(async () => []),
          findUnique: jest.fn(async () => null),
          create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
            id: "gr1",
            number: "GR/001",
            ...data,
            items: [
              {
                id: "gri1",
                productId: "p1",
                quantityReceived: "5",
                unitCost: "100",
              },
            ],
          })),
        },
        supplierBill: {
          create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
            id: "sb1",
            number: "SB/001",
            ...data,
            items: [],
          })),
          findFirst: jest.fn(),
          update: jest.fn(async () => ({})),
        },
        threeWayMatch: { findFirst: jest.fn(async () => ({ isMatched: true, status: "APPROVED" })) },
        supplierPayment: {
          create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
            id: "sp1",
            number: "SP/001",
            ...data,
          })),
        },
        purchaseRequest: {
          create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
            id: "pr1",
            number: "PR/001",
            ...data,
            items: [],
          })),
        },
        requestForQuotation: {
          create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
            id: "rfq1",
            number: "RFQ/001",
            ...data,
            vendors: [],
          })),
          update: jest.fn(async () => ({})),
        },
        vendorQuotation: {
          findFirst: jest.fn(),
          updateMany: jest.fn(async () => ({})),
          update: jest.fn(async () => ({})),
          create: jest.fn(async ({ data }: { data: unknown }) => ({
            id: "vq1",
            ...(data as object),
            items: [],
          })),
        },
      };
      return fn(tx);
    });
  });

  it("createPurchaseOrder validates items", async () => {
    await expect(
      createPurchaseOrder({
        companyId: "c",
        userId: "u",
        supplierId: "s",
        items: [],
      }),
    ).rejects.toThrow("Minimal 1 item");

    await expect(
      createPurchaseOrder({
        companyId: "c",
        userId: "u",
        supplierId: "s",
        items: [{ productId: "p", quantity: 0, unitPrice: 1 }],
      }),
    ).rejects.toThrow("Kuantitas harus > 0");

    const po = await createPurchaseOrder({
      companyId: "c",
      userId: "u",
      supplierId: "s",
      branchId: "b",
      warehouseId: "w",
      notes: "n",
      items: [{ productId: "p1", quantity: 2, unitPrice: 100, discountAmount: 0, taxAmount: 0 }],
    });
    expect(po.id).toBe("po1");
  });

  it("submit and approve PO", async () => {
    prismaMock.purchaseOrder.findFirst.mockResolvedValue(null);
    await expect(submitPurchaseOrder("c", "u", "x")).rejects.toThrow("PO tidak ditemukan");

    prismaMock.purchaseOrder.findFirst.mockResolvedValue({ id: "po", status: "APPROVED" });
    await expect(submitPurchaseOrder("c", "u", "po")).rejects.toThrow(
      "PO tidak dalam status draft",
    );

    prismaMock.purchaseOrder.findFirst.mockResolvedValue({ id: "po", status: "DRAFT", number: "PO1" });
    prismaMock.purchaseOrder.update.mockResolvedValue({ id: "po", status: "PENDING_APPROVAL" });
    await submitPurchaseOrder("c", "u", "po");

    prismaMock.purchaseOrder.findFirst.mockResolvedValue(null);
    await expect(approvePurchaseOrder("c", "u", "x")).rejects.toThrow("PO tidak ditemukan");

    prismaMock.purchaseOrder.findFirst.mockResolvedValue({ id: "po", status: "RECEIVED", number: "PO1" });
    await expect(approvePurchaseOrder("c", "u", "po")).rejects.toThrow("PO tidak dapat disetujui");

    prismaMock.purchaseOrder.findFirst.mockResolvedValue({
      id: "po",
      status: "PENDING_APPROVAL",
      number: "PO1",
    });
    prismaMock.purchaseOrder.update.mockResolvedValue({ id: "po", status: "APPROVED" });
    await approvePurchaseOrder("c", "u", "po");
  });

  it("postGoodsReceipt happy and error paths", async () => {
    // existing idempotency
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        ...makeTx(),
        goodsReceipt: {
<<<<<<< HEAD
          findUnique: jest.fn(async () => ({ id: "exist", purchaseOrderId: "po", warehouseId: "w" })),
=======
          findMany: jest.fn(async () => []),
          findUnique: jest.fn(async () => ({ id: "exist" })),
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
        },
      }),
    );
    await expect(postGoodsReceipt({
      companyId: "c",
      userId: "u",
      purchaseOrderId: "po",
      warehouseId: "w",
      items: [{ productId: "p1", quantityReceived: 1 }],
      idempotencyKey: "k",
<<<<<<< HEAD
    });
    expect(existing).toMatchObject({ id: "exist" });
=======
    })).rejects.toThrow("Idempotensi");
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b

    // empty items
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        ...makeTx(),
        goodsReceipt: { findUnique: jest.fn(async () => null) },
        purchaseOrder: {
          findFirst: jest.fn(async () => ({
            id: "po",
            status: "APPROVED",
            items: [],
            company: { allowNegativeStock: false },
            supplierId: "s",
          })),
        },
      }),
    );
    await expect(
      postGoodsReceipt({
        companyId: "c",
        userId: "u",
        purchaseOrderId: "po",
        warehouseId: "w",
        items: [],
      }),
    ).rejects.toThrow("Minimal 1 item diterima");

    // PO not found
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        ...makeTx(),
        goodsReceipt: { findUnique: jest.fn(async () => null) },
        purchaseOrder: { findFirst: jest.fn(async () => null) },
      }),
    );
    await expect(
      postGoodsReceipt({
        companyId: "c",
        userId: "u",
        purchaseOrderId: "po",
        warehouseId: "w",
        items: [{ productId: "p1", quantityReceived: 1 }],
      }),
    ).rejects.toThrow("PO tidak ditemukan");

    // bad status
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        ...makeTx(),
        goodsReceipt: { findUnique: jest.fn(async () => null) },
        purchaseOrder: {
          findFirst: jest.fn(async () => ({
            id: "po",
            status: "DRAFT",
            items: [],
            company: { allowNegativeStock: false },
            supplierId: "s",
          })),
        },
      }),
    );
    await expect(
      postGoodsReceipt({
        companyId: "c",
        userId: "u",
        purchaseOrderId: "po",
        warehouseId: "w",
        items: [{ productId: "p1", quantityReceived: 1 }],
      }),
    ).rejects.toThrow("PO belum siap diterima");

    // success partial
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        ...makeTx(),
        goodsReceipt: {
          findMany: jest.fn(async () => []),
          findUnique: jest.fn(async () => null),
          create: jest.fn(async () => ({
            id: "gr1",
            number: "GR/1",
            items: [
              { productId: "p1", quantityReceived: "5", unitCost: "100" },
            ],
          })),
        },
        purchaseOrder: {
          findFirst: jest.fn(async () => ({
            id: "po",
            status: "APPROVED",
            supplierId: "s",
            company: { allowNegativeStock: false },
            items: [
              {
                id: "poi1",
                productId: "p1",
                quantity: "10",
                quantityReceived: "0",
                unitPrice: "100",
              },
            ],
          })),
          update: jest.fn(async () => ({})),
        },
        purchaseOrderItem: {
          update: jest.fn(async () => ({})),
          findMany: jest.fn(async () => [
            { quantity: "10", quantityReceived: "5" },
          ]),
        },
      }),
    );
    const gr = await postGoodsReceipt({
      companyId: "c",
      userId: "u",
      purchaseOrderId: "po",
      warehouseId: "w",
      supplierDeliveryNote: "SJ",
      notes: "n",
      items: [{ productId: "p1", quantityReceived: 5 }],
    });
    expect(gr.id).toBe("gr1");

    // product not on PO / qty errors
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        ...makeTx(),
        goodsReceipt: { findUnique: jest.fn(async () => null) },
        purchaseOrder: {
          findFirst: jest.fn(async () => ({
            id: "po",
            status: "APPROVED",
            supplierId: "s",
            company: { allowNegativeStock: false },
            items: [
              {
                id: "poi1",
                productId: "p1",
                quantity: "10",
                quantityReceived: "0",
                unitPrice: "100",
              },
            ],
          })),
        },
      }),
    );
    await expect(
      postGoodsReceipt({
        companyId: "c",
        userId: "u",
        purchaseOrderId: "po",
        warehouseId: "w",
        items: [{ productId: "other", quantityReceived: 1 }],
      }),
    ).rejects.toThrow("Produk tidak ada di PO");
  });

  it("postGoodsReceipt qty validation branches", async () => {
    const basePo = {
      id: "po",
      status: "APPROVED",
      supplierId: "s",
      company: { allowNegativeStock: false },
      items: [
        {
          id: "poi1",
          productId: "p1",
          quantity: "10",
          quantityReceived: "0",
          unitPrice: "100",
        },
      ],
    };

    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        ...makeTx(),
        goodsReceipt: { findUnique: jest.fn(async () => null) },
        purchaseOrder: { findFirst: jest.fn(async () => basePo) },
      }),
    );
    await expect(
      postGoodsReceipt({
        companyId: "c",
        userId: "u",
        purchaseOrderId: "po",
        warehouseId: "w",
        items: [{ productId: "p1", quantityReceived: 0 }],
      }),
    ).rejects.toThrow("Qty diterima harus > 0");

    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        ...makeTx(),
        goodsReceipt: { findUnique: jest.fn(async () => null) },
        purchaseOrder: { findFirst: jest.fn(async () => basePo) },
      }),
    );
    await expect(
      postGoodsReceipt({
        companyId: "c",
        userId: "u",
        purchaseOrderId: "po",
        warehouseId: "w",
        items: [{ productId: "p1", quantityReceived: 99 }],
      }),
    ).rejects.toThrow("Penerimaan melebihi sisa PO");

    // full receive updates status RECEIVED
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        ...makeTx(),
        goodsReceipt: {
          findMany: jest.fn(async () => []),
          findUnique: jest.fn(async () => null),
          create: jest.fn(async () => ({
            id: "gr1",
            number: "GR/1",
            items: [{ productId: "p1", quantityReceived: "10", unitCost: "100" }],
          })),
        },
        purchaseOrder: {
          findFirst: jest.fn(async () => basePo),
          update: jest.fn(async () => ({})),
        },
        purchaseOrderItem: {
          update: jest.fn(async () => ({})),
          findMany: jest.fn(async () => [
            { quantity: "10", quantityReceived: "10" },
          ]),
        },
      }),
    );
    await postGoodsReceipt({
      companyId: "c",
      userId: "u",
      purchaseOrderId: "po",
      warehouseId: "w",
      items: [{ productId: "p1", quantityReceived: 10, unitCost: 100 }],
    });

    // anyReceived false branch (refresh shows zero) keeps previous status
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        ...makeTx(),
        goodsReceipt: {
          findMany: jest.fn(async () => []),
          findUnique: jest.fn(async () => null),
          create: jest.fn(async () => ({
            id: "gr1",
            number: "GR/1",
            items: [{ productId: "p1", quantityReceived: "1", unitCost: "100" }],
          })),
        },
        purchaseOrder: {
          findFirst: jest.fn(async () => basePo),
          update: jest.fn(async () => ({})),
        },
        purchaseOrderItem: {
          update: jest.fn(async () => ({})),
          findMany: jest.fn(async () => [
            { quantity: "10", quantityReceived: "0" },
          ]),
        },
      }),
    );
    await postGoodsReceipt({
      companyId: "c",
      userId: "u",
      purchaseOrderId: "po",
      warehouseId: "w",
      items: [{ productId: "p1", quantityReceived: 1 }],
    });
  });

  it("createSupplierBill and payment", async () => {
    await expect(
      createSupplierBill({
        companyId: "c",
        userId: "u",
        supplierId: "s",
        purchaseOrderId: "po",
        items: [],
      }),
    ).rejects.toThrow("Minimal 1 item");

    const bill = await createSupplierBill({
      companyId: "c",
      userId: "u",
      supplierId: "s",
      purchaseOrderId: "po",
      supplierInvoiceNo: "INV-S",
      dueDate: new Date(),
      items: [
        {
          productId: "p1",
          description: "Item",
          quantity: 1,
          unitPrice: 100,
          taxAmount: 11,
        },
      ],
    });
    expect(bill.id).toBe("sb1");

    await expect(
      postSupplierPayment({
        companyId: "c",
        userId: "u",
        supplierId: "s",
        amount: 0,
        allocations: [],
      }),
    ).rejects.toThrow("Jumlah pembayaran harus > 0");

    await expect(
      postSupplierPayment({
        companyId: "c",
        userId: "u",
        supplierId: "s",
        amount: 100,
        allocations: [{ billId: "b1", amount: 50 }],
      }),
    ).rejects.toThrow("Total alokasi harus sama");

    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        ...makeTx(),
        threeWayMatch: { findFirst: jest.fn(async () => ({ isMatched: true, status: "APPROVED" })) },
        supplierPayment: {
          create: jest.fn(async () => ({ id: "sp1", number: "SP/1" })),
        },
        supplierBill: {
          findFirst: jest.fn(async () => null),
          update: jest.fn(async () => ({})),
        },
      }),
    );
    await expect(
      postSupplierPayment({
        companyId: "c",
        userId: "u",
        supplierId: "s",
        amount: 100,
        allocations: [{ billId: "b1", amount: 100 }],
      }),
    ).rejects.toThrow("Tagihan tidak ditemukan");

    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        ...makeTx(),
        threeWayMatch: { findFirst: jest.fn(async () => ({ isMatched: true, status: "APPROVED" })) },
        supplierPayment: {
          create: jest.fn(async () => ({ id: "sp1", number: "SP/1" })),
        },
        supplierBill: {
          findFirst: jest.fn(async () => ({
            id: "b1",
            supplierId: "s",
            status: "OPEN",
            balance: "50",
            amountPaid: "0",
            total: "50",
          })),
          update: jest.fn(async () => ({})),
        },
      }),
    );
    await expect(
      postSupplierPayment({
        companyId: "c",
        userId: "u",
        supplierId: "s",
        amount: 100,
        allocations: [{ billId: "b1", amount: 100 }],
      }),
    ).rejects.toThrow("Alokasi melebihi saldo tagihan");

    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        ...makeTx(),
        threeWayMatch: { findFirst: jest.fn(async () => ({ isMatched: true, status: "APPROVED" })) },
        supplierPayment: {
          create: jest.fn(async () => ({ id: "sp1", number: "SP/1" })),
        },
        supplierBill: {
          findFirst: jest.fn(async () => ({
            id: "b1",
            supplierId: "s",
            status: "OPEN",
            balance: "100",
            amountPaid: "0",
            total: "100",
          })),
          update: jest.fn(async () => ({})),
        },
      }),
    );
    const pay = await postSupplierPayment({
      companyId: "c",
      userId: "u",
      supplierId: "s",
      amount: 100,
      method: "CASH",
      reference: "r",
      allocations: [{ billId: "b1", amount: 100 }],
    });
    expect(pay.id).toBe("sp1");

    // partial payment => PARTIALLY_PAID
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        ...makeTx(),
        threeWayMatch: { findFirst: jest.fn(async () => ({ isMatched: true, status: "APPROVED" })) },
        supplierPayment: {
          create: jest.fn(async () => ({ id: "sp2", number: "SP/2" })),
        },
        supplierBill: {
          findFirst: jest.fn(async () => ({
            id: "b1",
            supplierId: "s",
            status: "OPEN",
            balance: "100",
            amountPaid: "0",
            total: "100",
          })),
          update: jest.fn(async () => ({})),
        },
      }),
    );
    await postSupplierPayment({
      companyId: "c",
      userId: "u",
      supplierId: "s",
      amount: 40,
      allocations: [{ billId: "b1", amount: 40 }],
    });
  });

  it.each(["", "   "])("rejects a blank PO (%j) before opening a transaction", async (purchaseOrderId) => {
    await expect(createSupplierBill({
      companyId: "c",
      userId: "u",
      supplierId: "s",
      purchaseOrderId,
      items: [{ description: "Item", quantity: 1, unitPrice: 10 }],
    })).rejects.toMatchObject({ code: "VALIDATION", message: "Tagihan tanpa PO belum didukung" });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(postFromRule).not.toHaveBeenCalled();
  });

  it("PR RFQ award and match", async () => {
    await expect(
      createPurchaseRequest({
        companyId: "c",
        userId: "u",
        items: [],
      }),
    ).rejects.toThrow("Minimal 1 item");

    const pr = await createPurchaseRequest({
      companyId: "c",
      userId: "u",
      branchId: "b",
      notes: "n",
      items: [{ productId: "p1", quantity: 2, notes: "x" }],
    });
    expect(pr.id).toBe("pr1");

    prismaMock.purchaseRequest.findFirst.mockResolvedValue(null);
    await expect(approvePurchaseRequest("c", "u", "x")).rejects.toThrow(
      "PR tidak ditemukan",
    );
    prismaMock.purchaseRequest.findFirst.mockResolvedValue({ id: "pr1" });
    prismaMock.purchaseRequest.update.mockResolvedValue({ id: "pr1", status: "APPROVED" });
    await approvePurchaseRequest("c", "u", "pr1");

    await expect(
      createRfq({ companyId: "c", supplierIds: [] }),
    ).rejects.toThrow("Pilih minimal 1 pemasok");

    const rfq = await createRfq({
      companyId: "c",
      purchaseRequestId: "pr1",
      supplierIds: ["s1", "s2"],
      notes: "n",
      dueDate: new Date(),
    });
    expect(rfq.id).toBe("rfq1");

    prismaMock.vendorQuotation.create.mockResolvedValue({ id: "vq1", items: [] });
    // submitVendorQuotation uses prisma.vendorQuotation.create directly
    prismaMock.$transaction.mockReset();
    // re-bind vendorQuotation.create on prisma root
    (prismaMock as { vendorQuotation: { create: jest.Mock } }).vendorQuotation = {
      create: jest.fn(async ({ data }: { data: unknown }) => ({
        id: "vq1",
        ...(data as object),
        items: [],
      })),
    };

    const q = await submitVendorQuotation({
      companyId: "c",
      rfqId: "rfq1",
      supplierId: "s1",
      items: [
        {
          productId: "p1",
          description: "Item",
          quantity: 1,
          unitPrice: 50,
        },
      ],
    });
    expect(q.id).toBe("vq1");

    // award not found
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
<<<<<<< HEAD
        ...makeTx(),
=======
        requestForQuotation: { findFirst: jest.fn(async () => ({ id: "rfq1", status: "SENT" })) },
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
        vendorQuotation: {
          findFirst: jest.fn(async () => null),
        },
      }),
    );
    await expect(
      awardRfq({
        companyId: "c",
        userId: "u",
        rfqId: "rfq1",
        quotationId: "vq1",
      }),
    ).rejects.toThrow("Quotation tidak ditemukan");

    // award without product items
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        ...makeTx(),
        vendorQuotation: {
          findFirst: jest.fn(async () => ({
            id: "vq1",
            supplierId: "s1",
            subtotal: "0",
            taxAmount: "0",
            total: "0",
            items: [{ productId: null, description: "svc", quantity: "1", unitPrice: "1", total: "1" }],
          })),
          updateMany: jest.fn(async () => ({})),
          update: jest.fn(async () => ({})),
        },
        requestForQuotation: { findFirst: jest.fn(async () => ({ id: "rfq1", status: "SENT" })), update: jest.fn(async () => ({})) },
      }),
    );
    const awardedEmpty = await awardRfq({
      companyId: "c",
      userId: "u",
      rfqId: "rfq1",
      quotationId: "vq1",
    });
    expect(awardedEmpty.purchaseOrder).toBeNull();

    // award with products -> PO
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        ...makeTx(),
        vendorQuotation: {
          findFirst: jest.fn(async () => ({
            id: "vq1",
            supplierId: "s1",
            subtotal: "100",
            taxAmount: "0",
            total: "100",
            items: [
              {
                productId: "p1",
                description: "Item",
                quantity: "1",
                unitPrice: "100",
                total: "100",
              },
            ],
          })),
          updateMany: jest.fn(async () => ({})),
          update: jest.fn(async () => ({})),
        },
        requestForQuotation: { findFirst: jest.fn(async () => ({ id: "rfq1", status: "SENT" })), update: jest.fn(async () => ({})) },
        purchaseOrder: {
          create: jest.fn(async () => ({ id: "po2", number: "PO/2", items: [] })),
        },
      }),
    );
    const awarded = await awardRfq({
      companyId: "c",
      userId: "u",
      rfqId: "rfq1",
      quotationId: "vq1",
      warehouseId: "w",
      branchId: "b",
    });
    expect(awarded.purchaseOrder?.id).toBe("po2");

    const reviewTx = {
      ...makeTx(),
      goodsReceipt: prismaMock.goodsReceipt,
      supplierBill: prismaMock.supplierBill,
      threeWayMatch: { ...prismaMock.threeWayMatch, findFirst: jest.fn(async () => null) },
    };
    for (let i = 0; i < 4; i++) {
      prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) => fn(reviewTx));
    }
    prismaMock.goodsReceipt.findFirst.mockResolvedValue(null);
    prismaMock.supplierBill.findFirst.mockResolvedValue(null);
    await expect(
      reviewThreeWayMatch({
        companyId: "c",
        userId: "u",
        goodsReceiptId: "g",
        supplierBillId: "b",
      }),
    ).rejects.toThrow("Dokumen match tidak lengkap");

    prismaMock.goodsReceipt.findFirst.mockResolvedValue({
      id: "gr",
      companyId: "c",
      status: "POSTED",
      purchaseOrderId: "po",
<<<<<<< HEAD
      supplierId: "s1",
      purchaseOrder: { companyId: "c", supplierId: "s1", id: "po", items: [{ productId: "p", quantity: "10", unitPrice: "10" }] },
      items: [{ productId: "p", quantityReceived: "10", unitCost: "10" }],
    });
    prismaMock.supplierBill.findFirst.mockResolvedValue({
      id: "sb",
      companyId: "c",
      status: "OPEN",
      purchaseOrderId: "po",
      supplierId: "s1",
=======
      supplierId: "s",
      status: "POSTED",
      items: [{ quantityReceived: "10", unitCost: "10" }],
    });
    prismaMock.supplierBill.findFirst.mockResolvedValue({
      id: "sb",
      supplierId: "s",
      purchaseOrderId: "po",
      status: "OPEN",
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
      subtotal: "100",
      items: [{ productId: "p", quantity: "10", unitPrice: "10" }],
    });
    prismaMock.threeWayMatch.create.mockResolvedValue({ id: "m", isMatched: true });
    const match = await reviewThreeWayMatch({
      companyId: "c",
      userId: "u",
      goodsReceiptId: "gr",
      supplierBillId: "sb",
    });
    expect(match.id).toBe("m");
    expect(prismaMock.threeWayMatch.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ isMatched: true }) }),
    );

    // unmatched variance
    prismaMock.goodsReceipt.findFirst.mockResolvedValue({
      id: "gr",
      companyId: "c",
      status: "POSTED",
      purchaseOrderId: "po",
<<<<<<< HEAD
      supplierId: "s1",
      purchaseOrder: { companyId: "c", supplierId: "s1", id: "po", items: [{ productId: "p", quantity: "10", unitPrice: "10" }] },
      items: [{ productId: "p", quantityReceived: "5", unitCost: "10" }],
    });
    prismaMock.supplierBill.findFirst.mockResolvedValue({
      id: "sb",
      companyId: "c",
      status: "OPEN",
      purchaseOrderId: "po",
      supplierId: "s1",
=======
      supplierId: "s",
      status: "POSTED",
      items: [{ quantityReceived: "5", unitCost: "10" }],
    });
    prismaMock.supplierBill.findFirst.mockResolvedValue({
      id: "sb",
      supplierId: "s",
      purchaseOrderId: "po",
      status: "OPEN",
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
      subtotal: "200",
      items: [{ productId: "p", quantity: "10", unitPrice: "10" }],
    });
    prismaMock.threeWayMatch.create.mockResolvedValue({ id: "m2", isMatched: false });
    await reviewThreeWayMatch({
      companyId: "c",
      userId: "u",
      goodsReceiptId: "gr",
      supplierBillId: "sb",
    });
    expect(prismaMock.threeWayMatch.create).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ isMatched: false }) }),
    );

    // supplier mismatch bill vs GR -> conflict
    prismaMock.goodsReceipt.findFirst.mockResolvedValue({
      id: "gr",
      companyId: "c",
      status: "POSTED",
      purchaseOrderId: "po",
      supplierId: "s1",
      purchaseOrder: { companyId: "c", supplierId: "s1", id: "po", items: [{ productId: "p", quantity: "10", unitPrice: "10" }] },
      items: [{ productId: "p", quantityReceived: "10", unitCost: "10" }],
    });
    prismaMock.supplierBill.findFirst.mockResolvedValue({
      id: "sb",
      companyId: "c",
      status: "OPEN",
      purchaseOrderId: "po",
      supplierId: "s2",
      items: [{ productId: "p", quantity: "10", unitPrice: "10" }],
    });
    await expect(
      reviewThreeWayMatch({
        companyId: "c",
        userId: "u",
        goodsReceiptId: "gr",
        supplierBillId: "sb",
      }),
    ).rejects.toThrow("Bill dan GR bukan dari PO yang sama");
  });

  it("matchThreeWayLines matches per product line", () => {
    const po = [{ productId: "p1", quantity: "10", unitPrice: "10" }];
    const gr = [{ productId: "p1", quantityReceived: "10", unitCost: "10" }];
    const matched = matchThreeWayLines(po, gr, [{ productId: "p1", quantity: "10", unitPrice: "10" }]);
    expect(matched.isMatched).toBe(true);
    expect(matched.lines[0].matched).toBe(true);
    const priced = matchThreeWayLines(po, gr, [{ productId: "p1", quantity: "10", unitPrice: "15" }]);
    expect(priced.isMatched).toBe(false);
    expect(Number(priced.lines[0].priceVariance)).toBe(50);
    const svc = matchThreeWayLines(po, gr, [{ productId: null, quantity: "10", unitPrice: "10" }]);
    expect(svc.isMatched).toBe(false);
  });

  it("scoreQuotations ranks by lowest total", () => {
    const scored = scoreQuotations([
      { id: "a", supplierId: "s1", total: "120" },
      { id: "b", supplierId: "s2", total: 100, validUntil: new Date("2030-01-01") },
      { id: "c", supplierId: "s3", total: 100, validUntil: new Date("2031-01-01") },
    ]);
    expect(scored.map((q) => q.id)).toEqual(["c", "b", "a"]);
    expect(scored[0].score).toBe(100);
    expect(scored[2].score).toBeCloseTo(83.33);
  });

  it("awardRfq enforces contract ceiling and consumes it", async () => {
    const quotation = {
      id: "vq1",
      supplierId: "s1",
      subtotal: "100",
      taxAmount: "0",
      total: "100",
      items: [{ productId: "p1", description: "Item", quantity: "1", unitPrice: "100", total: "100" }],
    };
    const contract = (ceiling: string | null, used: string) => ({
      id: "ct1",
      number: "CT/1",
      ceilingAmount: ceiling,
      usedAmount: used,
    });

    // over ceiling -> blocked
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        ...makeTx(),
        vendorQuotation: { findFirst: jest.fn(async () => quotation) },
        purchaseContract: {
          findFirst: jest.fn(async () => contract("150", "100")),
          update: jest.fn(async () => ({})),
        },
      }),
    );
    await expect(
      awardRfq({ companyId: "c", userId: "u", rfqId: "rfq1", quotationId: "vq1", contractId: "ct1" }),
    ).rejects.toThrow("Award melebihi sisa plafon kontrak CT/1");

    // within ceiling -> PO linked + usedAmount incremented
    const contractUpdate = jest.fn(async () => ({}));
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        ...makeTx(),
        vendorQuotation: {
          findFirst: jest.fn(async () => quotation),
          updateMany: jest.fn(async () => ({})),
          update: jest.fn(async () => ({})),
        },
        requestForQuotation: { update: jest.fn(async () => ({})) },
        purchaseContract: {
          findFirst: jest.fn(async () => contract("200", "50")),
          update: contractUpdate,
        },
        purchaseOrder: {
          create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
            id: "po3",
            number: "PO/3",
            ...data,
            items: [],
          })),
        },
      }),
    );
    const awarded = await awardRfq({
      companyId: "c",
      userId: "u",
      rfqId: "rfq1",
      quotationId: "vq1",
      contractId: "ct1",
    });
    expect(awarded.purchaseOrder?.id).toBe("po3");
    expect(contractUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ usedAmount: "150.00" }),
      }),
    );

    // unknown contractId -> not found
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        ...makeTx(),
        vendorQuotation: { findFirst: jest.fn(async () => quotation) },
        purchaseContract: { findFirst: jest.fn(async () => null) },
      }),
    );
    await expect(
      awardRfq({ companyId: "c", userId: "u", rfqId: "rfq1", quotationId: "vq1", contractId: "nope" }),
    ).rejects.toThrow("Kontrak tidak ditemukan");
  });

  it("postSupplierPayment blocks on failed match", async () => {
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        ...makeTx(),
        supplierPayment: { create: jest.fn(async () => ({ id: "sp9", number: "SP/9" })) },
        supplierBill: {
          findFirst: jest.fn(async () => ({
            id: "b1",
            supplierId: "s",
            status: "OPEN",
            number: "SB/1",
            purchaseOrderId: "po1",
            balance: "100",
            amountPaid: "0",
            total: "100",
          })),
          update: jest.fn(async () => ({})),
        },
        threeWayMatch: {
          findFirst: jest.fn(async () => ({ isMatched: false, status: "REVIEW", purchaseOrderId: "po1" })),
        },
      }),
    );
    await expect(
      postSupplierPayment({
        companyId: "c",
        userId: "u",
        supplierId: "s",
        amount: 100,
        allocations: [{ billId: "b1", amount: 100 }],
      }),
    ).rejects.toThrow("Bill belum lolos three-way match");

    // unmatched PO on allocation
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        ...makeTx(),
        supplierPayment: { create: jest.fn(async () => ({ id: "sp9", number: "SP/9" })) },
        supplierBill: {
          findFirst: jest.fn(async () => ({
            id: "b1",
            supplierId: "s",
            status: "OPEN",
            number: "SB/1",
            purchaseOrderId: "po1",
            balance: "100",
            amountPaid: "0",
            total: "100",
          })),
          update: jest.fn(async () => ({})),
        },
        threeWayMatch: {
          findFirst: jest.fn(async () => ({ isMatched: true, status: "APPROVED", purchaseOrderId: "other" })),
        },
      }),
    );
    await expect(
      postSupplierPayment({
        companyId: "c",
        userId: "u",
        supplierId: "s",
        amount: 100,
        allocations: [{ billId: "b1", amount: 100 }],
      }),
    ).rejects.toThrow("Bill belum lolos three-way match");
  });

  it("postGoodsReceipt rejects duplicate products before creating receipt", async () => {
    const create = jest.fn();
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) => fn({
        ...makeTx(),
      goodsReceipt: { findUnique: jest.fn(async () => null), create },
      purchaseOrder: { findFirst: jest.fn(async () => ({
        id: "po", status: "APPROVED", supplierId: "s",
        items: [{ id: "poi", productId: "p1", quantity: "10", quantityReceived: "0", unitPrice: "10" }],
      })) },
    }));
    await expect(postGoodsReceipt({
      companyId: "c", userId: "u", purchaseOrderId: "po", warehouseId: "w",
      items: [{ productId: "p1", quantityReceived: 3 }, { productId: "p1", quantityReceived: 3 }],
    })).rejects.toThrow("Produk penerimaan duplikat");
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    [{ billId: "b1", amount: 0 }, { billId: "b2", amount: 100 }],
    [{ billId: "b1", amount: -10 }, { billId: "b2", amount: 110 }],
    [{ billId: "b1", amount: "Infinity" }, { billId: "b2", amount: "-Infinity" }],
  ])("postSupplierPayment rejects nonpositive or nonfinite allocations: %j", async (...allocations) => {
    await expect(postSupplierPayment({
      companyId: "c", userId: "u", supplierId: "s", amount: 100, allocations,
    })).rejects.toMatchObject({ code: "VALIDATION" });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    ["other", "OPEN", "Tagihan bukan milik pemasok ini"],
    ["s", "DRAFT", "Tagihan tidak dapat menerima pembayaran"],
    ["s", "PAID", "Tagihan tidak dapat menerima pembayaran"],
    ["s", "CANCELLED", "Tagihan tidak dapat menerima pembayaran"],
  ])("postSupplierPayment rejects supplier %s, status %s", async (supplierId, status, message) => {
    const update = jest.fn();
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) => fn({
        ...makeTx(),
      supplierPayment: { create: jest.fn(async () => ({ id: "sp1", number: "SP/1" })) },
      supplierBill: { findFirst: jest.fn(async () => ({
        id: "b1", supplierId, status, balance: "100", amountPaid: "0", total: "100",
      })), update },
    }));
    await expect(postSupplierPayment({
      companyId: "c", userId: "u", supplierId: "s", amount: 50,
      allocations: [{ billId: "b1", amount: 50 }],
    })).rejects.toThrow(message);
    expect(update).not.toHaveBeenCalled();
  });


  it("payment revalidates stored match evidence and rejects a receipt already claimed by another bill", async () => {
    const receipt = {
      id: "gr", companyId: "c", status: "POSTED", purchaseOrderId: "po", supplierId: "s",
      items: [{ productId: "p1", quantityReceived: "10", unitCost: "10" }],
      purchaseOrder: { companyId: "c", id: "po", supplierId: "s", items: [{ productId: "p1", quantity: "10", unitPrice: "10" }] },
    };
    const evidence = {
      id: "b1", companyId: "c", purchaseOrderId: "po", supplierId: "s", status: "OPEN",
      items: [{ productId: "p1", quantity: "10", unitPrice: "10" }],
    };
    const payment = { companyId: "c", userId: "u", supplierId: "s", amount: 100, allocations: [{ billId: "b1", amount: 100 }] };
    const paymentTx = (match: unknown, claim: unknown) => ({
      ...makeTx(),
      supplierPayment: { create: jest.fn(async () => ({ id: "sp1", number: "SP/1" })) },
      supplierBill: { findFirst: jest.fn(async () => ({ ...evidence, number: "SB/1", balance: "100", amountPaid: "0", total: "100" })), update: jest.fn(async () => ({})) },
      threeWayMatch: { findFirst: jest.fn(async ({ where }: { where: Record<string, unknown> }) => (where.supplierBillId === "b1" ? match : claim)) },
    });

    // Legacy APPROVED record, but the stored documents no longer satisfy the match.
    const stale = paymentTx({ isMatched: true, status: "APPROVED", purchaseOrderId: "po", goodsReceipt: receipt, supplierBill: { ...evidence, items: [{ productId: "p1", quantity: "10", unitPrice: "99" }] } }, null);
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) => fn(stale));
    await expect(postSupplierPayment(payment)).rejects.toThrow("Bill belum lolos three-way match");
    expect(stale.supplierBill.update).not.toHaveBeenCalled();

    // Another bill already holds the only approved claim on this receipt.
    const claimed = paymentTx({ isMatched: true, status: "APPROVED", purchaseOrderId: "po", goodsReceipt: receipt, supplierBill: evidence }, { id: "other-match" });
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) => fn(claimed));
    await expect(postSupplierPayment(payment)).rejects.toThrow("Bill belum lolos three-way match");
    expect(claimed.supplierBill.update).not.toHaveBeenCalled();

    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) => fn(paymentTx({ isMatched: true, status: "APPROVED", purchaseOrderId: "po", goodsReceipt: receipt, supplierBill: evidence }, null)));
    await expect(postSupplierPayment(payment)).resolves.toMatchObject({ id: "sp1" });
  });

  it("reviewThreeWayMatch rejects a receipt already matched to a different bill", async () => {
    const gr = {
      id: "gr", companyId: "c", status: "POSTED", purchaseOrderId: "po", supplierId: "s",
      items: [{ productId: "p1", quantityReceived: "10", unitCost: "10" }],
      purchaseOrder: { companyId: "c", id: "po", supplierId: "s", items: [{ productId: "p1", quantity: "10", unitPrice: "10" }] },
    };
    const bill = { id: "sb", companyId: "c", status: "OPEN", purchaseOrderId: "po", supplierId: "s", items: [{ productId: "p1", quantity: "10", unitPrice: "10" }] };
    const reviewTx = {
      ...makeTx(),
      goodsReceipt: { findFirst: jest.fn(async () => gr) },
      supplierBill: { findFirst: jest.fn(async () => bill) },
      threeWayMatch: { create: jest.fn(async ({ data }) => ({ id: "m", ...data })), findFirst: jest.fn<Promise<{ goodsReceiptId: string } | null>, []>(async () => null) },
    };
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) => fn(reviewTx));
    await expect(reviewThreeWayMatch({ companyId: "c", userId: "u", goodsReceiptId: "gr", supplierBillId: "sb" })).resolves.toMatchObject({ id: "m" });

    reviewTx.threeWayMatch.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ goodsReceiptId: "gr" });
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) => fn(reviewTx));
    await expect(reviewThreeWayMatch({ companyId: "c", userId: "u", goodsReceiptId: "gr", supplierBillId: "sb" })).rejects.toThrow("Penerimaan sudah dicocokkan dengan tagihan lain");
    expect(reviewTx.threeWayMatch.create).toHaveBeenCalledTimes(1);

    reviewTx.threeWayMatch.findFirst.mockResolvedValueOnce({ goodsReceiptId: "other-gr" });
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) => fn(reviewTx));
    await expect(reviewThreeWayMatch({ companyId: "c", userId: "u", goodsReceiptId: "gr", supplierBillId: "sb" })).rejects.toThrow("Tagihan sudah terikat pada penerimaan lain");
  });

  it("createSupplierBill validates supplier, PO relationship, products and supplier invoice number", async () => {
    const items = [{ productId: "p1", description: "Item", quantity: 1, unitPrice: 100 }];
    const billTx = <T extends Record<string, unknown>>(over: T) => ({ ...makeTx(), purchaseOrder: { findFirst: jest.fn(async () => ({ id: "po", supplierId: "s", status: "APPROVED" })) }, ...over });
    const input = { companyId: "c", userId: "u", supplierId: "s", purchaseOrderId: "po", supplierInvoiceNo: "INV-1", items };
    const run = (tx: unknown) => prismaMock.$transaction.mockImplementationOnce(async (fn: (t: unknown) => unknown) => fn(tx));

    run(billTx({ supplier: { findFirst: jest.fn(async () => null) } }));
    await expect(createSupplierBill(input)).rejects.toMatchObject({ code: "NOT_FOUND" });
    run(billTx({ supplier: { findFirst: jest.fn(async () => ({ id: "s" })) }, purchaseOrder: { findFirst: jest.fn(async () => ({ id: "po", supplierId: "other", status: "APPROVED" })) } }));
    await expect(createSupplierBill(input)).rejects.toThrow("PO bukan milik pemasok ini");
    run(billTx({ purchaseOrder: { findFirst: jest.fn(async () => ({ id: "po", supplierId: "s", status: "DRAFT" })) } }));
    await expect(createSupplierBill(input)).rejects.toThrow("PO tidak dapat ditagihkan");
    run(billTx({ product: { count: jest.fn(async () => 0) } }));
    await expect(createSupplierBill({ ...input, items: [{ ...items[0], productId: "foreign" }] })).rejects.toMatchObject({ code: "NOT_FOUND" });
    const dup = billTx({ supplierBill: { create: jest.fn(), findFirst: jest.fn(async () => ({ id: "dup" })) } });
    run(dup);
    await expect(createSupplierBill(input)).rejects.toThrow("Nomor faktur pemasok sudah digunakan");
    expect(dup.supplierBill.create).not.toHaveBeenCalled();
    run(billTx({ supplierBill: { create: jest.fn(async () => ({ id: "b" })), findFirst: jest.fn(async () => null) } }));
    await expect(createSupplierBill(input)).resolves.toMatchObject({ id: "b" });
  });

  it("createSupplierBill rounds line totals like the header", async () => {
    prismaMock.$transaction.mockImplementationOnce(async (fn: (t: unknown) => unknown) => fn({
      ...makeTx(),
      purchaseOrder: { findFirst: jest.fn(async () => ({ id: "po", supplierId: "s", status: "APPROVED" })) },
      supplierBill: { create: jest.fn(async ({ data }) => ({ id: "b", ...data })), findFirst: jest.fn(async () => null) },
    }));
    const bill = await createSupplierBill({ companyId: "c", userId: "u", supplierId: "s", purchaseOrderId: "po", items: [{ productId: "p1", description: "H", quantity: 3, unitPrice: "33.335" }] });
    expect(bill).toMatchObject({ subtotal: "100.01", taxAmount: "0.00", total: "100.01", balance: "100.01" });
  });

  it("postGoodsReceipt rejects a receipt that would exceed the remaining PO quantity", async () => {
    const create = jest.fn();
    const overTx = {
      ...makeTx(),
      goodsReceipt: { findUnique: jest.fn(async () => null), create },
      purchaseOrder: { findFirst: jest.fn(async () => ({ id: "po", status: "PARTIALLY_RECEIVED", supplierId: "s", company: { allowNegativeStock: false }, items: [{ id: "poi", productId: "p1", quantity: "10", quantityReceived: "9.5", unitPrice: "10" }] })) },
    };
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) => fn(overTx));
    await expect(postGoodsReceipt({ companyId: "c", userId: "u", purchaseOrderId: "po", warehouseId: "w", items: [{ productId: "p1", quantityReceived: 1 }] })).rejects.toThrow("Penerimaan melebihi sisa PO");
    expect(create).not.toHaveBeenCalled();
  });

  it("fails closed when the supplier bill posting rule returns no journal", async () => {
    const tx = {
      ...makeTx(),
      purchaseOrder: { findFirst: jest.fn(async () => ({ id: "po", supplierId: "s", status: "RECEIVED" })) },
      supplierBill: { findFirst: jest.fn(async () => null), create: jest.fn(async () => ({ id: "b", number: "SB/1" })) },
    };
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) => fn(tx));
    jest.mocked(postFromRule).mockResolvedValueOnce(null as never);
    await expect(createSupplierBill({ companyId: "c", userId: "u", supplierId: "s", purchaseOrderId: "po", items: [{ description: "Fee", quantity: 1, unitPrice: 10 }] })).rejects.toThrow("Jurnal tagihan tidak terbentuk");
  });

  it("does not commit payment or bill changes if journal posting fails", async () => {
    const committed: string[] = [];
    const tx = {
      ...makeTx(),
      supplierPayment: { create: jest.fn() },
      supplierBill: {
        findFirst: jest.fn(async () => ({ id: "b", supplierId: "s", status: "OPEN", balance: "100", amountPaid: "0" })),
        update: jest.fn(),
      },
    };
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) => {
      const staged: string[] = [];
      tx.supplierPayment.create.mockImplementationOnce(async () => {
        staged.push("payment");
        return { id: "sp", number: "SP/1" };
      });
      tx.supplierBill.update.mockImplementationOnce(async () => { staged.push("bill"); });
      const result = await fn(tx);
      committed.push(...staged);
      return result;
    });
    jest.mocked(postFromRule).mockRejectedValueOnce(new Error("posting failure"));
    await expect(postSupplierPayment({ companyId: "c", userId: "u", supplierId: "s", amount: 100, allocations: [{ billId: "b", amount: 100 }] })).rejects.toThrow("posting failure");
    expect(tx.supplierPayment.create).toHaveBeenCalledTimes(1);
    expect(tx.supplierBill.update).toHaveBeenCalledTimes(1);
    expect(postFromRule).toHaveBeenCalledWith(tx, expect.objectContaining({ sourceEvent: "supplier_payment.post" }));
    expect(committed).toEqual([]);
  });

  it("matches a partial delivery without requiring unrelated PO lines", () => {
    expect(matchThreeWayLines(
      [{ productId: "a", quantity: 10, unitPrice: 20 }, { productId: "b", quantity: 5, unitPrice: 30 }],
      [{ productId: "a", quantityReceived: 3, unitCost: 20 }],
      [{ productId: "a", quantity: 3, unitPrice: 20 }],
    ).isMatched).toBe(true);
  });

  it("blocks sub-cent payment allocations before persistence", async () => {
    await expect(postSupplierPayment({ companyId: "c", userId: "u", supplierId: "s", amount: "1.005", allocations: [{ billId: "a", amount: "0.005" }, { billId: "b", amount: 1 }] })).rejects.toMatchObject({ code: "VALIDATION" });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("matchThreeWayLines rejects degenerate all-zero lines", () => {
    const po = [{ productId: "p1", quantity: "0", unitPrice: "0" }];
    const gr = [{ productId: "p1", quantityReceived: "0", unitCost: "0" }];
    const res = matchThreeWayLines(po, gr, [{ productId: "p1", quantity: "0", unitPrice: "0" }]);
    expect(res.isMatched).toBe(false);
  });
});
