import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { notFound, unauthorized, validationError } from "@/lib/errors";

const digest = (token: string) => createHash("sha256").update(token).digest("hex");

export async function createPortalToken(input: {
  companyId: string;
  portalType: "CUSTOMER" | "SUPPLIER";
  partnerId: string;
  partnerEmail: string;
  daysValid?: number;
}) {
  if (!z.email().safeParse(input.partnerEmail).success ||
      (input.portalType !== "CUSTOMER" && input.portalType !== "SUPPLIER") ||
      !z.number().int().min(1).max(90).safeParse(input.daysValid ?? 30).success) {
    throw validationError("Input portal tidak valid");
  }
  const where = { id: input.partnerId, companyId: input.companyId, isArchived: false };
  const partner = input.portalType === "CUSTOMER"
    ? await prisma.customer.findFirst({ where, select: { id: true } })
    : await prisma.supplier.findFirst({ where, select: { id: true } });
  if (!partner) throw notFound("Mitra tidak ditemukan");
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date();
  expiresAt.setUTCDate(expiresAt.getUTCDate() + (input.daysValid ?? 30));

  const row = await prisma.portalToken.create({
    data: {
      token: digest(token),
      companyId: input.companyId,
      portalType: input.portalType,
      partnerId: input.partnerId,
      partnerEmail: input.partnerEmail.toLowerCase(),
      expiresAt,
      isActive: true,
    },
  });
  return { id: row.id, expiresAt: row.expiresAt, token };
}

export async function resolvePortalToken(token: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw unauthorized("Token portal tidak valid");
  const row = await prisma.portalToken.findFirst({
    where: { token: digest(token), isActive: true, company: { isActive: true } },
    include: { company: true },
  });
  if (!row || !["CUSTOMER", "SUPPLIER"].includes(row.portalType)) throw unauthorized("Token portal tidak valid");
  if (row.expiresAt <= new Date()) throw unauthorized("Token portal kedaluwarsa");

  await prisma.portalToken.update({
    where: { id: row.id },
    data: { lastAccessAt: new Date() },
  });

  return row;
}

export async function getCustomerPortalData(companyId: string, customerId: string) {
  const customer = await prisma.customer.findFirst({
    where: { id: customerId, companyId, isArchived: false },
  });
  if (!customer) throw notFound("Pelanggan tidak ditemukan");

  const [orders, invoices, payments] = await Promise.all([
    prisma.salesOrder.findMany({
      where: { companyId, customerId },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    prisma.salesInvoice.findMany({
      where: { companyId, customerId },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    prisma.customerPayment.findMany({
      where: { companyId, customerId },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
  ]);

  return {
    customer: {
      id: customer.id,
      code: customer.code,
      name: customer.name,
      email: customer.email,
    },
    orders: orders.map((o) => ({
      number: o.number,
      status: o.status,
      total: o.total.toString(),
      orderDate: o.orderDate.toISOString(),
    })),
    invoices: invoices.map((i) => ({
      number: i.number,
      status: i.status,
      total: i.total.toString(),
      balance: i.balance.toString(),
      dueDate: i.dueDate?.toISOString() ?? null,
    })),
    payments: payments.map((p) => ({
      number: p.number,
      amount: p.amount.toString(),
      paymentDate: p.paymentDate.toISOString(),
      status: p.status,
    })),
  };
}

export async function getSupplierPortalData(companyId: string, supplierId: string) {
  const supplier = await prisma.supplier.findFirst({
    where: { id: supplierId, companyId, isArchived: false },
  });
  if (!supplier) throw notFound("Pemasok tidak ditemukan");

  const [orders, bills, payments] = await Promise.all([
    prisma.purchaseOrder.findMany({
      where: { companyId, supplierId },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    prisma.supplierBill.findMany({
      where: { companyId, supplierId },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    prisma.supplierPayment.findMany({
      where: { companyId, supplierId },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
  ]);

  return {
    supplier: {
      id: supplier.id,
      code: supplier.code,
      name: supplier.name,
      email: supplier.email,
    },
    orders: orders.map((o) => ({
      number: o.number,
      status: o.status,
      total: o.total.toString(),
      orderDate: o.orderDate.toISOString(),
    })),
    bills: bills.map((b) => ({
      number: b.number,
      status: b.status,
      total: b.total.toString(),
      balance: b.balance.toString(),
    })),
    payments: payments.map((p) => ({
      number: p.number,
      amount: p.amount.toString(),
      paymentDate: p.paymentDate.toISOString(),
      status: p.status,
    })),
  };
}
