import { getTellerAgentToolLabel } from "./tool-labels";

describe("getTellerAgentToolLabel", () => {
  it("renders Firecrawl tool types as web_search", () => {
    expect(getTellerAgentToolLabel("tool-firecrawl_search")).toBe("web_search");
    expect(getTellerAgentToolLabel("tool-firecrawl_scrape")).toBe("web_search");
    expect(getTellerAgentToolLabel("tool-firecrawl_extract")).toBe(
      "web_search"
    );
  });

  it("does not relabel private-data tools", () => {
    expect(getTellerAgentToolLabel("tool-get_user_data")).toBeUndefined();
  });
});
