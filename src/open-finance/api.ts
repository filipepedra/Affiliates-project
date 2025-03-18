import axios from "axios";
import { tokenManager } from "./tokenManager";

const baseURL = process.env.NEXT_PUBLIC_CELCOIN_API_URL;
const consentBaseURL = process.env.NEXT_PUBLIC_CELCOIN_API_URL_CONSENT;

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
    console.error("[createJourney] Error creating journey", error);
    throw error;
  }
}

export type Consent = {
  permissions: string[];
  creationDateTime: string;
  // TODO: add additional status when known
  status: "AUTHORISED" | "AWAITING_AUTHORIZATION";
  statusUpdateDateTime: string;
  loggedUser: {
    document: {
      identification: string;
      rel: string;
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
  const params = new URLSearchParams();
  params.set("filter.cpf", cpf);

  try {
    const token = await tokenManager.getToken();
    const { data } = await axios.get<Consent[]>(
      `${consentBaseURL}/api/smart-keys/data-reception/v1/consents?${params.toString()}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    );

    return data;
  } catch (error) {
    console.error("[getConsentList] Error fetching consent list", error);
    throw error;
  }
}
