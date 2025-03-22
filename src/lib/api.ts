import axios from "axios";
import {
  SerializedAccount,
  SerializedConsent,
  SerializedUser,
} from "./serializers";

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
