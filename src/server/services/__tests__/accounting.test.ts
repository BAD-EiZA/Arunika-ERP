import { postDraftJournal, postFiscalYearClosingJournal, postFromRule, postJournal, reverseJournal, saveDraftJournal } from "@/server/services/accounting";

const mockTransaction = jest.fn();
jest.mock("@/lib/db", () => ({
  prisma: { $transaction: (callback: unknown) => mockTransaction(callback) },
}));

const journalInput = {
  companyId: "c1", sourceModule: "m", sourceDocType: "t", sourceDocId: "1",
  description: "d", idempotencyKey: "k",
};

const balancedLines = [
  { accountCode: "1100", debit: 10 }, { accountCode: "2100", credit: 10 },
];

function draftTx() {
  const tx = {
    ...makeTx(),
    journal: { findFirst: jest.fn(), update: jest.fn() },
    journalLine: { deleteMany: jest.fn() },
  };
  mockTransaction.mockImplementation((callback) => callback(tx));
  return tx;
}

jest.mock("@/lib/document-number", () => ({
  nextDocumentNumber: jest.fn(async () => "JE/202607/000001"),
}));

function makeTx(opts: {
  existingJournal?: unknown;
  periodStatus?: "OPEN" | "CLOSED" | "LOCKED" | null;
  yearClosed?: boolean;
  accounts?: Array<{ id: string; code: string }>;
  rule?: unknown;
} = {}) {
  return {
    $queryRaw: jest.fn<Promise<unknown>, unknown[]>().mockResolvedValue([{ id: "c1" }]),
    journal: {
      findUnique: jest.fn(async () => opts.existingJournal ?? null),
      create: jest.fn(async ({ data }: { data: unknown }) => ({
        id: "j1",
        ...(data as object),
        lines: [],
      })),
    },
    fiscalPeriod: {
      findFirst: jest.fn(async () =>
        opts.periodStatus === null
          ? null
          : { id: "fp1", status: opts.periodStatus ?? "OPEN", fiscalYear: { isClosed: opts.yearClosed ?? false } },
      ),
    },
    account: {
      findMany: jest.fn(async () =>
        opts.accounts ?? [
          { id: "a1", code: "1100" },
          { id: "a2", code: "2100" },
          { id: "a3", code: "1120" },
          { id: "a4", code: "4100" },
          { id: "a5", code: "2120" },
          { id: "a6", code: "2110" },
          { id: "a7", code: "1140" },
          { id: "a8", code: "1130" },
        ],
      ),
    },
    postingRule: {
      findFirst: jest.fn(async () => opts.rule ?? null),
    },
  };
}

describe("reverseJournal", () => {
  function reversalTx(sourceDocType: string) {
    const tx = {
      ...makeTx(),
      journal: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce({ id: "j1", status: "POSTED", sourceDocType, lines: [] })
          .mockResolvedValueOnce(null),
        create: jest.fn(async ({ data }: { data: unknown }) => ({ id: "j2", ...(data as object) })),
        update: jest.fn(),
      },
    };
    mockTransaction.mockImplementation((callback) => callback(tx));
    return tx;
  }

  it.each(["CreditNote", "CustomerPayment", "SupplierPayment"])(
    "refuses to reverse a %s journal that carries a subledger balance",
    async (sourceDocType) => {
      const tx = reversalTx(sourceDocType);
      await expect(reverseJournal({ companyId: "c1", userId: "u1", journalId: "j1" })).rejects.toMatchObject({
        status: 409,
        message: "Jurnal subledger harus direverse dari dokumen sumber",
      });
      expect(tx.journal.create).not.toHaveBeenCalled();
    },
  );

});

describe("accounting", () => {
  it.each([
    "sales_invoice.issue", "supplier_bill.open", "credit_note.issue",
    "debit_note.issue", "delivery_order.post", "goods_receipt.post",
  ])("propagates journal persistence failure for %s", async (sourceEvent) => {
    const tx = makeTx({ rule: { versions: [{ config: { lines: [
      { side: "DEBIT", accountCode: "1100" },
      { side: "CREDIT", accountCode: "2100" },
    ] } }] } });
    tx.account.findMany.mockResolvedValue([
      "1100", "2100", "1120", "4100", "2120", "2110", "1140", "1130", "5100",
    ].map((code) => ({ id: code, code })));
    const error = new Error("journal write failed");
    tx.journal.create.mockRejectedValueOnce(error);
    await expect(postFromRule(tx as never, {
      companyId: "c1", sourceEvent, sourceDocType: "t", sourceDocId: "1",
      description: "d", amount: 100, idempotencyKey: "k",
    })).rejects.toBe(error);
  });
  it("returns existing journal for idempotency", async () => {
    const existing = { id: "old" };
    const tx = makeTx({ existingJournal: existing });
    const r = await postJournal(tx as never, {
      companyId: "c1",
      sourceModule: "m",
      sourceDocType: "t",
      sourceDocId: "1",
      description: "d",
      idempotencyKey: "k",
      lines: [
        { accountCode: "1100", debit: 10 },
        { accountCode: "2100", credit: 10 },
      ],
    });
    expect(r).toBe(existing);
  });

  it("validates min lines and balance", async () => {
    const tx = makeTx();
    await expect(
      postJournal(tx as never, {
        companyId: "c1",
        sourceModule: "m",
        sourceDocType: "t",
        sourceDocId: "1",
        description: "d",
        idempotencyKey: "k1",
        lines: [{ accountCode: "1100", debit: 10 }],
      }),
    ).rejects.toThrow("Jurnal minimal 2 baris");

    await expect(
      postJournal(tx as never, {
        companyId: "c1",
        sourceModule: "m",
        sourceDocType: "t",
        sourceDocId: "1",
        description: "d",
        idempotencyKey: "k2",
        lines: [
          { accountCode: "1100", debit: 10 },
          { accountCode: "2100", credit: 5 },
        ],
      }),
    ).rejects.toThrow("Jurnal tidak seimbang");
  });

  it("rejects closed period and missing account", async () => {
    const txClosed = makeTx({ periodStatus: "CLOSED" });
    await expect(
      postJournal(txClosed as never, {
        companyId: "c1",
        sourceModule: "m",
        sourceDocType: "t",
        sourceDocId: "1",
        description: "d",
        idempotencyKey: "k3",
        lines: [
          { accountCode: "1100", debit: 10 },
          { accountCode: "2100", credit: 10 },
        ],
      }),
    ).rejects.toThrow("Periode akuntansi sudah ditutup");

    const txMissing = makeTx({ accounts: [{ id: "a1", code: "1100" }] });
    await expect(
      postJournal(txMissing as never, {
        companyId: "c1",
        sourceModule: "m",
        sourceDocType: "t",
        sourceDocId: "1",
        description: "d",
        idempotencyKey: "k4",
        lines: [
          { accountCode: "1100", debit: 10 },
          { accountCode: "9999", credit: 10 },
        ],
      }),
    ).rejects.toThrow("Akun 9999 tidak ditemukan");
  });

  it("allows a balanced draft without period", async () => {
    const tx = makeTx({ periodStatus: null });
    const r = await postJournal(tx as never, {
      companyId: "c1",
      sourceModule: "m",
      sourceDocType: "t",
      sourceDocId: "1",
      description: "d",
      idempotencyKey: "",
      status: "DRAFT",
      postedById: "u1",
      postingDate: new Date("2026-07-01"),
      lines: [
        { accountCode: "1100", debit: 10, description: "dr" },
        { accountCode: "2100", credit: 10 },
        { accountCode: "1100", debit: 0, credit: 0 },
      ],
    });
    expect(r.id).toBe("j1");
    expect(tx.journal.create).toHaveBeenCalled();
    expect(tx.journal.findUnique).not.toHaveBeenCalled();
  });

  it("rejects posting without a fiscal period before creating a journal", async () => {
    const tx = makeTx({ periodStatus: null });
    await expect(postJournal(tx as never, {
      companyId: "c1", sourceModule: "m", sourceDocType: "t", sourceDocId: "1",
      description: "d", idempotencyKey: "missing-period",
      lines: [{ accountCode: "1100", debit: 10 }, { accountCode: "2100", credit: 10 }],
    })).rejects.toThrow("Periode akuntansi tidak ditemukan");
    expect(tx.journal.create).not.toHaveBeenCalled();
  });

  it("postJournal default postingDate and credit-only filter", async () => {
    const tx = makeTx();
    await postJournal(tx as never, {
      companyId: "c1",
      sourceModule: "m",
      sourceDocType: "t",
      sourceDocId: "1",
      description: "d",
      idempotencyKey: "k-default-date",
      lines: [
        { accountCode: "1100", debit: 5 },
        { accountCode: "2100", credit: 5 },
        { accountCode: "1100" },
      ],
    });
    expect(tx.journal.create).toHaveBeenCalled();
  });

  it.each([null, { versions: [] }])("rejects missing rule or version: %p", async (rule) => {
    const tx = makeTx({ rule });
    await expect(postFromRule(tx as never, {
      companyId: "c1", sourceEvent: "x", sourceDocType: "t", sourceDocId: "1",
      description: "d", amount: 100, idempotencyKey: "k",
    })).rejects.toThrow("Aturan posting x tidak ditemukan");
    expect(tx.journal.create).not.toHaveBeenCalled();
  });

  it("postFromRule sales invoice with tax", async () => {
    const tx = makeTx({
      rule: {
        versions: [
          {
            config: {
              lines: [
                { side: "DEBIT", accountCode: "1120" },
                { side: "CREDIT", accountCode: "4100" },
              ],
            },
          },
        ],
      },
    });
    const r = await postFromRule(tx as never, {
      companyId: "c1",
      sourceEvent: "sales_invoice.issue",
      sourceDocType: "SalesInvoice",
      sourceDocId: "1",
      description: "inv",
      amount: 100,
      taxAmount: 11,
      idempotencyKey: "k-inv",
    });
    expect(r).not.toBeNull();
  });

  it("postFromRule propagates sales invoice posting errors", async () => {
    const tx = makeTx({
      accounts: [],
      rule: {
        versions: [{ config: { lines: [] } }],
      },
    });
    await expect(postFromRule(tx as never, {
      companyId: "c1",
      sourceEvent: "sales_invoice.issue",
      sourceDocType: "SalesInvoice",
      sourceDocId: "1",
      description: "inv",
      amount: 100,
      taxAmount: 0,
      idempotencyKey: "k-inv2",
    })).rejects.toThrow("Akun 1120 tidak ditemukan");
  });

  it("postFromRule supplier bill with tax", async () => {
    const tx = makeTx({
      rule: {
        versions: [{ config: { lines: [] } }],
      },
    });
    const r = await postFromRule(tx as never, {
      companyId: "c1",
      sourceEvent: "supplier_bill.open",
      sourceDocType: "SupplierBill",
      sourceDocId: "1",
      description: "bill",
      amount: 100,
      taxAmount: 11,
      idempotencyKey: "k-bill",
    });
    expect(r).not.toBeNull();
  });

  it("postFromRule propagates supplier bill posting errors", async () => {
    const tx = makeTx({
      accounts: [],
      rule: { versions: [{ config: { lines: [] } }] },
    });
    await expect(
      postFromRule(tx as never, {
        companyId: "c1",
        sourceEvent: "supplier_bill.open",
        sourceDocType: "SupplierBill",
        sourceDocId: "1",
        description: "bill",
        amount: 100,
        taxAmount: 0,
        idempotencyKey: "k-bill2",
      }),
    ).rejects.toThrow("Akun 2110 tidak ditemukan");
  });

  it.each([
    ["both sides on one line", [{ accountCode: "1100", debit: 10, credit: 10 }, { accountCode: "2100", debit: 10, credit: 10 }]],
    ["negative amount", [{ accountCode: "1100", debit: -10 }, { accountCode: "2100", credit: 10 }]],
    ["non-numeric amount", [{ accountCode: "1100", debit: "abc" }, { accountCode: "2100", credit: 10 }]],
  ])("rejects invalid line: %s", async (_name, lines) => {
    const tx = makeTx();
    await expect(postJournal(tx as never, {
      ...journalInput, idempotencyKey: `bad:${_name}`, lines: lines as never[],
    })).rejects.toThrow("baris jurnal");
    expect(tx.journal.create).not.toHaveBeenCalled();
  });

  it("normalizes sub-cent rounding before the balance check", async () => {
    const tx = makeTx();
    await postJournal(tx as never, {
      ...journalInput, lines: [
        { accountCode: "1100", debit: "10.005" },
        { accountCode: "1100", debit: "10.004" },
        { accountCode: "2100", credit: "20.01" },
      ],
    });
    expect((tx.journal.create.mock.calls[0][0].data as { lines: { create: Array<{ debit: string; credit: string }> } }).lines.create.map(
      (l: { debit: string; credit: string }) => [l.debit, l.credit],
    )).toEqual([["10.01", "0.00"], ["10.00", "0.00"], ["0.00", "20.01"]]);
  });

  it("rejects rounding that no longer balances after normalization", async () => {
    const tx = makeTx();
    await expect(postJournal(tx as never, {
      ...journalInput, lines: [
        { accountCode: "1100", debit: "10.004" },
        { accountCode: "1100", debit: "10.004" },
        { accountCode: "2100", credit: "20.008" },
      ],
    })).rejects.toThrow("Jurnal tidak seimbang");
  });

  it("rejects non-positive exchange rate", async () => {
    await expect(postJournal(makeTx() as never, {
      ...journalInput, exchangeRate: 0, lines: balancedLines,
    })).rejects.toThrow("Kurs harus > 0");
  });

  it("locks the ledger and re-checks the period after acquiring the lock", async () => {
    const tx = makeTx();
    await postJournal(tx as never, { ...journalInput, lines: balancedLines });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    // lock must precede every ledger read
    const order = tx.$queryRaw.mock.invocationCallOrder[0];
    for (const m of [tx.journal.findUnique, tx.fiscalPeriod.findFirst, tx.account.findMany]) {
      expect(m.mock.invocationCallOrder[0]).toBeGreaterThan(order);
    }
  });

  it("re-reads period status under lock instead of trusting a stale pre-lock read", async () => {
    const tx = makeTx();
    tx.$queryRaw.mockImplementationOnce(async () => {
      // another writer closes the period while we wait for the lock
      tx.fiscalPeriod.findFirst.mockResolvedValue({ id: "fp1", status: "CLOSED", fiscalYear: { isClosed: false } });
      return [{ id: "c1" }];
    });
    await expect(postJournal(tx as never, { ...journalInput, lines: balancedLines })).rejects.toThrow(
      "Periode akuntansi sudah ditutup",
    );
    expect(tx.journal.create).not.toHaveBeenCalled();
  });

  it("saveDraftJournal refuses a draft that was posted while being edited", async () => {
    const tx = draftTx();
    tx.$queryRaw.mockImplementationOnce(async () => {
      tx.journal.findFirst.mockResolvedValue({ id: "j1", status: "POSTED" });
    });
    await expect(saveDraftJournal({
      companyId: "c1", userId: "u1", journalId: "j1", description: "d", lines: balancedLines,
    })).rejects.toMatchObject({ status: 409 });
    expect(tx.journalLine.deleteMany).not.toHaveBeenCalled();
    expect(tx.journal.update).not.toHaveBeenCalled();
  });

  it("postDraftJournal refuses a draft that no longer exists as DRAFT (claim race)", async () => {
    const tx = draftTx();
    tx.journal.findFirst.mockResolvedValue(null);
    await expect(postDraftJournal({ companyId: "c1", userId: "u1", journalId: "j1" })).rejects.toThrow(
      "Draft jurnal tidak ditemukan",
    );
    expect(tx.journal.update).not.toHaveBeenCalled();
  });

  it("postDraftJournal re-validates stored balance", async () => {
    const tx = draftTx();
    tx.journal.findFirst.mockResolvedValue({
      id: "j1", status: "DRAFT", postingDate: new Date("2026-07-01"),
      lines: [{ accountId: "a1", debit: "10", credit: "0" }, { accountId: "a2", debit: "0", credit: "9" }],
    });
    await expect(postDraftJournal({ companyId: "c1", userId: "u1", journalId: "j1" })).rejects.toThrow(
      "Jurnal tidak seimbang",
    );
    expect(tx.journal.update).not.toHaveBeenCalled();
  });

  it("postDraftJournal rejects a stored draft whose accounts are no longer active", async () => {
    const tx = draftTx();
    tx.journal.findFirst.mockResolvedValue({
      id: "j1", status: "DRAFT", postingDate: new Date("2026-07-01"), exchangeRate: "1",
      lines: [{ accountId: "a1", debit: "10", credit: "0" }, { accountId: "a2", debit: "0", credit: "10" }],
    });
    tx.account.findMany.mockResolvedValueOnce([{ id: "a1", code: "1100" }]);
    await expect(postDraftJournal({ companyId: "c1", userId: "u1", journalId: "j1" })).rejects.toThrow(
      "Akun jurnal tidak ditemukan / tidak aktif",
    );
    expect(tx.journal.update).not.toHaveBeenCalled();
  });

  it("postFiscalYearClosingJournal may post into the closing period only for its own year", async () => {
    const tx = makeTx({ periodStatus: "CLOSED" });
    await postFiscalYearClosingJournal(tx as never, {
      companyId: "c1", fiscalYearId: "fy1", postingDate: new Date("2024-12-31"),
      description: "close", lines: balancedLines,
    });
    expect(tx.fiscalPeriod.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ fiscalYear: { companyId: "c1", id: "fy1" } }),
    }));
    expect(tx.journal.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        journalType: "YEAR_END", sourceModule: "closing", sourceDocId: "fy1", idempotencyKey: "yec:fy1",
      }),
    }));
  });

  it("year-end writer rejects LOCKED periods and closed years; journalType grants no bypass", async () => {
    const close = (tx: ReturnType<typeof makeTx>) => postFiscalYearClosingJournal(tx as never, {
      companyId: "c1", fiscalYearId: "fy1", postingDate: new Date("2024-12-31"),
      description: "close", lines: balancedLines,
    });
    await expect(close(makeTx({ periodStatus: "LOCKED" }))).rejects.toMatchObject({ status: 409 });
    await expect(close(makeTx({ periodStatus: "CLOSED", yearClosed: true }))).rejects.toMatchObject({ status: 409 });
    await expect(postJournal(makeTx({ periodStatus: "CLOSED" }) as never, {
      ...journalInput, journalType: "YEAR_END", sourceModule: "closing", lines: balancedLines,
    })).rejects.toThrow("Periode akuntansi sudah ditutup");
  });

  it("year-end writer fails closed on an existing closing key for a still-open year", async () => {
    const tx = makeTx({ periodStatus: "CLOSED", existingJournal: { id: "yec_old" } });
    await expect(postFiscalYearClosingJournal(tx as never, {
      companyId: "c1", fiscalYearId: "fy1", postingDate: new Date("2024-12-31"),
      description: "close", lines: balancedLines,
    })).rejects.toMatchObject({ status: 409 });
    expect(tx.journal.create).not.toHaveBeenCalled();
  });

  it("postFromRule generic config path success and fail", async () => {
    const tx = makeTx({
      rule: {
        versions: [
          {
            config: {
              lines: [
                { side: "DEBIT", accountCode: "1130" },
                { side: "CREDIT", accountCode: "2110" },
                { side: "DEBIT", accountCode: "1140", tax: true },
              ],
            },
          },
        ],
      },
    });
    // tax line 0 keeps balance for non-tax lines
    const r = await postFromRule(tx as never, {
      companyId: "c1",
      sourceEvent: "goods_receipt.post",
      sourceDocType: "GoodsReceipt",
      sourceDocId: "1",
      description: "gr",
      amount: 100,
      taxAmount: 0,
      idempotencyKey: "k-gr",
      postedById: "u",
    });
    expect(r).not.toBeNull();

    const txFail = makeTx({
      accounts: [{ id: "a1", code: "1130" }],
      rule: {
        versions: [
          {
            config: {
              lines: [
                { side: "DEBIT", accountCode: "1130" },
                { side: "CREDIT", accountCode: "2110" },
              ],
            },
          },
        ],
      },
    });
    await expect(
      postFromRule(txFail as never, {
        companyId: "c1",
        sourceEvent: "goods_receipt.post",
        sourceDocType: "GoodsReceipt",
        sourceDocId: "1",
        description: "gr",
        amount: 100,
        idempotencyKey: "k-gr2",
      }),
    ).rejects.toThrow("Akun 2110 tidak ditemukan");
  });
});
