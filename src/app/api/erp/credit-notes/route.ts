<<<<<<< HEAD
import { requireView } from "@/lib/api-view";
import { requirePermission } from "@/lib/auth";
=======
import { assertRequestAccess, requirePermission } from "@/lib/auth";
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
import { withApiHandler } from "@/lib/api-route";
import { prisma } from "@/lib/db";
import { validationError } from "@/lib/errors";
import { createCreditNoteFromReturn } from "@/server/services/credit-notes";

export const dynamic = "force-dynamic";

export async function GET() {
  return withApiHandler(async () => {
<<<<<<< HEAD
    const ctx = await requireView("credit-notes");
=======
    const ctx = await requirePermission("return:view");
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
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
      reason?: string;
    };

    // ponytail: re-enable these actions when subledger allocation is supported.
    if (body.action === "from_purchase_return") {
<<<<<<< HEAD
      await requirePermission("debit_note:create");
      throw validationError("Debit note belum didukung tanpa alokasi tagihan pemasok");
    }

    if (body.action === "manual") {
      await requirePermission("credit_note:create");
      throw validationError("Credit note manual belum didukung tanpa alokasi invoice");
=======
      const ctx = await requirePermission("debit_note:create");
    await assertRequestAccess(ctx, body);
      const note = await createDebitNoteFromPurchaseReturn({
        companyId: ctx.companyId,
        userId: ctx.user.id,
        purchaseReturnId: String(body.purchaseReturnId ?? ""),
        reason: body.reason,
      });
      return { debitNote: { id: note.id, number: note.number } };
    }

    if (body.action === "manual") {
      const ctx = await requirePermission("credit_note:create");
    await assertRequestAccess(ctx, body);
      const note = await createCreditNoteManual({
        companyId: ctx.companyId,
        userId: ctx.user.id,
        customerId: String(body.customerId ?? ""),
        reason: body.reason,
        taxAmount: body.taxAmount,
        items: body.items ?? [],
      });
      return { creditNote: { id: note.id, number: note.number } };
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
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
