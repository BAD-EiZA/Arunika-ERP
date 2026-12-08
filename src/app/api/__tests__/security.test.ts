import { GET as readiness } from '@/app/api/health/ready/route';
import { GET as hr } from '@/app/api/erp/hr/route';
import { GET as crm } from '@/app/api/erp/crm/route';
import { GET as portal } from '@/app/api/erp/portal/route';
import { POST as notification } from '@/app/api/erp/notifications/route';
import { forbidden } from '@/lib/errors';
import { jsonError } from '@/lib/api-route';
import config from '../../../../next.config';

const db = {
  $queryRaw: jest.fn(), employee: { findMany: jest.fn() },
  attendanceRecord: { findMany: jest.fn() }, leaveRequest: { findMany: jest.fn() },
  portalToken: { findMany: jest.fn() }, crmLead: { findMany: jest.fn() }, crmOpportunity: { findMany: jest.fn() },
};
const permission = jest.fn();
const tenant = jest.fn();
jest.mock('@/lib/db', () => ({ get prisma() { return db; } }));
jest.mock('@/lib/auth', () => ({ get requirePermission() { return permission; }, get requireTenant() { return tenant; } }));

const flush = jest.fn();
jest.mock('@/server/services/notifications', () => ({ get flushEmailOutbox() { return flush; }, listNotifications: jest.fn(), markNotificationRead: jest.fn(), notifyUser: jest.fn() }));

beforeEach(() => jest.resetAllMocks());

const request = new Request('https://erp.example/api/erp/portal');
const privateMessage = 'database internal endpoint';

it('does not return internal errors to API callers', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const response = jsonError(new Error(privateMessage));
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain(privateMessage);
  } finally { log.mockRestore(); }
});

it('readiness returns 503 without database diagnostics', async () => {
  db.$queryRaw.mockRejectedValueOnce(new Error(privateMessage));
  const response = await readiness();
  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain(privateMessage);
});

it('HR employee directory redacts salary without sensitive grant', async () => {
  permission.mockResolvedValueOnce({ companyId: 'tenant', permissions: new Set(['employee:view']) });
  db.employee.findMany.mockResolvedValueOnce([{ id: 'emp', baseSalary: 987654321 }]);
  db.attendanceRecord.findMany.mockResolvedValueOnce([]);
  db.leaveRequest.findMany.mockResolvedValueOnce([]);
  const response = await hr();
  expect(response.status).toBe(200);
  expect((await response.json()).employees[0].baseSalary).toBeNull();
});

it('CRM GET mirrors the /crm page gate before database access', async () => {
  tenant.mockResolvedValueOnce({ companyId: 'tenant', permissions: new Set(['company:view']) });
  db.crmLead.findMany.mockResolvedValue([]);
  db.crmOpportunity.findMany.mockResolvedValue([]);
  expect((await crm()).status).toBe(403);
  expect(db.crmLead.findMany).not.toHaveBeenCalled();
});

it('portal admin list requires settings:manage and strips bearer secrets', async () => {
  permission.mockResolvedValueOnce({ companyId: 'tenant' });
  tenant.mockResolvedValueOnce({ companyId: 'tenant' });
  db.portalToken.findMany.mockResolvedValueOnce([{ token: 'bearer-secret', expiresAt: new Date() }]);
  const response = await portal(request);
  expect(permission).toHaveBeenCalledWith('settings:manage');
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(await response.text()).not.toContain('bearer-secret');
});

it('rejects a malformed bearer without falling back to portal administration', async () => {
  const response = await portal(new Request(request, { headers: { Authorization: 'Bearer invalid' } }));
  expect(response.status).toBe(401);
  expect(permission).not.toHaveBeenCalled();
  expect(db.portalToken.findMany).not.toHaveBeenCalled();
});

it('email flush is limited to settings admins and the caller tenant', async () => {
  tenant.mockResolvedValueOnce({ companyId: 'tenant' });
  permission.mockRejectedValueOnce(forbidden());
  const response = await notification(new Request('https://erp.example/api/erp/notifications', {
    method: 'POST', body: JSON.stringify({ action: 'flush_email' }),
  }));
  expect(response.status).toBe(403);
  expect(permission).toHaveBeenCalledWith('settings:manage', 'tenant');
  expect(flush).not.toHaveBeenCalled();
});

it('sets a no-referrer policy and prevents embedding', async () => {
  const headers = await config.headers?.();
  expect(headers?.find((rule) => rule.source === '/:path*')?.headers).toEqual(expect.arrayContaining([
    { key: 'Referrer-Policy', value: 'no-referrer' },
    { key: 'X-Frame-Options', value: 'DENY' },
  ]));
});
