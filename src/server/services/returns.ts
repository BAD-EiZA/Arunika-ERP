import { prisma } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { nextDocumentNumber } from "@/lib/document-number";
import { conflict, notFound, validationError } from "@/lib/errors";
import {
  Decimal, lineTotal, money, qty, sumMoney, toPrismaDecimal, toPrismaMoney,
} from "@/lib/money";
import { postStockMovement } from "@/server/services/inventory";

async function validateSalesReturn(tx: Prisma.TransactionClient, input: {
  companyId: string; customerId: string; salesInvoiceId?: string | null; id?: string;
  items: Array<{ productId: string; quantity: { toString(): string } }>;
}) {
  if (!input.items.length || input.items.some((i) => !qty(i.quantity.toString()).isFinite() || qty(i.quantity.toString()).lte(0))) {
    throw validationError("Quantity harus lebih dari 0");
  }
  if (!input.salesInvoiceId) return null;
  // Serialize all returns for this invoice before reading existing quantities.
  await tx.$queryRaw`SELECT id FROM "SalesInvoice" WHERE id = ${input.salesInvoiceId} AND "companyId" = ${input.companyId} AND "customerId" = ${input.customerId} FOR NO KEY UPDATE`;
  const invoice = await tx.salesInvoice.findFirst({
    where: { id: input.salesInvoiceId, companyId: input.companyId, customerId: input.customerId },
    include: { items: true, deliveryOrder: { include: { items: true } } },
  });
  if (!invoice || !["ISSUED", "OPEN", "PARTIALLY_PAID", "PAID", "OVERDUE"].includes(invoice.status)) throw validationError("Invoice tidak valid untuk customer ini");
  const isInstallment = invoice.installmentOf != null
    ? invoice.installmentOf > 1
    : invoice.items.length > 0 && invoice.items.every(
      (item) => !item.productId || /cicilan/i.test(item.description),
    );
  let salesInvoiceId: Prisma.SalesReturnWhereInput["salesInvoiceId"] = input.salesInvoiceId;
  if (isInstallment) {
    if (!invoice.deliveryOrderId || !invoice.deliveryOrder) {
      throw validationError("Delivery invoice cicilan tidak ditemukan");
    }
    // Sibling invoices share one physical delivery and return allowance.
    await tx.$queryRaw`SELECT id FROM "DeliveryOrder" WHERE id = ${invoice.deliveryOrderId} AND "companyId" = ${input.companyId} FOR NO KEY UPDATE`;
    const siblings = await tx.salesInvoice.findMany({
      where: { companyId: input.companyId, deliveryOrderId: invoice.deliveryOrderId },
      select: { id: true },
    });
    salesInvoiceId = { in: siblings.map((i) => i.id) };
  }
  const items = isInstallment && invoice.deliveryOrder
    ? invoice.deliveryOrder.items.map((i) => ({ productId: i.productId, quantity: i.quantityDelivered }))
    : invoice.items;
  const available = new Map<string, Decimal>();
  for (const item of items) {
    if (item.productId) available.set(item.productId, (available.get(item.productId) ?? new Decimal(0)).plus(item.quantity.toString()));
  }
  const prior = await tx.salesReturn.findMany({
    where: { companyId: input.companyId, salesInvoiceId,
      ...(input.id ? { id: { not: input.id } } : {}),
      status: { notIn: ["CANCELLED", "REJECTED", "VOID"] } },
    include: { items: true },
  });
  for (const item of [...prior.flatMap((r) => r.items), ...input.items]) {
    available.set(item.productId, (available.get(item.productId) ?? new Decimal(0)).minus(item.quantity.toString()));
  }
  for (const item of input.items) {
    if (!available.has(item.productId) || available.get(item.productId)!.lt(0)) throw validationError(`Qty retur ${item.productId} melebihi qty invoice`);
  }
  return invoice;
}

export async function createSalesReturn(input: {
  companyId: string;
  userId: string;
  customerId: string;
  warehouseId?: string;
  salesInvoiceId?: string;
  reason?: string;
  items: Array<{
    productId: string;
    quantity: string | number;
    unitPrice: string | number;
  }>;
}) {
  if (!input.items.length) throw validationError("Minimal 1 item");
  if (input.items.some((i) => !qty(i.quantity).isFinite() || qty(i.quantity).toDecimalPlaces(4).lte(0))) throw validationError("Quantity harus lebih dari 0");
  const lines = input.items.map((i) => ({
    productId: i.productId,
    quantity: toPrismaDecimal(qty(i.quantity)),
    unitPrice: toPrismaMoney(money(i.unitPrice)),
    total: toPrismaMoney(lineTotal(i.quantity, i.unitPrice)),
  }));
  const subtotal = sumMoney(lines.map((l) => l.total));

  return prisma.$transaction(async (tx) => {
    await validateSalesReturn(tx, { ...input, items: lines });
    const number = await nextDocumentNumber(tx, input.companyId, "SR");
    return tx.salesReturn.create({
      data: {
        companyId: input.companyId,
        number,
        customerId: input.customerId,
        warehouseId: input.warehouseId,
        salesInvoiceId: input.salesInvoiceId,
        status: "DRAFT",
        reason: input.reason,
        subtotal: toPrismaMoney(subtotal),
        total: toPrismaMoney(subtotal),
        createdById: input.userId,
        items: { create: lines },
      },
      include: { items: true },
    });
  });
}

export async function postSalesReturn(input: {
  companyId: string;
  userId: string;
  id: string;
  warehouseId: string;
}) {
  return prisma.$transaction(async (tx) => {
    const doc = await tx.salesReturn.findFirst({
      where: { id: input.id, companyId: input.companyId },
      include: { items: true },
    });
    if (!doc) throw notFound("Sales return tidak ditemukan");
    if (doc.status !== "APPROVED") {
      throw conflict("Return harus disetujui sebelum diposting");
    }

    const invoice = await validateSalesReturn(tx, { ...doc, companyId: input.companyId });
    const claim = await tx.salesReturn.updateMany({
      where: { id: doc.id, companyId: input.companyId, status: "APPROVED" },
      data: { status: "POSTED" },
    });
    if (claim.count !== 1) throw conflict("Return sudah diposting atau status berubah");

    for (const item of [...doc.items].sort((a, b) => a.productId.localeCompare(b.productId))) {
      let unitCost: Decimal;
      if (invoice) {
        if (!invoice.deliveryOrderId) throw validationError("Sumber biaya historis delivery tidak ditemukan");
        const movements = await tx.stockMovement.findMany({
          where: { companyId: input.companyId, productId: item.productId, type: "SALES_DELIVERY",
            referenceType: "DeliveryOrder", referenceId: invoice.deliveryOrderId },
        });
        let quantity = new Decimal(0);
        let value = new Decimal(0);
        for (const movement of movements) {
          const weight = new Decimal(movement.quantity.toString()).abs();
          const cost = new Decimal(movement.unitCost.toString());
          if (!weight.isFinite() || weight.lte(0) || !cost.isFinite() || cost.lt(0)) {
            throw validationError("Biaya historis delivery tidak valid");
          }
          quantity = quantity.plus(weight);
          value = value.plus(weight.mul(cost));
        }
        if (quantity.isZero()) throw validationError("Sumber biaya historis delivery tidak ditemukan");
        unitCost = value.div(quantity);
      } else {
        const balance = await tx.stockBalance.findFirst({
          where: { companyId: input.companyId, warehouseId: input.warehouseId, productId: item.productId },
        });
        const product = balance ? null : await tx.product.findFirst({
          where: { id: item.productId, companyId: input.companyId },
        });
        if (!balance && !product) throw validationError("Produk tidak ditemukan");
        unitCost = new Decimal((balance?.averageCost ?? product!.purchasePrice).toString());
      }
      if (!unitCost.isFinite() || unitCost.lt(0)) throw validationError("Biaya retur tidak valid");
      await postStockMovement(tx, {
        companyId: input.companyId,
        warehouseId: input.warehouseId,
        productId: item.productId,
        type: "SALES_RETURN",
        quantity: item.quantity.toString(),
        unitCost: unitCost.toString(),
        idempotencyKey: `sr:${doc.id}:${item.id}`,
        referenceType: "SalesReturn",
        referenceId: doc.id,
        referenceNumber: doc.number,
        createdById: input.userId,
        allowNegative: true,
      });
    }

    return tx.salesReturn.update({
      where: { id: doc.id },
      data: {
        status: "POSTED",
        postedAt: new Date(),
        warehouseId: input.warehouseId,
      },
    });
  });
}

export async function createPurchaseReturn(input: {
  companyId: string;
  userId: string;
  supplierId: string;
  warehouseId?: string;
  reason?: string;
  items: Array<{
    productId: string;
    quantity: string | number;
    unitCost: string | number;
  }>;
}) {
  if (!input.items.length) throw validationError("Minimal 1 item");
  if (input.items.some((i) => !qty(i.quantity).isFinite() || qty(i.quantity).toDecimalPlaces(4).lte(0))) throw validationError("Quantity harus lebih dari 0");
  const lines = input.items.map((i) => ({
    productId: i.productId,
    quantity: toPrismaDecimal(qty(i.quantity)),
    unitCost: toPrismaMoney(money(i.unitCost)),
    total: toPrismaMoney(qty(i.quantity).mul(money(i.unitCost))),
  }));
  const subtotal = sumMoney(lines.map((l) => l.total));

  return prisma.$transaction(async (tx) => {
    const number = await nextDocumentNumber(tx, input.companyId, "PRN");
    return tx.purchaseReturn.create({
      data: {
        companyId: input.companyId,
        number,
        supplierId: input.supplierId,
        warehouseId: input.warehouseId,
        status: "DRAFT",
        reason: input.reason,
        subtotal: toPrismaMoney(subtotal),
        total: toPrismaMoney(subtotal),
        createdById: input.userId,
        items: { create: lines },
      },
      include: { items: true },
    });
  });
}

export async function postPurchaseReturn(input: {
  companyId: string;
  userId: string;
  id: string;
  warehouseId: string;
}) {
  return prisma.$transaction(async (tx) => {
    const doc = await tx.purchaseReturn.findFirst({
      where: { id: input.id, companyId: input.companyId },
      include: { items: true },
    });
    if (!doc) throw notFound("Purchase return tidak ditemukan");
    if (doc.status !== "APPROVED") throw conflict("Return harus disetujui sebelum diposting");

    const claim = await tx.purchaseReturn.updateMany({
      where: { id: doc.id, companyId: input.companyId, status: "APPROVED" },
      data: { status: "POSTED" },
    });
    if (claim.count !== 1) throw conflict("Return sudah diposting atau status berubah");
    for (const item of [...doc.items].sort((a, b) => a.productId.localeCompare(b.productId))) {
      await postStockMovement(tx, {
        companyId: input.companyId,
        warehouseId: input.warehouseId,
        productId: item.productId,
        type: "PURCHASE_RETURN",
        quantity: item.quantity.toString(),
        unitCost: item.unitCost.toString(),
        referenceType: "PurchaseReturn",
        referenceId: doc.id,
        referenceNumber: doc.number,
        createdById: input.userId,
        idempotencyKey: `prn:${doc.id}:${item.id}`,
      });
    }

    return tx.purchaseReturn.update({
      where: { id: doc.id },
      data: {
        status: "POSTED",
        postedAt: new Date(),
        warehouseId: input.warehouseId,
      },
    });
  });
}

export async function approveSalesReturn(input: { companyId: string; id: string }) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "SalesReturn" WHERE id = ${input.id} AND "companyId" = ${input.companyId} FOR NO KEY UPDATE`;
    const doc = await tx.salesReturn.findFirst({ where: { id: input.id, companyId: input.companyId } });
    if (!doc) throw notFound("Sales return tidak ditemukan");
    if (doc.status !== "DRAFT") throw conflict("Sales return harus DRAFT untuk disetujui");
    return tx.salesReturn.update({ where: { id: doc.id }, data: { status: "APPROVED" } });
  });
}

export async function approvePurchaseReturn(input: { companyId: string; id: string }) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "PurchaseReturn" WHERE id = ${input.id} AND "companyId" = ${input.companyId} FOR NO KEY UPDATE`;
    const doc = await tx.purchaseReturn.findFirst({ where: { id: input.id, companyId: input.companyId } });
    if (!doc) throw notFound("Purchase return tidak ditemukan");
    if (doc.status !== "DRAFT") throw conflict("Purchase return harus DRAFT untuk disetujui");
    return tx.purchaseReturn.update({ where: { id: doc.id }, data: { status: "APPROVED" } });
  });
}

export async function createClaim(input: {
  companyId: string;
  claimType: string;
  partnerName?: string;
  amount: string | number;
  reason?: string;
}) {
  return prisma.$transaction(async (tx) => {
    const number = await nextDocumentNumber(tx, input.companyId, "CLM");
    return tx.claim.create({
      data: {
        companyId: input.companyId,
        number,
        claimType: input.claimType,
        partnerName: input.partnerName,
        amount: toPrismaMoney(money(input.amount)),
        reason: input.reason,
        status: "OPEN",
      },
    });
  });
}
