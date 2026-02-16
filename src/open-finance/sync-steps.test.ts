import {
  syncAccountDetailsForUser,
  syncAccountTransactions,
  syncConsentsForUser,
  syncCreditCardDetailsForUser,
  syncCreditCardBills,
  reconcileCreditCardBillTransactions,
  syncCreditCardTransactions,
} from "./sync-steps";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: jest.fn(),
    account: {
      upsert: jest.fn(),
      updateMany: jest.fn(),
      update: jest.fn(),
      findUnique: jest.fn(),
    },
    transaction: {
      findMany: jest.fn(),
      upsert: jest.fn(),
    },
    creditCard: {
      upsert: jest.fn(),
      updateMany: jest.fn(),
      update: jest.fn(),
      findUnique: jest.fn(),
    },
    creditCardTransaction: {
      findMany: jest.fn(),
      upsert: jest.fn(),
      updateMany: jest.fn(),
    },
    creditCardBill: {
      findMany: jest.fn(),
      upsert: jest.fn(),
    },
    consent: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
    },
  },
}));

jest.mock("@/open-finance/api", () => ({
  getConsentList: jest.fn(),
  getAvailableResources: jest.fn(),
  accountsApi: {
    getAllAccounts: jest.fn(),
    getAccountById: jest.fn(),
    getTransactionsCurrent: jest.fn(),
    getAllTransactions: jest.fn(),
  },
  creditCardsApi: {
    getAllCreditCards: jest.fn(),
    getCreditCardById: jest.fn(),
    getBills: jest.fn(),
    getCurrentTransactions: jest.fn(),
    getBillTransactions: jest.fn(),
    getAllTransactions: jest.fn(),
  },
}));

jest.mock("@/open-finance/helper", () => ({
  logOpenFinanceError: jest.fn(),
}));
jest.mock("@/lib/serializers", () => ({
  serializeConsent: jest.fn(consent => consent),
}));
jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
}));

const { prisma } = jest.requireMock("@/lib/prisma");
const { accountsApi, creditCardsApi, getAvailableResources, getConsentList } =
  jest.requireMock("@/open-finance/api");
const Sentry = jest.requireMock("@sentry/nextjs");

beforeEach(() => {
  prisma.$transaction.mockImplementation(
    async (callback: (tx: typeof prisma) => Promise<unknown> | unknown) =>
      callback(prisma)
  );
});

describe("sync-steps consent updates", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("preserves stored expirationDateTime when API omits the field", async () => {
    const existingExpiration = new Date("2025-03-20T00:00:00Z");
    getConsentList.mockResolvedValue([
      {
        id: "consent-1",
        consentId: "urn:consent-1",
        permissions: ["ACCOUNTS_READ"],
        creationDateTime: "2024-03-20T00:00:00Z",
        status: "AUTHORISED",
        statusUpdateDateTime: "2025-08-20T00:00:00Z",
        loggedUser: {
          document: {
            identification: "12345678900",
            rel: "CPF",
          },
        },
        kind: "CONSENT",
        brandId: "brand-1",
        clientId: "client-1",
        organizationName: "Org",
        organizationLogo: "logo",
        consentTerm: 1,
        consentTermUnit: "YEAR",
      },
    ]);

    prisma.consent.findUnique.mockResolvedValueOnce({
      status: "AUTHORISED",
      statusUpdateDateTime: new Date("2025-08-19T00:00:00Z"),
      expirationDateTime: existingExpiration,
    });
    prisma.consent.upsert.mockResolvedValueOnce({
      id: "db-1",
      userId: "user-1",
      consentId: "consent-1",
      consentIdUrn: "urn:consent-1",
      status: "AUTHORISED",
      statusUpdateDateTime: new Date("2025-08-20T00:00:00Z"),
      permissions: ["ACCOUNTS_READ"],
      creationDateTime: new Date("2024-03-20T00:00:00Z"),
      expirationDateTime: existingExpiration,
      loggedUserDocumentId: "12345678900",
      loggedUserRel: "CPF",
      kind: "CONSENT",
      brandId: "brand-1",
      clientId: "client-1",
      organizationName: "Org",
      organizationLogo: "logo",
      consentTerm: 1,
      consentTermUnit: "YEAR",
    });

    await syncConsentsForUser("12345678900", "user-1");

    expect(prisma.consent.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.not.objectContaining({
          expirationDateTime: expect.anything(),
        }),
      })
    );
  });

  it("updates account consentId on upsert update", async () => {
    accountsApi.getAllAccounts.mockResolvedValue([
      {
        accountId: "acc-1",
        brandName: "Bank A",
        companyCnpj: "123",
        type: "CONTA",
        compeCode: "001",
        number: "12345",
        checkDigit: "0",
        branchCode: "0001",
      },
    ]);
    accountsApi.getAccountById.mockResolvedValue({
      subtype: "CONTA_DEPOSITO_A_VISTA",
      currency: "BRL",
    });
    prisma.account.upsert.mockResolvedValue({
      accountId: "acc-1",
      consentId: "consent-new",
      lastTransactionUpdate: null,
      lastTransactionSync: null,
      userId: "user-1",
    });

    await syncAccountDetailsForUser(
      [
        {
          consentId: "consent-new",
          permissions: [
            "ACCOUNTS_READ",
            "ACCOUNTS_BALANCES_READ",
            "ACCOUNTS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(prisma.account.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          consentId: "consent-new",
        }),
      })
    );
  });

  it("falls back to resources when accounts list link is missing", async () => {
    const linkError = Object.assign(
      new Error("Request failed with status code 404"),
      {
        response: { data: { errors: [{ code: "LINK_NAO_ENCONTRADO" }] } },
      }
    );

    accountsApi.getAllAccounts.mockRejectedValueOnce(linkError);
    accountsApi.getAccountById.mockResolvedValueOnce({
      type: "CONTA",
      compeCode: "001",
      number: "123",
      checkDigit: "0",
      branchCode: "0001",
      subtype: "CONTA_DEPOSITO_A_VISTA",
      currency: "BRL",
    });
    getAvailableResources.mockResolvedValueOnce({
      data: [{ resourceId: "acc-1", type: "ACCOUNT", status: "AVAILABLE" }],
    });
    prisma.account.updateMany.mockResolvedValue({ count: 1 });
    prisma.account.update.mockResolvedValue({});
    prisma.account.findUnique.mockResolvedValue({
      accountId: "acc-1",
      consentId: "consent-new",
      lastTransactionUpdate: null,
      lastTransactionSync: null,
      userId: "user-1",
    });

    const result = await syncAccountDetailsForUser(
      [
        {
          consentId: "consent-new",
          permissions: [
            "ACCOUNTS_READ",
            "ACCOUNTS_BALANCES_READ",
            "ACCOUNTS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(getAvailableResources).toHaveBeenCalledWith("consent-new");
    expect(prisma.account.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { accountId: "acc-1", userId: "user-1" },
        data: { consentId: "consent-new" },
      })
    );
    expect(prisma.account.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { accountId: "acc-1" },
        data: expect.objectContaining({
          type: "CONTA",
          compeCode: "001",
          number: "123",
          checkDigit: "0",
          branchCode: "0001",
          subtype: "CONTA_DEPOSITO_A_VISTA",
          currency: "BRL",
        }),
      })
    );
    expect(result.accounts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountId: "acc-1",
          consentId: "consent-new",
        }),
      ])
    );
  });

  it("updates credit card consentId on upsert update", async () => {
    creditCardsApi.getAllCreditCards.mockResolvedValue([
      {
        creditCardAccountId: "card-1",
        brandName: "Bank B",
        companyCnpj: "456",
        name: "Card 1",
        productType: "CREDITO",
        productAdditionalInfo: "Gold",
        creditCardNetwork: "VISA",
        networkAdditionalInfo: "Info",
      },
    ]);
    creditCardsApi.getCreditCardById.mockResolvedValue({});
    prisma.creditCard.upsert.mockResolvedValue({
      creditCardAccountId: "card-1",
      consentId: "consent-new",
      lastTransactionUpdate: null,
      lastTransactionSync: null,
      userId: "user-1",
    });

    await syncCreditCardDetailsForUser(
      [
        {
          consentId: "consent-new",
          permissions: [
            "CREDIT_CARDS_ACCOUNTS_READ",
            "CREDIT_CARDS_ACCOUNTS_TRANSACTIONS_READ",
            "CREDIT_CARDS_ACCOUNTS_BILLS_READ",
            "CREDIT_CARDS_ACCOUNTS_BILLS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(prisma.creditCard.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          consentId: "consent-new",
        }),
      })
    );
  });

  it("falls back to resources when credit card list link is missing", async () => {
    const linkError = Object.assign(
      new Error("Request failed with status code 404"),
      {
        response: { data: { errors: [{ code: "LINK_NAO_ENCONTRADO" }] } },
      }
    );

    creditCardsApi.getAllCreditCards.mockRejectedValueOnce(linkError);
    creditCardsApi.getCreditCardById.mockResolvedValueOnce({
      name: "Card 1",
      productType: "CREDITO",
      productAdditionalInfo: "Gold",
      creditCardNetwork: "VISA",
      networkAdditionalInfo: "Info",
      paymentMethod: [],
    });
    getAvailableResources.mockResolvedValueOnce({
      data: [
        {
          resourceId: "card-1",
          type: "CREDIT_CARD_ACCOUNT",
          status: "AVAILABLE",
        },
      ],
    });
    prisma.creditCard.updateMany.mockResolvedValue({ count: 1 });
    prisma.creditCard.update.mockResolvedValue({});
    prisma.creditCard.findUnique.mockResolvedValue({
      creditCardAccountId: "card-1",
      consentId: "consent-new",
      lastTransactionUpdate: null,
      lastTransactionSync: null,
      userId: "user-1",
    });

    const result = await syncCreditCardDetailsForUser(
      [
        {
          consentId: "consent-new",
          permissions: [
            "CREDIT_CARDS_ACCOUNTS_READ",
            "CREDIT_CARDS_ACCOUNTS_TRANSACTIONS_READ",
            "CREDIT_CARDS_ACCOUNTS_BILLS_READ",
            "CREDIT_CARDS_ACCOUNTS_BILLS_TRANSACTIONS_READ",
          ],
        },
      ],
      "user-1"
    );

    expect(getAvailableResources).toHaveBeenCalledWith("consent-new");
    expect(prisma.creditCard.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { creditCardAccountId: "card-1", userId: "user-1" },
        data: { consentId: "consent-new" },
      })
    );
    expect(prisma.creditCard.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { creditCardAccountId: "card-1" },
        data: expect.objectContaining({
          name: "Card 1",
          productType: "CREDITO",
          productAdditionalInfo: "Gold",
          creditCardNetwork: "VISA",
          networkAdditionalInfo: "Info",
        }),
      })
    );
    expect(result.creditCards).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          creditCardAccountId: "card-1",
          consentId: "consent-new",
        }),
      ])
    );
  });
});

describe("sync-steps transactions pagination", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.transaction.findMany.mockResolvedValue([]);
    prisma.account.update.mockResolvedValue({});
  });

  it("stops when account pagination exceeds max pages", async () => {
    accountsApi.getAllTransactions.mockResolvedValue({
      data: [],
      links: { next: "next" },
    });

    const result = await syncAccountTransactions([
      {
        accountId: "acc-1",
        consentId: "consent-1",
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-1",
      },
    ]);

    expect(result.failed).toBe(1);
    expect(accountsApi.getAllTransactions).toHaveBeenCalledTimes(100);
    expect(prisma.account.update).not.toHaveBeenCalled();
    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        tags: expect.objectContaining({
          domain: "sync",
          stage: "syncAccountTransactions.account",
          severity: "non-fatal",
        }),
        extra: expect.objectContaining({
          accountId: "acc-1",
          userId: "user-1",
          consentId: "consent-1",
          errorType: "Error",
          errorMessage: expect.stringContaining(
            "pagination exceeded 100 pages"
          ),
          timestamp: expect.any(String),
        }),
      })
    );
  });

  it("stops after first page when account pagination has no next link", async () => {
    accountsApi.getAllTransactions.mockResolvedValueOnce({
      data: [],
      links: {},
    });

    const result = await syncAccountTransactions([
      {
        accountId: "acc-2",
        consentId: "consent-2",
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-2",
      },
    ]);

    expect(result.failed).toBe(0);
    expect(accountsApi.getAllTransactions).toHaveBeenCalledTimes(1);
    expect(prisma.account.update).toHaveBeenCalledTimes(1);
  });
});

describe("sync-steps credit card transactions pagination", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.creditCardBill.findMany.mockResolvedValue([]);
    prisma.creditCardTransaction.findMany.mockResolvedValue([]);
    prisma.creditCardTransaction.updateMany.mockResolvedValue({ count: 0 });
    prisma.creditCard.update.mockResolvedValue({});
  });

  it("stops after first page when credit card pagination has no next link", async () => {
    creditCardsApi.getAllTransactions.mockResolvedValueOnce({
      data: [],
      links: {},
    });

    const result = await syncCreditCardTransactions([
      {
        creditCardAccountId: "card-1",
        consentId: "consent-1",
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-1",
        billIds: [],
      },
    ]);

    expect(result.failed).toBe(0);
    expect(creditCardsApi.getAllTransactions).toHaveBeenCalledTimes(1);
    expect(prisma.creditCard.update).toHaveBeenCalledTimes(1);
  });

  it("stops when credit card pagination exceeds max pages", async () => {
    creditCardsApi.getAllTransactions.mockResolvedValue({
      data: [],
      links: { next: "next" },
    });

    const result = await syncCreditCardTransactions([
      {
        creditCardAccountId: "card-2",
        consentId: "consent-2",
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-2",
        billIds: [],
      },
    ]);

    expect(result.failed).toBe(1);
    expect(creditCardsApi.getAllTransactions).toHaveBeenCalledTimes(100);
    expect(prisma.creditCard.update).not.toHaveBeenCalled();
  });
});

describe("sync-steps credit card bills", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.creditCardBill.findMany.mockResolvedValue([]);
  });

  it("adds new bill IDs only after successful upsert", async () => {
    creditCardsApi.getBills.mockResolvedValue([
      {
        billId: "bill-1",
        dueDate: "2024-01-10",
        billTotalAmount: { amount: "100.00", currency: "BRL" },
        billMinimumAmount: { amount: "20.00", currency: "BRL" },
        isInstalment: false,
      },
      {
        billId: "bill-2",
        dueDate: "2024-01-11",
        billTotalAmount: { amount: "200.00", currency: "BRL" },
        billMinimumAmount: { amount: "40.00", currency: "BRL" },
        isInstalment: false,
      },
    ]);

    prisma.creditCardBill.upsert.mockResolvedValueOnce({
      billId: "bill-1",
    });
    prisma.creditCardBill.upsert.mockRejectedValueOnce(
      new Error("upsert failed")
    );

    const result = await syncCreditCardBills([
      {
        creditCardAccountId: "card-1",
        consentId: "consent-1",
        lastTransactionUpdate: null,
        lastTransactionSync: null,
        userId: "user-1",
        billIds: [],
      },
    ]);

    expect(result.synced).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.newBillIdsByCard.get("card-1")).toEqual(["bill-1"]);
  });
});

describe("sync-steps credit card bill reconciliation", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.creditCardBill.findMany.mockResolvedValue([]);
    prisma.creditCardTransaction.updateMany.mockResolvedValue({ count: 0 });
    prisma.creditCard.update.mockResolvedValue({});
    creditCardsApi.getBillTransactions.mockResolvedValue([]);
    creditCardsApi.getAllTransactions.mockResolvedValue({
      data: [],
      links: {},
    });
  });

  it("reconciles billId using stored placeholders when bills are now present", async () => {
    creditCardsApi.getCurrentTransactions.mockResolvedValueOnce({
      data: [],
      links: {},
    });
    prisma.creditCardTransaction.findMany.mockResolvedValueOnce([
      { transactionId: "tx-1", billIdPlaceholder: "bill-1" },
    ]);
    prisma.creditCardTransaction.updateMany.mockResolvedValueOnce({
      count: 1,
    });
    prisma.creditCardTransaction.updateMany.mockResolvedValueOnce({
      count: 0,
    });

    const result = await syncCreditCardTransactions([
      {
        creditCardAccountId: "card-1",
        consentId: "consent-1",
        lastTransactionUpdate: null,
        lastTransactionSync: new Date(),
        userId: "user-1",
        billIds: ["bill-1"],
      },
    ]);

    expect(result.failed).toBe(0);
    expect(prisma.creditCardTransaction.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          transactionId: { in: ["tx-1"] },
          creditCardAccountId: "card-1",
          userId: "user-1",
          billId: null,
        }),
        data: { billId: "bill-1" },
      })
    );
  });
});

describe("sync-steps bill-transactions reconciliation", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.creditCardBill.findMany.mockResolvedValue([]);
    prisma.creditCardTransaction.updateMany.mockResolvedValue({ count: 0 });
  });

  it("reconciles billId from bill transactions even when placeholder is null", async () => {
    prisma.creditCardBill.findMany.mockResolvedValueOnce([
      { billId: "bill-10" },
    ]);
    creditCardsApi.getBillTransactions.mockResolvedValueOnce([
      { transactionId: "tx-10", billId: "bill-10" },
    ]);
    prisma.creditCardTransaction.updateMany.mockResolvedValueOnce({
      count: 1,
    });

    const result = await reconcileCreditCardBillTransactions(
      [
        {
          creditCardAccountId: "card-10",
          consentId: "consent-10",
          lastTransactionUpdate: null,
          lastTransactionSync: null,
          userId: "user-10",
          billIds: [],
        },
      ],
      new Map([["card-10", ["bill-10"]]])
    );

    expect(result.reconciledBillIds).toBe(1);
    expect(prisma.creditCardTransaction.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          transactionId: { in: ["tx-10"] },
          creditCardAccountId: "card-10",
          userId: "user-10",
          billId: null,
        }),
        data: { billId: "bill-10" },
      })
    );
  });

  it("ignores queued bill IDs that are not persisted", async () => {
    prisma.creditCardBill.findMany.mockResolvedValueOnce([
      { billId: "bill-10" },
    ]);
    creditCardsApi.getBillTransactions.mockResolvedValueOnce([
      { transactionId: "tx-10", billId: "bill-10" },
    ]);
    prisma.creditCardTransaction.updateMany.mockResolvedValueOnce({
      count: 1,
    });

    await reconcileCreditCardBillTransactions(
      [
        {
          creditCardAccountId: "card-10",
          consentId: "consent-10",
          lastTransactionUpdate: null,
          lastTransactionSync: null,
          userId: "user-10",
          billIds: [],
        },
      ],
      new Map([["card-10", ["bill-10", "bill-missing"]]])
    );

    expect(creditCardsApi.getBillTransactions).toHaveBeenCalledTimes(1);
    expect(creditCardsApi.getBillTransactions).toHaveBeenCalledWith(
      "consent-10",
      "card-10",
      "bill-10"
    );
  });

  it("keeps existing placeholder when bill-transactions returns a different billId", async () => {
    prisma.creditCardBill.findMany.mockResolvedValueOnce([
      { billId: "bill-B" },
    ]);
    creditCardsApi.getBillTransactions.mockResolvedValueOnce([
      { transactionId: "tx-20", billId: "bill-B" },
    ]);
    prisma.creditCardTransaction.updateMany.mockResolvedValueOnce({
      count: 1,
    });
    prisma.creditCardTransaction.updateMany.mockResolvedValueOnce({
      count: 0,
    });

    const result = await reconcileCreditCardBillTransactions(
      [
        {
          creditCardAccountId: "card-20",
          consentId: "consent-20",
          lastTransactionUpdate: null,
          lastTransactionSync: null,
          userId: "user-20",
          billIds: [],
        },
      ],
      new Map([["card-20", ["bill-B"]]])
    );

    expect(result.reconciledBillIds).toBe(1);
    expect(prisma.creditCardTransaction.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          billId: null,
        }),
        data: { billId: "bill-B" },
      })
    );
    expect(prisma.creditCardTransaction.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          billIdPlaceholder: null,
        }),
        data: { billIdPlaceholder: "bill-B" },
      })
    );
    expect(result.reconciledBillPlaceholders).toBe(0);
  });
});
