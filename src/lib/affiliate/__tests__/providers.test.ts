/** @jest-environment node */

import { AmazonProvider } from "../providers/amazon";
import { MercadoLivreProvider } from "../providers/mercado-livre";

describe("AmazonProvider", () => {
  it("requires a non-empty tag", () => {
    expect(() => new AmazonProvider("")).toThrow();
    expect(() => new AmazonProvider("   ")).toThrow();
  });

  it("builds search URL with encoded query and tag", async () => {
    const provider = new AmazonProvider("teller-20");
    const result = await provider.resolveLink("liquidificador 800w");

    expect(result.network).toBe("amazon");
    expect(result.url).toBe(
      "https://www.amazon.com.br/s?k=liquidificador%20800w&tag=teller-20"
    );
  });

  it("encodes special characters in query", async () => {
    const provider = new AmazonProvider("teller-20");
    const result = await provider.resolveLink("café & chá");

    expect(result.url).toContain("k=caf%C3%A9%20%26%20ch%C3%A1");
    expect(result.url).toContain("tag=teller-20");
  });
});

describe("MercadoLivreProvider", () => {
  it("requires a non-empty tag", () => {
    expect(() => new MercadoLivreProvider("")).toThrow();
    expect(() => new MercadoLivreProvider("   ")).toThrow();
  });

  it("builds search URL with slug-encoded query and matt_word tag", async () => {
    const provider = new MercadoLivreProvider("teller-ml");
    const result = await provider.resolveLink("liquidificador 800w");

    expect(result.network).toBe("mercadolivre");
    expect(result.url).toBe(
      "https://lista.mercadolivre.com.br/liquidificador-800w?matt_word=teller-ml"
    );
  });
});
