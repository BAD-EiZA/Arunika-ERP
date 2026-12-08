<<<<<<< HEAD
import { createPosOrder, openPosSession, closePosSession } from "@/server/services/pos";
import { postStockMovement } from "@/server/services/inventory";
import { postJournal } from "@/server/services/accounting";
import { nextDocumentNumber } from "@/lib/document-number";
import { POST } from "@/app/api/erp/pos/route";

jest.mock("@/lib/auth", () => ({ requirePermission: jest.fn(async () => ({ companyId: "c", user: { id: "u" } })) }));
jest.mock("@/lib/api-view", () => ({ requireView: jest.fn() }));

const tx = {
  $queryRaw: jest.fn(),
  posSession: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
  posOrder: { create: jest.fn(), findFirst: jest.fn() },
};
const db = { ...tx, $transaction: jest.fn() };
jest.mock("@/lib/db", () => ({ get prisma() { return db; } }));
jest.mock("@/lib/document-number", () => ({ nextDocumentNumber: jest.fn(async () => "POS/1") }));
jest.mock("@/lib/idempotency", () => ({ newIdempotencyKey: jest.fn(() => "key") }));
jest.mock("@/server/services/inventory", () => ({ postStockMovement: jest.fn(async () => ({ totalCost: "4.50" })) }));
jest.mock("@/server/services/accounting", () => ({ postJournal: jest.fn() }));

const input = { companyId: "c", userId: "u", sessionId: "s", warehouseId: "w",
  requestId: "b16a8820-c43c-454a-a79f-842ea0351dc3",
  items: [{ productId: "p", quantity: 2, unitPrice: 10 }, { productId: "p", quantity: 1, unitPrice: 10 }] };

beforeEach(() => {
  jest.clearAllMocks();
  db.$transaction.mockImplementation(async (fn: (client: unknown) => unknown) => fn(tx));
  tx.posSession.findFirst.mockReset().mockResolvedValue({ id: "s", status: "OPEN", warehouseId: "w" });
  tx.posOrder.findFirst.mockReset().mockResolvedValue(null);
  tx.posOrder.create.mockImplementation(async ({ data }) => ({ ...data, id: "o",
    items: data.items.create.map((item: object, index: number) => ({ ...item, id: `l${index}` })),
  }));
});

test("POS session open and close", async () => {
  tx.posSession.findFirst.mockResolvedValueOnce(null);
  tx.posSession.create.mockResolvedValue({ id: "s" });
  tx.posSession.update.mockResolvedValue({ status: "CLOSED" });
  expect((await openPosSession({ companyId: "c", openingCash: "10" })).id).toBe("s");
  expect(tx.posSession.create.mock.calls[0][0].data.openingCash).toBe("10.00");
  expect((await closePosSession("c", "s")).status).toBe("CLOSED");
});

test("POS session errors", async () => {
  tx.posSession.findFirst.mockResolvedValueOnce({ id: "s" }).mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ status: "CLOSED" });
  await expect(openPosSession({ companyId: "c" })).rejects.toMatchObject({ code: "CONFLICT" });
  await expect(closePosSession("c", "s")).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(closePosSession("c", "s")).rejects.toMatchObject({ code: "CONFLICT" });
});

test("checkout posts both same-product lines at stock cost and books net cash and COGS", async () => {
  await expect(createPosOrder({ ...input, paidAmount: 50 })).resolves.toMatchObject({ total: "30.00", paidAmount: "50.00" });
  expect(postStockMovement).toHaveBeenNthCalledWith(1, tx, expect.objectContaining({ type: "SALES_DELIVERY", quantity: "2.0000", idempotencyKey: "pos:o:l0" }));
  expect(postStockMovement).toHaveBeenNthCalledWith(2, tx, expect.objectContaining({ quantity: "1.0000", idempotencyKey: "pos:o:l1" }));
  expect(jest.mocked(postStockMovement).mock.calls[0][1]).not.toHaveProperty("unitCost");
  expect(postJournal).toHaveBeenCalledWith(tx, expect.objectContaining({ sourceDocId: "o", idempotencyKey: "je:pos:o", lines: [
    { accountCode: "1100", debit: "30.00" }, { accountCode: "4100", credit: "30.00" },
    { accountCode: "5100", debit: "9.00" }, { accountCode: "1130", credit: "9.00" },
  ] }));
  await closePosSession("c", "s");
  expect(tx.$queryRaw.mock.calls[1]).toEqual(tx.$queryRaw.mock.calls[2]);
  expect(tx.$queryRaw.mock.invocationCallOrder[1]).toBeLessThan(tx.posSession.findFirst.mock.invocationCallOrder[0]);
});

test.each([{ paidAmount: 1 }, { paidAmount: "bad" }, { paymentMethod: "CARD", paidAmount: 31 },
  { paymentMethod: "OTHER" }, { items: [] }, { warehouseId: "other" }])("rejects invalid checkout %j before writes", async (override) => {
  await expect(createPosOrder({ ...input, ...override })).rejects.toMatchObject({ code: "VALIDATION" });
  expect(tx.posOrder.create).not.toHaveBeenCalled();
  expect(postStockMovement).not.toHaveBeenCalled();
});

test("rejects checkout without an open session", async () => {
  tx.posSession.findFirst.mockResolvedValueOnce(null);
  await expect(createPosOrder(input)).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(tx.posOrder.create).not.toHaveBeenCalled();
});

test("journal rejection aborts the checkout transaction", async () => {
  const commit = jest.fn();
  db.$transaction.mockImplementation(async (fn: (client: unknown) => unknown) => {
    const result = await fn(tx);
    commit(result);
    return result;
  });
  jest.mocked(postJournal).mockRejectedValueOnce(new Error("period closed"));
  await expect(createPosOrder({ ...input, paymentMethod: "TRANSFER" })).rejects.toThrow("period closed");
  expect(postStockMovement).toHaveBeenCalledTimes(2);
  expect(postJournal).toHaveBeenCalledWith(tx, expect.objectContaining({ lines: expect.arrayContaining([{ accountCode: "1110", debit: "30.00" }]) }));
  expect(commit).not.toHaveBeenCalled();
});

test("checkout requests the session lock before stock posting and finishes stock posting before the journal", async () => {
  await createPosOrder(input);
  expect(tx.$queryRaw.mock.calls[1][0].join("?")).toContain('FROM "PosSession"');
  const stock = jest.mocked(postStockMovement).mock.invocationCallOrder;
  expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.posOrder.findFirst.mock.invocationCallOrder[0]);
  expect(tx.$queryRaw.mock.invocationCallOrder[1]).toBeLessThan(stock[0]);
  expect(stock[1]).toBeLessThan(jest.mocked(postJournal).mock.invocationCallOrder[0]);
});

function checkoutRequest(overrides: Record<string, unknown> = {}) {
  return new Request("http://localhost/api/erp/pos", {
    method: "POST",
    body: JSON.stringify({ ...input, action: "order", ...overrides }),
  });
}

test("a rolled-back checkout can retry; a committed checkout replays after session close", async () => {
  // Publish the order only when the transaction callback succeeds.
  let committed: { id: string; companyId: string } | undefined;
  db.$transaction.mockImplementation(async (fn: (client: unknown) => unknown) => {
    const result = await fn(tx) as typeof committed;
    committed = result;
    return result;
  });
  tx.posOrder.findFirst.mockImplementation(async ({ where }) =>
    committed?.id === where.id && committed?.companyId === where.companyId ? committed : null,
  );
  tx.posOrder.create.mockImplementation(async ({ data }) => ({ ...data,
    id: data.id ?? `order-${tx.posOrder.create.mock.calls.length}`,
    items: data.items.create.map((line: object) => ({ ...line })),
  }));

  jest.mocked(postJournal).mockRejectedValueOnce(new Error("period closed"));
  await expect(createPosOrder(input)).rejects.toThrow("period closed");
  expect(committed).toBeUndefined();
  expect(postStockMovement).toHaveBeenCalledTimes(2);
  jest.clearAllMocks();

  const first = await POST(checkoutRequest());
  expect(first.status).toBe(200);
  tx.posSession.findFirst.mockResolvedValue(null);
  const replay = await POST(checkoutRequest());
  expect(replay.status).toBe(200);
  expect(await replay.json()).toEqual(await first.json());
  expect(nextDocumentNumber).toHaveBeenCalledTimes(1);
  expect(tx.posOrder.create).toHaveBeenCalledTimes(1);
  expect(postStockMovement).toHaveBeenCalledTimes(2);
  expect(postJournal).toHaveBeenCalledTimes(1);

  const changed = await POST(checkoutRequest({ paidAmount: 40 }));
  expect(changed.status).toBe(409);
  expect(tx.posOrder.create).toHaveBeenCalledTimes(1);
});

test.each([undefined, "invalid", 42])("rejects request ID %p before entering a transaction", async (requestId) => {
  const response = await POST(checkoutRequest({ requestId }));
  expect(response.status).toBe(422);
  expect(db.$transaction).not.toHaveBeenCalled();
});

test("invalid drawer counts cannot open or close a session", async () => {
  await expect(openPosSession({ companyId: "c", openingCash: -1 })).rejects.toMatchObject({ code: "VALIDATION" });
  await expect(closePosSession("c", "s", "bad")).rejects.toMatchObject({ code: "VALIDATION" });
  expect(db.$transaction).not.toHaveBeenCalled();
=======
import { createPosOrder } from "../pos";
import { postStockMovement } from "../inventory";
const db = { posSession: { findFirst: jest.fn(async () => ({ id: "s" })) }, $transaction: jest.fn() };
jest.mock("@/lib/db", () => ({ get prisma() { return db; } }));
jest.mock("@/lib/document-number", () => ({ nextDocumentNumber: jest.fn(async () => "POS/1") }));
jest.mock("../inventory", () => ({ postStockMovement: jest.fn() }));
beforeEach(() => jest.clearAllMocks());
it.each([false, true])("POS respects unrelated reservations unless company permits negative stock (%s)", async (allowNegativeStock) => {
  const tx = {
    company: { findUnique: jest.fn(async () => ({ allowNegativeStock })) },
    posOrder: { create: jest.fn(async () => ({ id: "o", number: "POS/1", items: [{ productId: "p", quantity: "10", unitPrice: "1" }] })) },
  };
  db.$transaction.mockImplementation((fn: (client: typeof tx) => unknown) => fn(tx));
  jest.mocked(postStockMovement).mockImplementation(async (_, input) => {
    // onHand=10, reserved=10: POS owns no reservation to release.
    if (!input.allowNegative) throw new Error("Insufficient unreserved stock");
    return {} as Awaited<ReturnType<typeof postStockMovement>>;
  });
  const result = createPosOrder({ companyId: "c", userId: "u", sessionId: "s", warehouseId: "w", items: [{ productId: "p", quantity: 10, unitPrice: 1 }] });
  if (allowNegativeStock) await expect(result).resolves.toMatchObject({ id: "o" });
  else await expect(result).rejects.toThrow("Insufficient unreserved stock");
  expect(postStockMovement).toHaveBeenCalledWith(tx, expect.objectContaining({ allowNegative: allowNegativeStock }));
>>>>>>> a0a6eddbdafbedce864dd23f9febb4f22c1ea86b
});
