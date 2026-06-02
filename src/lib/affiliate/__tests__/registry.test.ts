/** @jest-environment node */

import { AffiliateProviderRegistry } from "../registry";
import type {
  AffiliateLinkResult,
  AffiliateProvider,
  AffiliateNetwork,
} from "../types";

function makeProvider(
  network: AffiliateNetwork,
  resolve: () => Promise<AffiliateLinkResult>
): AffiliateProvider {
  return {
    network,
    resolveLink: resolve,
  };
}

function validAmazonUrl(query: string) {
  return `https://www.amazon.com.br/s?k=${encodeURIComponent(query)}&tag=test`;
}

function validMlUrl(query: string) {
  const slug = encodeURIComponent(query).replace(/%20/g, "-");
  return `https://lista.mercadolivre.com.br/${slug}?matt_word=test`;
}

describe("AffiliateProviderRegistry", () => {
  it("returns all provider results when every provider succeeds", async () => {
    const registry = new AffiliateProviderRegistry([
      makeProvider("amazon", async () => ({
        network: "amazon",
        url: validAmazonUrl("liquidificador"),
      })),
      makeProvider("mercadolivre", async () => ({
        network: "mercadolivre",
        url: validMlUrl("liquidificador"),
      })),
    ]);

    const result = await registry.resolveAll("liquidificador");

    expect(result.links).toHaveLength(2);
    expect(result.failed).toEqual([]);
    expect(result.links.map(l => l.network).sort()).toEqual([
      "amazon",
      "mercadolivre",
    ]);
  });

  it("returns partial success when one provider throws", async () => {
    const registry = new AffiliateProviderRegistry([
      makeProvider("amazon", async () => {
        throw new Error("amazon down");
      }),
      makeProvider("mercadolivre", async () => ({
        network: "mercadolivre",
        url: validMlUrl("liquidificador"),
      })),
    ]);

    const result = await registry.resolveAll("liquidificador");

    expect(result.links).toHaveLength(1);
    expect(result.links[0]?.network).toBe("mercadolivre");
    expect(result.failed).toEqual(["amazon"]);
  });

  it("marks provider as failed when URL fails domain validation", async () => {
    const registry = new AffiliateProviderRegistry([
      makeProvider("amazon", async () => ({
        network: "amazon",
        url: "https://evil.example.com/?tag=hijack",
      })),
    ]);

    const result = await registry.resolveAll("liquidificador");

    expect(result.links).toHaveLength(0);
    expect(result.failed).toEqual(["amazon"]);
  });

  it("returns empty links when all providers fail", async () => {
    const registry = new AffiliateProviderRegistry([
      makeProvider("amazon", async () => {
        throw new Error("amazon down");
      }),
      makeProvider("mercadolivre", async () => {
        throw new Error("ml down");
      }),
    ]);

    const result = await registry.resolveAll("liquidificador");

    expect(result.links).toEqual([]);
    expect(result.failed.sort()).toEqual(["amazon", "mercadolivre"]);
  });

  it("getProvider returns the provider for a known network", () => {
    const amazon = makeProvider("amazon", async () => ({
      network: "amazon",
      url: validAmazonUrl("x"),
    }));
    const registry = new AffiliateProviderRegistry([amazon]);

    expect(registry.getProvider("amazon")).toBe(amazon);
    expect(registry.getProvider("mercadolivre")).toBeUndefined();
  });
});
