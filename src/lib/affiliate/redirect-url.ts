import { AFFILIATE_NETWORKS } from "./types";
import type { AffiliateNetwork } from "./types";

const SUBID_PARAM_BY_NETWORK: Record<AffiliateNetwork, string> = {
  amazon: "ascsubtag",
  mercadolivre: "matt_word",
};

export function buildInternalRedirectUrl(
  linkId: string,
  network: AffiliateNetwork
): string {
  return `/r/${encodeURIComponent(linkId)}?net=${encodeURIComponent(network)}`;
}

export function appendAffiliateSubId(
  network: AffiliateNetwork,
  url: string,
  linkId: string
): string {
  const parsed = new URL(url);
  parsed.searchParams.set(SUBID_PARAM_BY_NETWORK[network], linkId);
  return parsed.toString();
}

export function parseAffiliateNetwork(
  value: string | null
): AffiliateNetwork | null {
  if (!value) {
    return null;
  }

  return (AFFILIATE_NETWORKS as readonly string[]).includes(value)
    ? (value as AffiliateNetwork)
    : null;
}
