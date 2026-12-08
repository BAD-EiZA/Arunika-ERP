"use client";

import {
  Children,
  isValidElement,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";
import {
  Alert,
  Avatar,
  Breadcrumbs,
  Button as HeroButton,
  Card as HeroCard,
  Chip,
  Input as HeroInput,
  Label as HeroLabel,
  Pagination,
  Skeleton,
  Spinner,
  Tabs,
  TextArea as HeroTextArea,
} from "@heroui/react";
import { Inbox, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { DataTable, type DataColumn } from "@/components/data-table";
import {
  AppSelect,
  ConfirmDialog,
  DateInput,
  InfoHint,
  type ConfirmOptions,
} from "@/components/ui-advanced";

export {
  AppSwitch,
  CheckboxList,
  ConfirmDialog,
  DateInput,
  FilterChips,
  FormSection,
  InfoHint,
  NumberInput,
  ProgressMeter,
  SearchInput,
  Shortcut,
  TagList,
  useConfirm,
} from "@/components/ui-advanced";

export function PageHeader({
  title,
  description,
  actions,
  crumbs,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  crumbs?: Array<{ label: string; href?: string }>;
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between md:mb-8">
      <div className="min-w-0 space-y-1.5">
        {crumbs && crumbs.length > 0 ? (
          <Breadcrumbs className="mb-1 text-xs">
            {crumbs.map((c) => (
              <Breadcrumbs.Item key={c.label} href={c.href}>
                {c.label}
              </Breadcrumbs.Item>
            ))}
          </Breadcrumbs>
        ) : null}
        <h1 className="text-[1.6rem] font-semibold tracking-[-0.02em] text-foreground md:text-[1.85rem]">
          {title}
        </h1>
        {description ? (
          <p className="max-w-2xl text-[14px] leading-relaxed text-muted">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </div>
  );
}

export function Card({
  children,
  className,
  title,
}: {
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <HeroCard
      className={cn(
        "w-full rounded-2xl border border-border bg-surface shadow-[var(--surface-shadow)]",
        className,
      )}
      variant="default"
    >
      {title ? (
        <HeroCard.Header className="border-b border-separator pb-3">
          <HeroCard.Title className="text-[15px] font-semibold tracking-tight text-foreground">
            {title}
          </HeroCard.Title>
        </HeroCard.Header>
      ) : null}
      <HeroCard.Content className={title ? undefined : "pt-4"}>
        {children}
      </HeroCard.Content>
    </HeroCard>
  );
}

export function Button({
  className,
  variant = "primary",
  type = "button",
  disabled,
  children,
  formAction,
  name,
  value,
  onClick,
  confirm,
  size,
  "aria-label": ariaLabel,
}: {
  className?: string;
  variant?: "primary" | "secondary" | "ghost" | "danger" | "danger-soft" | "tertiary" | "outline";
  type?: "button" | "submit" | "reset";
  disabled?: boolean;
  children?: ReactNode;
  formAction?: ButtonHTMLAttributes<HTMLButtonElement>["formAction"];
  name?: string;
  value?: string;
  onClick?: ButtonHTMLAttributes<HTMLButtonElement>["onClick"];
  /** Ask for confirmation (HeroUI AlertDialog) before running onClick / submitting. */
  confirm?: ConfirmOptions;
  size?: "sm" | "md" | "lg";
  "aria-label"?: string;
}) {
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState<
    { kind: "click"; event: React.MouseEvent<HTMLButtonElement> } | { kind: "submit"; form: HTMLFormElement; button: HTMLButtonElement } | null
  >(null);

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!confirm) {
      onClick?.(e);
      return;
    }
    e.preventDefault();
    const btn = e.currentTarget;
    if (type === "submit" && btn.form) {
      setPending({ kind: "submit", form: btn.form, button: btn });
    } else {
      setPending({ kind: "click", event: e });
    }
    setAsking(true);
  };

  return (
    <>
      <HeroButton
        type={type}
        variant={variant}
        size={size}
        isDisabled={disabled}
        className={className}
        formAction={formAction as never}
        name={name}
        value={value}
        aria-label={ariaLabel}
        onClick={handleClick as never}
      >
        {children}
      </HeroButton>
      {confirm ? (
        <ConfirmDialog
          {...confirm}
          isOpen={asking}
          onOpenChange={setAsking}
          onConfirm={() => {
            const p = pending;
            setPending(null);
            if (!p) return;
            if (p.kind === "submit") {
              if (p.form.reportValidity()) p.form.requestSubmit(p.button);
            } else {
              onClick?.(p.event);
            }
          }}
        />
      ) : null}
    </>
  );
}

export function Input({
  className,
  name,
  type,
  required,
  defaultValue,
  placeholder,
  step,
  min,
  max,
  disabled,
  value,
  onChange,
  onBlur,
  id,
  autoComplete,
  "aria-invalid": ariaInvalid,
  "aria-describedby": ariaDescribedBy,
}: InputHTMLAttributes<HTMLInputElement>) {
  if (type === "date") {
    return (
      <DateInput
        className={className}
        name={name}
        required={required}
        disabled={disabled}
        defaultValue={defaultValue as string | undefined}
        value={value as string | undefined}
        min={min as string | undefined}
        max={max as string | undefined}
        aria-label={placeholder ?? name}
        onChange={onChange as never}
      />
    );
  }
  return (
    <HeroInput
      fullWidth
      className={className}
      name={name}
      type={type}
      required={required}
      defaultValue={defaultValue as string | number | undefined}
      placeholder={placeholder}
      step={step}
      min={min}
      max={max}
      disabled={disabled}
      value={value as string | number | undefined}
      onChange={onChange as never}
      onBlur={onBlur as never}
      id={id}
      autoComplete={autoComplete}
      aria-invalid={ariaInvalid}
      aria-describedby={ariaDescribedBy}
    />
  );
}

/**
 * HeroUI Select (≤ 8 options) or searchable ComboBox (more options).
 * Keeps the native <select> API: <option> children, name, defaultValue,
 * value + onChange(e.target.value) — so existing forms keep working.
 */
export function Select({
  className,
  children,
  name,
  value,
  defaultValue,
  onChange,
  required,
  disabled,
  id,
  placeholder,
  searchable,
  "aria-label": ariaLabel,
  "aria-describedby": ariaDescribedBy,
}: SelectHTMLAttributes<HTMLSelectElement> & {
  placeholder?: string;
  searchable?: boolean;
}) {
  return (
    <AppSelect
      className={className}
      name={name}
      value={value}
      defaultValue={defaultValue}
      onChange={onChange}
      required={required}
      disabled={disabled}
      id={id}
      placeholder={placeholder}
      searchable={searchable}
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
    >
      {children}
    </AppSelect>
  );
}

export function Textarea({
  className,
  name,
  required,
  defaultValue,
  placeholder,
  rows,
  disabled,
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <HeroTextArea
      fullWidth
      className={className}
      name={name}
      required={required}
      defaultValue={defaultValue as string | undefined}
      placeholder={placeholder}
      rows={rows}
      disabled={disabled}
    />
  );
}

export function Label({
  children,
  htmlFor,
}: {
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <HeroLabel htmlFor={htmlFor} className="mb-1">
      {children}
    </HeroLabel>
  );
}

export function Field({
  label,
  children,
  error,
  hint,
  required,
  errorId,
}: {
  label: string;
  children: ReactNode;
  error?: string;
  /** id for the error text, so inputs can point aria-describedby at it. */
  errorId?: string;
  /** Short help text shown in an info popover next to the label. */
  hint?: ReactNode;
  required?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1">
        <Label>
          {label}
          {required ? <span className="ml-0.5 text-danger">*</span> : null}
        </Label>
        {hint ? (
          <InfoHint title={label} className="mb-1">
            {hint}
          </InfoHint>
        ) : null}
      </div>
      {children}
      {error ? (
        <p id={errorId} role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function Badge({
  children,
  tone = "default",
}: {
  children: ReactNode;
  tone?: "default" | "success" | "warning" | "danger";
}) {
  const color =
    tone === "success"
      ? "success"
      : tone === "warning"
        ? "warning"
        : tone === "danger"
          ? "danger"
          : "default";

  return (
    <Chip color={color} size="sm" variant="soft">
      <Chip.Label>{children}</Chip.Label>
    </Chip>
  );
}

function nodeText(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join(" ");
  if (isValidElement<{ children?: ReactNode }>(node)) return nodeText(node.props.children);
  return "";
}

const UNSORTABLE_HEADERS = new Set(["", "aksi", "action", "actions", "#"]);

type LegacyRow = ReactElement<{ children?: ReactNode }>;
type LegacyItem = { id: string; cells: ReactNode[]; texts: string[] };

/**
 * Table for legacy `<tr><td>…</td></tr>` children, powered by TanStack Table
 * (via DataTable) and rendered with HeroUI. Columns sort on click (Shift+click
 * for multi-sort); optional search, column menu, CSV export, paging, selection.
 */
export function Table({
  headers,
  children,
  "aria-label": ariaLabel = "Data table",
  sortable = true,
  selectable,
  bulkActions,
  searchable,
  exportFileName,
  storageKey,
  pageSize,
  columnToggle = false,
}: {
  headers: string[];
  children: ReactNode;
  "aria-label"?: string;
  /** Click a header to sort the rows shown. Default on. */
  sortable?: boolean;
  /** Show checkboxes; selected row keys (the <tr key>) are passed to bulkActions. */
  selectable?: boolean;
  bulkActions?: (keys: string[], clear: () => void) => ReactNode;
  searchable?: boolean;
  exportFileName?: string;
  storageKey?: string;
  pageSize?: number;
  columnToggle?: boolean;
}) {
  const items = useMemo<LegacyItem[]>(
    () =>
      (Children.toArray(children).filter(isValidElement) as LegacyRow[]).map((row, rowIndex) => {
        const cells = (
          Children.toArray(row.props.children).filter(isValidElement) as ReactElement<{
            children?: ReactNode;
          }>[]
        ).map((c) => c.props.children);
        const rawKey = row.key != null ? String(row.key) : `row-${rowIndex}`;
        return {
          id: rawKey.replace(/^\.\$/, ""),
          cells,
          texts: cells.map((c) => nodeText(c).replace(/\s+/g, " ").trim()),
        };
      }),
    [children],
  );

  const columns = useMemo<DataColumn<LegacyItem>[]>(
    () =>
      headers.map((h, i) => {
        const unsortable = UNSORTABLE_HEADERS.has(h.trim().toLowerCase());
        return {
          id: `col-${i}`,
          header: h,
          value: (r) => r.texts[i],
          cell: (r) => r.cells[i],
          sortable: sortable && !unsortable,
          hideable: i > 0,
          exportable: !unsortable,
        };
      }),
    [headers, sortable],
  );

  return (
    <DataTable
      aria-label={ariaLabel}
      data={items}
      columns={columns}
      getRowId={(r) => r.id}
      selectable={selectable}
      bulkActions={bulkActions}
      searchable={searchable}
      exportFileName={exportFileName}
      storageKey={storageKey}
      pageSize={pageSize}
      columnToggle={columnToggle}
    />
  );
}

export function Form({
  children,
  className,
  onSubmit,
}: {
  children: ReactNode;
  className?: string;
  onSubmit?: React.FormEventHandler<HTMLFormElement>;
}) {
  return (
    <form className={cn("space-y-3", className)} onSubmit={onSubmit}>
      {children}
    </form>
  );
}

export function EmptyState({
  message,
  title,
  description,
  icon: Icon = Inbox,
  action,
  className,
  compact,
}: {
  /** @deprecated prefer title + description; still works as body text */
  message?: string;
  title?: string;
  description?: string;
  icon?: LucideIcon;
  action?: ReactNode;
  className?: string;
  compact?: boolean;
}) {
  const heading = title ?? (description || action ? "Belum ada data" : undefined);
  const body = description ?? message ?? "Tidak ada data";

  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-surface text-center",
        compact ? "px-4 py-8" : "px-6 py-14",
        className,
      )}
    >
      <div className="relative mb-4">
        <div className="absolute inset-0 -m-3 rounded-full bg-[#BBE1FA]/40 blur-xl" />
        <div
          className={cn(
            "relative flex items-center justify-center rounded-2xl bg-gradient-to-b from-white to-[#EEF5FB] text-[#0F4C75] shadow-[0_2px_6px_rgba(15,76,117,0.10)] ring-1 ring-[#0F4C75]/10",
            compact ? "size-11" : "size-14",
          )}
        >
          <Icon className={compact ? "size-5" : "size-6"} strokeWidth={1.75} />
        </div>
      </div>
      {heading ? (
        <p className="text-[15px] font-semibold text-foreground">{heading}</p>
      ) : null}
      <p
        className={cn(
          "max-w-sm text-sm leading-relaxed text-muted",
          heading ? "mt-1" : null,
        )}
      >
        {body}
      </p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  className,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: LucideIcon;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "group relative overflow-hidden rounded-2xl border border-border bg-surface p-4 shadow-[var(--surface-shadow)] transition hover:-translate-y-0.5 hover:border-[#3282B8]/30 hover:shadow-[0_8px_24px_-8px_rgba(15,76,117,0.18)] md:p-5",
        className,
      )}
    >
      <div className="pointer-events-none absolute -right-6 -top-6 size-20 rounded-full bg-[#BBE1FA]/30 blur-2xl transition group-hover:bg-[#BBE1FA]/50" />
      <div className="relative flex items-start justify-between gap-2">
        <p className="text-[13px] font-medium text-muted">{label}</p>
        {Icon ? (
          <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#E8F2FA] to-[#D6EAF8] text-[#0F4C75] ring-1 ring-[#0F4C75]/5">
            <Icon className="size-[18px]" />
          </div>
        ) : null}
      </div>
      <p className="relative mt-1.5 text-[1.65rem] font-semibold leading-tight tracking-[-0.02em] text-foreground tabular-nums">
        {value}
      </p>
      {hint ? (
        <p className="relative mt-1 text-xs text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

/** Shared vertical rhythm for list/form module pages */
export function ListPageShell({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-5 md:space-y-6", className)}>{children}</div>
  );
}

export function SectionLabel({
  children,
  action,
}: {
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="text-[15px] font-semibold tracking-tight text-foreground">
        {children}
      </h2>
      {action}
    </div>
  );
}

export function FormGrid({ children }: { children: ReactNode }) {
  return <div className="grid gap-3 sm:grid-cols-2">{children}</div>;
}

function pageNumbers(page: number, totalPages: number) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1) as Array<
      number | "ellipsis"
    >;
  }
  const pages: Array<number | "ellipsis"> = [1];
  if (page > 3) pages.push("ellipsis");
  const start = Math.max(2, page - 1);
  const end = Math.min(totalPages - 1, page + 1);
  for (let i = start; i <= end; i++) pages.push(i);
  if (page < totalPages - 2) pages.push("ellipsis");
  pages.push(totalPages);
  return pages;
}

/** HeroUI Pagination — docs: onPress, Previous/Next + Link. */
export function PaginationBar({
  page,
  totalPages,
  total,
  limit,
  onPageChange,
  disabled,
}: {
  page: number;
  totalPages: number;
  total: number;
  limit?: number;
  onPageChange: (page: number) => void;
  disabled?: boolean;
}) {
  if (total === 0) return null;
  const from = (page - 1) * (limit ?? 20) + 1;
  const to = Math.min(page * (limit ?? 20), total);
  const pages = pageNumbers(page, totalPages);

  return (
    <Pagination className="mt-3 w-full" size="sm">
      <Pagination.Summary>
        Menampilkan {from}–{to} dari {total}
      </Pagination.Summary>
      <Pagination.Content>
        <Pagination.Item>
          <Pagination.Previous
            isDisabled={disabled || page <= 1}
            onPress={() => onPageChange(page - 1)}
          >
            <Pagination.PreviousIcon />
            <span>Sebelumnya</span>
          </Pagination.Previous>
        </Pagination.Item>
        {pages.map((p, i) =>
          p === "ellipsis" ? (
            <Pagination.Item key={`e-${i}`}>
              <Pagination.Ellipsis />
            </Pagination.Item>
          ) : (
            <Pagination.Item key={p}>
              <Pagination.Link
                isActive={p === page}
                isDisabled={disabled}
                onPress={() => onPageChange(p)}
              >
                {p}
              </Pagination.Link>
            </Pagination.Item>
          ),
        )}
        <Pagination.Item>
          <Pagination.Next
            isDisabled={disabled || page >= totalPages}
            onPress={() => onPageChange(page + 1)}
          >
            <span>Berikutnya</span>
            <Pagination.NextIcon />
          </Pagination.Next>
        </Pagination.Item>
      </Pagination.Content>
    </Pagination>
  );
}

/** HeroUI Tabs — docs: Tab id + Indicator inside Tab, Panel id match. */
export function AppTabs({
  items,
  defaultSelectedKey,
  "aria-label": ariaLabel = "Tabs",
}: {
  items: Array<{ id: string; title: string; content: ReactNode }>;
  defaultSelectedKey?: string;
  "aria-label"?: string;
}) {
  if (!items.length) return null;
  return (
    <Tabs
      className="w-full"
      defaultSelectedKey={defaultSelectedKey ?? items[0].id}
    >
      <Tabs.ListContainer>
        <Tabs.List aria-label={ariaLabel}>
          {items.map((item) => (
            <Tabs.Tab key={item.id} id={item.id}>
              {item.title}
              <Tabs.Indicator />
            </Tabs.Tab>
          ))}
        </Tabs.List>
      </Tabs.ListContainer>
      {items.map((item) => (
        <Tabs.Panel key={item.id} id={item.id} className="pt-4">
          {item.content}
        </Tabs.Panel>
      ))}
    </Tabs>
  );
}

export function AppAlert({
  title,
  description,
  status = "default",
}: {
  title: string;
  description?: string;
  status?: "default" | "accent" | "success" | "warning" | "danger";
}) {
  return (
    <Alert status={status}>
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{title}</Alert.Title>
        {description ? (
          <Alert.Description>{description}</Alert.Description>
        ) : null}
      </Alert.Content>
    </Alert>
  );
}

export function UserAvatar({
  name,
  src,
  size = "sm",
}: {
  name: string;
  src?: string | null;
  size?: "sm" | "md" | "lg";
}) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <Avatar size={size} color="accent">
      {src ? <Avatar.Image src={src} alt={name} /> : null}
      <Avatar.Fallback>{initials || "?"}</Avatar.Fallback>
    </Avatar>
  );
}

export function LoadingBlock({
  label = "Memuat...",
  rows = 4,
}: {
  label?: string;
  rows?: number;
}) {
  return (
    <div className="space-y-4 py-2">
      <div className="flex items-center gap-3 text-sm text-muted">
        <Spinner size="sm" color="accent" />
        <span>{label}</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: Math.min(rows, 4) }, (_, i) => (
          <div
            key={i}
            className="rounded-2xl border border-border/60 bg-surface/80 p-4"
          >
            <Skeleton className="h-3 w-1/3 rounded-md" />
            <Skeleton className="mt-3 h-7 w-1/2 rounded-md" />
          </div>
        ))}
      </div>
      <div className="overflow-hidden rounded-2xl border border-border/60">
        <Skeleton className="h-10 w-full rounded-none" />
        {Array.from({ length: rows }, (_, i) => (
          <div
            key={i}
            className="flex gap-3 border-t border-border/50 px-4 py-3"
          >
            <Skeleton className="h-3 w-1/4 rounded-md" />
            <Skeleton className="h-3 w-1/5 rounded-md" />
            <Skeleton className="h-3 flex-1 rounded-md" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Route-level skeleton: header, stat cards and a table — shown while a page loads. */
export function PageSkeleton({ stats = 4, rows = 6 }: { stats?: number; rows?: number }) {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Memuat halaman">
      <div className="space-y-2">
        <Skeleton className="h-8 w-56 rounded-lg" />
        <Skeleton className="h-4 w-80 max-w-full rounded-md" />
      </div>
      {stats > 0 ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: stats }, (_, i) => (
            <div key={i} className="rounded-2xl border border-border bg-surface p-5">
              <div className="flex items-start justify-between">
                <Skeleton className="h-3.5 w-24 rounded-md" />
                <Skeleton className="size-9 rounded-xl" />
              </div>
              <Skeleton className="mt-3 h-7 w-32 rounded-md" />
            </div>
          ))}
        </div>
      ) : null}
      <div className="overflow-hidden rounded-2xl border border-border bg-surface">
        <div className="border-b border-separator p-4">
          <Skeleton className="h-4 w-40 rounded-md" />
        </div>
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center gap-4 border-b border-separator px-4 py-3.5 last:border-0">
            <Skeleton className="h-3.5 w-24 rounded-md" />
            <Skeleton className="h-3.5 w-1/4 rounded-md" />
            <Skeleton className="h-3.5 flex-1 rounded-md" />
            <Skeleton className="h-6 w-16 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Dashboard skeleton: KPI tiles, two chart panels and a list. */
export function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Memuat dashboard">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="rounded-2xl border border-border bg-surface p-5">
            <Skeleton className="h-3.5 w-24 rounded-md" />
            <Skeleton className="mt-3 h-7 w-32 rounded-md" />
            <Skeleton className="mt-2 h-3 w-20 rounded-md" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-2xl border border-border bg-surface p-5 lg:col-span-2">
          <Skeleton className="h-4 w-40 rounded-md" />
          <div className="mt-6 flex h-48 items-end gap-3">
            {[40, 65, 50, 80, 55, 90, 70, 60].map((h, i) => (
              <Skeleton key={i} className="flex-1 rounded-t-md" style={{ height: `${h}%` }} />
            ))}
          </div>
        </div>
        <div className="rounded-2xl border border-border bg-surface p-5">
          <Skeleton className="h-4 w-32 rounded-md" />
          <Skeleton className="mx-auto mt-6 size-36 rounded-full" />
        </div>
      </div>
    </div>
  );
}
