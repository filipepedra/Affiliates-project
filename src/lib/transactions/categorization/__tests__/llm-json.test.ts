import {
  parseJsonResponse,
  parseJsonResponseWithDiagnostics,
} from "../llm-json";

describe("parseJsonResponse", () => {
  it("parses plain JSON", () => {
    const result = parseJsonResponse<{ ok: boolean }>('{"ok": true}');
    expect(result).toEqual({ ok: true });
  });

  it("parses fenced JSON", () => {
    const result = parseJsonResponse<{ ok: boolean }>(
      '```json\n{\n  "ok": true\n}\n```'
    );
    expect(result).toEqual({ ok: true });
  });

  it("parses JSON wrapped in text", () => {
    const result = parseJsonResponse<{ value: number }>(
      'Aqui está o resultado: {"value": 42} Obrigado!'
    );
    expect(result).toEqual({ value: 42 });
  });

  it("parses JSON with escaped quotes and backslashes", () => {
    const result = parseJsonResponse<{ message: string }>(
      String.raw`Resposta: {"message": "Linha \\ \"escapada\"."} Fim.`
    );
    expect(result).toEqual({ message: 'Linha \\ "escapada".' });
  });

  it("returns null when JSON is missing", () => {
    const result = parseJsonResponse("Nenhum JSON aqui.");
    expect(result).toBeNull();
  });

  it("normalizes smart quotes and trailing commas", () => {
    const result = parseJsonResponse<{ ok: boolean; items: number[] }>(
      "```json\n{“ok”: true, “items”: [1,2,],}\n```"
    );

    expect(result).toEqual({ ok: true, items: [1, 2] });
  });

  it("escapes newlines inside JSON string values", () => {
    const result = parseJsonResponse<{ note: string }>(
      '{"note":"linha 1\nlinha 2"}'
    );

    expect(result).toEqual({ note: "linha 1\nlinha 2" });
  });

  it("escapes carriage return, tab and other control chars inside JSON strings", () => {
    const result = parseJsonResponse<{ key: string }>('{"key":"a\rb\tc\x01d"}');

    expect(result).toEqual({ key: "a\rb\tc\x01d" });
  });

  it("parses second valid JSON candidate when first candidate is malformed", () => {
    const result = parseJsonResponse<{ ok: boolean }>(
      'primeira tentativa {"ok": true,,} segunda tentativa {"ok": true}'
    );

    expect(result).toEqual({ ok: true });
  });

  it("handles zero-width and BOM artifacts", () => {
    const result = parseJsonResponse<{ ok: boolean }>(
      '\uFEFF\u200B{"ok":true}\u2060'
    );

    expect(result).toEqual({ ok: true });
  });
});

describe("parseJsonResponseWithDiagnostics", () => {
  it("returns candidate and repair diagnostics", () => {
    const result = parseJsonResponseWithDiagnostics<{ ok: boolean }>(
      "```json\n{“ok”: true,}\n```"
    );

    expect(result.parsed).toEqual({ ok: true });
    expect(result.diagnostics.hadCodeFence).toBe(true);
    expect(result.diagnostics.normalizedSmartQuotes).toBe(true);
    expect(result.diagnostics.candidateCount).toBeGreaterThan(0);
    expect(result.diagnostics.parsedWithRepair).toBe(true);
    expect(result.diagnostics.parsedCandidateIndex).toBe(0);
  });

  it("returns null with diagnostics when parsing fails", () => {
    const result = parseJsonResponseWithDiagnostics("not-json");

    expect(result.parsed).toBeNull();
    expect(result.diagnostics.candidateCount).toBe(1);
    expect(result.diagnostics.attempts.length).toBeGreaterThan(0);
    expect(
      result.diagnostics.attempts.every(attempt => attempt.parsed === false)
    ).toBe(true);
  });
});
