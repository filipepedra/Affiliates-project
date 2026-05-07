export const TELLER_AGENT_PROVIDER_OPTIONS = {
  anthropic: {
    thinking: { type: "adaptive" },
    effort: "high",
  },
};

export const TELLER_AGENT_BOOTSTRAP_PROVIDER_OPTIONS = {
  anthropic: {
    thinking: { type: "disabled" },
    effort: "low",
  },
};
