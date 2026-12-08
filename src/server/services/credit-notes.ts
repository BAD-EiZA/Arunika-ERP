import { prisma } from "@/lib/db";
import { nextDocumentNumber } from "@/lib/document-number";
import { conflict, notFound, validationError } from "@/lib/errors";
import { money, toPrismaMoney } from "@/lib/money";
import { postFromRule } from "@/server/services/accounting";

export async function createCreditNoteFromReturn(input: {
  companyId: string;
  userId: string;
  salesReturnId: string;
  reason?: string;
}) {
  const salesReturn = await prisma.salesReturn.findFirst({
    where: { id: input.salesReturnId, companyId: input.companyId },
    include: { items: true },
  });
  if (!salesReturn) throw notFound("Sales return tidak ditemukan");
  if (salesReturn.status !== "POSTED") {
    throw conflict("Sales return harus POSTED dulu");
  }
  // The journal credits AR; without an invoice the credit has no subledger document to allocate against.
  const invoiceId = salesReturn.salesInvoiceId;
  if (!invoiceId) throw validationError("Retur tanpa invoice tidak dapat diterbitkan sebagai credit note");

  return prisma.$transaction(async (tx) => {
    // Match customer payments' invoice lock and return posting's invoice-before-return order.
    await tx.$queryRaw`SELECT id FROM "SalesInvoice" WHERE id = ${invoiceId} AND "companyId" = ${input.companyId} FOR NO KEY UPDATE`;
    await tx.$queryRaw`SELECT id FROM "SalesReturn" WHERE id = ${input.salesReturnId} AND "companyId" = ${input.companyId} FOR UPDATE`;
    const existing = await tx.creditNote.findFirst({
      where: {
        companyId: input.companyId,
        salesReturnId: input.salesReturnId,
        status: { notIn: ["VOID", "CANCELLED", "REJECTED"] },
      },
    });
    if (existing) throw conflict("Credit note untuk retur ini sudah dibuat");

    const invoice = await tx.salesInvoice.findFirst({
      where: { id: invoiceId, companyId: input.companyId, customerId: salesReturn.customerId },
    });
    if (!invoice) throw notFound("Invoice retur tidak ditemukan untuk pelanggan ini");
    if (!["ISSUED", "OPEN", "PARTIALLY_PAID", "OVERDUE"].includes(invoice.status)) {
      throw conflict("Invoice tidak dapat menerima credit note");
    }
    const subtotal = money(salesReturn.subtotal);
    const tax = money(salesReturn.taxAmount);
    const credit = money(salesReturn.total);
    if (!credit.isFinite() || !subtotal.isFinite() || !tax.isFinite() || subtotal.lt(0) || tax.lt(0) || credit.lte(0) || !credit.eq(subtotal.plus(tax))) {
      throw validationError("Total credit note tidak valid");
    }
    const balance = money(invoice.balance).minus(credit);
    if (balance.lt(0)) throw conflict("Credit note melebihi saldo invoice; refund belum didukung");

    const number = await nextDocumentNumber(tx, input.companyId, "CN");
    const lines = salesReturn.items.map((i) => ({
      productId: i.productId,
      description: i.productId,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
      total: i.total,
    }));
    const note = await tx.creditNote.create({
      data: {
        companyId: input.companyId,
        number,
        customerId: salesReturn.customerId,
        salesInvoiceId: invoiceId,
        salesReturnId: salesReturn.id,
        status: "ISSUED",
        reason: input.reason || salesReturn.reason,
        subtotal: salesReturn.subtotal,
        taxAmount: salesReturn.taxAmount,
        total: salesReturn.total,
        postedAt: new Date(),
        createdById: input.userId,
        items: { create: lines },
      },
      include: { items: true },
    });

    await postFromRule(tx, {
      companyId: input.companyId,
      sourceEvent: "credit_note.issue",
      sourceDocType: "CreditNote",
      sourceDocId: note.id,
      description: `CN ${note.number}`,
      amount: subtotal.toString(),
      taxAmount: tax.toString(),
      idempotencyKey: `je:cn:${note.id}`,
      postedById: input.userId,
    });

    await tx.salesInvoice.update({
      where: { id: invoice.id },
      data: { balance: toPrismaMoney(balance), status: balance.isZero() ? "PAID" : invoice.status },
    });
    return note;
  }, { isolationLevel: "ReadCommitted" });
}
