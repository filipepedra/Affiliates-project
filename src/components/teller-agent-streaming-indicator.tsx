"use client";

import { AnimatePresence, motion } from "framer-motion";
import type { ToolUIPart } from "ai";
import { useEffect, useMemo, useRef, useState } from "react";
import { Shimmer } from "@/components/ai-elements/shimmer";

const PROGRESS_IDLE_DELAY_MS = 700;
const PROGRESS_TERMINAL_LOCK_MS = 1000;
const GET_USER_DATA_TOOL_TYPE = "tool-get_user_data";
const WEB_SEARCH_TOOL_TYPE = "tool-web_search";
const FALLBACK_TOOL_PROGRESS_LABELS = {
  start: "Executando ferramenta",
  success: "Ferramenta concluída",
  error: "Não consegui executar a ferramenta",
};
const TOOL_PROGRESS_LABELS: Record<
  string,
  typeof FALLBACK_TOOL_PROGRESS_LABELS
> = {
  [GET_USER_DATA_TOOL_TYPE]: {
    start: "Consultando seus dados financeiros",
    success: "Dados financeiros carregados",
    error: "Não consegui consultar seus dados financeiros",
  },
  [WEB_SEARCH_TOOL_TYPE]: {
    start: "Buscando informações na internet",
    success: "Resultados da internet carregados",
    error: "Não consegui buscar na internet",
  },
  "tool-firecrawl_search": {
    start: "Buscando informações na internet",
    success: "Resultados da internet carregados",
    error: "Não consegui buscar na internet",
  },
  "tool-firecrawl_scrape": {
    start: "Buscando informações na internet",
    success: "Resultados da internet carregados",
    error: "Não consegui buscar na internet",
  },
  "tool-firecrawl_extract": {
    start: "Buscando informações na internet",
    success: "Resultados da internet carregados",
    error: "Não consegui buscar na internet",
  },
};

type ToolState = NonNullable<ToolUIPart["state"]>;
type ProgressToolStatus = {
  id: string;
  label: string;
};
type StreamingIndicatorMessage = {
  role: string;
  parts?: Array<unknown>;
};

function isToolPart(part: unknown): part is ToolUIPart {
  const candidate = part as Partial<ToolUIPart>;

  return (
    typeof candidate.type === "string" && candidate.type.startsWith("tool-")
  );
}

function isRunningToolState(state: ToolState | undefined) {
  return state === "input-streaming" || state === "input-available";
}

function isTerminalSuccessToolState(state: ToolState | undefined) {
  return state === "output-available";
}

function isTerminalErrorToolState(state: ToolState | undefined) {
  return state === "output-error" || state === "output-denied";
}

function getToolProgressLabel(part: ToolUIPart) {
  const labels =
    TOOL_PROGRESS_LABELS[part.type] ?? FALLBACK_TOOL_PROGRESS_LABELS;

  if (isRunningToolState(part.state)) {
    return labels.start;
  }

  if (isTerminalSuccessToolState(part.state)) {
    return labels.success;
  }

  if (isTerminalErrorToolState(part.state)) {
    return labels.error;
  }

  return null;
}

function getProgressState(messages: StreamingIndicatorMessage[]): {
  toolStatus: {
    running: ProgressToolStatus | null;
    terminal: ProgressToolStatus | null;
  };
  hasAssistantText: boolean;
  latestAssistantTextState: "streaming" | "done" | null;
} {
  let runningTool: ProgressToolStatus | null = null;
  let terminalTool: ProgressToolStatus | null = null;
  let hasAssistantText = false;
  let latestAssistantTextState: "streaming" | "done" | null = null;
  let partIndex = 0;

  messages.forEach(message => {
    (message.parts ?? []).forEach(part => {
      if (isToolPart(part)) {
        const label = getToolProgressLabel(part);

        if (label) {
          const status = {
            id: `${part.toolCallId ?? partIndex}-${part.type}-${part.state}`,
            label,
          };

          if (isRunningToolState(part.state)) {
            runningTool = status;
          } else {
            terminalTool = status;
          }
        }
      }

      if (
        message.role === "assistant" &&
        (part as { type?: unknown }).type === "text"
      ) {
        const textPart = part as { text?: unknown; state?: unknown };

        if (
          typeof textPart.text === "string" &&
          textPart.text.trim().length > 0
        ) {
          hasAssistantText = true;
        }

        latestAssistantTextState =
          textPart.state === "streaming" || textPart.state === "done"
            ? textPart.state
            : null;
      }

      partIndex += 1;
    });
  });

  return {
    toolStatus: {
      running: runningTool,
      terminal: terminalTool,
    },
    hasAssistantText,
    latestAssistantTextState,
  };
}

function clearTimer(timerRef: {
  current: ReturnType<typeof setTimeout> | null;
}) {
  if (!timerRef.current) {
    return;
  }

  clearTimeout(timerRef.current);
  timerRef.current = null;
}

type UseTellerAgentStreamingIndicatorProps = {
  messages: StreamingIndicatorMessage[];
  status: string;
  generationRunId: number;
  messageStartIndex: number;
};

export function useTellerAgentStreamingIndicator({
  messages,
  status,
  generationRunId,
  messageStartIndex,
}: UseTellerAgentStreamingIndicatorProps) {
  const [progressLabel, setProgressLabel] = useState<string | null>(null);
  const [terminalProgressLock, setTerminalProgressLock] =
    useState<ProgressToolStatus | null>(null);
  const hasActiveGenerationRef = useRef(false);
  const progressSawInFlightStatusRef = useRef(false);
  const terminalProgressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const idleProgressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const lastTerminalProgressIdRef = useRef<string | null>(null);
  const previousGenerationRunIdRef = useRef(generationRunId);
  const isTerminalStatus = status === "ready" || status === "error";
  const progressMessages = useMemo(
    () => messages.slice(messageStartIndex),
    [messageStartIndex, messages]
  );
  const {
    toolStatus: progressToolStatus,
    hasAssistantText,
    latestAssistantTextState,
  } = useMemo(() => getProgressState(progressMessages), [progressMessages]);
  const runningToolId = progressToolStatus.running?.id ?? null;
  const runningToolLabel = progressToolStatus.running?.label ?? null;
  const terminalToolId = progressToolStatus.terminal?.id ?? null;
  const terminalToolLabel = progressToolStatus.terminal?.label ?? null;

  useEffect(() => {
    if (
      generationRunId === 0 ||
      previousGenerationRunIdRef.current === generationRunId
    ) {
      return;
    }

    previousGenerationRunIdRef.current = generationRunId;
    hasActiveGenerationRef.current = true;
    progressSawInFlightStatusRef.current = false;
    lastTerminalProgressIdRef.current = null;
    clearTimer(terminalProgressTimerRef);
    clearTimer(idleProgressTimerRef);
    setProgressLabel(null);
    setTerminalProgressLock(null);
  }, [generationRunId]);

  useEffect(() => {
    if (!hasActiveGenerationRef.current || isTerminalStatus) {
      return;
    }

    progressSawInFlightStatusRef.current = true;
  }, [isTerminalStatus]);

  useEffect(() => {
    if (
      !hasActiveGenerationRef.current ||
      !progressSawInFlightStatusRef.current
    ) {
      return;
    }

    if (!isTerminalStatus) {
      return;
    }

    clearTimer(terminalProgressTimerRef);
    clearTimer(idleProgressTimerRef);
    setProgressLabel(null);
    setTerminalProgressLock(null);
    hasActiveGenerationRef.current = false;
    progressSawInFlightStatusRef.current = false;
  }, [isTerminalStatus]);

  useEffect(() => {
    return () => {
      clearTimer(terminalProgressTimerRef);
      clearTimer(idleProgressTimerRef);
    };
  }, []);

  useEffect(() => {
    if (!hasActiveGenerationRef.current) {
      return;
    }

    if (runningToolId && runningToolLabel) {
      clearTimer(terminalProgressTimerRef);
      clearTimer(idleProgressTimerRef);
      setTerminalProgressLock(null);
      lastTerminalProgressIdRef.current = null;
      setProgressLabel(runningToolLabel);
      return;
    }

    if (
      terminalToolId &&
      terminalToolLabel &&
      terminalToolId !== terminalProgressLock?.id &&
      terminalToolId !== lastTerminalProgressIdRef.current
    ) {
      clearTimer(terminalProgressTimerRef);
      clearTimer(idleProgressTimerRef);

      const nextTerminalLock = {
        id: terminalToolId,
        label: terminalToolLabel,
      };
      lastTerminalProgressIdRef.current = nextTerminalLock.id;
      setTerminalProgressLock(nextTerminalLock);
      setProgressLabel(nextTerminalLock.label);
      terminalProgressTimerRef.current = setTimeout(() => {
        terminalProgressTimerRef.current = null;
        setTerminalProgressLock(currentLock =>
          currentLock?.id === nextTerminalLock.id ? null : currentLock
        );
        setProgressLabel(currentLabel =>
          currentLabel === nextTerminalLock.label ? null : currentLabel
        );
      }, PROGRESS_TERMINAL_LOCK_MS);
      return;
    }

    if (terminalProgressLock) {
      setProgressLabel(terminalProgressLock.label);
    }
  }, [
    runningToolId,
    runningToolLabel,
    terminalProgressLock,
    terminalToolId,
    terminalToolLabel,
  ]);

  useEffect(() => {
    if (
      !hasActiveGenerationRef.current ||
      runningToolId ||
      terminalProgressLock
    ) {
      return;
    }

    setProgressLabel(null);
    if (hasAssistantText && latestAssistantTextState !== "streaming") {
      return;
    }

    clearTimer(idleProgressTimerRef);
    idleProgressTimerRef.current = setTimeout(() => {
      idleProgressTimerRef.current = null;
      if (!hasActiveGenerationRef.current || terminalProgressTimerRef.current) {
        return;
      }

      setProgressLabel("Pensando");
    }, PROGRESS_IDLE_DELAY_MS);

    return () => {
      clearTimer(idleProgressTimerRef);
    };
  }, [
    generationRunId,
    hasAssistantText,
    isTerminalStatus,
    latestAssistantTextState,
    runningToolId,
    terminalProgressLock,
  ]);

  return progressLabel;
}

type TellerAgentStreamingIndicatorProps = {
  label: string | null;
};

export function TellerAgentStreamingIndicator({
  label,
}: TellerAgentStreamingIndicatorProps) {
  return (
    <AnimatePresence>
      {label ? (
        <motion.div
          key="teller-agent-progress"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22, ease: "easeOut" }}
          className="translate-x-[3px] text-sm text-muted-foreground"
          data-testid="teller-agent-progress"
        >
          <Shimmer
            as="span"
            className="text-sm [--color-background:hsl(var(--background))] [--color-muted-foreground:hsl(var(--muted-foreground))]"
          >
            {label}
          </Shimmer>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
