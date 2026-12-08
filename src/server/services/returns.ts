import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { nextDocumentNumber } from "@/lib/document-number";
import { conflict, notFound, validationError } from "@/lib/errors";
<<<<<<< HEAD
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
=======
import { money, qty, sumMoney, toPrismaDecimal, toPrismaMoney } from "@/lib/money";
import { postStockMovement, assertWarehouseOwnership } from "./inventory";
import { postJournal } from "./accounting";
import { assertApprovalRole } from "./approvals";
import type { Prisma } from "@/generated/prisma/client";

type Tx = Prisma.TransactionClient;
type Line = { productId: string; quantity: string | number; sourceItemId?: string; sourceReceiptItemId?: string };
type Base = { companyId: string; userId: string; warehouseId?: string; reason?: string; idempotencyKey?: string; items: Line[] };
function validate(input: Base, source: "sourceItemId" | "sourceReceiptItemId") {
  if (!input.items.length) throw validationError("Minimal 1 item");
  if (new Set(input.items.map(i => i.productId)).size !== input.items.length) throw validationError("Produk duplikat");
  if (input.items.some(i => !qty(i.quantity).isFinite() || qty(i.quantity).lte(0) || qty(i.quantity).decimalPlaces() > 4)) throw validationError("Kuantitas harus > 0 dan maksimal 4 desimal");
  if (!input.warehouseId || !input.idempotencyKey?.trim() || input.items.some(i => !i[source])) throw validationError("Sumber item, gudang dan idempotencyKey wajib");
  if (new Set(input.items.map(i => i[source])).size !== input.items.length) throw validationError("Sumber item duplikat");
}
async function lock(tx: Tx, key: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
}
function hash(input: unknown) { return createHash("sha256").update(JSON.stringify(input)).digest("hex"); }
function share(total: unknown, quantity: unknown, returned: unknown) {
  return money(total as string).mul(qty(returned as string)).div(qty(quantity as string)).toDecimalPlaces(2);
}

export async function createSalesReturn(input: Base & { customerId: string; salesInvoiceId?: string; items: (Line & { unitPrice?: string | number })[] }) {
  validate(input, "sourceItemId");
  if (!input.salesInvoiceId) throw validationError("Sales invoice wajib");
  return prisma.$transaction(async tx => {
    await lock(tx, `return:create:sales:${input.companyId}:${input.idempotencyKey}`);
    const requestHash = hash({ ...input, items: input.items.map(i => ({ productId: i.productId, quantity: toPrismaDecimal(qty(i.quantity)), sourceItemId: i.sourceItemId })) });
    const existing = await tx.salesReturn.findUnique({ where: { companyId_idempotencyKey: { companyId: input.companyId, idempotencyKey: input.idempotencyKey! } }, include: { items: true } });
    if (existing) { if (existing.requestHash !== requestHash) throw conflict("Idempotency key digunakan untuk request berbeda"); return existing; }
    await assertWarehouseOwnership(tx, { companyId: input.companyId, warehouseId: input.warehouseId! });
    const invoice = await tx.salesInvoice.findFirst({ where: { id: input.salesInvoiceId, companyId: input.companyId, customerId: input.customerId, status: { in: ["ISSUED", "PARTIALLY_PAID", "PAID", "OVERDUE"] } }, include: { items: true, deliveryOrder: true } });
    if (!invoice || !invoice.deliveryOrder || invoice.deliveryOrder.status !== "POSTED") throw validationError("Invoice dan delivery posted dari pelanggan wajib");
    const origin = await tx.warehouse.findFirst({ where: { id: invoice.deliveryOrder.warehouseId, companyId: input.companyId } });
    if (!origin) throw validationError("Gudang sumber delivery tidak valid");
    const quarantine = await tx.warehouse.findFirst({ where: { id: input.warehouseId, companyId: input.companyId, isActive: true, type: { in: ["RETURN", "DAMAGED"] }, branchId: origin.branchId } });
    if (!quarantine) throw validationError("Gudang karantina satu cabang dengan delivery wajib");
    const lines = [];
    for (const item of input.items) {
      const source = invoice.items.find(i => i.id === item.sourceItemId && i.productId === item.productId);
      if (!source) throw validationError("Item bukan milik invoice");
      await lock(tx, `return:sales:${source.id}`);
      const prior = await tx.salesReturnItem.findMany({ where: { sourceItemId: source.id, salesReturn: { companyId: input.companyId, status: { notIn: ["CANCELLED", "VOID", "REJECTED"] } } } });
      if (qty(item.quantity).plus(sumMoney(prior.map(i => i.quantity))).gt(qty(source.quantity))) throw conflict("Qty return melebihi invoice");
      const movements = await tx.stockMovement.findMany({ where: { companyId: input.companyId, referenceType: "DeliveryOrder", referenceId: invoice.deliveryOrderId!, productId: item.productId, type: "SALES_DELIVERY" } });
      if (movements.length !== 1 || qty(movements[0].quantity).lt(qty(source.quantity))) throw conflict("Biaya historis delivery tidak ambigu");
      await lock(tx, `return:sales:movement:${movements[0].id}`);
      const movementPrior = await tx.salesReturnItem.findMany({ where: { sourceMovementId: movements[0].id, salesReturn: { companyId: input.companyId, status: { notIn: ["CANCELLED", "VOID", "REJECTED"] } } } });
      if (qty(item.quantity).plus(sumMoney(movementPrior.map(i => i.quantity))).gt(qty(movements[0].quantity))) throw conflict("Qty return melebihi delivery");
      lines.push({ productId: item.productId, sourceItemId: source.id, sourceMovementId: movements[0].id, historicalUnitCost: movements[0].unitCost, quantity: toPrismaDecimal(qty(item.quantity)), unitPrice: source.unitPrice, total: toPrismaMoney(share(money(source.total).minus(money(source.taxAmount)), source.quantity, item.quantity)), taxAmount: toPrismaMoney(share(source.taxAmount, source.quantity, item.quantity)) });
    }
    const subtotal = sumMoney(lines.map(l => l.total));
    const taxAmount = sumMoney(lines.map(l => l.taxAmount));
    return tx.salesReturn.create({ data: { companyId: input.companyId, number: await nextDocumentNumber(tx, input.companyId, "SR"), customerId: input.customerId, salesInvoiceId: invoice.id, warehouseId: input.warehouseId, idempotencyKey: input.idempotencyKey, requestHash, status: "DRAFT", reason: input.reason, subtotal: toPrismaMoney(subtotal), taxAmount: toPrismaMoney(taxAmount), total: toPrismaMoney(subtotal.plus(taxAmount)), createdById: input.userId, items: { create: lines } }, include: { items: true } });
  }, { isolationLevel: "Serializable" });
}

export async function createPurchaseReturn(input: Base & { supplierId: string; purchaseOrderId?: string; items: (Line & { unitCost?: string | number; sourceReceiptItemId?: string })[] }) {
  validate(input, "sourceReceiptItemId");
  return prisma.$transaction(async tx => {
    await lock(tx, `return:create:purchase:${input.companyId}:${input.idempotencyKey}`);
    const requestHash = hash({ ...input, items: input.items.map(i => ({ productId: i.productId, quantity: toPrismaDecimal(qty(i.quantity)), sourceReceiptItemId: i.sourceReceiptItemId })) });
    const existing = await tx.purchaseReturn.findUnique({ where: { companyId_idempotencyKey: { companyId: input.companyId, idempotencyKey: input.idempotencyKey! } }, include: { items: true } });
    if (existing) { if (existing.requestHash !== requestHash) throw conflict("Idempotency key digunakan untuk request berbeda"); return existing; }
    await assertWarehouseOwnership(tx, { companyId: input.companyId, warehouseId: input.warehouseId! });
    const lines = [];
    let poId: string | undefined;
    for (const item of input.items) {
      await lock(tx, `return:purchase:${item.sourceReceiptItemId}`);
      const receiptItem = await tx.goodsReceiptItem.findUnique({ where: { id: item.sourceReceiptItemId! }, include: { goodsReceipt: true } });
      const receipt = receiptItem?.goodsReceipt;
      if (!receiptItem || !receipt || receipt.companyId !== input.companyId || receipt.supplierId !== input.supplierId || receipt.warehouseId !== input.warehouseId || receipt.status !== "POSTED" || receiptItem.productId !== item.productId) throw validationError("Receipt posted milik pemasok/gudang wajib");
      if (poId && poId !== receipt.purchaseOrderId) throw validationError("Satu PO per return");
      poId = receipt.purchaseOrderId;
      if (input.purchaseOrderId && input.purchaseOrderId !== poId) throw validationError("PO tidak sesuai receipt");
      const prior = await tx.purchaseReturnItem.findMany({ where: { sourceReceiptItemId: receiptItem.id, purchaseReturn: { companyId: input.companyId, status: { notIn: ["CANCELLED", "VOID", "REJECTED"] } } } });
      if (qty(item.quantity).plus(sumMoney(prior.map(i => i.quantity))).gt(qty(receiptItem.quantityReceived))) throw conflict("Qty return melebihi receipt");
      const movements = await tx.stockMovement.findMany({ where: { companyId: input.companyId, referenceType: "GoodsReceipt", referenceId: receipt.id, productId: item.productId, type: "PURCHASE_RECEIPT" } });
      if (movements.length !== 1 || qty(movements[0].quantity).lt(qty(receiptItem.quantityReceived))) throw conflict("Biaya historis receipt tidak ambigu");
      const bills = await tx.supplierBillItem.findMany({ where: { productId: item.productId, bill: { companyId: input.companyId, supplierId: input.supplierId, purchaseOrderId: poId, status: { not: "DRAFT" } } } });
      if (bills.length !== 1 || qty(bills[0].quantity).lt(qty(receiptItem.quantityReceived))) throw conflict("Bill item harus tidak ambigu untuk koreksi AP/pajak");
      lines.push({ productId: item.productId, sourceReceiptItemId: receiptItem.id, sourceMovementId: movements[0].id, sourceBillItemId: bills[0].id, historicalUnitCost: movements[0].unitCost, quantity: toPrismaDecimal(qty(item.quantity)), unitCost: movements[0].unitCost, total: toPrismaMoney(share(money(bills[0].total).minus(money(bills[0].taxAmount)), bills[0].quantity, item.quantity)), taxAmount: toPrismaMoney(share(bills[0].taxAmount, bills[0].quantity, item.quantity)) });
    }
    const subtotal = sumMoney(lines.map(l => l.total));
    const taxAmount = sumMoney(lines.map(l => l.taxAmount));
    return tx.purchaseReturn.create({ data: { companyId: input.companyId, number: await nextDocumentNumber(tx, input.companyId, "PRN"), supplierId: input.supplierId, purchaseOrderId: poId, warehouseId: input.warehouseId, idempotencyKey: input.idempotencyKey, requestHash, status: "DRAFT", reason: input.reason, subtotal: toPrismaMoney(subtotal), total: toPrismaMoney(subtotal.plus(taxAmount)), createdById: input.userId, items: { create: lines } }, include: { items: true } });
  }, { isolationLevel: "Serializable" });
}

export async function approveReturn(input: { companyId: string; userId: string; id: string; kind: "sales" | "purchase"; inspectionNotes: string; disposition?: "QUARANTINE" | "REJECTED" }) {
  if (!input.inspectionNotes?.trim()) throw validationError("Catatan inspeksi wajib");
  return prisma.$transaction(async tx => {
    await lock(tx, `return:${input.kind}:${input.id}`);
    if (input.kind === "sales") {
      const doc = await tx.salesReturn.findFirst({ where: { id: input.id, companyId: input.companyId } });
      if (!doc) throw notFound("Sales return tidak ditemukan");
      if (doc.status !== "DRAFT") throw conflict("Return harus DRAFT");
      return tx.salesReturn.update({ where: { id: doc.id }, data: { status: input.disposition === "REJECTED" ? "REJECTED" : "APPROVED", inspectionNotes: input.inspectionNotes, disposition: input.disposition ?? "QUARANTINE", inspectedAt: new Date(), approvedAt: new Date(), approvedById: input.userId } });
    }
    const doc = await tx.purchaseReturn.findFirst({ where: { id: input.id, companyId: input.companyId } });
    if (!doc) throw notFound("Purchase return tidak ditemukan");
    if (doc.status !== "DRAFT") throw conflict("Return harus DRAFT");
    return tx.purchaseReturn.update({ where: { id: doc.id }, data: { status: "APPROVED", inspectionNotes: input.inspectionNotes, inspectedAt: new Date(), approvedAt: new Date(), approvedById: input.userId } });
  }, { isolationLevel: "Serializable" });
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
}

export async function postSalesReturn(input: { companyId: string; userId: string; id: string; warehouseId: string }) {
  return prisma.$transaction(async tx => {
    await lock(tx, `return:sales:${input.id}`);
    const doc = await tx.salesReturn.findFirst({ where: { id: input.id, companyId: input.companyId }, include: { items: true } });
    if (!doc) throw notFound("Sales return tidak ditemukan");
<<<<<<< HEAD
    if (doc.status !== "APPROVED") {
      throw conflict("Return harus disetujui sebelum diposting");
=======
    if (doc.status === "POSTED") return doc;
    if (doc.warehouseId !== input.warehouseId) throw validationError("Gudang harus sesuai return");
    if (doc.status !== "APPROVED" || !doc.approvedById || !doc.inspectedAt || doc.disposition !== "QUARANTINE") throw conflict("Inspeksi dan approval wajib");
    await assertWarehouseOwnership(tx, { companyId: input.companyId, warehouseId: input.warehouseId });
    let cost = money(0);
    for (const item of doc.items) {
      if (!item.sourceItemId || !item.sourceMovementId || !item.historicalUnitCost) throw conflict("Sumber biaya historis tidak tersedia");
      const movement = await tx.stockMovement.findFirst({ where: { id: item.sourceMovementId, companyId: input.companyId, productId: item.productId, type: "SALES_DELIVERY" } });
      if (!movement || !money(movement.unitCost).eq(money(item.historicalUnitCost))) throw conflict("Biaya historis berubah");
      cost = cost.plus(qty(item.quantity).mul(money(movement.unitCost)).toDecimalPlaces(2));
      await postStockMovement(tx, { companyId: input.companyId, warehouseId: input.warehouseId, productId: item.productId, type: "SALES_RETURN", quantity: item.quantity.toString(), unitCost: movement.unitCost.toString(), referenceType: "SalesReturn", referenceId: doc.id, referenceNumber: doc.number, idempotencyKey: `return:sales:${item.id}`, createdById: input.userId });
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
    }
    // Quarantine quantities remain reserved until release or disposal.
    for (const item of doc.items) {
      await tx.stockBalance.update({ where: { warehouseId_productId: { warehouseId: input.warehouseId, productId: item.productId } }, data: { quantityReserved: { increment: item.quantity } } });
    }
    if (cost.gt(0)) await postJournal(tx, { companyId: input.companyId, sourceModule: "returns", sourceDocType: "SalesReturn", sourceDocId: doc.id, description: `Quarantine ${doc.number}`, idempotencyKey: `je:return:sales:${doc.id}`, postedById: input.userId, lines: [{ accountCode: "1130", debit: toPrismaMoney(cost) }, { accountCode: "5100", credit: toPrismaMoney(cost) }] });
    return tx.salesReturn.update({ where: { id: doc.id }, data: { status: "POSTED", receivedAt: new Date(), postedAt: new Date() }, include: { items: true } });
  }, { isolationLevel: "Serializable" });
}

<<<<<<< HEAD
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
=======
export async function postPurchaseReturn(input: { companyId: string; userId: string; id: string; warehouseId: string }) {
  return prisma.$transaction(async tx => {
    await lock(tx, `return:purchase:${input.id}`);
    const doc = await tx.purchaseReturn.findFirst({ where: { id: input.id, companyId: input.companyId }, include: { items: true } });
    if (!doc) throw notFound("Purchase return tidak ditemukan");
    if (doc.status === "POSTED") return doc;
    if (doc.warehouseId !== input.warehouseId) throw validationError("Gudang harus sesuai return");
    if (doc.status !== "APPROVED" || !doc.approvedById || !doc.inspectedAt) throw conflict("Inspeksi dan approval wajib");
    await assertWarehouseOwnership(tx, { companyId: input.companyId, warehouseId: input.warehouseId });
    let cost = money(0);
    for (const item of doc.items) {
      if (!item.sourceReceiptItemId || !item.sourceMovementId || !item.historicalUnitCost) throw conflict("Sumber biaya historis tidak tersedia");
      const movement = await tx.stockMovement.findFirst({ where: { id: item.sourceMovementId, companyId: input.companyId, productId: item.productId, type: "PURCHASE_RECEIPT" } });
      if (!movement || !money(movement.unitCost).eq(money(item.historicalUnitCost))) throw conflict("Biaya historis berubah");
      cost = cost.plus(qty(item.quantity).mul(money(movement.unitCost)).toDecimalPlaces(2));
      await postStockMovement(tx, { companyId: input.companyId, warehouseId: input.warehouseId, productId: item.productId, type: "PURCHASE_RETURN", quantity: item.quantity.toString(), unitCost: movement.unitCost.toString(), referenceType: "PurchaseReturn", referenceId: doc.id, referenceNumber: doc.number, idempotencyKey: `return:purchase:${item.id}`, createdById: input.userId });
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
    }
    if (cost.gt(0)) await postJournal(tx, { companyId: input.companyId, sourceModule: "returns", sourceDocType: "PurchaseReturn", sourceDocId: doc.id, description: `Return stock ${doc.number}`, idempotencyKey: `je:return:purchase:${doc.id}`, postedById: input.userId, lines: [{ accountCode: "2110", debit: toPrismaMoney(cost) }, { accountCode: "1130", credit: toPrismaMoney(cost) }] });
    return tx.purchaseReturn.update({ where: { id: doc.id }, data: { status: "POSTED", postedAt: new Date(), releasedAt: new Date() }, include: { items: true } });
  }, { isolationLevel: "Serializable" });
}

type ReturnAction = { companyId: string; userId: string; id: string };
async function postedReturn(tx: Tx, input: ReturnAction) {
  await lock(tx, `return:sales:${input.id}`);
  const doc = await tx.salesReturn.findFirst({ where: { id: input.id, companyId: input.companyId }, include: { items: true } });
  if (!doc) throw notFound("Return tidak ditemukan");
  if (doc.status !== "POSTED" || !doc.approvedById || !doc.inspectedAt || !doc.items.length) throw conflict("Return posted dengan inspeksi approved wajib");
  return doc;
}

<<<<<<< HEAD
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
=======
export async function releaseSalesReturn(input: ReturnAction & { targetWarehouseId: string; inspectionNotes?: string }) {
  return prisma.$transaction(async tx => {
    const doc = await postedReturn(tx, input);
    if (doc.releasedAt && doc.disposition === "RELEASE_TO_STOCK") return doc;
    if (doc.disposition !== "QUARANTINE" || doc.disposedAt || !doc.warehouseId) throw conflict("Return bukan karantina");
    if (!input.inspectionNotes?.trim()) throw validationError("Catatan inspeksi release wajib");
    if (doc.items.some(i => i.historicalUnitCost == null)) throw conflict("Biaya historis wajib");
    const source = await assertWarehouseOwnership(tx, { companyId: input.companyId, warehouseId: doc.warehouseId });
    const target = await assertWarehouseOwnership(tx, { companyId: input.companyId, warehouseId: input.targetWarehouseId });
    if (!["RETURN", "DAMAGED"].includes(source.type) || target.type !== "MAIN" || source.id === target.id) throw validationError("Release harus dari karantina ke gudang utama");
    for (const item of doc.items) {
      const released = await tx.stockBalance.updateMany({ where: { companyId: input.companyId, warehouseId: doc.warehouseId, productId: item.productId, quantityReserved: { gte: item.quantity } }, data: { quantityReserved: { decrement: item.quantity } } });
      if (released.count !== 1) throw conflict("Reservasi karantina tidak cukup");
      for (const [warehouseId, type] of [[doc.warehouseId, "TRANSFER_OUT"], [target.id, "TRANSFER_IN"]] as const) await postStockMovement(tx, { companyId: input.companyId, warehouseId, productId: item.productId, type, quantity: item.quantity.toString(), unitCost: item.historicalUnitCost!.toString(), referenceType: "ReturnRelease", referenceId: doc.id, idempotencyKey: `return:release:${item.id}:${type}`, createdById: input.userId });
    }
    return tx.salesReturn.update({ where: { id: doc.id }, data: { disposition: "RELEASE_TO_STOCK", releasedAt: new Date(), inspectionNotes: input.inspectionNotes, approvedById: input.userId, approvedAt: new Date() } });
  }, { isolationLevel: "Serializable" });
}
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b

export async function disposeSalesReturn(input: ReturnAction & { approvedById?: string }) {
  return prisma.$transaction(async tx => {
    const doc = await postedReturn(tx, input);
    if (doc.disposedAt) return doc;
    if (doc.disposition !== "QUARANTINE" || !doc.warehouseId) throw conflict("Return bukan karantina");
    const warehouse = await assertWarehouseOwnership(tx, { companyId: input.companyId, warehouseId: doc.warehouseId });
    if (!["RETURN", "DAMAGED"].includes(warehouse.type)) throw validationError("Gudang karantina wajib");
    if (doc.items.some(i => i.historicalUnitCost == null)) throw conflict("Biaya historis wajib");
    const cost = sumMoney(doc.items.map(i => qty(i.quantity).mul(money(i.historicalUnitCost!)).toDecimalPlaces(2)));
    await assertApprovalRole({ companyId: input.companyId, userId: input.userId, docType: "ReturnDisposal", amount: cost.toString() });
    const account = await tx.account.findFirst({ where: { companyId: input.companyId, isActive: true, code: { startsWith: "520" }, type: { in: ["EXPENSE", "OTHER_EXPENSE"] } }, orderBy: { code: "asc" } });
    if (!account) throw conflict("Konfigurasi COA rugi 5200-family wajib");
    for (const item of doc.items) {
      const released = await tx.stockBalance.updateMany({ where: { companyId: input.companyId, warehouseId: doc.warehouseId, productId: item.productId, quantityReserved: { gte: item.quantity } }, data: { quantityReserved: { decrement: item.quantity } } });
      if (released.count !== 1) throw conflict("Reservasi karantina tidak cukup");
      await postStockMovement(tx, { companyId: input.companyId, warehouseId: doc.warehouseId, productId: item.productId, type: "ADJUSTMENT_OUT", quantity: item.quantity.toString(), unitCost: item.historicalUnitCost!.toString(), referenceType: "ReturnDisposal", referenceId: doc.id, idempotencyKey: `return:disposal:${item.id}`, createdById: input.userId });
    }
    if (cost.gt(0)) await postJournal(tx, { companyId: input.companyId, sourceModule: "returns", sourceDocType: "ReturnDisposal", sourceDocId: doc.id, idempotencyKey: `je:return:disposal:${doc.id}`, description: `Scrap ${doc.number}`, postedById: input.userId, lines: [{ accountCode: account.code, debit: cost.toString() }, { accountCode: "1130", credit: cost.toString() }] });
    return tx.salesReturn.update({ where: { id: doc.id }, data: { disposedAt: new Date(), disposition: "DISPOSED", approvedById: input.userId, approvedAt: new Date() } });
  }, { isolationLevel: "Serializable" });
}

<<<<<<< HEAD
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
=======
export async function approveReturnSettlement(input: ReturnAction & { amount: string | number }) {
  const amount = money(input.amount);
  if (!amount.isFinite() || amount.lte(0) || amount.decimalPlaces() > 2) throw validationError("Jumlah settlement tidak valid");
  return prisma.$transaction(async tx => {
    const doc = await postedReturn(tx, input);
    if (doc.settlementStatus !== "DRAFT") throw conflict("Settlement sudah diajukan/disetujui");
    const note = await tx.creditNote.findFirst({ where: { companyId: input.companyId, salesReturnId: doc.id, customerId: doc.customerId, status: "ISSUED" } });
    if (!note || amount.gt(money(note.total))) throw conflict("Settlement melebihi credit note sumber");
    await assertApprovalRole({ companyId: input.companyId, userId: input.userId, docType: "ReturnRefund", amount: amount.toString() });
    return tx.salesReturn.update({ where: { id: doc.id }, data: { settlementStatus: "APPROVED", settlementApprovedById: input.userId, settlementApprovedAt: new Date(), refundAmount: toPrismaMoney(amount) } });
  }, { isolationLevel: "Serializable" });
}

export async function refundSalesReturn(input: ReturnAction & { bankAccountId: string; amount: string | number }) {
  const amount = money(input.amount);
  if (!amount.isFinite() || amount.lte(0) || amount.decimalPlaces() > 2) throw validationError("Jumlah refund harus positif maksimal 2 desimal");
  return prisma.$transaction(async tx => {
    const doc = await postedReturn(tx, input);
    if (doc.replacementDeliveryId) throw conflict("Replacement sudah ada; refund tidak tersedia");
    if (doc.refundedAt) throw conflict("Refund sudah diposting");
    if (doc.settlementStatus !== "APPROVED" || !doc.settlementApprovedById || !doc.settlementApprovedAt) throw conflict("Refund wajib settlement APPROVED");
    if (!money(doc.refundAmount ?? 0).eq(amount)) throw conflict("Refund tidak sesuai settlement disetujui");
    const note = await tx.creditNote.findFirst({ where: { companyId: input.companyId, salesReturnId: doc.id, customerId: doc.customerId, status: "ISSUED" } });
    if (!note || amount.gt(money(note.total))) throw conflict("Refund melebihi credit note sumber");
    const invoice = await tx.salesInvoice.findFirst({ where: { id: doc.salesInvoiceId ?? "", companyId: input.companyId, customerId: doc.customerId } });
    if (!invoice || money(invoice.balance).gt(amount.neg())) throw conflict("Kredit pelanggan dari CN tidak cukup untuk refund");
    const bank = await tx.bankAccount.findFirst({ where: { id: input.bankAccountId, companyId: input.companyId, isActive: true } });
    if (!bank?.glAccountId) throw conflict("Akun bank aktif dengan GL wajib");
    const gl = await tx.account.findFirst({ where: { id: bank.glAccountId, companyId: input.companyId, isActive: true } });
    if (!gl) throw conflict("GL bank tidak aktif");
    await postJournal(tx, { companyId: input.companyId, sourceModule: "returns", sourceDocType: "ReturnRefund", sourceDocId: doc.id, description: `Refund ${doc.number}`, idempotencyKey: `je:return:refund:${doc.id}`, postedById: input.userId, lines: [{ accountCode: "1120", debit: amount.toString() }, { accountCode: gl.code, credit: amount.toString() }] });
    await tx.salesInvoice.update({ where: { id: invoice.id }, data: { balance: { increment: toPrismaMoney(amount) } } });
    return tx.salesReturn.update({ where: { id: doc.id }, data: { refundedAt: new Date(), refundAmount: toPrismaMoney(amount) } });
  }, { isolationLevel: "Serializable" });
}

export async function replaceSalesReturn(input: ReturnAction & { targetWarehouseId: string; idempotencyKey?: string }) {
  const requestHash = hash({ companyId: input.companyId, id: input.id, targetWarehouseId: input.targetWarehouseId });
  return prisma.$transaction(async tx => {
    const doc = await postedReturn(tx, input);
    if (!input.targetWarehouseId?.trim() || !input.idempotencyKey?.trim() || input.idempotencyKey.length > 200) throw validationError("Gudang dan idempotencyKey replacement wajib; DeliveryOrder.salesOrderId wajib; replacement tidak boleh memakai fulfillment SO sumber");
    await lock(tx, `return:replacement:${input.companyId}:${input.idempotencyKey}`);
    const existing = await tx.returnReplacement.findUnique({ where: { companyId_idempotencyKey: { companyId: input.companyId, idempotencyKey: input.idempotencyKey! } }, include: { items: true } });
    if (existing) {
      if (existing.requestHash !== requestHash || existing.status !== "POSTED") throw conflict("Idempotency replacement berbeda atau belum posted");
      return existing;
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
    }
    if (doc.replacementDeliveryId || await tx.returnReplacement.findUnique({ where: { salesReturnId: doc.id } })) throw conflict("Replacement sudah ada");
    if (doc.refundedAt || doc.settlementStatus !== "DRAFT" || await tx.creditNote.findFirst({ where: { companyId: input.companyId, salesReturnId: doc.id, status: { notIn: ["CANCELLED", "VOID", "REJECTED"] } } })) throw conflict("Settlement/CN/refund tidak boleh digabung replacement");
    const source = await tx.warehouse.findFirst({ where: { id: doc.warehouseId ?? "", companyId: input.companyId } });
    const target = await tx.warehouse.findFirst({ where: { id: input.targetWarehouseId, companyId: input.companyId, isActive: true, type: "MAIN" } });
    if (!source || !target || !target.isActive || target.type !== "MAIN" || source.branchId !== target.branchId || !["RETURN", "DAMAGED"].includes(source.type)) throw validationError("Gudang replacement utama aktif satu cabang wajib");
    const now = new Date();
    const rules = await tx.postingRule.findMany({ where: { companyId: input.companyId, sourceEvent: "return_replacement.post", isActive: true }, include: { versions: { where: { effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: now } }] } } } });
    if (rules.length !== 1 || rules[0].versions.length !== 1) throw conflict("Posting rule replacement aktif tidak ambigu wajib");
    const version = rules[0].versions[0];
    const config = version.config as { lines?: { side?: string; accountCode?: string }[] } | null;
    const lines = config?.lines;
    if (!config || Object.keys(config).length !== 1 || !Array.isArray(lines) || lines.length !== 2 || lines.some(l => !l || Object.keys(l).sort().join() !== "accountCode,side" || typeof l.accountCode !== "string" || !l.accountCode.trim()) || lines.filter(l => l.side === "DEBIT").length !== 1 || lines.filter(l => l.side === "CREDIT").length !== 1) throw conflict("Konfigurasi posting replacement tidak valid");
    const debit = lines.find(l => l.side === "DEBIT")!.accountCode!;
    const credit = lines.find(l => l.side === "CREDIT")!.accountCode!;
    const accounts = await tx.account.findMany({ where: { companyId: input.companyId, isActive: true, code: { in: [debit, credit] } } });
    if (debit === credit || accounts.length !== 2 || !accounts.some(a => a.code === debit && a.isActive && a.type === "COGS") || !accounts.some(a => a.code === credit && a.isActive && a.type === "ASSET")) throw conflict("COA replacement COGS/inventory tidak valid");
    const invoice = await tx.salesInvoice.findFirst({ where: { id: doc.salesInvoiceId ?? "", companyId: input.companyId, customerId: doc.customerId } });
    if (!invoice?.deliveryOrderId) throw conflict("Invoice delivery sumber wajib");
    const items = [];
    for (const item of [...doc.items].sort((a, b) => a.productId.localeCompare(b.productId))) {
      if (!item.sourceItemId || !item.sourceMovementId || !qty(item.quantity).isFinite() || qty(item.quantity).lte(0)) throw conflict("Sumber kuantitas replacement wajib");
      await lock(tx, `return:sales:${item.sourceItemId}`);
      await lock(tx, `return:sales:movement:${item.sourceMovementId}`);
      const original = await tx.salesInvoiceItem.findFirst({ where: { id: item.sourceItemId, invoiceId: doc.salesInvoiceId!, productId: item.productId } });
      const movement = await tx.stockMovement.findFirst({ where: { id: item.sourceMovementId, companyId: input.companyId, productId: item.productId, type: "SALES_DELIVERY", referenceType: "DeliveryOrder", referenceId: invoice.deliveryOrderId } });
      for (const [field, ceiling] of [["sourceItemId", original?.quantity], ["sourceMovementId", movement?.quantity]] as const) {
        const prior = await tx.salesReturnItem.findMany({ where: { [field]: item[field], salesReturn: { companyId: input.companyId, status: { notIn: ["CANCELLED", "VOID", "REJECTED"] } } } });
        if (ceiling == null || qty(item.quantity).gt(qty(ceiling)) || sumMoney(prior.map(i => i.quantity)).gt(qty(ceiling))) throw conflict("Qty replacement melebihi sumber");
      }
      await lock(tx, `${target.id}:${item.productId}`);
      const balance = await tx.stockBalance.findUnique({ where: { warehouseId_productId: { warehouseId: target.id, productId: item.productId } } });
      if (!balance || qty(balance.quantityOnHand).minus(qty(balance.quantityReserved)).lt(qty(item.quantity)) || !money(balance.averageCost).isFinite() || money(balance.averageCost).lt(0)) throw conflict("Stok/valuasi replacement tidak cukup atau tidak valid");
      items.push({ sourceReturnItemId: item.id, productId: item.productId, quantity: toPrismaDecimal(qty(item.quantity)), unitCost: toPrismaMoney(money(balance.averageCost)) });
    }
    const replacement = await tx.returnReplacement.create({ data: { companyId: input.companyId, salesReturnId: doc.id, warehouseId: target.id, number: await nextDocumentNumber(tx, input.companyId, "RPL"), idempotencyKey: input.idempotencyKey!, requestHash, status: "DRAFT", postingRuleVersionId: version.id, createdById: input.userId, items: { create: items } }, include: { items: true } });
    let cost = money(0);
    for (const item of replacement.items) {
      const movement = await postStockMovement(tx, { companyId: input.companyId, warehouseId: target.id, productId: item.productId, type: "SALES_DELIVERY", quantity: item.quantity.toString(), unitCost: item.unitCost.toString(), referenceType: "ReturnReplacement", referenceId: replacement.id, referenceNumber: replacement.number, idempotencyKey: `return:replacement:${item.id}`, createdById: input.userId });
      cost = cost.plus(money(movement.totalCost).toDecimalPlaces(2));
    }
    if (cost.gt(0)) await postJournal(tx, { companyId: input.companyId, sourceModule: "returns", sourceDocType: "ReturnReplacement", sourceDocId: replacement.id, description: `Replacement ${replacement.number}`, idempotencyKey: `je:return:replacement:${replacement.id}`, postedById: input.userId, lines: [{ accountCode: debit, debit: toPrismaMoney(cost) }, { accountCode: credit, credit: toPrismaMoney(cost) }] });
    await tx.salesReturn.update({ where: { id: doc.id }, data: { settlementStatus: "REPLACED" } });
    return tx.returnReplacement.update({ where: { id: replacement.id }, data: { status: "POSTED", postedAt: new Date() }, include: { items: true } });
  }, { isolationLevel: "Serializable" });
}

export async function createClaim(input: { companyId: string; claimType: string; partnerName?: string; amount: string | number; reason?: string; ownerId?: string; dueAt?: Date; evidenceFileId?: string; salesReturnId?: string }) {
  if (!money(input.amount).isFinite() || money(input.amount).lte(0) || !input.ownerId || !input.dueAt || !Number.isFinite(input.dueAt.getTime())) throw validationError("Jumlah positif, owner dan SLA due wajib");
  return prisma.$transaction(async tx => {
    if (input.evidenceFileId && !await tx.fileAsset.findFirst({ where: { id: input.evidenceFileId, companyId: input.companyId, status: "READY", deletedAt: null } })) throw validationError("Evidence FileAsset tidak valid");
    if (!await tx.membership.findFirst({ where: { companyId: input.companyId, userId: input.ownerId, status: "ACTIVE" } })) throw validationError("Owner bukan anggota aktif");
    if (input.salesReturnId && !await tx.salesReturn.findFirst({ where: { id: input.salesReturnId, companyId: input.companyId } })) throw validationError("Return claim tidak valid");
    return tx.claim.create({ data: { ...input, amount: toPrismaMoney(money(input.amount)), number: await nextDocumentNumber(tx, input.companyId, "CLM"), status: "DRAFT" } });
  });
}

<<<<<<< HEAD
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
=======
export async function advanceClaim(input: { companyId: string; userId: string; id: string; status: "IN_PROGRESS" | "RESOLVED"; resolution?: string }) {
  return prisma.$transaction(async tx => {
    await lock(tx, `claim:${input.id}`);
    const doc = await tx.claim.findFirst({ where: { id: input.id, companyId: input.companyId } });
    if (!doc) throw notFound("Claim tidak ditemukan");
    if (doc.status !== (input.status === "IN_PROGRESS" ? "DRAFT" : "IN_PROGRESS")) throw conflict("Transisi claim tidak valid");
    if (input.status === "RESOLVED" && (!input.resolution?.trim() || doc.ownerId === input.userId)) throw conflict("Resolution dan approver berbeda dari owner wajib");
    return tx.claim.update({ where: { id: doc.id }, data: { status: input.status, ...(input.status === "RESOLVED" ? { resolution: input.resolution, approvedById: input.userId, approvedAt: new Date() } : {}) } });
  }, { isolationLevel: "Serializable" });
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
}
