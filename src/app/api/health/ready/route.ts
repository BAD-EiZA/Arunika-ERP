import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { ROUTE_PERMISSIONS } from "@/lib/nav-access";

export const dynamic = "force-dynamic";

export async function GET() {
  const checks: Array<{ name: string; ok: boolean; detail?: string }> = [];

  try {
    await prisma.$queryRaw`SELECT 1`;
    checks.push({ name: "database", ok: true, detail: "postgres reachable" });
  } catch {
    checks.push({
      name: "database",
      ok: false,
      detail: "database unavailable",
    });
  }

  checks.push({
    name: "kinde",
    ok: Boolean(process.env.KINDE_CLIENT_ID && process.env.KINDE_ISSUER_URL),
    detail: "identity configuration",
  });
  checks.push({
    name: "cloudinary",
    ok: Boolean(
      process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET,
    ),
    detail: "upload configuration",
  });
  checks.push({
    name: "mock_auth",
    ok: process.env.MOCK_AUTH !== "true" || process.env.NODE_ENV !== "development",
    detail:
      process.env.MOCK_AUTH === "true" && process.env.NODE_ENV === "development"
        ? "MOCK_AUTH enabled (dev only)"
        : "using real auth",
  });

  const modules = [...new Set(Object.keys(ROUTE_PERMISSIONS).map((path) => path.split("/")[1]))];

  const ok = checks.every((c) => c.ok);
  return NextResponse.json({
    ok,
    time: new Date().toISOString(),
    checks,
    modules,
    version: "0.9.0",
  }, { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
