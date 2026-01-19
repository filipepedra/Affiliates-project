/** @jest-environment node */
import { callLLM } from "./llm-caller";

const mockStructuredInvoke = jest.fn();
const mockLangchainModel = {
  invoke: jest.fn(),
  withStructuredOutput: jest.fn(() => ({
    invoke: mockStructuredInvoke,
  })),
};

jest.mock("@/lib/ai/langchain-gemini", () => ({
  langchainModel: mockLangchainModel,
}));

describe("LLM caller", () => {
  afterEach(() => {
    mockLangchainModel.invoke.mockReset();
    mockLangchainModel.withStructuredOutput.mockClear();
    mockStructuredInvoke.mockReset();
  });

  test("falls back to signal-less invoke when signal is unsupported", async () => {
    mockLangchainModel.invoke
      .mockRejectedValueOnce(new TypeError("signal not supported"))
      .mockResolvedValueOnce({ content: "ok" });

    const result = await callLLM("prompt");

    expect(result).toBe("ok");
    expect(mockLangchainModel.invoke).toHaveBeenCalledTimes(2);
    expect(mockLangchainModel.invoke.mock.calls[0][1]).toHaveProperty("signal");
    expect(mockLangchainModel.invoke.mock.calls[1][1]).toBeUndefined();
  });

  test("propagates abort errors as timeout messages", async () => {
    const abortError = new Error("aborted");
    abortError.name = "AbortError";
    mockLangchainModel.invoke.mockRejectedValue(abortError);

    await expect(callLLM("prompt")).rejects.toThrow(
      "Timeout: LLM levou mais de 12s"
    );
    expect(mockLangchainModel.invoke).toHaveBeenCalledTimes(1);
  });

  test("uses structured output when a schema name is provided", async () => {
    mockStructuredInvoke.mockResolvedValue({ categoryName: "X" });

    const result = await callLLM("prompt", {
      schemaName: "classificationResult",
    });

    expect(mockLangchainModel.withStructuredOutput).toHaveBeenCalledTimes(1);
    expect(mockStructuredInvoke).toHaveBeenCalledTimes(1);
    expect(result).toBe(JSON.stringify({ categoryName: "X" }));
  });
});
