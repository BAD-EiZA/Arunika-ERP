import type { Prisma, StockMovementType } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
<<<<<<< HEAD
import { conflict, validationError } from "@/lib/errors";
import { money, qty, toPrismaDecimal } from "@/lib/money";

type Tx = Prisma.TransactionClient;

// The product exists even before the first balance. Lock before any balance read.
export async function lockStock(tx: Tx, companyId: string, productId: string) {
  await tx.$queryRaw`SELECT id FROM "Product" WHERE id = ${productId} AND "companyId" = ${companyId} FOR NO KEY UPDATE`;
=======
import { conflict, forbidden, validationError } from "@/lib/errors";
import { money, qty, toPrismaDecimal, toPrismaMoney } from "@/lib/money";

type Tx = Prisma.TransactionClient;

export type WarehouseAccess = { branchIds: string[]; warehouseIds: string[] };

export async function assertWarehouseOwnership(
  tx: Pick<Tx, "warehouse">,
  input: { companyId: string; warehouseId: string; access?: WarehouseAccess },
) {
  const warehouse = await tx.warehouse.findFirst({
    where: { id: input.warehouseId, companyId: input.companyId },
  });
  if (!warehouse) throw validationError("Gudang tidak ditemukan");
  if (input.access && (
    (input.access.branchIds.length > 0 && !input.access.branchIds.includes(warehouse.branchId)) ||
    (input.access.warehouseIds.length > 0 && !input.access.warehouseIds.includes(warehouse.id))
  )) throw forbidden("Gudang di luar akses Anda");
  return warehouse;
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
}

type PostMovementInput = {
  companyId: string;
  warehouseId: string;
  productId: string;
  type: StockMovementType;
  quantity: string | number;
  unitCost?: string | number;
  referenceType?: string;
  referenceId?: string;
  referenceNumber?: string;
  notes?: string;
  createdById?: string;
  idempotencyKey?: string;
  allowNegative?: boolean;
  access?: WarehouseAccess;
};

export async function postStockMovement(tx: Tx, input: PostMovementInput) {
<<<<<<< HEAD
  await lockStock(tx, input.companyId, input.productId);
=======
  await assertWarehouseOwnership(tx, input);
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
  if (input.idempotencyKey) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`movement:${input.companyId}:${input.idempotencyKey}`}, 0))`;
    const existing = await tx.stockMovement.findUnique({
      where: {
        companyId_idempotencyKey: {
          companyId: input.companyId,
          idempotencyKey: input.idempotencyKey,
        },
      },
    });
    if (existing) return existing;
  }

  const quantity = qty(input.quantity).toDecimalPlaces(4);
  if (!quantity.isFinite() || quantity.lte(0)) {
    throw validationError("Kuantitas mutasi harus lebih dari 0");
  }

  const product = await tx.product.findFirst({
    where: { id: input.productId, companyId: input.companyId },
  });
  if (!product) throw validationError("Produk tidak ditemukan");
  if (product.type !== "STOCK") {
    throw validationError("Hanya produk stok yang menghasilkan mutasi");
  }

<<<<<<< HEAD
  const warehouse = await tx.warehouse.findFirst({
    where: { id: input.warehouseId, companyId: input.companyId, isActive: true },
  });
  if (!warehouse) throw validationError("Gudang tidak ditemukan atau tidak aktif");
=======
  // Lock the pair even when its balance row does not exist yet.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${input.warehouseId}:${input.productId}`}, 0))`;
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b

  const isInbound = [
    "PURCHASE_RECEIPT",
    "TRANSFER_IN",
    "ADJUSTMENT_IN",
    "SALES_RETURN",
    "OPENING_BALANCE",
    "OPNAME_CORRECTION",
    "PRODUCTION_RECEIPT",
  ].includes(input.type);

  const signedQty = isInbound ? quantity : quantity.neg();

  let balance = await tx.stockBalance.findUnique({
    where: {
      warehouseId_productId: {
        warehouseId: input.warehouseId,
        productId: input.productId,
      },
    },
  });

  if (!balance) {
    balance = await tx.stockBalance.create({
      data: {
        companyId: input.companyId,
        warehouseId: input.warehouseId,
        productId: input.productId,
        quantityOnHand: "0",
        quantityReserved: "0",
        averageCost: "0",
      },
    });
  }

  if (balance.companyId !== input.companyId) throw conflict("Saldo stok tidak valid");
  const unitCost = money(input.unitCost ?? (isInbound || qty(balance.quantityOnHand).isZero()
    ? product.purchasePrice : balance.averageCost)).toDecimalPlaces(4);
  if (!unitCost.isFinite() || unitCost.lt(0)) throw validationError("Biaya stok tidak valid");
  const totalCost = unitCost.mul(quantity);
  const onHand = qty(balance.quantityOnHand);
  const nextOnHand = onHand.plus(signedQty);

<<<<<<< HEAD
  const reserved = qty(balance.quantityReserved);
  if (!isInbound && (nextOnHand.lt(reserved) && (reserved.gt(0) || !input.allowNegative))) {
=======
  // Reserved deliveries must release their reservation in this transaction first.
  if (!isInbound && nextOnHand.lt(qty(balance.quantityReserved)) && !input.allowNegative) {
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
    throw conflict(
      `Stok tidak mencukupi untuk produk ${product.sku} di gudang ini`,
    );
  }

  if (!isInbound) {
    const binTotal = await tx.stockBinBalance.aggregate({
      where: { companyId: input.companyId, warehouseId: input.warehouseId, productId: input.productId },
      _sum: { quantity: true },
    });
    const allocated = qty(binTotal._sum.quantity ?? 0);
    if (allocated.gt(0) && allocated.gt(nextOnHand)) {
      throw conflict("Stok gudang kurang dari alokasi bin; sesuaikan stok bin terlebih dahulu");
    }
  }

  let nextAvg = money(balance.averageCost);
  if (isInbound && nextOnHand.gt(0)) {
    const currentValue = onHand.mul(nextAvg);
    const inboundValue = quantity.mul(unitCost);
    nextAvg = currentValue.plus(inboundValue).div(nextOnHand);
  }

  await tx.stockBalance.update({
    where: { id: balance.id },
    data: {
      quantityOnHand: toPrismaDecimal(nextOnHand),
      averageCost: toPrismaDecimal(nextAvg),
    },
  });

  return tx.stockMovement.create({
    data: {
      companyId: input.companyId,
      warehouseId: input.warehouseId,
      productId: input.productId,
      type: input.type,
      quantity: toPrismaDecimal(quantity),
      unitCost: toPrismaDecimal(unitCost),
      totalCost: toPrismaDecimal(totalCost),
      referenceType: input.referenceType,
      referenceId: input.referenceId,
      referenceNumber: input.referenceNumber,
      notes: input.notes,
      createdById: input.createdById,
      idempotencyKey: input.idempotencyKey,
    },
  });
}

export async function adjustReservation(
  tx: Tx,
  input: {
    companyId: string;
    warehouseId: string;
    productId: string;
    delta: string | number;
    access?: WarehouseAccess;
  },
) {
<<<<<<< HEAD
  const delta = qty(input.delta).toDecimalPlaces(4);
  if (!delta.isFinite()) throw validationError("Reservasi tidak valid");
  if (delta.isZero()) return;
  await lockStock(tx, input.companyId, input.productId);
  const balance = await tx.stockBalance.findUnique({
    where: { warehouseId_productId: { warehouseId: input.warehouseId, productId: input.productId } },
=======
  await assertWarehouseOwnership(tx, input);
  const product = await tx.product.findFirst({
    where: { id: input.productId, companyId: input.companyId, type: "STOCK" },
  });
  if (!product) throw validationError("Produk tidak ditemukan");
  const delta = qty(input.delta);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${input.warehouseId}:${input.productId}`}, 0))`;
  let balance = await tx.stockBalance.findUnique({
    where: {
      warehouseId_productId: {
        warehouseId: input.warehouseId,
        productId: input.productId,
      },
    },
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
  });
  if (!balance || balance.companyId !== input.companyId) {
    throw conflict(delta.gt(0) ? "Stok tersedia tidak mencukupi" : "Reservasi tidak valid");
  }
  if (delta.gt(0)) {
    const warehouse = await tx.warehouse.findFirst({ where: { id: input.warehouseId, companyId: input.companyId, isActive: true } });
    if (!warehouse) throw validationError("Gudang tidak ditemukan atau tidak aktif");
  }
  const next = qty(balance.quantityReserved).plus(delta);
  if (next.lt(0)) throw conflict("Reservasi tidak valid");
<<<<<<< HEAD
  if (delta.gt(0) && next.gt(qty(balance.quantityOnHand))) throw conflict("Stok tersedia tidak mencukupi");
=======
  if (delta.gt(0) && qty(balance.quantityOnHand).minus(next).lt(0)) {
    throw conflict("Stok tidak mencukupi untuk reservasi");
  }
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
  await tx.stockBalance.update({
    where: { id: balance.id },
    data: { quantityReserved: toPrismaDecimal(next) },
  });
}

export async function getAvailableQty(
  companyId: string,
  warehouseId: string,
  productId: string,
) {
  const balance = await prisma.stockBalance.findFirst({
    where: { companyId, warehouseId, productId },
  });
  if (!balance) return qty(0);
  return qty(balance.quantityOnHand).minus(qty(balance.quantityReserved));
}

// ponytail: Caller owns transaction; document approval, snapshots, and bin reconciliation belong in a full workflow.
export async function transferStock(tx: Tx, input: {
  companyId: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  productId: string;
  quantity: string | number;
  referenceId: string;
  createdById?: string;
}) {
  const amount = qty(input.quantity);
  if (!input.referenceId.trim() || input.fromWarehouseId === input.toWarehouseId || amount.lte(0) || !amount.isFinite()) {
    throw validationError("Transfer tidak valid");
  }
  const warehouses = await tx.warehouse.findMany({
    where: { id: { in: [input.fromWarehouseId, input.toWarehouseId] }, companyId: input.companyId, isActive: true },
  });
  if (warehouses.length !== 2) throw validationError("Gudang tidak ditemukan");
  await lockStock(tx, input.companyId, input.productId);
  const outboundKey = `transfer:${input.referenceId}:out`;
  const inboundKey = `transfer:${input.referenceId}:in`;
  const [previousOut, previousIn] = await Promise.all([outboundKey, inboundKey].map((idempotencyKey) =>
    tx.stockMovement.findUnique({ where: { companyId_idempotencyKey: { companyId: input.companyId, idempotencyKey } } }),
  ));
  if (previousOut && previousIn) {
    if (previousOut.warehouseId !== input.fromWarehouseId || previousIn.warehouseId !== input.toWarehouseId || previousOut.productId !== input.productId || previousIn.productId !== input.productId || !qty(previousOut.quantity).eq(amount) || !qty(previousIn.quantity).eq(amount)) throw conflict("Referensi transfer sudah digunakan");
    return { outbound: previousOut, inbound: previousIn };
  }
  if (previousOut || previousIn) throw conflict("Transfer tidak lengkap");
  const balance = await tx.stockBalance.findFirst({
    where: { companyId: input.companyId, warehouseId: input.fromWarehouseId, productId: input.productId },
  });
  if (qty(balance?.quantityOnHand ?? 0).minus(qty(balance?.quantityReserved ?? 0)).lt(amount)) {
    throw conflict("Stok tersedia tidak mencukupi");
  }
  const common = {
    companyId: input.companyId,
    productId: input.productId,
    quantity: input.quantity,
    unitCost: balance?.averageCost?.toString() ?? 0,
    referenceType: "STOCK_TRANSFER",
    referenceId: input.referenceId,
    createdById: input.createdById,
  };
  const outbound = await postStockMovement(tx, {
    ...common, warehouseId: input.fromWarehouseId, type: "TRANSFER_OUT",
    idempotencyKey: `transfer:${input.referenceId}:out`,
  });
  const inbound = await postStockMovement(tx, {
    ...common, warehouseId: input.toWarehouseId, type: "TRANSFER_IN",
    idempotencyKey: `transfer:${input.referenceId}:in`,
  });
  return { outbound, inbound };
}

// ponytail: Count compares live balance; add a frozen snapshot and approval workflow before multi-user stocktake.
export async function postStocktake(tx: Tx, input: {
  companyId: string;
  warehouseId: string;
  productId: string;
  countedQty: string | number;
  referenceId: string;
  createdById?: string;
}) {
  const counted = qty(input.countedQty);
  if (!input.referenceId.trim() || counted.lt(0) || !counted.isFinite()) throw validationError("Opname tidak valid");
  await lockStock(tx, input.companyId, input.productId);
  const idempotencyKey = `opname:${input.referenceId}:${input.productId}`;
  const previous = await tx.stockMovement.findUnique({
    where: { companyId_idempotencyKey: { companyId: input.companyId, idempotencyKey } },
  });
  if (previous) {
    if (previous.warehouseId !== input.warehouseId || previous.productId !== input.productId || previous.referenceId !== input.referenceId) throw conflict("Referensi opname sudah digunakan");
    return previous;
  }
  const warehouse = await tx.warehouse.findFirst({
    where: { id: input.warehouseId, companyId: input.companyId, isActive: true },
  });
  if (!warehouse) throw validationError("Gudang tidak ditemukan");
  const balance = await tx.stockBalance.findFirst({
    where: { companyId: input.companyId, warehouseId: input.warehouseId, productId: input.productId },
  });
  const delta = counted.minus(qty(balance?.quantityOnHand ?? 0));
  if (delta.isZero()) return null;
  if (delta.lt(0) && counted.lt(qty(balance?.quantityReserved ?? 0))) {
    throw conflict("Stok hasil opname kurang dari reservasi");
  }
  return postStockMovement(tx, {
    companyId: input.companyId, warehouseId: input.warehouseId, productId: input.productId,
    type: delta.gt(0) ? "OPNAME_CORRECTION" : "ADJUSTMENT_OUT",
    quantity: delta.abs().toString(), unitCost: balance?.averageCost?.toString() ?? 0,
    referenceType: "STOCK_OPNAME", referenceId: input.referenceId,
    createdById: input.createdById, idempotencyKey,
  });
}

// ponytail: Caller uses a serializable transaction; approval actor/timestamp need schema fields.
export async function snapshotStocktake(tx: Tx, input: { companyId: string; opnameId: string }) {
  const doc = await tx.stockOpname.findFirst({ where: { id: input.opnameId, companyId: input.companyId, warehouse: { companyId: input.companyId } }, include: { items: true } });
  if (!doc || doc.status !== "DRAFT" || doc.items.length) throw conflict("Opname tidak dapat dimulai");
  const balances = await tx.stockBalance.findMany({ where: { companyId: input.companyId, warehouseId: doc.warehouseId, product: { companyId: input.companyId, type: "STOCK" } } });
  await tx.stockOpnameItem.createMany({ data: balances.map((b) => ({ opnameId: doc.id, productId: b.productId, systemQty: b.quantityOnHand })) });
  return tx.stockOpname.update({ where: { id: doc.id }, data: { status: "COUNTING" } });
}

export async function recordStocktakeCount(tx: Tx, input: { companyId: string; opnameId: string; itemId: string; countedQty: string | number }) {
  const counted = qty(input.countedQty);
  if (!counted.isFinite() || counted.lt(0)) throw validationError("Opname tidak valid");
  const item = await tx.stockOpnameItem.findFirst({ where: { id: input.itemId, opnameId: input.opnameId, opname: { companyId: input.companyId, status: "COUNTING" }, product: { companyId: input.companyId } } });
  if (!item) throw conflict("Item opname tidak dapat dihitung");
  return tx.stockOpnameItem.update({ where: { id: item.id }, data: { countedQty: toPrismaDecimal(counted), differenceQty: toPrismaDecimal(counted.minus(qty(item.systemQty))) } });
}

export async function approveStocktake(tx: Tx, input: { companyId: string; opnameId: string; createdById?: string }) {
  const doc = await tx.stockOpname.findFirst({ where: { id: input.opnameId, companyId: input.companyId, warehouse: { companyId: input.companyId } }, include: { items: true } });
  if (!doc) throw validationError("Opname tidak ditemukan");
  if (doc.status === "POSTED") return doc;
  if (doc.status !== "COUNTING" && doc.status !== "REVIEW") throw conflict("Status opname tidak valid");
  if (!doc.items.length || doc.items.some((item) => item.countedQty === null)) throw conflict("Hitungan opname belum lengkap");
  for (const item of [...doc.items].sort((a, b) => a.productId.localeCompare(b.productId))) {
    await lockStock(tx, input.companyId, item.productId);
    const balance = await tx.stockBalance.findFirst({ where: { companyId: input.companyId, warehouseId: doc.warehouseId, productId: item.productId, product: { companyId: input.companyId } } });
    if (!qty(balance?.quantityOnHand ?? 0).eq(qty(item.systemQty))) throw conflict("Snapshot opname berubah; hitung ulang");
    await postStocktake(tx, { companyId: input.companyId, warehouseId: doc.warehouseId, productId: item.productId, countedQty: item.countedQty!.toString(), referenceId: doc.id, createdById: input.createdById });
  }
  return tx.stockOpname.update({ where: { id: doc.id }, data: { status: "POSTED", postedAt: new Date() } });
}
