/** @jest-environment node */
import { callLLM } from "./llm-caller";

const mockGenerateGeminiText = jest.fn();

jest.mock("@/lib/ai/gemini-client", () => ({
  generateGeminiText: (...args: unknown[]) => mockGenerateGeminiText(...args),
}));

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

  test("throws when response is not valid JSON with schema", async () => {
    mockGenerateGeminiText.mockResolvedValue("not-json");

    await expect(
      callLLM("prompt", { schemaName: "classificationResult" })
    ).rejects.toThrow("Gemini response is not valid JSON");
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
  });

  test("throws when response fails schema validation", async () => {
    mockGenerateGeminiText.mockResolvedValue(
      JSON.stringify({ categoryName: "X" })
    );

    await expect(
      callLLM("prompt", { schemaName: "classificationResult" })
    ).rejects.toThrow("Gemini response failed schema validation");
  });

  test("retries once when structured response fails schema validation", async () => {
    const invalidPayload = { categoryName: "X" };
    const validPayload = {
      categoryName: "Compras",
      confidence: 0.8,
      reasons: ["ok"],
    };

    mockGenerateGeminiText
      .mockResolvedValueOnce(JSON.stringify(invalidPayload))
      .mockResolvedValueOnce(JSON.stringify(validPayload));

    const result = await callLLM("prompt", {
      schemaName: "classificationResult",
    });

    expect(result).toBe(JSON.stringify(validPayload));
    expect(mockGenerateGeminiText).toHaveBeenCalledTimes(2);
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

    const validButInvalidForSchema = JSON.stringify({
      categoryName: "OnlyOne",
    });
    mockGenerateGeminiText
      .mockResolvedValueOnce(validButInvalidForSchema)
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
});
