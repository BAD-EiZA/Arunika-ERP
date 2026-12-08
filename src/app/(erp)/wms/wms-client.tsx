"use client";

import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Card,
  EmptyState,
  Field,
  FormGrid,
  Input,
  ListPageShell,
  PageHeader,
  Select,
  StatCard,
  Table,
} from "@/components/ui";
import { MutationError, QueryBoundary } from "@/components/query-state";
import { apiGet, apiPost, formToObject } from "@/lib/api-client";
import {
  Boxes,
  MapPin,
  Package,
  Plus,
  Warehouse,
} from "lucide-react";

type WmsData = {
  bins: Array<{
    id: string;
    warehouseId: string;
    code: string;
    name: string;
    aisle: string | null;
    isActive?: boolean;
  }>;
  balances: Array<{
    id: string;
    binCode: string;
    sku: string;
    quantity: string;
  }>;
  warehouses: Array<{ id: string; code: string; name: string }>;
  products: Array<{ id: string; sku: string; name: string }>;
};

type FormMode = "none" | "bin" | "move";

export function WmsClient() {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ["wms"],
    queryFn: () => apiGet<WmsData>("/api/erp/wms"),
  });
  const mutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      apiPost("/api/erp/wms", body),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["wms"] });
    },
  });
  const data = query.data;
  const [formMode, setFormMode] = useState<FormMode>("none");

  const [selectedWarehouse, setSelectedWarehouse] = useState("");
  const [moveAction, setMoveAction] = useState<"putaway" | "pick">("putaway");
  const movePending = useRef(false);
  const warehouseId = selectedWarehouse || data?.warehouses[0]?.id || "";
  const bins = data?.bins ?? [];
  const eligibleBins = bins.filter((bin) => bin.warehouseId === warehouseId && bin.isActive !== false);
  const balances = data?.balances ?? [];
    
  const stats = useMemo(() => {
    let qty = 0;
    for (const b of balances) {
      qty += Number(b.quantity) || 0;
    }
    return {
      bins: bins.length,
      balances: balances.length,
      warehouses: data?.warehouses.length ?? 0,
      qty,
    };
  }, [bins, balances, data?.warehouses]);

  function toggle(mode: FormMode) {
    setFormMode((m) => (m === mode ? "none" : mode));
  }

  return (
    <ListPageShell>
      <PageHeader
        title="WMS lanjutan"
        description="Bin · putaway · pick"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant={formMode === "move" ? "primary" : "secondary"}
              disabled={mutation.isPending}
              onClick={() => toggle("move")}
            >
              <Package className="mr-1.5 size-4" />
              Putaway / Pick
            </Button>
            <Button
              type="button"
              variant={formMode === "bin" ? "secondary" : "primary"}
              disabled={mutation.isPending}
              onClick={() => toggle("bin")}
            >
              <Plus className="mr-1.5 size-4" />
              {formMode === "bin" ? "Tutup" : "Buat bin"}
            </Button>
          </div>
        }
      />
      <QueryBoundary
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => void query.refetch()}
        loadingLabel="Memuat WMS..."
      >
        {data ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard
                label="Gudang"
                value={stats.warehouses}
                icon={Warehouse}
              />
              <StatCard label="Bin" value={stats.bins} icon={MapPin} />
              <StatCard
                label="Saldo bin"
                value={stats.balances}
                icon={Boxes}
              />
              <StatCard
                label="Qty di bin"
                value={stats.qty}
                icon={Package}
              />
            </div>

            {formMode === "bin" ? (
              <Card title="Buat bin">
                <form
                  className="space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    mutation.mutate(
                      {
                        action: "bin",
                        ...formToObject(form),
                      },
                      {
                        onSuccess: () => {
                          form.reset();
                          setFormMode("none");
                        },
                      },
                    );
                  }}
                >
                  <FormGrid>
                    <Field label="Gudang">
                      <Select
                        name="warehouseId"
                        required
                        defaultValue={data.warehouses[0]?.id}
                      >
                        {data.warehouses.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.code}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Kode bin">
                      <Input name="code" required placeholder="A-01-01" />
                    </Field>
                    <Field label="Nama">
                      <Input name="name" required />
                    </Field>
                    <Field label="Aisle">
                      <Input name="aisle" />
                    </Field>
                  </FormGrid>
                  <MutationError error={mutation.error} />
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" disabled={mutation.isPending}>
                      Simpan bin
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setFormMode("none")}
                    >
                      Batal
                    </Button>
                  </div>
                </form>
              </Card>
            ) : null}

            {formMode === "move" ? (
              <Card title="Putaway / Pick">
                {bins.length === 0 ? (
                  <EmptyState
                    compact
                    icon={MapPin}
                    title="Belum ada bin"
                    message="Buat bin dulu sebelum putaway."
                    action={
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => setFormMode("bin")}
                      >
                        Buat bin
                      </Button>
                    }
                  />
                ) : (
                  <form
                    className="space-y-3"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const form = e.currentTarget;
                      if (movePending.current || mutation.isPending || !form.reportValidity()) return;
                      const body = formToObject(form);
                      if (!eligibleBins.some((bin) => bin.id === body.binId) || !body.productId) return;
                      movePending.current = true;
                      try {
                        await mutation.mutateAsync({ ...body, action: moveAction });
                        setFormMode("none");
                      } catch {
                        // MutationError displays the error; leave the entered values in place.
                      } finally {
                        movePending.current = false;
                      }
                    }}
                  >
                    <p className="text-sm text-muted">Pick mengeluarkan stok dari bin, bukan mengirim barang atau mengurangi stok gudang.</p>
                    <FormGrid>
                      <Field label="Operasi">
                        <Select value={moveAction} onChange={(e) => setMoveAction(e.target.value === "pick" ? "pick" : "putaway")} disabled={mutation.isPending}>
                          <option value="putaway">Putaway</option>
                          <option value="pick">Pick</option>
                        </Select>
                      </Field>
                      <Field label="Gudang">
                        <Select
                          name="warehouseId"
                          required
                          value={warehouseId}
                          onChange={(e) => setSelectedWarehouse(e.target.value)}
                          disabled={mutation.isPending}
                        >
                          {data.warehouses.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.code}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Bin">
                        <Select key={warehouseId} name="binId" required disabled={mutation.isPending}>
                          <option value="">Pilih bin</option>
                          {eligibleBins.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.code}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Produk">
                        <Select name="productId" required disabled={mutation.isPending}>
                          <option value="">Pilih produk</option>
                          {data.products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.sku}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Qty">
                        <Input
                          name="quantity"
                          type="number"
                          step="0.0001"
                          min="0.0001"
                          disabled={mutation.isPending}
                          required
                        />
                      </Field>
                    </FormGrid>
                    {!eligibleBins.length ? <p className="text-sm text-muted">Tidak ada bin aktif di gudang ini.</p> : null}
                    <MutationError error={mutation.error} />
                    <div className="flex flex-wrap gap-2">
                      <Button type="submit" disabled={mutation.isPending || !eligibleBins.length || !data.products.length}>
                        {moveAction === "pick" ? "Pick" : "Putaway"}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={mutation.isPending}
                        onClick={() => setFormMode("none")}
                      >
                        Batal
                      </Button>
                    </div>
                  </form>
                )}
              </Card>
            ) : null}

            <Card title={`Bin (${bins.length})`}>
              {bins.length === 0 ? (
                <EmptyState
                  compact
                  icon={MapPin}
                  title="Belum ada bin"
                  message="Buat lokasi bin di gudang untuk putaway/pick."
                  action={
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setFormMode("bin")}
                    >
                      <Plus className="mr-1.5 size-4" />
                      Buat bin
                    </Button>
                  }
                />
              ) : (
                <>
                  <Table pageSize={20} searchable columnToggle storageKey="wms-bins" exportFileName="wms-bins" headers={["Kode", "Nama", "Aisle"]}>
                    {bins.map((b) => (
                      <tr key={b.id}>
                        <td className="px-3 py-2 font-medium text-[#0F4C75]">
                          {b.code}
                        </td>
                        <td className="px-3 py-2">{b.name}</td>
                        <td className="px-3 py-2">{b.aisle || "—"}</td>
                      </tr>
                    ))}
                  </Table>
                </>
              )}
            </Card>

            <Card title={`Saldo bin (${balances.length})`}>
              {balances.length === 0 ? (
                <EmptyState
                  compact
                  icon={Boxes}
                  title="Belum ada saldo bin"
                  message="Putaway stok ke bin untuk melihat saldo."
                  action={
                    bins.length > 0 ? (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => setFormMode("move")}
                      >
                        Putaway
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <>
                  <Table pageSize={20} searchable columnToggle storageKey="wms-balances" exportFileName="wms-balances" headers={["Bin", "SKU", "Qty"]}>
                    {balances.map((b) => (
                      <tr key={b.id}>
                        <td className="px-3 py-2 font-medium text-[#0F4C75]">
                          {b.binCode}
                        </td>
                        <td className="px-3 py-2">{b.sku}</td>
                        <td className="px-3 py-2 font-semibold tabular-nums">
                          {b.quantity}
                        </td>
                      </tr>
                    ))}
                  </Table>
                </>
              )}
            </Card>
          </>
        ) : null}
      </QueryBoundary>
    </ListPageShell>
  );
}
