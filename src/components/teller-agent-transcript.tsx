"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ToolUIPart } from "ai";
import { AnimatePresence, motion } from "framer-motion";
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
const TRANSIENT_EXIT_DURATION_SECONDS =
  process.env.NODE_ENV === "test" ? 0 : 0.16;

function getToolState(state: string | undefined): ToolUIPart["state"] {
  return state && TOOL_STATES.has(state as ToolUIPart["state"])
    ? (state as ToolUIPart["state"])
    : "output-available";
}

function getToolStateKey(part: TellerAgentTranscriptPart) {
  return getToolState(part.state);
}

function isRunningTool(part: TellerAgentTranscriptPart) {
  return RUNNING_TOOL_STATES.has(getToolStateKey(part));
}

function isCompletedTool(part: TellerAgentTranscriptPart) {
  return COMPLETED_TOOL_STATES.has(getToolStateKey(part));
}

function isErrorTool(part: TellerAgentTranscriptPart) {
  return ERROR_TOOL_STATES.has(getToolStateKey(part));
}

function isTerminalTool(part: TellerAgentTranscriptPart) {
  return TERMINAL_TOOL_STATES.has(getToolStateKey(part));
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

function getChartPayloadFromPart(part: TellerAgentTranscriptPart) {
  const toolState = getToolState(part.state);

  if (part.type !== "tool-build_chart" || toolState !== "output-available") {
    return null;
  }

  return (
    parseTellerAgentChartPayload(part.output) ??
    parseTellerAgentChartPayload(part.input)
  );
}

function parseCompletedChartPayload(part: TellerAgentTranscriptPart) {
  return getChartPayloadFromPart(part);
}

function getRenderableParts(message: TellerAgentTranscriptMessage) {
  const parts = message.parts?.length
    ? message.parts
    : message.text
      ? [{ type: "text", text: message.text }]
      : [];

  if (message.role !== "assistant") {
    return parts;
  }

  const firstRenderableChartIndex = parts.findIndex(part =>
    Boolean(getChartPayloadFromPart(part))
  );

  if (firstRenderableChartIndex === -1) {
    return parts;
  }

  return parts.filter(
    (part, index) =>
      part.type !== "tool-build_chart" || index === firstRenderableChartIndex
  );
}

type FlatTranscriptPart = {
  key: string;
  message: TellerAgentTranscriptMessage;
  messageIndex: number;
  part: TellerAgentTranscriptPart;
  partIndex: number;
};

function flattenParts(messages: TellerAgentTranscriptMessage[]) {
  return messages.flatMap((message, messageIndex) =>
    getRenderableParts(message).map((part, partIndex) => ({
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
  const toolState = getToolState(toolPart.state);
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
        <ToolOutput output={toolPart.output} errorText={toolPart.errorText} />
      </ToolContent>
    </Tool>
  );
}

export function TellerAgentTranscript({
  messages,
  toolDebugMode,
  toolDisplayMode = "persistent_timeline",
  generationRunId = 0,
  messageStartIndex = 0,
  className,
}: TellerAgentTranscriptProps) {
  const flatParts = useMemo(() => flattenParts(messages), [messages]);
  const transientToolParts = useMemo(
    () =>
      flatParts.filter(
        item =>
          toolDisplayMode === "transient_user_sequence" &&
          generationRunId > 0 &&
          item.message.role === "assistant" &&
          item.messageIndex >= messageStartIndex &&
          isToolPart(item.part)
      ),
    [flatParts, generationRunId, messageStartIndex, toolDisplayMode]
  );
  const hasRunningTransientTool = transientToolParts.some(item =>
    isRunningTool(item.part)
  );
  const hasTransientTool = transientToolParts.length > 0;
  const hasLaterAssistantPart = (
    item: FlatTranscriptPart,
    predicate: (part: TellerAgentTranscriptPart) => boolean
  ) =>
    flatParts.some(
      candidate =>
        candidate.message.role === "assistant" &&
        predicate(candidate.part) &&
        (candidate.messageIndex > item.messageIndex ||
          (candidate.messageIndex === item.messageIndex &&
            candidate.partIndex > item.partIndex))
    );
  const hasLaterAssistantText = (item: FlatTranscriptPart) =>
    hasLaterAssistantPart(item, isTextPart);
  const hasLaterRunningTool = (item: FlatTranscriptPart) =>
    hasLaterAssistantPart(
      item,
      part => isToolPart(part) && isRunningTool(part)
    );
  const removableCompletedToolKeys = transientToolParts
    .filter(
      item =>
        isCompletedTool(item.part) && !parseCompletedChartPayload(item.part)
    )
    .map(item => item.key);
  const removableErrorToolKeys = transientToolParts
    .filter(
      item =>
        isErrorTool(item.part) &&
        (hasLaterAssistantText(item) || hasLaterRunningTool(item))
    )
    .map(item => item.key);
  const allTransientToolsTerminal =
    hasTransientTool &&
    transientToolParts.every(item => isTerminalTool(item.part));
  const shouldDelayAssistantTextPart = (
    messageIndex: number,
    partIndex: number
  ) =>
    toolDisplayMode === "transient_user_sequence" &&
    transientToolParts.some(
      item =>
        isCompletedTool(item.part) &&
        !parseCompletedChartPayload(item.part) &&
        (item.messageIndex < messageIndex ||
          (item.messageIndex === messageIndex && item.partIndex < partIndex))
    );
  const scheduledErrorToolHideKeysRef = useRef<Set<string>>(new Set());
  const errorToolHideTimersRef = useRef<ReturnType<typeof window.setTimeout>[]>(
    []
  );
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
    removableCompletedToolKeys.join("|"),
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

    return undefined;
  }, [removableErrorToolKeys.join("|"), toolDisplayMode]);

  const allRemovableCompletedToolsHidden = removableCompletedToolKeys.every(
    key => hiddenTransientToolKeys.has(key)
  );

  return (
    <div
      className={cn(
        "mx-auto flex w-full max-w-[40rem] flex-col gap-8",
        className
      )}
      data-testid="conversation-messages"
    >
      {messages.map((message, messageIndex) => {
        const parts = getRenderableParts(message);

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
                generationRunId > 0 &&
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
                  shouldDelayAssistantTextPart(messageIndex, index) &&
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
                const shouldRenderActiveTransientToolCard =
                  isActiveTransientPart &&
                  !hiddenTransientToolKeys.has(partKey) &&
                  (isRunningTool(part) ||
                    (isCompletedTool(part) && !chartPayload) ||
                    isErrorTool(part));
                const shouldRenderInactiveTransientToolCard =
                  isTransientUserPart &&
                  !isActiveTransientPart &&
                  (!isCompletedTool(part) ||
                    !hasLaterAssistantText({
                      key: partKey,
                      message,
                      messageIndex,
                      part,
                      partIndex: index,
                    }) ||
                    (part.type === "tool-build_chart" && !chartPayload));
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
                    {process.env.NODE_ENV === "test" ? (
                      toolCard
                    ) : (
                      <AnimatePresence initial={false}>
                        {shouldRenderToolCard ? (
                          <motion.div
                            key={partKey}
                            initial={{ opacity: 1, y: 0 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -4 }}
                            transition={{
                              duration: TRANSIENT_EXIT_DURATION_SECONDS,
                            }}
                          >
                            {toolCard}
                          </motion.div>
                        ) : null}
                      </AnimatePresence>
                    )}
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
    </div>
  );
}
