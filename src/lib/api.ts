import axios from "axios";
import {
  SerializedAccount,
  SerializedAdminUser,
  SerializedConsent,
  SerializedNotificationSettings,
  SerializedUser,
  SerializedTransaction,
  SerializedCreditCard,
  SerializedCreditCardTransaction,
  SerializedCreditCardBill,
  SerializedCreditCardLimits,
  SerializedManualTransaction,
  SerializedSplitSettlement,
} from "./serializers";
import queryString from "query-string";
import { Links } from "@/open-finance/api";
import { SyncSummary, UnifiedTransactionsSyncSummary } from "./cron-sync";
import type {
  UnifiedTransactionCreditDebitType,
  UnifiedTransactionsView,
} from "./unified-transactions";
import type { HomeFinancialSummary } from "@/lib/home-financial-summary";
import { AdminBannerUserRecord } from "@/lib/admin/banner-users";
import type {
  AdminTellerAgentConversationDetail,
  AdminTellerAgentConversationListResult,
  AdminTellerAgentPeriodDays,
} from "@/lib/admin/teller-agent-conversations.types";
import { Group, TransactionSplit } from "@/lib/expense-splitting/types";

export const api = axios.create({
  baseURL: "/api",
  headers: {
    "Content-Type": "application/json",
  },
});

function buildQueryString(
  params: Record<string, string | number | boolean | string[] | undefined>
) {
  return queryString.stringify(
    Object.fromEntries(
      Object.entries(params).filter(([, value]) => {
        if (Array.isArray(value)) {
          return value.length > 0;
        }

        return value !== undefined;
      })
    ),
    {
      arrayFormat: "bracket",
    }
  );
}

function buildAdminEndpoint(path: string, query: string) {
  return query ? `${path}?${query}` : path;
}

export type SetupUserData = {
  cpf: string;
  monthStartDay?: number;
  email?: string;
  name?: string;
};

export const setupUser = async (data: SetupUserData) => {
  const response = await api.post<SerializedUser>("/users/setup", data);
  return response.data;
};

interface AdminUsersResponse {
  success: boolean;
  data: SerializedAdminUser[];
  count: number;
}

export const getAdminUsers = async (params?: {
  search?: string;
  limit?: number;
  userId?: string;
}) => {
  const query = buildQueryString({
    search: params?.search,
    limit: params?.limit,
    userId: params?.userId,
  });

  const response = await api.get<AdminUsersResponse>(
    buildAdminEndpoint("/admin/users", query)
  );

  return response.data.data;
};

interface AdminBannerUsersResponse {
  success: boolean;
  data: AdminBannerUserRecord[];
  count: number;
}

export const getAdminBannerUsers = async (params?: { limit?: number }) => {
  const response = await api.get<AdminBannerUsersResponse>(
    buildAdminEndpoint(
      "/admin/banner-users",
      buildQueryString({ limit: params?.limit })
    )
  );

  return response.data.data;
};

interface AdminTellerAgentConversationsResponse {
  success: boolean;
  data: AdminTellerAgentConversationListResult;
}

export const getAdminTellerAgentConversations = async (params?: {
  page?: number;
  periodDays?: AdminTellerAgentPeriodDays;
  search?: string;
  userId?: string;
  threadId?: string;
}) => {
  const response = await api.get<AdminTellerAgentConversationsResponse>(
    buildAdminEndpoint(
      "/admin/teller-agent/conversations",
      buildQueryString({
        page: params?.page,
        periodDays: params?.periodDays,
        search: params?.search,
        userId: params?.userId,
        threadId: params?.threadId,
      })
    )
  );

  return response.data.data;
};

interface AdminTellerAgentConversationDetailResponse {
  success: boolean;
  data: AdminTellerAgentConversationDetail;
}

export const getAdminTellerAgentConversationDetail = async (
  threadId: string,
  params?: { beforeMessageId?: string; limit?: number }
) => {
  const query = buildQueryString({
    beforeMessageId: params?.beforeMessageId,
    limit: params?.limit,
  });

  const response = await api.get<AdminTellerAgentConversationDetailResponse>(
    buildAdminEndpoint(
      `/admin/teller-agent/conversations/${encodeURIComponent(threadId)}`,
      query
    )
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
  const response = await api.get<AdminAccountsResponse>(
    buildAdminEndpoint(
      "/admin/accounts",
      buildQueryString({ userId: params.userId, email: params.email })
    )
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
  const response = await api.get<AdminCreditCardsResponse>(
    buildAdminEndpoint(
      "/admin/credit-card/accounts",
      buildQueryString({ userId: params.userId, email: params.email })
    )
  );

  return response.data.data;
};

export interface AdminUnifiedTransactionsSummary {
  monthlyTotals: Array<{ month: string; total: number; label: string }>;
  categoriesByMonth: Array<{
    month: string;
    label: string;
    categories: Array<{ name: string; value: number }>;
  }>;
  overallCategories: Array<{ name: string; value: number }>;
  totalTransactions: number;
}

interface AdminUnifiedTransactionsSummaryRaw {
  monthlyTotals: Array<{ month: string; total: number; label?: string | null }>;
  categoriesByMonth: Array<{
    month: string;
    label?: string | null;
    categories: Array<{ name: string; value: number }>;
  }>;
  overallCategories: Array<{ name: string; value: number }>;
  totalTransactions: number;
}

interface AdminUnifiedTransactionsSummaryResponse {
  success: boolean;
  data: AdminUnifiedTransactionsSummaryRaw;
  view: Extract<UnifiedTransactionsView, "summary">;
}

function normalizeAdminUnifiedTransactionsSummary(
  summary: AdminUnifiedTransactionsSummaryRaw
): AdminUnifiedTransactionsSummary {
  return {
    ...summary,
    monthlyTotals: summary.monthlyTotals.map(item => ({
      ...item,
      label: item.label ?? item.month,
    })),
    categoriesByMonth: summary.categoriesByMonth.map(item => ({
      ...item,
      label: item.label ?? item.month,
    })),
  };
}

export const getAdminUnifiedTransactionsSummary = async (params: {
  userId?: string;
  email?: string;
  type: UnifiedTransactionCreditDebitType;
  excludeRegisteredSettlements?: boolean;
}) => {
  const response = await api.get<AdminUnifiedTransactionsSummaryResponse>(
    buildAdminEndpoint(
      "/admin/unified-transactions",
      buildQueryString({
        userId: params.userId,
        email: params.email,
        type: params.type,
        excludeRegisteredSettlements:
          params.excludeRegisteredSettlements !== undefined
            ? params.excludeRegisteredSettlements
              ? 1
              : 0
            : undefined,
      })
    )
  );

  return normalizeAdminUnifiedTransactionsSummary(response.data.data);
};

interface AdminUnifiedTransactionsCategoryResponse {
  success: boolean;
  data: {
    transactions: SerializedTransaction[];
    totalTransactions: number;
    pagination: UnifiedTransactionsPagination;
  };
  view: Extract<UnifiedTransactionsView, "category" | "transactions">;
}

export const getAdminCategoryTransactions = async (params: {
  userId?: string;
  email?: string;
  type: UnifiedTransactionCreditDebitType;
  category: string;
  excludeRegisteredSettlements?: boolean;
}) => {
  const response = await api.get<AdminUnifiedTransactionsCategoryResponse>(
    buildAdminEndpoint(
      "/admin/unified-transactions",
      buildQueryString({
        userId: params.userId,
        email: params.email,
        type: params.type,
        category: params.category,
        excludeRegisteredSettlements:
          params.excludeRegisteredSettlements !== undefined
            ? params.excludeRegisteredSettlements
              ? 1
              : 0
            : undefined,
      })
    )
  );

  return response.data.data;
};

interface AdminUnifiedTransactionsListResponse {
  success: boolean;
  data: UnifiedTransactionsListPageData;
  view: Extract<UnifiedTransactionsView, "transactions">;
}

export interface UnifiedTransactionsPagination {
  nextCursor: string | null;
  hasMore: boolean;
  limit: number;
}

export interface UnifiedTransactionsListPageData {
  transactions: SerializedTransaction[];
  totalTransactions?: number;
  pagination: UnifiedTransactionsPagination;
}

export const getAdminUnifiedTransactionsList = async (params: {
  userId?: string;
  email?: string;
  type?: UnifiedTransactionCreditDebitType;
  sourceType?: string;
  accountIds?: string[];
  category?: string;
  limit?: number;
  excludeRegisteredSettlements?: boolean;
  cursor?: string;
  creditCardAccountId?: string;
  creditCardAccountIds?: string[];
  statementMode?: boolean;
  skipTotalCount?: boolean;
  knownTotalTransactions?: number;
}) => {
  const response = await api.get<AdminUnifiedTransactionsListResponse>(
    buildAdminEndpoint(
      "/admin/unified-transactions",
      buildQueryString({
        userId: params.userId,
        email: params.email,
        type: params.type,
        sourceType: params.sourceType,
        accountIds: params.accountIds,
        category: params.category,
        limit: params.limit,
        cursor: params.cursor,
        view: "transactions",
        excludeRegisteredSettlements:
          params.excludeRegisteredSettlements !== undefined
            ? params.excludeRegisteredSettlements
              ? 1
              : 0
            : undefined,
        creditCardAccountId: params.creditCardAccountId,
        creditCardAccountIds: params.creditCardAccountIds,
        statementMode: params.statementMode ? 1 : undefined,
        skipTotalCount: params.skipTotalCount ? 1 : undefined,
        knownTotalTransactions: params.knownTotalTransactions,
      })
    )
  );

  return response.data.data;
};

interface UnifiedTransactionsListResponse {
  success: boolean;
  data: UnifiedTransactionsListPageData;
  view: Extract<UnifiedTransactionsView, "transactions">;
}

export const getUnifiedTransactionsList = async (params: {
  type?: UnifiedTransactionCreditDebitType;
  sourceType?: string;
  accountIds?: string[];
  category?: string;
  limit?: number;
  cursor?: string;
  creditCardAccountId?: string;
  creditCardAccountIds?: string[];
  statementMode?: boolean;
  skipTotalCount?: boolean;
  knownTotalTransactions?: number;
}) => {
  const response = await api.get<UnifiedTransactionsListResponse>(
    buildAdminEndpoint(
      "/unified-transactions",
      buildQueryString({
        type: params.type,
        sourceType: params.sourceType,
        accountIds: params.accountIds,
        category: params.category,
        limit: params.limit,
        cursor: params.cursor,
        view: "transactions",
        creditCardAccountId: params.creditCardAccountId,
        creditCardAccountIds: params.creditCardAccountIds,
        statementMode: params.statementMode ? 1 : undefined,
        skipTotalCount: params.skipTotalCount ? 1 : undefined,
        knownTotalTransactions: params.knownTotalTransactions,
      })
    )
  );

  return response.data.data;
};

// Get current user
export const getCurrentUser = async () => {
  const response = await api.get<SerializedUser>("/users");
  return response.data;
};

function extractApiErrorMessage(error: unknown, fallbackMessage: string) {
  if (axios.isAxiosError(error) && typeof error.response?.data === "string") {
    return error.response.data;
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallbackMessage;
}

export const getNotificationSettings = async () => {
  try {
    const response = await api.get<SerializedNotificationSettings>(
      "/settings/notifications"
    );

    return response.data;
  } catch (error) {
    throw new Error(
      extractApiErrorMessage(error, "Erro ao carregar configuracoes")
    );
  }
};

export const updateNotificationSettings = async (data: {
  fallbackPhone?: string | null;
  notificationPreferences?: {
    weekly_digest?: boolean;
  };
}) => {
  try {
    const response = await api.patch<SerializedNotificationSettings>(
      "/settings/notifications",
      data
    );

    return response.data;
  } catch (error) {
    throw new Error(
      extractApiErrorMessage(error, "Erro ao salvar configuracao")
    );
  }
};

export interface SyncAllAccountsResponse extends SyncSummary {
  runId: string | null;
  jobIds: string[];
  usersTotal: number;
  triggeredBy: string;
  type: "manual";
  unifiedTransactions?: UnifiedTransactionsSyncSummary;
  accounts?: {
    total: number;
    successful: number;
    failed: number;
  };
  creditCards?: {
    total: number;
    successful: number;
    failed: number;
  };
  transactions?: {
    total: number;
    creditCardsTransactions: number;
    accountsTransactions: number;
  };
}

// Sync all accounts
export const syncAllAccounts = async () => {
  const response = await api.post<SyncAllAccountsResponse>(
    "/cron/sync-open-finance-manual"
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
export const syncConsents = async (): Promise<SyncConsentsResponse> => {
  const response = await api.post<SyncConsentsResponse>("/consents", {});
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

export const getHomeFinancialSummary =
  async (): Promise<HomeFinancialSummary> => {
    const response = await api.get<HomeFinancialSummary>(
      "/home/financial-summary"
    );
    return response.data;
  };

interface GroupsResponse {
  success: boolean;
  data: Group[];
  error?: string;
}

interface GroupResponse {
  success: boolean;
  data: Group;
  error?: string;
}

interface RemoveGroupMemberResponse {
  success: boolean;
  data: {
    id: string;
    userId: string;
    groupId: string;
    role: "OWNER" | "MEMBER";
    status: "INVITED" | "ACTIVE" | "LEFT";
    defaultWeight: number;
    joinedAt: string | Date | null;
    leftAt: string | Date | null;
  };
  error?: string;
  code?: string;
}

interface TransactionSplitsResponse {
  success: boolean;
  data: TransactionSplit[];
  pagination: {
    nextCursor: string | null;
    hasMore: boolean;
    limit: number;
  };
  error?: string;
  code?: string;
}

interface TransactionSplitIdsResponse {
  success: boolean;
  data: Array<{
    id: string;
    unifiedTransactionId: string;
    unifiedTransaction: { transactionDateTime: string };
  }>;
  pagination: {
    nextCursor: string | null;
    hasMore: boolean;
    limit: number;
  };
  error?: string;
  code?: string;
}

export interface TransactionSplitsSummaryData {
  monthlyTotals: Array<{ month: string; label: string; total: number }>;
  userShareMonthlyTotals: Array<{
    month: string;
    label: string;
    total: number;
  }>;
  monthlyExpenseTotals: Array<{ month: string; label: string; total: number }>;
  monthlyIncomeTotals: Array<{ month: string; label: string; total: number }>;
  userShareMonthlyExpenseTotals: Array<{
    month: string;
    label: string;
    total: number;
  }>;
  userShareMonthlyIncomeTotals: Array<{
    month: string;
    label: string;
    total: number;
  }>;
}

export interface TransactionSplitsBalancesData {
  transfers: Array<{
    payerUserId: string;
    payerName: string;
    payerImageUrl: string | null;
    recipientUserId: string;
    recipientName: string;
    recipientImageUrl: string | null;
    amountCents: number;
  }>;
  currentUserPayableTransfers: Array<{
    payerUserId: string;
    payerName: string;
    payerImageUrl: string | null;
    recipientUserId: string;
    recipientName: string;
    recipientImageUrl: string | null;
    amountCents: number;
  }>;
  currentUserBalanceView: {
    youOweTotalCents: number;
    owedToYouTotalCents: number;
    youOwe: Array<{
      payerUserId: string;
      payerName: string;
      payerImageUrl: string | null;
      recipientUserId: string;
      recipientName: string;
      recipientImageUrl: string | null;
      amountCents: number;
    }>;
    owedToYou: Array<{
      payerUserId: string;
      payerName: string;
      payerImageUrl: string | null;
      recipientUserId: string;
      recipientName: string;
      recipientImageUrl: string | null;
      amountCents: number;
    }>;
    isSettledForCurrentUser: boolean;
  };
}

export interface TransactionSplitCheckpointData {
  latestCheckpointAt: string | null;
  historicalSplitCount: number;
  checkpoints: Array<{
    checkpointAt: string;
    previousCheckpointAt: string | null;
  }>;
}

interface TransactionSplitsSummaryResponse {
  success: boolean;
  data: TransactionSplitsSummaryData;
  error?: string;
  code?: string;
}

interface TransactionSplitsBalancesResponse {
  success: boolean;
  data: TransactionSplitsBalancesData;
  error?: string;
  code?: string;
}

interface TransactionSplitCheckpointResponse {
  success: boolean;
  data: TransactionSplitCheckpointData;
  error?: string;
  code?: string;
}

interface TransactionSplitResponse {
  success: boolean;
  data: TransactionSplit;
  error?: string;
  code?: string;
}

type ApiErrorResponse = {
  error?: string;
  code?: string;
  errorCode?: string;
  correlationId?: string;
};

type ApiError = Error & {
  code?: string;
  status?: number;
  correlationId?: string;
};

function formatApiErrorMessage(message: string, correlationId?: string) {
  if (!correlationId) {
    return message;
  }

  return `${message} Ref: ${correlationId}`;
}

function buildApiError(
  message: string,
  code?: string,
  status?: number,
  correlationId?: string
) {
  const error = new Error(message) as ApiError;
  error.code = code;
  error.status = status;
  error.correlationId = correlationId;
  return error;
}

function mapAxiosError(error: unknown): ApiError | null {
  if (axios.isAxiosError<ApiErrorResponse>(error)) {
    const payload = error.response?.data;
    const message = payload?.error;
    if (message) {
      return buildApiError(
        formatApiErrorMessage(message, payload?.correlationId),
        payload?.errorCode ?? payload?.code,
        error.response?.status,
        payload?.correlationId
      );
    }
  }
  return null;
}

interface EligibleTransactionsResponse {
  success: boolean;
  data: {
    transactions: SerializedTransaction[];
    totalTransactions: number;
  };
  error?: string;
}

interface ManualTransactionMutationResponse {
  success: boolean;
  data: SerializedManualTransaction;
  error?: string;
  code?: string;
}

export interface ManualTransactionCreatePayload {
  type: "expense" | "income";
  amount: number;
  dateTime: string;
  description: string;
  category: string;
}

export type CreateTransactionSplitPayload =
  | {
      source?: "existing";
      unifiedTransactionId: string;
      groupId: string;
      participants: { userId: string; shareBps: number }[];
    }
  | {
      source: "manual";
      manualTransaction: ManualTransactionCreatePayload;
      groupId: string;
      participants: { userId: string; shareBps: number }[];
    };

interface SettlementEligibleResponse {
  success: boolean;
  data: SettlementEligibleTransaction[];
  error?: string;
  code?: string;
}

interface SplitSettlementsResponse {
  success: boolean;
  data: SerializedSplitSettlement[];
  error?: string;
  code?: string;
}

interface SplitSettlementMutationResponse {
  success: boolean;
  data: SerializedSplitSettlement;
  error?: string;
  code?: string;
}

export type GenerateSplitGroupPixCodeRequest = {
  groupId: string;
  recipientMemberId: string;
  keyType: "cpf" | "email";
  amountCents: number;
};

export type GenerateSplitGroupPixCodeResponse = {
  copyPasteCode: string;
  txid: string;
  recipientMemberId: string;
  keyType: "cpf" | "email";
  amountCents: number;
};

type GenerateSplitGroupPixCodeErrorResponse = {
  success?: boolean;
  error?: {
    code?: string;
    message?: string;
  };
};

export type SettlementEligibleTransaction = {
  id: string;
  name: string;
  amount: number;
  dateTime: string;
};

export const getGroups = async (): Promise<Group[]> => {
  const response = await api.get<GroupsResponse>("/split-groups");
  if (!response.data.success) {
    throw new Error(response.data.error || "Erro ao buscar grupos");
  }
  return response.data.data;
};

export const getGroup = async (groupId: string): Promise<Group> => {
  const response = await api.get<GroupResponse>(`/split-groups/${groupId}`);
  if (!response.data.success) {
    throw new Error(response.data.error || "Erro ao buscar grupo");
  }
  return response.data.data;
};

export const removeGroupMember = async (payload: {
  groupId: string;
  userId: string;
  nextOwnerUserId?: string;
}) => {
  const { groupId, ...body } = payload;
  try {
    const response = await api.delete<RemoveGroupMemberResponse>(
      `/split-groups/${groupId}/members`,
      { data: body }
    );
    if (!response.data.success) {
      throw buildApiError(
        response.data.error || "Erro ao sair do grupo",
        response.data.code
      );
    }
    return response.data.data;
  } catch (error) {
    const apiError = mapAxiosError(error);
    if (apiError) {
      throw apiError;
    }
    throw error;
  }
};

export const getTransactionSplits = async (
  groupId: string,
  params?: {
    limit?: number;
    cursor?: string;
    view?: "active" | "history";
    historyEndAt?: string;
    historyStartAfter?: string;
  }
): Promise<{
  data: TransactionSplit[];
  pagination: TransactionSplitsResponse["pagination"];
}> => {
  const query = buildQueryString({
    groupId,
    limit: params?.limit,
    cursor: params?.cursor,
    view: params?.view,
    historyEndAt: params?.historyEndAt,
    historyStartAfter: params?.historyStartAfter,
  });
  const response = await api.get<TransactionSplitsResponse>(
    `/transaction-splits?${query}`
  );
  if (!response.data.success) {
    throw new Error(response.data.error || "Erro ao buscar divisões");
  }
  return { data: response.data.data, pagination: response.data.pagination };
};

export const getTransactionSplitIds = async (
  groupId: string,
  days: number = 90
): Promise<Set<string>> => {
  const ids = new Set<string>();
  let cursor: string | undefined = undefined;
  let hasMore = true;
  const limit = 500;

  while (hasMore) {
    const query = buildQueryString({
      groupId,
      limit,
      cursor,
      view: "ids",
      days,
    });
    const response = await api.get<TransactionSplitIdsResponse>(
      `/transaction-splits?${query}`
    );
    if (!response.data.success) {
      throw new Error(response.data.error || "Erro ao buscar divisões");
    }

    response.data.data.forEach(split => {
      ids.add(split.unifiedTransactionId);
    });

    hasMore = response.data.pagination.hasMore;
    cursor = response.data.pagination.nextCursor ?? undefined;
    if (!hasMore || !cursor) {
      break;
    }
  }

  return ids;
};

export const getTransactionSplitsSummary = async (
  groupId: string
): Promise<TransactionSplitsSummaryData> => {
  const query = buildQueryString({
    groupId,
    view: "summary",
  });
  const response = await api.get<TransactionSplitsSummaryResponse>(
    `/transaction-splits?${query}`
  );
  if (!response.data.success) {
    throw new Error(response.data.error || "Erro ao buscar resumo dos gastos");
  }
  return response.data.data;
};

export const getTransactionSplitBalances = async (
  groupId: string
): Promise<TransactionSplitsBalancesData> => {
  const query = buildQueryString({
    groupId,
    view: "balances",
  });
  const response = await api.get<TransactionSplitsBalancesResponse>(
    `/transaction-splits?${query}`
  );
  if (!response.data.success) {
    throw new Error(response.data.error || "Erro ao buscar saldos do grupo");
  }
  return response.data.data;
};

export const getTransactionSplitCheckpoint = async (
  groupId: string
): Promise<TransactionSplitCheckpointData> => {
  const query = buildQueryString({
    groupId,
    view: "checkpoint",
  });
  const response = await api.get<TransactionSplitCheckpointResponse>(
    `/transaction-splits?${query}`
  );
  if (!response.data.success) {
    throw new Error(
      response.data.error || "Erro ao buscar checkpoint do grupo"
    );
  }
  return response.data.data;
};

export const createTransactionSplit = async (
  payload: CreateTransactionSplitPayload
): Promise<TransactionSplit> => {
  try {
    const response = await api.post<TransactionSplitResponse>(
      "/transaction-splits",
      payload
    );
    if (!response.data.success) {
      throw buildApiError(
        response.data.error || "Erro ao criar divisão",
        response.data.code
      );
    }
    return response.data.data;
  } catch (error) {
    const apiError = mapAxiosError(error);
    if (apiError) {
      throw apiError;
    }
    throw error;
  }
};

type WeeklyAnalysisRuntimeOutcome = "skipped" | "queued" | "sent" | "failed";
type WeeklyAnalysisErrorCode =
  | "NOT_PRODUCTION"
  | "UNAUTHORIZED"
  | "USER_NOT_FOUND"
  | "RATE_LIMITED"
  | "MANUAL_TRIGGER_CONFIGURATION_MISSING"
  | "MANUAL_TRIGGER_WEBHOOK_NOT_READY"
  | "MANUAL_TRIGGER_TEMPLATE_REJECTED"
  | "MANUAL_TRIGGER_PROVIDER_ERROR"
  | "MANUAL_TRIGGER_CONFLICT"
  | "MANUAL_TRIGGER_FAILED";

type WeeklyAnalysisTestSuccessResponse = {
  success: true;
  correlationId: string;
  data: {
    selection: {
      periodKey: string;
      hasMovement: boolean;
      startAt: string;
      endAt: string;
    };
    trigger: {
      success: boolean;
      runtimeOutcome: WeeklyAnalysisRuntimeOutcome;
      reasonCodes: string[];
    };
  };
};

type WeeklyAnalysisTestErrorResponse = {
  success: false;
  error: string;
  errorCode: WeeklyAnalysisErrorCode;
  correlationId: string;
};

type WeeklyAnalysisTestResponse =
  | WeeklyAnalysisTestSuccessResponse
  | WeeklyAnalysisTestErrorResponse;

export type WeeklyAnalysisTestResult =
  WeeklyAnalysisTestSuccessResponse["data"] & {
    correlationId: string;
  };

export const triggerWeeklyAnalysisTest = async () => {
  try {
    const response = await api.post<WeeklyAnalysisTestResponse>(
      "/settings/notifications/weekly-analysis"
    );

    if (!response.data.success) {
      throw buildApiError(
        formatApiErrorMessage(response.data.error, response.data.correlationId),
        response.data.errorCode,
        response.status,
        response.data.correlationId
      );
    }

    return {
      ...response.data.data,
      correlationId: response.data.correlationId,
    };
  } catch (error) {
    const apiError = mapAxiosError(error);
    if (apiError) {
      throw apiError;
    }
    throw error;
  }
};

export const deleteTransactionSplit = async (splitId: string) => {
  try {
    const response = await api.delete<TransactionSplitResponse>(
      `/transaction-splits/${splitId}`
    );
    if (!response.data.success) {
      throw buildApiError(
        response.data.error || "Erro ao desfazer divisão",
        response.data.code
      );
    }
    return response.data.data;
  } catch (error) {
    const apiError = mapAxiosError(error);
    if (apiError) {
      throw apiError;
    }
    throw error;
  }
};

export const getEligibleUnifiedTransactions = async (
  days: number = 90,
  creditDebitType: UnifiedTransactionCreditDebitType = "DEBITO",
  options?: {
    groupId?: string;
    includeInstallments?: boolean;
    excludeRegisteredSettlements?: boolean;
    excludeInternalGroupTransfers?: boolean;
  }
): Promise<SerializedTransaction[]> => {
  const query = buildQueryString({
    view: "transactions",
    type: creditDebitType,
    days,
    eligibleOnly: 1,
    limit: 500,
    groupId: options?.groupId,
    includeInstallments:
      options?.includeInstallments !== undefined
        ? options.includeInstallments
          ? 1
          : 0
        : undefined,
    excludeRegisteredSettlements: options?.excludeRegisteredSettlements
      ? 1
      : undefined,
    excludeInternalGroupTransfers: options?.excludeInternalGroupTransfers
      ? 1
      : undefined,
  });
  const response = await api.get<EligibleTransactionsResponse>(
    `/unified-transactions?${query}`
  );
  if (!response.data.success) {
    throw new Error(response.data.error || "Erro ao buscar transações");
  }
  return response.data.data.transactions;
};

export const createManualTransaction = async (
  payload: ManualTransactionCreatePayload
): Promise<SerializedManualTransaction> => {
  try {
    const response = await api.post<ManualTransactionMutationResponse>(
      "/manual-transactions",
      payload
    );

    if (!response.data.success) {
      throw buildApiError(
        response.data.error || "Erro ao criar transação manual",
        response.data.code
      );
    }

    return response.data.data;
  } catch (error) {
    const apiError = mapAxiosError(error);
    if (apiError) {
      throw apiError;
    }

    throw error;
  }
};

export const getGroupEligibleAddItemExpenseTransactions = async (
  groupId: string,
  days: number = 90,
  options?: {
    includeInstallments?: boolean;
    excludeInternalGroupTransfers?: boolean;
  }
): Promise<SerializedTransaction[]> => {
  return getEligibleUnifiedTransactions(days, "DEBITO", {
    groupId,
    includeInstallments: options?.includeInstallments ?? true,
    excludeRegisteredSettlements: true,
    excludeInternalGroupTransfers:
      options?.excludeInternalGroupTransfers ?? false,
  });
};

export const getEligibleSplitSettlementPix = async (
  groupId: string
): Promise<SettlementEligibleTransaction[]> => {
  const query = buildQueryString({
    groupId,
    view: "eligible",
  });
  const response = await api.get<SettlementEligibleResponse>(
    `/split-settlements?${query}`
  );
  if (!response.data.success) {
    throw new Error(
      response.data.error || "Erro ao buscar pagamentos elegíveis"
    );
  }
  return response.data.data;
};

export const getGroupSplitSettlements = async (
  groupId: string,
  params?: {
    view?: "active" | "history";
    historyEndAt?: string;
    historyStartAfter?: string;
  }
): Promise<SerializedSplitSettlement[]> => {
  const query = buildQueryString({
    groupId,
    view: params?.view ?? "active",
    historyEndAt: params?.historyEndAt,
    historyStartAfter: params?.historyStartAfter,
  });
  const response = await api.get<SplitSettlementsResponse>(
    `/split-settlements?${query}`
  );
  if (!response.data.success) {
    throw new Error(
      response.data.error || "Erro ao buscar pagamentos registrados"
    );
  }
  return response.data.data;
};

export const createSplitSettlement = async (payload: {
  groupId: string;
  unifiedTransactionId: string;
  recipientUserId: string;
}): Promise<SerializedSplitSettlement> => {
  try {
    const response = await api.post<SplitSettlementMutationResponse>(
      "/split-settlements",
      payload
    );
    if (!response.data.success) {
      throw buildApiError(
        response.data.error || "Erro ao registrar pagamento",
        response.data.code
      );
    }
    return response.data.data;
  } catch (error) {
    const apiError = mapAxiosError(error);
    if (apiError) {
      throw apiError;
    }
    throw error;
  }
};

export const deleteSplitSettlement = async (
  settlementId: string
): Promise<SerializedSplitSettlement> => {
  try {
    const response = await api.delete<SplitSettlementMutationResponse>(
      `/split-settlements/${settlementId}`
    );
    if (!response.data.success) {
      throw buildApiError(
        response.data.error || "Erro ao remover pagamento",
        response.data.code
      );
    }
    return response.data.data;
  } catch (error) {
    const apiError = mapAxiosError(error);
    if (apiError) {
      throw apiError;
    }
    throw error;
  }
};

export const generateSplitGroupPixCode = async (
  payload: GenerateSplitGroupPixCodeRequest
): Promise<GenerateSplitGroupPixCodeResponse> => {
  try {
    const response = await api.post<GenerateSplitGroupPixCodeResponse>(
      `/split-groups/${payload.groupId}/settlements/pix-code`,
      {
        recipientMemberId: payload.recipientMemberId,
        keyType: payload.keyType,
        amountCents: payload.amountCents,
      }
    );
    return response.data;
  } catch (error) {
    if (axios.isAxiosError<GenerateSplitGroupPixCodeErrorResponse>(error)) {
      const message = error.response?.data?.error?.message;
      if (message) {
        throw buildApiError(
          message,
          error.response?.data?.error?.code,
          error.response?.status
        );
      }
    }

    const apiError = mapAxiosError(error);
    if (apiError) {
      throw apiError;
    }
    throw error;
  }
};

// Sync unified transactions for the current user
export const syncUnifiedTransactions =
  async (): Promise<SyncUnifiedTransactionsResponse> => {
    const response = await api.post<SyncUnifiedTransactionsResponse>(
      "/unified-transactions/sync"
    );
    return response.data;
  };

export interface UserSplitParticipant {
  userId: string;
  userName: string | null;
  shareBps: number;
  shareAmountCents: number;
}

export interface UserSplitInfo {
  id: string;
  groupId: string;
  groupName: string;
  groupIcon: string | null;
  unifiedTransactionId: string;
  transactionName: string;
  transactionDateTime: string;
  transactionDate: string;
  category: string | null;
  creditDebitType: UnifiedTransactionCreditDebitType;
  totalAmountCents: number;
  userShareAmountCents: number;
  userShareBps: number;
  paidByCurrentUser: boolean;
  paidByUserId: string;
  participants: UserSplitParticipant[];
}

export interface UserSplitsData {
  splits: UserSplitInfo[];
  byTransactionId: Record<string, UserSplitInfo>;
}

export interface UserSplitsResponse {
  success: boolean;
  data: UserSplitsData;
  error?: string;
}

export const getUserSplits = async (
  months: number = 6
): Promise<UserSplitsData> => {
  const response = await api.get<UserSplitsResponse>(
    `/user-splits?months=${months}`
  );
  if (!response.data.success) {
    throw new Error(response.data.error || "Erro ao buscar despesas divididas");
  }
  return response.data.data;
};

export const getAdminUserSplits = async (params: {
  userId: string;
  months?: number;
}): Promise<UserSplitsData> => {
  const query = buildQueryString({
    userId: params.userId,
    months: params.months,
  });
  const response = await api.get<UserSplitsResponse>(
    buildAdminEndpoint("/admin/user-splits", query)
  );
  if (!response.data.success) {
    throw new Error(response.data.error || "Erro ao buscar despesas divididas");
  }
  return response.data.data;
};

// Open Finance API functions (server-side only)

export interface Institution {
  AuthorisationServerId: string;
  CustomerFriendlyName: string;
  CustomerFriendlyLogoUri: string;
  CustomerFriendlyDescription: string;
  isFavorite: boolean;
  id: string;
}

// Get available institutions from the Open Finance API (server-side)
export const getInstitutions = async (): Promise<Institution[]> => {
  const response = await api.get<Institution[]>("/open-finance/institutions");
  return response.data;
};

export interface ConsentTokenResponse {
  access_token: string;
  expires_in: number;
  token_type: string;
  scope: string;
}

// Get consent token from server (server-side credentials are never exposed)
export const getConsentToken = async (): Promise<ConsentTokenResponse> => {
  const response = await api.post<ConsentTokenResponse>(
    "/open-finance/consent-token"
  );
  return response.data;
};
