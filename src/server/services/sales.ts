import { prisma } from "@/lib/db";
import { writeAudit } from "@/lib/audit";
import { nextDocumentNumber } from "@/lib/document-number";
import { conflict, notFound, validationError } from "@/lib/errors";
import { newIdempotencyKey } from "@/lib/idempotency";
import { createHash } from "node:crypto";
import {
  lineTotal,
  money,
  qty,
  sumMoney,
  toPrismaDecimal,
  toPrismaMoney,
} from "@/lib/money";
import { postFromRule } from "@/server/services/accounting";
import {
  adjustReservation,
  postStockMovement,
} from "@/server/services/inventory";
import { notifyUser } from "@/server/services/notifications";

export function isInvoiceOverdue(invoice: {
  status: string;
  dueDate: Date | null;
  balance: Parameters<typeof money>[0];
}, now: Date): boolean {
  return ["ISSUED", "OPEN", "PARTIALLY_PAID", "OVERDUE"].includes(invoice.status)
    && invoice.dueDate !== null && invoice.dueDate.getTime() < now.getTime()
    && money(invoice.balance).gt(0);
}

export async function voidSalesInvoice(input: {
  companyId: string;
  userId: string;
  invoiceId: string;
  reason: string;
}) {
  if (!input.reason.trim()) throw validationError("Alasan void wajib diisi");
  return prisma.$transaction(async (tx) => {
    const invoice = await tx.salesInvoice.findFirst({
      where: { id: input.invoiceId, companyId: input.companyId },
    });
    if (!invoice) throw notFound("Invoice tidak ditemukan");
    // ponytail: draft-only void; issued invoices need atomic GL reversal and quantity restoration.
    if (invoice.status !== "DRAFT" || invoice.issuedAt || money(invoice.amountPaid).gt(0)) {
      throw conflict("Hanya invoice DRAFT tanpa posting/pembayaran dapat void");
    }
    const result = await tx.salesInvoice.updateMany({
      where: { id: invoice.id, companyId: input.companyId, status: "DRAFT", issuedAt: null, amountPaid: 0 },
      data: { status: "VOID", balance: "0", notes: [invoice.notes, `Void: ${input.reason.trim()}`].filter(Boolean).join("\n") },
    });
    if (result.count !== 1) throw conflict("Status invoice berubah");
    return { id: invoice.id, status: "VOID" as const };
  }, { isolationLevel: "Serializable" });
}

type LineInput = {
  productId: string;
  quantity: number | string;
  unitPrice: number | string;
  discountAmount?: number | string;
  taxAmount?: number | string;
  description?: string;
};

function mapItems(items: LineInput[]) {
  if (!items.length) throw validationError("Minimal 1 item");
  if (new Set(items.map((i) => i.productId)).size !== items.length) throw validationError("Produk duplikat");
  return items.map((item) => {
    const quantity = qty(item.quantity);
    const unitPrice = money(item.unitPrice);
    const discountAmount = money(item.discountAmount ?? 0);
    const taxAmount = money(item.taxAmount ?? 0);
    if (quantity.lte(0)) throw validationError("Kuantitas harus > 0");
    return {
      productId: item.productId,
      description: item.description,
      quantity: toPrismaDecimal(quantity),
      unitPrice: toPrismaMoney(unitPrice),
      discountAmount: toPrismaMoney(discountAmount),
      taxAmount: toPrismaMoney(taxAmount),
      total: toPrismaMoney(lineTotal(quantity, unitPrice, discountAmount, taxAmount)),
    };
  });
}

function calcHeader(items: ReturnType<typeof mapItems>) {
  const subtotal = sumMoney(items.map((i) => qty(i.quantity).mul(money(i.unitPrice))));
  const discountAmount = sumMoney(items.map((i) => i.discountAmount));
  const taxAmount = sumMoney(items.map((i) => i.taxAmount));
  const total = subtotal.minus(discountAmount).plus(taxAmount);
  return {
    subtotal: toPrismaMoney(subtotal),
    discountAmount: toPrismaMoney(discountAmount),
    taxAmount: toPrismaMoney(taxAmount),
    total: toPrismaMoney(total),
  };
}

async function assertCustomerCreditLimit(
  companyId: string,
  customerId: string,
  additional: ReturnType<typeof money>,
) {
  const customer = await prisma.customer.findFirst({
    where: { id: customerId, companyId },
  });
  if (!customer) throw notFound("Pelanggan tidak ditemukan");
  if (customer.creditLimit == null) return customer;

  const open = await prisma.salesInvoice.aggregate({
    where: {
      companyId,
      customerId,
      status: { in: ["ISSUED", "PARTIALLY_PAID", "OVERDUE", "OPEN"] },
      balance: { gt: 0 },
    },
    _sum: { balance: true },
  });
  const exposure = money(open._sum.balance ?? 0).plus(additional);
  if (exposure.gt(money(customer.creditLimit))) {
    throw conflict(
      `Melebihi credit limit ${customer.creditLimit} (exposure ${exposure.toFixed(2)})`,
    );
  }
  return customer;
}

export async function createSalesOrder(input: {
  companyId: string;
  userId: string;
  customerId: string;
  branchId?: string;
  warehouseId?: string;
  notes?: string;
  items: LineInput[];
}) {
  const items = mapItems(input.items);
  const header = calcHeader(items);
  await assertCustomerCreditLimit(
    input.companyId,
    input.customerId,
    money(header.total),
  );
  return prisma.$transaction(async (tx) => {
    const number = await nextDocumentNumber(tx, input.companyId, "SO", input.branchId);
    const so = await tx.salesOrder.create({
      data: {
        companyId: input.companyId,
        customerId: input.customerId,
        branchId: input.branchId,
        warehouseId: input.warehouseId,
        number,
        status: "DRAFT",
        notes: input.notes,
        createdById: input.userId,
        ...header,
        items: { create: items },
      },
      include: { items: true, customer: true },
    });
    await writeAudit({
      companyId: input.companyId,
      userId: input.userId,
      action: "sales_order.create",
      entityType: "SalesOrder",
      entityId: so.id,
      entityNumber: so.number,
    });
    return so;
  });
}

export async function approveSalesOrder(companyId: string, userId: string, id: string) {
  const soPre = await prisma.salesOrder.findFirst({
    where: { id, companyId },
  });
  if (!soPre) throw notFound("SO tidak ditemukan");
  const { assertApprovalRole } = await import("@/server/services/approvals");
  await assertApprovalRole({
    companyId,
    userId,
    docType: "SALES_ORDER",
    amount: soPre.total.toString(),
  });

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "SalesOrder" WHERE id = ${id} AND "companyId" = ${companyId} FOR NO KEY UPDATE`;
    const so = await tx.salesOrder.findFirst({
      where: { id, companyId },
      include: { items: true, company: { include: { settings: true } } },
    });
    if (!so) throw notFound("SO tidak ditemukan");
    if (!["DRAFT", "PENDING_APPROVAL"].includes(so.status)) {
      throw conflict("SO tidak dapat disetujui");
    }

    const reserve = so.company.settings?.reserveOnSoApprove ?? true;
    if (reserve && so.warehouseId) {
      for (const item of [...so.items].sort((a, b) => a.productId.localeCompare(b.productId))) {
        await tx.stockReservation.create({
          data: {
            companyId,
            warehouseId: so.warehouseId,
            productId: item.productId,
            salesOrderId: so.id,
            quantity: item.quantity,
          },
        });
        await adjustReservation(tx, {
          companyId,
          warehouseId: so.warehouseId,
          productId: item.productId,
          delta: item.quantity.toString(),
        });
      }
    }

    const updated = await tx.salesOrder.update({
      where: { id },
      data: {
        status: "APPROVED",
        approvedById: userId,
        approvedAt: new Date(),
      },
    });

    await writeAudit({
      companyId,
      userId,
      action: "sales_order.approve",
      entityType: "SalesOrder",
      entityId: id,
      entityNumber: so.number,
    });

    // in-app only here (no user email lookup inside tx mock surface)
    await notifyUser({
      companyId,
      userId,
      type: "SALES_ORDER",
      title: `SO ${so.number} disetujui`,
      message: `Sales Order ${so.number} status APPROVED.`,
      entityType: "SalesOrder",
      entityId: id,
    });

    return updated;
  });
}

export async function postDeliveryOrder(input: {
  companyId: string;
  userId: string;
  salesOrderId: string;
  warehouseId: string;
  notes?: string;
  items: Array<{ productId: string; quantityDelivered: number | string }>;
  idempotencyKey?: string;
}) {
  return prisma.$transaction(async (tx) => {
    const key = input.idempotencyKey ?? newIdempotencyKey("do");
<<<<<<< HEAD
    await tx.$queryRaw`SELECT id FROM "SalesOrder" WHERE id = ${input.salesOrderId} AND "companyId" = ${input.companyId} FOR NO KEY UPDATE`;
=======
    const requestHash = createHash("sha256").update(JSON.stringify({ salesOrderId: input.salesOrderId, warehouseId: input.warehouseId, notes: input.notes ?? null, items: input.items.map(i => ({ productId: i.productId, quantityDelivered: qty(i.quantityDelivered).toString() })) })).digest("hex");
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
    const existing = await tx.deliveryOrder.findUnique({
      where: {
        companyId_idempotencyKey: { companyId: input.companyId, idempotencyKey: key },
      },
      include: { items: true },
    });
    if (existing) {
<<<<<<< HEAD
      if (existing.salesOrderId !== input.salesOrderId || existing.warehouseId !== input.warehouseId ||
        existing.items.length !== input.items.length || !input.items.every((item) => existing.items.some((line) =>
          line.productId === item.productId && qty(line.quantityDelivered).eq(qty(item.quantityDelivered).toDecimalPlaces(4))))) {
        throw conflict("Kunci pengiriman sudah digunakan");
      }
=======
      if (existing.requestHash !== requestHash) throw conflict("Idempotensi: payload berbeda untuk key yang sama");
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
      return existing;
    }

    const so = await tx.salesOrder.findFirst({
      where: { id: input.salesOrderId, companyId: input.companyId },
      include: { items: true, company: true, reservations: { where: { isActive: true, companyId: input.companyId }, orderBy: { id: "asc" } } },
    });
    if (!so) throw notFound("SO tidak ditemukan");
    if (!["APPROVED", "CONFIRMED", "PARTIALLY_DELIVERED"].includes(so.status)) {
      throw conflict("SO belum siap dikirim");
    }

<<<<<<< HEAD
    if (!input.items.length) throw validationError("Minimal 1 item pengiriman");
    if (new Set(input.items.map((item) => item.productId)).size !== input.items.length) {
      throw validationError("Produk delivery duplikat");
    }
=======
    if (!input.items.length) throw validationError("Minimal 1 item");
    if (new Set(input.items.map((i) => i.productId)).size !== input.items.length || new Set(so.items.map((i) => i.productId)).size !== so.items.length) throw validationError("Produk duplikat");
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
    const number = await nextDocumentNumber(tx, input.companyId, "DO");
    const doItems = input.items.map((item) => {
      const soItem = so.items.find((i) => i.productId === item.productId);
      if (!soItem) throw validationError("Produk tidak ada di SO");
      const delivered = qty(item.quantityDelivered).toDecimalPlaces(4);
      if (!delivered.isFinite() || delivered.lte(0)) throw validationError("Qty kirim harus > 0");
      const remaining = qty(soItem.quantity).minus(qty(soItem.quantityDelivered));
      if (delivered.gt(remaining)) throw conflict("Pengiriman melebihi sisa SO");
      return {
        productId: item.productId,
        quantityOrdered: soItem.quantity,
        quantityDelivered: toPrismaDecimal(delivered),
      };
    });

    const delivery = await tx.deliveryOrder.create({
      data: {
        companyId: input.companyId,
        salesOrderId: so.id,
        customerId: so.customerId,
        warehouseId: input.warehouseId,
        number,
        status: "POSTED",
        notes: input.notes,
        postedAt: new Date(),
        createdById: input.userId,
        idempotencyKey: key,
        requestHash,
        items: { create: doItems },
      },
      include: { items: true },
    });

    const releaseRemaining = new Map(delivery.items.map((item) =>
      [item.productId, qty(item.quantityDelivered)],
    ));
    for (const reservation of so.reservations) {
      if (reservation.warehouseId !== input.warehouseId) continue;
      const deliveredItem = delivery.items.find(
        (i) => i.productId === reservation.productId,
      );
      if (!deliveredItem) continue;
      const cap = releaseRemaining.get(reservation.productId) ?? qty(0);
      const released = qty(reservation.quantity).lt(cap)
        ? qty(reservation.quantity) : cap;
      releaseRemaining.set(reservation.productId, cap.minus(released));
      if (released.lte(0)) continue;
      await adjustReservation(tx, {
        companyId: input.companyId,
        warehouseId: reservation.warehouseId,
        productId: reservation.productId,
        delta: released.neg().toString(),
      });
      const left = qty(reservation.quantity).minus(released);
      if (left.lte(0)) {
        await tx.stockReservation.update({
          where: { id: reservation.id },
          data: { isActive: false, releasedAt: new Date(), quantity: "0" },
        });
      } else {
        await tx.stockReservation.update({
          where: { id: reservation.id },
          data: { quantity: toPrismaDecimal(left) },
        });
      }
    }

    let cogsTotal = money(0);
<<<<<<< HEAD
    for (const item of [...delivery.items].sort((a, b) => a.productId.localeCompare(b.productId))) {
      const delivered = qty(item.quantityDelivered);
      const soItem = so.items.find((i) => i.productId === item.productId)!;
      const completesLine = qty(soItem.quantityDelivered).plus(delivered).eq(qty(soItem.quantity));
      let remaining = delivered;
      for (const reservation of so.reservations) {
        // A finished line needs no hold, even if it shipped from another warehouse.
        if (reservation.productId !== item.productId || (!completesLine && reservation.warehouseId !== input.warehouseId)) continue;
        const reserved = qty(reservation.quantity);
        const released = completesLine || reserved.lt(remaining) ? reserved : remaining;
        if (released.lte(0)) continue;
        if (!completesLine) remaining = remaining.minus(released);
        const left = reserved.minus(released);
        await adjustReservation(tx, {
          companyId: input.companyId, warehouseId: reservation.warehouseId,
          productId: item.productId, delta: released.neg().toString(),
        });
        await tx.stockReservation.update({
          where: { id: reservation.id },
          data: left.isZero() ? { isActive: false, releasedAt: new Date(), quantity: "0" }
            : { quantity: toPrismaDecimal(left) },
        });
      }
=======
    for (const item of delivery.items) {
      const balance = await tx.stockBalance.findUnique({
        where: {
          warehouseId_productId: {
            warehouseId: input.warehouseId,
            productId: item.productId,
          },
        },
      });
      const unitCost = money(balance?.averageCost ?? 0);
      cogsTotal = cogsTotal.plus(unitCost.mul(qty(item.quantityDelivered)).toDecimalPlaces(2));
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b

      const movement = await postStockMovement(tx, {
        companyId: input.companyId,
        warehouseId: input.warehouseId,
        productId: item.productId,
        type: "SALES_DELIVERY",
        quantity: delivered.toString(),
        referenceType: "DeliveryOrder",
        referenceId: delivery.id,
        referenceNumber: delivery.number,
        createdById: input.userId,
        idempotencyKey: `do:${delivery.id}:${item.id}`,
        allowNegative: so.company.allowNegativeStock,
      });
      cogsTotal = cogsTotal.plus(money(movement.totalCost));

      await tx.salesOrderItem.update({
        where: { id: soItem.id },
<<<<<<< HEAD
        data: { quantityDelivered: { increment: toPrismaDecimal(delivered) } },
      });
=======
        data: {
          quantityDelivered: toPrismaDecimal(
            qty(soItem.quantityDelivered).plus(qty(item.quantityDelivered)),
          ),
        },
      });

>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
    }

    const refreshed = await tx.salesOrderItem.findMany({
      where: { salesOrderId: so.id },
    });
    const allDelivered = refreshed.every((i) =>
      qty(i.quantityDelivered).gte(qty(i.quantity)),
    );
    const anyDelivered = refreshed.some((i) => qty(i.quantityDelivered).gt(0));
    await tx.salesOrder.update({
      where: { id: so.id },
      data: {
        status: allDelivered
          ? "DELIVERED"
          : anyDelivered
            ? "PARTIALLY_DELIVERED"
            : so.status,
      },
    });

    if (cogsTotal.toDecimalPlaces(2).gt(0)) await postFromRule(tx, {
      companyId: input.companyId,
      sourceEvent: "delivery_order.post",
      sourceDocType: "DeliveryOrder",
      sourceDocId: delivery.id,
      description: `DO ${delivery.number}`,
      amount: cogsTotal.toString(),
      idempotencyKey: `je:do:${delivery.id}`,
      postedById: input.userId,
    });

    await writeAudit({
      companyId: input.companyId,
      userId: input.userId,
      action: "delivery_order.post",
      entityType: "DeliveryOrder",
      entityId: delivery.id,
      entityNumber: delivery.number,
    });

    return delivery;
  }, { maxWait: 15000, timeout: 60000, isolationLevel: "Serializable" });
}

export async function issueInvoiceFromDelivery(input: {
  companyId: string;
  userId: string;
  deliveryOrderId: string;
  taxRate?: number | string;
  currency?: string;
  exchangeRate?: number | string;
  /** Split into N equal installments (1 = single invoice). */
  installments?: number;
  idempotencyKey?: string;
}) {
  const parts = Math.max(1, Math.min(12, Math.floor(input.installments ?? 1)));
  const currency = input.currency || "IDR";
  const exchangeRate = money(input.exchangeRate ?? 1);
  const requestHash = input.idempotencyKey ? createHash("sha256").update(JSON.stringify({
    deliveryOrderId: input.deliveryOrderId,
    taxRate: money(input.taxRate ?? 0).toString(),
    currency, exchangeRate: exchangeRate.toFixed(2), installments: parts,
  })).digest("hex") : undefined;

  return prisma.$transaction(async (tx) => {
<<<<<<< HEAD
    await tx.$queryRaw`SELECT id FROM "DeliveryOrder" WHERE id = ${input.deliveryOrderId} AND "companyId" = ${input.companyId} FOR NO KEY UPDATE`;
=======
    if (input.idempotencyKey) {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify(["inv", input.companyId, input.idempotencyKey])}, 0))::text`;
      const existing = await tx.salesInvoice.findUnique({
        where: { companyId_idempotencyKey: { companyId: input.companyId, idempotencyKey: input.idempotencyKey } },
      });
      if (existing) {
        if (existing.requestHash !== requestHash) throw conflict("Idempotensi: payload berbeda untuk key yang sama");
        const siblings = parts > 1
          ? await tx.salesInvoice.findMany({
              where: { companyId: input.companyId, salesOrderId: existing.salesOrderId, deliveryOrderId: existing.deliveryOrderId, installmentOf: parts },
              orderBy: { installmentNo: "asc" },
            })
          : [existing];
        return parts === 1 ? existing : siblings;
      }
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify(["inv-delivery", input.companyId, input.deliveryOrderId])}, 0))::text`;
    }
    await tx.$queryRaw`SELECT id FROM "SalesOrder" WHERE "companyId" = ${input.companyId} AND id = (SELECT "salesOrderId" FROM "DeliveryOrder" WHERE id = ${input.deliveryOrderId} AND "companyId" = ${input.companyId}) FOR UPDATE`;
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
    const delivery = await tx.deliveryOrder.findFirst({
      where: { id: input.deliveryOrderId, companyId: input.companyId },
      include: {
        items: true,
        salesOrder: { include: { items: true, customer: true } },
      },
    });
    if (!delivery) throw notFound("Delivery tidak ditemukan");
    if (delivery.status !== "POSTED") throw conflict("Delivery belum diposting");
    if (await tx.salesInvoice.findFirst({
      where: { companyId: input.companyId, deliveryOrderId: delivery.id, status: { notIn: ["VOID", "CANCELLED"] } },
    })) throw conflict("Delivery sudah diterbitkan invoice");

    const existingInvoice = await tx.salesInvoice.findFirst({ where: { companyId: input.companyId, deliveryOrderId: delivery.id } });
    if (existingInvoice) throw conflict("Delivery sudah difakturkan");

    const taxRate = money(input.taxRate ?? 0);
    if (new Set(delivery.items.map((i) => i.productId)).size !== delivery.items.length || new Set(delivery.salesOrder.items.map((i) => i.productId)).size !== delivery.salesOrder.items.length) throw validationError("Produk duplikat");
    const lines = delivery.items.map((item) => {
      const soItem = delivery.salesOrder.items.find(
        (i) => i.productId === item.productId,
      );
<<<<<<< HEAD
=======
      if (!soItem) throw conflict("Produk tidak ada di SO");
      if (qty(soItem.quantityInvoiced).plus(qty(item.quantityDelivered)).gt(qty(soItem.quantityDelivered))) throw conflict("Invoice melebihi pengiriman");
      const unitPrice = money(soItem.unitPrice);
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
      const quantity = qty(item.quantityDelivered);
      const discount = money(soItem?.discountAmount ?? 0);
      const unitPrice = money(soItem?.unitPrice ?? 0).minus(
        discount.isZero() ? 0 : discount.div(qty(soItem!.quantity)),
      );
      const lineSub = money(quantity.mul(unitPrice));
      const taxAmount = lineSub.mul(taxRate).div(100);
      return {
        productId: item.productId,
        description: soItem?.description || item.productId,
        quantity: toPrismaDecimal(quantity),
        unitPrice: toPrismaMoney(unitPrice),
        taxAmount: toPrismaMoney(taxAmount),
        total: toPrismaMoney(lineSub.plus(taxAmount)),
      };
    });

    const subtotal = sumMoney(lines.map((l) => money(l.total).minus(money(l.taxAmount))));
    const taxAmount = sumMoney(lines.map((l) => l.taxAmount));
    const total = subtotal.plus(taxAmount);

    await assertCustomerCreditLimit(
      input.companyId,
      delivery.customerId,
      total,
    );

    if (exchangeRate.lte(0)) throw validationError("Kurs harus > 0");

    const invoices = [];
    for (let i = 0; i < parts; i++) {
      const isLast = i === parts - 1;
      const share = isLast
        ? total.minus(total.div(parts).toDecimalPlaces(2).mul(parts - 1))
        : total.div(parts).toDecimalPlaces(2);
      const shareSub = isLast
        ? subtotal.minus(subtotal.div(parts).toDecimalPlaces(2).mul(parts - 1))
        : subtotal.div(parts).toDecimalPlaces(2);
      const shareTax = share.minus(shareSub);

      const number = await nextDocumentNumber(tx, input.companyId, "INV");
      const dueDate = new Date();
      dueDate.setUTCDate(
        dueDate.getUTCDate() +
          (delivery.salesOrder.paymentTermDays || 30) * (i + 1),
      );

      const invLines =
        parts === 1
          ? lines
          : [
              {
                productId: null as string | null,
                description: `Cicilan ${i + 1}/${parts} dari DO ${delivery.number}`,
                quantity: toPrismaDecimal(qty(1)),
                unitPrice: toPrismaMoney(shareSub),
                taxAmount: toPrismaMoney(shareTax),
                total: toPrismaMoney(share),
              },
            ];

      const invoice = await tx.salesInvoice.create({
        data: {
          companyId: input.companyId,
          customerId: delivery.customerId,
          salesOrderId: delivery.salesOrderId,
          deliveryOrderId: delivery.id,
          number,
          status: "ISSUED",
          dueDate,
          paymentTermDays: delivery.salesOrder.paymentTermDays,
          currency,
          exchangeRate: toPrismaMoney(exchangeRate),
          subtotal: toPrismaMoney(shareSub),
          taxAmount: toPrismaMoney(shareTax),
          total: toPrismaMoney(share),
          balance: toPrismaMoney(share),
          installmentOf: parts > 1 ? parts : null,
          installmentNo: parts > 1 ? i + 1 : null,
          idempotencyKey: i === 0 ? input.idempotencyKey : undefined,
          requestHash: i === 0 ? requestHash : undefined,
          issuedAt: new Date(),
          items: { create: invLines },
        },
        include: { items: true },
      });

      await postFromRule(tx, {
        companyId: input.companyId,
        sourceEvent: "sales_invoice.issue",
        sourceDocType: "SalesInvoice",
        sourceDocId: invoice.id,
        description: `INV ${invoice.number}`,
        amount: shareSub.toString(),
        taxAmount: shareTax.toString(),
        idempotencyKey: `je:inv:${invoice.id}`,
        postedById: input.userId,
      });

      invoices.push(invoice);
    }

    if (parts === 1) {
      for (const item of invoices[0].items) {
        if (!item.productId) continue;
        const soItem = delivery.salesOrder.items.find(
          (i) => i.productId === item.productId,
        );
        if (!soItem) continue;
        await tx.salesOrderItem.update({
          where: { id: soItem.id },
          data: {
            quantityInvoiced: { increment: toPrismaDecimal(qty(item.quantity)) },
          },
        });
      }
    } else {
      for (const soItem of delivery.salesOrder.items) {
        const delivered = delivery.items.find(
          (d) => d.productId === soItem.productId,
        );
        if (!delivered) continue;
        await tx.salesOrderItem.update({
          where: { id: soItem.id },
          data: {
            quantityInvoiced: { increment: toPrismaDecimal(qty(delivered.quantityDelivered)) },
          },
        });
      }
    }

    return parts === 1 ? invoices[0] : invoices;
  }, { isolationLevel: input.idempotencyKey ? "ReadCommitted" : "Serializable" });
}

export async function postCustomerPayment(input: {
  companyId: string;
  userId: string;
  customerId: string;
  amount: number | string;
  method?: string;
  reference?: string;
  idempotencyKey?: string;
  allocations: Array<{ invoiceId: string; amount: number | string }>;
}) {
<<<<<<< HEAD
  const amount = money(input.amount).toDecimalPlaces(2);
  if (!amount.isFinite() || amount.lte(0)) throw validationError("Jumlah pembayaran harus > 0");
  const allocations = input.allocations.map((a) => ({ ...a, amount: money(a.amount).toDecimalPlaces(2) }));
  if (allocations.some((a) => !a.amount.isFinite() || a.amount.lte(0))) throw validationError("Alokasi pembayaran harus > 0");
  const allocTotal = sumMoney(allocations.map((a) => a.amount));
=======
  const amount = money(input.amount);
  if (amount.lte(0)) throw validationError("Jumlah pembayaran harus > 0");
  if (input.allocations.some((a) => money(a.amount).lte(0))) throw validationError("Alokasi harus > 0");
  if (new Set(input.allocations.map((a) => a.invoiceId)).size !== input.allocations.length) throw validationError("Alokasi duplikat");
  const allocTotal = sumMoney(input.allocations.map((a) => a.amount));
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
  if (!allocTotal.equals(amount)) {
    throw validationError("Total alokasi harus sama dengan jumlah pembayaran");
  }

  const requestHash = input.idempotencyKey ? createHash("sha256").update(JSON.stringify({
    partnerId: input.customerId, amount: amount.toFixed(2),
    method: input.method ?? "BANK_TRANSFER", reference: input.reference ?? null,
    allocations: input.allocations.map((a) => [a.invoiceId, money(a.amount).toFixed(2)])
      .sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0),
  })).digest("hex") : undefined;

  return prisma.$transaction(async (tx) => {
<<<<<<< HEAD
    // Match credit notes' invoice lock. Acquire all rows before creating allocation FKs.
    for (const invoiceId of [...new Set(allocations.map((a) => a.invoiceId))].sort()) {
      await tx.$queryRaw`SELECT id FROM "SalesInvoice" WHERE id = ${invoiceId} AND "companyId" = ${input.companyId} FOR NO KEY UPDATE`;
=======
    if (input.idempotencyKey) {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify(["cp", input.companyId, input.idempotencyKey])}, 0))::text`;
      const existing = await tx.customerPayment.findUnique({
        where: { companyId_idempotencyKey: { companyId: input.companyId, idempotencyKey: input.idempotencyKey } },
      });
      if (existing) {
        if (existing.requestHash !== requestHash) throw conflict("Idempotensi: payload berbeda untuk key yang sama");
        return existing;
      }
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
    }
    const number = await nextDocumentNumber(tx, input.companyId, "CP");
    const payment = await tx.customerPayment.create({
      data: {
        companyId: input.companyId,
        customerId: input.customerId,
        number,
        status: "POSTED",
        method: input.method ?? "BANK_TRANSFER",
        amount: toPrismaMoney(amount),
        reference: input.reference,
        idempotencyKey: input.idempotencyKey || undefined,
        requestHash,
        postedAt: new Date(),
        createdById: input.userId,
        allocations: {
          create: allocations.map((a) => ({
            invoiceId: a.invoiceId,
            amount: toPrismaMoney(money(a.amount)),
          })),
        },
      },
    });

    for (const a of allocations) {
      const invoice = await tx.salesInvoice.findFirst({
        where: { id: a.invoiceId, companyId: input.companyId },
      });
      if (!invoice) throw notFound("Invoice tidak ditemukan");
<<<<<<< HEAD
      if (invoice.customerId !== input.customerId || !["ISSUED", "OPEN", "PARTIALLY_PAID", "OVERDUE"].includes(invoice.status)) {
        throw conflict("Invoice tidak dapat menerima pembayaran");
      }
=======
      if (invoice.customerId !== input.customerId) throw conflict("Pelanggan invoice tidak sesuai");
      if (!["ISSUED", "OPEN", "OVERDUE", "PARTIALLY_PAID"].includes(invoice.status)) throw conflict("Invoice tidak bisa dibayar");
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
      const pay = money(a.amount);
      if (!pay.isFinite() || pay.lte(0)) throw validationError("Alokasi pembayaran harus > 0");
      if (pay.gt(money(invoice.balance))) {
        throw conflict("Alokasi melebihi saldo invoice");
      }
      const amountPaid = money(invoice.amountPaid).plus(pay);
      const balance = money(invoice.balance).minus(pay);
      await tx.salesInvoice.update({
        where: { id: invoice.id },
        data: {
          amountPaid: toPrismaMoney(amountPaid),
          balance: toPrismaMoney(balance),
          status: balance.lte(0) ? "PAID" : "PARTIALLY_PAID",
        },
      });
    }

    await postFromRule(tx, {
      companyId: input.companyId,
      sourceEvent: "customer_payment.post",
      sourceDocType: "CustomerPayment",
      sourceDocId: payment.id,
      description: `CP ${payment.number}`,
      amount: amount.toString(),
      idempotencyKey: `je:cp:${payment.id}`,
      postedById: input.userId,
    });

    return payment;
  }, { isolationLevel: "ReadCommitted" });
}
