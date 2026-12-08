"use client";

import { useMemo, useState } from "react";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  FilterChips,
  FormGrid,
  Input,
  ListPageShell,
  PageHeader,
  Select,
  StatCard,
} from "@/components/ui";
import { MutationError, QueryBoundary } from "@/components/query-state";
import {
  useInvoicesQuery,
  useIssueInvoiceMutation,
} from "@/hooks/use-erp-queries";
import { DataTable, type DataColumn } from "@/components/data-table";
import { formatDateId } from "@/lib/dates";
import { formatIdr } from "@/lib/money";
import { cn } from "@/lib/cn";
import {
  AlertTriangle,
  FileText,
  Plus,
  Receipt,
  Truck,
  Wallet,
} from "lucide-react";

type InvFilter = "ALL" | "OPEN" | "OVERDUE" | "PAID";

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

function isOverdue(dueDate: string | null, balance: string | number) {
  const bal = Number(balance) || 0;
  if (bal <= 0 || !dueDate) return false;
  return new Date(dueDate) < startOfToday();
}

function invTone(
  status: string,
  overdue: boolean,
): "default" | "success" | "warning" | "danger" {
  if (overdue) return "danger";
  const s = status.toUpperCase();
  if (s === "PAID" || s === "CLOSED") return "success";
  if (s === "PARTIAL" || s === "OPEN" || s === "POSTED") return "warning";
  if (s === "VOID" || s === "CANCELLED") return "danger";
  return "default";
}

export function InvoicesClient() {
  const query = useInvoicesQuery();
  const mutation = useIssueInvoiceMutation();
  const data = query.data;
  const [showIssue, setShowIssue] = useState(false);
  const [filter, setFilter] = useState<InvFilter>("ALL");

  const invoices = data?.invoices ?? [];

  const stats = useMemo(() => {
    let openCount = 0;
    let openBalance = 0;
    let overdueCount = 0;
    let paidCount = 0;
    for (const inv of invoices) {
      const bal = Number(inv.balance) || 0;
      if (bal > 0) {
        openCount += 1;
        openBalance += bal;
        if (isOverdue(inv.dueDate, inv.balance)) overdueCount += 1;
      } else {
        paidCount += 1;
      }
    }
    return { openCount, openBalance, overdueCount, paidCount };
  }, [invoices]);

  const filtered = useMemo(() => {
    return invoices.filter((inv) => {
      const bal = Number(inv.balance) || 0;
      if (filter === "OPEN") return bal > 0;
      if (filter === "OVERDUE") return isOverdue(inv.dueDate, inv.balance);
      if (filter === "PAID") return bal <= 0;
      return true;
    });
  }, [invoices, filter]);

  const invoiceColumns = useMemo<DataColumn<(typeof invoices)[number]>[]>(
    () => [
      {
        id: "number",
        header: "Nomor",
        value: (inv) => inv.number,
        hideable: false,
        cell: (inv) => (
          <a
            className="font-medium text-[#0F4C75] underline decoration-[#0F4C75]/30 underline-offset-2 hover:decoration-[#0F4C75]"
            href={`/api/erp/pdf/invoice/${inv.id}`}
            target="_blank"
            rel="noreferrer"
          >
            {inv.number}
          </a>
        ),
      },
      { id: "customer", header: "Pelanggan", value: (inv) => inv.customer.name },
      {
        id: "total",
        header: "Total",
        align: "right",
        value: (inv) => Number(inv.total) || 0,
        cell: (inv) => formatIdr(inv.total),
      },
      {
        id: "balance",
        header: "Saldo",
        align: "right",
        value: (inv) => Number(inv.balance) || 0,
        cell: (inv) => {
          const bal = Number(inv.balance) || 0;
          const overdue = isOverdue(inv.dueDate, inv.balance);
          return (
            <span
              className={cn(
                bal > 0 ? "font-semibold text-foreground" : "text-muted",
                overdue && "text-danger",
              )}
            >
              {formatIdr(inv.balance)}
            </span>
          );
        },
      },
      {
        id: "status",
        header: "Status",
        value: (inv) => (isOverdue(inv.dueDate, inv.balance) ? "OVERDUE" : inv.status),
        cell: (inv) => {
          const overdue = isOverdue(inv.dueDate, inv.balance);
          return (
            <Badge tone={invTone(inv.status, overdue)}>
              {overdue ? "OVERDUE" : inv.status}
            </Badge>
          );
        },
      },
      {
        id: "dueDate",
        header: "Jatuh tempo",
        value: (inv) => inv.dueDate ?? "",
        cell: (inv) => (
          <span
            className={cn(
              isOverdue(inv.dueDate, inv.balance) && "font-medium text-danger",
            )}
          >
            {formatDateId(inv.dueDate)}
          </span>
        ),
      },
    ],
    [],
  );

  return (
    <ListPageShell>
      <PageHeader
        title="Invoice penjualan"
        description="Terbitkan dari delivery · pantau saldo & jatuh tempo"
        actions={
          <Button
            type="button"
            onClick={() => setShowIssue((v) => !v)}
            variant={showIssue ? "secondary" : "primary"}
          >
            <Plus className="mr-1.5 size-4" />
            {showIssue ? "Tutup form" : "Terbitkan"}
            {data && data.openDeliveries.length > 0 ? (
              <span className="ml-1.5 rounded-full bg-white/20 px-1.5 py-0.5 text-[10px]">
                {data.openDeliveries.length}
              </span>
            ) : null}
          </Button>
        }
      />

      <QueryBoundary
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => void query.refetch()}
        loadingLabel="Memuat invoice..."
      >
        {data ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard
                label="Terbuka"
                value={stats.openCount}
                icon={FileText}
                hint="Saldo > 0"
              />
              <StatCard
                label="Saldo piutang"
                value={formatIdr(stats.openBalance)}
                icon={Wallet}
              />
              <StatCard
                label="Jatuh tempo"
                value={stats.overdueCount}
                icon={AlertTriangle}
                hint="Lewat due date"
              />
              <StatCard
                label="Lunas"
                value={stats.paidCount}
                icon={Receipt}
              />
            </div>

            {showIssue ? (
              <Card title="Terbitkan dari delivery">
                {data.openDeliveries.length === 0 ? (
                  <EmptyState
                    compact
                    icon={Truck}
                    title="Tidak ada delivery siap"
                    message="Selesaikan pengiriman dulu sebelum menerbitkan invoice."
                  />
                ) : (
                  <form
                    className="space-y-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const fd = new FormData(e.currentTarget);
                      mutation.mutate(
                        {
                          deliveryOrderId: String(
                            fd.get("deliveryOrderId") ?? "",
                          ),
                          taxRate: String(fd.get("taxRate") ?? "11"),
                        },
                        { onSuccess: () => setShowIssue(false) },
                      );
                    }}
                  >
                    <FormGrid>
                      <Field label="Delivery">
                        <Select name="deliveryOrderId" required>
                          {data.openDeliveries.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.number} — {d.customerName}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Tarif PPN %" hint="Persentase PPN keluaran yang dikenakan pada invoice ini. Kosongkan atau isi 0 untuk transaksi non-PPN.">
                        <Input
                          name="taxRate"
                          type="number"
                          step="0.01"
                          defaultValue="11"
                        />
                      </Field>
                    </FormGrid>
                    <MutationError error={mutation.error} />
                    <Button type="submit" disabled={mutation.isPending}>
                      {mutation.isPending
                        ? "Menerbitkan..."
                        : "Issue invoice"}
                    </Button>
                  </form>
                )}
              </Card>
            ) : null}

            <Card
              title={`Daftar invoice (${filtered.length}${
                filter !== "ALL" ? ` / ${invoices.length}` : ""
              })`}
            >
              <div className="mb-4">
                <FilterChips
                  value={filter}
                  onChange={setFilter}
                  options={[
                    { id: "ALL" as const, label: "Semua", count: invoices.length },
                    {
                      id: "OPEN" as const,
                      label: "Terbuka",
                      count: stats.openCount,
                    },
                    {
                      id: "OVERDUE" as const,
                      label: "Overdue",
                      count: stats.overdueCount,
                    },
                    {
                      id: "PAID" as const,
                      label: "Lunas",
                      count: stats.paidCount,
                    },
                  ]}
                />
              </div>

              {filtered.length === 0 ? (
                <EmptyState
                  compact
                  icon={Receipt}
                  title={
                    filter === "ALL"
                      ? "Belum ada invoice"
                      : "Tidak ada di filter ini"
                  }
                  message={
                    filter === "ALL"
                      ? "Terbitkan invoice dari delivery yang sudah dikirim."
                      : "Coba filter lain atau terbitkan invoice baru."
                  }
                  action={
                    filter === "ALL" ? (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => setShowIssue(true)}
                      >
                        Terbitkan
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <DataTable
                  aria-label="Daftar invoice"
                  data={filtered}
                  columns={invoiceColumns}
                  getRowId={(inv) => inv.id}
                  searchable
                  searchPlaceholder="Cari nomor / pelanggan…"
                  pageSize={20}
                  storageKey="invoices"
                  exportFileName="invoice-penjualan"
                />
              )}
            </Card>
          </>
        ) : null}
      </QueryBoundary>
    </ListPageShell>
  );
}
