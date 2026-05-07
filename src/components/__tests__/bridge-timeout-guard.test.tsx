import "@testing-library/jest-dom";
import { render, act } from "@testing-library/react";
import { BridgeTimeoutGuard } from "@/components/bridge-timeout-guard";
import { SENTRY_WEB_APP_STUCK } from "@/lib/mobile-bridge-observability";

const mockCaptureMessage = jest.fn();
const mockPostMessage = jest.fn();

jest.mock("@clerk/nextjs", () => ({
  useAuth: jest.fn(),
}));

jest.mock("@sentry/nextjs", () => ({
  captureMessage: (...args: unknown[]) => mockCaptureMessage(...args),
}));

import { useAuth } from "@clerk/nextjs";
const mockUseAuth = useAuth as jest.Mock;

describe("BridgeTimeoutGuard", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockCaptureMessage.mockClear();
    mockPostMessage.mockClear();
  });

  afterEach(() => {
    jest.useRealTimers();
    delete (window as { ReactNativeWebView?: unknown }).ReactNativeWebView;
  });

  it("does not emit when unmounted before 8s", () => {
    mockUseAuth.mockReturnValue({ isLoaded: false });
    (window as { ReactNativeWebView?: unknown }).ReactNativeWebView = {
      postMessage: mockPostMessage,
    };

    const { unmount } = render(<BridgeTimeoutGuard />);
    act(() => {
      jest.advanceTimersByTime(4000);
    });
    unmount();
    act(() => {
      jest.advanceTimersByTime(8000);
    });

    expect(mockPostMessage).not.toHaveBeenCalled();
    expect(mockCaptureMessage).not.toHaveBeenCalled();
  });

  it("emits web.app_stuck and captures Sentry after 8s when isLoaded is false", () => {
    mockUseAuth.mockReturnValue({ isLoaded: false });
    (window as { ReactNativeWebView?: unknown }).ReactNativeWebView = {
      postMessage: mockPostMessage,
    };

    render(<BridgeTimeoutGuard />);
    act(() => {
      jest.advanceTimersByTime(8000);
    });

    expect(mockPostMessage).toHaveBeenCalledWith(
      JSON.stringify({ type: "web.app_stuck", version: "1.0", payload: {} })
    );
    expect(mockCaptureMessage).toHaveBeenCalledWith(
      SENTRY_WEB_APP_STUCK,
      expect.objectContaining({
        level: "error",
        tags: { issue: SENTRY_WEB_APP_STUCK },
      })
    );
  });

  it("does not emit when isLoaded becomes true before 8s", () => {
    mockUseAuth.mockReturnValue({ isLoaded: false });
    (window as { ReactNativeWebView?: unknown }).ReactNativeWebView = {
      postMessage: mockPostMessage,
    };

    const { rerender } = render(<BridgeTimeoutGuard />);
    act(() => {
      jest.advanceTimersByTime(2000);
    });

    mockUseAuth.mockReturnValue({ isLoaded: true });
    rerender(<BridgeTimeoutGuard />);

    act(() => {
      jest.advanceTimersByTime(8000);
    });

    expect(mockPostMessage).not.toHaveBeenCalled();
  });

  it("is a no-op when ReactNativeWebView is not defined", () => {
    mockUseAuth.mockReturnValue({ isLoaded: false });

    render(<BridgeTimeoutGuard />);
    act(() => {
      jest.advanceTimersByTime(10000);
    });

    expect(mockPostMessage).not.toHaveBeenCalled();
    expect(mockCaptureMessage).not.toHaveBeenCalled();
  });

  it("does not crash when ReactNativeWebView is absent (no-op jsdom baseline)", () => {
    mockUseAuth.mockReturnValue({ isLoaded: false });

    expect(() => render(<BridgeTimeoutGuard />)).not.toThrow();
  });
});
