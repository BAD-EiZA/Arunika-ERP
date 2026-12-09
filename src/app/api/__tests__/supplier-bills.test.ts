import { POST } from '@/app/api/erp/supplier-bills/route';
import { createSupplierBill } from '@/server/services/procurement';

jest.mock('@/lib/db', () => ({ prisma: {} }));
jest.mock('@/lib/auth', () => ({ requirePermission: async () => ({ companyId: 'c', user: { id: 'u' } }), assertRequestAccess: async () => undefined }));
jest.mock('@/lib/api-view', () => ({ requireView: async () => ({ companyId: 'c' }) }));
jest.mock('@/server/services/procurement', () => ({ createSupplierBill: jest.fn() }));

const items = [{ productId: 'p', description: 'Item', quantity: 1, unitPrice: 10 }];
const post = (body: unknown) =>
  POST(new Request('https://erp.example/api/erp/supplier-bills', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }));

beforeEach(() => jest.resetAllMocks());

it('POST rejects a bill without purchaseOrderId at the boundary and never reaches the service', async () => {
  const res = await post({ supplierId: 's', items });
  expect(res.status).toBe(422);
  expect(await res.json()).toEqual({ error: 'Tagihan tanpa PO belum didukung', code: 'VALIDATION' });
  expect(createSupplierBill).not.toHaveBeenCalled();
});

it('POST with a blank purchaseOrderId is treated as missing', async () => {
  const res = await post({ supplierId: 's', purchaseOrderId: '   ', items });
  expect(res.status).toBe(422);
  expect(createSupplierBill).not.toHaveBeenCalled();
});

it('POST with purchaseOrderId delegates to the service with the tenant context', async () => {
  (createSupplierBill as jest.Mock).mockResolvedValueOnce({ id: 'b', number: 'SB/1', total: '10', status: 'OPEN' });
  const res = await post({ supplierId: 's', purchaseOrderId: 'po', supplierInvoiceNo: 'INV', items });
  expect(res.status).toBe(200);
  expect(createSupplierBill).toHaveBeenCalledWith({
    companyId: 'c', userId: 'u', supplierId: 's', purchaseOrderId: 'po', supplierInvoiceNo: 'INV', items,
  });
  expect(await res.json()).toEqual({ bill: { id: 'b', number: 'SB/1', total: '10', status: 'OPEN' } });
});
