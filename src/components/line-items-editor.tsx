"use client";

import { Plus, Trash2 } from "lucide-react";
import { Button, Field, NumberInput, Select } from "@/components/ui";

const formatNumber = (n: number) =>
  new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }).format(n);

export type LineItemDraft = {
  key: string;
  productId: string;
  quantity: string;
  unitPrice: string;
  taxAmount: string;
  description: string;
};

export type ProductOption = {
  id: string;
  sku: string;
  name: string;
  purchasePrice?: string;
  salePrice?: string;
};

function newLine(products: ProductOption[], mode: "buy" | "sell"): LineItemDraft {
  const first = products[0];
  const price =
    mode === "buy"
      ? first?.purchasePrice ?? "0"
      : first?.salePrice ?? "0";
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    productId: first?.id ?? "",
    quantity: "1",
    unitPrice: price,
    taxAmount: "0",
    description: "",
  };
}

export function createInitialLines(
  products: ProductOption[],
  mode: "buy" | "sell",
  count = 1,
): LineItemDraft[] {
  return Array.from({ length: Math.max(1, count) }, () => newLine(products, mode));
}

export function LineItemsEditor({
  products,
  mode,
  lines,
  onChange,
}: {
  products: ProductOption[];
  mode: "buy" | "sell";
  lines: LineItemDraft[];
  onChange: (lines: LineItemDraft[]) => void;
}) {
  const update = (key: string, patch: Partial<LineItemDraft>) => {
    onChange(
      lines.map((line) => {
        if (line.key !== key) return line;
        const next = { ...line, ...patch };
        if (patch.productId) {
          const p = products.find((x) => x.id === patch.productId);
          if (p) {
            next.unitPrice =
              mode === "buy" ? p.purchasePrice ?? next.unitPrice : p.salePrice ?? next.unitPrice;
          }
        }
        return next;
      }),
    );
  };

  const lineTotal = (l: LineItemDraft) =>
    (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0) + (Number(l.taxAmount) || 0);
  const grandTotal = lines.reduce((sum, l) => sum + lineTotal(l), 0);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-foreground">
          Item baris
          <span className="ml-2 rounded-full bg-foreground/[0.06] px-2 py-0.5 text-[11px] font-medium text-muted">
            {lines.length}
          </span>
        </p>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => onChange([...lines, newLine(products, mode)])}
        >
          <Plus className="mr-1 size-4" />
          Tambah baris
        </Button>
      </div>

      {lines.map((line, idx) => (
        <div
          key={line.key}
          className="grid gap-3 rounded-xl border border-border bg-surface-secondary/50 p-3 sm:grid-cols-2 xl:grid-cols-12"
        >
          <div className="sm:col-span-2 xl:col-span-4">
            <Field label={`Produk #${idx + 1}`}>
              <Select
                value={line.productId}
                onChange={(e) => update(line.key, { productId: e.target.value })}
                required
                searchable
                placeholder="Cari SKU / nama produk…"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku} — {p.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="xl:col-span-2">
            <Field label="Qty">
              <NumberInput
                aria-label={`Qty baris ${idx + 1}`}
                min={0}
                value={Number(line.quantity) || 0}
                onChange={(v) => update(line.key, { quantity: String(v) })}
              />
            </Field>
          </div>
          <div className="xl:col-span-2">
            <Field label="Harga">
              <NumberInput
                aria-label={`Harga baris ${idx + 1}`}
                min={0}
                currency
                hideSteppers
                value={Number(line.unitPrice) || 0}
                onChange={(v) => update(line.key, { unitPrice: String(v) })}
              />
            </Field>
          </div>
          <div className="xl:col-span-2">
            <Field label="Pajak">
              <NumberInput
                aria-label={`Pajak baris ${idx + 1}`}
                min={0}
                currency
                hideSteppers
                value={Number(line.taxAmount) || 0}
                onChange={(v) => update(line.key, { taxAmount: String(v) })}
              />
            </Field>
          </div>
          <div className="flex items-end justify-between gap-2 sm:col-span-2 xl:col-span-2">
            <div className="pb-2 text-right">
              <div className="text-[11px] text-muted">Subtotal</div>
              <div className="text-sm font-semibold tabular-nums">
                {formatNumber(lineTotal(line))}
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-label={`Hapus baris ${idx + 1}`}
              disabled={lines.length <= 1}
              onClick={() => onChange(lines.filter((l) => l.key !== line.key))}
            >
              <Trash2 className="size-4 text-danger" />
            </Button>
          </div>
        </div>
      ))}

      <div className="flex justify-end">
        <div className="rounded-xl border border-border bg-surface px-4 py-2 text-right">
          <div className="text-xs text-muted">Total (termasuk pajak)</div>
          <div className="text-lg font-semibold tabular-nums text-foreground">
            {formatNumber(grandTotal)}
          </div>
        </div>
      </div>
    </div>
  );
}

export function linesToPayload(lines: LineItemDraft[]) {
  return lines
    .filter((l) => l.productId && Number(l.quantity) > 0)
    .map((l) => ({
      productId: l.productId,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      taxAmount: l.taxAmount || "0",
      description: l.description || undefined,
    }));
}
