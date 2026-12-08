import {
  autoMap,
  IMPORT_SPECS,
  normalizeNumber,
  remapServerErrors,
  templateCsv,
  toCanonicalCsv,
  validateRows,
} from "@/lib/csv-import";

const productFields = IMPORT_SPECS.products.fields;

describe("normalizeNumber", () => {
  it.each([
    ["10000", "10000"],
    ["10.000", "10000"],
    ["1.250.000,50", "1250000.50"],
    ["1,250,000.50", "1250000.50"],
    ["10,5", "10.5"],
    ["Rp 15.000", "15000"],
    ["", ""],
  ])("%s → %s", (raw, out) => {
    expect(normalizeNumber(raw)).toBe(out);
  });

  it("returns null for text", () => {
    expect(normalizeNumber("abc")).toBeNull();
  });
});

describe("autoMap", () => {
  it("maps exact keys and Indonesian aliases", () => {
    expect(
      autoMap(["Kode", "Nama Barang", "Harga Jual", "lain"], productFields),
    ).toEqual({
      sku: "Kode",
      name: "Nama Barang",
      unit: "",
      purchasePrice: "",
      salePrice: "Harga Jual",
    });
  });
});

describe("validateRows", () => {
  const mapping = autoMap(
    ["sku", "name", "unit", "purchasePrice", "salePrice"],
    productFields,
  );

  it("flags missing required, bad numbers, duplicates and skips blank rows", () => {
    const rows = validateRows(
      [
        { sku: "A1", name: "Kopi", unit: "Pcs", purchasePrice: "1.000", salePrice: "1500" },
        { sku: "", name: "", unit: "", purchasePrice: "", salePrice: "" },
        { sku: "A2", name: "", unit: "", purchasePrice: "x", salePrice: "" },
        { sku: "a1", name: "Dup", unit: "", purchasePrice: "", salePrice: "" },
      ],
      mapping,
      productFields,
    );
    expect(rows.map((r) => r.line)).toEqual([2, 4, 5]);
    expect(rows[0]).toMatchObject({ errors: [], values: { purchasePrice: "1000" } });
    expect(rows[1].errors).toEqual(["Nama kosong", 'Harga beli bukan angka ("x")']);
    expect(rows[2].errors).toEqual(["Duplikat dengan baris 2"]);
  });

  it("validates email for partners", () => {
    const fields = IMPORT_SPECS.customers.fields;
    const rows = validateRows(
      [{ code: "C1", name: "A", email: "salah", phone: "" }],
      autoMap(["code", "name", "email", "phone"], fields),
      fields,
    );
    expect(rows[0].errors).toEqual(['Email tidak valid ("salah")']);
  });
});

it("toCanonicalCsv quotes cells and remapServerErrors restores file lines", () => {
  const rows = [
    { line: 3, values: { code: "C1", name: 'A, "B"', email: "", phone: "" }, errors: [] },
    { line: 7, values: { code: "C2", name: "Z", email: "", phone: "" }, errors: [] },
  ];
  expect(toCanonicalCsv(rows, IMPORT_SPECS.customers.fields)).toBe(
    'code,name,email,phone\nC1,"A, ""B""",,\nC2,Z,,',
  );
  expect(remapServerErrors(["Baris 3: duplikat", "lain"], rows)).toEqual([
    "Baris 7: duplikat",
    "lain",
  ]);
});

it("templateCsv has header + example", () => {
  expect(templateCsv("opening_stock")).toBe(
    "sku,warehouse,quantity,unitCost\nSKU001,MAIN,100,10000",
  );
});
