import type { AffiliateLinkResult, AffiliateProvider } from "../types";

export class AmazonProvider implements AffiliateProvider {
  readonly network = "amazon" as const;

  constructor(private readonly tag: string) {
    if (!tag.trim()) {
      throw new Error("Amazon affiliate tag is required");
    }
  }

  async resolveLink(query: string): Promise<AffiliateLinkResult> {
    const encodedQuery = encodeURIComponent(query);
    const encodedTag = encodeURIComponent(this.tag);

    return {
      network: this.network,
      url: `https://www.amazon.com.br/s?k=${encodedQuery}&tag=${encodedTag}`,
    };
  }
}
