import { ConsentStatus } from "@prisma/client";
import type { SerializedConsent } from "@/lib/serializers";

type HomePrimaryState = "loading" | "first_connection" | "reconnect" | "ready";

type ResolveHomeConsentStateArgs = {
  consents: SerializedConsent[] | null | undefined;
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

  const settledConsents = consents ?? [];
  const authorizedConsents = settledConsents.filter(
    consent => consent.status === ConsentStatus.AUTHORISED
  );

  if (settledConsents.length === 0) {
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

  const groupedConsents = new Map<string, SerializedConsent[]>();

  settledConsents.forEach(consent => {
    const key = getConsentGroupKey(consent);
    const currentGroup = groupedConsents.get(key) ?? [];
    currentGroup.push(consent);
    groupedConsents.set(key, currentGroup);
  });

  const secondaryBannerConsents: SerializedConsent[] = [];

  groupedConsents.forEach(group => {
    if (group.every(consent => consent.status === ConsentStatus.REJECTED)) {
      secondaryBannerConsents.push(...group);
    }
  });

  return {
    state: "ready",
    secondaryBannerConsents,
  };
}
