/** @jest-environment node */

import { POST } from "./route";
import { clerkClient, verifyToken } from "@clerk/nextjs/server";

jest.mock("@clerk/nextjs/server", () => ({
  verifyToken: jest.fn(),
  clerkClient: {
    sessions: {
      getSession: jest.fn(),
    },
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

  it("returns 403 when verified token has no subject", async () => {
    (verifyToken as jest.Mock).mockResolvedValue({
      data: { teller_bridge: true },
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
    expect(payload.error).toBe("auth_denied");
  });

  it("returns 401 when token verification fails", async () => {
    (verifyToken as jest.Mock).mockResolvedValue({
      errors: [{ message: "invalid signature" }],
    });

    const request = new Request("http://localhost/api/mobile/session/bridge", {
      method: "POST",
      headers: {
        Authorization: "Bearer invalid",
      },
    });

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(401);
    expect(payload.error).toBe("invalid_token");
  });

  it("returns 401 when verifyToken throws", async () => {
    (verifyToken as jest.Mock).mockRejectedValue(new Error("jwt malformed"));

    const request = new Request("http://localhost/api/mobile/session/bridge", {
      method: "POST",
      headers: {
        Authorization: "Bearer invalid",
      },
    });

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(401);
    expect(payload.error).toBe("invalid_token");
  });

  it("returns 401 when verifyToken returns empty payload", async () => {
    (verifyToken as jest.Mock).mockResolvedValue({
      data: undefined,
    });

    const request = new Request("http://localhost/api/mobile/session/bridge", {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
      },
    });

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(401);
    expect(payload.error).toBe("invalid_token");
  });

  it("returns 500 when server config is missing", async () => {
    delete process.env.CLERK_SECRET_KEY;

    const request = new Request("http://localhost/api/mobile/session/bridge", {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
      },
    });

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(500);
    expect(payload.error).toBe("missing_server_config");
  });

  it("returns ticket and bridgeUrl when token is valid", async () => {
    (verifyToken as jest.Mock).mockResolvedValue({
      data: { sub: "user_123", teller_bridge: true },
    });

    (clerkClient.signInTokens.createSignInToken as jest.Mock).mockResolvedValue(
      {
        token: "bridge_token",
      }
    );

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

  it("accepts valid token payload returned directly by verifyToken", async () => {
    (verifyToken as jest.Mock).mockResolvedValue({
      sub: "user_123",
      sid: "sess_123",
      teller_bridge: true,
    });

    (clerkClient.signInTokens.createSignInToken as jest.Mock).mockResolvedValue(
      {
        token: "bridge_token",
      }
    );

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
  });

  it("accepts a valid native session token without custom bridge claim", async () => {
    (verifyToken as jest.Mock).mockResolvedValue({
      data: { sub: "user_123", sid: "sess_123" },
    });

    (clerkClient.signInTokens.createSignInToken as jest.Mock).mockResolvedValue(
      {
        token: "bridge_token",
      }
    );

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
  });

  it("resolves user from sid when sub is not user id", async () => {
    (verifyToken as jest.Mock).mockResolvedValue({
      data: { sub: "sess_123", sid: "sess_123", teller_bridge: true },
    });

    (clerkClient.sessions.getSession as jest.Mock).mockResolvedValue({
      id: "sess_123",
      userId: "user_123",
      status: "active",
    });

    (clerkClient.signInTokens.createSignInToken as jest.Mock).mockResolvedValue(
      {
        token: "bridge_token",
      }
    );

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
    expect(clerkClient.sessions.getSession).toHaveBeenCalledWith("sess_123");
  });

  it("accepts x-mobile-session-id fallback and returns bridge token", async () => {
    (clerkClient.sessions.getSession as jest.Mock).mockResolvedValue({
      id: "sess_fallback_1",
      userId: "user_123",
      status: "active",
    });

    (clerkClient.signInTokens.createSignInToken as jest.Mock).mockResolvedValue(
      {
        token: "bridge_token",
      }
    );

    const request = new Request("http://localhost/api/mobile/session/bridge", {
      method: "POST",
      headers: {
        "x-mobile-session-id": "sess_fallback_1",
      },
    });

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.ticket).toBe("bridge_token");
  });

  it("prefers x-mobile-session-id when both headers are present", async () => {
    (clerkClient.sessions.getSession as jest.Mock).mockResolvedValue({
      id: "sess_priority_1",
      userId: "user_123",
      status: "active",
    });

    (clerkClient.signInTokens.createSignInToken as jest.Mock).mockResolvedValue(
      {
        token: "bridge_token",
      }
    );

    const request = new Request("http://localhost/api/mobile/session/bridge", {
      method: "POST",
      headers: {
        Authorization: "Bearer invalid_token",
        "x-mobile-session-id": "sess_priority_1",
      },
    });

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.ticket).toBe("bridge_token");
    expect(clerkClient.sessions.getSession).toHaveBeenCalledWith(
      "sess_priority_1"
    );
    expect(verifyToken).not.toHaveBeenCalled();
  });

  it("propagates x-handshake-id into bridge url", async () => {
    (clerkClient.sessions.getSession as jest.Mock).mockResolvedValue({
      id: "sess_fallback_3",
      userId: "user_123",
      status: "active",
    });

    (clerkClient.signInTokens.createSignInToken as jest.Mock).mockResolvedValue(
      {
        token: "bridge_token",
      }
    );

    const request = new Request("http://localhost/api/mobile/session/bridge", {
      method: "POST",
      headers: {
        "x-mobile-session-id": "sess_fallback_3",
        "x-handshake-id": "initial-123-abc",
      },
    });

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.bridgeUrl).toBe(
      "http://localhost/mobile-bridge?ticket=bridge_token&handshakeId=initial-123-abc"
    );
  });

  it("returns 403 when x-mobile-session-id is not active", async () => {
    (clerkClient.sessions.getSession as jest.Mock).mockResolvedValue({
      id: "sess_fallback_2",
      userId: "user_123",
      status: "ended",
    });

    const request = new Request("http://localhost/api/mobile/session/bridge", {
      method: "POST",
      headers: {
        "x-mobile-session-id": "sess_fallback_2",
      },
    });

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.error).toBe("auth_denied");
  });

  it("returns 403 when signInToken creation fails with invalid user", async () => {
    (verifyToken as jest.Mock).mockResolvedValue({
      data: { sub: "user_123", teller_bridge: true },
    });

    (clerkClient.signInTokens.createSignInToken as jest.Mock).mockRejectedValue(
      new Error("User not found")
    );

    const request = new Request("http://localhost/api/mobile/session/bridge", {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
      },
    });

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(403);
    expect(payload.error).toBe("auth_denied");
  });
});
