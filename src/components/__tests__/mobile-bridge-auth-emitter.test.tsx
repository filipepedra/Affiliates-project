import "@testing-library/jest-dom";
import { render, act } from "@testing-library/react";
import { MobileBridgeAuthEmitter } from "@/components/mobile-bridge-auth-emitter";
import { SENTRY_CLERK_SLOW_INIT } from "@/lib/mobile-bridge-observability";

const mockCaptureMessage = jest.fn();
const mockEmitWebReady = jest.fn();
const mockEmitWebAuthState = jest.fn();

jest.mock("@clerk/nextjs", () => ({
  useAuth: jest.fn(),
}));

jest.mock("@sentry/nextjs", () => ({
  captureMessage: (...args: unknown[]) => mockCaptureMessage(...args),
}));

jest.mock("@/lib/mobile-bridge-events", () => ({
  emitWebReady: (...args: unknown[]) => mockEmitWebReady(...args),
  emitWebAuthStateWithIdentity: (...args: unknown[]) =>
    mockEmitWebAuthState(...args),
}));

import { useAuth } from "@clerk/nextjs";
const mockUseAuth = useAuth as jest.Mock;

describe("MobileBridgeAuthEmitter", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockCaptureMessage.mockClear();
    mockEmitWebReady.mockClear();
    mockEmitWebAuthState.mockClear();
    delete (window as { ReactNativeWebView?: unknown }).ReactNativeWebView;
  });

  afterEach(() => {
    jest.useRealTimers();
    delete (window as { ReactNativeWebView?: unknown }).ReactNativeWebView;
  });

  it("emits web.ready on mount and auth state when Clerk is loaded", () => {
    mockUseAuth.mockReturnValue({
      isLoaded: true,
      isSignedIn: true,
      userId: "user_123",
    });

    render(<MobileBridgeAuthEmitter />);

    expect(mockEmitWebReady).toHaveBeenCalledWith("/");
    expect(mockEmitWebAuthState).toHaveBeenCalledWith({
      isAuthenticated: true,
      clerkId: "user_123",
    });
  });

  it("does not emit auth state before Clerk loads", () => {
    mockUseAuth.mockReturnValue({
      isLoaded: false,
      isSignedIn: false,
      userId: null,
    });

    render(<MobileBridgeAuthEmitter />);

    expect(mockEmitWebReady).toHaveBeenCalled();
    expect(mockEmitWebAuthState).not.toHaveBeenCalled();
  });

  it("captures clerk_slow_init_in_webview when isLoaded takes over 3s inside WebView", () => {
    mockUseAuth.mockReturnValue({ isLoaded: false, isSignedIn: false });
    (window as { ReactNativeWebView?: unknown }).ReactNativeWebView = {
      postMessage: jest.fn(),
    };

    const { rerender } = render(<MobileBridgeAuthEmitter />);

    act(() => {
      jest.advanceTimersByTime(4000);
    });

    mockUseAuth.mockReturnValue({ isLoaded: true, isSignedIn: true });
    rerender(<MobileBridgeAuthEmitter />);

    expect(mockCaptureMessage).toHaveBeenCalledWith(
      SENTRY_CLERK_SLOW_INIT,
      expect.objectContaining({ level: "warning" })
    );
  });

  it("does NOT capture clerk_slow_init_in_webview when isLoaded resolves quickly", () => {
    mockUseAuth.mockReturnValue({ isLoaded: false, isSignedIn: false });
    (window as { ReactNativeWebView?: unknown }).ReactNativeWebView = {
      postMessage: jest.fn(),
    };

    const { rerender } = render(<MobileBridgeAuthEmitter />);

    act(() => {
      jest.advanceTimersByTime(500);
    });

    mockUseAuth.mockReturnValue({ isLoaded: true, isSignedIn: true });
    rerender(<MobileBridgeAuthEmitter />);

    expect(mockCaptureMessage).not.toHaveBeenCalledWith(
      SENTRY_CLERK_SLOW_INIT,
      expect.anything()
    );
  });

  it("does NOT capture clerk_slow_init_in_webview outside of WebView (no ReactNativeWebView)", () => {
    mockUseAuth.mockReturnValue({ isLoaded: false, isSignedIn: false });

    const { rerender } = render(<MobileBridgeAuthEmitter />);

    act(() => {
      jest.advanceTimersByTime(5000);
    });

    mockUseAuth.mockReturnValue({ isLoaded: true, isSignedIn: true });
    rerender(<MobileBridgeAuthEmitter />);

    expect(mockCaptureMessage).not.toHaveBeenCalledWith(
      SENTRY_CLERK_SLOW_INIT,
      expect.anything()
    );
  });

  it("fires clerk_slow_init_in_webview only once even when isSignedIn toggles after threshold", () => {
    mockUseAuth.mockReturnValue({ isLoaded: false, isSignedIn: false });
    (window as { ReactNativeWebView?: unknown }).ReactNativeWebView = {
      postMessage: jest.fn(),
    };

    const { rerender } = render(<MobileBridgeAuthEmitter />);

    act(() => {
      jest.advanceTimersByTime(4000);
    });

    mockUseAuth.mockReturnValue({ isLoaded: true, isSignedIn: true });
    rerender(<MobileBridgeAuthEmitter />);

    mockUseAuth.mockReturnValue({ isLoaded: true, isSignedIn: false });
    rerender(<MobileBridgeAuthEmitter />);

    mockUseAuth.mockReturnValue({ isLoaded: true, isSignedIn: true });
    rerender(<MobileBridgeAuthEmitter />);

    const calls = mockCaptureMessage.mock.calls.filter(
      ([name]) => name === SENTRY_CLERK_SLOW_INIT
    );
    expect(calls).toHaveLength(1);
  });
});
