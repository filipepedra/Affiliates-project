/** @jest-environment jsdom */

import { useAuth, useClerk, useSSO } from "@clerk/clerk-expo";
import { useNativeAuthBridgeClient } from "../use-native-auth-bridge-client";

const mockGetToken = jest.fn();
const mockSignOut = jest.fn();
const mockStartSSOFlow = jest.fn();

jest.mock("@clerk/clerk-expo", () => ({
  useAuth: jest.fn(),
  useClerk: jest.fn(),
  useSSO: jest.fn(),
}));

jest.mock("react", () => ({
  useCallback: <T extends (...args: unknown[]) => unknown>(fn: T) => fn,
}));

describe("useNativeAuthBridgeClient", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useClerk as jest.Mock).mockReturnValue({
      signOut: mockSignOut,
    });
    (useSSO as jest.Mock).mockReturnValue({
      startSSOFlow: mockStartSSOFlow,
    });
  });

  it("returns null bridge token when auth is not ready", async () => {
    (useAuth as jest.Mock).mockReturnValue({
      isLoaded: false,
      isSignedIn: false,
      getToken: mockGetToken,
    });

    const result = useNativeAuthBridgeClient();

    await expect(result.requestBridgeToken()).resolves.toBeNull();
    expect(mockGetToken).not.toHaveBeenCalled();
  });

  it("prefers the teller_bridge template token when available", async () => {
    mockGetToken.mockResolvedValueOnce("template_token");
    (useAuth as jest.Mock).mockReturnValue({
      isLoaded: true,
      isSignedIn: true,
      getToken: mockGetToken,
    });

    const result = useNativeAuthBridgeClient();

    await expect(result.requestBridgeToken()).resolves.toBe("template_token");
    expect(mockGetToken).toHaveBeenCalledWith({ template: "teller_bridge" });
  });

  it("falls back to default session token when template token is unavailable", async () => {
    mockGetToken
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce("session_jwt");
    (useAuth as jest.Mock).mockReturnValue({
      isLoaded: true,
      isSignedIn: true,
      getToken: mockGetToken,
    });

    const result = useNativeAuthBridgeClient();

    await expect(result.requestBridgeToken()).resolves.toBe("session_jwt");
    expect(mockGetToken).toHaveBeenNthCalledWith(1, {
      template: "teller_bridge",
    });
    expect(mockGetToken).toHaveBeenNthCalledWith(2);
  });

  it("returns null when both token calls fail", async () => {
    mockGetToken
      .mockRejectedValueOnce(new Error("template_error"))
      .mockResolvedValueOnce(null);
    (useAuth as jest.Mock).mockReturnValue({
      isLoaded: true,
      isSignedIn: true,
      getToken: mockGetToken,
    });

    const result = useNativeAuthBridgeClient();

    await expect(result.requestBridgeToken()).resolves.toBeNull();
    expect(mockGetToken).toHaveBeenCalledTimes(2);
  });
});
