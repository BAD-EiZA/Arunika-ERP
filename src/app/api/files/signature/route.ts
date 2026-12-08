import { z } from "zod";
import { withApiHandler } from "@/lib/api-route";
import { requireTenant } from "@/lib/auth";
import { createUploadSignature } from "@/lib/cloudinary";
import { prisma } from "@/lib/db";
import { validationError } from "@/lib/errors";

export async function POST(req: Request) {
  return withApiHandler(async () => {
    const ctx = await requireTenant();
    const parsed = z.object({
      entityType: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).optional(),
      entityId: z.string().min(1).max(128).optional(),
      filename: z.string().max(255).optional(),
      access: z.literal("authenticated").optional(),
    }).strict().safeParse(await req.json());
    if (!parsed.success) throw validationError("Data file tidak valid");
    const body = parsed.data;
    const folder = `arunika/${ctx.companyId}/${body.entityType ?? "general"}`;

    const file = await prisma.fileAsset.create({
      data: {
        companyId: ctx.companyId,
        uploaderId: ctx.user.id,
        status: "PENDING",
        access: "AUTHENTICATED",
        originalFilename: body.filename,
        entityType: body.entityType,
        entityId: body.entityId,
      },
    });

    const signature = createUploadSignature({
      folder,
      publicId: file.id,
      accessMode: "authenticated",
    });

    return { fileId: file.id, ...signature };
  });
}
