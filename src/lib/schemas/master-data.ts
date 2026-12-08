import { z } from "zod";

/**
 * Client-side form schemas for master data.
 * Messages are in Indonesian since they are shown inline under each field.
 */

const code = (label: string) =>
  z
    .string()
    .trim()
    .min(1, `${label} wajib diisi`)
    .max(32, `${label} maksimal 32 karakter`)
    .regex(/^[A-Za-z0-9._\-/]+$/, `${label} hanya boleh huruf, angka, . _ - /`);

const requiredText = (label: string, max = 160) =>
  z
    .string()
    .trim()
    .min(1, `${label} wajib diisi`)
    .max(max, `${label} maksimal ${max} karakter`);

const optionalEmail = z
  .string()
  .trim()
  .refine((v) => v === "" || z.email().safeParse(v).success, {
    message: "Format email tidak valid",
  });

const optionalPhone = z
  .string()
  .trim()
  .refine((v) => v === "" || /^[0-9+\-\s().]{6,20}$/.test(v), {
    message: "Nomor telepon tidak valid (6–20 digit)",
  });

const nonNegative = (label: string) =>
  z
    .number({ error: `${label} harus berupa angka` })
    .min(0, `${label} tidak boleh negatif`);

export const partnerSchema = z.object({
  code: code("Kode"),
  name: requiredText("Nama"),
  email: optionalEmail,
  phone: optionalPhone,
});
export type PartnerForm = z.infer<typeof partnerSchema>;
export const emptyPartner: PartnerForm = {
  code: "",
  name: "",
  email: "",
  phone: "",
};

export const productSchema = z.object({
  sku: code("SKU"),
  name: requiredText("Nama"),
  unitId: z.string().min(1, "Pilih satuan"),
  categoryId: z.string(),
  purchasePrice: nonNegative("Harga beli"),
  salePrice: nonNegative("Harga jual"),
  minStock: nonNegative("Min stok"),
  description: z.string().trim().max(500, "Deskripsi maksimal 500 karakter"),
});
export type ProductForm = z.infer<typeof productSchema>;

export const categorySchema = z.object({
  code: code("Kode"),
  name: requiredText("Nama", 80),
});
export type CategoryForm = z.infer<typeof categorySchema>;

/** API mutations take string records — stringify every value. */
export function toStringRecord(values: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(values).map(([k, v]) => [k, v == null ? "" : String(v)]),
  ) as Record<string, string>;
}
