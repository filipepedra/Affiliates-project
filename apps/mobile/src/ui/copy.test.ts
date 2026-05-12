import { MOBILE_COPY } from "./copy";

describe("MOBILE_COPY", () => {
  it("uses the current Teller auth value proposition", () => {
    expect(MOBILE_COPY.states.signInTitle).toBe(
      "O único agente de IA que cuida das suas finanças por você"
    );
    expect(MOBILE_COPY.states.signInSubtitle).toBe(
      "Organize seu dinheiro de um jeito simples e natural — sem planilhas, sem esforço e com resultado de verdade."
    );
  });
});
