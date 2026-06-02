import type { AffiliateNetwork } from "./types";

const NETWORK_URL_PATTERNS: Record<AffiliateNetwork, RegExp> = {
  amazon: /^https:\/\/(www\.)?amazon\.com\.br\/s\?/,
  mercadolivre:
    /^https:\/\/(www\.|lista\.|produto\.)?mercadolivre\.com\.br\//,
};

export function isValidAffiliateUrl(
  network: AffiliateNetwork,
  url: string
): boolean {
  return NETWORK_URL_PATTERNS[network].test(url);
}
