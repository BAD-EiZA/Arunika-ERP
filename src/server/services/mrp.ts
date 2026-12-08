import { prisma } from "@/lib/db";
import { nextDocumentNumber } from "@/lib/document-number";
import { validationError } from "@/lib/errors";
import { Decimal, qty, toPrismaDecimal } from "@/lib/money";

type Quantities = Map<string, ReturnType<typeof qty>>;

export async function runMrp(input: {
  companyId: string;
  userId: string;
  horizonDays?: number;
  notes?: string;
}) {
  const horizonDays = input.horizonDays ?? 30;
  if (!Number.isSafeInteger(horizonDays) || horizonDays <= 0 || horizonDays > 36500) {
    throw validationError("Horizon harus integer 1..36500");
  }

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const until = new Date(today);
  until.setUTCDate(until.getUTCDate() + horizonDays);
  until.setUTCHours(23, 59, 59, 999);

  const [balances, openSoItems, openPoItems, openMo, boms] = await Promise.all([
    prisma.stockBalance.findMany({
      where: { companyId: input.companyId },
    }),
    prisma.salesOrderItem.findMany({
      where: {
        salesOrder: {
          companyId: input.companyId,
          status: {
            in: ["APPROVED", "CONFIRMED", "PARTIALLY_DELIVERED"],
          },
          OR: [
            { deliveryDate: null },
            { deliveryDate: { lte: until } },
          ],
        },
      },
      include: { salesOrder: { select: { deliveryDate: true } } },
    }),
    prisma.purchaseOrderItem.findMany({
      where: {
        purchaseOrder: {
          companyId: input.companyId,
          status: {
            in: ["APPROVED", "SENT", "PARTIALLY_RECEIVED"],
          },
          OR: [
            { expectedDate: null },
            { expectedDate: { lte: until } },
          ],
        },
      },
      include: { purchaseOrder: { select: { expectedDate: true } } },
    }),
    prisma.productionOrder.findMany({
      where: {
        companyId: input.companyId,
        status: { in: ["RELEASED", "IN_PROGRESS"] },
        OR: [{ plannedEnd: null }, { plannedEnd: { lte: until } }, { plannedStart: { lte: until } }],
      },
      include: { materials: true },
    }),
    prisma.billOfMaterials.findMany({
      where: { companyId: input.companyId, isActive: true },
      include: { items: true },
    }),
  ]);

  const projected = new Map<string, ReturnType<typeof qty>>();
  for (const b of balances) {
    const prev = projected.get(b.productId) ?? qty(0);
    projected.set(b.productId, prev.plus(qty(b.quantityOnHand)));
  }

  // Daily buckets: netting is chronological so late supply never covers earlier demand.
  const buckets = new Map<number, { demand: Quantities; supply: Quantities }>();
  const dayKey = (date: Date | null) => {
    const day = new Date(Math.max(date?.getTime() ?? today.getTime(), today.getTime()));
    return day.setUTCHours(0, 0, 0, 0);
  };
  const schedule = (date: Date | null, kind: "demand" | "supply", productId: string, amount: ReturnType<typeof qty>) => {
    if (amount.lte(0) || (date && date > until)) return;
    const key = dayKey(date);
    const bucket = buckets.get(key) ?? { demand: new Map<string, ReturnType<typeof qty>>(), supply: new Map<string, ReturnType<typeof qty>>() };
    bucket[kind].set(productId, (bucket[kind].get(productId) ?? qty(0)).plus(amount));
    buckets.set(key, bucket);
  };
  for (const item of openSoItems) {
    schedule(item.salesOrder.deliveryDate, "demand", item.productId, qty(item.quantity).minus(qty(item.quantityDelivered)));
  }
  for (const item of openPoItems) {
    schedule(item.purchaseOrder.expectedDate, "supply", item.productId, qty(item.quantity).minus(qty(item.quantityReceived)));
  }
  for (const mo of openMo) {
    const remaining = qty(mo.plannedQty).minus(qty(mo.completedQty));
    if (remaining.lte(0)) continue;
    schedule(mo.plannedEnd, "supply", mo.finishedProductId, remaining);
    for (const material of mo.materials) {
      schedule(mo.plannedStart ?? mo.plannedEnd, "demand", material.productId, qty(material.plannedQty).minus(qty(material.issuedQty)));
    }
  }
  const todayBucket = buckets.get(today.getTime()) ?? { demand: new Map(), supply: new Map() };
  for (const [productId, balance] of projected) {
    if (balance.lt(0) && !todayBucket.demand.has(productId)) todayBucket.demand.set(productId, qty(0));
  }
  if (todayBucket.demand.size) buckets.set(today.getTime(), todayBucket);

  const latestBoms = new Map<string, (typeof boms)[number]>();
  for (const bom of boms) {
    const previous = latestBoms.get(bom.finishedProductId);
    if (!previous || bom.version > previous.version ||
      (bom.version === previous.version && bom.createdAt > previous.createdAt)) {
      latestBoms.set(bom.finishedProductId, bom);
    }
  }

  const suggestions: Array<{
    productId: string;
    suggestionType: string;
    quantity: string;
    onHand: string;
    demand: string;
    supply: string;
    dueDate: Date;
    sourceRef: string;
  }> = [];

  for (const date of [...buckets.keys()].sort((a, b) => a - b)) {
    const { demand, supply } = buckets.get(date)!;
    // Components inherit the parent due day; no lead-time offset or capacity planning.
    // ponytail: Ten levels maximum; reject deeper or cyclic BOMs instead of persisting partial suggestions.
    const exploded = new Map<string, ReturnType<typeof qty>>();
    for (let depth = 0; depth < 10; depth++) {
      let changed = false;
      const levelDemand = new Map(demand);
      for (const bom of latestBoms.values()) {
        const productId = bom.finishedProductId;
        const netFg = (levelDemand.get(productId) ?? qty(0))
          .minus(supply.get(productId) ?? qty(0))
          .minus(projected.get(productId) ?? qty(0));
        const planned = netFg.toDecimalPlaces(4, Decimal.ROUND_CEIL);
        const delta = planned.minus(exploded.get(productId) ?? qty(0));
        if (delta.lte(0)) continue;
        exploded.set(productId, planned);
        const bomQty = qty(bom.quantity).gt(0) ? qty(bom.quantity) : qty(1);
        for (const item of bom.items) {
          const need = qty(item.quantity)
            .mul(delta)
            .div(bomQty)
            .mul(qty(1).plus(qty(item.scrapPct).div(100)));
          if (need.lte(0)) continue;
          demand.set(item.productId, (demand.get(item.productId) ?? qty(0)).plus(need));
          changed = true;
        }
      }
      if (!changed) break;
    }

    for (const productId of latestBoms.keys()) {
      const pending = (demand.get(productId) ?? qty(0))
        .minus(supply.get(productId) ?? qty(0))
        .minus(projected.get(productId) ?? qty(0))
        .minus(exploded.get(productId) ?? qty(0));
      if (pending.gt(0)) {
        throw validationError("BOM bersiklus atau melebihi kedalaman 10");
      }
    }

    for (const productId of new Set([...demand.keys(), ...supply.keys()])) {
      const oh = projected.get(productId) ?? qty(0);
      const d = demand.get(productId) ?? qty(0);
      const s = supply.get(productId) ?? qty(0);
      const net = d.minus(s).minus(oh);
      // Round up a positive shortage so a suggested receipt actually covers it at stock precision.
      const planned = net.gt(0) ? net.toDecimalPlaces(4, Decimal.ROUND_CEIL) : qty(0);
      projected.set(productId, planned.minus(net));
      if (planned.isZero()) continue;
      const hasBom = latestBoms.has(productId);
      suggestions.push({
        productId,
        suggestionType: hasBom ? "PRODUCE" : "PURCHASE",
        quantity: toPrismaDecimal(planned),
        onHand: toPrismaDecimal(oh),
        demand: toPrismaDecimal(d),
        supply: toPrismaDecimal(s),
        dueDate: new Date(date),
        sourceRef: hasBom ? "BOM_EXPLOSION" : "NET_REQUIREMENT",
      });
    }
  }

  return prisma.$transaction(async (tx) => {
    const number = await nextDocumentNumber(tx, input.companyId, "MRP");
    const run = await tx.mrpRun.create({
      data: {
        companyId: input.companyId,
        number,
        status: "POSTED",
        horizonDays,
        notes: input.notes,
        createdById: input.userId,
        lines: {
          create: suggestions.map((s) => ({
            productId: s.productId,
            suggestionType: s.suggestionType,
            quantity: s.quantity,
            onHand: s.onHand,
            demand: s.demand,
            supply: s.supply,
            dueDate: s.dueDate,
            sourceRef: s.sourceRef,
          })),
        },
      },
      include: { lines: true },
    });
    return run;
  });
}
