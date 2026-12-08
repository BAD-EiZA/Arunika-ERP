import { requireTenant } from "@/lib/auth";
import { forbidden } from "@/lib/errors";
import { ROUTE_PERMISSIONS } from "@/lib/nav-access";
import { hasAnyPermission } from "@/lib/permissions";

/** API module → the page whose nav gate it shares (single RBAC source of truth). */
const PAGES = {
  ai: "/ai",
  crm: "/crm",
  "credit-notes": "/returns",
  deliveries: "/sales/deliveries",
  pos: "/pos",
  products: "/master-data/products",
  customers: "/master-data/customers",
  suppliers: "/master-data/suppliers",
  invoices: "/sales/invoices",
  "customer-payments": "/sales/payments",
  "sales-orders": "/sales/orders",
  stock: "/inventory/stock",
  wms: "/wms",
  "purchase-orders": "/procurement/purchase-orders",
  "purchase-requests": "/procurement/requests",
  "goods-receipts": "/procurement/goods-receipts",
  "supplier-bills": "/procurement/bills",
  "supplier-payments": "/procurement/payments",
  rfq: "/procurement/rfq",
  matching: "/procurement/matching",
  manufacturing: "/manufacturing",
  "finance/accounts": "/finance/accounts",
  "finance/approvals": "/finance/approvals",
  "finance/assets": "/finance/assets",
  "finance/bank": "/finance/bank",
  "finance/budget": "/finance/budget",
  "finance/expenses": "/finance/expenses",
  "finance/journals": "/finance/journals",
  "finance/periods": "/finance/periods",
  "finance/recurring": "/finance/recurring",
  "tax/codes": "/tax/codes",
  "tax/documents": "/tax/documents",
} as const;

/** GET reads require the same permission that opens the module page in the UI. */
export async function requireView(module: keyof typeof PAGES) {
  const ctx = await requireTenant();
  const required = ROUTE_PERMISSIONS[PAGES[module]];
  if (!required?.length || !hasAnyPermission(ctx.permissions, required)) throw forbidden("Permission tidak mencukupi");
  return ctx;
}
