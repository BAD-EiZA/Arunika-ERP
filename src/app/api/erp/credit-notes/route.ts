import { requireView } from "@/lib/api-view";
import { assertRequestAccess, requirePermission } from "@/lib/auth";
import { withApiHandler } from "@/lib/api-route";
import { prisma } from "@/lib/db";
import { validationError } from "@/lib/errors";
import {
  createCreditNoteFromReturn,
  createDebitNoteFromPurchaseReturn,
} from "@/server/services/credit-notes";

export const dynamic = "force-dynamic";

export async function GET() {
  return withApiHandler(async () => {
    const ctx = await requireView("credit-notes");
    const [creditNotes, debitNotes, salesReturns, purchaseReturns, customers] =
      await Promise.all([
        prisma.creditNote.findMany({
          where: { companyId: ctx.companyId },
          orderBy: { createdAt: "desc" },
          take: 50,
        }),
        prisma.debitNote.findMany({
          where: { companyId: ctx.companyId },
          orderBy: { createdAt: "desc" },
          take: 50,
        }),
        prisma.salesReturn.findMany({
          where: { ...(ctx.warehouseIds.length ? { warehouseId: { in: ctx.warehouseIds } } : {}),  companyId: ctx.companyId, status: "POSTED" },
          orderBy: { createdAt: "desc" },
          take: 50,
        }),
        prisma.purchaseReturn.findMany({
          where: { ...(ctx.warehouseIds.length ? { warehouseId: { in: ctx.warehouseIds } } : {}),  companyId: ctx.companyId, status: "POSTED" },
          orderBy: { createdAt: "desc" },
          take: 50,
        }),
        prisma.customer.findMany({
          where: { companyId: ctx.companyId, isActive: true },
        }),
      ]);

    return {
      creditNotes: creditNotes.map((n) => ({
        id: n.id,
        number: n.number,
        status: n.status,
        total: n.total.toString(),
        reason: n.reason,
      })),
      debitNotes: debitNotes.map((n) => ({
        id: n.id,
        number: n.number,
        status: n.status,
        total: n.total.toString(),
        reason: n.reason,
      })),
      salesReturns: salesReturns.map((r) => ({
        id: r.id,
        number: r.number,
        total: r.total.toString(),
      })),
      purchaseReturns: purchaseReturns.map((r) => ({
        id: r.id,
        number: r.number,
        total: r.total.toString(),
      })),
      customers: customers.map((c) => ({ id: c.id, name: c.name })),
    };
  });
}

export async function POST(req: Request) {
  return withApiHandler(async () => {
    const body = (await req.json()) as {
      action?: "from_sales_return" | "manual" | "from_purchase_return";
      salesReturnId?: string;
      purchaseReturnId?: string;
      reason?: string;
    };

    // Manual CN stays disabled until it can be allocated to an invoice.
    if (body.action === "from_purchase_return") {
      const ctx = await requirePermission("debit_note:create");
      await assertRequestAccess(ctx, body);
      // The debit note offsets the source supplier bill lines (see createDebitNoteFromPurchaseReturn).
      const note = await createDebitNoteFromPurchaseReturn({
        companyId: ctx.companyId,
        userId: ctx.user.id,
        purchaseReturnId: String(body.purchaseReturnId ?? ""),
        reason: body.reason,
      });
      return { debitNote: { id: note.id, number: note.number } };
    }

    if (body.action === "manual") {
      await requirePermission("credit_note:create");
      throw validationError("Credit note manual belum didukung tanpa alokasi invoice");
    }

    const ctx = await requirePermission("credit_note:create");
    await assertRequestAccess(ctx, body);
    const note = await createCreditNoteFromReturn({
      companyId: ctx.companyId,
      userId: ctx.user.id,
      salesReturnId: String(body.salesReturnId ?? ""),
      reason: body.reason,
    });
    return { creditNote: { id: note.id, number: note.number } };
  });
}
