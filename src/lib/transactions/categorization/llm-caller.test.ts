/** @jest-environment node */
import { callLLM } from "./llm-caller";

const mockLangchainModel = {
  invoke: jest.fn(),
};

jest.mock("@/lib/ai/langchain-gemini", () => ({
  langchainModel: mockLangchainModel,
}));

describe("LLM caller", () => {
  afterEach(() => {
    mockLangchainModel.invoke.mockReset();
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
      "Timeout: LLM levou mais de 15s"
    );
    expect(mockLangchainModel.invoke).toHaveBeenCalledTimes(1);
  });
});
