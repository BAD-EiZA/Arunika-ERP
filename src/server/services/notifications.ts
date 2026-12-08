import { prisma } from "@/lib/db";

export async function notifyUser(input: {
  companyId: string;
  userId: string;
  type: string;
  title: string;
  message: string;
  entityType?: string;
  entityId?: string;
  email?: string;
}) {
  const notification = await prisma.notification.create({
    data: {
      companyId: input.companyId,
      userId: input.userId,
      type: input.type,
      title: input.title,
      message: input.message,
      entityType: input.entityType,
      entityId: input.entityId,
    },
  });

  if (input.email) {
    await prisma.emailOutbox.create({
      data: {
        companyId: input.companyId,
        toEmail: input.email,
        subject: input.title,
        body: input.message,
        status: "PENDING",
        entityType: input.entityType,
        entityId: input.entityId,
      },
    });
  }

  return notification;
}

export async function listNotifications(companyId: string, userId: string) {
  return prisma.notification.findMany({
    where: { companyId, userId },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}

export async function markNotificationRead(id: string, userId: string, companyId: string) {
  return prisma.notification.updateMany({
    where: { id, userId, companyId, readAt: null },
    data: { readAt: new Date() },
  });
}
export function isSmtpConfigured() {
  return Boolean(process.env.SMTP_HOST);
}

<<<<<<< HEAD
/**
 * ponytail: SMTP stub blocked on nodemailer (lead owns deps). Swap sendViaSmtp
 * for real transport when installed. No SMTP_HOST → DELIVERY_FAILED, never SENT.
 * Failed rows retry on each flush; no attempt/backoff/atomic claim (schema frozen).
 * Add attempts + lease when schema unlocks; concurrent flushes can duplicate emails.
 */
export async function flushEmailOutbox(companyId: string, limit = 20) {
  const pending = await prisma.emailOutbox.findMany({
    where: { companyId, status: { in: ["PENDING", "DELIVERY_FAILED"] } },
    orderBy: { createdAt: "asc" },
    take: limit,
  });

  let sent = 0;
  let failed = 0;
  for (const mail of pending) {
    if (!isSmtpConfigured()) {
      await prisma.emailOutbox.update({
        where: { id: mail.id },
        data: { status: "DELIVERY_FAILED", sentAt: null, error: "SMTP_HOST is not configured" },
      });
      failed++;
      continue;
    }
    try {
      await sendViaSmtp(mail);
    } catch (err) {
      const message = err instanceof Error ? err.message : "unknown SMTP error";
      await prisma.emailOutbox.update({
        where: { id: mail.id },
        data: { status: "DELIVERY_FAILED", sentAt: null, error: message },
      });
      failed++;
      continue;
    }
    await prisma.emailOutbox.update({
      where: { id: mail.id },
      data: { status: "SENT", sentAt: new Date(), error: null },
    });
    sent++;
  }
  return { processed: pending.length, sent, failed };
}

/** Single seam: swap body for nodemailer.sendMail once lead installs it. */
export async function sendViaSmtp(_mail: { toEmail: string; subject: string; body: string }) {
  throw new Error("SMTP transport not implemented (nodemailer approval pending)");
=======
/** No documented provider configuration exists; retain queued mail until a real transport is configured. */
export async function flushEmailOutbox(limit = 20) {
  void limit; // Preserve existing callers while delivery is blocked.
  // ponytail: Add provider delivery only with a documented contract and verified acceptance response.
  return { processed: 0, blocked: true, reason: "EMAIL_TRANSPORT_NOT_CONFIGURED" };
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
}
