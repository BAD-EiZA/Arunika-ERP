"use client";

import { useMemo, useState } from "react";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  FormGrid,
  FormSection,
  ListPageShell,
  PageHeader,
  PaginationBar,
  SearchInput,
  StatCard,
  Table,
} from "@/components/ui";
import { MutationError, QueryBoundary } from "@/components/query-state";
import {
  useCreateCategoryMutation,
  useCreateProductMutation,
  useProductsQuery,
} from "@/hooks/use-erp-queries";
import { AppDropdown, toast } from "@/components/heroui-kit";
import {
  FormNumber,
  FormSelect,
  FormText,
  useDiscardGuard,
  useUnsavedChangesWarning,
  useZodForm,
} from "@/components/form-kit";
import {
  categorySchema,
  productSchema,
  toStringRecord,
  type CategoryForm,
  type ProductForm,
} from "@/lib/schemas/master-data";
import { formatIdr } from "@/lib/money";
import { cn } from "@/lib/cn";
import { FolderTree, Package, Plus, Tags } from "lucide-react";

const PAGE_SIZE = 20;

type FormMode = "none" | "product" | "category";

export function ProductsClient() {
  const [page, setPage] = useState(1);
  const [formMode, setFormMode] = useState<FormMode>("none");
  const [search, setSearch] = useState("");
  const query = useProductsQuery(page, PAGE_SIZE);
  const createProduct = useCreateProductMutation();
  const createCategory = useCreateCategoryMutation();
  const data = query.data;

  const pageStats = useMemo(() => {
    const list = data?.products ?? [];
    return {
      archived: list.filter((p) => p.isArchived).length,
      active: list.filter((p) => !p.isArchived).length,
    };
  }, [data?.products]);

  const visible = useMemo(() => {
    const list = data?.products ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (p) =>
        p.sku.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        (p.category?.name ?? "").toLowerCase().includes(q),
    );
  }, [data?.products, search]);

  return (
    <ListPageShell>
      <PageHeader
        title="Produk"
        description="SKU, harga, kategori, dan status inventori"
        crumbs={[
          { label: "ERP", href: "/dashboard" },
          { label: "Master", href: "/master-data/products" },
          { label: "Produk" },
        ]}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={formMode !== "none"}
              onClick={() => setFormMode("category")}
            >
              <Tags className="mr-1.5 size-4" />
              Kategori
            </Button>
            <Button
              type="button"
              disabled={formMode !== "none"}
              onClick={() => setFormMode("product")}
            >
              <Plus className="mr-1.5 size-4" />
              Tambah produk
            </Button>
          </div>
        }
      />

      <QueryBoundary
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => void query.refetch()}
        loadingLabel="Memuat produk..."
      >
        {data ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard
                label="Total produk"
                value={data.total}
                icon={Package}
              />
              <StatCard
                label="Kategori"
                value={data.categories.length}
                icon={FolderTree}
              />
              <StatCard
                label="Aktif (halaman)"
                value={pageStats.active}
                hint="Di halaman ini"
              />
              <StatCard
                label="Arsip (halaman)"
                value={pageStats.archived}
                hint="Di halaman ini"
              />
            </div>

            {formMode === "product" ? (
              <Card title="Tambah produk">
                <ProductCreateForm
                  units={data.units}
                  categories={data.categories}
                  mutation={createProduct}
                  onDone={() => {
                    setPage(1);
                    setFormMode("none");
                  }}
                  onCancel={() => setFormMode("none")}
                />
              </Card>
            ) : null}

            {formMode === "category" ? (
              <Card title="Tambah kategori">
                <CategoryCreateForm
                  mutation={createCategory}
                  onDone={() => setFormMode("none")}
                  onCancel={() => setFormMode("none")}
                />
              </Card>
            ) : null}

            <Card
              title={`Daftar produk (${
                search ? `${visible.length} cocok` : data.total
              })`}
            >
              <SearchInput
                className="mb-4 max-w-sm"
                placeholder="Cari SKU / nama di halaman ini..."
                value={search}
                onChange={setSearch}
              />

              {visible.length === 0 ? (
                <EmptyState
                  compact
                  icon={Package}
                  title={
                    data.products.length === 0
                      ? "Belum ada produk"
                      : "Tidak cocok di halaman ini"
                  }
                  message={
                    data.products.length === 0
                      ? "Tambah produk STOCK untuk stok, SO, dan POS."
                      : "Ubah kata kunci atau ganti halaman."
                  }
                  action={
                    data.products.length === 0 ? (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => setFormMode("product")}
                      >
                        <Plus className="mr-1.5 size-4" />
                        Tambah produk
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <>
                  <Table
                    headers={[
                      "SKU",
                      "Nama",
                      "Satuan",
                      "Beli",
                      "Jual",
                      "Status",
                      "Aksi",
                    ]}
                  >
                    {visible.map((p) => (
                      <tr
                        key={p.id}
                        className={cn(p.isArchived && "opacity-60")}
                      >
                        <td className="px-3 py-2 font-medium text-[#0F4C75]">
                          {p.sku}
                        </td>
                        <td className="px-3 py-2">
                          <div>{p.name}</div>
                          {p.category?.name ? (
                            <div className="text-[11px] text-muted">
                              {p.category.name}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-3 py-2">{p.unit.symbol}</td>
                        <td className="px-3 py-2 tabular-nums">
                          {formatIdr(p.purchasePrice)}
                        </td>
                        <td className="px-3 py-2 font-semibold tabular-nums text-[#0F4C75]">
                          {formatIdr(p.salePrice)}
                        </td>
                        <td className="px-3 py-2">
                          <Badge tone={p.isArchived ? "danger" : "success"}>
                            {p.isArchived ? "Arsip" : p.type}
                          </Badge>
                        </td>
                        <td className="px-3 py-2">
                          <AppDropdown
                            label={
                              <Button type="button" variant="ghost">
                                ···
                              </Button>
                            }
                            items={[
                              {
                                key: "copy",
                                label: "Salin SKU",
                                onAction: () => {
                                  void navigator.clipboard?.writeText(p.sku);
                                  toast.success(`SKU ${p.sku} disalin`);
                                },
                              },
                              {
                                key: "info",
                                label: "Detail",
                                onAction: () => toast.info(p.name),
                              },
                            ]}
                          />
                        </td>
                      </tr>
                    ))}
                  </Table>
                  {!search ? (
                    <PaginationBar
                      page={data.page}
                      totalPages={data.totalPages}
                      total={data.total}
                      limit={data.limit}
                      disabled={query.isFetching}
                      onPageChange={setPage}
                    />
                  ) : (
                    <p className="mt-3 text-xs text-muted">
                      Filter hanya di halaman ini — hapus pencarian untuk
                      paginasi penuh.
                    </p>
                  )}
                </>
              )}
            </Card>
          </>
        ) : null}
      </QueryBoundary>
    </ListPageShell>
  );
}

type CreateMutation = {
  mutate: (
    body: Record<string, string>,
    opts?: { onSuccess?: () => void },
  ) => void;
  isPending: boolean;
  error: unknown;
};

function FormActions({
  pending,
  submitLabel,
  isDirty,
  onCancel,
  variant,
}: {
  pending: boolean;
  submitLabel: string;
  isDirty: boolean;
  onCancel: () => void;
  variant?: "secondary";
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="submit" variant={variant} disabled={pending}>
        {pending ? "Menyimpan..." : submitLabel}
      </Button>
      <Button type="button" variant="ghost" onClick={onCancel}>
        Batal
      </Button>
      {isDirty ? (
        <span className="text-xs text-muted">Ada perubahan belum disimpan</span>
      ) : null}
    </div>
  );
}

function ProductCreateForm({
  units,
  categories,
  mutation,
  onDone,
  onCancel,
}: {
  units: Array<{ id: string; name: string; symbol: string }>;
  categories: Array<{ id: string; name: string }>;
  mutation: CreateMutation;
  onDone: () => void;
  onCancel: () => void;
}) {
  const defaults: ProductForm = {
    sku: "",
    name: "",
    unitId: units[0]?.id ?? "",
    categoryId: "",
    purchasePrice: 0,
    salePrice: 0,
    minStock: 0,
    description: "",
  };
  const { control, handleSubmit, formState, watch } = useZodForm(
    productSchema,
    defaults,
  );
  useUnsavedChangesWarning(formState.isDirty);
  const { guard, dialog } = useDiscardGuard(formState.isDirty);
  const purchase = Number(watch("purchasePrice") ?? 0);
  const sale = Number(watch("salePrice") ?? 0);
  const margin = sale > 0 ? ((sale - purchase) / sale) * 100 : null;

  const onSubmit = handleSubmit((values) => {
    mutation.mutate(toStringRecord(values), {
      onSuccess: () => {
        toast.success(`Produk ${values.name} disimpan`);
        onDone();
      },
    });
  });

  return (
    <form className="space-y-3" noValidate onSubmit={onSubmit}>
      <div className="space-y-6">
        <FormSection
          legend="Identitas produk"
          description="Informasi dasar untuk mengenali produk."
        >
          <FormText
            control={control}
            name="sku"
            label="SKU"
            required
            placeholder="mis. BRG-001"
            hint="Kode unik produk, mis. BRG-001. Dipakai untuk pencarian cepat di POS dan dokumen."
          />
          <FormText control={control} name="name" label="Nama" required />
          <FormSelect control={control} name="unitId" label="Satuan" required>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.symbol} — {u.name}
              </option>
            ))}
          </FormSelect>
          <FormSelect control={control} name="categoryId" label="Kategori">
            <option value="">—</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </FormSelect>
        </FormSection>
        <FormSection
          legend="Harga & stok"
          description="Harga default saat membuat PO dan sales order."
        >
          <FormNumber
            control={control}
            name="purchasePrice"
            label="Harga beli"
            min={0}
            currency
            hideSteppers
          />
          <div className="space-y-1">
            <FormNumber
              control={control}
              name="salePrice"
              label="Harga jual"
              min={0}
              currency
              hideSteppers
            />
            {margin !== null ? (
              <p
                className={cn(
                  "text-xs",
                  margin < 0 ? "text-danger" : "text-muted",
                )}
              >
                Margin {margin.toLocaleString("id-ID", { maximumFractionDigits: 1 })}%
                {margin < 0 ? " — harga jual di bawah harga beli" : ""}
              </p>
            ) : null}
          </div>
          <FormNumber
            control={control}
            name="minStock"
            label="Min stok"
            min={0}
            hint="Jika saldo stok di bawah angka ini, produk ditandai “Menipis” di halaman Stok dan masuk saran MRP."
          />
          <FormText control={control} name="description" label="Deskripsi" />
        </FormSection>
      </div>
      <MutationError error={mutation.error} />
      <FormActions
        pending={mutation.isPending}
        submitLabel="Simpan produk"
        isDirty={formState.isDirty}
        onCancel={() => guard(onCancel)}
      />
      {dialog}
    </form>
  );
}

function CategoryCreateForm({
  mutation,
  onDone,
  onCancel,
}: {
  mutation: CreateMutation;
  onDone: () => void;
  onCancel: () => void;
}) {
  const defaults: CategoryForm = { code: "", name: "" };
  const { control, handleSubmit, formState } = useZodForm(
    categorySchema,
    defaults,
  );
  const { guard, dialog } = useDiscardGuard(formState.isDirty);

  const onSubmit = handleSubmit((values) => {
    mutation.mutate(toStringRecord(values), {
      onSuccess: () => {
        toast.success(`Kategori ${values.name} disimpan`);
        onDone();
      },
    });
  });

  return (
    <form className="space-y-3" noValidate onSubmit={onSubmit}>
      <FormGrid>
        <FormText control={control} name="code" label="Kode" required />
        <FormText control={control} name="name" label="Nama" required />
      </FormGrid>
      <MutationError error={mutation.error} />
      <FormActions
        pending={mutation.isPending}
        submitLabel="Simpan kategori"
        variant="secondary"
        isDirty={formState.isDirty}
        onCancel={() => guard(onCancel)}
      />
      {dialog}
    </form>
  );
}
