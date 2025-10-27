import axios from "axios";
import {
  SerializedAccount,
  SerializedConsent,
  SerializedUser,
  SerializedTransaction,
  SerializedCreditCard,
  SerializedCreditCardTransaction,
  SerializedCreditCardBill,
  SerializedCreditCardLimits,
} from "./serializers";
import queryString from "query-string";
import { Links } from "@/open-finance/api";
import { SyncSummary } from "./cron-sync";
import { UnifiedTransactionsView } from "./unified-transactions";

export const api = axios.create({
  baseURL: "/api",
  headers: {
    "Content-Type": "application/json",
  },
});

export type SetupUserData = {
  cpf: string;
  email?: string;
  name?: string;
};

export const setupUser = async (data: SetupUserData) => {
  const response = await api.post<SerializedUser>("/users/setup", data);
  return response.data;
};

interface AdminUsersResponse {
  success: boolean;
  data: SerializedUser[];
  count: number;
}

export const getAdminUsers = async (params?: {
  search?: string;
  limit?: number;
}) => {
  const query = queryString.stringify({
    ...(params?.search ? { search: params.search } : {}),
    ...(params?.limit ? { limit: params.limit } : {}),
  });

  const response = await api.get<AdminUsersResponse>(
    `/admin/users${query ? `?${query}` : ""}`
  );

  return response.data.data;
};

interface AdminAccountsResponse {
  success: boolean;
  data: SerializedAccount[];
  count: number;
}

export const getAdminAccounts = async (params: {
  userId?: string;
  email?: string;
}) => {
  const query = queryString.stringify({
    ...(params.userId ? { userId: params.userId } : {}),
    ...(params.email ? { email: params.email } : {}),
  });

  const response = await api.get<AdminAccountsResponse>(
    `/admin/accounts?${query}`
  );

  return response.data.data;
};

interface AdminCreditCardsResponse {
  success: boolean;
  data: SerializedCreditCard[];
  count: number;
}

export const getAdminCreditCards = async (params: {
  userId?: string;
  email?: string;
}) => {
  const query = queryString.stringify({
    ...(params.userId ? { userId: params.userId } : {}),
    ...(params.email ? { email: params.email } : {}),
  });

  const response = await api.get<AdminCreditCardsResponse>(
    `/admin/credit-card/accounts?${query}`
  );

  return response.data.data;
};

export interface AdminUnifiedTransactionsSummary {
  monthlyTotals: Array<{ month: string; total: number }>;
  categoriesByMonth: Array<{
    month: string;
    categories: Array<{ name: string; value: number }>;
  }>;
  overallCategories: Array<{ name: string; value: number }>;
  totalTransactions: number;
}

interface AdminUnifiedTransactionsSummaryResponse {
  success: boolean;
  data: AdminUnifiedTransactionsSummary;
  view: Extract<UnifiedTransactionsView, "summary">;
}

export const getAdminUnifiedTransactionsSummary = async (params: {
  userId?: string;
  email?: string;
  type: "DEBITO" | "CREDITO";
}) => {
  const query = queryString.stringify({
    ...(params.userId ? { userId: params.userId } : {}),
    ...(params.email ? { email: params.email } : {}),
    type: params.type,
  });

  const response = await api.get<AdminUnifiedTransactionsSummaryResponse>(
    `/admin/unified-transactions?${query}`
  );

  return response.data.data;
};

interface AdminUnifiedTransactionsCategoryResponse {
  success: boolean;
  data: {
    transactions: SerializedTransaction[];
    totalTransactions: number;
  };
  view: Extract<UnifiedTransactionsView, "category" | "transactions">;
}

export const getAdminCategoryTransactions = async (params: {
  userId?: string;
  email?: string;
  type: "DEBITO" | "CREDITO";
  category: string;
}) => {
  const query = queryString.stringify({
    ...(params.userId ? { userId: params.userId } : {}),
    ...(params.email ? { email: params.email } : {}),
    type: params.type,
    category: params.category,
  });

  const response = await api.get<AdminUnifiedTransactionsCategoryResponse>(
    `/admin/unified-transactions?${query}`
  );

  return response.data.data;
};

interface AdminUnifiedTransactionsListResponse {
  success: boolean;
  data: {
    transactions: SerializedTransaction[];
    totalTransactions: number;
  };
  view: Extract<UnifiedTransactionsView, "transactions">;
}

export const getAdminUnifiedTransactionsList = async (params: {
  userId?: string;
  email?: string;
  type?: "DEBITO" | "CREDITO";
  category?: string;
  limit?: number;
}) => {
  const query = queryString.stringify({
    ...(params.userId ? { userId: params.userId } : {}),
    ...(params.email ? { email: params.email } : {}),
    ...(params.type ? { type: params.type } : {}),
    ...(params.category ? { category: params.category } : {}),
    ...(params.limit ? { limit: params.limit } : {}),
    view: "transactions",
  });

  const response = await api.get<AdminUnifiedTransactionsListResponse>(
    `/admin/unified-transactions?${query}`
  );

  return response.data.data;
};

// Get current user
export const getCurrentUser = async () => {
  const response = await api.get<SerializedUser>("/users");
  return response.data;
};

export interface SyncAllAccountsResponse extends SyncSummary {
  triggeredBy: string;
  type: "manual";
}

// Sync all accounts
export const syncAllAccounts = async () => {
  const response = await api.post<SyncAllAccountsResponse>(
    "/cron/sync-transactions-manual"
  );
  return response.data;
};

export interface SyncConsentsResponse {
  message: string;
  updatedCount: number;
  consents: SerializedConsent[];
  failedToUpdateCount: number;
}

// Sync consents from the Open Finance API to the database
export const syncConsents = async (
  cpf: string
): Promise<SyncConsentsResponse> => {
  const response = await api.post<SyncConsentsResponse>("/consents", { cpf });
  return response.data;
};

// Get all consents from the database
export const getConsents = async () => {
  const response = await api.get<SerializedConsent[]>("/consents");
  return response.data;
};

export interface RevokeConsentResponse {
  message: string;
}

// Revoke consent from the Open Finance API
export const revokeConsent = async (consentId: string) => {
  const response = await api.delete<RevokeConsentResponse>(
    `/consents/${consentId}`
  );
  return response.data;
};

export interface SyncAccountsResponse {
  message: string;
  updatedCount: number;
  accounts: SerializedAccount[];
  failedToUpdateCount: number;
}

// Sync accounts from the Open Finance API to the database
export const syncAccounts = async (
  consentId: string
): Promise<SyncAccountsResponse> => {
  const response = await api.post("/accounts", { consentId });
  return response.data;
};

// Get all accounts from the database
export const getAccounts = async (): Promise<SerializedAccount[]> => {
  const response = await api.get<SerializedAccount[]>("/accounts");
  return response.data;
};

export interface SyncAccountBalanceResponse {
  message: string;
  account: SerializedAccount;
}

// Sync account balance from the Open Finance API to the database
export const syncAccountBalance = async (
  accountId: string
): Promise<SyncAccountBalanceResponse> => {
  const response = await api.post<SyncAccountBalanceResponse>(
    `/accounts/${accountId}/balances`
  );
  return response.data;
};

export interface SyncTransactionsResponse {
  message: string;
  transactions: SerializedTransaction[];
  links: Links;
}

// Get transactions from the database
export const getTransactions = async (
  accountId: string
): Promise<SerializedTransaction[]> => {
  const response = await api.get<{ transactions: SerializedTransaction[] }>(
    `/accounts/${accountId}/transactions`
  );
  return response.data.transactions;
};

// Sync transactions from the Open Finance API to the database
export const syncTransactions = async (
  accountId: string,
  params?: {
    fromBookingDate?: string; // Data inicial para filtrar transações (formato YYYY-MM-DD).
    toBookingDate?: string; // Data final para filtrar transações (formato YYYY-MM-DD).
    page?: number; //número da página de resultados (quando a paginação é baseada em páginas).
    pageSize?: number; //quantidade máxima de registros por página (geralmente até 50).
    paginationKey?: string;
    next?: string;
  }
): Promise<SyncTransactionsResponse> => {
  const {
    fromBookingDate,
    toBookingDate,
    page,
    pageSize,
    paginationKey,
    next,
  } = params || {};

  // Create a query string from the parameters
  const queryParams = queryString.stringify({
    ...(fromBookingDate && { fromBookingDate }),
    ...(toBookingDate && { toBookingDate }),
    ...(page && { page: page.toString() }),
    ...(pageSize && { "page-size": pageSize.toString() }),
    ...(paginationKey ? { "pagination-key": paginationKey } : {}),
  });
  const response = await api.post<SyncTransactionsResponse>(
    `/accounts/${accountId}/transactions?${queryParams}`,
    { next }
  );
  return response.data;
};

// Sync current transactions from the Open Finance API to the database
export const syncCurrentTransactions = async (
  accountId: string
): Promise<SyncTransactionsResponse> => {
  const response = await api.post<SyncTransactionsResponse>(
    `/accounts/${accountId}/transactions-current`
  );
  return response.data;
};

// Credit Card API functions

export interface SyncCreditCardsResponse {
  message: string;
  updatedCount: number;
  creditCards: SerializedCreditCard[];
  failedToUpdateCount: number;
}

// Sync credit cards from the Open Finance API to the database
export const syncCreditCards = async (
  consentId: string
): Promise<SyncCreditCardsResponse> => {
  const response = await api.post<SyncCreditCardsResponse>(
    "/credit-card/accounts",
    { consentId }
  );
  return response.data;
};

// Get all credit cards from the database
export const getCreditCards = async (): Promise<SerializedCreditCard[]> => {
  const response = await api.get<SerializedCreditCard[]>(
    "/credit-card/accounts"
  );
  return response.data;
};

export interface SyncCreditCardTransactionsResponse {
  message: string;
  updatedCount: number;
  transactions: SerializedCreditCardTransaction[];
  failedToUpdateCount: number;
  links: Links;
}

// Sync credit card transactions from the Open Finance API to the database
export const syncCreditCardTransactions = async (
  accountId: string,
  params?: {
    fromBookingDate?: string; // Data inicial para filtrar transações (formato YYYY-MM-DD).
    toBookingDate?: string; // Data final para filtrar transações (formato YYYY-MM-DD).
    page?: number; // número da página de resultados (quando a paginação é baseada em páginas).
    pageSize?: number; // quantidade máxima de registros por página (geralmente até 50).
    paginationKey?: string;
    next?: string;
  }
): Promise<SyncCreditCardTransactionsResponse> => {
  const {
    fromBookingDate,
    toBookingDate,
    page,
    pageSize,
    paginationKey,
    next,
  } = params || {};

  // Create a query string from the parameters
  const queryParams = queryString.stringify({
    ...(fromBookingDate && { fromBookingDate }),
    ...(toBookingDate && { toBookingDate }),
    ...(page && { page: page.toString() }),
    ...(pageSize && { "page-size": pageSize.toString() }),
    ...(paginationKey ? { "pagination-key": paginationKey } : {}),
  });
  const response = await api.post<SyncCreditCardTransactionsResponse>(
    `/credit-card/accounts/${accountId}/transactions?${queryParams}`,
    { next }
  );
  return response.data;
};

// Get credit card transactions from the database
export const getCreditCardTransactions = async (
  accountId: string
): Promise<SerializedCreditCardTransaction[]> => {
  const response = await api.get<SerializedCreditCardTransaction[]>(
    `/credit-card/accounts/${accountId}/transactions`
  );
  return response.data;
};

// Sync credit card current transactions from the Open Finance API to the database
export const syncCreditCardCurrentTransactions = async (
  accountId: string
): Promise<SyncCreditCardTransactionsResponse> => {
  const response = await api.post<SyncCreditCardTransactionsResponse>(
    `/credit-card/accounts/${accountId}/transactions-current`
  );
  return response.data;
};

// Get credit card current transactions from the database
export const getCreditCardCurrentTransactions = async (
  accountId: string
): Promise<SerializedCreditCardTransaction[]> => {
  const response = await api.get<SerializedCreditCardTransaction[]>(
    `/credit-card/accounts/${accountId}/transactions-current`
  );
  return response.data;
};

export interface SyncCreditCardBillsResponse {
  message: string;
  updatedCount: number;
  bills: SerializedCreditCardBill[];
  failedToUpdateCount: number;
}

// Sync credit card bills from the Open Finance API to the database
export const syncCreditCardBills = async (
  accountId: string
): Promise<SyncCreditCardBillsResponse> => {
  const response = await api.post<SyncCreditCardBillsResponse>(
    `/credit-card/accounts/${accountId}/bills`
  );
  return response.data;
};

// Get credit card bills from the database
export const getCreditCardBills = async (
  accountId: string
): Promise<SerializedCreditCardBill[]> => {
  const response = await api.get<SerializedCreditCardBill[]>(
    `/credit-card/accounts/${accountId}/bills`
  );
  return response.data;
};

export interface SyncCreditCardBillTransactionsResponse {
  message: string;
  updatedCount: number;
  transactions: SerializedCreditCardTransaction[];
  failedToUpdateCount: number;
}

// Sync credit card bill transactions from the Open Finance API to the database
export const syncCreditCardBillTransactions = async (
  accountId: string,
  billId: string
): Promise<SyncCreditCardBillTransactionsResponse> => {
  const response = await api.post<SyncCreditCardBillTransactionsResponse>(
    `/credit-card/accounts/${accountId}/bills/${billId}/transactions`
  );
  return response.data;
};

// Get credit card bill transactions from the database
export const getCreditCardBillTransactions = async (
  accountId: string,
  billId: string
): Promise<SerializedCreditCardTransaction[]> => {
  const response = await api.get<SerializedCreditCardTransaction[]>(
    `/credit-card/accounts/${accountId}/bills/${billId}/transactions`
  );
  return response.data;
};

export interface SyncCreditCardLimitsResponse {
  message: string;
  limits: SerializedCreditCardLimits;
}

// Sync credit card limits from the Open Finance API to the database
export const syncCreditCardLimits = async (
  accountId: string
): Promise<SyncCreditCardLimitsResponse> => {
  const response = await api.post<SyncCreditCardLimitsResponse>(
    `/credit-card/accounts/${accountId}/limits`
  );
  return response.data;
};

// Get credit card limits from the database
export const getCreditCardLimits = async (
  accountId: string
): Promise<SerializedCreditCardLimits[]> => {
  const response = await api.get<SerializedCreditCardLimits[]>(
    `/credit-card/accounts/${accountId}/limits`
  );
  return response.data;
};

// Unified Transactions API functions

export interface SyncUnifiedTransactionsResponse {
  success: boolean;
  data?: {
    totalProcessed: number;
    categorizationInProgress?: boolean;
    uncategorizedCount?: number;
  };
  error?: string;
}

// Sync unified transactions for the current user
export const syncUnifiedTransactions =
  async (): Promise<SyncUnifiedTransactionsResponse> => {
    const response = await api.post<SyncUnifiedTransactionsResponse>(
      "/unified-transactions/sync"
    );
    return response.data;
  };
