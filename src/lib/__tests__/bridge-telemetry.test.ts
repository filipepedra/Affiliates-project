/** @jest-environment node */

import { hmacForTelemetry } from "../bridge-telemetry";

describe("hmacForTelemetry", () => {
  it("returns 'none' for undefined input", async () => {
    expect(await hmacForTelemetry(undefined)).toBe("none");
  });

  it("returns 'none' for null input", async () => {
    expect(await hmacForTelemetry(null)).toBe("none");
  });

  it("returns 'none' for empty string", async () => {
    expect(await hmacForTelemetry("")).toBe("none");
  });

  it("returns 'none' for whitespace-only string", async () => {
    expect(await hmacForTelemetry("   ")).toBe("none");
  });

  it("returns an h_ prefixed 8-char hex string", async () => {
    const result = await hmacForTelemetry("user_abc");
    expect(result).toMatch(/^h_[0-9a-f]{8}$/);
  });

  it("is deterministic for the same input", async () => {
    const r1 = await hmacForTelemetry("user_abc");
    const r2 = await hmacForTelemetry("user_abc");
    expect(r1).toBe(r2);
  });

  it("produces different output for different inputs", async () => {
    const r1 = await hmacForTelemetry("user_abc");
    const r2 = await hmacForTelemetry("user_xyz");
    expect(r1).not.toBe(r2);
  });

  it("trims whitespace before hashing", async () => {
    const r1 = await hmacForTelemetry("user_abc");
    const r2 = await hmacForTelemetry("  user_abc  ");
    expect(r1).toBe(r2);
  });
});
