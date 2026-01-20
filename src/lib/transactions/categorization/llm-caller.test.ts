/** @jest-environment node */
import { callLLM } from "./llm-caller";

const mockStructuredInvoke = jest.fn();
const mockLangchainModel = {
  invoke: jest.fn(),
};
const mockLangchainModelStructured = {
  invoke: jest.fn(),
  withStructuredOutput: jest.fn(() => ({
    invoke: mockStructuredInvoke,
  })),
};

jest.mock("@/lib/ai/langchain-gemini", () => ({
  langchainModel: mockLangchainModel,
  langchainModelStructured: mockLangchainModelStructured,
}));

describe("LLM caller", () => {
  afterEach(() => {
    mockLangchainModel.invoke.mockReset();
    mockLangchainModelStructured.invoke.mockReset();
    mockLangchainModelStructured.withStructuredOutput.mockClear();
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
      "Timeout: LLM levou mais de 20s"
    );
    expect(mockLangchainModel.invoke).toHaveBeenCalledTimes(1);
  });

  test("uses structured output when a schema name is provided", async () => {
    mockStructuredInvoke.mockResolvedValue({ categoryName: "X" });

    const result = await callLLM("prompt", {
      schemaName: "classificationResult",
    });

    expect(mockLangchainModelStructured.withStructuredOutput).toHaveBeenCalledTimes(
      1
    );
    expect(mockLangchainModelStructured.withStructuredOutput).toHaveBeenCalledWith(
      expect.anything(),
      {
        name: "classificationResult",
        method: "functionCalling",
      }
    );
    expect(mockStructuredInvoke).toHaveBeenCalledTimes(1);
    expect(result).toBe(JSON.stringify({ categoryName: "X" }));
  });

  test("falls back to plain invoke when structured call times out", async () => {
    const timeoutError = new Error("timeout");
    timeoutError.name = "LLMTimeoutError";
    mockStructuredInvoke.mockRejectedValue(timeoutError);
    mockLangchainModel.invoke.mockResolvedValue({ content: "ok" });

    const result = await callLLM("prompt", {
      schemaName: "classificationResult",
    });

    expect(mockLangchainModelStructured.withStructuredOutput).toHaveBeenCalledTimes(
      1
    );
    expect(mockStructuredInvoke).toHaveBeenCalledTimes(1);
    expect(mockLangchainModel.invoke).toHaveBeenCalledTimes(1);
    expect(result).toBe("ok");
  });
});
