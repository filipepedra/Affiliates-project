import axios from "axios";
import { tokenManager } from "./tokenManager";

const baseURL = process.env.NEXT_PUBLIC_CELCOIN_API_URL;
const user = process.env.NEXT_PUBLIC_CELCOIN_RP_CLIENT_ID;
const pwd = process.env.NEXT_PUBLIC_CELCOIN_RP_CLIENT_SECRET;

export type RequestConsentTokenResponse = {
  access_token: string;
  expires_in: number;
  refresh_expires_in: number;
  token_type: string;
  "not-before-policy": number;
  scope: string;
};

export async function requestConsentToken(): Promise<RequestConsentTokenResponse> {
  try {
    const resp = await axios.post<RequestConsentTokenResponse>(
      "https://onboard-ui.smartkeys.8429y94d.prd.fsapps.app/api/portal/onboard/v2/token",
      {},
      {
        headers: {
          Authorization: `Basic ${Buffer.from(`${user}:${pwd}`).toString(
            "base64"
          )}`,
        },
      }
    );
    console.log("requestConsentToken", { resp });
    return resp.data;
  } catch (error: any) {
    return error;
  }
}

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
  cpf: string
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
      }
    );
    return data;
  } catch (error: any) {
    return error;
  }
}
