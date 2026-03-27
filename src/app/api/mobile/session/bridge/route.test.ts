/** @jest-environment node */

import { POST } from "./route";
import { clerkClient, verifyToken } from "@clerk/nextjs/server";

jest.mock("@clerk/nextjs/server", () => ({
  verifyToken: jest.fn(),
  clerkClient: {
    signInTokens: {
      createSignInToken: jest.fn(),
    },
  },
}));

describe("POST /api/mobile/session/bridge", () => {
  beforeEach(() => {
    process.env.CLERK_SECRET_KEY = "sk_test_fake";
    jest.clearAllMocks();
  });

  it("returns 401 when authorization header is missing", async () => {
    const request = new Request("http://localhost/api/mobile/session/bridge", {
      method: "POST",
    });

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(401);
    expect(payload.error).toBe("missing_token");
  });

  it("returns 403 when bridge claim is missing", async () => {
    (verifyToken as jest.Mock).mockResolvedValue({
      data: { sub: "user_123" },
    });

    const request = new Request("http://localhost/api/mobile/session/bridge", {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
      },
    });

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.error).toBe("missing_bridge_claim");
  });

  it("returns ticket and bridgeUrl when token is valid", async () => {
    (verifyToken as jest.Mock).mockResolvedValue({
      data: { sub: "user_123", teller_bridge: true },
    });

    (clerkClient.signInTokens.createSignInToken as jest.Mock).mockResolvedValue({
      token: "bridge_token",
    });

    const request = new Request("http://localhost/api/mobile/session/bridge", {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
      },
    });

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.ticket).toBe("bridge_token");
    expect(payload.bridgeUrl).toBe(
      "http://localhost/mobile-bridge?ticket=bridge_token"
    );
  });
});
