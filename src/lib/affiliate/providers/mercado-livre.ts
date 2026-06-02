import type { AffiliateLinkResult, AffiliateProvider } from "../types";

export class MercadoLivreProvider implements AffiliateProvider {
  readonly network = "mercadolivre" as const;

  constructor(private readonly tag: string) {
    if (!tag.trim()) {
      throw new Error("Mercado Livre affiliate tag is required");
    }
  }

  async resolveLink(query: string): Promise<AffiliateLinkResult> {
    // TBD-1 (spec teller-brain#45 §16): confirm 2026 ML affiliate URL format
    // via painel oficial. Current best guess based on historical patterns:
    // lista.mercadolivre.com.br/{slug}?matt_word={tag}.
    const slug = encodeURIComponent(query).replace(/%20/g, "-");
    const encodedTag = encodeURIComponent(this.tag);

    return {
      network: this.network,
      url: `https://lista.mercadolivre.com.br/${slug}?matt_word=${encodedTag}`,
    };
  }
}
