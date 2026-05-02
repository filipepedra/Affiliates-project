import axios from "axios";
import {
  getConsentList,
  getAvailableResources,
  accountsApi,
  creditCardsApi,
  OpenFinanceApiClient,
} from "./api";
import { tokenManager } from "./tokenManager";
import { openFinanceTokenManager } from "./openFinanceTokenManager";
import {
  isExpectedBillTransactionsQueryLimitError,
  logOpenFinanceError,
} from "./helper";

// Mock axios
jest.mock("axios");
const mockedAxios = axios as jest.Mocked<typeof axios>;

// Mock token managers
jest.mock("./tokenManager");
jest.mock("./openFinanceTokenManager");

describe("Open Finance API", () => {
  const mockToken = "mock-token";
  const mockConsentId = "mock-consent-id";
  const mockAccountId = "mock-account-id";
  const mockCpf = "12345678900";
  const originalCelcoinApiUrl = process.env.NEXT_PUBLIC_CELCOIN_API_URL;
  const mockGetToken = jest.fn().mockResolvedValue(mockToken);

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.NEXT_PUBLIC_CELCOIN_API_URL = "https://api.example.com";
    (tokenManager.getToken as jest.Mock).mockResolvedValue(mockToken);
    (openFinanceTokenManager.getInstance as jest.Mock).mockReturnValue({
      getToken: mockGetToken,
    });
  });

  afterAll(() => {
    if (originalCelcoinApiUrl === undefined) {
      delete process.env.NEXT_PUBLIC_CELCOIN_API_URL;
      return;
    }
    process.env.NEXT_PUBLIC_CELCOIN_API_URL = originalCelcoinApiUrl;
  });

  describe("getConsentList", () => {
    it("should fetch consent list successfully", async () => {
      const mockConsents = [
        {
          permissions: ["READ"],
          creationDateTime: "2024-03-20T00:00:00Z",
          expirationDateTime: "2025-03-20T00:00:00Z",
          status: "AUTHORISED",
          statusUpdateDateTime: "2024-03-20T00:00:00Z",
          loggedUser: {
            document: {
              identification: mockCpf,
              rel: "CPF",
            },
          },
          kind: "CONSENT",
          brandId: "brand1",
          clientId: "client1",
          consentId: mockConsentId,
          organizationName: "Org1",
          organizationLogo: "logo1",
          id: "id1",
          consentTerm: 1,
          consentTermUnit: "YEAR",
        },
      ];

      mockedAxios.get.mockResolvedValueOnce({ data: mockConsents });

      const result = await getConsentList(mockCpf);

      expect(result).toEqual(mockConsents);
      expect(mockedAxios.get).toHaveBeenCalledWith(
        expect.stringContaining("/consents"),
        expect.any(Object)
      );
    });

    it("should support consent list items without expirationDateTime", async () => {
      const mockConsentsWithoutExpiration = [
        {
          permissions: ["READ"],
          creationDateTime: "2024-03-20T00:00:00Z",
          status: "AUTHORISED",
          statusUpdateDateTime: "2024-03-20T00:00:00Z",
          loggedUser: {
            document: {
              identification: mockCpf,
              rel: "CPF",
            },
          },
          kind: "CONSENT",
          brandId: "brand1",
          clientId: "client1",
          consentId: mockConsentId,
          organizationName: "Org1",
          organizationLogo: "logo1",
          id: "id1",
          consentTerm: 1,
          consentTermUnit: "YEAR",
        },
      ];

      mockedAxios.get.mockResolvedValueOnce({
        data: mockConsentsWithoutExpiration,
      });

      const result = await getConsentList(mockCpf);

      expect(result).toEqual(mockConsentsWithoutExpiration);
    });
  });

  describe("getAvailableResources", () => {
    it("should fetch available resources successfully", async () => {
      const mockResources = [
        {
          resourceId: "resource1",
          type: "ACCOUNT",
          status: "AVAILABLE",
        },
      ];

      mockedAxios.get.mockResolvedValueOnce({ data: mockResources });

      const result = await getAvailableResources(mockConsentId);

      expect(result).toEqual(mockResources);
      expect(mockedAxios.get).toHaveBeenCalledWith(
        expect.stringContaining("/resources"),
        expect.any(Object)
      );
    });
  });

  describe("accountsApi", () => {
    const mockAccount = {
      accountId: mockAccountId,
      brandName: "Test Bank",
      companyCnpj: "12345678901234",
      type: "CHECKING",
      compeCode: "001",
      number: "12345",
      checkDigit: "6",
      branchCode: "0001",
    };

    describe("getAllAccounts", () => {
      it("should fetch all accounts successfully", async () => {
        const mockAccounts = [mockAccount];
        mockedAxios.get.mockResolvedValueOnce({ data: { data: mockAccounts } });

        const result = await accountsApi.getAllAccounts(mockConsentId);

        expect(result).toEqual(mockAccounts);
        expect(mockedAxios.get).toHaveBeenCalledWith(
          expect.stringContaining("/accounts"),
          expect.any(Object)
        );
      });
    });

    describe("getAccountById", () => {
      it("should fetch account details successfully", async () => {
        const mockAccountDetails = {
          ...mockAccount,
          subtype: "PERSONAL",
          currency: "BRL",
        };
        mockedAxios.get.mockResolvedValueOnce({
          data: { data: mockAccountDetails },
        });

        const result = await accountsApi.getAccountById(
          mockConsentId,
          mockAccountId
        );

        expect(result).toEqual(mockAccountDetails);
        expect(mockedAxios.get).toHaveBeenCalledWith(
          expect.stringContaining(`/accounts/${mockAccountId}`),
          expect.any(Object)
        );
      });
    });

    describe("getBalance", () => {
      it("should fetch account balance successfully", async () => {
        const mockBalance = {
          availableAmount: { amount: "1000.00", currency: "BRL" },
          blockedAmount: { amount: "0.00", currency: "BRL" },
          automaticallyInvestedAmount: { amount: "0.00", currency: "BRL" },
          updateDateTime: "2024-03-20T00:00:00Z",
        };
        mockedAxios.get.mockResolvedValueOnce({ data: { data: mockBalance } });

        const result = await accountsApi.getBalance(
          mockConsentId,
          mockAccountId
        );

        expect(result).toEqual(mockBalance);
        expect(mockedAxios.get).toHaveBeenCalledWith(
          expect.stringContaining(`/accounts/${mockAccountId}/balances`),
          expect.any(Object)
        );
      });
    });

    describe("getTransactions", () => {
      it("should fetch transactions successfully", async () => {
        const mockTransactions = [
          {
            transactionId: "tx1",
            completedAuthorisedPaymentType: "TRANSFER",
            creditDebitType: "DEBITO",
            transactionName: "Transfer",
            type: "TRANSFER",
            transactionAmount: { amount: "100.00", currency: "BRL" },
            transactionDateTime: "2024-03-20T00:00:00Z",
            partieCnpjCpf: "98765432100",
            partiePersonType: "PESSOA_NATURAL",
            partieCompeCode: "001",
            partieBranchCode: "0001",
            partieNumber: "12345",
            partieCheckDigit: "6",
          },
        ];
        mockedAxios.get.mockResolvedValueOnce({
          data: { data: mockTransactions, links: {} },
        });

        const result = await accountsApi.getAllTransactions(
          mockConsentId,
          mockAccountId
        );

        expect(result.data).toEqual(mockTransactions);
        expect(result.links).toEqual({});
        expect(mockedAxios.get).toHaveBeenCalledWith(
          expect.stringContaining(`/accounts/${mockAccountId}/transactions`),
          expect.any(Object)
        );
      });
    });
  });

  describe("creditCardsApi.getBills retry", () => {
    let warnSpy: jest.SpyInstance;
    let errorSpy: jest.SpyInstance;

    beforeEach(() => {
      jest.useFakeTimers();
      mockedAxios.get.mockReset();
      mockedAxios.isAxiosError.mockImplementation(
        (value: unknown): value is Error =>
          Boolean((value as { isAxiosError?: boolean } | null)?.isAxiosError)
      );
      warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
      errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
      warnSpy.mockRestore();
      errorSpy.mockRestore();
      jest.useRealTimers();
    });

    it("retries transient failures and succeeds", async () => {
      mockedAxios.get
        .mockRejectedValueOnce({
          isAxiosError: true,
          response: { status: 500, data: { code: "ERRO_INTERNO" } },
          message: "Internal server error",
        })
        .mockResolvedValueOnce({
          data: {
            data: [
              {
                billId: "bill-1",
                dueDate: "2025-01-10",
                billTotalAmount: { amount: "100.00", currency: "BRL" },
                billMinimumAmount: { amount: "10.00", currency: "BRL" },
                isInstalment: false,
              },
            ],
          },
        });

      const resultPromise = creditCardsApi.getBills(mockConsentId, "card-1", {
        retryTransientFailures: true,
      });
      await jest.runAllTimersAsync();
      const result = await resultPromise;

      expect(result).toEqual([
        {
          billId: "bill-1",
          dueDate: "2025-01-10",
          billTotalAmount: { amount: "100.00", currency: "BRL" },
          billMinimumAmount: { amount: "10.00", currency: "BRL" },
          isInstalment: false,
        },
      ]);
      expect(mockedAxios.get).toHaveBeenCalledTimes(2);
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(openFinanceTokenManager.getInstance).toHaveBeenCalledTimes(1);
      expect(mockGetToken).toHaveBeenCalledTimes(1);
    });

    it("stops after max attempts for retryable errors", async () => {
      mockedAxios.get.mockRejectedValue({
        isAxiosError: true,
        response: { status: 500, data: { code: "ERRO_INTERNO" } },
        message: "Internal server error",
      });

      const resultPromise = creditCardsApi.getBills(mockConsentId, "card-1", {
        retryTransientFailures: true,
      });
      const rejectionExpectation = expect(resultPromise).rejects.toMatchObject({
        response: { status: 500 },
      });
      await jest.runAllTimersAsync();

      await rejectionExpectation;
      expect(mockedAxios.get).toHaveBeenCalledTimes(3);
      expect(warnSpy).toHaveBeenCalledTimes(2);
      expect(errorSpy).toHaveBeenCalled();
    });

    it("does not retry non-retryable errors", async () => {
      mockedAxios.get.mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 422, data: { code: "VALIDATION_ERROR" } },
        message: "Validation error",
      });

      await expect(
        creditCardsApi.getBills(mockConsentId, "card-1", {
          retryTransientFailures: true,
        })
      ).rejects.toMatchObject({
        response: { status: 422 },
      });

      expect(mockedAxios.get).toHaveBeenCalledTimes(1);
      expect(warnSpy).not.toHaveBeenCalled();
      expect(errorSpy).toHaveBeenCalled();
    });

    it("does not retry when retryTransientFailures is false", async () => {
      mockedAxios.get.mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 500, data: { code: "ERRO_INTERNO" } },
        message: "Internal server error",
      });

      await expect(
        creditCardsApi.getBills(mockConsentId, "card-1", {
          retryTransientFailures: false,
        })
      ).rejects.toMatchObject({
        response: { status: 500 },
      });

      expect(mockedAxios.get).toHaveBeenCalledTimes(1);
      expect(warnSpy).not.toHaveBeenCalled();
      expect(errorSpy).toHaveBeenCalledTimes(1);
    });

    it("does not retry when options are omitted", async () => {
      mockedAxios.get.mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 500, data: { code: "ERRO_INTERNO" } },
        message: "Internal server error",
      });

      await expect(
        creditCardsApi.getBills(mockConsentId, "card-1")
      ).rejects.toMatchObject({
        response: { status: 500 },
      });

      expect(mockedAxios.get).toHaveBeenCalledTimes(1);
      expect(warnSpy).not.toHaveBeenCalled();
      expect(errorSpy).toHaveBeenCalledTimes(1);
    });

    it("retries HTTP 429 errors", async () => {
      mockedAxios.get
        .mockRejectedValueOnce({
          isAxiosError: true,
          response: { status: 429, data: { code: "RATE_LIMIT" } },
          message: "Too many requests",
        })
        .mockResolvedValueOnce({
          data: {
            data: [
              {
                billId: "bill-429",
                dueDate: "2025-01-10",
                billTotalAmount: { amount: "100.00", currency: "BRL" },
                billMinimumAmount: { amount: "10.00", currency: "BRL" },
                isInstalment: false,
              },
            ],
          },
        });

      const resultPromise = creditCardsApi.getBills(mockConsentId, "card-1", {
        retryTransientFailures: true,
      });
      await jest.runAllTimersAsync();
      const result = await resultPromise;

      expect(result).toHaveLength(1);
      expect(mockedAxios.get).toHaveBeenCalledTimes(2);
      expect(warnSpy).toHaveBeenCalledTimes(1);
    });

    it("retries for known network error codes", async () => {
      mockedAxios.get
        .mockRejectedValueOnce({
          isAxiosError: true,
          code: "ECONNRESET",
          message: "connection reset",
        })
        .mockResolvedValueOnce({
          data: { data: [] },
        });

      const resultPromise = creditCardsApi.getBills(mockConsentId, "card-1", {
        retryTransientFailures: true,
      });
      await jest.runAllTimersAsync();
      await resultPromise;

      expect(mockedAxios.get).toHaveBeenCalledTimes(2);
      expect(warnSpy).toHaveBeenCalledTimes(1);
    });

    it("retries for network errors matched by message", async () => {
      mockedAxios.get
        .mockRejectedValueOnce({
          isAxiosError: true,
          message: "socket hang up",
        })
        .mockResolvedValueOnce({
          data: { data: [] },
        });

      const resultPromise = creditCardsApi.getBills(mockConsentId, "card-1", {
        retryTransientFailures: true,
      });
      await jest.runAllTimersAsync();
      await resultPromise;

      expect(mockedAxios.get).toHaveBeenCalledTimes(2);
      expect(warnSpy).toHaveBeenCalledTimes(1);
    });

    it("fails fast when Open Finance base URL is missing", async () => {
      delete process.env.NEXT_PUBLIC_CELCOIN_API_URL;

      await expect(
        creditCardsApi.getBills(mockConsentId, "card-1", {
          retryTransientFailures: true,
        })
      ).rejects.toThrow(
        "Open Finance base URL is not configured. Ensure NEXT_PUBLIC_CELCOIN_API_URL is set."
      );

      expect(mockedAxios.get).not.toHaveBeenCalled();
      expect(mockGetToken).toHaveBeenCalledTimes(1);
    });
  });

  describe("creditCardsApi.getBillTransactions", () => {
    let warnSpy: jest.SpyInstance;
    let errorSpy: jest.SpyInstance;

    beforeEach(() => {
      mockedAxios.get.mockReset();
      warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
      errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    });

    it("logs expected query-limit 422 as warn only", async () => {
      const queryLimitError = {
        response: {
          status: 422,
          data: {
            errors: [
              {
                code: "UNPROCESSABLE_ENTITY",
                detail: "Request is outside the transaction query limit",
              },
            ],
          },
        },
        message: "Unprocessable entity",
      };
      mockedAxios.get.mockRejectedValueOnce(queryLimitError);

      await expect(
        creditCardsApi.getBillTransactions(
          mockConsentId,
          "card-query-limit",
          "bill-query-limit"
        )
      ).rejects.toBe(queryLimitError);

      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalledWith(
        "[Open Finance Expected Error] creditCardsApi.getBillTransactions:",
        expect.stringContaining("outside_transaction_query_limit")
      );
      expect(errorSpy).not.toHaveBeenCalled();
    });

    it("keeps unexpected 422 as error", async () => {
      const validationError = {
        response: {
          status: 422,
          data: {
            errors: [
              {
                code: "VALIDATION_ERROR",
                detail: "Invalid bill id",
              },
            ],
          },
        },
        message: "Validation error",
      };
      mockedAxios.get.mockRejectedValueOnce(validationError);

      await expect(
        creditCardsApi.getBillTransactions(
          mockConsentId,
          "card-unexpected-422",
          "bill-unexpected-422"
        )
      ).rejects.toBe(validationError);

      expect(warnSpy).not.toHaveBeenCalled();
      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(errorSpy).toHaveBeenCalledWith(
        "[Open Finance Error] creditCardsApi.getBillTransactions:",
        expect.stringContaining('"status":422')
      );
    });
  });

  describe("Open Finance expected bill-transactions query-limit helper", () => {
    let warnSpy: jest.SpyInstance;
    let errorSpy: jest.SpyInstance;

    beforeEach(() => {
      warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
      errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    });

    it("detects expected query-limit errors across supported API shapes", () => {
      expect(isExpectedBillTransactionsQueryLimitError(null)).toBe(false);
      expect(
        isExpectedBillTransactionsQueryLimitError({
          response: {
            status: 422,
            data: {
              code: "UNPROCESSABLE_ENTITY",
              detail: "Outside THE transaction QUERY limit",
            },
          },
        })
      ).toBe(true);
      expect(
        isExpectedBillTransactionsQueryLimitError({
          response: {
            status: 422,
            data: { errors: [] },
          },
        })
      ).toBe(false);
      expect(
        isExpectedBillTransactionsQueryLimitError({
          response: {
            status: 400,
            data: {
              errors: [
                {
                  code: "UNPROCESSABLE_ENTITY",
                  detail: "Request is outside the transaction query limit",
                },
              ],
            },
          },
        })
      ).toBe(false);
      expect(
        isExpectedBillTransactionsQueryLimitError({
          response: {
            status: 422,
            data: {
              errors: [
                {
                  code: "UNPROCESSABLE_ENTITY",
                  detail: 123,
                },
              ],
            },
          },
        })
      ).toBe(false);
    });

    it("only downgrades expected query-limit errors when the caller marks the bill-transactions context", () => {
      const queryLimitError = {
        response: {
          status: 422,
          data: {
            errors: [
              {
                code: "UNPROCESSABLE_ENTITY",
                detail: "Request is outside the transaction query limit",
              },
            ],
          },
        },
      };

      logOpenFinanceError("accountsApi.getAllTransactions", queryLimitError);
      expect(warnSpy).not.toHaveBeenCalled();
      expect(errorSpy).toHaveBeenCalledTimes(1);

      errorSpy.mockClear();

      logOpenFinanceError(
        "creditCardsApi.getBillTransactions",
        queryLimitError,
        {
          expectedError: "bill_transactions_query_limit",
        }
      );
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(errorSpy).not.toHaveBeenCalled();
    });
  });

  describe("OpenFinanceApiClient", () => {
    let client: OpenFinanceApiClient;

    beforeEach(() => {
      client = new OpenFinanceApiClient(mockConsentId);
    });

    it("should cleanup token after each operation", async () => {
      const mockResources = [
        { resourceId: "resource1", type: "ACCOUNT", status: "AVAILABLE" },
      ];
      mockedAxios.get.mockResolvedValueOnce({ data: mockResources });

      await client.getAvailableResources();

      expect(openFinanceTokenManager.cleanup).toHaveBeenCalledWith(
        mockConsentId
      );
    });

    it("should handle errors and still cleanup token", async () => {
      const error = new Error("API Error");
      mockedAxios.get.mockRejectedValueOnce(error);

      await expect(client.getAvailableResources()).rejects.toThrow(error);
      expect(openFinanceTokenManager.cleanup).toHaveBeenCalledWith(
        mockConsentId
      );
    });
  });
});
