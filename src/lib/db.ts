import { PrismaClient } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const url = new URL(process.env.DATABASE_URL);
  const mode = url.searchParams.get("sslmode");
  const local = (url.protocol === "postgres:" || url.protocol === "postgresql:") &&
    !url.searchParams.has("host") && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  // pg URL parameters can override the explicit TLS configuration.
  for (const key of ["ssl", "sslmode", "sslcert", "sslkey", "sslrootcert", "sslnegotiation", "uselibpqcompat"]) url.searchParams.delete(key);
  const adapter = new PrismaPg({
    connectionString: url.toString(),
    connectionTimeoutMillis: 10000,
    ssl: local && (mode === null || mode === "disable") ? false : { rejectUnauthorized: true },
  });
  return new PrismaClient({ adapter });
}

export const prisma = globalForPrisma.prisma ?? createClient();
if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
