const TELLER_AGENT_TOOL_LABELS: Record<string, string> = {
  "tool-get_user_data": "Consultar dados",
  "tool-build_chart": "Gerar gráfico",
  "tool-firecrawl_search": "Buscar na web",
  "tool-firecrawl_scrape": "Buscar na web",
  "tool-firecrawl_extract": "Ler página",
};

export function getTellerAgentToolLabel(type: string): string {
  return TELLER_AGENT_TOOL_LABELS[type] ?? "Ferramenta";
}
