import { GET } from '@/app/api/erp/dashboard/route';
import { requireView } from '@/lib/api-view';

const db = { product: { count: jest.fn() }, customer: { count: jest.fn() } };
const tenant = jest.fn();
jest.mock('@/lib/db', () => ({ get prisma() { return db; } }));
jest.mock('@/lib/auth', () => ({ get requireTenant() { return tenant; }, get requirePermission() { return tenant; } }));
beforeEach(() => jest.resetAllMocks());

it('dashboard only queries modules the membership may read', async () => {
  tenant.mockResolvedValueOnce({ companyId: 'tenant', permissions: new Set(['customer:view']) });
  db.customer.count.mockResolvedValue(3);
  const response = await GET();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ productCount: 0, customerCount: 3, supplierCount: 0, salesInvoices: [] });
  expect(db.customer.count).toHaveBeenCalledWith({ where: { companyId: 'tenant', isArchived: false } });
  expect(db.product.count).not.toHaveBeenCalled();
});

it.each(['products', 'invoices', 'supplier-bills', 'finance/journals', 'tax/documents', 'manufacturing', 'crm'] as const)(
  '%s rejects a tenant member without module grants', async (module) => {
    tenant.mockResolvedValueOnce({ companyId: 'tenant', permissions: new Set(['company:view']) });
    await expect(requireView(module)).rejects.toMatchObject({ status: 403 });
  },
);
