/** @jest-environment node */

import {
  appendAffiliateSubId,
  buildInternalRedirectUrl,
  parseAffiliateNetwork,
} from "../redirect-url";

describe("buildInternalRedirectUrl", () => {
  it("builds /r/{linkId}?net={network} relative URLs", () => {
    expect(buildInternalRedirectUrl("abc-123", "amazon")).toBe(
      "/r/abc-123?net=amazon"
    );
    expect(buildInternalRedirectUrl("xyz", "mercadolivre")).toBe(
      "/r/xyz?net=mercadolivre"
    );
  });

  it("encodes special characters in linkId", () => {
    expect(buildInternalRedirectUrl("a/b", "amazon")).toBe(
      "/r/a%2Fb?net=amazon"
    );
  });
});

describe("appendAffiliateSubId", () => {
  it("appends ascsubtag for amazon URLs", () => {
    const base = "https://www.amazon.com.br/s?k=liquidificador&tag=teller-20";
    const result = appendAffiliateSubId("amazon", base, "link-uuid-123");

    expect(result).toContain("ascsubtag=link-uuid-123");
    expect(result).toContain("tag=teller-20");
    expect(result).toContain("k=liquidificador");
  });

  it("appends matt_word for mercadolivre URLs", () => {
    const base = "https://lista.mercadolivre.com.br/cadeira?matt_word=teller";
    const result = appendAffiliateSubId(
      "mercadolivre",
      base,
      "link-uuid-456"
    );

    expect(result).toContain("matt_word=link-uuid-456");
  });

  it("overrides existing SubID rather than duplicating", () => {
    const base =
      "https://www.amazon.com.br/s?k=x&tag=teller-20&ascsubtag=stale";
    const result = appendAffiliateSubId("amazon", base, "fresh");

    expect(result).toContain("ascsubtag=fresh");
    expect(result).not.toContain("ascsubtag=stale");
  });
});

describe("parseAffiliateNetwork", () => {
  it("returns the canonical value for known networks", () => {
    expect(parseAffiliateNetwork("amazon")).toBe("amazon");
    expect(parseAffiliateNetwork("mercadolivre")).toBe("mercadolivre");
  });

  it("returns null for unknown or empty values", () => {
    expect(parseAffiliateNetwork(null)).toBeNull();
    expect(parseAffiliateNetwork("")).toBeNull();
    expect(parseAffiliateNetwork("magalu")).toBeNull();
    expect(parseAffiliateNetwork("AMAZON")).toBeNull();
  });
});
