import { AmazonProvider } from "./providers/amazon";
import { MercadoLivreProvider } from "./providers/mercado-livre";
import { AffiliateProviderRegistry } from "./registry";
import type { AffiliateProvider } from "./types";

export class AffiliateConfigMissingError extends Error {
  readonly code = "affiliate_config_missing" as const;

  constructor(message: string) {
    super(message);
    this.name = "AffiliateConfigMissingError";
  }
}

export function buildAffiliateProviderRegistry(
  env: NodeJS.ProcessEnv = process.env
): AffiliateProviderRegistry {
  const providers: AffiliateProvider[] = [];

  const amazonTag = env.AMAZON_AFFILIATE_TAG?.trim();
  if (amazonTag) {
    providers.push(new AmazonProvider(amazonTag));
  }

  const mlTag = env.ML_AFFILIATE_TAG?.trim();
  if (mlTag) {
    providers.push(new MercadoLivreProvider(mlTag));
  }

  if (providers.length === 0) {
    throw new AffiliateConfigMissingError(
      "No affiliate providers configured. Set AMAZON_AFFILIATE_TAG and/or ML_AFFILIATE_TAG."
    );
  }

  return new AffiliateProviderRegistry(providers);
}
