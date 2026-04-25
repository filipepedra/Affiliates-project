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

  const hasAuthorizedConsent = consents.some(
    consent => consent.status === ConsentStatus.AUTHORISED
  );

  if (consents.length === 0) {
    return {
      state: "first_connection",
    };
  }

  if (!hasAuthorizedConsent) {
    return {
      state: "reconnect",
    };
  }

  return {
    state: "ready",
  };
}
