import { ConsentStatus } from "@prisma/client";
import type { SerializedConsent } from "@/lib/serializers";

type HomePrimaryState = "loading" | "first_connection" | "reconnect" | "ready";

type ResolveHomeConsentStateArgs = {
  consents: SerializedConsent[];
  isLoadingConsents: boolean;
};

export type ResolvedHomeConsentState = {
  state: HomePrimaryState;
  secondaryBannerConsents: SerializedConsent[];
};

const getConsentGroupKey = (consent: SerializedConsent) =>
  consent.organization.name?.trim() ||
  consent.brandId ||
  consent.clientId ||
  consent.id;

export function resolveHomeConsentState({
  consents,
  isLoadingConsents,
}: ResolveHomeConsentStateArgs): ResolvedHomeConsentState {
  if (isLoadingConsents) {
    return {
      state: "loading",
      secondaryBannerConsents: [],
    };
  }

  const authorizedConsents = consents.filter(
    consent => consent.status === ConsentStatus.AUTHORISED
  );

  if (consents.length === 0) {
    return {
      state: "first_connection",
      secondaryBannerConsents: [],
    };
  }

  if (authorizedConsents.length === 0) {
    return {
      state: "reconnect",
      secondaryBannerConsents: [],
    };
  }

  const rejectedConsents = consents.filter(
    consent => consent.status === ConsentStatus.REJECTED
  );
  const groupedRejectedConsents = new Map<string, SerializedConsent[]>();

  rejectedConsents.forEach(consent => {
    const key = getConsentGroupKey(consent);
    const currentGroup = groupedRejectedConsents.get(key) ?? [];
    currentGroup.push(consent);
    groupedRejectedConsents.set(key, currentGroup);
  });

  const secondaryBannerConsents: SerializedConsent[] = [];

  groupedRejectedConsents.forEach(group => {
    secondaryBannerConsents.push(...group);
  });

  return {
    state: "ready",
    secondaryBannerConsents,
  };
}
