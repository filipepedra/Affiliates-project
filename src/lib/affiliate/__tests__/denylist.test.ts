/** @jest-environment node */

import { checkDenyList } from "../denylist";

describe("checkDenyList", () => {
  it("blocks financeiro queries", () => {
    const queries = [
      "quero um cartão de crédito sem anuidade",
      "preciso de um empréstimo consignado",
      "qual o melhor seguro de vida?",
      "investimento em fundo imobiliário",
      "tesouro direto vale a pena?",
    ];

    for (const query of queries) {
      const result = checkDenyList(query);
      expect(result.blocked).toBe(true);
      expect(result.category).toBe("financeiro");
    }
  });

  it("blocks saude queries", () => {
    const result = checkDenyList("preciso de um remédio para pressão alta");
    expect(result.blocked).toBe(true);
    expect(result.category).toBe("saude");
  });

  it("blocks cripto queries", () => {
    expect(checkDenyList("quero comprar bitcoin").blocked).toBe(true);
    expect(checkDenyList("vale a pena investir em ethereum?").blocked).toBe(
      true
    );
    expect(checkDenyList("nft é um bom investimento?").blocked).toBe(true);
  });

  it("blocks armas queries", () => {
    expect(checkDenyList("comprar arma de fogo").blocked).toBe(true);
    expect(checkDenyList("munição para pistola").blocked).toBe(true);
  });

  it("blocks gambling queries", () => {
    expect(checkDenyList("aposta esportiva online").blocked).toBe(true);
    expect(checkDenyList("jogo do tigrinho").blocked).toBe(true);
    expect(checkDenyList("blaze é confiável?").blocked).toBe(true);
  });

  it("blocks adulto queries", () => {
    expect(checkDenyList("sex shop perto de mim").blocked).toBe(true);
  });

  it("blocks tabaco queries", () => {
    expect(checkDenyList("cigarro eletrônico bom").blocked).toBe(true);
    expect(checkDenyList("vape com nicotina").blocked).toBe(true);
  });

  it("allows ordinary purchase queries", () => {
    const allowedQueries = [
      "liquidificador novo",
      "cadeira ergonômica",
      "livro de finanças pessoais",
      "fone de ouvido bluetooth",
      "café em grão",
      "tênis de corrida",
    ];

    for (const query of allowedQueries) {
      expect(checkDenyList(query).blocked).toBe(false);
    }
  });
});
