import { buildFallbackContent } from "./fallback-template";

function buildFacts(overrides: Record<string, unknown> = {}) {
  return {
    locale: "pt-BR",
    period: {
      label: "13/04 a 19/04",
    },
    snapshot: {
      metrics: [],
      breakdowns: [],
    },
    candidate: {
      theme: "cashflow",
      contentBrief: {
        headlineAngle: "weekly_digest_insufficient_signal",
        keyFacts: [],
        suggestedHighlights: [],
      },
    },
    ...overrides,
  } as never;
}

describe("buildFallbackContent", () => {
  it("renders an explicit no-movement message for insufficient signal weeks", () => {
    const content = buildFallbackContent({
      facts: buildFacts(),
    });

    expect(content.title).toBe("Sem movimentações nesta semana");
    expect(content.summary).toBe(
      "Não houve movimentações nas suas contas em 13/04 a 19/04."
    );
    expect(content.highlights[0]?.text).toBe(
      "Não houve movimentações nas suas contas neste período."
    );
  });
});
