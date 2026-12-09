import { getSessionUser, getTenantContext } from '@/lib/auth';

const db = { user: { findFirst: jest.fn(), findUnique: jest.fn(), create: jest.fn(), updateMany: jest.fn() }, membership: { findMany: jest.fn() } };
const session = { getUser: jest.fn(), isAuthenticated: jest.fn(), getIdToken: jest.fn() };
const cookie = jest.fn();
jest.mock('@/lib/db', () => ({ get prisma() { return db; } }));
jest.mock('next/headers', () => ({ cookies: async () => ({ get: cookie }) }));
jest.mock('@kinde-oss/kinde-auth-nextjs/server', () => ({ getKindeServerSession: () => session }));
const env = process.env;
const local = { id: 'local', kindeUserId: 'subject', email: 'test@example.com', isActive: true };
beforeEach(() => {
  jest.resetAllMocks();
  process.env = { ...env, MOCK_AUTH: 'false' };
  session.isAuthenticated.mockResolvedValue(true);
  session.getUser.mockResolvedValue({ id: 'subject', email: local.email });
});
afterEach(() => { process.env = env; });

test('production never selects mock user', async () => {
  process.env = { ...process.env, NODE_ENV: 'production', MOCK_AUTH: 'true' };
  session.isAuthenticated.mockResolvedValue(false);
  expect(await getSessionUser()).toBeNull();
  expect(db.user.findUnique).not.toHaveBeenCalled();
  expect(db.user.create).not.toHaveBeenCalled();
});

test('email is not an alternative to an existing provider binding', async () => {
  const other = { ...local, kindeUserId: 'other' };
  db.user.findFirst.mockResolvedValue(other);
  db.user.findUnique.mockImplementation(async ({ where }) => where.email ? other : null);
  session.getIdToken.mockResolvedValue({ sub: 'subject', email: local.email, email_verified: true });
  expect(await getSessionUser()).toBeNull();
  expect(db.user.updateMany).not.toHaveBeenCalled();
});

test.each([0, 1])('verified bootstrap requires an atomic binding (count=%i)', async (count) => {
  db.user.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...local, kindeUserId: null });
  session.getIdToken.mockResolvedValue({ sub: 'subject', email: local.email, email_verified: true });
  db.user.updateMany.mockResolvedValue({ count });
  const user = await getSessionUser();
  expect(db.user.updateMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { id: local.id, kindeUserId: null, isActive: true },
  }));
  expect(user?.kindeUserId ?? null).toBe(count === 1 ? 'subject' : null);
});

test('new identity requires verified email', async () => {
  session.getIdToken.mockResolvedValue({ sub: 'subject', email: local.email, email_verified: false });
  expect(await getSessionUser()).toBeNull();
  expect(db.user.create).not.toHaveBeenCalled();
});

test('stale tenant cookie cannot switch writes to a different tenant', async () => {
  db.user.findUnique.mockResolvedValue(local);
  db.user.findFirst.mockResolvedValue(local);
  cookie.mockReturnValue({ value: 'stale' });
  db.membership.findMany.mockResolvedValue([{ companyId: 'current', company: { isActive: true }, role: { code: 'OWNER', isSystem: true }, branchAccess: [], warehouseAccess: [] }]);
  expect(await getTenantContext()).toBeNull();
});

test('custom role names never inherit system privileges', async () => {
  db.user.findFirst.mockResolvedValue(local);
  db.user.findUnique.mockResolvedValue(local);
  db.membership.findMany.mockResolvedValue([{ companyId: 'current', company: { isActive: true }, role: { code: 'OWNER', isSystem: false, isActive: true, permissions: [] }, branchAccess: [], warehouseAccess: [] }]);
  expect((await getTenantContext())?.permissions).toEqual(new Set());
});
