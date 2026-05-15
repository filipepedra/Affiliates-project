import { getTellerAgentToolLabel } from "./tool-labels";

describe("getTellerAgentToolLabel", () => {
  it("returns user-friendly Teller Agent tool labels", () => {
    expect(getTellerAgentToolLabel("tool-get_user_data")).toBe(
      "Consultar dados"
    );
    expect(getTellerAgentToolLabel("tool-build_chart")).toBe("Gerar gráfico");
    expect(getTellerAgentToolLabel("tool-firecrawl_search")).toBe(
      "Buscar na web"
    );
    expect(getTellerAgentToolLabel("tool-firecrawl_scrape")).toBe(
      "Buscar na web"
    );
    expect(getTellerAgentToolLabel("tool-firecrawl_extract")).toBe(
      "Ler página"
    );
  });

  it("falls back to the default tool header label for unknown tools", () => {
    expect(getTellerAgentToolLabel("tool-unknown")).toBeUndefined();
  });
});
