import { readCategorizationRetriesExhausted } from "./sync-job-meta";

describe("readCategorizationRetriesExhausted", () => {
  it("returns true when failure reason is retries_exhausted", () => {
    expect(
      readCategorizationRetriesExhausted({
        categorizationFailureReason: "retries_exhausted",
      })
    ).toBe(true);
  });

  it("keeps backward compatibility with legacy boolean flag", () => {
    expect(
      readCategorizationRetriesExhausted({
        categorizationRetriesExhausted: true,
      })
    ).toBe(true);
  });

  it("returns false for non-retry-exhausted reasons", () => {
    expect(
      readCategorizationRetriesExhausted({
        categorizationFailureReason: "fanout_pagination_cap_reached",
      })
    ).toBe(false);
  });
});
