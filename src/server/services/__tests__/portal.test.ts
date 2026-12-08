import { createHash } from "node:crypto";
import {
  createPortalToken,
  resolvePortalToken,
  getCustomerPortalData,
  getSupplierPortalData,
} from "@/server/services/portal";

const db = {
  portalToken: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
  customer: { findFirst: jest.fn() },
  supplier: { findFirst: jest.fn() },
  salesOrder: { findMany: jest.fn() },
  salesInvoice: { findMany: jest.fn() },
  customerPayment: { findMany: jest.fn() },
  purchaseOrder: { findMany: jest.fn() },
  supplierBill: { findMany: jest.fn() },
  supplierPayment: { findMany: jest.fn() },
};
jest.mock("@/lib/db", () => ({ get prisma() { return db; } }));
beforeEach(() => jest.resetAllMocks());

test("issue portal token lowercases email, defaults 30d, rejects bad email", async () => {
  db.customer.findFirst.mockResolvedValueOnce({ id: "p" });
  db.portalToken.create.mockImplementation(async ({ data }) => ({ ...data, id: "issued" }));
  const issued = await createPortalToken({ companyId: "c", portalType: "CUSTOMER", partnerId: "p", partnerEmail: "A@B.com" });
  expect(db.portalToken.create).toHaveBeenCalledWith({ data: expect.objectContaining({
    partnerEmail: "a@b.com", isActive: true, token: createHash("sha256").update(issued.token).digest("hex"),
  }) });
  const expires: Date = db.portalToken.create.mock.calls[0][0].data.expiresAt;
  expect(Math.abs(expires.getTime() - Date.now() - 30 * 864e5)).toBeLessThan(2000);
  await expect(createPortalToken({ companyId: "c", portalType: "CUSTOMER", partnerId: "p", partnerEmail: "bad" }))
    .rejects.toMatchObject({ code: "VALIDATION" });
});

test("resolve portal token: ok, invalid, expired", async () => {
  const token = "a".repeat(43);
  const row = { id: "t", portalType: "CUSTOMER", expiresAt: new Date(Date.now() + 864e5), company: {} };
  db.portalToken.findFirst.mockResolvedValueOnce(row);
  expect(await resolvePortalToken(token)).toBe(row);
  expect(db.portalToken.findFirst).toHaveBeenCalledWith(expect.objectContaining({
    where: { token: createHash("sha256").update(token).digest("hex"), isActive: true, company: { isActive: true } },
  }));
  expect(db.portalToken.update).toHaveBeenCalledWith({ where: { id: "t" }, data: { lastAccessAt: expect.any(Date) } });
  db.portalToken.findFirst.mockResolvedValueOnce(null);
  await expect(resolvePortalToken(token)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  db.portalToken.findFirst.mockResolvedValueOnce({ id: "t2", portalType: "CUSTOMER", expiresAt: new Date(Date.now() - 1000) });
  await expect(resolvePortalToken(token)).rejects.toMatchObject({ status: 401 });
  expect(db.portalToken.update).toHaveBeenCalledTimes(1);
});

test("customer portal data maps rows; 404 when missing", async () => {
  db.customer.findFirst.mockResolvedValueOnce({ id: "cu", code: "C1", name: "Cust", email: "c@x" });
  db.salesOrder.findMany.mockResolvedValue([{ number: "SO/1", status: "APPROVED", total: "100", orderDate: new Date() }]);
  db.salesInvoice.findMany.mockResolvedValue([{ number: "INV/1", status: "ISSUED", total: "100", balance: "40", dueDate: null }]);
  db.customerPayment.findMany.mockResolvedValue([]);
  const data = await getCustomerPortalData("c", "cu");
  expect(data.customer.code).toBe("C1");
  expect(data.orders[0].number).toBe("SO/1");
  expect(data.invoices[0].balance).toBe("40");
  db.customer.findFirst.mockResolvedValueOnce(null);
  await expect(getCustomerPortalData("c", "cu")).rejects.toMatchObject({ code: "NOT_FOUND" });
});

test("supplier portal data maps rows; 404 when missing", async () => {
  db.supplier.findFirst.mockResolvedValueOnce({ id: "su", code: "S1", name: "Sup", email: null });
  db.purchaseOrder.findMany.mockResolvedValue([]);
  db.supplierBill.findMany.mockResolvedValue([{ number: "BILL/1", status: "POSTED", total: "9", balance: "9" }]);
  db.supplierPayment.findMany.mockResolvedValue([{ number: "PAY/1", amount: "1", paymentDate: new Date(), status: "POSTED" }]);
  const data = await getSupplierPortalData("c", "su");
  expect(data.supplier.name).toBe("Sup");
  expect(data.bills[0].number).toBe("BILL/1");
  db.supplier.findFirst.mockResolvedValueOnce(null);
  await expect(getSupplierPortalData("c", "su")).rejects.toMatchObject({ code: "NOT_FOUND" });
});
