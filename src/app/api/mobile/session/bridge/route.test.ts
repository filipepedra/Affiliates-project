/** @jest-environment node */

import { POST } from "./route";
import { clerkClient, verifyToken } from "@clerk/nextjs/server";

const mockClerkApi = {
  sessions: {
    getSession: jest.fn(),
  },
  signInTokens: {
    createSignInToken: jest.fn(),
  },
};

jest.mock("@clerk/nextjs/server", () => ({
  verifyToken: jest.fn(),
  clerkClient: jest.fn(() => Promise.resolve(mockClerkApi)),
}));

jest.mock("@/lib/mobile-bridge-signing", () => ({
  signBridgeHandshake: jest.fn(
    () => "mock_bridge_sig_43chars_padded0000000000000"
  ),
}));

describe("POST /api/mobile/session/bridge", () => {
  beforeEach(() => {
    process.env.CLERK_SECRET_KEY = "sk_test_fake";
    delete process.env.APP_BASE_URL;
    delete process.env.NEXT_PUBLIC_APP_URL;
    jest.clearAllMocks();
    (clerkClient as unknown as jest.Mock).mockResolvedValue(mockClerkApi);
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

  it("returns 403 when teller_bridge is not boolean true and session shape is missing", async () => {
    (verifyToken as jest.Mock).mockResolvedValue({
      data: { sub: "user_123", teller_bridge: "true" },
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

  it("returns bridgeUrl when token is valid", async () => {
    (verifyToken as jest.Mock).mockResolvedValue({
      data: { sub: "user_123", teller_bridge: true },
    });

    (
      mockClerkApi.signInTokens.createSignInToken as jest.Mock
    ).mockResolvedValue({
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
    expect(payload.bridgeUrl).toBe(
      "http://localhost/mobile-bridge?ticket=bridge_token&expectedClerkId=user_123&bridgeSig=mock_bridge_sig_43chars_padded0000000000000"
    );
    expect(payload.expectedClerkId).toBe("user_123");
  });

  it("accepts valid token payload returned directly by verifyToken", async () => {
    (verifyToken as jest.Mock).mockResolvedValue({
      sub: "user_123",
      sid: "sess_123",
      teller_bridge: true,
    });

    (
      mockClerkApi.signInTokens.createSignInToken as jest.Mock
    ).mockResolvedValue({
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
    expect(payload.bridgeUrl).toBe(
      "http://localhost/mobile-bridge?ticket=bridge_token&expectedClerkId=user_123&bridgeSig=mock_bridge_sig_43chars_padded0000000000000"
    );
  });

  it("accepts a valid native session token without custom bridge claim", async () => {
    (verifyToken as jest.Mock).mockResolvedValue({
      data: { sub: "user_123", sid: "sess_123" },
    });

    (
      mockClerkApi.signInTokens.createSignInToken as jest.Mock
    ).mockResolvedValue({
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
    expect(payload.bridgeUrl).toBe(
      "http://localhost/mobile-bridge?ticket=bridge_token&expectedClerkId=user_123&bridgeSig=mock_bridge_sig_43chars_padded0000000000000"
    );
  });

  it("resolves user from sid when sub is not user id", async () => {
    (verifyToken as jest.Mock).mockResolvedValue({
      data: { sub: "sess_123", sid: "sess_123", teller_bridge: true },
    });

    (mockClerkApi.sessions.getSession as jest.Mock).mockResolvedValue({
      id: "sess_123",
      userId: "user_123",
      status: "active",
    });

    (
      mockClerkApi.signInTokens.createSignInToken as jest.Mock
    ).mockResolvedValue({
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
    expect(payload.bridgeUrl).toBe(
      "http://localhost/mobile-bridge?ticket=bridge_token&expectedClerkId=user_123&bridgeSig=mock_bridge_sig_43chars_padded0000000000000"
    );
    expect(mockClerkApi.sessions.getSession).toHaveBeenCalledWith("sess_123");
  });

  it("returns 401 when only x-mobile-session-id is provided", async () => {
    const request = new Request("http://localhost/api/mobile/session/bridge", {
      method: "POST",
      headers: {
        "x-mobile-session-id": "sess_fallback_1",
      },
    });

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(401);
    expect(payload.error).toBe("missing_token");
    expect(mockClerkApi.sessions.getSession).not.toHaveBeenCalled();
  });

  it("propagates x-handshake-id into bridge url", async () => {
    (verifyToken as jest.Mock).mockResolvedValue({
      data: { sub: "user_123", teller_bridge: true },
    });

    (
      mockClerkApi.signInTokens.createSignInToken as jest.Mock
    ).mockResolvedValue({
      token: "bridge_token",
    });

    const request = new Request("http://localhost/api/mobile/session/bridge", {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
        "x-handshake-id": "initial-123-abc",
      },
    });

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.bridgeUrl).toBe(
      "http://localhost/mobile-bridge?ticket=bridge_token&expectedClerkId=user_123&bridgeSig=mock_bridge_sig_43chars_padded0000000000000&handshakeId=initial-123-abc"
    );
  });

  it("uses APP_BASE_URL for bridge URL origin when configured", async () => {
    process.env.APP_BASE_URL = "https://app.useteller.com.br";
    (verifyToken as jest.Mock).mockResolvedValue({
      data: { sub: "user_123", teller_bridge: true },
    });
    (
      mockClerkApi.signInTokens.createSignInToken as jest.Mock
    ).mockResolvedValue({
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
    expect(payload.bridgeUrl).toBe(
      "https://app.useteller.com.br/mobile-bridge?ticket=bridge_token&expectedClerkId=user_123&bridgeSig=mock_bridge_sig_43chars_padded0000000000000"
    );
  });

  it("uses x-mobile-webapp-origin when request origin is not client-routable", async () => {
    (verifyToken as jest.Mock).mockResolvedValue({
      data: { sub: "user_123", teller_bridge: true },
    });
    (
      mockClerkApi.signInTokens.createSignInToken as jest.Mock
    ).mockResolvedValue({
      token: "bridge_token",
    });

    const request = new Request(
      "http://0.0.0.0:3000/api/mobile/session/bridge",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer token",
          "x-mobile-webapp-origin": "http://192.168.10.55:3000",
        },
      }
    );

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.bridgeUrl).toBe(
      "http://192.168.10.55:3000/mobile-bridge?ticket=bridge_token&expectedClerkId=user_123&bridgeSig=mock_bridge_sig_43chars_padded0000000000000"
    );
  });

  it("keeps APP_BASE_URL precedence over x-mobile-webapp-origin", async () => {
    process.env.APP_BASE_URL = "https://app.useteller.com.br";
    (verifyToken as jest.Mock).mockResolvedValue({
      data: { sub: "user_123", teller_bridge: true },
    });
    (
      mockClerkApi.signInTokens.createSignInToken as jest.Mock
    ).mockResolvedValue({
      token: "bridge_token",
    });

    const request = new Request(
      "http://0.0.0.0:3000/api/mobile/session/bridge",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer token",
          "x-mobile-webapp-origin": "http://192.168.10.55:3000",
        },
      }
    );

    const response = await POST(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.bridgeUrl).toBe(
      "https://app.useteller.com.br/mobile-bridge?ticket=bridge_token&expectedClerkId=user_123&bridgeSig=mock_bridge_sig_43chars_padded0000000000000"
    );
  });

  it("returns 403 when signInToken creation fails with invalid user", async () => {
    (verifyToken as jest.Mock).mockResolvedValue({
      data: { sub: "user_123", teller_bridge: true },
    });

    (
      mockClerkApi.signInTokens.createSignInToken as jest.Mock
    ).mockRejectedValue(new Error("User not found"));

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
