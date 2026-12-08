import { prisma } from "@/lib/db";
import { conflict, forbidden, notFound, validationError } from "@/lib/errors";
import { qty, toPrismaDecimal } from "@/lib/money";
import { lockStock } from "@/server/services/inventory";

function rethrowWriteConflict(error: unknown): never {
  // ponytail: No retry; callers can retry after concurrent writes or duplicate bin creation.
  if (error && typeof error === "object" && "code" in error && (error.code === "P2034" || error.code === "P2002")) {
    throw conflict("Stok bin berubah, coba lagi");
  }
  throw error;
}

export type WarehouseAccess = {
  branchIds: string[];
  warehouseIds: string[];
};

async function assertWarehouseAccess(input: {
  companyId: string;
  warehouseId: string;
  access?: WarehouseAccess;
}) {
  const warehouse = await prisma.warehouse.findFirst({
    where: { id: input.warehouseId, companyId: input.companyId },
  });
  if (!warehouse) throw notFound("Gudang tidak ditemukan");
  if (input.access) {
    if (
      input.access.warehouseIds.length > 0 &&
      !input.access.warehouseIds.includes(warehouse.id)
    ) {
      throw forbidden("Gudang di luar akses Anda");
    }
    if (
      input.access.branchIds.length > 0 &&
      !input.access.branchIds.includes(warehouse.branchId)
    ) {
      throw forbidden("Gudang di luar akses Anda");
    }
  }
  return warehouse;
}

export async function createWarehouseBin(input: {
  companyId: string;
  warehouseId: string;
  code: string;
  name: string;
  aisle?: string;
  rack?: string;
  level?: string;
  access?: WarehouseAccess;
}) {
  if (!input.code.trim() || !input.name.trim()) {
    throw validationError("Kode dan nama bin wajib");
  }
  await assertWarehouseAccess(input);

  return prisma.warehouseBin.create({
    data: {
      companyId: input.companyId,
      warehouseId: input.warehouseId,
      code: input.code.trim(),
      name: input.name.trim(),
      aisle: input.aisle,
      rack: input.rack,
      level: input.level,
    },
  });
}

function parseQty(value: string | number, message: string) {
  let q: ReturnType<typeof qty>;
  try {
    q = qty(value);
  } catch {
    throw validationError(message);
  }
  if (!q.isFinite() || q.lte(0) || q.gte("1e14") || q.decimalPlaces() > 4) {
    throw validationError(message);
  }
  return q;
}

export async function putawayToBin(input: {
  companyId: string;
  warehouseId: string;
  binId: string;
  productId: string;
  quantity: string | number;
  access?: WarehouseAccess;
}) {
  const q = parseQty(input.quantity, "Qty putaway harus > 0 dan maksimal 4 desimal");

<<<<<<< HEAD
  // ReadCommitted lets balance reads see the previous lock holder's committed writes.
  return prisma.$transaction(async (tx) => {
    await lockStock(tx, input.companyId, input.productId);
    const bin = await tx.warehouseBin.findFirst({
      where: {
        id: input.binId,
        companyId: input.companyId,
        warehouseId: input.warehouseId,
        isActive: true,
      },
    });
    if (!bin) throw notFound("Bin tidak ditemukan");

    const balance = await tx.stockBalance.findUnique({
      where: {
        companyId: input.companyId,
        warehouseId_productId: {
          warehouseId: input.warehouseId,
          productId: input.productId,
        },
      },
    });
    const onHand = qty(balance?.quantityOnHand ?? 0);
    const binTotal = await tx.stockBinBalance.aggregate({
      where: {
        companyId: input.companyId,
        warehouseId: input.warehouseId,
        productId: input.productId,
      },
      _sum: { quantity: true },
    });
    const allocated = qty(binTotal._sum.quantity ?? 0);
    if (allocated.plus(q).gt(onHand)) {
      throw conflict("Qty bin melebihi stok gudang");
    }

    const existing = await tx.stockBinBalance.findUnique({
      where: {
        binId_productId: {
          binId: input.binId,
          productId: input.productId,
        },
      },
    });

    if (existing) {
      return tx.stockBinBalance.update({
        where: { id: existing.id },
        data: { quantity: { increment: toPrismaDecimal(q) } },
      });
    }

    return tx.stockBinBalance.create({
      data: {
        companyId: input.companyId,
        warehouseId: input.warehouseId,
=======
  await assertWarehouseAccess(input);

  const bin = await prisma.warehouseBin.findFirst({
    where: {
      id: input.binId,
      companyId: input.companyId,
      warehouseId: input.warehouseId,
      isActive: true,
    },
  });
  if (!bin) throw notFound("Bin tidak ditemukan");
  const product = await prisma.product.findFirst({
    where: { id: input.productId, companyId: input.companyId, type: "STOCK" },
  });
  if (!product) throw notFound("Produk tidak ditemukan");

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${input.warehouseId}:${input.productId}`}, 0))`;
  const balance = await tx.stockBalance.findUnique({
    where: {
      warehouseId_productId: {
        warehouseId: input.warehouseId,
        productId: input.productId,
      },
    },
  });
  const onHand = qty(balance?.quantityOnHand ?? 0);
  const binTotal = await tx.stockBinBalance.aggregate({
    where: {
      companyId: input.companyId,
      warehouseId: input.warehouseId,
      productId: input.productId,
    },
    _sum: { quantity: true },
  });
  const allocated = qty(binTotal._sum.quantity ?? 0);
  if (allocated.plus(q).gt(onHand)) {
    throw conflict("Qty bin melebihi stok gudang");
  }

  const existing = await tx.stockBinBalance.findUnique({
    where: {
      binId_productId: {
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
        binId: input.binId,
        productId: input.productId,
        quantity: toPrismaDecimal(q),
      },
<<<<<<< HEAD
    });
  }, { isolationLevel: "ReadCommitted" }).catch(rethrowWriteConflict);
=======
    },
  });

  if (existing) {
    return tx.stockBinBalance.update({
      where: { id: existing.id },
      data: { quantity: toPrismaDecimal(qty(existing.quantity).plus(q)) },
    });
  }

  return tx.stockBinBalance.create({
    data: {
      companyId: input.companyId,
      warehouseId: input.warehouseId,
      binId: input.binId,
      productId: input.productId,
      quantity: toPrismaDecimal(q),
    },
  });
  });
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
}

export async function pickFromBin(input: {
  companyId: string;
  warehouseId?: string;
  binId: string;
  productId: string;
  quantity: string | number;
  access?: WarehouseAccess;
}) {
<<<<<<< HEAD
  const q = parseQty(input.quantity, "Qty pick harus > 0 dan maksimal 4 desimal");
  return prisma.$transaction(async (tx) => {
    await lockStock(tx, input.companyId, input.productId);
    const existing = await tx.stockBinBalance.findFirst({
      where: {
        companyId: input.companyId,
=======
  const q = qty(input.quantity);
  if (q.lte(0)) throw validationError("Qty pick harus > 0");
  const bin = await prisma.warehouseBin.findFirst({
    where: { id: input.binId, companyId: input.companyId, isActive: true },
  });
  if (!bin) throw notFound("Bin tidak ditemukan");
  await assertWarehouseAccess({ ...input, warehouseId: bin.warehouseId });
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${bin.warehouseId}:${input.productId}`}, 0))`;
    const existing = await tx.stockBinBalance.findUnique({
    where: {
      binId_productId: {
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
        binId: input.binId,
        productId: input.productId,
        ...(input.warehouseId ? { warehouseId: input.warehouseId } : {}),
        bin: { companyId: input.companyId, isActive: true },
      },
<<<<<<< HEAD
    });
    if (!existing || qty(existing.quantity).lt(q)) {
      throw conflict("Stok bin tidak cukup");
    }
    // Bin stock is a location view of warehouse stock; never pick more than the warehouse physically holds.
    const balance = await tx.stockBalance.findUnique({
      where: {
        companyId: input.companyId,
        warehouseId_productId: {
          warehouseId: existing.warehouseId,
          productId: input.productId,
        },
      },
    });
    if (qty(balance?.quantityOnHand ?? 0).lt(q)) {
      throw conflict("Stok gudang tidak mencukupi untuk pick");
    }
    return tx.stockBinBalance.update({
      where: { id: existing.id },
      data: { quantity: { decrement: toPrismaDecimal(q) } },
    });
  }, { isolationLevel: "ReadCommitted" }).catch(rethrowWriteConflict);
=======
    },
  });
  if (!existing || qty(existing.quantity).lt(q)) {
    throw conflict("Stok bin tidak cukup");
  }
  return tx.stockBinBalance.update({
    where: { id: existing.id },
    data: { quantity: toPrismaDecimal(qty(existing.quantity).minus(q)) },
  });
  });
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
}
