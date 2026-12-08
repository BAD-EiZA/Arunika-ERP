import { POST } from '@/app/api/files/complete/route';
import { POST as sign } from '@/app/api/files/signature/route';

it.each([{ access: 'public' }, { entityType: '../other' }])('rejects unsafe signature input: %j', async (body) => {
  const response = await sign(new Request('https://erp.example/api/files/signature', {
    method: 'POST', body: JSON.stringify(body),
  }));
  expect(response.status).toBe(422);
});

it('does not ask the provider about a file outside the pending owner scope', async () => {
  db.fileAsset.findFirst.mockResolvedValue(null);
  expect((await POST(request())).status).toBe(404);
  expect(db.fileAsset.findFirst).toHaveBeenCalledWith({ where: { id: 'f', companyId: 'c', uploaderId: 'owner', status: 'PENDING' } });
  expect(resource).not.toHaveBeenCalled();
});

const db = { fileAsset: { findFirst: jest.fn(), update: jest.fn(), updateMany: jest.fn() } };
const resource = jest.fn();
jest.mock('@/lib/db', () => ({ get prisma() { return db; } }));
jest.mock('@/lib/auth', () => ({ requireTenant: async () => ({ companyId: 'c', user: { id: 'owner' } }) }));
jest.mock('@/lib/cloudinary', () => ({ getCloudinary: () => ({ api: { resource } }) }));
beforeEach(() => jest.resetAllMocks());
const request = () => new Request('https://erp.example/api/files/complete', {
  method: 'POST', body: JSON.stringify({ fileId: 'f', publicId: 'arunika/c/general/f', bytes: 1 }),
});

it('requires matching provider metadata before marking ready', async () => {
  db.fileAsset.findFirst.mockResolvedValue({ id: 'f', uploaderId: 'owner', status: 'PENDING', access: 'AUTHENTICATED' });
  resource.mockResolvedValue({ public_id: 'arunika/c/general/f', resource_type: 'image', type: 'upload' });
  expect((await POST(request())).status).toBe(422);
  expect(db.fileAsset.update).not.toHaveBeenCalled();
  expect(db.fileAsset.updateMany).not.toHaveBeenCalled();
});

it('persists verified metadata using an atomic pending-owner filter', async () => {
  db.fileAsset.findFirst.mockResolvedValue({ id: 'f', uploaderId: 'owner', status: 'PENDING', access: 'AUTHENTICATED' });
  resource.mockResolvedValue({ asset_id: 'asset', public_id: 'arunika/c/general/f', resource_type: 'image', type: 'authenticated', bytes: 20 });
  db.fileAsset.updateMany.mockResolvedValue({ count: 1 });
  expect((await POST(request())).status).toBe(200);
  expect(db.fileAsset.updateMany).toHaveBeenCalledWith({ where: { id: 'f', companyId: 'c', uploaderId: 'owner', status: 'PENDING' }, data: expect.objectContaining({ size: 20, status: 'READY' }) });
});
