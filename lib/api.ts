import axios from "axios";
import { User } from "@prisma/client";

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

export type ConnectionCallbackData = {
  bankId: string;
  consentId: string;
};

export const completeConnection = async (data: ConnectionCallbackData) => {
  const response = await api.post("/connection/success", data);
  return response.data;
};

export const getCurrentUser = async () => {
  const response = await api.get<User>("/users");
  return response.data;
};
