import { notifyUser, flushEmailOutbox } from "@/server/services/notifications";

const db = {
  notification: { create: jest.fn() },
  emailOutbox: { create: jest.fn(), findMany: jest.fn(), update: jest.fn() },
};
jest.mock("@/lib/db", () => ({ get prisma() { return db; } }));
const originalHost = process.env.SMTP_HOST;
beforeEach(() => jest.resetAllMocks());
afterEach(() => {
  if (originalHost === undefined) delete process.env.SMTP_HOST;
  else process.env.SMTP_HOST = originalHost;
});

test("notifyUser stores notification and outbox only with email", async () => {
  db.notification.create.mockResolvedValue({ id: "n" });
  await notifyUser({ companyId: "c", userId: "u", type: "info", title: "T", message: "M", email: "a@b.c" });
  expect(db.emailOutbox.create).toHaveBeenCalledWith({ data: expect.objectContaining({
    toEmail: "a@b.c", status: "PENDING",
  }) });
  await notifyUser({ companyId: "c", userId: "u", type: "info", title: "T", message: "M" });
  expect(db.emailOutbox.create).toHaveBeenCalledTimes(1);
});

test("flushEmailOutbox never marks SENT without SMTP; reports DELIVERY_FAILED", async () => {
  delete process.env.SMTP_HOST;
  db.emailOutbox.findMany.mockResolvedValue([{ id: "m1" }]);
  const res = await flushEmailOutbox("company-a");
  expect(db.emailOutbox.findMany).toHaveBeenCalledWith({
    where: { companyId: "company-a", status: { in: ["PENDING", "DELIVERY_FAILED"] } },
    orderBy: { createdAt: "asc" }, take: 20,
  });
  expect(res).toEqual({ processed: 1, sent: 0, failed: 1 });
  expect(db.emailOutbox.update).toHaveBeenCalledWith({ where: { id: "m1" }, data: expect.objectContaining({
    status: "DELIVERY_FAILED", sentAt: null, error: "SMTP_HOST is not configured",
  }) });
});

test("SMTP_HOST set without transport: still never SENT", async () => {
  process.env.SMTP_HOST = "smtp.test";
  db.emailOutbox.findMany.mockResolvedValue([{ id: "m2", toEmail: "a@b.c", subject: "T", body: "M" }]);
  const res = await flushEmailOutbox("company-a");
  expect(res).toEqual({ processed: 1, sent: 0, failed: 1 });
  expect(db.emailOutbox.update).toHaveBeenCalledWith({ where: { id: "m2" }, data: expect.objectContaining({
    status: "DELIVERY_FAILED", sentAt: null, error: expect.stringContaining("not implemented"),
  }) });
  delete process.env.SMTP_HOST;
});

test("database update error propagates (never claims delivery)", async () => {
  delete process.env.SMTP_HOST;
  db.emailOutbox.findMany.mockResolvedValue([{ id: "m3" }]);
  db.emailOutbox.update.mockRejectedValue(new Error("db unavailable"));
  await expect(flushEmailOutbox("company-a")).rejects.toThrow("db unavailable");
});
