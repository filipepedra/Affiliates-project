/** @jest-environment node */

jest.mock("@/lib/telemetry/server-exception", () => ({
  captureServerException: jest.fn(),
}));

jest.mock("@mastra/core/agent", () => ({
  Agent: class Agent {
    private tools: Record<string, unknown>;

    constructor({ tools }: { tools: Record<string, unknown> }) {
      this.tools = tools;
    }

    listTools() {
      return this.tools;
    }
  },
}));

jest.mock("@mastra/memory", () => ({
  Memory: class Memory {},
}));

import {
  buildTellerAgentInstructionMessages,
  buildTellerAgentInstructions,
  tellerAgent,
} from "./teller-agent";
import { FIRECRAWL_TOOL_NAMES } from "../tools/web-search";

describe("tellerAgent", () => {
  it("wires private get_user_data separately from public Firecrawl tools", async () => {
    const tools = await tellerAgent.listTools();

    expect(Object.keys(tools).sort()).toEqual(
      ["get_user_data", "build_chart", ...FIRECRAWL_TOOL_NAMES].sort()
    );
  });

  it("instructs public web research separately from private get_user_data", () => {
    const prompt = buildTellerAgentInstructions("web_session");

    expect(prompt).toContain(
      "resposta factual privada, autenticada ou baseada no banco do usuario, use somente a ferramenta get_user_data"
    );
    expect(prompt).toContain(
      "Para fatos publicos, atuais ou externos a Teller"
    );
    expect(prompt).toContain(
      "como taxa Selic, cambio, noticias pontuais ou uma fonte oficial especifica, use firecrawl_search primeiro"
    );
    expect(prompt).toContain(
      "Para pesquisas amplas, complexas ou de multiplas fontes, combine firecrawl_search, firecrawl_scrape e firecrawl_extract"
    );
    expect(prompt).toContain(
      "Uma falha anterior de Firecrawl no historico nao prova"
    );
    expect(prompt).toContain(
      "Nunca use Firecrawl para consultar dados financeiros privados"
    );
    expect(prompt).toContain(
      "Toda afirmacao apoiada por Firecrawl deve trazer links inline"
    );
  });

  it("builds cacheable static instructions plus dynamic request context", () => {
    const messages = buildTellerAgentInstructionMessages("web_session");

    expect(messages).toHaveLength(2);
    expect(messages[0]).toMatchObject({
      role: "system",
      providerOptions: {
        anthropic: { cacheControl: { type: "ephemeral" } },
      },
    });
    expect(messages[1]).toEqual({
      role: "system",
      content: "Contexto da requisicao:\n- authChannel: web_session",
    });
    expect(messages).toMatchSnapshot();
  });
});
