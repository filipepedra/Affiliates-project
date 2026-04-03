import axios from "axios";
import { tokenManager } from "./tokenManager";
import { openFinanceTokenManager } from "./openFinanceTokenManager";
import queryString from "query-string";
import { logOpenFinanceError } from "./helper";

// Use getters to allow env vars to be loaded at runtime (important for scripts)
const getBaseURL = () => process.env.NEXT_PUBLIC_CELCOIN_API_URL;
const getConsentBaseURL = () => process.env.NEXT_PUBLIC_CELCOIN_API_URL_CONSENT;

function maskCpfForLog(cpf: string): string {
  const digits = cpf.replace(/\D/g, "");
  if (digits.length !== 11) return "[INVALID_CPF]";
  return `${digits.slice(0, 3)}*****${digits.slice(-3)}`;
}

export type Links = {
  self: string;
  first?: string;
  previous?: string;
  next?: string;
};

export type Institution = {
  AuthorisationServerId: string;
  CustomerFriendlyName: string;
  CustomerFriendlyLogoUri: string;
  CustomerFriendlyDescription: string;
  isFavorite: boolean;
  id: string;
};

export type CreateConsentResponse = {
  authorizationUrl: string;
  id: string;
};

export type CreateConsentRequest = {
  data: {
    loggedUser: {
      document: {
        identification: string;
        rel: "CPF" | "CNPJ";
      };
    };
    permissions: string[];
    expirationDateTime?: string;
  };
  brandId: string;
};

export async function getAvailableInstitutions(): Promise<Institution[]> {
  try {
    const token = await tokenManager.getToken();
    const { data } = await axios.get<Institution[]>(
      `${getConsentBaseURL()}/api/smart-keys/brands/v1/brands`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );
    return data;
  } catch (error) {
    logOpenFinanceError("getAvailableInstitutions", error);
    throw error;
  }
}

export async function createConsentDirectly(
  cpf: string,
  brandId: string,
  permissions: string[],
  expirationDateTime?: string
): Promise<CreateConsentResponse> {
  const body: CreateConsentRequest = {
    data: {
      loggedUser: {
        document: {
          identification: cpf,
          rel: "CPF",
        },
      },
      permissions,
      ...(expirationDateTime != null ? { expirationDateTime } : {}),
    },
    brandId,
  };

  try {
    const token = await tokenManager.getToken();
    const { data } = await axios.post<CreateConsentResponse>(
      `${getConsentBaseURL()}/api/smart-keys/data-reception/v1/consents`,
      body,
      {
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
      }
    );
    console.log("[Open Finance] Consent created successfully", {
      consentId: data.id,
      hasAuthorizationUrl: Boolean(data.authorizationUrl),
    });
    return data;
  } catch (error) {
    logOpenFinanceError("createConsentDirectly", error);
    throw error;
  }
}

export type Consent = {
  permissions: string[];
  creationDateTime: string;
  expirationDateTime?: string | null;
  // TODO: add additional status when known
  status: "AUTHORISED" | "AWAITING_AUTHORIZATION";
  statusUpdateDateTime: string;
  loggedUser: {
    document: {
      identification: string;
      rel: "CPF" | "CNPJ";
    };
  };
  kind: string;
  brandId: string;
  clientId: string;
  consentId: string;
  organizationName: string;
  organizationLogo: string;
  id: string;
  consentTerm: number;
  consentTermUnit: string;
};

// TODO: Add handling for CNPJ (only accept CPF or CNPJ)
export async function getConsentList(cpf: string) {
  const params = queryString.stringify({
    "filter.cpf": cpf,
  });

  try {
    const token = await tokenManager.getToken();
    const { data } = await axios.get<Consent[]>(
      `${getConsentBaseURL()}/api/smart-keys/data-reception/v1/consents?${params}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );

    return data;
  } catch (error) {
    // Se é 404, significa que não há consentimentos (não é erro)
    if (axios.isAxiosError(error) && error.response?.status === 404) {
      console.log(
        `[Open Finance] No consents found for CPF: ${maskCpfForLog(cpf)}`
      );
      return [];
    }

    // Outros erros são realmente erros
    logOpenFinanceError("getConsentList", error);
    throw error;
  }
}

export async function revokeConsent(consentId: string) {
  // The Smart Keys API is inconsistent across providers. Some expect:
  // - POST /consents/{id}/revoke with a client-credentials token
  // - DELETE /consents/{id} with the same token
  // We'll try POST first, then DELETE as a fallback, both with the basic token.
  const token = await tokenManager.getToken();
  const headers = { Authorization: `Bearer ${token}` };

  const endpoints = [
    {
      method: "post" as const,
      url: `${getConsentBaseURL()}/api/smart-keys/data-reception/v1/consents/${consentId}/revoke`,
    },
    {
      method: "delete" as const,
      url: `${getConsentBaseURL()}/api/smart-keys/data-reception/v1/consents/${consentId}`,
    },
  ];

  let lastError: unknown;
  for (const endpoint of endpoints) {
    try {
      await axios.request({
        method: endpoint.method,
        url: endpoint.url,
        headers,
      });
      return;
    } catch (error) {
      lastError = error;
      // Try next variant
    }
  }

  logOpenFinanceError("revokeConsent", lastError);
  throw lastError;
}

export async function getConsentDetails(consentId: string): Promise<Consent> {
  try {
    const token = await tokenManager.getToken();
    const { data } = await axios.get<Consent>(
      `${getConsentBaseURL()}/api/smart-keys/data-reception/v1/consents/${consentId}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );
    return data;
  } catch (error) {
    logOpenFinanceError("getConsentDetails", error);
    throw error;
  }
}

export type Resources = {
  resourceId: string;
  type:
    | "ACCOUNT"
    | "CREDIT_CARD_ACCOUNT"
    | "FINANCING"
    | "INVOICE_FINANCING"
    | "LOAN"
    | "TREASURE_TITLE"
    | "FUND"
    | "CREDIT_FIXED_INCOME"
    | "BANK_FIXED_INCOME"
    | "VARIABLE_INCOME";
  status: "AVAILABLE" | "UNAVAILABLE";
};

export async function getAvailableResources(consentId: string) {
  try {
    const token = await openFinanceTokenManager
      .getInstance(consentId)
      .getToken();
    const { data } = await axios.get<Resources[]>(
      `${getBaseURL()}/api/open-keys/resources/v3/resources`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );
    return data;
  } catch (error) {
    logOpenFinanceError("getAvailableResources", error);
    throw error;
  }
}

export type Account = {
  accountId: string;
  brandName: string;
  companyCnpj: string;
  type: string;
  compeCode: string;
  number: string;
  checkDigit: string;
  branchCode: string;
};

export type AccountDetails = Omit<
  Account,
  "accountId" | "brandName" | "companyCnpj"
> & {
  subtype: string;
  currency: string;
};

export type AccountBalance = {
  availableAmount: {
    amount: string;
    currency: string;
  };
  blockedAmount: {
    amount: string;
    currency: string;
  };
  automaticallyInvestedAmount: {
    amount: string;
    currency: string;
  };
  updateDateTime: string;
};

export type Transaction = {
  transactionId: string;
  completedAuthorisedPaymentType: string;
  creditDebitType: "CREDITO" | "DEBITO";
  transactionName: string;
  type: string;
  transactionAmount: {
    amount: string;
    currency: string;
  };
  transactionDateTime: string;
  partieCnpjCpf: string;
  partiePersonType: "PESSOA_NATURAL" | "PESSOA_JURIDICA";
  partieCompeCode: string;
  partieBranchCode: string;
  partieNumber: string;
  partieCheckDigit: string;
};

export const accountsApi = {
  getAllAccounts: async (consentId: string) => {
    try {
      const token = await openFinanceTokenManager
        .getInstance(consentId)
        .getToken();
      const { data } = await axios.get<{ data: Account[] }>(
        `${getBaseURL()}/api/open-keys/accounts/v2/accounts`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );
      return data.data;
    } catch (error) {
      logOpenFinanceError("accountsApi.getAllAccounts", error);
      throw error;
    }
  },
  getAccountById: async (consentId: string, accountId: string) => {
    try {
      const token = await openFinanceTokenManager
        .getInstance(consentId)
        .getToken();
      const { data } = await axios.get<{ data: AccountDetails }>(
        `${getBaseURL()}/api/open-keys/accounts/v2/accounts/${accountId}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );
      return data.data;
    } catch (error) {
      logOpenFinanceError("accountsApi.getAccountById", error);
      throw error;
    }
  },
  getBalance: async (consentId: string, accountId: string) => {
    console.log("Open Finance API: getBalance", consentId, accountId);
    try {
      const token = await openFinanceTokenManager
        .getInstance(consentId)
        .getToken();
      const { data } = await axios.get<{ data: AccountBalance }>(
        `${getBaseURL()}/api/open-keys/accounts/v2/accounts/${accountId}/balances`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );
      return data.data;
    } catch (error) {
      logOpenFinanceError("accountsApi.getAccountBalance", error);
      throw error;
    }
  },
  getAllTransactions: async (
    consentId: string,
    accountId: string,
    searchParams?: URLSearchParams,
    // "next" is the full URL with query params returned by the API
    next?: string
  ) => {
    try {
      const token = await openFinanceTokenManager
        .getInstance(consentId)
        .getToken();
      const { data } = await axios.get<{ data: Transaction[]; links: Links }>(
        // If "next" is provided, use it to fetch the next page of transactions
        next ??
          `${getBaseURL()}/api/open-keys/accounts/v2/accounts/${accountId}/transactions${
            searchParams ? `?${searchParams}` : ""
          }`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );
      return data;
    } catch (error) {
      logOpenFinanceError("accountsApi.getAllTransactions", error);
      throw error;
    }
  },
  getTransactionsCurrent: async (consentId: string, accountId: string) => {
    try {
      const token = await openFinanceTokenManager
        .getInstance(consentId)
        .getToken();
      const { data } = await axios.get<{
        data: Transaction[];
        links: Links;
      }>(
        `${getBaseURL()}/api/open-keys/accounts/v2/accounts/${accountId}/transactions-current`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );
      return data;
    } catch (error) {
      logOpenFinanceError("accountsApi.getTransactionsCurrent", error);
      throw error;
    }
  },
};

export type CreditCard = {
  creditCardAccountId: string;
  brandName: string;
  companyCnpj: string;
  name: string;
  productType: string;
  productAdditionalInfo?: string;
  creditCardNetwork: string;
  networkAdditionalInfo?: string;
};

export interface CreditCardAccountDetails
  extends Omit<
    CreditCard,
    "creditCardAccountId" | "brandName" | "companyCnpj"
  > {
  paymentMethod: {
    identificationNumber: string;
    isMultipleCreditCard: boolean;
  }[];
}

export type CreditCardBill = {
  billId: string;
  dueDate: string;
  billTotalAmount: {
    amount: string;
    currency: string;
  };
  billMinimumAmount: {
    amount: string;
    currency: string;
  };
  isInstalment: boolean;
  financeCharges: {
    type: string;
    additionalInfo: string;
    amount: string;
    currency: string;
  }[];
  payments: {
    valueType: string;
    paymentDate: string;
    paymentMode: string;
    amount: string;
    currency: string;
  }[];
};

export type CreditCardTransaction = {
  transactionId: string;
  identificationNumber: string;
  transactionName: string;
  billId: string;
  creditDebitType: string;
  transactionType: string;
  transactionalAdditionalInfo?: string;
  paymentType: string;
  feeType: string;
  feeTypeAdditionalInfo?: string;
  otherCreditsType: string;
  otherCreditsAdditionalInfo?: string;
  chargeIdentificator?: number;
  chargeNumber: number;
  brazilianAmount: {
    amount: string;
    currency: string;
  };
  amount: {
    amount: string;
    currency: string;
  };
  transactionDateTime: string;
  billPostDate: string;
  payeeMCC?: number;
};

export type CreditCardLimits = {
  creditLineLimitType: string;
  consolidationType: string;
  identificationNumber: string;
  lineName: string;
  lineNameAdditionalInfo?: string;
  isLimitFlexible: boolean;
  limitAmount: {
    amount: string;
    currency: string;
    limitAmountReason?: string;
  };
  usedAmount: {
    amount: string;
    currency: string;
  };
  availableAmount: {
    amount: string;
    currency: string;
  };
  customizedLimitAmount?: {
    amount: string;
    currency: string;
  };
};

type CreditCardBillsRetryOptions = {
  retryTransientFailures?: boolean;
};

const GET_BILLS_MAX_ATTEMPTS = 3;
const GET_BILLS_BASE_DELAY_MS = 300;
const GET_BILLS_MAX_DELAY_MS = 1_500;

type GetBillsErrorClassification = {
  retryable: boolean;
  status: number | null;
  code: string | null;
  reason: "http_429_or_5xx" | "network_or_timeout" | "non_retryable";
};

function isLikelyNetworkOrTimeoutError(error: unknown) {
  const networkCodes = new Set([
    "ECONNABORTED",
    "ETIMEDOUT",
    "ECONNRESET",
    "ENOTFOUND",
    "EAI_AGAIN",
    "ECONNREFUSED",
    "ERR_NETWORK",
  ]);

  if (axios.isAxiosError(error)) {
    if (typeof error.code === "string" && networkCodes.has(error.code)) {
      return true;
    }

    const message = (error.message ?? "").toLowerCase();
    if (
      message.includes("timeout") ||
      message.includes("network") ||
      message.includes("socket")
    ) {
      return true;
    }
  }

  if (error instanceof Error) {
    const message = error.message.toLowerCase();
    return message.includes("timeout") || message.includes("network");
  }

  return false;
}

function classifyGetBillsError(error: unknown): GetBillsErrorClassification {
  const status =
    axios.isAxiosError(error) && typeof error.response?.status === "number"
      ? error.response.status
      : null;
  const code =
    axios.isAxiosError(error) && typeof error.code === "string"
      ? error.code
      : null;

  if (status === 429 || (status !== null && status >= 500 && status <= 599)) {
    return { retryable: true, status, code, reason: "http_429_or_5xx" };
  }

  if (isLikelyNetworkOrTimeoutError(error)) {
    return { retryable: true, status, code, reason: "network_or_timeout" };
  }

  return { retryable: false, status, code, reason: "non_retryable" };
}

function getRetryDelayMs(attempt: number) {
  const exponentialDelay = GET_BILLS_BASE_DELAY_MS * 2 ** (attempt - 1);
  const jitter = 0.5 + Math.random();
  return Math.min(
    GET_BILLS_MAX_DELAY_MS,
    Math.floor(exponentialDelay * jitter)
  );
}

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export const creditCardsApi = {
  getAllCreditCards: async (consentId: string) => {
    try {
      const token = await openFinanceTokenManager
        .getInstance(consentId)
        .getToken();

      console.log("🔄 Fetching credit cards from API...");
      const { data } = await axios.get<{ data: CreditCard[] }>(
        `${getBaseURL()}/api/open-keys/credit-cards-accounts/v2/accounts`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );
      console.log(`✅ Found ${data.data.length} credit cards from API`);
      return data.data;
    } catch (error) {
      logOpenFinanceError("creditCardsApi.getAllCreditCards", error);
      throw error;
    }
  },
  getCreditCardById: async (consentId: string, creditCardAccountId: string) => {
    try {
      const token = await openFinanceTokenManager
        .getInstance(consentId)
        .getToken();
      const { data } = await axios.get<{ data: CreditCardAccountDetails }>(
        `${getBaseURL()}/api/open-keys/credit-cards-accounts/v2/accounts/${creditCardAccountId}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );
      return data.data;
    } catch (error) {
      logOpenFinanceError("creditCardsApi.getCreditCardById", error);
      throw error;
    }
  },
  getBills: async (
    consentId: string,
    creditCardAccountId: string,
    options?: CreditCardBillsRetryOptions
  ) => {
    const shouldRetry = options?.retryTransientFailures === true;
    const maxAttempts = shouldRetry ? GET_BILLS_MAX_ATTEMPTS : 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const token = await openFinanceTokenManager
          .getInstance(consentId)
          .getToken();
        const { data } = await axios.get<{ data: CreditCardBill[] }>(
          `${getBaseURL()}/api/open-keys/credit-cards-accounts/v2/accounts/${creditCardAccountId}/bills`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );
        return data.data;
      } catch (error) {
        const classification = classifyGetBillsError(error);
        const exhaustedAttempts = attempt >= maxAttempts;
        const canRetry =
          shouldRetry && classification.retryable && !exhaustedAttempts;

        if (canRetry) {
          const retryDelayMs = getRetryDelayMs(attempt);
          console.warn(`[Open Finance] creditCardsApi.getBills retry attempt`, {
            consentId,
            creditCardAccountId,
            attempt,
            maxAttempts,
            status: classification.status,
            code: classification.code,
            retryDelayMs,
          });
          await sleep(retryDelayMs);
          continue;
        }

        const finalClassification =
          classification.retryable && shouldRetry
            ? "retry_exhausted"
            : "terminal_non_retryable";

        console.error(
          `[Open Finance] creditCardsApi.getBills terminal failure`,
          {
            consentId,
            creditCardAccountId,
            attempt,
            maxAttempts,
            status: classification.status,
            code: classification.code,
            reason: classification.reason,
            finalClassification,
          }
        );

        logOpenFinanceError("creditCardsApi.getBills", error, {
          consentId,
          creditCardAccountId,
          attempt,
          maxAttempts,
          finalClassification,
          errorClassification: classification.reason,
        });
        throw error;
      }
    }

    throw new Error("Unexpected getBills retry flow termination");
  },
  getBillTransactions: async (
    consentId: string,
    creditCardAccountId: string,
    billId: string
  ) => {
    try {
      const token = await openFinanceTokenManager
        .getInstance(consentId)
        .getToken();
      const { data } = await axios.get<{ data: CreditCardTransaction[] }>(
        `${getBaseURL()}/api/open-keys/credit-cards-accounts/v2/accounts/${creditCardAccountId}/bills/${billId}/transactions`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );
      return data.data;
    } catch (error) {
      logOpenFinanceError("creditCardsApi.getBillTransactions", error);
      throw error;
    }
  },
  getLimits: async (consentId: string, creditCardAccountId: string) => {
    try {
      const token = await openFinanceTokenManager
        .getInstance(consentId)
        .getToken();
      const { data } = await axios.get<{ data: CreditCardLimits[] }>(
        `${getBaseURL()}/api/open-keys/credit-cards-accounts/v2/accounts/${creditCardAccountId}/limits`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );
      return data.data;
    } catch (error) {
      logOpenFinanceError("creditCardsApi.getLimits", error);
      throw error;
    }
  },
  getAllTransactions: async (
    consentId: string,
    creditCardAccountId: string,
    searchParams?: URLSearchParams,
    // "next" is the full URL with query params returned by the API
    next?: string
  ) => {
    try {
      const token = await openFinanceTokenManager
        .getInstance(consentId)
        .getToken();
      const { data } = await axios.get<{
        data: CreditCardTransaction[];
        links: Links;
      }>(
        // If "next" is provided, use it to fetch the next page of transactions
        next ??
          `${getBaseURL()}/api/open-keys/credit-cards-accounts/v2/accounts/${creditCardAccountId}/transactions${
            searchParams ? `?${searchParams.toString()}` : ""
          }`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );
      return data;
    } catch (error) {
      logOpenFinanceError("creditCardsApi.getAllTransactions", error);
      throw error;
    }
  },
  getCurrentTransactions: async (
    consentId: string,
    creditCardAccountId: string
  ) => {
    try {
      const token = await openFinanceTokenManager
        .getInstance(consentId)
        .getToken();
      const { data } = await axios.get<{
        data: CreditCardTransaction[];
        links: Links;
      }>(
        `${getBaseURL()}/api/open-keys/credit-cards-accounts/v2/accounts/${creditCardAccountId}/transactions-current`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );
      return data;
    } catch (error) {
      logOpenFinanceError("creditCardsApi.getCurrentTransactions", error);
      throw error;
    }
  },
};

/**
 * A client that automatically handles token cleanup after each operation
 */
export class OpenFinanceApiClient {
  private consentId: string;

  constructor(consentId: string) {
    this.consentId = consentId;
  }

  private async withTokenCleanup<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } finally {
      openFinanceTokenManager.cleanup(this.consentId);
    }
  }

  async getAvailableResources() {
    return this.withTokenCleanup(() => getAvailableResources(this.consentId));
  }

  async getAllAccounts() {
    return this.withTokenCleanup(() =>
      accountsApi.getAllAccounts(this.consentId)
    );
  }

  async getAccountById(accountId: string) {
    return this.withTokenCleanup(() =>
      accountsApi.getAccountById(this.consentId, accountId)
    );
  }

  async getBalance(accountId: string) {
    return this.withTokenCleanup(() =>
      accountsApi.getBalance(this.consentId, accountId)
    );
  }

  async getAllTransactions(accountId: string, searchParams?: URLSearchParams) {
    return this.withTokenCleanup(() =>
      accountsApi.getAllTransactions(this.consentId, accountId, searchParams)
    );
  }
}
