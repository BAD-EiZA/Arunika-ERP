import { GET } from "@/app/api/erp/pdf/[type]/[id]/route";
import { forbidden } from "@/lib/errors";
import { requirePermission } from "@/lib/auth";

jest.mock("@/lib/auth", () => ({ requirePermission: jest.fn() }));
jest.mock("@/lib/db", () => ({ prisma: { company: { findUnique: jest.fn() } } }));
jest.mock("@/lib/pdf", () => ({ buildSimplePdf: jest.fn() }));

const permission = jest.mocked(requirePermission);

it.each([
  ["invoice", "invoice:view"],
  ["po", "purchase_order:view"],
  ["so", "sales_order:view"],
  ["do", "delivery_order:view"],
])("menolak unduh %s tanpa permission %s", async (type, code) => {
  permission.mockRejectedValueOnce(forbidden());
  const response = await GET(new Request("http://localhost"), { params: Promise.resolve({ type, id: "doc1" }) });
  expect(response.status).toBe(403);
  expect(permission).toHaveBeenCalledWith(code);
});

it("menolak jenis dokumen tidak dikenal tanpa akses database", async () => {
  const response = await GET(new Request("http://localhost"), { params: Promise.resolve({ type: "toString", id: "doc1" }) });
  expect(response.status).toBe(400);
  expect(permission).not.toHaveBeenCalled();
});
