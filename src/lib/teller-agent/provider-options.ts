export const TELLER_AGENT_PROVIDER_OPTIONS = {
  anthropic: {
    thinking: { type: "adaptive" },
    effort: "high",
  },
};

export const TELLER_AGENT_BOOTSTRAP_PROVIDER_OPTIONS = {
  anthropic: {
    // Mastra defaults temperature to 0 when it is omitted. Claude Opus 4.7
    // rejects temperature unless thinking is enabled, so keep adaptive thinking
    // with low effort for bootstrap greetings.
    thinking: { type: "adaptive" },
    effort: "low",
  },
};
