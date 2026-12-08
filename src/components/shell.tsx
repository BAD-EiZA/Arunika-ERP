"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogoutLink } from "@kinde-oss/kinde-auth-nextjs/components";
import { Drawer, Tooltip } from "@heroui/react";
import {
  BadgeCheck,
  BarChart3,
  Bell,
  Boxes,
  Building2,
  Calculator,
  CalendarRange,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  ClipboardCheck,
  ClipboardList,
  CornerDownLeft,
  CreditCard,
  Factory,
  FileCheck2,
  FileInput,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  HandCoins,
  HeartHandshake,
  KeyRound,
  Landmark,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  Package,
  PackageCheck,
  PanelLeftClose,
  PanelLeftOpen,
  PiggyBank,
  Receipt,
  ReceiptText,
  Repeat,
  Scale,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Store,
  Truck,
  Undo2,
  Upload,
  UserCog,
  Users,
  Wallet,
  Warehouse,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { actionSwitchCompany } from "@/app/actions";
import { filterNavByPermissions } from "@/lib/nav-access";
<<<<<<< HEAD
import { NotificationBell } from "@/components/notification-bell";
import { Shortcut } from "@/components/ui-advanced";
=======
import { Omnibox } from "@/components/omnibox";
import { TenantQueryProvider } from "@/components/providers/query-provider";
import { useQueryClient } from "@tanstack/react-query";
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b

type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  keywords?: string;
};

type NavGroup = {
  id: string;
  label: string;
  icon: LucideIcon;
  items: NavItem[];
};

type PermissionGrant = "*" | string[];

const NAV_GROUPS: NavGroup[] = [
  {
    id: "home",
    label: "Utama",
    icon: LayoutDashboard,
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, keywords: "beranda home ringkasan" },
    ],
  },
  {
    id: "master",
    label: "Master Data",
    icon: Package,
    items: [
      { href: "/master-data/products", label: "Produk", icon: Package, keywords: "barang item sku" },
      { href: "/master-data/customers", label: "Pelanggan", icon: Users, keywords: "customer klien" },
      { href: "/master-data/suppliers", label: "Pemasok", icon: Building2, keywords: "supplier vendor" },
    ],
  },
  {
    id: "inventory",
    label: "Inventori",
    icon: Warehouse,
    items: [
      { href: "/inventory/stock", label: "Stok", icon: Boxes, keywords: "persediaan gudang" },
      { href: "/wms", label: "WMS Bin", icon: Warehouse, keywords: "lokasi rak gudang" },
    ],
  },
  {
    id: "procurement",
    label: "Pembelian",
    icon: Truck,
    items: [
      { href: "/procurement/requests", label: "Purchase Request", icon: ClipboardList, keywords: "pr permintaan" },
      { href: "/procurement/rfq", label: "RFQ", icon: FileText, keywords: "penawaran quotation" },
      { href: "/procurement/purchase-orders", label: "Purchase Order", icon: ShoppingBag, keywords: "po pesanan beli" },
      { href: "/procurement/goods-receipts", label: "Penerimaan Barang", icon: PackageCheck, keywords: "grn receipt" },
      { href: "/procurement/bills", label: "Tagihan Pemasok", icon: ReceiptText, keywords: "bill hutang ap" },
      { href: "/procurement/payments", label: "Bayar Pemasok", icon: HandCoins, keywords: "payment hutang" },
      { href: "/procurement/matching", label: "3-Way Match", icon: ClipboardCheck, keywords: "matching cocok" },
    ],
  },
  {
    id: "sales",
    label: "Penjualan",
    icon: ShoppingCart,
    items: [
      { href: "/crm", label: "CRM", icon: HeartHandshake, keywords: "lead prospek pipeline" },
      { href: "/sales/orders", label: "Sales Order", icon: ShoppingCart, keywords: "so pesanan jual" },
      { href: "/sales/deliveries", label: "Pengiriman", icon: Truck, keywords: "delivery do surat jalan" },
      { href: "/sales/invoices", label: "Invoice", icon: Receipt, keywords: "faktur piutang ar" },
      { href: "/sales/payments", label: "Bayar Pelanggan", icon: CreditCard, keywords: "pembayaran piutang" },
      { href: "/pos", label: "Kasir (POS)", icon: Store, keywords: "pos kasir toko" },
    ],
  },
  {
    id: "finance",
    label: "Keuangan",
    icon: Wallet,
    items: [
      { href: "/finance/accounts", label: "Bagan Akun (COA)", icon: ListChecks, keywords: "coa akun" },
      { href: "/finance/journals", label: "Jurnal", icon: ScrollText, keywords: "journal entry" },
      { href: "/finance/recurring", label: "Recurring", icon: Repeat, keywords: "berulang otomatis" },
      { href: "/finance/periods", label: "Periode", icon: CalendarRange, keywords: "tutup buku closing" },
      { href: "/finance/bank", label: "Bank", icon: Landmark, keywords: "rekonsiliasi kas" },
      { href: "/finance/budget", label: "Anggaran", icon: PiggyBank, keywords: "budget" },
      { href: "/finance/assets", label: "Aset Tetap", icon: Building2, keywords: "fixed asset penyusutan" },
      { href: "/finance/expenses", label: "Biaya", icon: Wallet, keywords: "expense pengeluaran" },
      { href: "/finance/approvals", label: "Approval Matrix", icon: BadgeCheck, keywords: "persetujuan" },
      { href: "/reports", label: "Laporan Keuangan", icon: FileSpreadsheet, keywords: "neraca laba rugi report fs" },
    ],
  },
  {
    id: "tax",
    label: "Pajak",
    icon: Scale,
    items: [
      { href: "/tax/codes", label: "Kode Pajak", icon: Scale, keywords: "tax code ppn pph" },
      { href: "/tax/documents", label: "Dokumen Pajak", icon: FileCheck2, keywords: "efaktur bukti potong" },
    ],
  },
  {
    id: "ops",
    label: "Operasi",
    icon: Factory,
    items: [
      { href: "/manufacturing", label: "Manufaktur", icon: Factory, keywords: "produksi bom work order" },
      { href: "/mrp", label: "MRP", icon: Calculator, keywords: "perencanaan material" },
      { href: "/projects", label: "Projects", icon: FolderKanban, keywords: "proyek task" },
      { href: "/returns", label: "Return & Claim", icon: Undo2, keywords: "retur klaim" },
    ],
  },
  {
    id: "people",
    label: "SDM",
    icon: Users,
    items: [
      { href: "/hr", label: "Karyawan (HR)", icon: Users, keywords: "hr pegawai cuti absensi" },
      { href: "/payroll", label: "Payroll", icon: Wallet, keywords: "gaji penggajian" },
    ],
  },
  {
    id: "tools",
    label: "Tools",
    icon: Sparkles,
    items: [
      { href: "/ai", label: "AI Insight", icon: Sparkles, keywords: "asisten analisa" },
      { href: "/import", label: "Import CSV", icon: Upload, keywords: "unggah data" },
      { href: "/notifications", label: "Notifikasi", icon: Bell, keywords: "pemberitahuan" },
    ],
  },
  {
    id: "settings",
    label: "Pengaturan",
    icon: Settings,
    items: [
      { href: "/settings/users", label: "Pengguna & Peran", icon: UserCog, keywords: "user role akses" },
      { href: "/settings/portal", label: "Portal Token", icon: KeyRound, keywords: "token api pelanggan" },
      { href: "/settings/audit", label: "Audit Log", icon: ShieldCheck, keywords: "riwayat log" },
      { href: "/settings/readiness", label: "Readiness", icon: BarChart3, keywords: "kesiapan setup" },
    ],
  },
];

const COLLAPSE_KEY = "arunika.sidebar.collapsed";
const OPEN_GROUPS_KEY = "arunika.sidebar.groups";

function isActivePath(pathname: string, href: string) {
  if (href === "/dashboard") return pathname === "/dashboard";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function groupHasActive(pathname: string, group: NavGroup) {
  return group.items.some((item) => isActivePath(pathname, item.href));
}

function initials(name: string) {
  return (
    name
      .split(/[\s@._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? "")
      .join("") || "?"
  );
}

const noopSubscribe = () => () => {};

function useIsMac() {
  return useSyncExternalStore(
    noopSubscribe,
    () => /Mac|iPhone|iPad/.test(navigator.platform),
    () => false,
  );
}

/** SSR-safe localStorage-backed string state shared across components. */
const storageListeners = new Set<() => void>();
function subscribeStorage(cb: () => void) {
  storageListeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    storageListeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}
function readStorage(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeStorage(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
  storageListeners.forEach((cb) => cb());
}
function useStoredValue(key: string) {
  return useSyncExternalStore(
    subscribeStorage,
    () => readStorage(key),
    () => null,
  );
}

/** Closes a popover when clicking outside or pressing Escape. */
function useDismiss(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);
  return ref;
}

/* ------------------------------------------------------------------ */
/* Brand                                                               */
/* ------------------------------------------------------------------ */

function Brand({ collapsed }: { collapsed?: boolean }) {
  return (
    <Link
      href="/dashboard"
      className={cn("flex min-w-0 items-center gap-2.5", collapsed && "justify-center")}
    >
      <div className="relative flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-[#0F4C75] via-[#1d6699] to-[#3282B8] text-[15px] font-bold text-white shadow-[0_4px_12px_-2px_rgba(15,76,117,0.45)]">
        <span className="relative z-10">A</span>
        <span className="absolute -right-2 -top-2 size-5 rounded-full bg-white/25 blur-[2px]" />
      </div>
      {!collapsed ? (
        <div className="min-w-0 leading-tight">
          <div className="truncate text-[15px] font-semibold tracking-tight text-foreground">
            Arunika
          </div>
          <div className="truncate text-[11px] font-medium text-muted">ERP Suite</div>
        </div>
      ) : null}
    </Link>
  );
}

/* ------------------------------------------------------------------ */
/* Company switcher                                                    */
/* ------------------------------------------------------------------ */

function CompanySwitcher({
  companyName,
  companies,
  activeCompanyId,
  collapsed,
}: {
  companyName: string;
  companies: Array<{ id: string; name: string }>;
  activeCompanyId: string;
  collapsed?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismiss(open, close);
  const formRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const canSwitch = companies.length > 1;

  const choose = (id: string) => {
    setOpen(false);
    if (id === activeCompanyId || !inputRef.current || !formRef.current) return;
    inputRef.current.value = id;
    formRef.current.requestSubmit();
  };

  const avatar = (
    <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#E8F2FA] text-xs font-semibold text-[#0F4C75] ring-1 ring-[#0F4C75]/10">
      {initials(companyName)}
    </div>
  );

  return (
    <div ref={ref} className="relative">
      <form ref={formRef} action={actionSwitchCompany} className="hidden">
        <input ref={inputRef} type="hidden" name="companyId" defaultValue={activeCompanyId} />
      </form>
      <button
        type="button"
        disabled={!canSwitch}
        onClick={() => setOpen((v) => !v)}
        title={companyName}
        className={cn(
          "flex w-full items-center gap-2.5 rounded-xl border border-border bg-surface p-1.5 text-left transition",
          canSwitch && "hover:border-[#3282B8]/40 hover:bg-surface-secondary",
          collapsed && "justify-center border-transparent bg-transparent p-0",
        )}
      >
        {avatar}
        {!collapsed ? (
          <>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-medium uppercase tracking-wider text-muted">
                Perusahaan
              </div>
              <div className="truncate text-[13px] font-semibold text-foreground">
                {companyName}
              </div>
            </div>
            {canSwitch ? <ChevronsUpDown className="mr-1 size-4 text-muted" /> : null}
          </>
        ) : null}
      </button>

      {open ? (
        <div
          className={cn(
            "absolute z-50 mt-1.5 w-64 overflow-hidden rounded-xl border border-border bg-overlay p-1 shadow-[var(--overlay-shadow)]",
            collapsed ? "left-full top-0 ml-2 mt-0" : "left-0 right-0 w-auto",
          )}
        >
          <div className="px-2.5 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-wider text-muted">
            Ganti perusahaan
          </div>
          {companies.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => choose(c.id)}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-surface-secondary"
            >
              <span className="flex size-6 items-center justify-center rounded-md bg-[#E8F2FA] text-[10px] font-semibold text-[#0F4C75]">
                {initials(c.name)}
              </span>
              <span className="flex-1 truncate">{c.name}</span>
              {c.id === activeCompanyId ? (
                <Check className="size-4 text-[#0F4C75]" />
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Sidebar navigation                                                  */
/* ------------------------------------------------------------------ */

function NavLink({
  item,
  pathname,
  collapsed,
  onNavigate,
}: {
  item: NavItem;
  pathname: string;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const active = isActivePath(pathname, item.href);
  const Icon = item.icon;
  const link = (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex items-center gap-2.5 rounded-lg text-[13px] font-medium transition-colors duration-150",
        collapsed ? "size-10 justify-center" : "px-2.5 py-[7px]",
        active
          ? "bg-[#0F4C75]/[0.08] text-[#0F4C75]"
          : "text-foreground/70 hover:bg-foreground/[0.04] hover:text-foreground",
      )}
    >
      {active && !collapsed ? (
        <span className="absolute -left-2 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-[#3282B8]" />
      ) : null}
      <Icon
        className={cn(
          "size-[17px] shrink-0 transition-colors",
          active ? "text-[#0F4C75]" : "text-muted group-hover:text-foreground/80",
        )}
        strokeWidth={active ? 2.2 : 1.9}
      />
      {!collapsed ? <span className="truncate">{item.label}</span> : null}
    </Link>
  );

  if (!collapsed) return link;
  return (
    <Tooltip delay={150} closeDelay={0}>
      <Tooltip.Trigger>{link}</Tooltip.Trigger>
      <Tooltip.Content placement="right" showArrow>
        {item.label}
      </Tooltip.Content>
    </Tooltip>
  );
}

function SidebarNav({
  pathname,
  collapsed,
  groups,
  onNavigate,
}: {
  pathname: string;
  collapsed: boolean;
  groups: NavGroup[];
  onNavigate?: () => void;
}) {
  const rawOpen = useStoredValue(OPEN_GROUPS_KEY);
  const openMap = useMemo<Record<string, boolean>>(() => {
    try {
      return rawOpen ? JSON.parse(rawOpen) : {};
    } catch {
      return {};
    }
  }, [rawOpen]);

  const toggle = (id: string, current: boolean) => {
    writeStorage(OPEN_GROUPS_KEY, JSON.stringify({ ...openMap, [id]: !current }));
  };

  if (collapsed) {
    return (
      <nav className="flex flex-col items-center gap-1 px-2 py-3">
        {groups.map((group, gi) => (
          <div key={group.id} className="flex flex-col items-center gap-1">
            {gi > 0 ? <div className="my-1.5 h-px w-6 bg-border" /> : null}
            {group.items.map((item) => (
              <NavLink
                key={item.href}
                item={item}
                pathname={pathname}
                collapsed
                onNavigate={onNavigate}
              />
            ))}
          </div>
        ))}
      </nav>
    );
  }

  return (
    <nav className="space-y-1 px-3 py-3">
      {groups.map((group) => {
        const active = groupHasActive(pathname, group);
        if (group.id === "home") {
          return (
            <div key={group.id} className="pb-1">
              {group.items.map((item) => (
                <NavLink key={item.href} item={item} pathname={pathname} onNavigate={onNavigate} />
              ))}
            </div>
          );
        }
        const open = openMap[group.id] ?? true;
        const expanded = open || active;
        return (
          <div key={group.id}>
            <button
              type="button"
              onClick={() => toggle(group.id, expanded)}
              aria-expanded={expanded}
              className="group flex w-full items-center gap-2 rounded-md px-2.5 pb-1 pt-3 text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-muted/80 transition-colors hover:text-foreground"
            >
              <span className="flex-1 truncate">{group.label}</span>
              <ChevronDown
                className={cn(
                  "size-3.5 opacity-0 transition-all group-hover:opacity-70",
                  !expanded && "-rotate-90 opacity-70",
                )}
              />
            </button>
            <div
              className={cn(
                "grid transition-[grid-template-rows] duration-200 ease-out",
                expanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
              )}
            >
              <div className="space-y-0.5 overflow-hidden">
                {group.items.map((item) => (
                  <NavLink key={item.href} item={item} pathname={pathname} onNavigate={onNavigate} />
                ))}
              </div>
            </div>
          </div>
        );
      })}
    </nav>
  );
}

/* ------------------------------------------------------------------ */
/* Command palette (Ctrl/⌘ + K)                                        */
/* ------------------------------------------------------------------ */

function CommandPalette({
  onClose,
  groups,
}: {
  onClose: () => void;
  groups: NavGroup[];
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const flat = groups.flatMap((g) => g.items.map((item) => ({ item, group: g })));
    if (!q) return flat;
    const terms = q.split(/\s+/);
    return flat.filter(({ item, group }) => {
      const hay = `${item.label} ${item.keywords ?? ""} ${group.label} ${item.href}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }, [groups, query]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-idx="${index}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [index]);


  const go = (href: string) => {
    onClose();
    router.push(href);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setIndex((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const hit = results[index];
      if (hit) go(hit.item.href);
    } else if (e.key === "Escape") {
      onClose();
    }
  };

  let lastGroup = "";

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center bg-[#0b1f2e]/40 px-4 pt-[12vh] backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-label="Cari menu"
        className="app-page-enter w-full max-w-xl overflow-hidden rounded-2xl border border-border bg-overlay shadow-[var(--overlay-shadow)]"
        onKeyDown={onKeyDown}
      >
        <div className="flex items-center gap-3 border-b border-border px-4">
          <Search className="size-[18px] text-muted" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            placeholder="Cari halaman, mis. “invoice”, “stok”, “gaji”…"
            className="h-14 flex-1 bg-transparent text-[15px] outline-none placeholder:text-field-placeholder"
          />
          <Shortcut keys={["Esc"]} />
        </div>
        <div ref={listRef} className="max-h-[52vh] overflow-y-auto p-2">
          {results.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-muted">
              Tidak ada menu yang cocok dengan “{query}”.
            </div>
          ) : (
            results.map(({ item, group }, i) => {
              const header = group.label !== lastGroup ? group.label : null;
              lastGroup = group.label;
              const Icon = item.icon;
              const selected = i === index;
              return (
                <div key={item.href}>
                  {header ? (
                    <div className="px-3 pb-1 pt-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted">
                      {header}
                    </div>
                  ) : null}
                  <button
                    type="button"
                    data-idx={i}
                    onMouseMove={() => setIndex(i)}
                    onClick={() => go(item.href)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors",
                      selected ? "bg-[#0F4C75]/[0.07] text-[#0F4C75]" : "text-foreground",
                    )}
                  >
                    <span
                      className={cn(
                        "flex size-8 items-center justify-center rounded-lg border",
                        selected
                          ? "border-[#3282B8]/30 bg-white text-[#0F4C75]"
                          : "border-border bg-surface-secondary text-muted",
                      )}
                    >
                      <Icon className="size-4" />
                    </span>
                    <span className="flex-1 font-medium">{item.label}</span>
                    {selected ? <CornerDownLeft className="size-4 text-muted" /> : null}
                  </button>
                </div>
              );
            })
          )}
        </div>
        <div className="flex items-center gap-4 border-t border-border bg-surface-secondary px-4 py-2 text-[11px] text-muted">
          <span className="flex items-center gap-1">
            <Shortcut keys={["↑", "↓"]} /> navigasi
          </span>
          <span className="flex items-center gap-1">
            <Shortcut keys={["↵"]} /> buka
          </span>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* User menu                                                           */
/* ------------------------------------------------------------------ */

function UserMenu({
  userName,
  roleCode,
  companyName,
}: {
  userName: string;
  roleCode?: string;
  companyName: string;
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismiss(open, close);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Menu pengguna"
        className="flex items-center gap-2 rounded-full border border-border bg-surface py-1 pl-1 pr-2 transition hover:border-[#3282B8]/40 hover:bg-surface-secondary"
      >
        <span className="flex size-7 items-center justify-center rounded-full bg-gradient-to-br from-[#0F4C75] to-[#3282B8] text-[11px] font-semibold text-white">
          {initials(userName)}
        </span>
        <span className="hidden max-w-[140px] truncate text-[13px] font-medium md:block">
          {userName}
        </span>
        <ChevronDown className="size-3.5 text-muted" />
      </button>

      {open ? (
        <div className="absolute right-0 z-50 mt-2 w-64 overflow-hidden rounded-xl border border-border bg-overlay shadow-[var(--overlay-shadow)]">
          <div className="flex items-center gap-3 border-b border-border p-3">
            <span className="flex size-10 items-center justify-center rounded-full bg-gradient-to-br from-[#0F4C75] to-[#3282B8] text-sm font-semibold text-white">
              {initials(userName)}
            </span>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">{userName}</div>
              <div className="truncate text-xs text-muted">{companyName}</div>
              {roleCode ? (
                <span className="mt-1 inline-flex rounded-full bg-[#0F4C75]/[0.08] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#0F4C75]">
                  {roleCode}
                </span>
              ) : null}
            </div>
          </div>
          <div className="p-1">
            {[
              { href: "/notifications", label: "Notifikasi", icon: Bell },
              { href: "/settings/users", label: "Pengguna & Peran", icon: UserCog },
              { href: "/import", label: "Import CSV", icon: FileInput },
            ].map((l) => (
              <Link
                key={l.href}
                href={l.href}
                onClick={close}
                className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-foreground/80 hover:bg-surface-secondary hover:text-foreground"
              >
                <l.icon className="size-4 text-muted" />
                {l.label}
              </Link>
            ))}
          </div>
          <div className="border-t border-border p-1">
            <LogoutLink className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-danger hover:bg-danger/10">
              <LogOut className="size-4" />
              Keluar
            </LogoutLink>
          </div>
        </div>
      ) : null}
    </div>
  );
}

<<<<<<< HEAD
/* ------------------------------------------------------------------ */
/* App shell                                                           */
/* ------------------------------------------------------------------ */

export function AppShell({
=======
export function AppShell(props: React.ComponentProps<typeof TenantShell>) {
  return <TenantQueryProvider key={props.activeCompanyId} companyId={props.activeCompanyId}><TenantShell {...props} /></TenantQueryProvider>;
}

function TenantShell({
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
  children,
  companyName,
  userName,
  companies,
  activeCompanyId,
  permissions = "*",
  roleCode,
}: {
  children: React.ReactNode;
  companyName: string;
  userName: string;
  companies: Array<{ id: string; name: string }>;
  activeCompanyId: string;
  permissions?: PermissionGrant;
  roleCode?: string;
}) {
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const isMac = useIsMac();
  const collapsed = useStoredValue(COLLAPSE_KEY) === "1";
  const [paletteOpen, setPaletteOpen] = useState(false);

  const toggleCollapsed = () => {
    writeStorage(COLLAPSE_KEY, collapsed ? "0" : "1");
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (
        e.key === "/" &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLTextAreaElement) &&
        !(e.target as HTMLElement)?.isContentEditable
      ) {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const allowedNav = useMemo(
    () => filterNavByPermissions(NAV_GROUPS, permissions),
    [permissions],
  );

  let current: { group: NavGroup; item: NavItem } | null = null;
  for (const g of allowedNav) {
    const item = g.items.find((i) => isActivePath(pathname, i.href));
    if (item) {
      current = { group: g, item };
      break;
    }
  }

  const shortcut = isMac ? ["⌘", "K"] : ["Ctrl", "K"];

  const sidebarFooter = (isCollapsed: boolean) => (
    <div className={cn("border-t border-border p-3", isCollapsed && "px-2")}>
      <CompanySwitcher
        companyName={companyName}
        companies={companies}
        activeCompanyId={activeCompanyId}
        collapsed={isCollapsed}
      />
    </div>
  );

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="flex min-h-screen">
        {/* Desktop sidebar */}
        <aside
          className={cn(
            "sticky top-0 hidden h-screen shrink-0 flex-col border-r border-border bg-surface transition-[width] duration-200 ease-out lg:flex",
            collapsed ? "w-[68px]" : "w-[264px]",
          )}
        >
          <div
            className={cn(
              "flex h-16 shrink-0 items-center gap-2 px-4",
              collapsed ? "justify-center px-2" : "justify-between",
            )}
          >
            <Brand collapsed={collapsed} />
          </div>

          {!collapsed ? (
            <div className="px-3 pb-1">
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                className="flex w-full items-center gap-2 rounded-lg border border-border bg-surface-secondary px-2.5 py-2 text-[13px] text-muted transition hover:border-[#3282B8]/40 hover:text-foreground"
              >
                <Search className="size-4" />
                <span className="flex-1 text-left">Cari menu…</span>
                <Shortcut keys={shortcut} />
              </button>
            </div>
          ) : (
            <div className="flex justify-center pb-1">
              <button
                type="button"
                aria-label="Cari menu"
                onClick={() => setPaletteOpen(true)}
                className="flex size-10 items-center justify-center rounded-lg text-muted hover:bg-foreground/[0.04] hover:text-foreground"
              >
                <Search className="size-[17px]" />
              </button>
            </div>
          )}

          <div className="flex-1 overflow-y-auto overflow-x-hidden">
            <SidebarNav pathname={pathname} collapsed={collapsed} groups={allowedNav} />
          </div>

          {sidebarFooter(collapsed)}
        </aside>

        {/* Main column */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-3 border-b border-border bg-surface/80 px-4 backdrop-blur-xl md:px-6">
            {/* Mobile menu */}
            <Drawer key={pathname}>
              <Drawer.Trigger
                aria-label="Buka menu"
                className="flex size-9 items-center justify-center rounded-lg border border-border bg-surface text-foreground/80 lg:hidden"
              >
                <Menu className="size-[18px]" />
              </Drawer.Trigger>
              <Drawer.Backdrop>
                <Drawer.Content placement="left" className="w-[min(100%,18rem)]">
                  <Drawer.Dialog className="flex h-full flex-col p-0">
                    <Drawer.Header className="flex h-16 items-center justify-between border-b border-border px-4">
                      <Brand />
                      <Drawer.CloseTrigger />
                    </Drawer.Header>
                    <Drawer.Body className="flex-1 overflow-y-auto p-0">
                      <SidebarNav pathname={pathname} collapsed={false} groups={allowedNav} />
                    </Drawer.Body>
                    {sidebarFooter(false)}
                  </Drawer.Dialog>
                </Drawer.Content>
              </Drawer.Backdrop>
            </Drawer>

<<<<<<< HEAD
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label={collapsed ? "Perluas sidebar" : "Ciutkan sidebar"}
              className="hidden size-9 items-center justify-center rounded-lg text-muted transition hover:bg-foreground/[0.05] hover:text-foreground lg:flex"
            >
              {collapsed ? (
                <PanelLeftOpen className="size-[18px]" />
              ) : (
                <PanelLeftClose className="size-[18px]" />
              )}
            </button>

            {/* Breadcrumb */}
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
              {current && current.group.id !== "home" ? (
                <>
                  <span className="hidden truncate text-muted sm:inline">
                    {current.group.label}
                  </span>
                  <ChevronRight className="hidden size-3.5 shrink-0 text-muted/60 sm:block" />
                </>
              ) : null}
              <span className="truncate font-semibold text-foreground">
                {current?.item.label ?? "Arunika ERP"}
              </span>
            </nav>

            <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                className="hidden items-center gap-2 rounded-lg border border-border bg-surface px-3 py-1.5 text-[13px] text-muted transition hover:border-[#3282B8]/40 hover:text-foreground md:flex lg:hidden xl:flex"
              >
                <Search className="size-4" />
                <span className="pr-6">Cari…</span>
                <Shortcut keys={shortcut} />
              </button>
              <button
                type="button"
                aria-label="Cari menu"
                onClick={() => setPaletteOpen(true)}
                className="flex size-9 items-center justify-center rounded-lg text-muted hover:bg-foreground/[0.05] hover:text-foreground md:hidden"
              >
                <Search className="size-[18px]" />
              </button>

              <Link
                href="/ai"
                className="hidden items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#0F4C75] to-[#3282B8] px-3 py-1.5 text-[13px] font-medium text-white shadow-[0_2px_8px_-2px_rgba(15,76,117,0.5)] transition hover:brightness-110 sm:flex"
              >
                <Sparkles className="size-3.5" />
                Tanya AI
              </Link>

              <NotificationBell active={pathname.startsWith("/notifications")} />

              <div className="mx-1 hidden h-6 w-px bg-border sm:block" />

              <UserMenu userName={userName} roleCode={roleCode} companyName={companyName} />
=======
              <div className="flex items-center gap-2">
                <Link href="/notifications" className="hidden sm:block">
                  <HeroButton variant="ghost" size="sm" isIconOnly aria-label="Notifikasi">
                    <Bell className="size-4" />
                  </HeroButton>
                </Link>
                <Link href="/ai" className="hidden md:block">
                  <HeroButton variant="secondary" size="sm">
                    <Sparkles className="mr-1.5 size-3.5" />
                    AI
                  </HeroButton>
                </Link>
                <div className="hidden lg:block">
                  <AppDropdown
                    label={
                      <HeroButton variant="ghost" size="sm">
                        Tools
                      </HeroButton>
                    }
                    items={[
                      {
                        key: "import",
                        label: "Import CSV",
                        onAction: () => {
                          window.location.href = "/import";
                        },
                      },
                      {
                        key: "reports",
                        label: "Laporan FS",
                        onAction: () => {
                          window.location.href = "/reports";
                        },
                      },
                      {
                        key: "ping",
                        label: "Toast uji",
                        onAction: () => toast.info("Shell dropdown OK"),
                      },
                    ]}
                  />
                </div>
                <Omnibox key={activeCompanyId} companyId={activeCompanyId} />
                {companies.length > 1 ? (
                  <form
                    action={async (data) => {
                      await queryClient.cancelQueries();
                      queryClient.clear();
                      await actionSwitchCompany(data);
                    }}
                    onSubmit={() => queryClient.clear()}
                    className="hidden items-center gap-2 md:flex"
                  >
                    <Select name="companyId" defaultValue={activeCompanyId}>
                      {companies.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </Select>
                    <Button type="submit" variant="secondary">
                      Ganti
                    </Button>
                  </form>
                ) : null}
                <Separator
                  orientation="vertical"
                  className="hidden h-6 sm:block"
                />
                <LogoutLink>
                  <HeroButton variant="secondary" size="sm">
                    Keluar
                  </HeroButton>
                </LogoutLink>
              </div>
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
            </div>
          </header>

          <main className="flex-1 px-4 py-6 md:px-6 lg:px-8 lg:py-8">
            <div key={pathname} className="app-page-enter mx-auto w-full max-w-[1400px]">
              {children}
            </div>
          </main>
        </div>
      </div>

      {paletteOpen ? <CommandPalette
        onClose={() => setPaletteOpen(false)}
        groups={allowedNav}
      /> : null}
    </div>
  );
}
