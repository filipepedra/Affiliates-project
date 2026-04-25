import { ConsentStatus } from "@prisma/client";
import type { SerializedConsent } from "@/lib/serializers";

type HomePrimaryState = "loading" | "first_connection" | "reconnect" | "ready";

type ResolveHomeConsentStateArgs = {
  consents: SerializedConsent[];
  isLoadingConsents: boolean;
};

export type ResolvedHomeConsentState = {
  state: HomePrimaryState;
};

export function resolveHomeConsentState({
  consents,
  isLoadingConsents,
}: ResolveHomeConsentStateArgs): ResolvedHomeConsentState {
  if (isLoadingConsents) {
    return {
      state: "loading",
    };
  }

  const authorizedConsents = consents.filter(
    consent => consent.status === ConsentStatus.AUTHORISED
  );

  if (consents.length === 0) {
    return {
      state: "first_connection",
    };
  }

  if (authorizedConsents.length === 0) {
    return {
      state: "reconnect",
    };
  }

  return {
    state: "ready",
  };
}
