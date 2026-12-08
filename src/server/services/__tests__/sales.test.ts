import { adjustReservation } from "@/server/services/inventory";
import { assertApprovalRole } from "@/server/services/approvals";
import {
  approveSalesOrder,
  createSalesOrder,
  isInvoiceOverdue,
  issueInvoiceFromDelivery,
  postCustomerPayment,
  postDeliveryOrder,
  voidSalesInvoice,
} from "@/server/services/sales";

const prismaMock = {
  $transaction: jest.fn(),
<<<<<<< HEAD
  customer: {
    findFirst: jest.fn(),
  },
  salesInvoice: {
    aggregate: jest.fn(),
  },
=======
  customer: { findFirst: jest.fn(async () => ({ id: "cu", creditLimit: null })) },
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
  salesOrder: {
    findFirst: jest.fn(),
  },
};

jest.mock("@/lib/db", () => ({
  get prisma() {
    return prismaMock;
  },
}));

jest.mock("@/server/services/approvals", () => ({ assertApprovalRole: jest.fn() }));

jest.mock("@/lib/audit", () => ({
  writeAudit: jest.fn(async () => undefined),
}));

jest.mock("@/lib/document-number", () => ({
  nextDocumentNumber: jest.fn(async () => "SO/001"),
}));

jest.mock("@/lib/idempotency", () => ({
  newIdempotencyKey: jest.fn(() => "idem-do"),
}));

jest.mock("@/server/services/accounting", () => ({
  postFromRule: jest.fn(async () => null),
}));

jest.mock("@/server/services/approvals", () => ({
  assertApprovalRole: jest.fn(async () => undefined),
}));

jest.mock("@/server/services/inventory", () => ({
  postStockMovement: jest.fn(async () => ({ id: "m1" })),
  adjustReservation: jest.fn(async () => undefined),
}));

jest.mock("@/server/services/notifications", () => ({
  notifyUser: jest.fn(async () => ({ id: "n1" })),
}));

describe("sales", () => {
  beforeEach(() => {
    // mockReset (not clearAllMocks) drops queued mockImplementationOnce leftovers.
    prismaMock.$transaction.mockReset();
    prismaMock.customer.findFirst.mockReset();
    prismaMock.salesInvoice.aggregate.mockReset();
    prismaMock.salesOrder.findFirst.mockReset();
    jest.clearAllMocks();
<<<<<<< HEAD

    prismaMock.customer.findFirst.mockImplementation(async () => ({
      id: "cu",
      creditLimit: null,
    }));
    prismaMock.salesOrder.findFirst.mockImplementation(async () => ({
      id: "so",
      total: "100",
    }));
=======
    prismaMock.$transaction.mockReset();
    prismaMock.salesOrder.findFirst.mockResolvedValue({ id: "so", total: "100" });
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
    prismaMock.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => {
      const tx = {
        salesOrder: {
          create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
            id: "so1",
            number: "SO/001",
            ...data,
            items: [],
            customer: { id: "cu" },
          })),
          findFirst: jest.fn(),
          update: jest.fn(async ({ data }: { data: unknown }) => data),
        },
        salesOrderItem: {
          update: jest.fn(async () => ({})),
          findMany: jest.fn(async () => []),
        },
        stockReservation: {
          create: jest.fn(async () => ({})),
          update: jest.fn(async () => ({})),
        },
        deliveryOrder: {
          findUnique: jest.fn(async () => null),
          create: jest.fn(async () => ({
            id: "do1",
            number: "DO/1",
            items: [{ productId: "p1", quantityDelivered: "2" }],
          })),
          findFirst: jest.fn(),
        },
        stockBalance: {
          findUnique: jest.fn(async () => ({ averageCost: "50" })),
        },
        salesInvoice: {
          findFirst: jest.fn(async () => null),
          create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
            id: "inv1",
            number: "INV/1",
            ...data,
            items: [
              {
                productId: "p1",
                quantity: "2",
              },
            ],
          })),
          findFirst: jest.fn(),
          update: jest.fn(async () => ({})),
        },
        customerPayment: {
          create: jest.fn(async () => ({ id: "cp1", number: "CP/1" })),
        },
      };
      return fn(tx);
    });
  });

  it("createSalesOrder validates", async () => {
    await expect(
      createSalesOrder({
        companyId: "c",
        userId: "u",
        customerId: "cu",
        items: [],
      }),
    ).rejects.toThrow("Minimal 1 item");

    await expect(
      createSalesOrder({
        companyId: "c",
        userId: "u",
        customerId: "cu",
        items: [{ productId: "p", quantity: 0, unitPrice: 1 }],
      }),
    ).rejects.toThrow("Kuantitas harus > 0");

    const so = await createSalesOrder({
      companyId: "c",
      userId: "u",
      customerId: "cu",
      branchId: "b",
      warehouseId: "w",
      notes: "n",
      items: [
        {
          productId: "p1",
          quantity: 2,
          unitPrice: 100,
          discountAmount: 5,
          taxAmount: 11,
          description: "line",
        },
      ],
    });
    expect(so.id).toBe("so1");
  });

  it("createSalesOrder enforces customer credit exposure before writing", async () => {
    const input = {
      companyId: "c",
      userId: "u",
      customerId: "cu",
      items: [{ productId: "p1", quantity: 1, unitPrice: 100 }],
    };
    prismaMock.customer.findFirst.mockResolvedValueOnce(null);
    await expect(createSalesOrder(input)).rejects.toThrow("Pelanggan tidak ditemukan");
    expect(prismaMock.$transaction).not.toHaveBeenCalled();

    prismaMock.customer.findFirst.mockResolvedValue({ id: "cu", creditLimit: "150" });
    prismaMock.salesInvoice.aggregate.mockResolvedValueOnce({ _sum: { balance: "51" } });
    await expect(createSalesOrder(input)).rejects.toThrow("Melebihi credit limit");
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(prismaMock.customer.findFirst).toHaveBeenCalledWith({
      where: { id: "cu", companyId: "c" },
    });
    expect(prismaMock.salesInvoice.aggregate).toHaveBeenCalledWith({
      where: {
        companyId: "c",
        customerId: "cu",
        status: { in: ["ISSUED", "PARTIALLY_PAID", "OVERDUE", "OPEN"] },
        balance: { gt: 0 },
      },
      _sum: { balance: true },
    });

    prismaMock.salesInvoice.aggregate.mockResolvedValueOnce({ _sum: { balance: "50" } });
    await expect(createSalesOrder(input)).resolves.toMatchObject({ id: "so1" });
  });

  it("approveSalesOrder checks approval authorization before its transaction", async () => {
    prismaMock.salesOrder.findFirst.mockResolvedValueOnce(null);
    await expect(approveSalesOrder("c", "u", "so")).rejects.toThrow("SO tidak ditemukan");
    expect(assertApprovalRole).not.toHaveBeenCalled();
    expect(prismaMock.$transaction).not.toHaveBeenCalled();

    jest.mocked(assertApprovalRole).mockRejectedValueOnce(new Error("Approval denied"));
    await expect(approveSalesOrder("c", "u", "so")).rejects.toThrow("Approval denied");
    expect(assertApprovalRole).toHaveBeenCalledWith({
      companyId: "c",
      userId: "u",
      docType: "SALES_ORDER",
      amount: "100",
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it("approveSalesOrder branches", async () => {
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        $queryRaw: jest.fn(),
        salesOrder: { findFirst: jest.fn(async () => null) },
      }),
    );
    await expect(approveSalesOrder("c", "u", "x")).rejects.toThrow("SO tidak ditemukan");

    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        $queryRaw: jest.fn(),
        salesOrder: {
          findFirst: jest.fn(async () => ({
            id: "so",
            status: "DELIVERED",
            number: "SO1",
            items: [],
            company: { settings: null },
          })),
        },
      }),
    );
    await expect(approveSalesOrder("c", "u", "so")).rejects.toThrow(
      "SO tidak dapat disetujui",
    );

    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        $queryRaw: jest.fn(),
        salesOrder: {
          findFirst: jest.fn(async () => ({
            id: "so",
            status: "DRAFT",
            number: "SO1",
            warehouseId: "w",
            items: [{ productId: "p1", quantity: "2" }],
            company: { settings: { reserveOnSoApprove: true } },
          })),
          update: jest.fn(async () => ({ id: "so", status: "APPROVED" })),
        },
        stockReservation: { create: jest.fn(async () => ({})) },
      }),
    );
    await approveSalesOrder("c", "u", "so");

    // no reserve flag
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        $queryRaw: jest.fn(),
        salesOrder: {
          findFirst: jest.fn(async () => ({
            id: "so",
            status: "PENDING_APPROVAL",
            number: "SO1",
            warehouseId: null,
            items: [],
            company: { settings: { reserveOnSoApprove: false } },
          })),
          update: jest.fn(async () => ({ id: "so", status: "APPROVED" })),
        },
      }),
    );
    await approveSalesOrder("c", "u", "so");

    // settings null => reserve default true with warehouse
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        $queryRaw: jest.fn(),
        salesOrder: {
          findFirst: jest.fn(async () => ({
            id: "so",
            status: "DRAFT",
            number: "SO1",
            warehouseId: "w",
            items: [{ productId: "p1", quantity: "1" }],
            company: { settings: null },
          })),
          update: jest.fn(async () => ({ id: "so", status: "APPROVED" })),
        },
        stockReservation: { create: jest.fn(async () => ({})) },
      }),
    );
    await approveSalesOrder("c", "u", "so");
  });

  it("postDeliveryOrder branches", async () => {
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        $queryRaw: jest.fn(),
        deliveryOrder: { findUnique: jest.fn(async () => ({ id: "exist", salesOrderId: "so", warehouseId: "w", items: [{ productId: "p1", quantityDelivered: "1" }] })) },
      }),
    );
    await expect(
      postDeliveryOrder({
        companyId: "c",
        userId: "u",
        salesOrderId: "so",
        warehouseId: "w",
        items: [{ productId: "p1", quantityDelivered: 1 }],
        idempotencyKey: "k",
      }),
<<<<<<< HEAD
    ).toEqual({ id: "exist", salesOrderId: "so", warehouseId: "w", items: [{ productId: "p1", quantityDelivered: "1" }] });
=======
    ).rejects.toThrow("Idempotensi");
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b

    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        $queryRaw: jest.fn(),
        deliveryOrder: { findUnique: jest.fn(async () => null) },
        salesOrder: { findFirst: jest.fn(async () => null) },
      }),
    );
    await expect(
      postDeliveryOrder({
        companyId: "c",
        userId: "u",
        salesOrderId: "so",
        warehouseId: "w",
        items: [{ productId: "p1", quantityDelivered: 1 }],
      }),
    ).rejects.toThrow("SO tidak ditemukan");

    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        $queryRaw: jest.fn(),
        deliveryOrder: { findUnique: jest.fn(async () => null) },
        salesOrder: {
          findFirst: jest.fn(async () => ({
            id: "so",
            status: "DRAFT",
            items: [],
            company: {},
            reservations: [],
          })),
        },
      }),
    );
    await expect(
      postDeliveryOrder({
        companyId: "c",
        userId: "u",
        salesOrderId: "so",
        warehouseId: "w",
        items: [{ productId: "p1", quantityDelivered: 1 }],
      }),
    ).rejects.toThrow("SO belum siap dikirim");

    const soBase = {
      id: "so",
      status: "APPROVED",
      customerId: "cu",
      company: { allowNegativeStock: false },
      items: [
        {
          id: "soi1",
          productId: "p1",
          quantity: "5",
          quantityDelivered: "0",
          unitPrice: "100",
        },
      ],
      reservations: [
        { id: "r1", productId: "p1", quantity: "5", warehouseId: "w" },
      ],
    };

    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        $queryRaw: jest.fn(),
        deliveryOrder: { findUnique: jest.fn(async () => null) },
        salesOrder: { findFirst: jest.fn(async () => soBase) },
      }),
    );
    await expect(
      postDeliveryOrder({
        companyId: "c",
        userId: "u",
        salesOrderId: "so",
        warehouseId: "w",
        items: [{ productId: "other", quantityDelivered: 1 }],
      }),
    ).rejects.toThrow("Produk tidak ada di SO");

    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        $queryRaw: jest.fn(),
        deliveryOrder: { findUnique: jest.fn(async () => null) },
        salesOrder: { findFirst: jest.fn(async () => soBase) },
      }),
    );
    await expect(
      postDeliveryOrder({
        companyId: "c",
        userId: "u",
        salesOrderId: "so",
        warehouseId: "w",
        items: [{ productId: "p1", quantityDelivered: 0 }],
      }),
    ).rejects.toThrow("Qty kirim harus > 0");

    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        $queryRaw: jest.fn(),
        deliveryOrder: { findUnique: jest.fn(async () => null) },
        salesOrder: { findFirst: jest.fn(async () => soBase) },
      }),
    );
    await expect(
      postDeliveryOrder({
        companyId: "c",
        userId: "u",
        salesOrderId: "so",
        warehouseId: "w",
        items: [{ productId: "p1", quantityDelivered: 99 }],
      }),
    ).rejects.toThrow("Pengiriman melebihi sisa SO");

    // success partial delivery
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        $queryRaw: jest.fn(),
        deliveryOrder: {
          findUnique: jest.fn(async () => null),
          create: jest.fn(async () => ({
            id: "do1",
            number: "DO/1",
            items: [{ productId: "p1", quantityDelivered: "2" }],
          })),
        },
        salesOrder: {
          findFirst: jest.fn(async () => soBase),
          update: jest.fn(async () => ({})),
        },
        salesOrderItem: {
          update: jest.fn(async () => ({})),
          findMany: jest.fn(async () => [
            { quantity: "5", quantityDelivered: "2" },
          ]),
        },
        stockBalance: {
          findUnique: jest.fn(async () => null),
        },
        stockReservation: {
          update: jest.fn(async () => ({})),
        },
      }),
    );
    const d = await postDeliveryOrder({
      companyId: "c",
      userId: "u",
      salesOrderId: "so",
      warehouseId: "w",
      notes: "n",
      items: [{ productId: "p1", quantityDelivered: 2 }],
    });
    expect(d.id).toBe("do1");

    // full delivery releases reservation fully
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        $queryRaw: jest.fn(),
        deliveryOrder: {
          findUnique: jest.fn(async () => null),
          create: jest.fn(async () => ({
            id: "do2",
            number: "DO/2",
            items: [{ productId: "p1", quantityDelivered: "5" }],
          })),
        },
        salesOrder: {
          findFirst: jest.fn(async () => soBase),
          update: jest.fn(async () => ({})),
        },
        salesOrderItem: {
          update: jest.fn(async () => ({})),
          findMany: jest.fn(async () => [
            { quantity: "5", quantityDelivered: "5" },
          ]),
        },
        stockBalance: {
          findUnique: jest.fn(async () => ({ averageCost: "10" })),
        },
        stockReservation: {
          update: jest.fn(async () => ({})),
        },
      }),
    );
    await postDeliveryOrder({
      companyId: "c",
      userId: "u",
      salesOrderId: "so",
      warehouseId: "w",
      items: [{ productId: "p1", quantityDelivered: 5 }],
    });

    jest.mocked(adjustReservation).mockClear();
    // A delivery without its own reservation must not release anybody else’s stock.
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        $queryRaw: jest.fn(),
        deliveryOrder: {
          findUnique: jest.fn(async () => null),
          create: jest.fn(async () => ({
            id: "do3",
            number: "DO/3",
            items: [{ productId: "p1", quantityDelivered: "1" }],
          })),
        },
        salesOrder: {
          findFirst: jest.fn(async () => ({
            ...soBase,
            reservations: [
              { id: "r2", productId: "other", quantity: "1", warehouseId: "w" },
              { id: "r3", productId: "p1", quantity: "1", warehouseId: "other-warehouse" },
            ],
          })),
          update: jest.fn(async () => ({})),
        },
        salesOrderItem: {
          update: jest.fn(async () => ({})),
          findMany: jest.fn(async () => [
            { quantity: "5", quantityDelivered: "0" },
          ]),
        },
        stockBalance: {
          findUnique: jest.fn(async () => ({ averageCost: "10" })),
        },
        stockReservation: {
          update: jest.fn(async () => ({})),
        },
      }),
    );
    await postDeliveryOrder({
      companyId: "c",
      userId: "u",
      salesOrderId: "so",
      warehouseId: "w",
      items: [{ productId: "p1", quantityDelivered: 1 }],
    });
    expect(adjustReservation).not.toHaveBeenCalled();
  });

  it.each([0, 4])("ships from a different warehouse after %i units already shipped", async (previouslyDelivered) => {
    const quantityDelivered = 1;
    const updateReservation = jest.fn();
    const updateOrder = jest.fn();
    const tx = {
      $queryRaw: jest.fn(),
      deliveryOrder: {
        findUnique: jest.fn(async () => null),
        create: jest.fn(async () => ({ id: "do", number: "DO/1", items: [{ id: "di", productId: "p1", quantityDelivered }] })),
      },
      salesOrder: {
        findFirst: jest.fn(async () => ({
          id: "so", status: previouslyDelivered ? "PARTIALLY_DELIVERED" : "APPROVED", company: {},
          items: [{ id: "si", productId: "p1", quantity: "5", quantityDelivered: previouslyDelivered }],
          reservations: [{ id: "r", productId: "p1", warehouseId: "reserved-warehouse", quantity: "5" }],
        })),
        update: updateOrder,
      },
      salesOrderItem: { update: jest.fn(), findMany: jest.fn(async () => [{ quantity: "5", quantityDelivered: previouslyDelivered + quantityDelivered }]) },
      stockReservation: { update: updateReservation },
    };
    prismaMock.$transaction.mockImplementationOnce(async (fn) => fn(tx));
    await postDeliveryOrder({ companyId: "c", userId: "u", salesOrderId: "so", warehouseId: "shipping-warehouse",
      items: [{ productId: "p1", quantityDelivered }],
    });
    if (previouslyDelivered === 4) {
      expect(adjustReservation).toHaveBeenCalledTimes(1);
      expect(adjustReservation).toHaveBeenCalledWith(tx, { companyId: "c", warehouseId: "reserved-warehouse", productId: "p1", delta: "-5" });
      expect(updateReservation).toHaveBeenCalledWith({ where: { id: "r" }, data: { isActive: false, releasedAt: expect.any(Date), quantity: "0" } });
      expect(updateOrder).toHaveBeenCalledWith({ where: { id: "so" }, data: { status: "DELIVERED" } });
    } else {
      expect(adjustReservation).not.toHaveBeenCalled();
      expect(updateReservation).not.toHaveBeenCalled();
    }
  });

  it("rejects duplicate product deliveries before creating a delivery or moving stock", async () => {
    const create = jest.fn();
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) => fn({
      $queryRaw: jest.fn(),
      deliveryOrder: { findUnique: jest.fn(async () => null), create },
      salesOrder: { findFirst: jest.fn(async () => ({
        id: "so", status: "APPROVED", items: [{ productId: "p1", quantity: "1", quantityDelivered: "0" }],
      })) },
    }));
    await expect(postDeliveryOrder({ companyId: "c", userId: "u", salesOrderId: "so", warehouseId: "w",
      items: [{ productId: "p1", quantityDelivered: 1 }, { productId: "p1", quantityDelivered: 1 }],
    })).rejects.toThrow("Produk delivery duplikat");
    expect(create).not.toHaveBeenCalled();
  });

  it("rejects an existing active invoice for the same delivery", async () => {
    const create = jest.fn();
    const findFirst = jest.fn(async () => ({ id: "inv1" }));
    const lock = jest.fn();
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) => fn({
      $queryRaw: lock,
      deliveryOrder: { findFirst: jest.fn(async () => ({ id: "d", status: "POSTED" })) },
      salesInvoice: { findFirst, create },
    }));
    await expect(issueInvoiceFromDelivery({ companyId: "c", userId: "u", deliveryOrderId: "d" }))
      .rejects.toThrow("Delivery sudah diterbitkan invoice");
    expect(findFirst).toHaveBeenCalledWith({ where: { companyId: "c", deliveryOrderId: "d",
      status: { notIn: ["VOID", "CANCELLED"] } } });
    expect(lock.mock.invocationCallOrder[0]).toBeLessThan(findFirst.mock.invocationCallOrder[0]);
    expect(create).not.toHaveBeenCalled();
  });

  it("prorates SO discount into delivered invoice lines and totals", async () => {
    const create = jest.fn(async ({ data }: { data: { items: { create: Array<{ productId: string; quantity: string }> } } }) => ({ id: "inv1", ...data, items: data.items.create }));
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) => fn({
      $queryRaw: jest.fn(),
      deliveryOrder: { findFirst: jest.fn(async () => ({
        id: "d", number: "DO/1", status: "POSTED", customerId: "cu", salesOrderId: "so",
        items: [{ productId: "p1", quantityDelivered: "2" }],
        salesOrder: { paymentTermDays: 30, items: [{ productId: "p1", description: "Product",
          quantity: "4", unitPrice: "100", discountAmount: "40", quantityInvoiced: "0" }] },
      })) },
      salesInvoice: { findFirst: jest.fn(async () => null), create },
      salesOrderItem: { update: jest.fn() },
    }));
    await issueInvoiceFromDelivery({ companyId: "c", userId: "u", deliveryOrderId: "d", taxRate: 10 });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      subtotal: "180.00", taxAmount: "18.00", total: "198.00", balance: "198.00",
      items: { create: [expect.objectContaining({ productId: "p1", quantity: "2.0000", unitPrice: "90.00",
        taxAmount: "18.00", total: "198.00" })] },
    }) }));
  });

  it("issueInvoiceFromDelivery", async () => {
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
<<<<<<< HEAD
        $queryRaw: jest.fn(),
=======
        $queryRaw: jest.fn(async () => []),
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
        deliveryOrder: { findFirst: jest.fn(async () => null) },
      }),
    );
    await expect(
      issueInvoiceFromDelivery({
        companyId: "c",
        userId: "u",
        deliveryOrderId: "d",
      }),
    ).rejects.toThrow("Delivery tidak ditemukan");

    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
<<<<<<< HEAD
        $queryRaw: jest.fn(),
=======
        $queryRaw: jest.fn(async () => []),
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
        deliveryOrder: {
          findFirst: jest.fn(async () => ({ id: "d", status: "DRAFT" })),
        },
      }),
    );
    await expect(
      issueInvoiceFromDelivery({
        companyId: "c",
        userId: "u",
        deliveryOrderId: "d",
      }),
    ).rejects.toThrow("Delivery belum diposting");

    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
<<<<<<< HEAD
        $queryRaw: jest.fn(),
=======
        $queryRaw: jest.fn(async () => []),
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
        deliveryOrder: {
          findFirst: jest.fn(async () => ({
            id: "d",
            status: "POSTED",
            customerId: "cu",
            salesOrderId: "so",
            items: [{ productId: "p1", quantityDelivered: "2" }],
            salesOrder: {
              paymentTermDays: 14,
              items: [
                {
                  id: "soi1",
                  productId: "p1",
                  unitPrice: "100",
                  description: "Prod",
                  quantityInvoiced: "0",
                  quantityDelivered: "2",
                },
              ],
              customer: { id: "cu" },
            },
          })),
        },
        salesInvoice: {
          findFirst: jest.fn(async () => null),
          create: jest.fn(async () => ({
            id: "inv1",
            number: "INV/1",
            items: [{ productId: "p1", quantity: "2" }],
          })),
        },
        salesOrderItem: {
          update: jest.fn(async () => ({})),
        },
      }),
    );
    const inv = await issueInvoiceFromDelivery({
      companyId: "c",
      userId: "u",
      deliveryOrderId: "d",
      taxRate: 11,
    });
    expect(inv.id).toBe("inv1");

    // no tax, missing so item product, paymentTermDays 0
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
<<<<<<< HEAD
        $queryRaw: jest.fn(),
=======
        $queryRaw: jest.fn(async () => []),
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
        deliveryOrder: {
          findFirst: jest.fn(async () => ({
            id: "d",
            status: "POSTED",
            customerId: "cu",
            salesOrderId: "so",
            items: [{ productId: "p2", quantityDelivered: "1" }],
            salesOrder: {
              paymentTermDays: 0,
              items: [],
              customer: { id: "cu" },
            },
          })),
        },
        salesInvoice: {
          findFirst: jest.fn(async () => null),
          create: jest.fn(async () => ({
            id: "inv2",
            number: "INV/2",
            items: [
              { productId: null, quantity: "1" },
              { productId: "p2", quantity: "1" },
            ],
          })),
        },
        salesOrderItem: { update: jest.fn(async () => ({})) },
      }),
    );
    await expect(issueInvoiceFromDelivery({
      companyId: "c",
      userId: "u",
      deliveryOrderId: "d",
    })).rejects.toThrow("Produk tidak ada di SO");
  });

  it("postCustomerPayment", async () => {
    await expect(
      postCustomerPayment({
        companyId: "c",
        userId: "u",
        customerId: "cu",
        amount: 0,
        allocations: [],
      }),
    ).rejects.toThrow("Jumlah pembayaran harus > 0");

    await expect(
      postCustomerPayment({
        companyId: "c",
        userId: "u",
        customerId: "cu",
        amount: 100,
        allocations: [{ invoiceId: "i", amount: 50 }],
      }),
    ).rejects.toThrow("Total alokasi harus sama");

    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        $queryRaw: jest.fn(),
        customerPayment: {
          create: jest.fn(async () => ({ id: "cp1", number: "CP/1" })),
        },
        salesInvoice: { findFirst: jest.fn(async () => null) },
      }),
    );
    await expect(
      postCustomerPayment({
        companyId: "c",
        userId: "u",
        customerId: "cu",
        amount: 100,
        allocations: [{ invoiceId: "i", amount: 100 }],
      }),
    ).rejects.toThrow("Invoice tidak ditemukan");

    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        $queryRaw: jest.fn(),
        customerPayment: {
          create: jest.fn(async () => ({ id: "cp1", number: "CP/1" })),
        },
        salesInvoice: {
          findFirst: jest.fn(async () => ({
<<<<<<< HEAD
            id: "i", customerId: "cu", status: "ISSUED", balance: "50",
=======
            id: "i",
            customerId: "cu",
            status: "ISSUED",
            balance: "50",
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
            amountPaid: "0",
            total: "50",
          })),
          update: jest.fn(async () => ({})),
        },
      }),
    );
    await expect(
      postCustomerPayment({
        companyId: "c",
        userId: "u",
        customerId: "cu",
        amount: 100,
        allocations: [{ invoiceId: "i", amount: 100 }],
      }),
    ).rejects.toThrow("Alokasi melebihi saldo invoice");

    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        $queryRaw: jest.fn(),
        customerPayment: {
          create: jest.fn(async () => ({ id: "cp1", number: "CP/1" })),
        },
        salesInvoice: {
          findFirst: jest.fn(async () => ({
<<<<<<< HEAD
            id: "i", customerId: "cu", status: "ISSUED", balance: "100",
=======
            id: "i",
            customerId: "cu",
            status: "ISSUED",
            balance: "100",
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
            amountPaid: "0",
            total: "100",
          })),
          update: jest.fn(async () => ({})),
        },
      }),
    );
    const p = await postCustomerPayment({
      companyId: "c",
      userId: "u",
      customerId: "cu",
      amount: 100,
      method: "CASH",
      reference: "r",
      allocations: [{ invoiceId: "i", amount: 100 }],
    });
    expect(p.id).toBe("cp1");

    // partial payment
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        $queryRaw: jest.fn(),
        customerPayment: {
          create: jest.fn(async () => ({ id: "cp2", number: "CP/2" })),
        },
        salesInvoice: {
          findFirst: jest.fn(async () => ({
<<<<<<< HEAD
            id: "i", customerId: "cu", status: "ISSUED", balance: "100",
=======
            id: "i",
            customerId: "cu",
            status: "ISSUED",
            balance: "100",
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
            amountPaid: "0",
            total: "100",
          })),
          update: jest.fn(async () => ({})),
        },
      }),
    );
    await postCustomerPayment({
      companyId: "c",
      userId: "u",
      customerId: "cu",
      amount: 40,
      allocations: [{ invoiceId: "i", amount: 40 }],
    });
  });
  it("rejects payment against another customer's invoice", async () => {
    const update = jest.fn();
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) => fn({
      $queryRaw: jest.fn(),
      customerPayment: { create: jest.fn(async () => ({ id: "cp1", number: "CP/1" })) },
      salesInvoice: {
        findFirst: jest.fn(async () => ({ id: "i", customerId: "other", status: "ISSUED", balance: "100" })),
        update,
      },
    }));
    await expect(postCustomerPayment({ companyId: "c", userId: "u", customerId: "cu", amount: 10,
      allocations: [{ invoiceId: "i", amount: 10 }] })).rejects.toThrow("Invoice tidak dapat menerima pembayaran");
    expect(update).not.toHaveBeenCalled();
  });

  it("isInvoiceOverdue pure logic", () => {
    const now = new Date("2026-01-10T00:00:00Z");
    const past = new Date("2026-01-01T00:00:00Z");
    const future = new Date("2026-02-01T00:00:00Z");
    expect(isInvoiceOverdue({ status: "ISSUED", dueDate: past, balance: "10" }, now)).toBe(true);
    expect(isInvoiceOverdue({ status: "PARTIALLY_PAID", dueDate: past, balance: "1" }, now)).toBe(true);
    expect(isInvoiceOverdue({ status: "OPEN", dueDate: past, balance: "10" }, now)).toBe(true);
    expect(isInvoiceOverdue({ status: "ISSUED", dueDate: future, balance: "10" }, now)).toBe(false);
    expect(isInvoiceOverdue({ status: "ISSUED", dueDate: null, balance: "10" }, now)).toBe(false);
    expect(isInvoiceOverdue({ status: "ISSUED", dueDate: past, balance: "0" }, now)).toBe(false);
    expect(isInvoiceOverdue({ status: "PAID", dueDate: past, balance: "0" }, now)).toBe(false);
    expect(isInvoiceOverdue({ status: "DRAFT", dueDate: past, balance: "10" }, now)).toBe(false);
    expect(isInvoiceOverdue({ status: "VOID", dueDate: past, balance: "10" }, now)).toBe(false);
    // due-date boundary: due today is not yet overdue
    expect(isInvoiceOverdue({ status: "ISSUED", dueDate: now, balance: "10" }, now)).toBe(false);
  });

  it("voidSalesInvoice guards and voids draft invoices", async () => {
    await expect(
      voidSalesInvoice({ companyId: "c", userId: "u", invoiceId: "i", reason: "  " }),
    ).rejects.toThrow("Alasan void wajib diisi");
    expect(prismaMock.$transaction).not.toHaveBeenCalled();

    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({ salesInvoice: { findFirst: jest.fn(async () => null), updateMany: jest.fn() } }),
    );
    await expect(
      voidSalesInvoice({ companyId: "c", userId: "u", invoiceId: "i", reason: "duplikat" }),
    ).rejects.toThrow("Invoice tidak ditemukan");

    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        salesInvoice: {
          findFirst: jest.fn(async () => ({ id: "i", status: "ISSUED", issuedAt: new Date(), amountPaid: "0", notes: null })),
          updateMany: jest.fn(),
        },
      }),
    );
    await expect(
      voidSalesInvoice({ companyId: "c", userId: "u", invoiceId: "i", reason: "duplikat" }),
    ).rejects.toThrow("Hanya invoice DRAFT tanpa posting/pembayaran dapat void");

    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        salesInvoice: {
          findFirst: jest.fn(async () => ({ id: "i", status: "DRAFT", issuedAt: null, amountPaid: "10", notes: null })),
          updateMany: jest.fn(),
        },
      }),
    );
    await expect(
      voidSalesInvoice({ companyId: "c", userId: "u", invoiceId: "i", reason: "duplikat" }),
    ).rejects.toThrow("Hanya invoice DRAFT tanpa posting/pembayaran dapat void");

    const updateMany = jest.fn(async () => ({ count: 1 }));
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        salesInvoice: {
          findFirst: jest.fn(async () => ({ id: "i", status: "DRAFT", issuedAt: null, amountPaid: "0", notes: "lama" })),
          updateMany,
        },
      }),
    );
    const result = await voidSalesInvoice({ companyId: "c", userId: "u", invoiceId: "i", reason: " salah input " });
    expect(result).toEqual({ id: "i", status: "VOID" });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: "i", companyId: "c", status: "DRAFT", issuedAt: null, amountPaid: 0 },
      data: expect.objectContaining({ status: "VOID", balance: "0" }),
    });
    expect(updateMany.mock.calls[0][0].data.notes).toContain("salah input");

    updateMany.mockResolvedValueOnce({ count: 0 });
    prismaMock.$transaction.mockImplementationOnce(async (fn: (tx: unknown) => unknown) =>
      fn({
        salesInvoice: {
          findFirst: jest.fn(async () => ({ id: "i", status: "DRAFT", issuedAt: null, amountPaid: "0", notes: null })),
          updateMany,
        },
      }),
    );
    await expect(
      voidSalesInvoice({ companyId: "c", userId: "u", invoiceId: "i", reason: "x" }),
    ).rejects.toThrow("Status invoice berubah");
  });
});
