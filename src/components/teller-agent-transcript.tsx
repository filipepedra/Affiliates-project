"use client";

import { useMemo } from "react";
import type { ToolUIPart } from "ai";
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

function getToolState(state: string | undefined): ToolUIPart["state"] {
  return state && TOOL_STATES.has(state as ToolUIPart["state"])
    ? (state as ToolUIPart["state"])
    : "output-available";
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
    ? "mt-2"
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
  const chartPayload = useMemo(
    () => getChartPayloadFromPart(toolPart),
    [toolPart]
  );

  if (chartPayload) {
    return <TellerAgentChartCard payload={chartPayload} />;
  }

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

export function TellerAgentTranscript({
  messages,
  toolDebugMode,
  className,
}: TellerAgentTranscriptProps) {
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

                return (
                  <TellerAgentTranscriptToolPart
                    key={`${message.id}-${index}`}
                    toolPart={part}
                    toolDebugMode={toolDebugMode}
                    className={getToolSpacingClass(previousPart)}
                  />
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
