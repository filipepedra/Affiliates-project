import { parseJsonResponse } from "../llm-json";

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
      'Resposta: {"message": "Linha \\\\ \\"escapada\\"."} Fim.'
    );
    expect(result).toEqual({ message: 'Linha \\ "escapada".' });
  });

  it("returns null when JSON is missing", () => {
    const result = parseJsonResponse("Nenhum JSON aqui.");
    expect(result).toBeNull();
  });
});
