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

test("flushEmailOutbox keeps mail queued while no transport is configured", async () => {
  process.env.SMTP_HOST = "smtp.test";
  db.emailOutbox.findMany.mockResolvedValue([{ id: "m1", toEmail: "a@b.c", subject: "T", body: "M" }]);
  expect(await flushEmailOutbox("company-a")).toEqual({ processed: 0, blocked: true, reason: "EMAIL_TRANSPORT_NOT_CONFIGURED" });
  expect(db.emailOutbox.update).not.toHaveBeenCalled();
});
