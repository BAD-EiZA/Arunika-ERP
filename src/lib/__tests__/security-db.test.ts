const adapter = jest.fn();
jest.mock('@prisma/adapter-pg', () => ({ PrismaPg: jest.fn(function (this: unknown, ...args: unknown[]) { adapter(...args); }) }));
jest.mock('@/generated/prisma/client', () => ({ PrismaClient: jest.fn() }));

const originalEnv = process.env;
afterEach(() => { process.env = originalEnv; jest.resetModules(); adapter.mockClear(); });

it.each([
  ['postgresql://db.example/app?sslmode=disable&ssl=0', { rejectUnauthorized: true }],
  ['postgresql://localhost/app?host=db.example&sslmode=disable', { rejectUnauthorized: true }],
  ['postgresql://127.0.0.1/app?sslmode=disable', false],
])('enforces TLS policy for %s', async (url, ssl) => {
  process.env = { ...originalEnv, NODE_ENV: 'production', DATABASE_URL: url };
  await import('@/lib/db');
  expect(adapter).toHaveBeenCalledTimes(1);
  const config = adapter.mock.calls[0][0];
  expect(config.ssl).toEqual(ssl);
  const params = new URL(config.connectionString).searchParams;
  expect(params.has('sslmode')).toBe(false);
  expect(params.has('ssl')).toBe(false);
});
