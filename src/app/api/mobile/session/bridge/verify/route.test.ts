/** @jest-environment node */

import { POST } from "./route";

jest.mock("@/lib/mobile-bridge-signing", () => ({
  verifyBridgeHandshake: jest.fn(),
}));

import { verifyBridgeHandshake } from "@/lib/mobile-bridge-signing";

const VALID_SIG = "a".repeat(43); // 43-char base64url length

describe("POST /api/mobile/session/bridge/verify", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns { valid: true } when signature is valid", async () => {
    (verifyBridgeHandshake as jest.Mock).mockReturnValue(true);

    const request = new Request(
      "http://localhost/api/mobile/session/bridge/verify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          handshakeId: "hs-1",
          expectedClerkId: "user_abc",
          bridgeSig: VALID_SIG,
        }),
      }
    );

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ valid: true });
    expect(verifyBridgeHandshake).toHaveBeenCalledWith(
      "hs-1",
      "user_abc",
      VALID_SIG
    );
  });

  it("returns { valid: false } when signature is invalid", async () => {
    (verifyBridgeHandshake as jest.Mock).mockReturnValue(false);

    const request = new Request(
      "http://localhost/api/mobile/session/bridge/verify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          handshakeId: "hs-1",
          expectedClerkId: "user_abc",
          bridgeSig: VALID_SIG,
        }),
      }
    );

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ valid: false });
  });

  it("returns { valid: false } when body is not JSON", async () => {
    const request = new Request(
      "http://localhost/api/mobile/session/bridge/verify",
      {
        method: "POST",
        body: "not-json",
      }
    );

    const response = await POST(request);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ valid: false });
  });

  it("returns { valid: false } when fields are missing", async () => {
    const request = new Request(
      "http://localhost/api/mobile/session/bridge/verify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ handshakeId: "hs-1" }),
      }
    );

    const response = await POST(request);
    expect(await response.json()).toEqual({ valid: false });
    expect(verifyBridgeHandshake).not.toHaveBeenCalled();
  });

  it("returns { valid: false } when bridgeSig is not exactly 43 chars", async () => {
    const request = new Request(
      "http://localhost/api/mobile/session/bridge/verify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          handshakeId: "hs-1",
          expectedClerkId: "user_abc",
          bridgeSig: "too_short",
        }),
      }
    );

    const response = await POST(request);
    expect(await response.json()).toEqual({ valid: false });
    expect(verifyBridgeHandshake).not.toHaveBeenCalled();
  });

  it("returns { valid: false } when handshakeId exceeds 80 chars", async () => {
    const request = new Request(
      "http://localhost/api/mobile/session/bridge/verify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          handshakeId: "a".repeat(81),
          expectedClerkId: "user_abc",
          bridgeSig: VALID_SIG,
        }),
      }
    );

    const response = await POST(request);
    expect(await response.json()).toEqual({ valid: false });
    expect(verifyBridgeHandshake).not.toHaveBeenCalled();
  });

  it("returns 429 when IP rate limit is exceeded", async () => {
    (verifyBridgeHandshake as jest.Mock).mockReturnValue(true);

    const makeRequest = () =>
      POST(
        new Request("http://localhost/api/mobile/session/bridge/verify", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-forwarded-for": "10.0.0.99",
          },
          body: JSON.stringify({
            handshakeId: "hs-ratelimit",
            expectedClerkId: "user_abc",
            bridgeSig: VALID_SIG,
          }),
        })
      );

    // Exhaust the 20-request limit
    for (let i = 0; i < 20; i += 1) {
      await makeRequest();
    }

    const response = await makeRequest();
    expect(response.status).toBe(429);
    const payload = await response.json();
    expect(payload).toEqual({ valid: false });
  });
});
