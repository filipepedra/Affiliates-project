/** @jest-environment node */

import { isMeRateLimited } from "../rate-limit-state";

describe("isMeRateLimited", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("returns false for the first request", () => {
    expect(isMeRateLimited("user_a")).toBe(false);
  });

  it("allows up to MAX_REQUESTS (10) requests within the window", () => {
    const id = "user_limit_test";
    for (let i = 0; i < 10; i += 1) {
      expect(isMeRateLimited(id)).toBe(false);
    }
  });

  it("returns true on the 11th request within the same window", () => {
    const id = "user_over_limit";
    for (let i = 0; i < 10; i += 1) {
      isMeRateLimited(id);
    }
    expect(isMeRateLimited(id)).toBe(true);
  });

  it("resets after the window expires", () => {
    const id = "user_window_reset";
    for (let i = 0; i < 10; i += 1) {
      isMeRateLimited(id);
    }
    expect(isMeRateLimited(id)).toBe(true);

    // Advance past the 60s window
    jest.advanceTimersByTime(61_000);

    expect(isMeRateLimited(id)).toBe(false);
  });

  it("does not count requests outside the sliding window", () => {
    const id = "user_sliding";
    // Make 5 requests
    for (let i = 0; i < 5; i += 1) {
      isMeRateLimited(id);
    }
    // Advance past window — old timestamps expire
    jest.advanceTimersByTime(61_000);
    // Make 5 more — should all pass
    for (let i = 0; i < 5; i += 1) {
      expect(isMeRateLimited(id)).toBe(false);
    }
  });

  it("tracks different clerkIds independently", () => {
    const a = "user_independent_a";
    const b = "user_independent_b";
    for (let i = 0; i < 10; i += 1) {
      isMeRateLimited(a);
    }
    // a is rate-limited, b should not be
    expect(isMeRateLimited(a)).toBe(true);
    expect(isMeRateLimited(b)).toBe(false);
  });
});
