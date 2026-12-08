<<<<<<< HEAD
import { requirePermission } from "@/lib/auth";
=======
import { assertRequestAccess, requirePermission } from "@/lib/auth";
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
import { withApiHandler } from "@/lib/api-route";
import { unauthorized, validationError } from "@/lib/errors";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  createPortalToken,
  getCustomerPortalData,
  getSupplierPortalData,
  resolvePortalToken,
} from "@/server/services/portal";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const response = await withApiHandler(async () => {
    const authorization = req.headers.get("authorization");
    if (authorization !== null) {
      const token = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(authorization)?.[1];
      if (!token) throw unauthorized("Token portal tidak valid");
      const row = await resolvePortalToken(token);
      if (row.portalType === "CUSTOMER") {
        return {
          portalType: "CUSTOMER",
          company: { name: row.company.name },
          data: await getCustomerPortalData(row.companyId, row.partnerId),
        };
      }
      return {
        portalType: "SUPPLIER",
        company: { name: row.company.name },
        data: await getSupplierPortalData(row.companyId, row.partnerId),
      };
    }

    const ctx = await requirePermission("settings:manage");
    const tokens = await prisma.portalToken.findMany({
      where: { companyId: ctx.companyId },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, portalType: true, partnerId: true, partnerEmail: true, expiresAt: true, isActive: true },
    });
    return {
      tokens: tokens.map((t) => ({
        id: t.id,
        portalType: t.portalType,
        partnerId: t.partnerId,
        partnerEmail: t.partnerEmail,
        expiresAt: t.expiresAt.toISOString(),
        isActive: t.isActive,
      })),
    };
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export async function POST(req: Request) {
  const response = await withApiHandler(async () => {
    const ctx = await requirePermission("settings:manage");
<<<<<<< HEAD
    const body = z.object({
      portalType: z.enum(["CUSTOMER", "SUPPLIER"]),
      partnerId: z.string().min(1).max(128),
      partnerEmail: z.string().max(254),
      daysValid: z.number().int().optional(),
    }).strict().safeParse(await req.json());
    if (!body.success) throw validationError("Input portal tidak valid");
=======
    const body = (await req.json()) as {
      portalType?: "CUSTOMER" | "SUPPLIER";
      partnerId?: string;
      partnerEmail?: string;
      daysValid?: number;
    };
    await assertRequestAccess(ctx, body);
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
    const token = await createPortalToken({
      companyId: ctx.companyId,
      portalType: body.data.portalType,
      partnerId: body.data.partnerId,
      partnerEmail: body.data.partnerEmail,
      daysValid: body.data.daysValid,
    });
    return {
      token: {
        id: token.id,
        portalUrl: `/portal#token=${token.token}`,
        expiresAt: token.expiresAt.toISOString(),
      },
    };
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
