import axios from "axios";
import {
  SerializedAccount,
  SerializedConsent,
  SerializedUser,
  SerializedTransaction,
} from "./serializers";
import queryString from "query-string";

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

// Get current user
export const getCurrentUser = async () => {
  const response = await api.get<SerializedUser>("/users");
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
  cpf: string,
): Promise<SyncConsentsResponse> => {
  const response = await api.post<SyncConsentsResponse>("/consents", { cpf });
  return response.data;
};

// Get all consents from the database
export const getConsents = async () => {
  const response = await api.get<SerializedConsent[]>("/consents");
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
  consentId: string,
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
  accountId: string,
): Promise<SyncAccountBalanceResponse> => {
  const response = await api.post<SyncAccountBalanceResponse>(
    `/accounts/${accountId}/balances`,
  );
  return response.data;
};

export interface SyncTransactionsResponse {
  message: string;
  transactions: SerializedTransaction[];
  paginationKey?: string;
}

// Get transactions from the database
export const getTransactions = async (
  accountId: string,
): Promise<SerializedTransaction[]> => {
  const response = await api.get<{ transactions: SerializedTransaction[] }>(
    `/accounts/${accountId}/transactions`,
  );
  return response.data.transactions;
};

// Sync transactions from the Open Finance API to the database
export const syncTransactions = async (
  accountId: string,
  fromBookingDate?: string, // Data inicial para filtrar transações (formato YYYY-MM-DD).
  toBookingDate?: string, // Data final para filtrar transações (formato YYYY-MM-DD).
  page?: number, //número da página de resultados (quando a paginação é baseada em páginas).
  pageSize?: number, //quantidade máxima de registros por página (geralmente até 50).
  paginationKey?: string, //cursor
): Promise<SyncTransactionsResponse> => {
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
  );
  return response.data;
};

// Sync current transactions from the Open Finance API to the database
export const syncCurrentTransactions = async (
  accountId: string,
): Promise<SyncTransactionsResponse> => {
  const response = await api.post<SyncTransactionsResponse>(
    `/accounts/${accountId}/transactions-current`,
  );
  return response.data;
};
