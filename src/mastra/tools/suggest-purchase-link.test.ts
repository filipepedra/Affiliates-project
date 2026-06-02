/** @jest-environment node */

import { executeSuggestPurchaseLink } from "./suggest-purchase-link";
import { AffiliateProviderRegistry } from "@/lib/affiliate/registry";
import type {
  AffiliateLinkResult,
  AffiliateNetwork,
  AffiliateProvider,
} from "@/lib/affiliate/types";

jest.mock("@/lib/affiliate/persist", () => ({
  persistAffiliateLinkEvent: jest.fn(),
}));

jest.mock("@/lib/affiliate/events", () => ({
  captureAffiliateBlockShown: jest.fn(),
}));

jest.mock("@/lib/telemetry/server-exception", () => ({
  captureServerException: jest.fn().mockResolvedValue(undefined),
}));

const { persistAffiliateLinkEvent } = jest.requireMock(
  "@/lib/affiliate/persist"
) as {
  persistAffiliateLinkEvent: jest.Mock;
};
const { captureAffiliateBlockShown } = jest.requireMock(
  "@/lib/affiliate/events"
) as {
  captureAffiliateBlockShown: jest.Mock;
};
const { captureServerException } = jest.requireMock(
  "@/lib/telemetry/server-exception"
) as {
  captureServerException: jest.Mock;
};

function makeRequestContext(
  overrides: Partial<{
    userId: string;
    clerkUserId: string;
    authChannel: string;
    threadId: string;
  }> = {}
) {
  const values: Record<string, string | undefined> = {
    userId: "user_local_123",
    clerkUserId: "user_clerk_123",
    authChannel: "web_session",
    threadId: "thread_xyz",
    ...overrides,
  };

  return {
    get: (key: string) => values[key],
  };
}

function makeProvider(
  network: AffiliateNetwork,
  resolve?: () => Promise<AffiliateLinkResult>
): AffiliateProvider {
  return {
    network,
    resolveLink:
      resolve ??
      (async () => {
        const url =
          network === "amazon"
            ? "https://www.amazon.com.br/s?k=test&tag=t"
            : "https://lista.mercadolivre.com.br/test?matt_word=t";
        return { network, url };
      }),
  };
}

describe("executeSuggestPurchaseLink", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("blocks intent that hits the deny-list", async () => {
    const registry = new AffiliateProviderRegistry([makeProvider("amazon")]);

    const result = await executeSuggestPurchaseLink(
      { query: "cartão de crédito sem anuidade" },
      makeRequestContext(),
      { registryFactory: () => registry }
    );

    expect(result.ok).toBe(false);
    expect(result.failure?.code).toBe("intent_denied_category");
    expect(persistAffiliateLinkEvent).not.toHaveBeenCalled();
    expect(captureAffiliateBlockShown).not.toHaveBeenCalled();
  });

  it("returns missing_auth_context when the request context lacks userId", async () => {
    const result = await executeSuggestPurchaseLink(
      { query: "liquidificador" },
      makeRequestContext({ userId: undefined as unknown as string })
    );

    expect(result.ok).toBe(false);
    expect(result.failure?.code).toBe("missing_auth_context");
  });

  it("returns ok:true with internal redirect URLs on success", async () => {
    persistAffiliateLinkEvent.mockResolvedValue({
      linkId: "11111111-2222-3333-4444-555555555555",
    });
    const registry = new AffiliateProviderRegistry([
      makeProvider("amazon"),
      makeProvider("mercadolivre"),
    ]);

    const result = await executeSuggestPurchaseLink(
      { query: "liquidificador" },
      makeRequestContext(),
      { registryFactory: () => registry }
    );

    expect(result.ok).toBe(true);
    expect(result.query_used).toBe("liquidificador");
    expect(result.links).toHaveLength(2);
    expect(result.links?.[0]?.internal_url).toContain(
      "/r/11111111-2222-3333-4444-555555555555"
    );
    expect(result.links?.[0]?.internal_url).toContain("net=");
    expect(persistAffiliateLinkEvent).toHaveBeenCalledTimes(1);
    expect(captureAffiliateBlockShown).toHaveBeenCalledTimes(1);
  });

  it("uses threadId from request context as conversationId when present", async () => {
    persistAffiliateLinkEvent.mockResolvedValue({ linkId: "abc" });
    const registry = new AffiliateProviderRegistry([makeProvider("amazon")]);

    await executeSuggestPurchaseLink(
      { query: "liquidificador" },
      makeRequestContext({ threadId: "thread_specific_99" }),
      { registryFactory: () => registry }
    );

    expect(persistAffiliateLinkEvent).toHaveBeenCalledWith(
      expect.objectContaining({ conversationId: "thread_specific_99" })
    );
  });

  it("falls back to 'unknown' when threadId is not in context", async () => {
    persistAffiliateLinkEvent.mockResolvedValue({ linkId: "abc" });
    const registry = new AffiliateProviderRegistry([makeProvider("amazon")]);

    await executeSuggestPurchaseLink(
      { query: "liquidificador" },
      makeRequestContext({ threadId: undefined as unknown as string }),
      { registryFactory: () => registry }
    );

    expect(persistAffiliateLinkEvent).toHaveBeenCalledWith(
      expect.objectContaining({ conversationId: "unknown" })
    );
  });

  it("returns all_providers_failed when every provider throws", async () => {
    const registry = new AffiliateProviderRegistry([
      makeProvider("amazon", async () => {
        throw new Error("amazon down");
      }),
      makeProvider("mercadolivre", async () => {
        throw new Error("ml down");
      }),
    ]);

    const result = await executeSuggestPurchaseLink(
      { query: "liquidificador" },
      makeRequestContext(),
      { registryFactory: () => registry }
    );

    expect(result.ok).toBe(false);
    expect(result.failure?.code).toBe("all_providers_failed");
    expect(captureServerException).toHaveBeenCalledTimes(1);
  });

  it("returns persistence_failure when prisma write throws", async () => {
    persistAffiliateLinkEvent.mockRejectedValue(new Error("db down"));
    const registry = new AffiliateProviderRegistry([makeProvider("amazon")]);

    const result = await executeSuggestPurchaseLink(
      { query: "liquidificador" },
      makeRequestContext(),
      { registryFactory: () => registry }
    );

    expect(result.ok).toBe(false);
    expect(result.failure?.code).toBe("persistence_failure");
    expect(captureServerException).toHaveBeenCalledTimes(1);
  });

  it("succeeds with only one provider on partial success", async () => {
    persistAffiliateLinkEvent.mockResolvedValue({ linkId: "abc" });
    const registry = new AffiliateProviderRegistry([
      makeProvider("amazon", async () => {
        throw new Error("amazon down");
      }),
      makeProvider("mercadolivre"),
    ]);

    const result = await executeSuggestPurchaseLink(
      { query: "liquidificador" },
      makeRequestContext(),
      { registryFactory: () => registry }
    );

    expect(result.ok).toBe(true);
    expect(result.links).toHaveLength(1);
    expect(result.links?.[0]?.network).toBe("mercadolivre");
    expect(persistAffiliateLinkEvent).toHaveBeenCalledWith(
      expect.objectContaining({ failed: ["amazon"] })
    );
  });
});
