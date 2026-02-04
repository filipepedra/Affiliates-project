/** @jest-environment jsdom */
import { callLLM } from "./llm-caller";

describe("LLM caller (browser)", () => {
  const originalFetch = global.fetch;
  const originalAbortController = global.AbortController;
  const originalHardTimeout = process.env.CATEGORIZATION_HARD_TIMEOUT_MS;

  afterEach(() => {
    global.fetch = originalFetch;
    global.AbortController = originalAbortController;
    if (originalHardTimeout === undefined) {
      delete process.env.CATEGORIZATION_HARD_TIMEOUT_MS;
    } else {
      process.env.CATEGORIZATION_HARD_TIMEOUT_MS = originalHardTimeout;
    }
    jest.clearAllMocks();
    jest.useRealTimers();
  });

  test("uses fetch in browser context", async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, response: "ok" }),
    });
    global.fetch = fetchMock as typeof fetch;
    global.AbortController = class MockAbortController {
      abort = jest.fn();
      signal = {} as AbortSignal;
    } as typeof AbortController;

    const result = await callLLM("prompt");

    expect(result).toBe("ok");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/categorize-transaction",
      expect.objectContaining({
        method: "POST",
      })
    );
  });

  test("throws when fetch responds with error", async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: false,
      status: 500,
      statusText: "Boom",
    });
    global.fetch = fetchMock as typeof fetch;
    global.AbortController = class MockAbortController {
      abort = jest.fn();
      signal = {} as AbortSignal;
    } as typeof AbortController;

    await expect(callLLM("prompt")).rejects.toThrow(
      "API call failed with status 500: Boom"
    );
  });

  test("aborts and times out when fetch hangs", async () => {
    jest.useFakeTimers();
    process.env.CATEGORIZATION_HARD_TIMEOUT_MS = "35000";
    const abortSpy = jest.fn();
    global.fetch = jest.fn(() => new Promise(() => undefined)) as typeof fetch;
    global.AbortController = class MockAbortController {
      abort = abortSpy;
      signal = {} as AbortSignal;
    } as typeof AbortController;

    const promise = callLLM("prompt");
    const expectation = expect(promise).rejects.toThrow(
      "Timeout: LLM took longer than 35s"
    );
    await jest.advanceTimersByTimeAsync(35000);

    await expectation;
    expect(abortSpy).toHaveBeenCalledTimes(1);
  });
});
