"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ToolUIPart } from "ai";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ChartNoAxesColumnIncreasingIcon,
  DatabaseIcon,
  FileSearchIcon,
  SearchIcon,
} from "lucide-react";
import {
  Message,
  MessageContent,
  MessageResponse,
} from "@/components/ai-elements/message";
import {
  Reasoning,
  ReasoningContent,
  ReasoningTrigger,
} from "@/components/ai-elements/reasoning";
import {
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolOutput,
} from "@/components/ai-elements/tool";
import {
  parseTellerAgentChartPayload,
  TellerAgentChartCard,
} from "@/components/teller-agent-chart-card";
import { isTellerAgentToolErrorMessage } from "@/lib/teller-agent/tool-errors";
import { getTellerAgentToolLabel } from "@/lib/teller-agent/tool-labels";
import { cn } from "@/lib/utils";

export type TellerAgentToolDebugMode = "summary" | "full";
export type TellerAgentToolDisplayMode =
  | "persistent_timeline"
  | "transient_user_sequence";

export type TellerAgentTranscriptPart = {
  type: string;
  text?: string;
  state?: string;
  toolCallId?: string;
  input?: unknown;
  output?: unknown;
  errorText?: string;
};

export type TellerAgentTranscriptMessage = {
  id: string;
  role: "user" | "assistant" | "system";
  text?: string;
  parts?: TellerAgentTranscriptPart[];
};

type TellerAgentTranscriptProps = {
  messages: TellerAgentTranscriptMessage[];
  toolDebugMode: TellerAgentToolDebugMode;
  toolDisplayMode?: TellerAgentToolDisplayMode;
  status?: string;
  generationRunId?: number;
  messageStartIndex?: number;
  className?: string;
};

const TOOL_STATES = new Set<ToolUIPart["state"]>([
  "approval-requested",
  "approval-responded",
  "input-available",
  "input-streaming",
  "output-available",
  "output-denied",
  "output-error",
]);

const RUNNING_TOOL_STATES = new Set<string>([
  "input-streaming",
  "input-available",
]);
const COMPLETED_TOOL_STATES = new Set<string>(["output-available"]);
const ERROR_TOOL_STATES = new Set<string>(["output-error", "output-denied"]);
const TERMINAL_TOOL_STATES = new Set<string>([
  ...COMPLETED_TOOL_STATES,
  ...ERROR_TOOL_STATES,
]);
const TRANSIENT_COMPLETION_DELAY_MS = 500;
const TRANSIENT_EXIT_STAGGER_MS = 80;
const TRANSIENT_TOOL_FADE_DURATION_SECONDS =
  process.env.NODE_ENV === "test" ? 0 : 0.2;

function getToolState(state: string | undefined): ToolUIPart["state"] {
  if (state === "error") {
    return "output-error";
  }

  if (state === "result") {
    return "output-available";
  }

  return state && TOOL_STATES.has(state as ToolUIPart["state"])
    ? (state as ToolUIPart["state"])
    : "output-available";
}

function isErrorOutput(output: unknown) {
  if (isTellerAgentToolErrorMessage(output)) {
    return true;
  }

  if (output === null || typeof output !== "object") {
    return false;
  }

  const record = output as { error?: unknown; ok?: unknown };

  return record.error === true || record.ok === false;
}

function getToolErrorTextFromOutput(output: unknown) {
  if (isTellerAgentToolErrorMessage(output)) {
    return output;
  }

  if (!isErrorOutput(output)) {
    return undefined;
  }

  const record = output as {
    message?: unknown;
    failure?: { message?: unknown };
  };

  if (typeof record.message === "string") {
    return record.message;
  }

  if (typeof record.failure?.message === "string") {
    return record.failure.message;
  }

  return "A ferramenta retornou erro.";
}

function getToolDisplayState(part: TellerAgentTranscriptPart) {
  const toolState = getToolState(part.state);

  if (
    toolState === "output-available" &&
    (Boolean(part.errorText) || isErrorOutput(part.output))
  ) {
    return "output-error";
  }

  return toolState;
}

function isRunningTool(part: TellerAgentTranscriptPart) {
  return RUNNING_TOOL_STATES.has(getToolDisplayState(part));
}

function isCompletedTool(part: TellerAgentTranscriptPart) {
  return COMPLETED_TOOL_STATES.has(getToolDisplayState(part));
}

function isErrorTool(part: TellerAgentTranscriptPart) {
  return ERROR_TOOL_STATES.has(getToolDisplayState(part));
}

function isTerminalTool(part: TellerAgentTranscriptPart) {
  return TERMINAL_TOOL_STATES.has(getToolDisplayState(part));
}

function isNonEmptyReasoningPart(part: TellerAgentTranscriptPart) {
  return (
    part.type === "reasoning" &&
    typeof part.text === "string" &&
    part.text.trim().length > 0
  );
}

function isTextPart(part: TellerAgentTranscriptPart) {
  return (
    part.type === "text" &&
    typeof part.text === "string" &&
    part.text.trim().length > 0
  );
}

function isToolPart(part: TellerAgentTranscriptPart) {
  return part.type.startsWith("tool-");
}

function isVisibleTranscriptPart(
  message: TellerAgentTranscriptMessage,
  part: TellerAgentTranscriptPart
) {
  return (
    (message.role === "assistant" && isNonEmptyReasoningPart(part)) ||
    isTextPart(part) ||
    isToolPart(part)
  );
}

function getPreviousVisiblePart(
  message: TellerAgentTranscriptMessage,
  parts: TellerAgentTranscriptPart[],
  currentIndex: number
) {
  for (let index = currentIndex - 1; index >= 0; index -= 1) {
    const previousPart = parts[index];

    if (previousPart && isVisibleTranscriptPart(message, previousPart)) {
      return previousPart;
    }
  }

  return null;
}

function getToolSpacingClass(previousPart: TellerAgentTranscriptPart | null) {
  return previousPart &&
    (isTextPart(previousPart) || isNonEmptyReasoningPart(previousPart))
    ? "mt-4"
    : undefined;
}

const TOOL_ICON_CLASS_NAME = "size-4 text-muted-foreground";

function getTellerAgentToolIcon(type: string) {
  if (type === "tool-get_user_data") {
    return <DatabaseIcon className={TOOL_ICON_CLASS_NAME} />;
  }

  if (type === "tool-build_chart") {
    return <ChartNoAxesColumnIncreasingIcon className={TOOL_ICON_CLASS_NAME} />;
  }

  if (type === "tool-firecrawl_search" || type === "tool-firecrawl_scrape") {
    return <SearchIcon className={TOOL_ICON_CLASS_NAME} />;
  }

  if (type === "tool-firecrawl_extract") {
    return <FileSearchIcon className={TOOL_ICON_CLASS_NAME} />;
  }

  return undefined;
}

function getPartKey(
  message: TellerAgentTranscriptMessage,
  messageIndex: number,
  part: TellerAgentTranscriptPart,
  partIndex: number
) {
  return `${message.id}:${messageIndex}:${part.toolCallId ?? partIndex}:${part.type}`;
}

type ChartPayloadCacheEntry = {
  state: string | undefined;
  input: unknown;
  output: unknown;
  payload: ReturnType<typeof parseTellerAgentChartPayload> | null;
};

const chartPayloadCache = new WeakMap<
  TellerAgentTranscriptPart,
  ChartPayloadCacheEntry
>();

function getChartPayloadFromPart(part: TellerAgentTranscriptPart) {
  const cached = chartPayloadCache.get(part);

  if (
    cached &&
    cached.state === part.state &&
    cached.input === part.input &&
    cached.output === part.output
  ) {
    return cached.payload;
  }

  const toolState = getToolState(part.state);
  const payload =
    part.type === "tool-build_chart" && toolState === "output-available"
      ? (parseTellerAgentChartPayload(part.output) ??
        parseTellerAgentChartPayload(part.input))
      : null;

  chartPayloadCache.set(part, {
    state: part.state,
    input: part.input,
    output: part.output,
    payload,
  });

  return payload;
}

function parseCompletedChartPayload(part: TellerAgentTranscriptPart) {
  return getChartPayloadFromPart(part);
}

function getMessageParts(message: TellerAgentTranscriptMessage) {
  return message.parts?.length
    ? message.parts
    : message.text
      ? [{ type: "text", text: message.text }]
      : [];
}

type FlatTranscriptPart = {
  key: string;
  message: TellerAgentTranscriptMessage;
  messageIndex: number;
  part: TellerAgentTranscriptPart;
  partIndex: number;
};

type RenderableTranscriptMessage = {
  message: TellerAgentTranscriptMessage;
  messageIndex: number;
  parts: TellerAgentTranscriptPart[];
};

type PartSequencingFlags = {
  hasLaterAssistantText: boolean;
  hasLaterRunningTool: boolean;
  hasEarlierRemovableCompletedTool: boolean;
};

type PartSequencingCache = {
  signature: string;
  flagsByKey: Map<string, PartSequencingFlags>;
};

const STABLE_ARRAY_SIGNATURE_SEPARATOR = "\u001f";
const STABLE_FIELD_SIGNATURE_SEPARATOR = "\u001e";

function useStableStringArrayBySignature(values: string[]) {
  const signature = values.join(STABLE_ARRAY_SIGNATURE_SEPARATOR);
  const stableValuesRef = useRef({ signature, values });

  if (stableValuesRef.current.signature !== signature) {
    stableValuesRef.current = { signature, values };
  }

  return stableValuesRef.current.values;
}

function getPartSequencingSignature(
  flatParts: FlatTranscriptPart[],
  hasActiveTransientGeneration: boolean,
  messageStartIndex: number
) {
  return flatParts
    .map(item =>
      [
        item.key,
        item.message.role,
        item.messageIndex >= messageStartIndex ? "current" : "historical",
        isTextPart(item.part) ? "text" : "not-text",
        isToolPart(item.part) ? "tool" : "not-tool",
        isRunningTool(item.part) ? "running" : "not-running",
        hasActiveTransientGeneration && isCompletedTool(item.part)
          ? "completed"
          : "not-completed",
        parseCompletedChartPayload(item.part) ? "chart" : "not-chart",
      ].join(STABLE_FIELD_SIGNATURE_SEPARATOR)
    )
    .join(STABLE_ARRAY_SIGNATURE_SEPARATOR);
}

function getRenderableMessages(
  messages: TellerAgentTranscriptMessage[],
  toolDisplayMode: TellerAgentToolDisplayMode
): RenderableTranscriptMessage[] {
  const renderableMessages = messages.map((message, messageIndex) => ({
    message,
    messageIndex,
    parts: getMessageParts(message),
  }));

  if (toolDisplayMode !== "transient_user_sequence") {
    return renderableMessages;
  }

  const firstChartPartByTurnStartIndex = new Map<number, string>();
  let currentTurnStartIndex = 0;

  renderableMessages.forEach(({ message, messageIndex, parts }) => {
    if (message.role === "user") {
      currentTurnStartIndex = messageIndex;
    }

    if (message.role !== "assistant") {
      return;
    }

    if (firstChartPartByTurnStartIndex.has(currentTurnStartIndex)) {
      return;
    }

    const firstChartPartIndex = parts.findIndex(part =>
      Boolean(getChartPayloadFromPart(part))
    );

    if (firstChartPartIndex !== -1) {
      const firstChartPart = parts[firstChartPartIndex];

      if (firstChartPart) {
        firstChartPartByTurnStartIndex.set(
          currentTurnStartIndex,
          getPartKey(message, messageIndex, firstChartPart, firstChartPartIndex)
        );
      }
    }
  });

  if (firstChartPartByTurnStartIndex.size === 0) {
    return renderableMessages;
  }

  currentTurnStartIndex = 0;

  return renderableMessages.map(({ message, messageIndex, parts }) => {
    if (message.role === "user") {
      currentTurnStartIndex = messageIndex;
    }

    const firstChartPartKey = firstChartPartByTurnStartIndex.get(
      currentTurnStartIndex
    );

    if (!firstChartPartKey || message.role !== "assistant") {
      return { message, messageIndex, parts };
    }

    return {
      message,
      messageIndex,
      parts: parts.filter(
        (part, partIndex) =>
          part.type !== "tool-build_chart" ||
          getPartKey(message, messageIndex, part, partIndex) ===
            firstChartPartKey
      ),
    };
  });
}

function flattenParts(
  renderableMessages: RenderableTranscriptMessage[]
): FlatTranscriptPart[] {
  return renderableMessages.flatMap(({ message, messageIndex, parts }) =>
    parts.map((part, partIndex) => ({
      key: getPartKey(message, messageIndex, part, partIndex),
      message,
      messageIndex,
      part,
      partIndex,
    }))
  );
}

type TellerAgentTranscriptToolPartProps = {
  toolPart: TellerAgentTranscriptPart;
  toolDebugMode: TellerAgentToolDebugMode;
  className?: string;
};

function TellerAgentTranscriptToolPart({
  toolPart,
  toolDebugMode,
  className,
}: TellerAgentTranscriptToolPartProps) {
  const toolState = getToolDisplayState(toolPart);
  const isFullDebug = toolDebugMode === "full";

  if (!isFullDebug) {
    return (
      <div className={cn("not-prose mb-4 w-full rounded-md border", className)}>
        <ToolHeader
          type={toolPart.type as ToolUIPart["type"]}
          state={toolState}
          title={getTellerAgentToolLabel(toolPart.type)}
          icon={getTellerAgentToolIcon(toolPart.type)}
          isInteractive={false}
        />
      </div>
    );
  }

  return (
    <Tool className={className}>
      <ToolHeader
        type={toolPart.type as ToolUIPart["type"]}
        state={toolState}
        title={getTellerAgentToolLabel(toolPart.type)}
        icon={getTellerAgentToolIcon(toolPart.type)}
        className="cursor-pointer [&>div:first-child>*:last-child]:ml-auto [&>div:first-child]:flex-1"
      />
      <ToolContent>
        <ToolInput input={toolPart.input || {}} />
        <ToolOutput
          output={toolPart.output}
          errorText={
            toolPart.errorText ?? getToolErrorTextFromOutput(toolPart.output)
          }
        />
      </ToolContent>
    </Tool>
  );
}

export function TellerAgentTranscript({
  messages,
  toolDebugMode,
  toolDisplayMode = "persistent_timeline",
  status,
  generationRunId = 0,
  messageStartIndex = 0,
  className,
}: TellerAgentTranscriptProps) {
  const shouldReduceMotion = useReducedMotion();
  const isTerminalGenerationStatus = status === "ready" || status === "error";
  const hasActiveTransientGeneration =
    toolDisplayMode === "transient_user_sequence" &&
    generationRunId > 0 &&
    !isTerminalGenerationStatus;
  const renderableMessages = useMemo(
    () => getRenderableMessages(messages, toolDisplayMode),
    [messages, toolDisplayMode]
  );
  const flatParts = useMemo(
    () => flattenParts(renderableMessages),
    [renderableMessages]
  );
  const transientToolParts = useMemo(
    () =>
      flatParts.filter(
        item =>
          hasActiveTransientGeneration &&
          item.message.role === "assistant" &&
          item.messageIndex >= messageStartIndex &&
          isToolPart(item.part)
      ),
    [flatParts, hasActiveTransientGeneration, messageStartIndex]
  );
  const partSequencingCacheRef = useRef<PartSequencingCache | null>(null);
  const partSequencingSignature = useMemo(
    () =>
      getPartSequencingSignature(
        flatParts,
        hasActiveTransientGeneration,
        messageStartIndex
      ),
    [flatParts, hasActiveTransientGeneration, messageStartIndex]
  );
  const partSequencingByKey = useMemo(() => {
    if (partSequencingCacheRef.current?.signature === partSequencingSignature) {
      return partSequencingCacheRef.current.flagsByKey;
    }

    const flagsByKey = new Map<string, PartSequencingFlags>();
    let hasLaterAssistantText = false;
    let hasLaterRunningTool = false;

    for (let index = flatParts.length - 1; index >= 0; index -= 1) {
      const item = flatParts[index];

      flagsByKey.set(item.key, {
        hasLaterAssistantText,
        hasLaterRunningTool,
        hasEarlierRemovableCompletedTool: false,
      });

      if (item.message.role === "user") {
        hasLaterAssistantText = false;
        hasLaterRunningTool = false;
        continue;
      }

      if (item.message.role !== "assistant") {
        continue;
      }

      if (isTextPart(item.part)) {
        hasLaterAssistantText = true;
      }

      if (isToolPart(item.part) && isRunningTool(item.part)) {
        hasLaterRunningTool = true;
      }
    }

    let hasEarlierRemovableCompletedTool = false;

    flatParts.forEach(item => {
      if (item.message.role === "user") {
        hasEarlierRemovableCompletedTool = false;
      }

      const flags = flagsByKey.get(item.key);

      if (flags) {
        flags.hasEarlierRemovableCompletedTool =
          hasEarlierRemovableCompletedTool;
      }

      if (
        hasActiveTransientGeneration &&
        item.message.role === "assistant" &&
        item.messageIndex >= messageStartIndex &&
        isToolPart(item.part) &&
        isCompletedTool(item.part) &&
        !parseCompletedChartPayload(item.part)
      ) {
        hasEarlierRemovableCompletedTool = true;
      }
    });

    partSequencingCacheRef.current = {
      signature: partSequencingSignature,
      flagsByKey,
    };

    return flagsByKey;
  }, [
    flatParts,
    hasActiveTransientGeneration,
    messageStartIndex,
    partSequencingSignature,
  ]);
  const hasRunningTransientTool = transientToolParts.some(item =>
    isRunningTool(item.part)
  );
  const hasTransientTool = transientToolParts.length > 0;
  const rawRemovableCompletedToolKeys = useMemo(
    () =>
      transientToolParts
        .filter(
          item =>
            isCompletedTool(item.part) && !parseCompletedChartPayload(item.part)
        )
        .map(item => item.key),
    [transientToolParts]
  );
  const removableCompletedToolKeys = useStableStringArrayBySignature(
    rawRemovableCompletedToolKeys
  );
  const rawRemovableErrorToolKeys = useMemo(
    () =>
      transientToolParts
        .filter(item => {
          const flags = partSequencingByKey.get(item.key);

          return (
            isErrorTool(item.part) &&
            (flags?.hasLaterAssistantText || flags?.hasLaterRunningTool)
          );
        })
        .map(item => item.key),
    [partSequencingByKey, transientToolParts]
  );
  const removableErrorToolKeys = useStableStringArrayBySignature(
    rawRemovableErrorToolKeys
  );
  const allTransientToolsTerminal =
    hasTransientTool &&
    transientToolParts.every(item => isTerminalTool(item.part));
  const shouldDelayAssistantTextPart = (partKey: string) =>
    toolDisplayMode === "transient_user_sequence" &&
    Boolean(partSequencingByKey.get(partKey)?.hasEarlierRemovableCompletedTool);
  const scheduledErrorToolHideKeysRef = useRef<Set<string>>(new Set());
  const errorToolHideTimersRef = useRef<number[]>([]);
  const [hiddenTransientToolKeys, setHiddenTransientToolKeys] = useState<
    Set<string>
  >(new Set());

  useEffect(() => {
    errorToolHideTimersRef.current.forEach(timer => window.clearTimeout(timer));
    errorToolHideTimersRef.current = [];
    scheduledErrorToolHideKeysRef.current = new Set();
    setHiddenTransientToolKeys(new Set());
  }, [generationRunId]);

  useEffect(
    () => () => {
      errorToolHideTimersRef.current.forEach(timer =>
        window.clearTimeout(timer)
      );
    },
    []
  );

  useEffect(() => {
    if (
      toolDisplayMode !== "transient_user_sequence" ||
      !allTransientToolsTerminal ||
      hasRunningTransientTool ||
      removableCompletedToolKeys.length === 0
    ) {
      return undefined;
    }

    const timers = removableCompletedToolKeys.map((key, index) =>
      window.setTimeout(
        () => {
          setHiddenTransientToolKeys(previous => {
            const next = new Set(previous);
            next.add(key);
            return next;
          });
        },
        TRANSIENT_COMPLETION_DELAY_MS + index * TRANSIENT_EXIT_STAGGER_MS
      )
    );

    return () => timers.forEach(timer => window.clearTimeout(timer));
  }, [
    allTransientToolsTerminal,
    hasRunningTransientTool,
    removableCompletedToolKeys,
    toolDisplayMode,
  ]);

  useEffect(() => {
    if (
      toolDisplayMode !== "transient_user_sequence" ||
      removableErrorToolKeys.length === 0
    ) {
      return undefined;
    }

    const keysToHide = removableErrorToolKeys.filter(
      key => !scheduledErrorToolHideKeysRef.current.has(key)
    );
    keysToHide.forEach(key => scheduledErrorToolHideKeysRef.current.add(key));

    const timers = keysToHide.map((key, index) =>
      window.setTimeout(
        () => {
          setHiddenTransientToolKeys(previous => {
            const next = new Set(previous);
            next.add(key);
            return next;
          });
        },
        TRANSIENT_COMPLETION_DELAY_MS + index * TRANSIENT_EXIT_STAGGER_MS
      )
    );
    errorToolHideTimersRef.current.push(...timers);

    return () => {
      timers.forEach(timer => window.clearTimeout(timer));
      errorToolHideTimersRef.current = errorToolHideTimersRef.current.filter(
        timer => !timers.includes(timer)
      );
      keysToHide.forEach(key =>
        scheduledErrorToolHideKeysRef.current.delete(key)
      );
    };
  }, [removableErrorToolKeys, toolDisplayMode]);

  const allRemovableCompletedToolsHidden = removableCompletedToolKeys.every(
    key => hiddenTransientToolKeys.has(key)
  );
  const currentTurnMessages = renderableMessages.slice(messageStartIndex);
  const shouldReservePendingAssistantSlot =
    hasActiveTransientGeneration &&
    currentTurnMessages.some(({ message }) => message.role === "user") &&
    !currentTurnMessages.some(({ message }) => message.role === "assistant");

  return (
    <div
      className={cn(
        "mx-auto flex w-full max-w-[40rem] flex-col gap-8",
        className
      )}
      data-testid="conversation-messages"
    >
      {renderableMessages.map(({ message, messageIndex, parts }) => {
        return (
          <div
            key={message.id}
            className={cn(messageIndex === 0 ? "pt-6" : "")}
          >
            {parts.map((part, index) => {
              const partKey = getPartKey(message, messageIndex, part, index);
              const isTransientUserPart =
                toolDisplayMode === "transient_user_sequence" &&
                message.role === "assistant";
              const isActiveTransientPart =
                isTransientUserPart &&
                hasActiveTransientGeneration &&
                messageIndex >= messageStartIndex;

              if (
                message.role === "assistant" &&
                isNonEmptyReasoningPart(part)
              ) {
                return (
                  <Reasoning
                    key={`${message.id}-reasoning-${index}`}
                    defaultOpen
                    isStreaming={part.state === "streaming"}
                  >
                    <ReasoningTrigger getThinkingMessage={() => "Raciocínio"} />
                    <ReasoningContent>
                      <MessageResponse>{part.text?.trim()}</MessageResponse>
                    </ReasoningContent>
                  </Reasoning>
                );
              }

              if (part.type === "text" && typeof part.text === "string") {
                if (
                  isActiveTransientPart &&
                  shouldDelayAssistantTextPart(partKey) &&
                  !allRemovableCompletedToolsHidden
                ) {
                  return null;
                }

                const isAssistantMessage = message.role === "assistant";

                return (
                  <Message
                    key={`${message.id}-${index}`}
                    from={message.role}
                    className={isAssistantMessage ? "max-w-full" : undefined}
                  >
                    <MessageContent
                      className={cn(
                        "group-[.is-user]:rounded-[1.5rem]",
                        isAssistantMessage
                          ? "group-[.is-assistant]:w-full"
                          : null
                      )}
                    >
                      <MessageResponse
                        className={
                          isAssistantMessage
                            ? "[&_[data-streamdown=table-wrapper]]:w-full"
                            : undefined
                        }
                      >
                        {part.text}
                      </MessageResponse>
                    </MessageContent>
                  </Message>
                );
              }

              if (isToolPart(part)) {
                const previousPart = getPreviousVisiblePart(
                  message,
                  parts,
                  index
                );
                const chartPayload = parseCompletedChartPayload(part);
                const shouldRenderPersistentToolCard =
                  toolDisplayMode === "persistent_timeline";
                const partSequencing = partSequencingByKey.get(partKey);
                const shouldRenderActiveTransientToolCard =
                  isActiveTransientPart &&
                  !hiddenTransientToolKeys.has(partKey) &&
                  (isRunningTool(part) ||
                    (isCompletedTool(part) && !chartPayload) ||
                    isErrorTool(part));
                const shouldRenderInactiveTransientToolCard =
                  isTransientUserPart &&
                  !isActiveTransientPart &&
                  !hiddenTransientToolKeys.has(partKey) &&
                  !chartPayload &&
                  (isErrorTool(part)
                    ? !partSequencing?.hasLaterAssistantText &&
                      !partSequencing?.hasLaterRunningTool
                    : !isCompletedTool(part) ||
                      !partSequencing?.hasLaterAssistantText ||
                      part.type === "tool-build_chart");
                const shouldRenderToolCard =
                  shouldRenderPersistentToolCard ||
                  shouldRenderActiveTransientToolCard ||
                  shouldRenderInactiveTransientToolCard;
                const shouldRenderChartCard = !!chartPayload;

                const toolCard = shouldRenderToolCard ? (
                  <TellerAgentTranscriptToolPart
                    toolPart={part}
                    toolDebugMode={toolDebugMode}
                    className={getToolSpacingClass(previousPart)}
                  />
                ) : null;

                return (
                  <div key={`${message.id}-${index}`}>
                    <AnimatePresence initial={isActiveTransientPart}>
                      {shouldRenderToolCard ? (
                        <motion.div
                          key={partKey}
                          initial={
                            isActiveTransientPart ? { opacity: 0 } : false
                          }
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          transition={{
                            duration: shouldReduceMotion
                              ? 0
                              : TRANSIENT_TOOL_FADE_DURATION_SECONDS,
                            ease: "easeInOut",
                          }}
                        >
                          {toolCard}
                        </motion.div>
                      ) : null}
                    </AnimatePresence>
                    {shouldRenderChartCard ? (
                      <TellerAgentChartCard payload={chartPayload} />
                    ) : null}
                  </div>
                );
              }

              return null;
            })}
          </div>
        );
      })}
      {shouldReservePendingAssistantSlot ? (
        <div aria-hidden="true" data-testid="pending-assistant-slot" />
      ) : null}
    </div>
  );
}
