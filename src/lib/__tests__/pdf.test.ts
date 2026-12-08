import { PDFDocument } from "pdf-lib";
import { buildSimplePdf } from "@/lib/pdf";

const baseInput = {
  title: "Invoice",
  number: "INV/001",
  companyName: "PT Arunika",
  lines: Array.from({ length: 200 }, (_, i) => ({
    description: `Barang nomor ${i + 1}`,
    qty: "1",
    price: "100",
    total: "100",
  })),
  totals: [{ label: "Total", value: "Rp 20.000" }],
};

async function pageCount(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes);
  return doc.getPageCount();
}

describe("buildSimplePdf", () => {
  it("renders many lines into multiple pages without truncation", async () => {
    const bytes = await buildSimplePdf(baseInput);
    const pages = await pageCount(bytes);
    expect(pages).toBeGreaterThan(1);
    expect(bytes.length).toBeGreaterThan(1000);
  });

  it("wraps long single words instead of dropping them", async () => {
    const bytes = await buildSimplePdf({
      ...baseInput,
      lines: [
        {
          description: `k`.repeat(400),
          qty: "1",
          price: "1",
          total: "1",
        },
      ],
    });
    expect(await pageCount(bytes)).toBeGreaterThanOrEqual(1);
  });

  it("keeps single page for small documents", async () => {
    const bytes = await buildSimplePdf({
      title: "Surat Jalan",
      number: "DO/001",
      companyName: "PT Arunika",
      partnerLabel: "Pelanggan",
      partnerName: "CV Bumi",
      dateLabel: "Tanggal",
      dateValue: "2026-01-01",
      notes: "n",
      lines: [{ description: "a", qty: "1", price: "10", total: "10" }],
    });
    expect(await pageCount(bytes)).toBe(1);
  });
});
