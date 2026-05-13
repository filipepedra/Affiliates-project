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

  describe("errors", () => {
    it("keeps accented Portuguese strings stable", () => {
      expect(MOBILE_COPY.errors.bootstrapTitle).toBe(
        "Não foi possível iniciar o app"
      );
      expect(MOBILE_COPY.errors.webviewLoadFailure).toBe(
        "Não foi possível carregar o app. Tente novamente."
      );
      expect(MOBILE_COPY.errors.runtimeMissingConfig).toBe(
        "A configuração do app está incompleta."
      );
      expect(MOBILE_COPY.errors.runtimeInvalidConfig).toBe(
        "A configuração do app está inválida."
      );
      expect(MOBILE_COPY.errors.runtimeLocalhostBlocked).toBe(
        "Esta versão do app não permite URL local. Use um domínio válido."
      );
      expect(MOBILE_COPY.errors.nativeSignInFailed).toBe(
        "Não foi possível concluir o login nativo. Tente novamente."
      );
      expect(MOBILE_COPY.errors.nativeSignInDiagnosticTitle).toBe(
        "Envie este código para investigarmos o erro:"
      );
    });

    it("stores all error strings in NFC normalized form", () => {
      for (const [key, value] of Object.entries(MOBILE_COPY.errors)) {
        expect({ key, value }).toEqual({ key, value: value.normalize("NFC") });
      }
    });
  });
});
