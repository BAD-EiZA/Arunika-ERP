import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { nextDocumentNumber } from "@/lib/document-number";
import { conflict, notFound, validationError } from "@/lib/errors";
import { Decimal, money, sumMoney, toPrismaDecimal, toPrismaMoney } from "@/lib/money";
import { postJournal } from "@/server/services/accounting";
import { postStockMovement } from "@/server/services/inventory";

function amount(value: unknown, scale: number, label: string) {
  if (typeof value !== "number" && (typeof value !== "string" || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value.trim()))) {
    throw validationError(`${label} tidak valid`);
  }
  const parsed = new Decimal(typeof value === "string" ? value.trim() : value);
  const rounded = parsed.toDecimalPlaces(scale);
  if (!parsed.isFinite() || parsed.lt(0) || rounded.gte(`1e${18 - scale}`)) {
    throw validationError(`${label} tidak valid`);
  }
  return rounded;
}

function requireId(value: unknown, label: string) {
  if (typeof value !== "string" || !value.trim()) throw validationError(`${label} tidak valid`);
}

async function lockSession(tx: Prisma.TransactionClient, companyId: string, sessionId: string) {
  await tx.$queryRaw`SELECT id FROM "PosSession" WHERE id = ${sessionId} AND "companyId" = ${companyId} FOR NO KEY UPDATE`;
}

export async function openPosSession(input: {
  companyId: string;
  warehouseId?: string;
  branchId?: string;
  cashierName?: string;
  openingCash?: string | number;
}) {
  const openingCash = amount(input.openingCash === undefined ? 0 : input.openingCash, 2, "Kas awal");
  if (input.warehouseId !== undefined) requireId(input.warehouseId, "Gudang");
  if (input.branchId !== undefined) requireId(input.branchId, "Cabang");
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${`arunika:pos:open:${input.companyId}`}, 0))`;
    const open = await tx.posSession.findFirst({ where: { companyId: input.companyId, status: "OPEN" } });
    if (open) throw conflict("Masih ada sesi POS terbuka");
    if (input.branchId && !await tx.branch.findFirst({ where: { id: input.branchId, companyId: input.companyId, isActive: true } })) {
      throw validationError("Cabang tidak ditemukan atau tidak aktif");
    }
    if (input.warehouseId && !await tx.warehouse.findFirst({
      where: { id: input.warehouseId, companyId: input.companyId, isActive: true, branchId: input.branchId },
    })) throw validationError("Gudang tidak valid untuk sesi ini");

    return tx.posSession.create({ data: { companyId: input.companyId, warehouseId: input.warehouseId,
      branchId: input.branchId, cashierName: input.cashierName, openingCash: toPrismaMoney(openingCash), status: "OPEN" } });
  });
}

export async function closePosSession(companyId: string, sessionId: string, closingCash?: string | number) {
  requireId(sessionId, "Sesi POS");
  const counted = amount(closingCash === undefined ? 0 : closingCash, 2, "Kas akhir");
  return prisma.$transaction(async (tx) => {
    await lockSession(tx, companyId, sessionId);
    const session = await tx.posSession.findFirst({ where: { id: sessionId, companyId } });
    if (!session) throw notFound("Sesi POS tidak ditemukan");
    if (session.status !== "OPEN") throw conflict("Sesi sudah ditutup");
    return tx.posSession.update({ where: { id: sessionId }, data: {
      status: "CLOSED", closedAt: new Date(), closingCash: toPrismaMoney(counted),
    } });
  });
}

function lineSignature(lines: Array<{ productId: string; quantity: { toString(): string }; unitPrice: { toString(): string } }>) {
  return lines.map(({ productId, quantity, unitPrice }) => JSON.stringify([
    productId, new Decimal(quantity.toString()).toString(), new Decimal(unitPrice.toString()).toString(),
  ])).sort().join("\n");
}

export async function createPosOrder(input: {
  companyId: string;
  userId: string;
  sessionId: string;
  warehouseId: string;
  paymentMethod?: string;
  paidAmount?: string | number;
  requestId: unknown;
  items: Array<{ productId: string; quantity: string | number; unitPrice: string | number }>;
}) {
  if (typeof input.requestId !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input.requestId)) {
    throw validationError("ID permintaan POS tidak valid");
  }
  // Use the existing primary key as the receipt. Scope keys to the authenticated cashier and tenant.
  const orderId = `pos_${createHash("sha256").update(JSON.stringify([
    input.companyId, input.userId, input.requestId.toLowerCase(),
  ])).digest("hex")}`;
  requireId(input.sessionId, "Sesi POS");
  requireId(input.warehouseId, "Gudang");
  if (!Array.isArray(input.items) || !input.items.length) throw validationError("Minimal 1 item POS");
  const paymentMethod = input.paymentMethod === undefined ? "CASH" : input.paymentMethod;
  if (paymentMethod !== "CASH" && paymentMethod !== "TRANSFER" && paymentMethod !== "CARD") {
    throw validationError("Metode pembayaran POS tidak valid");
  }
  const lines = input.items.map((item) => {
    requireId(item?.productId, "Produk");
    const quantity = amount(item.quantity, 4, "Kuantitas");
    if (quantity.isZero()) throw validationError("Kuantitas harus lebih dari 0");
    const price = amount(item.unitPrice, 4, "Harga");
    return {
      productId: item.productId, quantity: toPrismaDecimal(quantity), unitPrice: toPrismaDecimal(price),
      total: toPrismaMoney(quantity.mul(price)),
    };
  });
  const total = amount(sumMoney(lines.map((l) => l.total)).toString(), 2, "Total POS");
  if (total.isZero()) throw validationError("Total POS harus lebih dari 0");
  const paid = input.paidAmount === undefined ? total : amount(input.paidAmount, 2, "Pembayaran");
  if (paid.lt(total) || (paymentMethod !== "CASH" && !paid.eq(total))) {
    throw validationError("Jumlah pembayaran POS tidak sesuai total");
  }

  return prisma.$transaction(async (tx) => {
<<<<<<< HEAD
    // Serialize by request, not session. ReadCommitted lets a waiter see the winner's commit.
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${orderId}, 0))`;
    const previous = await tx.posOrder.findFirst({
      where: { id: orderId, companyId: input.companyId, createdById: input.userId },
      include: { items: true },
    });
    if (previous) {
      if (previous.sessionId !== input.sessionId || previous.warehouseId !== input.warehouseId ||
          previous.paymentMethod !== paymentMethod || !paid.eq(previous.paidAmount.toString()) ||
          lineSignature(previous.items) !== lineSignature(lines)) {
        throw conflict("ID permintaan POS sudah digunakan untuk checkout berbeda");
      }
      return previous;
    }
    await lockSession(tx, input.companyId, input.sessionId);
    const session = await tx.posSession.findFirst({
      where: { id: input.sessionId, companyId: input.companyId, status: "OPEN" },
    });
    if (!session) throw notFound("Sesi POS terbuka tidak ditemukan");
    if (session.warehouseId && session.warehouseId !== input.warehouseId) throw validationError("Gudang tidak sesuai sesi POS");
    if (session.branchId && !await tx.warehouse.findFirst({ where: {
      id: input.warehouseId, companyId: input.companyId, branchId: session.branchId, isActive: true,
    } })) throw validationError("Gudang tidak sesuai cabang sesi POS");

=======
    const company = await tx.company.findUnique({ where: { id: input.companyId } });
    if (!company) throw notFound("Perusahaan tidak ditemukan");
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
    const number = await nextDocumentNumber(tx, input.companyId, "POS");
    const totalValue = toPrismaMoney(total);
    const order = await tx.posOrder.create({
      data: { id: orderId, companyId: input.companyId, sessionId: input.sessionId, number, status: "POSTED",
        subtotal: totalValue, total: totalValue, paidAmount: toPrismaMoney(paid), paymentMethod,
        warehouseId: input.warehouseId, createdById: input.userId, items: { create: lines } },
      include: { items: true },
    });

<<<<<<< HEAD
    let cogs = money(0);
    for (const item of [...order.items].sort((a, b) => a.productId.localeCompare(b.productId))) {
      const movement = await postStockMovement(tx, {
        companyId: input.companyId, warehouseId: input.warehouseId, productId: item.productId,
        type: "SALES_DELIVERY", quantity: item.quantity.toString(), referenceType: "PosOrder",
        referenceId: order.id, referenceNumber: order.number, createdById: input.userId,
        idempotencyKey: `pos:${order.id}:${item.id}`,
=======
    const key = newIdempotencyKey("pos");
    for (const item of order.items) {
      await postStockMovement(tx, {
        companyId: input.companyId,
        warehouseId: input.warehouseId,
        productId: item.productId,
        type: "SALES_DELIVERY",
        quantity: item.quantity.toString(),
        unitCost: item.unitPrice.toString(),
        referenceType: "PosOrder",
        referenceId: order.id,
        referenceNumber: order.number,
        createdById: input.userId,
        idempotencyKey: `${key}:${item.productId}`,
        allowNegative: company.allowNegativeStock,
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
      });
      cogs = cogs.plus(movement.totalCost.toString());
    }
    cogs = amount(cogs.toString(), 2, "Biaya stok POS");
    // ponytail: Generic bank GL for recorded card/transfer; no processor clearing or settlement feed.
    await postJournal(tx, {
      companyId: input.companyId, sourceModule: "pos", sourceDocType: "PosOrder", sourceDocId: order.id,
      description: `POS ${order.number}`, idempotencyKey: `je:pos:${order.id}`, postedById: input.userId,
      lines: [
        { accountCode: paymentMethod === "CASH" ? "1100" : "1110", debit: totalValue },
        { accountCode: "4100", credit: totalValue },
        ...(cogs.gt(0) ? [{ accountCode: "5100", debit: toPrismaMoney(cogs) }, { accountCode: "1130", credit: toPrismaMoney(cogs) }] : []),
      ],
    });
    return order;
  }, { isolationLevel: "ReadCommitted", maxWait: 15000, timeout: 60000 });
}
