export type AffiliateNetwork = "amazon" | "mercadolivre";

export interface AffiliateLinkResult {
  network: AffiliateNetwork;
  url: string;
}

export interface AffiliateProvider {
  readonly network: AffiliateNetwork;
  resolveLink(query: string): Promise<AffiliateLinkResult>;
}

export const AFFILIATE_NETWORKS = [
  "amazon",
  "mercadolivre",
] as const satisfies readonly AffiliateNetwork[];
