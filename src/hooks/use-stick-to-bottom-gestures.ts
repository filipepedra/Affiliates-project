"use client";

import type { ChatStatus, UIMessage } from "ai";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type TouchEvent,
  type WheelEvent,
} from "react";
import { useStickToBottom } from "use-stick-to-bottom";

const ACTIVE_SCROLL_DURATION_MS = 350;
const TOUCH_SCROLL_ESCAPE_DELTA_PX = 4;
const WHEEL_SCROLL_ESCAPE_DELTA_Y = 0;

type UseStickToBottomGesturesOptions = {
  messages: UIMessage[];
  status: ChatStatus;
};

export function useStickToBottomGestures({
  messages,
  status,
}: UseStickToBottomGesturesOptions) {
  const conversationStickToBottom = useStickToBottom({
    initial: "smooth",
    resize: "smooth",
  });
  const scrollConversationToBottom = conversationStickToBottom.scrollToBottom;
  const shouldStickToBottomAfterSendRef = useRef(false);
  const lastConversationTouchYRef = useRef<number | null>(null);
  const triggerScrollFrameRef = useRef<number | null>(null);

  const cancelPendingTriggerScroll = useCallback(() => {
    if (triggerScrollFrameRef.current === null) {
      return;
    }

    window.cancelAnimationFrame(triggerScrollFrameRef.current);
    triggerScrollFrameRef.current = null;
  }, []);

  useEffect(() => cancelPendingTriggerScroll, [cancelPendingTriggerScroll]);

  useLayoutEffect(() => {
    if (!shouldStickToBottomAfterSendRef.current) {
      return;
    }

    const animation = status === "ready" ? "smooth" : "instant";
    const scrollResult = scrollConversationToBottom({
      animation,
      ignoreEscapes: true,
      duration: status === "ready" ? undefined : ACTIVE_SCROLL_DURATION_MS,
    });

    void Promise.resolve(scrollResult).catch(() => undefined);

    if (status !== "ready") {
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      if (!shouldStickToBottomAfterSendRef.current) {
        return;
      }

      void Promise.resolve(
        scrollConversationToBottom({
          animation: "smooth",
          ignoreEscapes: true,
        })
      ).catch(() => undefined);
      shouldStickToBottomAfterSendRef.current = false;
    });

    return () => window.cancelAnimationFrame(frame);
  }, [messages.length, scrollConversationToBottom, status]);

  const triggerSendScroll = useCallback(() => {
    shouldStickToBottomAfterSendRef.current = true;

    cancelPendingTriggerScroll();

    triggerScrollFrameRef.current = window.requestAnimationFrame(() => {
      triggerScrollFrameRef.current = null;

      if (!shouldStickToBottomAfterSendRef.current) {
        return;
      }

      void Promise.resolve(
        scrollConversationToBottom({
          animation: "instant",
          ignoreEscapes: true,
          duration: ACTIVE_SCROLL_DURATION_MS,
        })
      ).catch(() => undefined);
    });
  }, [cancelPendingTriggerScroll, scrollConversationToBottom]);

  const handleConversationWheel = useCallback(
    (event: WheelEvent<HTMLDivElement>) => {
      if (event.deltaY < WHEEL_SCROLL_ESCAPE_DELTA_Y) {
        shouldStickToBottomAfterSendRef.current = false;
      }
    },
    []
  );

  const handleConversationTouchStart = useCallback(
    (event: TouchEvent<HTMLDivElement>) => {
      lastConversationTouchYRef.current = event.touches[0]?.clientY ?? null;
    },
    []
  );

  const handleConversationTouchMove = useCallback(
    (event: TouchEvent<HTMLDivElement>) => {
      const nextTouchY = event.touches[0]?.clientY;

      if (nextTouchY == null || lastConversationTouchYRef.current == null) {
        lastConversationTouchYRef.current = nextTouchY ?? null;
        return;
      }

      if (
        nextTouchY >
        lastConversationTouchYRef.current + TOUCH_SCROLL_ESCAPE_DELTA_PX
      ) {
        shouldStickToBottomAfterSendRef.current = false;
      }

      lastConversationTouchYRef.current = nextTouchY;
    },
    []
  );

  const handleConversationTouchEnd = useCallback(() => {
    lastConversationTouchYRef.current = null;
  }, []);

  return {
    conversationStickToBottom,
    triggerSendScroll,
    handleConversationWheel,
    handleConversationTouchStart,
    handleConversationTouchMove,
    handleConversationTouchEnd,
  };
}
