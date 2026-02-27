/** @jest-environment node */
import { callLLM } from "./llm-caller";

const mockGenerateGeminiText = jest.fn();

jest.mock("@/lib/ai/gemini-client", () => ({
  generateGeminiText: (...args: unknown[]) => mockGenerateGeminiText(...args),
}));

type StructuredErrorShape = Error & {
  structuredFailureCode?: string;
  structuredFailureDetails?: Record<string, unknown>;
  retryable?: boolean;
};

describe("LLM caller", () => {
  const originalHardTimeout = process.env.CATEGORIZATION_HARD_TIMEOUT_MS;
  const originalStructuredTotalTimeout =
    process.env.CATEGORIZATION_STRUCTURED_TOTAL_TIMEOUT_MS;
  const originalStructuredRetries =
    process.env.CATEGORIZATION_STRUCTURED_PARSE_RETRIES;

  afterEach(() => {
    mockGenerateGeminiText.mockReset();
    if (originalHardTimeout === undefined) {
      delete process.env.CATEGORIZATION_HARD_TIMEOUT_MS;
    } else {
      process.env.CATEGORIZATION_HARD_TIMEOUT_MS = originalHardTimeout;
    }
    if (originalStructuredTotalTimeout === undefined) {
      delete process.env.CATEGORIZATION_STRUCTURED_TOTAL_TIMEOUT_MS;
    } else {
      process.env.CATEGORIZATION_STRUCTURED_TOTAL_TIMEOUT_MS =
        originalStructuredTotalTimeout;
    }
    if (originalStructuredRetries === undefined) {
      delete process.env.CATEGORIZATION_STRUCTURED_PARSE_RETRIES;
    } else {
      process.env.CATEGORIZATION_STRUCTURED_PARSE_RETRIES =
        originalStructuredRetries;
    }
    jest.useRealTimers();
  });

  test("uses Gemini API for plain text calls", async () => {
    mockGenerateGeminiText.mockResolvedValue("ok");

    const result = await callLLM("prompt");

    expect(result).toBe("ok");
    expect(mockGenerateGeminiText).toHaveBeenCalledTimes(1);
    expect(mockGenerateGeminiText).toHaveBeenCalledWith("prompt", {
      schema: undefined,
    });
  });

  test("passes schema when a schema name is provided", async () => {
    const payload = {
      categoryName: "X",
      confidence: 0.72,
      reasons: ["match"],
    };
    mockGenerateGeminiText.mockResolvedValue(JSON.stringify(payload));

    const result = await callLLM("prompt", {
      schemaName: "classificationResult",
    });

    expect(mockGenerateGeminiText).toHaveBeenCalledTimes(1);
    const [, options] = mockGenerateGeminiText.mock.calls[0];
    expect(options).toEqual(
      expect.objectContaining({
        schema: expect.any(Object),
      })
    );
    expect(result).toBe(JSON.stringify(payload));
  });

  test("returns canonical JSON string on structured success", async () => {
    mockGenerateGeminiText.mockResolvedValue(
      '{\n  "categoryName": "Compras",\n  "confidence": 0.8,\n  "reasons": ["ok"]\n}'
    );

    const result = await callLLM("prompt", {
      schemaName: "classificationResult",
    });

    expect(result).toBe(
      '{"categoryName":"Compras","confidence":0.8,"reasons":["ok"]}'
    );
  });

  test("throws invalid_json structured code when response is not valid JSON", async () => {
    mockGenerateGeminiText.mockResolvedValue("not-json");

    try {
      await callLLM("prompt", { schemaName: "classificationResult" });
      throw new Error("expected throw");
    } catch (error) {
      const structuredError = error as StructuredErrorShape;
      expect(structuredError.message).toContain(
        "Gemini response is not valid JSON"
      );
      expect(structuredError.structuredFailureCode).toBe("invalid_json");
      expect(structuredError.retryable).toBe(true);
    }
  });

  test("retries once when structured response is invalid JSON", async () => {
    const payload = {
      categoryName: "Compras",
      confidence: 0.8,
      reasons: ["ok"],
    };
    mockGenerateGeminiText
      .mockResolvedValueOnce("not-json")
      .mockResolvedValueOnce(JSON.stringify(payload));

    const result = await callLLM("prompt", {
      schemaName: "classificationResult",
    });

    expect(result).toBe(JSON.stringify(payload));
    expect(mockGenerateGeminiText).toHaveBeenCalledTimes(2);
    expect(mockGenerateGeminiText.mock.calls[1]?.[0]).toContain(
      "[Structured output correction]"
    );
  });

  test("changes retry strategy for repeated invalid fingerprint", async () => {
    process.env.CATEGORIZATION_STRUCTURED_PARSE_RETRIES = "2";
    mockGenerateGeminiText
      .mockResolvedValueOnce("not-json")
      .mockResolvedValueOnce("not-json")
      .mockResolvedValueOnce(
        JSON.stringify({
          categoryName: "Compras",
          confidence: 0.8,
          reasons: ["ok"],
        })
      );

    await callLLM("prompt", { schemaName: "classificationResult" });

    expect(mockGenerateGeminiText).toHaveBeenCalledTimes(3);
    expect(String(mockGenerateGeminiText.mock.calls[2]?.[0])).toContain(
      "repetiu o mesmo formato inválido"
    );
  });

  test("throws schema_invalid code when response fails schema validation", async () => {
    mockGenerateGeminiText.mockResolvedValue(
      JSON.stringify({ categoryName: "X" })
    );

    try {
      await callLLM("prompt", { schemaName: "classificationResult" });
      throw new Error("expected throw");
    } catch (error) {
      const structuredError = error as StructuredErrorShape;
      expect(structuredError.message).toContain(
        "Gemini response failed schema validation"
      );
      expect(structuredError.structuredFailureCode).toBe("schema_invalid");
      expect(structuredError.retryable).toBe(false);
    }
  });

  test("does not retry when structured response fails schema validation", async () => {
    process.env.CATEGORIZATION_STRUCTURED_PARSE_RETRIES = "2";
    mockGenerateGeminiText.mockResolvedValue(
      JSON.stringify({ categoryName: "X" })
    );

    await expect(
      callLLM("prompt", { schemaName: "classificationResult" })
    ).rejects.toMatchObject({
      structuredFailureCode: "schema_invalid",
      retryable: false,
    });
    expect(mockGenerateGeminiText).toHaveBeenCalledTimes(1);
  });

  test("maps provider errors to provider_error structured code", async () => {
    mockGenerateGeminiText.mockRejectedValue(new Error("status 503"));

    try {
      await callLLM("prompt", { schemaName: "classificationResult" });
      throw new Error("expected throw");
    } catch (error) {
      const structuredError = error as StructuredErrorShape;
      expect(structuredError.structuredFailureCode).toBe("provider_error");
      expect(structuredError.retryable).toBe(true);
    }
  });

  test("times out when Gemini response exceeds the limit", async () => {
    jest.useFakeTimers();
    process.env.CATEGORIZATION_HARD_TIMEOUT_MS = "35000";
    mockGenerateGeminiText.mockImplementation(
      () => new Promise(() => undefined)
    );

    const promise = callLLM("prompt");
    const expectation = expect(promise).rejects.toThrow(
      "Timeout: LLM took longer than 35s"
    );
    await jest.advanceTimersByTimeAsync(35000);

    await expectation;
    expect(mockGenerateGeminiText).toHaveBeenCalledTimes(1);
  });

  test("times out while retry call is in progress", async () => {
    jest.useFakeTimers();
    process.env.CATEGORIZATION_HARD_TIMEOUT_MS = "35000";

    mockGenerateGeminiText
      .mockResolvedValueOnce("not-json")
      .mockImplementationOnce(() => new Promise(() => undefined));

    const promise = callLLM("prompt", {
      schemaName: "classificationResult",
    });
    const expectation = expect(promise).rejects.toThrow(
      "Timeout: LLM took longer than 35s"
    );
    await jest.advanceTimersByTimeAsync(35000);

    await expectation;
    expect(mockGenerateGeminiText).toHaveBeenCalledTimes(2);
  });

  test("applies structured total timeout across retry attempts", async () => {
    jest.useFakeTimers();
    process.env.CATEGORIZATION_HARD_TIMEOUT_MS = "35000";
    process.env.CATEGORIZATION_STRUCTURED_TOTAL_TIMEOUT_MS = "1000";
    process.env.CATEGORIZATION_STRUCTURED_PARSE_RETRIES = "1";

    mockGenerateGeminiText
      .mockResolvedValueOnce("not-json")
      .mockImplementationOnce(() => new Promise(() => undefined));

    const promise = callLLM("prompt", {
      schemaName: "classificationResult",
    });
    const expectation = expect(promise).rejects.toThrow(
      "Timeout: LLM took longer than 1s"
    );
    await jest.advanceTimersByTimeAsync(1000);

    await expectation;
    expect(mockGenerateGeminiText).toHaveBeenCalledTimes(2);
  });

  test("throws empty_response structured code for blank structured output", async () => {
    mockGenerateGeminiText.mockResolvedValue("   ");

    try {
      await callLLM("prompt", { schemaName: "classificationResult" });
      throw new Error("expected throw");
    } catch (error) {
      const structuredError = error as StructuredErrorShape;
      expect(structuredError.structuredFailureCode).toBe("empty_response");
      expect(structuredError.retryable).toBe(true);
    }
  });
});
