// In-memory Prisma mock shared across the module under test
type CacheKeyRecord = {
  transactionName: string;
  sourceType: string;
  creditDebitType: string;
  partieCnpjCpf: string | null;
  [key: string]: unknown;
};

jest.mock("@prisma/client", () => {
  const store: CacheKeyRecord[] = [];

  const makeKey = (r: CacheKeyRecord) =>
    `${r.transactionName}|${r.sourceType}|${r.creditDebitType}|${r.partieCnpjCpf}`;

  return {
    __store: store,
    PrismaClient: jest.fn(() => ({
      transactionCategory: {
        findMany: async ({
          where,
        }: { where?: { OR?: CacheKeyRecord[] } } = {}) => {
          const conditions = where?.OR ?? [];
          if (conditions.length === 0) return [...store];
          return store.filter(item =>
            conditions.some(
              (cond: CacheKeyRecord) =>
                item.transactionName === cond.transactionName &&
                item.sourceType === cond.sourceType &&
                item.creditDebitType === cond.creditDebitType &&
                item.partieCnpjCpf === cond.partieCnpjCpf
            )
          );
        },
        findUnique: async ({
          where,
        }: {
          where: {
            transactionName_sourceType_creditDebitType_partieCnpjCpf: CacheKeyRecord;
          };
        }) => {
          const target =
            where.transactionName_sourceType_creditDebitType_partieCnpjCpf;
          return store.find(item => makeKey(item) === makeKey(target)) || null;
        },
        upsert: async ({
          where,
          create,
          update,
        }: {
          where: {
            transactionName_sourceType_creditDebitType_partieCnpjCpf: CacheKeyRecord;
          };
          create: CacheKeyRecord;
          update: Partial<CacheKeyRecord>;
        }) => {
          const targetKey = makeKey(
            where.transactionName_sourceType_creditDebitType_partieCnpjCpf
          );
          const existing = store.find(item => makeKey(item) === targetKey);
          if (existing) {
            Object.assign(existing, update);
            return existing;
          }
          const created = { ...create };
          store.push(created);
          return created;
        },
        createMany: async ({
          data,
          skipDuplicates,
        }: {
          data: CacheKeyRecord[];
          skipDuplicates?: boolean;
        }) => {
          let count = 0;
          data.forEach(row => {
            const rowKey = makeKey(row);
            if (
              skipDuplicates &&
              store.some(item => makeKey(item) === rowKey)
            ) {
              return;
            }
            store.push({ ...row });
            count++;
          });
          return { count };
        },
      },
      $disconnect: async () => {},
    })),
  };
});

jest.mock("./account-transaction-categorization", () => ({
  accountTransactionCategorization: jest.fn(async () => ({
    status: "ok",
    result: { categoryName: "ACC_CAT", confidence: 0.9, reasons: ["mock"] },
  })),
}));

jest.mock("./credit-card-transaction-categorization", () => ({
  creditCardTransactionCategorization: jest.fn(async () => ({
    status: "ok",
    result: { categoryName: "CC_CAT", confidence: 0.9, reasons: ["mock"] },
  })),
}));

// Access mock store after mocks so the module under test uses them
const { __store } = jest.requireMock("@prisma/client") as {
  __store: CacheKeyRecord[];
};
const { creditCardTransactionCategorization } = jest.requireMock(
  "./credit-card-transaction-categorization"
) as {
  creditCardTransactionCategorization: jest.Mock;
};
const { accountTransactionCategorization } = jest.requireMock(
  "./account-transaction-categorization"
) as {
  accountTransactionCategorization: jest.Mock;
};

// Import after mocks
import { categorizeTransactionsBatch } from "./transaction-categorization-with-cache";
import { UNCATEGORIZED_DISPLAY_LABEL } from "@/lib/constants/category-labels";

describe("transaction-categorization-with-cache", () => {
  beforeEach(() => {
    __store.length = 0;
    jest.clearAllMocks();
  });

  it("persists 3-part and 4-part cache keys side by side", async () => {
    const now = new Date();

    const transactions = [
      {
        transactionId: "t1",
        transactionName: "PADARIA",
        amount: 100,
        transactionDateTime: now,
        creditDebitType: "DEBITO",
        sourceType: "account",
        partieCnpjCpf: null,
      },
      {
        transactionId: "t2",
        transactionName: "PADARIA",
        amount: 150,
        transactionDateTime: now,
        creditDebitType: "DEBITO",
        sourceType: "account",
        partieCnpjCpf: "12345678901234",
      },
    ];

    await categorizeTransactionsBatch(transactions);

    expect(__store).toHaveLength(2);

    const threePart = __store.find(entry => entry.partieCnpjCpf === "");
    const fourPart = __store.find(
      entry => entry.partieCnpjCpf === "12345678901234"
    );

    expect(threePart).toBeTruthy();
    expect(fourPart).toBeTruthy();
    expect(threePart?.transactionName).toBe("PADARIA");
    expect(fourPart?.transactionName).toBe("PADARIA");
  });

  it("collects retryable LLM errors when throwOnLLMError is enabled", async () => {
    creditCardTransactionCategorization.mockResolvedValueOnce({
      status: "error",
      error: new Error(
        "429 RESOURCE_EXHAUSTED: You exceeded your current quota"
      ),
      reason: "unexpected_error",
    });

    const now = new Date();
    const transactions = [
      {
        transactionId: "tx-llm-1",
        transactionName: "TEST STORE",
        amount: 123,
        transactionDateTime: now,
        creditDebitType: "DEBITO",
        sourceType: "credit_card",
        payeeMcc: null,
      },
    ];

    const result = await categorizeTransactionsBatch(transactions, {
      throwOnLLMError: true,
    });

    expect(result.meta?.failedTransactionIds).toEqual(["tx-llm-1"]);
    expect(result.meta?.failedTransactionReasons).toEqual({
      "tx-llm-1": "quota_exceeded",
    });
    expect(result.meta?.failedReasonCounts).toEqual({
      quota_exceeded: 1,
    });
    expect(result.meta?.failedTransactionDetails).toEqual({
      "tx-llm-1": {
        reason: "quota_exceeded",
        llmReason: "unexpected_error",
        errorName: "Error",
        errorMessage: "429 RESOURCE_EXHAUSTED: You exceeded your current quota",
      },
    });
  });

  it("does not throw for non-retryable LLM errors", async () => {
    accountTransactionCategorization.mockResolvedValueOnce({
      status: "error",
      error: new Error("Invalid credit/debit type"),
      reason: "unsupported_credit_debit_type",
    });

    const now = new Date();
    const transactions = [
      {
        transactionId: "tx-llm-2",
        transactionName: "TEST ACCOUNT",
        amount: 50,
        transactionDateTime: now,
        creditDebitType: "UNKNOWN",
        sourceType: "account",
        partieCnpjCpf: null,
      },
    ];

    const result = await categorizeTransactionsBatch(transactions, {
      throwOnLLMError: true,
    });

    expect(result.meta?.failedTransactionIds).toEqual([]);
  });

  it("does not classify unrelated reason text as quota_exceeded", async () => {
    creditCardTransactionCategorization.mockResolvedValueOnce({
      status: "error",
      error: new Error("Transient upstream issue"),
      reason: "quotation_issue",
    });

    const now = new Date();
    const transactions = [
      {
        transactionId: "tx-llm-3",
        transactionName: "TEST STORE 2",
        amount: 100,
        transactionDateTime: now,
        creditDebitType: "DEBITO",
        sourceType: "credit_card",
        payeeMcc: null,
      },
    ];

    const result = await categorizeTransactionsBatch(transactions, {
      throwOnLLMError: true,
    });

    expect(result.meta?.failedTransactionReasons).toEqual({
      "tx-llm-3": "llm_retryable_error",
    });
  });

  it("normalizes uncategorized aliases before persisting cache/category map", async () => {
    accountTransactionCategorization.mockResolvedValueOnce({
      status: "ok",
      result: {
        categoryName: "Serviços",
        confidence: 0.8,
        reasons: ["legacy-uncategorized"],
      },
    });

    const now = new Date();
    const tx = {
      transactionId: "tx-legacy-uncat",
      transactionName: "TEST ACCOUNT LEGACY",
      amount: 35,
      transactionDateTime: now,
      creditDebitType: "DEBITO",
      sourceType: "account",
      partieCnpjCpf: null,
    };

    const result = await categorizeTransactionsBatch([tx]);

    expect(result.categoryMap.get("tx-legacy-uncat")).toBe(
      UNCATEGORIZED_DISPLAY_LABEL
    );
    expect(
      __store.some(entry => entry.category === UNCATEGORIZED_DISPLAY_LABEL)
    ).toBe(true);
  });

  it("forwards partiePersonType to account transaction categorization", async () => {
    const now = new Date();
    const tx = {
      transactionId: "tx-forward-person-type",
      transactionName: "PIX RECEBIDO",
      amount: 45,
      transactionDateTime: now,
      creditDebitType: "CREDITO",
      sourceType: "account",
      transactionType: "PIX",
      currency: "BRL",
      partieCnpjCpf: "11.222.333/0001-81",
      partiePersonType: "PESSOA_JURIDICA",
    };

    await categorizeTransactionsBatch([tx]);

    expect(accountTransactionCategorization).toHaveBeenCalledWith(
      tx.transactionName,
      tx.amount,
      tx.transactionDateTime.toISOString(),
      tx.creditDebitType,
      tx.transactionType,
      tx.currency,
      tx.partieCnpjCpf,
      tx.partiePersonType
    );
  });
});
