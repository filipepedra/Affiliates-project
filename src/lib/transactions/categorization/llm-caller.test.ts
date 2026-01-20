/** @jest-environment node */
import { callLLM } from "./llm-caller";

const mockGenerateGeminiText = jest.fn();

jest.mock("@/lib/ai/gemini-client", () => ({
  generateGeminiText: (...args: unknown[]) => mockGenerateGeminiText(...args),
}));

describe("LLM caller", () => {
  afterEach(() => {
    mockGenerateGeminiText.mockReset();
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
    mockGenerateGeminiText.mockResolvedValue('{\"categoryName\":\"X\"}');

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
    expect(result).toBe('{\"categoryName\":\"X\"}');
  });

  test("times out when Gemini response exceeds the limit", async () => {
    jest.useFakeTimers();
    mockGenerateGeminiText.mockImplementation(
      () => new Promise(() => undefined)
    );

    const promise = callLLM("prompt");
    const expectation = expect(promise).rejects.toThrow(
      "Timeout: LLM levou mais de 20s"
    );
    await jest.advanceTimersByTimeAsync(20000);

    await expectation;
    expect(mockGenerateGeminiText).toHaveBeenCalledTimes(1);

    jest.useRealTimers();
  });
});
