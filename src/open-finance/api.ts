import axios from "axios";
import { tokenManager } from "./tokenManager";

const baseURL = process.env.NEXT_PUBLIC_CELCOIN_API_URL;

export type CreateJourneyResponse = {
  url: string;
  links: {
    self: string;
  };
  meta: {
    requestDateTime: string;
  };
};

export async function createJourney(
  cpf: string,
): Promise<CreateJourneyResponse> {
  const body = {
    loggedUser: {
      document: {
        identification: cpf,
        rel: "CPF",
      },
    },
  };

  try {
    const token = await tokenManager.getToken();
    const { data } = await axios.post<CreateJourneyResponse>(
      `${baseURL}/api/open-keys/v1/journeys`,
      body,
      {
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
      },
    );
    return data;
  } catch (error) {
    console.error(error);
    throw error;
  }
}
