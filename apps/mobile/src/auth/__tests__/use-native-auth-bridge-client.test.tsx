/** @jest-environment jsdom */

import { useNativeAuthBridgeClient } from "../use-native-auth-bridge-client";

const mockGetToken = jest.fn();
const mockSignOut = jest.fn();
const mockStartSSOFlow = jest.fn();

jest.mock(
  "@clerk/clerk-expo",
  () => ({
    useAuth: jest.fn(),
    useClerk: jest.fn(),
    useSSO: jest.fn(),
  }),
  { virtual: true }
);

jest.mock("react", () => ({
  useCallback: <T extends (...args: unknown[]) => unknown>(fn: T) => fn,
}));

const clerkExpoMock = jest.requireMock("@clerk/clerk-expo") as {
  useAuth: jest.Mock;
  useClerk: jest.Mock;
  useSSO: jest.Mock;
};

describe("useNativeAuthBridgeClient", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clerkExpoMock.useClerk.mockReturnValue({
      signOut: mockSignOut,
    });
    clerkExpoMock.useSSO.mockReturnValue({
      startSSOFlow: mockStartSSOFlow,
    });
  });

  it("returns null bridge token when auth is not ready", async () => {
    clerkExpoMock.useAuth.mockReturnValue({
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
    clerkExpoMock.useAuth.mockReturnValue({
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
    clerkExpoMock.useAuth.mockReturnValue({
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
    clerkExpoMock.useAuth.mockReturnValue({
      isLoaded: true,
      isSignedIn: true,
      getToken: mockGetToken,
    });

    const result = useNativeAuthBridgeClient();

    await expect(result.requestBridgeToken()).resolves.toBeNull();
    expect(mockGetToken).toHaveBeenCalledTimes(2);
  });

  it("dispatches Google strategy and activates session on success", async () => {
    const mockSetActive = jest.fn().mockResolvedValue(undefined);
    mockStartSSOFlow.mockResolvedValue({
      createdSessionId: "sess_google",
      setActive: mockSetActive,
      authSessionResult: { type: "success" },
    });
    clerkExpoMock.useAuth.mockReturnValue({
      isLoaded: true,
      isSignedIn: false,
      getToken: mockGetToken,
    });

    const result = useNativeAuthBridgeClient();

    await expect(result.signInWithProvider("google")).resolves.toBe("success");
    expect(mockStartSSOFlow).toHaveBeenCalledWith({
      strategy: "oauth_google",
    });
    expect(mockSetActive).toHaveBeenCalledWith({
      session: "sess_google",
    });
  });

  it("dispatches Apple strategy and returns cancelled outcome", async () => {
    const mockSetActive = jest.fn();
    mockStartSSOFlow.mockResolvedValue({
      createdSessionId: null,
      setActive: mockSetActive,
      authSessionResult: { type: "cancel" },
    });
    clerkExpoMock.useAuth.mockReturnValue({
      isLoaded: true,
      isSignedIn: false,
      getToken: mockGetToken,
    });

    const result = useNativeAuthBridgeClient();

    await expect(result.signInWithProvider("apple")).resolves.toBe("cancelled");
    expect(mockStartSSOFlow).toHaveBeenCalledWith({
      strategy: "oauth_apple",
    });
    expect(mockSetActive).not.toHaveBeenCalled();
  });

  it("returns failed sign-in outcome when auth response is incomplete", async () => {
    mockStartSSOFlow.mockResolvedValue({
      createdSessionId: null,
      setActive: undefined,
      authSessionResult: { type: "success" },
    });
    clerkExpoMock.useAuth.mockReturnValue({
      isLoaded: true,
      isSignedIn: false,
      getToken: mockGetToken,
    });

    const result = useNativeAuthBridgeClient();

    await expect(result.signInWithProvider("google")).resolves.toBe("failed");
  });

  it("returns failed sign-in outcome when Clerk auth is not loaded", async () => {
    clerkExpoMock.useAuth.mockReturnValue({
      isLoaded: false,
      isSignedIn: false,
      getToken: mockGetToken,
    });

    const result = useNativeAuthBridgeClient();

    await expect(result.signInWithProvider("apple")).resolves.toBe("failed");
    expect(mockStartSSOFlow).not.toHaveBeenCalled();
  });
});
