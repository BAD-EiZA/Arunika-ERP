import { prisma } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { conflict, notFound, validationError } from "@/lib/errors";

export async function createProduct(input: {
  companyId: string;
  sku: string;
  name: string;
  unitId: string;
  categoryId?: string;
  type?: "STOCK" | "NON_STOCK" | "SERVICE";
  purchasePrice?: number | string;
  salePrice?: number | string;
  minStock?: number | string;
  barcode?: string;
  description?: string;
}) {
  if (!input.sku.trim() || !input.name.trim()) {
    throw validationError("SKU dan nama wajib");
  }
  validateNumbers(input);
  const exists = await prisma.product.findUnique({
    where: {
      companyId_sku: { companyId: input.companyId, sku: input.sku.trim() },
    },
  });
  if (exists) throw conflict("SKU sudah digunakan");

  return prisma.product.create({
    data: {
      companyId: input.companyId,
      sku: input.sku.trim(),
      name: input.name.trim(),
      unitId: input.unitId,
      categoryId: input.categoryId,
      type: input.type ?? "STOCK",
      purchasePrice: String(input.purchasePrice ?? 0),
      salePrice: String(input.salePrice ?? 0),
      minStock: String(input.minStock ?? 0),
      barcode: input.barcode,
      description: input.description,
    },
  });
}

export async function createCustomer(input: {
  companyId: string;
  code: string;
  name: string;
  email?: string;
  phone?: string;
  paymentTermDays?: number;
  creditLimit?: number | string;
}) {
  if (!input.code.trim() || !input.name.trim()) {
    throw validationError("Kode dan nama pelanggan wajib");
  }
  return prisma.customer.create({
    data: {
      companyId: input.companyId,
      code: input.code.trim(),
      name: input.name.trim(),
      email: input.email,
      phone: input.phone,
      paymentTermDays: input.paymentTermDays ?? 30,
      creditLimit: input.creditLimit ? String(input.creditLimit) : null,
    },
  });
}

export async function createSupplier(input: {
  companyId: string;
  code: string;
  name: string;
  email?: string;
  phone?: string;
  paymentTermDays?: number;
}) {
  if (!input.code.trim() || !input.name.trim()) {
    throw validationError("Kode dan nama pemasok wajib");
  }
  return prisma.supplier.create({
    data: {
      companyId: input.companyId,
      code: input.code.trim(),
      name: input.name.trim(),
      email: input.email,
      phone: input.phone,
      paymentTermDays: input.paymentTermDays ?? 30,
    },
  });
}

export async function createCategory(input: {
  companyId: string;
  code: string;
  name: string;
  parentId?: string;
}) {
  return prisma.productCategory.create({
    data: {
      companyId: input.companyId,
      code: input.code.trim(),
      name: input.name.trim(),
      parentId: input.parentId,
    },
  });
}

export async function getProductOrThrow(companyId: string, id: string) {
  const product = await prisma.product.findFirst({ where: { id, companyId } });
  if (!product) throw notFound("Produk tidak ditemukan");
  return product;
}

function req(value: string | undefined, message: string) {
  const v = value?.trim() ?? "";
  if (!v) throw validationError(message);
  return v;
}

export async function updateProduct(input: {
  companyId: string;
  id: string;
  sku?: string;
  name?: string;
  unitId?: string;
  categoryId?: string | null;
  type?: "STOCK" | "NON_STOCK" | "SERVICE";
  purchasePrice?: number | string;
  salePrice?: number | string;
  minStock?: number | string;
  barcode?: string | null;
  description?: string | null;
  isActive?: boolean;
}) {
  const current = await prisma.product.findFirst({
    where: { id: input.id, companyId: input.companyId },
  });
  if (!current) throw notFound("Produk tidak ditemukan");

  validateNumbers(input);
  if (current.isArchived && input.isActive) throw conflict("Produk diarsipkan");
  if (input.unitId !== undefined && input.unitId !== current.unitId) {
    // ponytail: no conversion model; unit changes require an explicit migration workflow.
    throw conflict("Perubahan satuan memerlukan konversi yang belum tersedia");
  }
  if (input.categoryId) {
    const category = await prisma.productCategory.findFirst({ where: { id: input.categoryId, companyId: input.companyId, isActive: true } });
    if (!category) throw validationError("Kategori tidak valid");
  }
  const data: Prisma.ProductUpdateInput = {};
  if (input.sku !== undefined) {
    const sku = req(input.sku, "SKU wajib");
    if (sku !== current.sku) {
      const dup = await prisma.product.findUnique({
        where: { companyId_sku: { companyId: input.companyId, sku } },
      });
      if (dup) throw conflict("SKU sudah digunakan");
      data.sku = sku;
    }
  }
  if (input.name !== undefined) data.name = req(input.name, "Nama produk wajib");
  if (input.unitId !== undefined) data.unit = { connect: { id: input.unitId } };
  if (input.categoryId !== undefined) {
    data.category = input.categoryId === null ? { disconnect: true } : { connect: { id: input.categoryId } };
  }
  if (input.type !== undefined) data.type = input.type;
  if (input.barcode !== undefined) data.barcode = input.barcode;
  if (input.description !== undefined) data.description = input.description;
  if (input.isActive !== undefined) data.isActive = input.isActive;
  if (input.purchasePrice !== undefined) data.purchasePrice = String(input.purchasePrice);
  if (input.salePrice !== undefined) data.salePrice = String(input.salePrice);
  if (input.minStock !== undefined) data.minStock = String(input.minStock);

  return prisma.product.update({ where: { id: current.id }, data });
}

export async function archiveProduct(companyId: string, id: string) {
  const current = await prisma.product.findFirst({ where: { id, companyId } });
  if (!current) throw notFound("Produk tidak ditemukan");
  return prisma.product.update({
    where: { id: current.id },
    data: { isArchived: true, isActive: false },
  });
}


export async function updateCustomer(input: Partial<Omit<Parameters<typeof createCustomer>[0], "companyId">> & { companyId: string; id: string }) {
  const { companyId, id, ...fields } = input;
  const current = await prisma.customer.findFirst({ where: { id, companyId } });
  if (!current) throw notFound("Pelanggan tidak ditemukan");
  const data = {
    ...fields,
    code: fields.code === undefined ? undefined : req(fields.code, "Kode pelanggan wajib"),
    name: fields.name === undefined ? undefined : req(fields.name, "Nama pelanggan wajib"),
    creditLimit: fields.creditLimit === undefined ? undefined : String(fields.creditLimit),
  };
  validateNumbers(fields);
  return prisma.customer.update({ where: { id, companyId }, data });
}

export async function archiveCustomer(companyId: string, id: string) {
  const current = await prisma.customer.findFirst({ where: { id, companyId } });
  if (!current) throw notFound("Pelanggan tidak ditemukan");
  return prisma.customer.update({ where: { id, companyId }, data: { isArchived: true, isActive: false } });
}

export async function updateSupplier(input: Partial<Omit<Parameters<typeof createSupplier>[0], "companyId">> & {
  companyId: string; id: string; userId?: string;
  bankAccount?: string | null; bankName?: string | null; auditNote?: string;
}) {
  const { companyId, id, userId, auditNote, ...fields } = input;
  validateNumbers(fields);
  return prisma.$transaction(async (tx) => {
    const current = await tx.supplier.findFirst({ where: { id, companyId } });
    if (!current) throw notFound("Pemasok tidak ditemukan");
    const data = {
      ...fields,
      code: fields.code === undefined ? undefined : req(fields.code, "Kode pemasok wajib"),
      name: fields.name === undefined ? undefined : req(fields.name, "Nama pemasok wajib"),
    };
    const bankChanged = (fields.bankAccount !== undefined && fields.bankAccount !== current.bankAccount)
      || (fields.bankName !== undefined && fields.bankName !== current.bankName);
    const updated = await tx.supplier.update({ where: { id, companyId }, data });
    if (bankChanged) {
      await tx.auditLog.create({ data: {
        companyId, userId, entityType: "Supplier", entityId: id,
        action: "SUPPLIER_BANK_CHANGE",
        beforeData: { bankAccount: current.bankAccount, bankName: current.bankName },
        afterData: { bankAccount: updated.bankAccount, bankName: updated.bankName },
        metadata: { note: req(auditNote, "Catatan perubahan bank wajib") },
      } });
    }
    return updated;
  });
}

export async function archiveSupplier(companyId: string, id: string) {
  const current = await prisma.supplier.findFirst({ where: { id, companyId } });
  if (!current) throw notFound("Pemasok tidak ditemukan");
  return prisma.supplier.update({ where: { id, companyId }, data: { isArchived: true, isActive: false } });
}

function validateNumbers(input: { paymentTermDays?: number; creditLimit?: number | string; purchasePrice?: number | string; salePrice?: number | string; minStock?: number | string; [key: string]: unknown }) {
  for (const key of ["creditLimit", "purchasePrice", "salePrice", "minStock"] as const) {
    const value = input[key];
    if (value !== undefined && (!String(value).trim() || !Number.isFinite(Number(value)) || Number(value) < 0)) {
      throw validationError(`${key} harus angka non-negatif`);
    }
  }
  if (input.paymentTermDays !== undefined && (!Number.isSafeInteger(input.paymentTermDays) || input.paymentTermDays < 0)) {
    throw validationError("Termin pembayaran harus bilangan bulat non-negatif");
  }
}
