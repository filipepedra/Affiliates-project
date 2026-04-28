const FIRECRAWL_TOOL_TYPES = new Set([
  "tool-firecrawl_search",
  "tool-firecrawl_scrape",
  "tool-firecrawl_extract",
  "tool-firecrawl_agent",
  "tool-firecrawl_agent_status",
]);

export function getTellerAgentToolLabel(type: string) {
  if (FIRECRAWL_TOOL_TYPES.has(type)) {
    return "web_search";
  }

  return undefined;
}

export const __private__ = {
  FIRECRAWL_TOOL_TYPES,
};
