import type { UIMessage } from "ai";
import { act, renderHook } from "@testing-library/react";

import { useStickToBottomGestures } from "./use-stick-to-bottom-gestures";

const scrollToBottomMock = jest.fn();
const useStickToBottomMock = jest.fn(() => ({
  scrollToBottom: scrollToBottomMock,
}));

jest.mock("use-stick-to-bottom", () => ({
  useStickToBottom: () => useStickToBottomMock(),
}));

function message(id: string) {
  return {
    id,
    role: "user",
    parts: [{ type: "text", text: id }],
  } as UIMessage;
}

describe("useStickToBottomGestures", () => {
  let rafCallbacks: Array<FrameRequestCallback | undefined>;
  let requestAnimationFrameSpy: jest.SpyInstance<
    number,
    [FrameRequestCallback]
  >;
  let cancelAnimationFrameSpy: jest.SpyInstance<void, [number]>;

  beforeEach(() => {
    scrollToBottomMock.mockClear();
    useStickToBottomMock.mockClear();
    rafCallbacks = [];
    requestAnimationFrameSpy = jest
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation(callback => {
        rafCallbacks.push(callback);
        return rafCallbacks.length;
      });
    cancelAnimationFrameSpy = jest
      .spyOn(window, "cancelAnimationFrame")
      .mockImplementation(frameId => {
        rafCallbacks[frameId - 1] = undefined;
      });
  });

  afterEach(() => {
    requestAnimationFrameSpy.mockRestore();
    cancelAnimationFrameSpy.mockRestore();
  });

  function flushAnimationFrame(frameId: number) {
    const callback = rafCallbacks[frameId - 1];
    callback?.(performance.now());
  }

  it("cancels pending send scroll when the user wheels upward before the frame fires", () => {
    const { result } = renderHook(() =>
      useStickToBottomGestures({ messages: [message("1")], status: "ready" })
    );

    act(() => {
      result.current.triggerSendScroll();
      result.current.handleConversationWheel({ deltaY: -1 } as Parameters<
        typeof result.current.handleConversationWheel
      >[0]);
      flushAnimationFrame(1);
    });

    expect(scrollToBottomMock).not.toHaveBeenCalled();
  });

  it("cancels pending send scroll when a touch move exceeds the upward escape threshold", () => {
    const { result } = renderHook(() =>
      useStickToBottomGestures({ messages: [message("1")], status: "ready" })
    );

    act(() => {
      result.current.triggerSendScroll();
      result.current.handleConversationTouchStart({
        touches: [{ clientY: 100 }],
      } as unknown as Parameters<
        typeof result.current.handleConversationTouchStart
      >[0]);
      result.current.handleConversationTouchMove({
        touches: [{ clientY: 105 }],
      } as unknown as Parameters<
        typeof result.current.handleConversationTouchMove
      >[0]);
      flushAnimationFrame(1);
    });

    expect(scrollToBottomMock).not.toHaveBeenCalled();
  });

  it("cancels a pending triggerSendScroll frame on unmount", () => {
    const { result, unmount } = renderHook(() =>
      useStickToBottomGestures({ messages: [message("1")], status: "ready" })
    );

    act(() => {
      result.current.triggerSendScroll();
    });

    unmount();

    expect(cancelAnimationFrameSpy).toHaveBeenCalledWith(1);
    act(() => flushAnimationFrame(1));
    expect(scrollToBottomMock).not.toHaveBeenCalled();
  });
});
