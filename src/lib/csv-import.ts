/**
 * Client-side CSV import helpers: specs per import type, header auto-mapping,
 * row validation, and serialization back to the canonical CSV the API expects.
 * Pure functions — no DOM, no Papa — so they are unit-testable.
 */

export type ImportType = "products" | "customers" | "suppliers" | "opening_stock";

export type FieldKind = "text" | "number" | "email";

export type ImportField = {
  key: string;
  label: string;
  required?: boolean;
  kind?: FieldKind;
  /** Lower-case header names that map to this field automatically. */
  aliases?: string[];
};

export type ImportSpec = {
  label: string;
  fields: ImportField[];
  example: string[][];
};

export const IMPORT_SPECS: Record<ImportType, ImportSpec> = {
  products: {
    label: "Produk",
    fields: [
      { key: "sku", label: "SKU", required: true, aliases: ["kode", "kode barang", "item code"] },
      { key: "name", label: "Nama", required: true, aliases: ["nama", "nama barang", "product name"] },
      { key: "unit", label: "Satuan", aliases: ["satuan", "uom"] },
      { key: "purchasePrice", label: "Harga beli", kind: "number", aliases: ["harga beli", "purchase price", "cost", "hpp"] },
      { key: "salePrice", label: "Harga jual", kind: "number", aliases: ["harga jual", "sale price", "price", "harga"] },
    ],
    example: [["SKU001", "Produk Contoh", "Pcs", "10000", "15000"]],
  },
  customers: {
    label: "Pelanggan",
    fields: [
      { key: "code", label: "Kode", required: true, aliases: ["kode", "kode pelanggan", "customer code"] },
      { key: "name", label: "Nama", required: true, aliases: ["nama", "nama pelanggan", "customer"] },
      { key: "email", label: "Email", kind: "email", aliases: ["e-mail", "surel"] },
      { key: "phone", label: "Telepon", aliases: ["telepon", "telp", "hp", "no hp", "phone number"] },
    ],
    example: [["C001", "Pelanggan A", "a@contoh.com", "0812"]],
  },
  suppliers: {
    label: "Pemasok",
    fields: [
      { key: "code", label: "Kode", required: true, aliases: ["kode", "kode pemasok", "supplier code", "vendor code"] },
      { key: "name", label: "Nama", required: true, aliases: ["nama", "nama pemasok", "supplier", "vendor"] },
      { key: "email", label: "Email", kind: "email", aliases: ["e-mail", "surel"] },
      { key: "phone", label: "Telepon", aliases: ["telepon", "telp", "hp", "no hp", "phone number"] },
    ],
    example: [["S001", "Pemasok A", "s@contoh.com", "0813"]],
  },
  opening_stock: {
    label: "Stok awal",
    fields: [
      { key: "sku", label: "SKU", required: true, aliases: ["kode", "kode barang"] },
      { key: "warehouse", label: "Kode gudang", required: true, aliases: ["gudang", "wh", "kode gudang"] },
      { key: "quantity", label: "Qty", required: true, kind: "number", aliases: ["qty", "jumlah", "kuantitas"] },
      { key: "unitCost", label: "Harga satuan", kind: "number", aliases: ["harga satuan", "unit cost", "cost", "hpp"] },
    ],
    example: [["SKU001", "MAIN", "100", "10000"]],
  },
};

export type Mapping = Record<string, string>; // field key -> source header ("" = not mapped)

const norm = (s: string) => s.trim().toLowerCase().replace(/[_\s]+/g, " ");

export function autoMap(headers: string[], fields: ImportField[]): Mapping {
  const used = new Set<string>();
  const mapping: Mapping = {};
  for (const f of fields) {
    const candidates = [f.key, f.label, ...(f.aliases ?? [])].map(norm);
    const hit = headers.find(
      (h) => !used.has(h) && candidates.includes(norm(h)),
    );
    mapping[f.key] = hit ?? "";
    if (hit) used.add(hit);
  }
  return mapping;
}

/**
 * Normalize "10.000", "10.000,50", "10,5", "Rp 1.500" → "10000", "10000.50", ...
 * Returns null when the text is not a number.
 */
export function normalizeNumber(raw: string): string | null {
  let s = raw.trim().replace(/^rp\.?\s*/i, "").replace(/\s/g, "");
  if (s === "") return "";
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) {
    s = s.replace(/,/g, "");
  } else if (/^-?\d+,\d+$/.test(s)) {
    s = s.replace(",", ".");
  }
  return /^-?\d+(\.\d+)?$/.test(s) ? s : null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type ValidatedRow = {
  /** 1-based line number in the source file (header = line 1). */
  line: number;
  values: Record<string, string>;
  errors: string[];
};

export function validateRows(
  rows: Array<Record<string, string>>,
  mapping: Mapping,
  fields: ImportField[],
): ValidatedRow[] {
  const out: ValidatedRow[] = [];
  rows.forEach((row, i) => {
    const values: Record<string, string> = {};
    const errors: string[] = [];
    for (const f of fields) {
      const src = mapping[f.key];
      let v = src ? String(row[src] ?? "").trim() : "";
      if (!v) {
        if (f.required) errors.push(`${f.label} kosong`);
      } else if (f.kind === "number") {
        const n = normalizeNumber(v);
        if (n === null) errors.push(`${f.label} bukan angka ("${v}")`);
        else if (Number(n) < 0) errors.push(`${f.label} negatif`);
        else v = n;
      } else if (f.kind === "email" && !EMAIL.test(v)) {
        errors.push(`Email tidak valid ("${v}")`);
      }
      values[f.key] = v;
    }
    const empty = Object.values(values).every((v) => !v);
    if (!empty) out.push({ line: i + 2, values, errors });
  });

  // Duplicate key detection (first required field = natural key).
  const key = fields.find((f) => f.required)?.key;
  if (key && fields !== IMPORT_SPECS.opening_stock.fields) {
    const seen = new Map<string, number>();
    for (const r of out) {
      const k = r.values[key]?.toLowerCase();
      if (!k) continue;
      const first = seen.get(k);
      if (first) r.errors.push(`Duplikat dengan baris ${first}`);
      else seen.set(k, r.line);
    }
  }
  return out;
}

function csvCell(v: string) {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function toCsv(header: string[], rows: string[][]) {
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\n");
}

/** Canonical CSV for the API, built from valid rows only. */
export function toCanonicalCsv(rows: ValidatedRow[], fields: ImportField[]) {
  return toCsv(
    fields.map((f) => f.key),
    rows.map((r) => fields.map((f) => r.values[f.key] ?? "")),
  );
}

export function templateCsv(type: ImportType) {
  const spec = IMPORT_SPECS[type];
  return toCsv(
    spec.fields.map((f) => f.key),
    spec.example,
  );
}

/**
 * The API reports "Baris N" against the canonical CSV we sent; rewrite it to
 * the user's original file line.
 */
export function remapServerErrors(errors: string[], sent: ValidatedRow[]) {
  return errors.map((e) =>
    e.replace(/^Baris (\d+)/, (m, n: string) => {
      const row = sent[Number(n) - 2];
      return row ? `Baris ${row.line}` : m;
    }),
  );
}
