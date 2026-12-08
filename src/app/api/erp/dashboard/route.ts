<<<<<<< HEAD
import { requireTenant } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
=======
import { requirePermission } from "@/lib/auth";
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
import { withApiHandler } from "@/lib/api-route";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

function monthKey(d: Date) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function lastNMonths(n: number) {
  const now = new Date();
  const keys: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    keys.push(monthKey(d));
  }
  return keys;
}

export async function GET() {
  return withApiHandler(async () => {
<<<<<<< HEAD
    const ctx = await requireTenant();
    const can = (permission: Parameters<typeof hasPermission>[1]) => hasPermission(ctx.permissions, permission);
=======
    const ctx = await requirePermission("report:view");
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
    const companyId = ctx.companyId;
    const months = lastNMonths(6);
    const from = new Date(`${months[0]}-01T00:00:00.000Z`);

    const [
      productCount,
      customerCount,
      supplierCount,
      openPo,
      openSo,
      stockRows,
      salesInvoices,
      supplierBills,
      recentInvoices,
      recentBills,
      recentSo,
      recentPo,
      stockAll,
      arAgg,
      apAgg,
    ] = await Promise.all([
      can("product:view") ? prisma.product.count({ where: { companyId, isArchived: false } }) : 0,
      can("customer:view") ? prisma.customer.count({ where: { companyId, isArchived: false } }) : 0,
      can("supplier:view") ? prisma.supplier.count({ where: { companyId, isArchived: false } }) : 0,
      can("purchase_order:view") ? prisma.purchaseOrder.count({
        where: {
          companyId,
          status: { in: ["APPROVED", "SENT", "PARTIALLY_RECEIVED"] },
        },
      }) : 0,
      can("sales_order:view") ? prisma.salesOrder.count({
        where: {
          companyId,
          status: { in: ["APPROVED", "CONFIRMED", "PARTIALLY_DELIVERED"] },
        },
      }) : 0,
      can("stock:view") ? prisma.stockBalance.findMany({
        where: { companyId },
        include: {
          product: { select: { sku: true, name: true } },
          warehouse: { select: { code: true } },
        },
        take: 10,
        orderBy: { updatedAt: "desc" },
      }) : [],
      can("invoice:view") ? prisma.salesInvoice.findMany({
        where: {
          companyId,
          status: { in: ["ISSUED", "PARTIALLY_PAID", "OVERDUE"] },
        },
        take: 5,
        orderBy: { createdAt: "desc" },
      }) : [],
      can("supplier_bill:view") ? prisma.supplierBill.findMany({
        where: {
          companyId,
          status: { in: ["OPEN", "PARTIALLY_PAID", "OVERDUE"] },
        },
        take: 5,
        orderBy: { createdAt: "desc" },
      }) : [],
      can("invoice:view") ? prisma.salesInvoice.findMany({
        where: {
          companyId,
          invoiceDate: { gte: from },
          status: { notIn: ["CANCELLED", "VOID"] },
        },
        select: { invoiceDate: true, total: true },
      }) : [],
      can("supplier_bill:view") ? prisma.supplierBill.findMany({
        where: {
          companyId,
          invoiceDate: { gte: from },
          status: { notIn: ["CANCELLED", "VOID"] },
        },
        select: { invoiceDate: true, total: true },
      }) : [],
      can("sales_order:view") ? prisma.salesOrder.findMany({
        where: { companyId, orderDate: { gte: from } },
        select: { status: true },
      }) : [],
      can("purchase_order:view") ? prisma.purchaseOrder.findMany({
        where: { companyId, orderDate: { gte: from } },
        select: { status: true },
      }) : [],
      can("stock:view") ? prisma.stockBalance.findMany({
        where: { companyId },
        select: {
          quantityOnHand: true,
          averageCost: true,
          product: { select: { sku: true, name: true } },
        },
        orderBy: { quantityOnHand: "desc" },
        take: 8,
      }) : [],
      can("invoice:view") ? prisma.salesInvoice.aggregate({
        where: {
          companyId,
          status: { in: ["ISSUED", "PARTIALLY_PAID", "OVERDUE", "OPEN"] },
        },
        _sum: { balance: true },
      }) : { _sum: { balance: null } },
      can("supplier_bill:view") ? prisma.supplierBill.aggregate({
        where: {
          companyId,
          status: { in: ["OPEN", "PARTIALLY_PAID", "OVERDUE"] },
        },
        _sum: { balance: true },
      }) : { _sum: { balance: null } },
    ]);

    const salesByMonth: Record<string, number> = Object.fromEntries(
      months.map((m) => [m, 0]),
    );
    const purchaseByMonth: Record<string, number> = Object.fromEntries(
      months.map((m) => [m, 0]),
    );
    for (const inv of recentInvoices) {
      const k = monthKey(new Date(inv.invoiceDate));
      if (k in salesByMonth) salesByMonth[k] += Number(inv.total);
    }
    for (const bill of recentBills) {
      const k = monthKey(new Date(bill.invoiceDate));
      if (k in purchaseByMonth) purchaseByMonth[k] += Number(bill.total);
    }

    const soStatus: Record<string, number> = {};
    for (const so of recentSo) {
      soStatus[so.status] = (soStatus[so.status] ?? 0) + 1;
    }
    const poStatus: Record<string, number> = {};
    for (const po of recentPo) {
      poStatus[po.status] = (poStatus[po.status] ?? 0) + 1;
    }

    const stockValue = stockAll.map((s) => ({
      label: s.product.sku,
      name: s.product.name,
      value: Number(s.quantityOnHand) * Number(s.averageCost),
      qty: Number(s.quantityOnHand),
    }));

    return {
      roleCode: ctx.roleCode,
      productCount,
      customerCount,
      supplierCount,
      openPo,
      openSo,
      arTotal: Number(arAgg._sum.balance ?? 0).toFixed(2),
      apTotal: Number(apAgg._sum.balance ?? 0).toFixed(2),
      charts: {
        months,
        salesByMonth: months.map((m) => ({
          month: m,
          value: Number(salesByMonth[m].toFixed(2)),
        })),
        purchaseByMonth: months.map((m) => ({
          month: m,
          value: Number(purchaseByMonth[m].toFixed(2)),
        })),
        soStatus: Object.entries(soStatus).map(([label, value]) => ({
          label,
          value,
        })),
        poStatus: Object.entries(poStatus).map(([label, value]) => ({
          label,
          value,
        })),
        stockValue,
        mix: [
          { label: "Produk", value: productCount },
          { label: "Pelanggan", value: customerCount },
          { label: "Pemasok", value: supplierCount },
          { label: "PO aktif", value: openPo },
          { label: "SO aktif", value: openSo },
        ],
      },
      stockRows: stockRows.map((row) => ({
        id: row.id,
        quantityOnHand: row.quantityOnHand.toString(),
        quantityReserved: row.quantityReserved.toString(),
        averageCost: row.averageCost.toString(),
        product: { sku: row.product.sku, name: row.product.name },
        warehouse: { code: row.warehouse.code },
      })),
      salesInvoices: salesInvoices.map((inv) => ({
        id: inv.id,
        number: inv.number,
        status: inv.status,
        balance: inv.balance.toString(),
        dueDate: inv.dueDate?.toISOString() ?? null,
      })),
      supplierBills: supplierBills.map((bill) => ({
        id: bill.id,
        number: bill.number,
        status: bill.status,
        balance: bill.balance.toString(),
        dueDate: bill.dueDate?.toISOString() ?? null,
      })),
    };
  });
}
