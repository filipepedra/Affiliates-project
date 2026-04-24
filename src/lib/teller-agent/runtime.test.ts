/** @jest-environment node */

import {
  isNoPreviousMessagesError,
  recallThreadMessages,
} from "./runtime";

describe("teller-agent runtime helpers", () => {
  it.each([
    [Object.assign(new Error("anything"), { code: "NO_PREVIOUS_MESSAGES" })],
    [Object.assign(new Error("anything"), { status: 404 })],
    [new Error("No previous messages found for this thread")],
    [new Error("Thread abc not found")],
    [new Error("No thread found with id teller-agent:user_123")],
  ])("detects no-previous-messages conditions for %p", error => {
    expect(isNoPreviousMessagesError(error)).toBe(true);
  });

  it("returns false for unmatched errors", () => {
    expect(isNoPreviousMessagesError(new Error("database offline"))).toBe(
      false
    );
    expect(isNoPreviousMessagesError("no previous messages")).toBe(false);
  });

  it("returns an empty list when memory is unavailable", async () => {
    await expect(
      recallThreadMessages({
        memory: null,
        threadId: "thread-1",
        resourceId: "resource-1",
      })
    ).resolves.toEqual([]);
  });

  it("returns an empty list when recall raises a known no-history error", async () => {
    await expect(
      recallThreadMessages({
        memory: {
          recall: jest
            .fn()
            .mockRejectedValue(new Error("No previous messages found")),
        },
        threadId: "thread-1",
        resourceId: "resource-1",
      })
    ).resolves.toEqual([]);
  });

  it("rethrows unmatched recall errors", async () => {
    await expect(
      recallThreadMessages({
        memory: {
          recall: jest.fn().mockRejectedValue(new Error("connection lost")),
        },
        threadId: "thread-1",
        resourceId: "resource-1",
      })
    ).rejects.toThrow("connection lost");
  });
});
