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
  const labels = TOOL_PROGRESS_LABELS[part.type] ?? FALLBACK_TOOL_PROGRESS_LABELS;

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

function getToolProgressStatus(messages: StreamingIndicatorMessage[]): {
  running: ProgressToolStatus | null;
  terminal: ProgressToolStatus | null;
} {
  const parts = messages.flatMap(message => message.parts ?? []);
  let runningTool: ProgressToolStatus | null = null;
  let terminalTool: ProgressToolStatus | null = null;

  parts.filter(isToolPart).forEach((part, index) => {
    const label = getToolProgressLabel(part);

    if (!label) {
      return;
    }

    const status = {
      id: `${part.toolCallId ?? index}-${part.type}-${part.state}`,
      label,
    };

    if (isRunningToolState(part.state)) {
      runningTool = status;
      return;
    }

    terminalTool = status;
  });

  return {
    running: runningTool,
    terminal: terminalTool,
  };
}

function getAssistantTextSignature(messages: StreamingIndicatorMessage[]) {
  return messages
    .filter(message => message.role === "assistant")
    .flatMap(message => message.parts ?? [])
    .filter(
      part =>
        (part as { type?: unknown }).type === "text" &&
        typeof (part as { text?: unknown }).text === "string"
    )
    .map(part => (part as { text: string }).text)
    .join("\n");
}

function getLatestAssistantTextState(messages: StreamingIndicatorMessage[]) {
  const latestTextPart = messages
    .filter(message => message.role === "assistant")
    .flatMap(message => message.parts ?? [])
    .filter(part => (part as { type?: unknown }).type === "text")
    .at(-1) as { state?: unknown } | undefined;

  if (
    latestTextPart?.state === "streaming" ||
    latestTextPart?.state === "done"
  ) {
    return latestTextPart.state;
  }

  return null;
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
  const isReady = status === "ready";
  const progressMessages = useMemo(
    () => messages.slice(messageStartIndex),
    [messageStartIndex, messages]
  );
  const progressToolStatus = getToolProgressStatus(progressMessages);
  const assistantTextSignature = getAssistantTextSignature(progressMessages);
  const latestAssistantTextState =
    getLatestAssistantTextState(progressMessages);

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
    if (!hasActiveGenerationRef.current || isReady) {
      return;
    }

    progressSawInFlightStatusRef.current = true;
  }, [isReady]);

  useEffect(() => {
    if (!hasActiveGenerationRef.current || !progressSawInFlightStatusRef.current) {
      return;
    }

    if (!isReady) {
      return;
    }

    clearTimer(terminalProgressTimerRef);
    clearTimer(idleProgressTimerRef);
    setProgressLabel(null);
    setTerminalProgressLock(null);
    hasActiveGenerationRef.current = false;
    progressSawInFlightStatusRef.current = false;
  }, [isReady]);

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

    if (progressToolStatus.running) {
      clearTimer(terminalProgressTimerRef);
      clearTimer(idleProgressTimerRef);
      setTerminalProgressLock(null);
      lastTerminalProgressIdRef.current = null;
      setProgressLabel(progressToolStatus.running.label);
      return;
    }

    if (
      progressToolStatus.terminal &&
      progressToolStatus.terminal.id !== terminalProgressLock?.id &&
      progressToolStatus.terminal.id !== lastTerminalProgressIdRef.current
    ) {
      clearTimer(terminalProgressTimerRef);
      clearTimer(idleProgressTimerRef);

      const nextTerminalLock = progressToolStatus.terminal;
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
    progressToolStatus.running,
    progressToolStatus.terminal,
    terminalProgressLock,
  ]);

  useEffect(() => {
    if (
      !hasActiveGenerationRef.current ||
      progressToolStatus.running ||
      terminalProgressLock
    ) {
      return;
    }

    setProgressLabel(null);
    if (
      assistantTextSignature.trim().length > 0 &&
      latestAssistantTextState !== "streaming"
    ) {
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
    assistantTextSignature,
    generationRunId,
    isReady,
    latestAssistantTextState,
    progressToolStatus.running,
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
