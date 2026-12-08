<<<<<<< HEAD
import { requireView } from "@/lib/api-view";
import { requirePermission } from "@/lib/auth";
=======
import { assertRequestAccess, requireIdempotencyKey, requirePermission } from "@/lib/auth";
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
import { withApiHandler } from "@/lib/api-route";
import { prisma } from "@/lib/db";
import { issueInvoiceFromDelivery } from "@/server/services/sales";

export const dynamic = "force-dynamic";

export async function GET() {
  return withApiHandler(async () => {
<<<<<<< HEAD
    const ctx = await requireView("invoices");
=======
    const ctx = await requirePermission("invoice:view");
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
    const [invoices, deliveries] = await Promise.all([
      prisma.salesInvoice.findMany({
        where: { companyId: ctx.companyId },
        include: { customer: true },
        orderBy: { createdAt: "desc" },
      }),
      prisma.deliveryOrder.findMany({
        where: { ...(ctx.warehouseIds.length ? { warehouseId: { in: ctx.warehouseIds } } : {}),  companyId: ctx.companyId, status: "POSTED" },
        include: { customer: true, salesInvoices: true },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    return {
      invoices: invoices.map((inv) => ({
        id: inv.id,
        number: inv.number,
        status: inv.status,
        total: inv.total.toString(),
        balance: inv.balance.toString(),
        dueDate: inv.dueDate?.toISOString() ?? null,
        customer: { id: inv.customer.id, name: inv.customer.name },
      })),
      openDeliveries: deliveries
        .filter((d) => d.salesInvoices.length === 0)
        .map((d) => ({
          id: d.id,
          number: d.number,
          customerName: d.customer.name,
        })),
    };
  });
}

export async function POST(req: Request) {
  return withApiHandler(async () => {
    const ctx = await requirePermission("invoice:issue");
    const idempotencyKey = requireIdempotencyKey(req);
    const body = (await req.json()) as {
      deliveryOrderId?: string;
      taxRate?: string | number;
      currency?: string;
      exchangeRate?: string | number;
      installments?: number;
    };
    await assertRequestAccess(ctx, body);
    const result = await issueInvoiceFromDelivery({
      companyId: ctx.companyId,
      userId: ctx.user.id,
      deliveryOrderId: String(body.deliveryOrderId ?? ""),
      taxRate: body.taxRate ?? 11,
      currency: body.currency,
      exchangeRate: body.exchangeRate,
      installments: body.installments,
      idempotencyKey,
    });
    const list = Array.isArray(result) ? result : [result];
    return {
      invoice: {
        id: list[0].id,
        number: list[0].number,
        total: list[0].total.toString(),
        status: list[0].status,
      },
      invoices: list.map((inv) => ({
        id: inv.id,
        number: inv.number,
        total: inv.total.toString(),
        status: inv.status,
        installmentNo: inv.installmentNo,
        installmentOf: inv.installmentOf,
      })),
    };
  });
}
