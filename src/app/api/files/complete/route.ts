import { z } from "zod";
import { requireTenant } from "@/lib/auth";
import { withApiHandler } from "@/lib/api-route";
import { getCloudinary } from "@/lib/cloudinary";
import { prisma } from "@/lib/db";
import { conflict, notFound, validationError } from "@/lib/errors";

const metadata = z.object({
  asset_id: z.string().min(1), public_id: z.string(), resource_type: z.string(),
  type: z.string(), bytes: z.number().int().positive().max(2147483647),
  format: z.string().optional(), width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
});

export async function POST(req: Request) {
  return withApiHandler(async () => {
    const ctx = await requireTenant();
    const body = z.object({ fileId: z.string().min(1).max(128), publicId: z.string().min(1),
      resourceType: z.enum(["image", "video", "raw"]).default("image") }).safeParse(await req.json());
    if (!body.success) throw validationError("Data file tidak valid");
    const where = { id: body.data.fileId, companyId: ctx.companyId, uploaderId: ctx.user.id, status: "PENDING" as const };
    const existing = await prisma.fileAsset.findFirst({ where });
    if (!existing) throw notFound("File tidak ditemukan");
    const publicId = `arunika/${ctx.companyId}/${existing.entityType ?? "general"}/${existing.id}`;
    if (existing.access !== "AUTHENTICATED" || body.data.publicId !== publicId) throw validationError("File tidak cocok");
    const resourceType = body.data.resourceType;
    let asset;
    try {
      asset = metadata.safeParse(await getCloudinary().api.resource(publicId, { type: "authenticated", resource_type: resourceType }));
    } catch (error) {
      if ((error as { error?: { http_code?: number } } | null)?.error?.http_code === 404) throw notFound("Unggahan tidak ditemukan");
      throw error;
    }
    if (!asset.success || asset.data.public_id !== publicId || asset.data.type !== "authenticated" || asset.data.resource_type !== resourceType) {
      throw validationError("Metadata unggahan tidak cocok");
    }
    const { asset_id, bytes, format, width, height } = asset.data;
    const result = await prisma.fileAsset.updateMany({ where, data: {
      status: "READY", cloudinaryPublicId: publicId, cloudinaryAssetId: asset_id,
      resourceType, format, size: bytes, width, height,
    } });
    if (result.count !== 1) throw conflict("File sudah diproses");
    return { id: existing.id, status: "READY", publicId, url: null };
  });
}
