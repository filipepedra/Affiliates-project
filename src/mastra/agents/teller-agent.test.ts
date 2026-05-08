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

import { buildTellerAgentInstructions, tellerAgent } from "./teller-agent";
import { FIRECRAWL_TOOL_NAMES } from "../tools/web-search";

describe("tellerAgent", () => {
  it("wires private get_user_data separately from public Firecrawl tools", async () => {
    const tools = await tellerAgent.listTools();

    expect(Object.keys(tools).sort()).toEqual(
      ["get_user_data", ...FIRECRAWL_TOOL_NAMES].sort()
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

  it("instructs private financial analysis to mirror /analysis", () => {
    const prompt = buildTellerAgentInstructions("web_session");

    expect(prompt).toContain("/analysis");
    expect(prompt).toContain("isBillPayment");
    expect(prompt).toContain("isInvestment");
    expect(prompt).toContain("sameHolder");
    expect(prompt).toContain("monthStartDay");
    expect(prompt).toContain("TransactionSplit");
    expect(prompt).toContain("SplitSettlement");
    expect(prompt).toContain("Ajuste splits por padrao");
    expect(prompt).toContain("mesmo quando o usuario nao mencionar divisoes");
    expect(prompt).toContain(
      "Nao diga que usou paridade com /analysis se deixou splits de fora"
    );
    expect(prompt).toContain("DEBITO");
    expect(prompt).toContain("CREDITO");
    expect(prompt).toContain(
      '"UnifiedTransactions"."userId" <> {{current_user_id}}'
    );
    expect(prompt).toContain("SplitGroupMember");
    expect(prompt).toContain('"SplitGroupMember"."status" = \'ACTIVE\'');
    expect(prompt).toContain("ABS(COALESCE");
    expect(prompt).toContain('"brazilianAmount", "amount"');
    expect(prompt).toContain("Nao prefira \"amountAbs\" quando \"brazilianAmount\" existir");
    expect(prompt).toContain("getCustomMonthPeriods");
    expect(prompt).toContain("America/Sao_Paulo");
    expect(prompt).toContain("2026-04-03T03:00:00Z");
    expect(prompt).toContain("period_start_utc");
    expect(prompt).toContain('"transactionDate" >= period_start_utc');
    expect(prompt).toContain('"transactionDate" < next_period_start_utc');
    expect(prompt).toContain("Nao use limites DATE sem timezone");
    expect(prompt).toContain("Nao use \"transactionDate\" <= period_end");
    expect(prompt).toContain("Nao agrupe meses personalizados apenas com date_trunc");
    expect(prompt).toContain(
      "base_user_transactions - total_of_user_paid_split_transactions + user_share_of_user_paid_split_transactions + user_share_of_other_paid_split_transactions"
    );
    expect(prompt).toContain(
      "Nao implemente paridade de splits apenas com um LEFT JOIN sobre as transacoes base do usuario"
    );
  });
});
