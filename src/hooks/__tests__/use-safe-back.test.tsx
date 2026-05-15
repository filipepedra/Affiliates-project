import "@testing-library/jest-dom";

import { renderHook, act } from "@testing-library/react";

const push = jest.fn();
const back = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push, back }),
}));

import { useSafeBack } from "@/hooks/use-safe-back";

describe("useSafeBack", () => {
  const originalHistory = window.history;

  beforeEach(() => {
    push.mockClear();
    back.mockClear();
  });

  afterEach(() => {
    Object.defineProperty(window, "history", {
      value: originalHistory,
      configurable: true,
    });
  });

  function setHistoryLength(length: number) {
    Object.defineProperty(window, "history", {
      value: { ...originalHistory, length },
      configurable: true,
    });
  }

  it("calls router.back when window.history.length > 1", () => {
    setHistoryLength(3);
    const { result } = renderHook(() => useSafeBack());

    act(() => result.current());

    expect(back).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();
  });

  it("falls back to router.push('/') when window.history.length <= 1", () => {
    setHistoryLength(1);
    const { result } = renderHook(() => useSafeBack());

    act(() => result.current());

    expect(push).toHaveBeenCalledWith("/");
    expect(back).not.toHaveBeenCalled();
  });

  it("uses provided fallback when given", () => {
    setHistoryLength(1);
    const { result } = renderHook(() => useSafeBack("/home"));

    act(() => result.current());

    expect(push).toHaveBeenCalledWith("/home");
  });
});
