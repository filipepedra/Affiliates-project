import axios from "axios";
import { Account, Consent, User } from "@prisma/client";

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
  const response = await api.post("/users/setup", data);
  return response.data;
};

// Get current user
export const getCurrentUser = async () => {
  const response = await api.get<User>("/users");
  return response.data;
};

export interface SyncConsentsResponse {
  message: string;
  updatedCount: number;
  consents: Consent[];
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
  const response = await api.get<Consent[]>("/consents");
  return response.data;
};

export interface AccountWithLogo extends Account {
  consent: { organizationLogo: string };
}

export interface SyncAccountsResponse {
  message: string;
  updatedCount: number;
  accounts: AccountWithLogo[];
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
export const getAccounts = async (): Promise<AccountWithLogo[]> => {
  const response = await api.get<AccountWithLogo[]>("/accounts");
  return response.data;
};

export interface SyncAccountBalanceResponse {
  message: string;
  account: AccountWithLogo;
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
