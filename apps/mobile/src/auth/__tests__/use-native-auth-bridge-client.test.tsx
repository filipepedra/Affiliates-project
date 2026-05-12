/** @jest-environment jsdom */

import { useNativeAuthBridgeClient } from "../use-native-auth-bridge-client";

const mockGetToken = jest.fn();
const mockSignOut = jest.fn();
const mockStartSSOFlow = jest.fn();
const mockCreateURL = jest.fn();
const mockMakeRedirectUri = jest.fn();
const mockAddNativeLoginBreadcrumb = jest.fn();
const mockCaptureNativeLoginError = jest.fn();

jest.mock(
  "@clerk/clerk-expo",
  () => ({
    useAuth: jest.fn(),
    useClerk: jest.fn(),
    useSSO: jest.fn(),
  }),
  { virtual: true }
);

jest.mock("expo-linking", () => ({
  createURL: (...args: unknown[]) => mockCreateURL(...args),
}));

jest.mock("expo-auth-session", () => ({
  makeRedirectUri: (...args: unknown[]) => mockMakeRedirectUri(...args),
}));

jest.mock("../../observability/sentry", () => ({
  addNativeLoginBreadcrumb: (...args: unknown[]) =>
    mockAddNativeLoginBreadcrumb(...args),
  captureNativeLoginError: (...args: unknown[]) =>
    mockCaptureNativeLoginError(...args),
}));

jest.mock("react", () => ({
  useCallback: <T extends (...args: unknown[]) => unknown>(fn: T) => fn,
  useRef: (initialValue: unknown) => ({ current: initialValue }),
}));

const clerkExpoMock = jest.requireMock("@clerk/clerk-expo") as {
  useAuth: jest.Mock;
  useClerk: jest.Mock;
  useSSO: jest.Mock;
};

describe("useNativeAuthBridgeClient", () => {
  const previousAppProfile = process.env.EXPO_PUBLIC_APP_PROFILE;
  const previousNativeRedirectMode =
    process.env.EXPO_PUBLIC_NATIVE_REDIRECT_MODE;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.EXPO_PUBLIC_APP_PROFILE = "development";
    process.env.EXPO_PUBLIC_NATIVE_REDIRECT_MODE = "variants";
    mockCreateURL.mockReturnValue("exp://127.0.0.1:8081/--/sso-callback");
    mockMakeRedirectUri.mockReturnValue("exp://127.0.0.1:8081/--/sso-callback");
    clerkExpoMock.useClerk.mockReturnValue({
      signOut: mockSignOut,
    });
    clerkExpoMock.useSSO.mockReturnValue({
      startSSOFlow: mockStartSSOFlow,
    });
  });

  afterAll(() => {
    process.env.EXPO_PUBLIC_APP_PROFILE = previousAppProfile;
    process.env.EXPO_PUBLIC_NATIVE_REDIRECT_MODE = previousNativeRedirectMode;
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
      redirectUrl: undefined,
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
      redirectUrl: undefined,
    });
    expect(mockSetActive).not.toHaveBeenCalled();
  });

  it("uses the canonical native redirect URL first for production profile", async () => {
    const mockSetActive = jest.fn().mockResolvedValue(undefined);
    process.env.EXPO_PUBLIC_APP_PROFILE = "production";
    process.env.EXPO_PUBLIC_NATIVE_REDIRECT_MODE = "strict";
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
      redirectUrl: "teller://oauth-native-callback",
    });
  });

  it("tries allowlisted native redirect fallbacks in production strict mode", async () => {
    const mockSetActive = jest.fn().mockResolvedValue(undefined);
    process.env.EXPO_PUBLIC_APP_PROFILE = "production";
    process.env.EXPO_PUBLIC_NATIVE_REDIRECT_MODE = "strict";
    mockStartSSOFlow
      .mockRejectedValueOnce(
        new Error("oauth_callback_url does not match redirect URL")
      )
      .mockResolvedValueOnce({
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
    expect(mockStartSSOFlow).toHaveBeenNthCalledWith(1, {
      strategy: "oauth_google",
      redirectUrl: "teller://oauth-native-callback",
    });
    expect(mockStartSSOFlow).toHaveBeenNthCalledWith(2, {
      strategy: "oauth_google",
      redirectUrl: "teller:///oauth-native-callback",
    });
    expect(mockSetActive).toHaveBeenCalledWith({
      session: "sess_google",
    });
    expect(mockCaptureNativeLoginError).not.toHaveBeenCalled();
  });

  it("continues through the strict redirect list after repeated redirect mismatches", async () => {
    const mockSetActive = jest.fn().mockResolvedValue(undefined);
    process.env.EXPO_PUBLIC_APP_PROFILE = "production";
    process.env.EXPO_PUBLIC_NATIVE_REDIRECT_MODE = "strict";
    mockStartSSOFlow
      .mockRejectedValueOnce(
        new Error("oauth_callback_url does not match redirect URL")
      )
      .mockRejectedValueOnce(new Error("OAuth redirect URL is not on the list"))
      .mockRejectedValueOnce(
        new Error("oauth_callback_url does not match redirect URL")
      )
      .mockRejectedValueOnce(new Error("OAuth redirect URL is not on the list"))
      .mockResolvedValueOnce({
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
    expect(mockStartSSOFlow).toHaveBeenNthCalledWith(5, {
      strategy: "oauth_google",
      redirectUrl: "teller://callback",
    });
    expect(mockCaptureNativeLoginError).not.toHaveBeenCalled();
  });

  it("captures only the terminal redirect failure after strict candidates are exhausted", async () => {
    process.env.EXPO_PUBLIC_APP_PROFILE = "production";
    process.env.EXPO_PUBLIC_NATIVE_REDIRECT_MODE = "strict";
    mockStartSSOFlow.mockRejectedValue(
      new Error("OAuth redirect URL is not on the list")
    );
    clerkExpoMock.useAuth.mockReturnValue({
      isLoaded: true,
      isSignedIn: false,
      getToken: mockGetToken,
    });

    const result = useNativeAuthBridgeClient();

    await expect(result.signInWithProvider("google")).rejects.toThrow(
      "OAuth redirect URL is not on the list"
    );
    expect(mockStartSSOFlow).toHaveBeenCalledTimes(6);
    expect(result.getLastNativeSignInDiagnostic()).toMatchObject({
      errorClass: "redirect_configuration",
      redirectCandidateIndex: 6,
      selectedRedirectUrl: "teller:///callback",
    });
    expect(mockCaptureNativeLoginError).toHaveBeenCalledTimes(1);
    expect(mockCaptureNativeLoginError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        errorClass: "redirect_configuration",
        redirectCandidateIndex: 6,
        selectedRedirectUrl: "teller:///callback",
      })
    );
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
    expect(result.getLastNativeSignInDiagnostic()).not.toBeNull();
  });

  it("returns cancelled without Sentry capture when the flow is dismissed", async () => {
    mockStartSSOFlow.mockRejectedValue(new Error("User dismissed the flow"));
    clerkExpoMock.useAuth.mockReturnValue({
      isLoaded: true,
      isSignedIn: false,
      getToken: mockGetToken,
    });

    const result = useNativeAuthBridgeClient();

    await expect(result.signInWithProvider("google")).resolves.toBe(
      "cancelled"
    );
    expect(result.getLastNativeSignInDiagnostic()).toMatchObject({
      errorClass: "flow_cancelled",
      outcome: "cancelled",
    });
    expect(mockCaptureNativeLoginError).not.toHaveBeenCalled();
  });

  it("retries sign-in when SSO hook is not ready yet", async () => {
    const mockSetActive = jest.fn().mockResolvedValue(undefined);
    mockStartSSOFlow
      .mockResolvedValueOnce({
        createdSessionId: null,
        setActive: mockSetActive,
        authSessionResult: null,
      })
      .mockResolvedValueOnce({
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
    expect(mockStartSSOFlow).toHaveBeenCalledTimes(2);
  });

  it("retries with alternate redirect URL variant on redirect errors", async () => {
    const mockSetActive = jest.fn().mockResolvedValue(undefined);
    process.env.EXPO_PUBLIC_APP_PROFILE = "production";
    process.env.EXPO_PUBLIC_NATIVE_REDIRECT_MODE = "variants";
    mockCreateURL.mockReturnValue("teller://oauth-native-callback");
    mockMakeRedirectUri.mockReturnValue("teller:///oauth-native-callback");
    mockStartSSOFlow
      .mockRejectedValueOnce(
        new Error("oauth_callback_url does not match redirect URL")
      )
      .mockResolvedValueOnce({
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
    expect(mockStartSSOFlow).toHaveBeenNthCalledWith(1, {
      strategy: "oauth_google",
      redirectUrl: undefined,
    });
    expect(mockStartSSOFlow).toHaveBeenNthCalledWith(2, {
      strategy: "oauth_google",
      redirectUrl: "teller://oauth-native-callback",
    });
    expect(mockCaptureNativeLoginError).not.toHaveBeenCalled();
  });

  it("stores a diagnostic when ready retries are exhausted", async () => {
    mockStartSSOFlow.mockResolvedValue({
      createdSessionId: null,
      setActive: null,
      authSessionResult: null,
    });
    clerkExpoMock.useAuth.mockReturnValue({
      isLoaded: true,
      isSignedIn: false,
      getToken: mockGetToken,
    });

    const result = useNativeAuthBridgeClient();

    await expect(result.signInWithProvider("google")).resolves.toBe("failed");
    expect(mockStartSSOFlow).toHaveBeenCalledTimes(3);
    expect(result.getLastNativeSignInDiagnostic()).toMatchObject({
      errorClass: "incomplete_result",
      outcome: "failed",
      message: "Native sign-in returned incomplete result.",
    });
  });

  it("captures provider configuration errors and rethrows them", async () => {
    mockStartSSOFlow.mockRejectedValue(
      new Error("OAuth provider is not configured for this app")
    );
    clerkExpoMock.useAuth.mockReturnValue({
      isLoaded: true,
      isSignedIn: false,
      getToken: mockGetToken,
    });

    const result = useNativeAuthBridgeClient();

    await expect(result.signInWithProvider("google")).rejects.toThrow(
      "OAuth provider is not configured for this app"
    );
    expect(result.getLastNativeSignInDiagnostic()).toMatchObject({
      errorClass: "provider_configuration",
      outcome: "failed",
    });
    expect(mockCaptureNativeLoginError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        errorClass: "provider_configuration",
      })
    );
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
    expect(result.getLastNativeSignInDiagnostic()).toMatchObject({
      provider: "apple",
      errorClass: "unexpected_error",
      outcome: "failed",
    });
  });

});
