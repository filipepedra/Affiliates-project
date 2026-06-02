import { isValidAffiliateUrl } from "./url-validation";
import type {
  AffiliateLinkResult,
  AffiliateNetwork,
  AffiliateProvider,
} from "./types";

export interface RegistryResolveResult {
  links: AffiliateLinkResult[];
  failed: AffiliateNetwork[];
}

export class AffiliateProviderRegistry {
  constructor(private readonly providers: readonly AffiliateProvider[]) {}

  getProvider(network: AffiliateNetwork): AffiliateProvider | undefined {
    return this.providers.find(provider => provider.network === network);
  }

  async resolveAll(query: string): Promise<RegistryResolveResult> {
    const settled = await Promise.allSettled(
      this.providers.map(async (provider): Promise<AffiliateLinkResult> => {
        const result = await provider.resolveLink(query);

        if (!isValidAffiliateUrl(result.network, result.url)) {
          throw new Error(
            `affiliate provider returned invalid URL for network=${result.network}`
          );
        }

        return result;
      })
    );

    const links: AffiliateLinkResult[] = [];
    const failed: AffiliateNetwork[] = [];

    settled.forEach((outcome, index) => {
      const provider = this.providers[index];

      if (outcome.status === "fulfilled") {
        links.push(outcome.value);
      } else {
        failed.push(provider.network);

        console.warn("[affiliate][registry] provider_failed", {
          network: provider.network,
          errorClass:
            outcome.reason instanceof Error
              ? outcome.reason.name
              : "unknown_error",
        });
      }
    });

    return { links, failed };
  }
}
