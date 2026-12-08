import { isValidElement, type ReactNode, type ReactElement } from "react";
import { PosClient } from "../pos-client";

const setCart = jest.fn();
const submit = jest.fn();
jest.mock("react", () => ({
  ...jest.requireActual("react"),
  useMemo: (fn: () => unknown) => fn(),
  useRef: (current: unknown) => ({ current }),
  useState: (initial: unknown) => Array.isArray(initial)
    ? [[{ productId: "p", sku: "P", name: "Product", unitPrice: 10, quantity: 1 }], setCart]
    : [initial, jest.fn()],
}));
jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: jest.fn() }),
  useQuery: () => ({ data: { sessions: [{ id: "s", status: "OPEN", orders: [] }], products: [], warehouses: [{ id: "w" }] } }),
  useMutation: () => ({ mutate: submit, mutateAsync: submit }),
}));
jest.mock("@/hooks/use-client-page", () => ({ useClientPage: () => ({ total: 0 }) }));
jest.mock("@/components/ui", () => ({}));
jest.mock("@/components/query-state", () => ({}));
jest.mock("lucide-react", () => ({}));

function checkoutButton(node: ReactNode): ReactElement<{ onClick: () => unknown; children: ReactNode }> | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const match = checkoutButton(child);
      if (match) return match;
    }
  }
  if (!isValidElement<{ onClick: () => unknown; children: ReactNode }>(node)) return;
  if (node.props.children === "Bayar & post stok") return node;
  return checkoutButton(node.props.children);
}

test("checkout ignores a second click before rerender; retry after failure reuses the request ID", async () => {
  let reject!: (error: Error) => void;
  submit.mockReturnValueOnce(new Promise((_, fail) => { reject = fail; }));
  const click = checkoutButton(PosClient())!.props.onClick;
  const first = click();
  await click();
  expect(submit).toHaveBeenCalledTimes(1);
  reject(new Error("response lost"));
  await first;
  expect(setCart).not.toHaveBeenCalled();
  const initial = submit.mock.calls[0][0];
  expect(initial.requestId).toMatch(/^[0-9a-f-]{36}$/i);
  submit.mockResolvedValueOnce({ order: { id: "o" } });
  await click();
  expect(submit.mock.calls[1][0]).toEqual(initial);
  expect(setCart).toHaveBeenCalledWith([]);
  await click();
  expect(submit).toHaveBeenCalledTimes(2);
});
