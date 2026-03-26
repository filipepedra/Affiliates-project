import { parsePositiveIntEnv } from "./env-utils";

describe("parsePositiveIntEnv", () => {
  it("returns parsed integer for valid positive integer strings", () => {
    expect(parsePositiveIntEnv("42", 10)).toBe(42);
    expect(parsePositiveIntEnv(" 7 ", 10)).toBe(7);
  });

  it("returns fallback for float-like values", () => {
    expect(parsePositiveIntEnv("5.9", 10)).toBe(10);
  });

  it("returns fallback for non-numeric values", () => {
    expect(parsePositiveIntEnv("abc", 10)).toBe(10);
    expect(parsePositiveIntEnv("", 10)).toBe(10);
    expect(parsePositiveIntEnv(undefined, 10)).toBe(10);
  });

  it("returns fallback for non-positive or unsafe integers", () => {
    expect(parsePositiveIntEnv("0", 10)).toBe(10);
    expect(parsePositiveIntEnv("-1", 10)).toBe(10);
    expect(parsePositiveIntEnv("9007199254740992", 10)).toBe(10); // > Number.MAX_SAFE_INTEGER
  });
});
