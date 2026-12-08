"use client";

/**
 * DataTable — TanStack Table v9 (headless logic) rendered with HeroUI Table.
 *
 * Features: click-to-sort (Shift+click for multi-sort), global search,
 * column show/hide (persisted per `storageKey`), CSV export of the filtered
 * rows, client pagination and row selection with a bulk-action toolbar.
 */
import { useMemo, useState, type ReactNode } from "react";
import {
  columnFilteringFeature,
  columnVisibilityFeature,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  globalFilteringFeature,
  rowPaginationFeature,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type ColumnDef,
  type PaginationState,
  type SortingState,
  type ColumnVisibilityState as VisibilityState,
  type RowData,
} from "@tanstack/react-table";
import {
  Button as HeroButton,
  Checkbox,
  Dropdown,
  Label,
  Table as HeroTable,
  Toolbar,
} from "@heroui/react";
import { Columns3, Download, SearchX } from "lucide-react";
import { cn } from "@/lib/cn";
import { SearchInput } from "@/components/ui-advanced";

/* ------------------------------------------------------------------ */
/* Public column config                                                */
/* ------------------------------------------------------------------ */

export type DataColumn<T extends RowData> = {
  id: string;
  header: string;
  /** Primitive used for sorting, searching and CSV export. */
  value?: (row: T) => string | number | null | undefined;
  /** Custom cell renderer (defaults to the value). */
  cell?: (row: T) => ReactNode;
  sortable?: boolean;
  /** Allow hiding from the "Kolom" menu (default true, except the first column). */
  hideable?: boolean;
  /** Hidden by default. */
  hidden?: boolean;
  align?: "left" | "right" | "center";
  className?: string;
  /** Exclude from CSV export (e.g. action buttons). */
  exportable?: boolean;
};

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/** Parses "Rp 1.234.567,50", "12,5%", "-3" (Indonesian format) → number. */
export function parseLocaleNumber(text: string): number | null {
  const t = text.replace(/Rp|IDR|%|\s/gi, "");
  if (!t || !/^[-(]?[\d.,]+\)?$/.test(t)) return null;
  const negative = t.startsWith("-") || t.startsWith("(");
  const n = Number(t.replace(/[-()]/g, "").replace(/\./g, "").replace(",", "."));
  if (Number.isNaN(n)) return null;
  return negative ? -n : n;
}

type Primitive = string | number | null | undefined;

function compareValues(a: Primitive, b: Primitive): number {
  if (a == null || a === "") return b == null || b === "" ? 0 : 1;
  if (b == null || b === "") return -1;
  const na = typeof a === "number" ? a : parseLocaleNumber(String(a));
  const nb = typeof b === "number" ? b : parseLocaleNumber(String(b));
  if (na != null && nb != null) return na - nb;
  return String(a).localeCompare(String(b), "id", { numeric: true, sensitivity: "base" });
}

function csvEscape(v: Primitive) {
  const s = v == null ? "" : String(v);
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function downloadCsv(filename: string, header: string[], rows: Primitive[][]) {
  const body = [header, ...rows].map((r) => r.map(csvEscape).join(",")).join("\r\n");
  // BOM so Excel opens UTF-8 correctly.
  const blob = new Blob(["﻿" + body], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function readVisibility(key?: string): VisibilityState | null {
  if (!key || typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(`arunika.table.${key}.cols`);
    return raw ? (JSON.parse(raw) as VisibilityState) : null;
  } catch {
    return null;
  }
}

const features = tableFeatures({
  columnFilteringFeature,
  globalFilteringFeature,
  columnVisibilityFeature,
  rowSortingFeature,
  rowPaginationFeature,
  filteredRowModel: createFilteredRowModel(),
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
});

const NO_PAGINATION = 1_000_000;

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export function DataTable<T extends RowData>({
  data,
  columns,
  getRowId,
  "aria-label": ariaLabel = "Tabel data",
  searchable,
  searchPlaceholder = "Cari di tabel…",
  pageSize,
  storageKey,
  exportFileName,
  columnToggle = true,
  toolbar,
  selectable,
  bulkActions,
  emptyMessage = "Tidak ada baris yang cocok dengan pencarian.",
  className,
}: {
  data: T[];
  columns: DataColumn<T>[];
  getRowId: (row: T, index: number) => string;
  "aria-label"?: string;
  /** Show a search box that filters across all columns. */
  searchable?: boolean;
  searchPlaceholder?: string;
  /** Client-side page size; omit to show all rows. */
  pageSize?: number;
  /** Persist hidden columns in localStorage under this key. */
  storageKey?: string;
  /** Enables the "Ekspor CSV" button. */
  exportFileName?: string;
  /** Show the "Kolom" visibility menu (default true when > 3 columns). */
  columnToggle?: boolean;
  /** Extra controls rendered at the left of the toolbar (e.g. FilterChips). */
  toolbar?: ReactNode;
  selectable?: boolean;
  bulkActions?: (ids: string[], clear: () => void) => ReactNode;
  emptyMessage?: string;
  className?: string;
}) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [globalFilter, setGlobalFilter] = useState("");
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: pageSize ?? NO_PAGINATION,
  });
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>(() => {
    const stored = readVisibility(storageKey);
    if (stored) return stored;
    return Object.fromEntries(columns.filter((c) => c.hidden).map((c) => [c.id, false]));
  });
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const columnDefs = useMemo(
    () =>
      columns.map(
        (c) =>
          ({
            id: c.id,
            header: c.header,
            accessorFn: (row: T) => (c.value ? c.value(row) : undefined),
            enableSorting: c.sortable !== false && Boolean(c.value),
            enableHiding: c.hideable ?? true,
            sortFn: (a, b, id) =>
              compareValues(a.getValue(id) as Primitive, b.getValue(id) as Primitive),
          }) as ColumnDef<typeof features, T>,
      ),
    [columns],
  );

  const table = useTable({
    features,
    columns: columnDefs,
    data,
    getRowId: (row: T, index: number) => getRowId(row, index),
    state: { sorting, globalFilter, pagination, columnVisibility },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onPaginationChange: setPagination,
    onColumnVisibilityChange: (updater) => {
      setColumnVisibility((prev: VisibilityState) => {
        const next = typeof updater === "function" ? updater(prev) : updater;
        if (storageKey) {
          try {
            localStorage.setItem(`arunika.table.${storageKey}.cols`, JSON.stringify(next));
          } catch {
            /* ignore */
          }
        }
        return next;
      });
    },
    globalFilterFn: (row, columnId, filterValue) => {
      const v = row.getValue(columnId);
      if (v == null) return false;
      return String(v).toLowerCase().includes(String(filterValue).toLowerCase());
    },
    getColumnCanGlobalFilter: () => true,
    enableMultiSort: true,
    autoResetPageIndex: true,
  });

  const colById = useMemo(() => new Map(columns.map((c) => [c.id, c])), [columns]);
  const visibleColumns = table.getVisibleLeafColumns();
  const rows = table.getRowModel().rows;
  const filteredCount = table.getFilteredRowModel().rows.length;
  const pageCount = table.getPageCount();
  const hideableColumns = table.getAllLeafColumns().filter((c) => c.getCanHide());
  const showToggle = columnToggle && columns.length > 3 && hideableColumns.length > 0;

  const visibleIds = new Set(rows.map((r) => r.id));
  const selectedIds = Array.from(selected).filter((id) => visibleIds.has(id));
  const clear = () => setSelected(new Set());

  const sortDescriptor = sorting[0]
    ? { column: sorting[0].id, direction: sorting[0].desc ? ("descending" as const) : ("ascending" as const) }
    : undefined;

  const exportCsv = () => {
    const cols = visibleColumns
      .map((c) => colById.get(c.id))
      .filter((c): c is DataColumn<T> => Boolean(c && c.value && c.exportable !== false));
    const all = table.getSortedRowModel().rows;
    downloadCsv(
      exportFileName ?? "export",
      cols.map((c) => c.header),
      all.map((r) => cols.map((c) => c.value!(r.original))),
    );
  };

  const hasToolbar = toolbar || searchable || showToggle || exportFileName;

  return (
    <div className={cn("space-y-3", className)}>
      {hasToolbar ? (
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">{toolbar}</div>
          <div className="flex flex-wrap items-center gap-2 lg:justify-end">
            {searchable ? (
              <SearchInput
                className="w-full sm:w-64"
                placeholder={searchPlaceholder}
                value={globalFilter}
                onChange={(v) => table.setGlobalFilter(v)}
              />
            ) : null}
            {showToggle ? (
              <Dropdown>
                <HeroButton size="sm" variant="secondary" aria-label="Atur kolom">
                  <Columns3 className="size-4" />
                  <span className="hidden sm:inline">Kolom</span>
                </HeroButton>
                <Dropdown.Popover placement="bottom end">
                  <Dropdown.Menu
                    aria-label="Kolom yang ditampilkan"
                    selectionMode="multiple"
                    selectedKeys={new Set(hideableColumns.filter((c) => c.getIsVisible()).map((c) => c.id))}
                    onSelectionChange={(keys) => {
                      const on = keys === "all" ? null : new Set(Array.from(keys, String));
                      table.setColumnVisibility(
                        Object.fromEntries(
                          hideableColumns.map((c) => [c.id, on ? on.has(c.id) : true]),
                        ),
                      );
                    }}
                  >
                    {hideableColumns.map((c) => (
                      <Dropdown.Item key={c.id} id={c.id} textValue={colById.get(c.id)?.header ?? c.id}>
                        <Dropdown.ItemIndicator />
                        <Label>{colById.get(c.id)?.header ?? c.id}</Label>
                      </Dropdown.Item>
                    ))}
                  </Dropdown.Menu>
                </Dropdown.Popover>
              </Dropdown>
            ) : null}
            {exportFileName ? (
              <HeroButton size="sm" variant="secondary" onPress={exportCsv} isDisabled={filteredCount === 0}>
                <Download className="size-4" />
                <span className="hidden sm:inline">Ekspor CSV</span>
              </HeroButton>
            ) : null}
          </div>
        </div>
      ) : null}

      {selectable && bulkActions && selectedIds.length > 0 ? (
        <Toolbar
          aria-label="Aksi massal"
          className="flex w-full flex-wrap items-center gap-2 rounded-xl border border-[#3282B8]/25 bg-[#3282B8]/[0.06] px-3 py-2"
        >
          <span className="text-sm font-medium text-[#0F4C75]">{selectedIds.length} dipilih</span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {bulkActions(selectedIds, clear)}
            <HeroButton size="sm" variant="ghost" onPress={clear}>
              Batal pilih
            </HeroButton>
          </div>
        </Toolbar>
      ) : null}

      {filteredCount === 0 && data.length > 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border px-4 py-10 text-center text-sm text-muted">
          <SearchX className="size-6 opacity-60" />
          {emptyMessage}
          {globalFilter ? (
            <button
              type="button"
              className="text-xs font-medium text-[#1f6fa6] hover:underline"
              onClick={() => table.setGlobalFilter("")}
            >
              Hapus pencarian
            </button>
          ) : null}
        </div>
      ) : (
        <HeroTable>
          <HeroTable.ScrollContainer>
            <HeroTable.Content
              aria-label={ariaLabel}
              className="min-w-full"
              sortDescriptor={sortDescriptor}
              onSortChange={(d) => {
                const id = String(d.column);
                const desc = d.direction === "descending";
                // Shift+click keeps earlier sorts (multi-sort).
                const multi = typeof window !== "undefined" && (window.event as KeyboardEvent | undefined)?.shiftKey;
                setSorting((prev) =>
                  multi
                    ? [...prev.filter((s) => s.id !== id), { id, desc }]
                    : [{ id, desc }],
                );
              }}
              selectionMode={selectable ? "multiple" : undefined}
              selectedKeys={selectable ? new Set(selectedIds) : undefined}
              onSelectionChange={
                selectable
                  ? (keys) =>
                      setSelected(
                        keys === "all" ? new Set(rows.map((r) => r.id)) : new Set(Array.from(keys, String)),
                      )
                  : undefined
              }
            >
              <HeroTable.Header>
                {selectable ? (
                  <HeroTable.Column key="__select" id="__select" className="w-10">
                    <Checkbox slot="selection" aria-label="Pilih semua">
                      <Checkbox.Control>
                        <Checkbox.Indicator />
                      </Checkbox.Control>
                    </Checkbox>
                  </HeroTable.Column>
                ) : null}
                {visibleColumns.map((col, i) => {
                  const cfg = colById.get(col.id);
                  const canSort = col.getCanSort();
                  const sortIndex = sorting.length > 1 ? sorting.findIndex((s) => s.id === col.id) : -1;
                  return (
                    <HeroTable.Column
                      key={col.id}
                      id={col.id}
                      isRowHeader={i === 0}
                      allowsSorting={canSort}
                      className={cn(cfg?.align === "right" && "text-right", cfg?.className)}
                    >
                      {canSort
                        ? ({ sortDirection }) => (
                            <HeroTable.SortableColumnHeader
                              sortDirection={
                                sortDirection ??
                                (sorting.find((s) => s.id === col.id)
                                  ? sorting.find((s) => s.id === col.id)!.desc
                                    ? "descending"
                                    : "ascending"
                                  : undefined)
                              }
                            >
                              {cfg?.header}
                              {sortIndex >= 0 ? (
                                <sup className="ml-0.5 text-[10px] text-muted">{sortIndex + 1}</sup>
                              ) : null}
                            </HeroTable.SortableColumnHeader>
                          )
                        : cfg?.header}
                    </HeroTable.Column>
                  );
                })}
              </HeroTable.Header>
              <HeroTable.Body>
                {rows.map((row) => (
                  <HeroTable.Row key={row.id} id={row.id}>
                    {selectable ? (
                      <HeroTable.Cell>
                        <Checkbox slot="selection" aria-label="Pilih baris">
                          <Checkbox.Control>
                            <Checkbox.Indicator />
                          </Checkbox.Control>
                        </Checkbox>
                      </HeroTable.Cell>
                    ) : null}
                    {visibleColumns.map((col) => {
                      const cfg = colById.get(col.id);
                      const original = row.original;
                      const content = cfg?.cell
                        ? cfg.cell(original)
                        : (cfg?.value?.(original) ?? "—");
                      return (
                        <HeroTable.Cell
                          key={`${row.id}-${col.id}`}
                          className={cn(
                            cfg?.align === "right" && "text-right tabular-nums",
                            cfg?.align === "center" && "text-center",
                          )}
                        >
                          {content}
                        </HeroTable.Cell>
                      );
                    })}
                  </HeroTable.Row>
                ))}
              </HeroTable.Body>
            </HeroTable.Content>
          </HeroTable.ScrollContainer>
        </HeroTable>
      )}

      {pageSize && filteredCount > pageSize ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
          <span>
            Menampilkan {pagination.pageIndex * pageSize + 1}–
            {Math.min((pagination.pageIndex + 1) * pageSize, filteredCount)} dari {filteredCount}
          </span>
          <div className="flex items-center gap-1">
            <HeroButton size="sm" variant="ghost" isDisabled={!table.getCanPreviousPage()} onPress={() => table.previousPage()}>
              Sebelumnya
            </HeroButton>
            <span className="px-2 tabular-nums">
              {pagination.pageIndex + 1} / {pageCount}
            </span>
            <HeroButton size="sm" variant="ghost" isDisabled={!table.getCanNextPage()} onPress={() => table.nextPage()}>
              Berikutnya
            </HeroButton>
          </div>
        </div>
      ) : null}
    </div>
  );
}
