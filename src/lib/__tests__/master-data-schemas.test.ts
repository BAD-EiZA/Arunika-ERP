import {
  emptyPartner,
  partnerSchema,
  productSchema,
  toStringRecord,
} from "@/lib/schemas/master-data";

describe("partnerSchema", () => {
  it("requires code and name", () => {
    const r = partnerSchema.safeParse(emptyPartner);
    expect(r.success).toBe(false);
    const paths = r.error?.issues.map((i) => i.path[0]);
    expect(paths).toEqual(expect.arrayContaining(["code", "name"]));
  });

  it("accepts empty optional email/phone and trims", () => {
    const r = partnerSchema.parse({
      code: " CUST-01 ",
      name: " Toko A ",
      email: "",
      phone: "",
    });
    expect(r).toEqual({ code: "CUST-01", name: "Toko A", email: "", phone: "" });
  });

  it("rejects malformed email and phone", () => {
    const r = partnerSchema.safeParse({
      code: "C1",
      name: "A",
      email: "bukan-email",
      phone: "abc",
    });
    expect(r.success).toBe(false);
    expect(r.error?.issues.map((i) => i.path[0]).sort()).toEqual([
      "email",
      "phone",
    ]);
  });
});

describe("productSchema", () => {
  const valid = {
    sku: "BRG-001",
    name: "Kopi",
    unitId: "u1",
    categoryId: "",
    purchasePrice: 1000,
    salePrice: 1500,
    minStock: 0,
    description: "",
  };

  it("accepts a valid product", () => {
    expect(productSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects negative prices and missing unit", () => {
    const r = productSchema.safeParse({ ...valid, unitId: "", salePrice: -1 });
    expect(r.success).toBe(false);
    expect(r.error?.issues.map((i) => i.path[0]).sort()).toEqual([
      "salePrice",
      "unitId",
    ]);
  });
});

it("toStringRecord stringifies values", () => {
  expect(toStringRecord({ a: 1, b: "x", c: null })).toEqual({
    a: "1",
    b: "x",
    c: "",
  });
});
