"use client";

import "@/app/globals.css";

import { useChat } from "@ai-sdk/react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowUp } from "react-feather";
import {
  Bell,
  Camera,
  CircleDollarSign,
  Goal,
  History,
  MessageCircle,
  Mic,
  PiggyBank,
  Plane,
  Plus,
  ScanSearch,
  ShoppingCart,
  Users,
  WalletCards,
  X,
  type LucideIcon,
} from "lucide-react";
import { usePostHog } from "posthog-js/react";
import { DefaultChatTransport, type ToolUIPart, type UIMessage } from "ai";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type TouchEvent,
  type WheelEvent,
} from "react";
import { useStickToBottom } from "use-stick-to-bottom";
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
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
import { Shimmer } from "@/components/ai-elements/shimmer";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { TELLER_AGENT_ANALYTICS } from "@/lib/analytics/teller-agent-events";
import { getTellerAgentToolLabel } from "@/lib/teller-agent/tool-labels";
import { cn } from "@/lib/utils";

type AgentChatPageProps = {
  api: string;
  isOpen?: boolean;
  placeholder?: string;
};

type TellerThread = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  metadata?: {
    active?: boolean;
    lastUserMessageAt?: string;
    selectedAt?: string;
    origin?: string;
  };
};

type QuickAction = {
  id: string;
  title: string;
  subtitle: string;
  icon: LucideIcon;
};

type ReasoningPart = {
  type: "reasoning";
  text: string;
  state?: "streaming" | "done";
};

const QUICK_ACTIONS: QuickAction[] = [
  {
    id: "pix",
    title: "Fazer PIX",
    subtitle: "Envie ou receba via Pix",
    icon: WalletCards,
  },
  {
    id: "financial-analysis",
    title: "Análise financeira",
    subtitle: "Entenda melhor sua vida financeira",
    icon: ScanSearch,
  },
  {
    id: "alerts",
    title: "Criar alertas",
    subtitle: "Receba avisos sobre suas finanças",
    icon: Bell,
  },
  {
    id: "goals",
    title: "Criar metas",
    subtitle: "Defina objetivos e acompanhe seu progresso",
    icon: Goal,
  },
  {
    id: "financial-planning",
    title: "Planejamento financeiro",
    subtitle: "Monte um plano para seus proximos passos",
    icon: PiggyBank,
  },
  {
    id: "billing",
    title: "Cobrança",
    subtitle: "Gere uma cobrança",
    icon: CircleDollarSign,
  },
  {
    id: "split-expenses",
    title: "Dividir gastos",
    subtitle: "Organize despesas com outras pessoas",
    icon: Users,
  },
  {
    id: "travel-planning",
    title: "Planejar viagem",
    subtitle: "Organize custos da sua próxima viagem",
    icon: Plane,
  },
  {
    id: "purchase-analysis",
    title: "Analisar compra",
    subtitle: "Compare preços e verifique se cabe no orçamento",
    icon: ShoppingCart,
  },
];

const COMPOSER_PLACEHOLDER = "Fale com a Teller";
const MAX_COMPOSER_LINES = 9;
const COMPOSER_LINE_HEIGHT = 24;
const COMPOSER_VERTICAL_PADDING = 12;
const SINGLE_LINE_COMPOSER_HEIGHT =
  COMPOSER_LINE_HEIGHT + COMPOSER_VERTICAL_PADDING * 2;
const UNAVAILABLE_QUICK_ACTION_IDS = new Set(["pix"]);
const CHAT_SEND_ERROR_MESSAGE =
  "Não consegui enviar sua mensagem. Tente novamente.";
const THREAD_OPERATION_ERROR_MESSAGE =
  "Não consegui atualizar suas conversas agora. Tente novamente.";
const THREAD_ACTION_CARD_CLASS =
  "flex h-20 min-w-0 flex-col items-center justify-center gap-2 rounded-2xl bg-secondary text-center text-[0.82rem] font-medium text-slate-500 transition-colors hover:bg-slate-200/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25";
const THREAD_VIEW_TRANSITION = {
  duration: 0.4,
  ease: [0.16, 1, 0.3, 1],
} as const;
const ACTIVE_STREAM_REHYDRATION_INTERVAL_MS = 5_000;
const PROGRESS_IDLE_DELAY_MS = 700;
const PROGRESS_TERMINAL_LOCK_MS = 1000;
const GET_USER_DATA_TOOL_TYPE = "tool-get_user_data";

type ToolState = NonNullable<ToolUIPart["state"]>;
type ProgressToolStatus = {
  id: string;
  label: string;
};

function getMessageText(message: UIMessage) {
  const maybeMessage = message as UIMessage & {
    content?: unknown;
    parts?: Array<{ type?: string; text?: unknown }>;
  };

  if (typeof maybeMessage.content === "string") {
    return maybeMessage.content;
  }

  return (
    maybeMessage.parts
      ?.flatMap(part =>
        part.type === "text" && typeof part.text === "string" ? [part.text] : []
      )
      .join(" ") ?? ""
  );
}

function getLatestUserMessage(messages: UIMessage[]) {
  return [...messages].reverse().find(message => message.role === "user");
}

function canApplyPersistedStreamMessages(
  currentMessages: UIMessage[],
  persistedMessages: UIMessage[]
) {
  const latestUserMessage = getLatestUserMessage(currentMessages);
  const latestUserId = latestUserMessage?.id;
  const latestUserText = latestUserMessage
    ? getMessageText(latestUserMessage).trim()
    : "";

  if (!latestUserText) {
    return false;
  }

  const persistedUserMessageIndex = latestUserId
    ? persistedMessages.findIndex(
        message => message.role === "user" && message.id === latestUserId
      )
    : persistedMessages.findLastIndex(
        message =>
          message.role === "user" &&
          getMessageText(message).trim() === latestUserText
      );

  if (persistedUserMessageIndex === -1) {
    return false;
  }

  let hasFinalAssistantText = false;
  let hasActiveToolPart = false;

  for (const message of persistedMessages.slice(
    persistedUserMessageIndex + 1
  )) {
    if (message.role !== "assistant") {
      continue;
    }

    for (const part of message.parts ?? []) {
      if (part.type === "text") {
        hasFinalAssistantText =
          hasFinalAssistantText ||
          (typeof part.text === "string" && part.text.trim().length > 0);
        continue;
      }

      if (!part.type?.startsWith("tool-")) {
        continue;
      }

      const toolPart = part as ToolUIPart;
      const isTerminalToolPart =
        toolPart.state === "output-available" ||
        toolPart.state === "output-error" ||
        toolPart.output !== undefined ||
        Boolean(toolPart.errorText);

      if (!isTerminalToolPart) {
        hasActiveToolPart = true;
      }
    }
  }

  return hasFinalAssistantText && !hasActiveToolPart;
}

function isNonEmptyReasoningPart(part: unknown): part is ReasoningPart {
  const candidate = part as Partial<ReasoningPart>;

  return (
    candidate.type === "reasoning" &&
    typeof candidate.text === "string" &&
    candidate.text.trim().length > 0
  );
}

function isGetUserDataToolPart(part: unknown): part is ToolUIPart {
  const candidate = part as Partial<ToolUIPart>;

  return candidate.type === GET_USER_DATA_TOOL_TYPE;
}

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
  const isGetUserDataTool = isGetUserDataToolPart(part);

  if (isRunningToolState(part.state)) {
    return isGetUserDataTool
      ? "Consultando seus dados financeiros"
      : "Executando ferramenta";
  }

  if (isTerminalSuccessToolState(part.state)) {
    return isGetUserDataTool
      ? "Dados financeiros carregados"
      : "Ferramenta concluída";
  }

  if (isTerminalErrorToolState(part.state)) {
    return isGetUserDataTool
      ? "Não consegui consultar seus dados financeiros"
      : "Não consegui executar a ferramenta";
  }

  return null;
}

function getToolProgressStatus(
  messages: Array<{ role: string; parts?: Array<unknown> }>
): { running: ProgressToolStatus | null; terminal: ProgressToolStatus | null } {
  const parts = messages.flatMap(message => message.parts ?? []);
  const runningTools: ProgressToolStatus[] = [];
  const terminalTools: ProgressToolStatus[] = [];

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
      runningTools.push(status);
      return;
    }

    terminalTools.push(status);
  });

  return {
    running: runningTools.at(-1) ?? null,
    terminal: terminalTools.at(-1) ?? null,
  };
}

function getAssistantTextSignature(
  messages: Array<{ role: string; parts?: Array<unknown> }>
) {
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

function getLatestAssistantTextState(
  messages: Array<{ role: string; parts?: Array<unknown> }>
) {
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

export function AgentChatPage({
  api,
  isOpen = true,
  placeholder = COMPOSER_PLACEHOLDER,
}: AgentChatPageProps) {
  const [input, setInput] = useState("");
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [readyThreadId, setReadyThreadId] = useState<string | null>(null);
  const [threads, setThreads] = useState<TellerThread[]>([]);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isQuickActionsOpen, setIsQuickActionsOpen] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [showTopFade, setShowTopFade] = useState(false);
  const [showBottomFade, setShowBottomFade] = useState(false);
  const [isComposerMultiline, setIsComposerMultiline] = useState(false);
  const [isComposerRecoveredAfterStream, setIsComposerRecoveredAfterStream] =
    useState(false);
  const [progressLabel, setProgressLabel] = useState<string | null>(null);
  const [terminalProgressLock, setTerminalProgressLock] =
    useState<ProgressToolStatus | null>(null);
  const [generationRunId, setGenerationRunId] = useState(0);
  const [composerTextareaStyle, setComposerTextareaStyle] =
    useState<CSSProperties>({
      height: `${SINGLE_LINE_COMPOSER_HEIGHT}px`,
      minHeight: `${SINGLE_LINE_COMPOSER_HEIGHT}px`,
      overflowY: "hidden",
    });
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const conversationStickToBottom = useStickToBottom({
    initial: "smooth",
    resize: "smooth",
  });
  const hasActiveGenerationRef = useRef(false);
  const progressMessageStartIndexRef = useRef(0);
  const progressSawInFlightStatusRef = useRef(false);
  const terminalProgressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const idleProgressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const lastTerminalProgressIdRef = useRef<string | null>(null);
  const scrollConversationToBottom = conversationStickToBottom.scrollToBottom;
  const shouldStickToBottomAfterSendRef = useRef(false);
  const lastConversationTouchYRef = useRef<number | null>(null);
  const posthog = usePostHog();
  const baseApi = api.replace(/\/$/, "");
  const shouldResolveThread = isOpen;
  const bootstrappedThreadIdsRef = useRef(new Set<string>());
  const activeThreadIdRef = useRef(activeThreadId);
  const readyThreadIdRef = useRef(readyThreadId);
  const isHistoryOpenRef = useRef(isHistoryOpen);

  const handleChatSendError = useCallback(() => {
    setSendError(CHAT_SEND_ERROR_MESSAGE);
  }, []);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api,
        prepareSendMessagesRequest: ({ messages }) => ({
          body: {
            messages,
            threadId: readyThreadIdRef.current,
          },
        }),
      }),
    [api]
  );

  const {
    messages,
    setMessages,
    sendMessage,
    status,
    stop,
    error: chatError,
    clearError,
  } = useChat({
    transport,
    onError: handleChatSendError,
  });
  const messagesRef = useRef(messages);
  const previousStatusRef = useRef(status);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    activeThreadIdRef.current = activeThreadId;
  }, [activeThreadId]);

  useEffect(() => {
    readyThreadIdRef.current = readyThreadId;
  }, [readyThreadId]);

  useEffect(() => {
    isHistoryOpenRef.current = isHistoryOpen;
  }, [isHistoryOpen]);

  useEffect(() => {
    if (chatError) {
      handleChatSendError();
    }
  }, [chatError, handleChatSendError]);

  const hydrateThreadMessages = useCallback(
    async (threadId: string, signal?: AbortSignal) => {
      const response = await fetch(
        `${baseApi}?threadId=${encodeURIComponent(threadId)}`,
        { cache: "no-store", signal }
      );

      if (!response.ok) {
        return [];
      }

      const hydratedMessages = await response.json();

      return Array.isArray(hydratedMessages) ? hydratedMessages : [];
    },
    [baseApi]
  );

  const bootstrapThread = useCallback(
    async (threadId: string, signal?: AbortSignal) => {
      if (bootstrappedThreadIdsRef.current.has(threadId)) {
        return;
      }

      bootstrappedThreadIdsRef.current.add(threadId);

      let bootstrapResponse: Response;

      try {
        bootstrapResponse = await fetch(`${baseApi}/bootstrap`, {
          method: "POST",
          signal,
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ threadId }),
        });
      } catch (error) {
        bootstrappedThreadIdsRef.current.delete(threadId);
        throw error;
      }

      if (!bootstrapResponse.ok) {
        bootstrappedThreadIdsRef.current.delete(threadId);
        return;
      }

      const bootstrapMessages = await bootstrapResponse.json();

      if (
        activeThreadIdRef.current === threadId &&
        messagesRef.current.length === 0
      ) {
        const nextBootstrapMessages = Array.isArray(bootstrapMessages)
          ? bootstrapMessages
          : [];
        messagesRef.current = nextBootstrapMessages;
        setMessages(nextBootstrapMessages);
      }
    },
    [baseApi, setMessages]
  );

  const activateThread = useCallback(
    async (threadId: string, signal?: AbortSignal) => {
      readyThreadIdRef.current = null;
      activeThreadIdRef.current = threadId;
      setReadyThreadId(null);
      setActiveThreadId(threadId);
      messagesRef.current = [];
      setMessages([]);
      const nextMessages = await hydrateThreadMessages(threadId, signal);

      if (activeThreadIdRef.current === threadId) {
        messagesRef.current = nextMessages;
        setMessages(nextMessages);
        readyThreadIdRef.current = threadId;
        setReadyThreadId(threadId);
      }

      if (nextMessages.length === 0) {
        await bootstrapThread(threadId, signal);
      }
    },
    [bootstrapThread, hydrateThreadMessages, setMessages]
  );

  useEffect(() => {
    if (!shouldResolveThread) {
      return;
    }

    const abortController = new AbortController();

    const resolveThread = async () => {
      try {
        const response = await fetch(`${baseApi}/threads/resolve`, {
          method: "POST",
          signal: abortController.signal,
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ entrypoint: "drawer" }),
        });

        if (!response.ok) {
          readyThreadIdRef.current = null;
          setReadyThreadId(null);
          setMessages([]);
          return;
        }

        const resolved = await response.json();
        const thread = resolved?.thread as TellerThread | null | undefined;

        if (!thread?.id) {
          activeThreadIdRef.current = null;
          readyThreadIdRef.current = null;
          setActiveThreadId(null);
          setReadyThreadId(null);
          setMessages([]);
          return;
        }

        await activateThread(thread.id, abortController.signal);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }

        if (messagesRef.current.length === 0) {
          setMessages([]);
        }
      }
    };

    void resolveThread();

    return () => {
      abortController.abort();
    };
  }, [activateThread, baseApi, setMessages, shouldResolveThread]);

  const hasInput = input.length > 0;
  const isReady =
    (status === "ready" || isComposerRecoveredAfterStream) &&
    !!activeThreadId &&
    readyThreadId === activeThreadId;
  const progressMessages = messages.slice(progressMessageStartIndexRef.current);
  const progressToolStatus = getToolProgressStatus(progressMessages);
  const assistantTextSignature = getAssistantTextSignature(progressMessages);
  const latestAssistantTextState = getLatestAssistantTextState(progressMessages);

  useLayoutEffect(() => {
    if (!shouldStickToBottomAfterSendRef.current) {
      return;
    }

    const animation = status === "ready" ? "smooth" : "instant";
    const scrollResult = scrollConversationToBottom({
      animation,
      ignoreEscapes: true,
      duration: status === "ready" ? undefined : 350,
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
  }, [messages, scrollConversationToBottom, status]);

  useEffect(() => {
    const previousStatus = previousStatusRef.current;

    previousStatusRef.current = status;

    if (previousStatus === "ready" || status !== "ready") {
      return;
    }

    const threadId = activeThreadIdRef.current;

    if (!threadId) {
      return;
    }

    const abortController = new AbortController();

    const rehydrateAfterStream = async () => {
      try {
        const persistedMessages = await hydrateThreadMessages(
          threadId,
          abortController.signal
        );

        if (activeThreadIdRef.current === threadId) {
          messagesRef.current = persistedMessages;
          setMessages(persistedMessages);
          setIsComposerRecoveredAfterStream(false);
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
      }
    };

    void rehydrateAfterStream();

    return () => {
      abortController.abort();
    };
  }, [activeThreadId, hydrateThreadMessages, setMessages, status]);

  useEffect(() => {
    if (status === "ready") {
      setIsComposerRecoveredAfterStream(false);
      return;
    }

    const threadId = activeThreadIdRef.current;

    if (!threadId) {
      return;
    }

    const abortController = new AbortController();
    let hasAppliedPersistedMessages = false;
    let isRehydratingActiveStream = false;

    const reconcileActiveStream = async () => {
      if (hasAppliedPersistedMessages || isRehydratingActiveStream) {
        return;
      }

      isRehydratingActiveStream = true;

      try {
        const persistedMessages = await hydrateThreadMessages(
          threadId,
          abortController.signal
        );

        if (
          activeThreadIdRef.current === threadId &&
          canApplyPersistedStreamMessages(
            messagesRef.current,
            persistedMessages
          )
        ) {
          hasAppliedPersistedMessages = true;
          messagesRef.current = persistedMessages;
          setMessages(persistedMessages);
          setIsComposerRecoveredAfterStream(true);
          void stop();
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
      } finally {
        isRehydratingActiveStream = false;
      }
    };

    const intervalId = window.setInterval(
      () => void reconcileActiveStream(),
      ACTIVE_STREAM_REHYDRATION_INTERVAL_MS
    );

    void reconcileActiveStream();

    return () => {
      window.clearInterval(intervalId);
      abortController.abort();
    };
  }, [activeThreadId, hydrateThreadMessages, setMessages, status, stop]);

  useEffect(() => {
    if (hasInput) {
      setIsQuickActionsOpen(false);
    }
  }, [hasInput]);

  useEffect(() => {
    if (!isReady) {
      progressSawInFlightStatusRef.current = true;
    }
  }, [isReady]);

  useEffect(() => {
    if (!hasActiveGenerationRef.current || !progressSawInFlightStatusRef.current) {
      return;
    }

    if (!isReady) {
      return;
    }

    if (terminalProgressTimerRef.current) {
      clearTimeout(terminalProgressTimerRef.current);
      terminalProgressTimerRef.current = null;
    }
    if (idleProgressTimerRef.current) {
      clearTimeout(idleProgressTimerRef.current);
      idleProgressTimerRef.current = null;
    }

    setProgressLabel(null);
    setTerminalProgressLock(null);
    hasActiveGenerationRef.current = false;
    progressSawInFlightStatusRef.current = false;
  }, [isReady]);

  useEffect(() => {
    return () => {
      if (terminalProgressTimerRef.current) {
        clearTimeout(terminalProgressTimerRef.current);
      }
      if (idleProgressTimerRef.current) {
        clearTimeout(idleProgressTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!hasActiveGenerationRef.current) {
      return;
    }

    if (progressToolStatus.running) {
      if (terminalProgressTimerRef.current) {
        clearTimeout(terminalProgressTimerRef.current);
        terminalProgressTimerRef.current = null;
      }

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
      if (terminalProgressTimerRef.current) {
        clearTimeout(terminalProgressTimerRef.current);
      }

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

    if (isReady && progressSawInFlightStatusRef.current) {
      setProgressLabel(null);
      hasActiveGenerationRef.current = false;
      progressSawInFlightStatusRef.current = false;
      return;
    }

    setProgressLabel(null);
    if (
      assistantTextSignature.trim().length > 0 &&
      latestAssistantTextState !== "streaming"
    ) {
      return;
    }

    if (idleProgressTimerRef.current) {
      clearTimeout(idleProgressTimerRef.current);
      idleProgressTimerRef.current = null;
    }

    idleProgressTimerRef.current = setTimeout(() => {
      idleProgressTimerRef.current = null;
      if (!hasActiveGenerationRef.current || terminalProgressTimerRef.current) {
        return;
      }

      setProgressLabel("Pensando");
    }, PROGRESS_IDLE_DELAY_MS);

    return () => {
      if (idleProgressTimerRef.current) {
        clearTimeout(idleProgressTimerRef.current);
        idleProgressTimerRef.current = null;
      }
    };
  }, [
    assistantTextSignature,
    generationRunId,
    isReady,
    latestAssistantTextState,
    progressToolStatus.running,
    terminalProgressLock,
  ]);

  const syncTextareaHeight = useCallback(() => {
    const textarea = textareaRef.current;

    if (!textarea) {
      return;
    }

    textarea.style.height = "0px";

    const styles = window.getComputedStyle(textarea);
    const lineHeight =
      Number.parseFloat(styles.lineHeight) || COMPOSER_LINE_HEIGHT;
    const paddingTop =
      Number.parseFloat(styles.paddingTop) || COMPOSER_VERTICAL_PADDING;
    const paddingBottom =
      Number.parseFloat(styles.paddingBottom) || COMPOSER_VERTICAL_PADDING;
    const borderTop = Number.parseFloat(styles.borderTopWidth) || 0;
    const borderBottom = Number.parseFloat(styles.borderBottomWidth) || 0;
    const minHeight =
      lineHeight + paddingTop + paddingBottom + borderTop + borderBottom;
    const maxHeight =
      lineHeight * MAX_COMPOSER_LINES +
      paddingTop +
      paddingBottom +
      borderTop +
      borderBottom;
    const nextHeight = Math.min(
      Math.max(textarea.scrollHeight + borderTop + borderBottom, minHeight),
      maxHeight
    );
    const nextIsMultiline = nextHeight > minHeight + 1;
    const nextOverflowY =
      textarea.scrollHeight + borderTop + borderBottom > maxHeight
        ? "auto"
        : "hidden";

    textarea.style.height = `${nextHeight}px`;
    textarea.style.overflowY = nextOverflowY;
    setIsComposerMultiline(nextIsMultiline);
    setComposerTextareaStyle({
      height: `${nextHeight}px`,
      minHeight: `${minHeight}px`,
      overflowY: nextOverflowY,
    });
  }, []);

  useLayoutEffect(() => {
    syncTextareaHeight();
  }, [input, syncTextareaHeight]);

  const updateScrollAffordances = useCallback(() => {
    const viewport = scrollAreaRef.current;

    if (!viewport) {
      setShowTopFade(false);
      setShowBottomFade(false);
      return;
    }

    const nextShowTopFade = viewport.scrollTop > 8;
    const nextShowBottomFade =
      viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop > 8;

    setShowTopFade(nextShowTopFade);
    setShowBottomFade(nextShowBottomFade);
  }, []);

  useEffect(() => {
    if (!isQuickActionsOpen) {
      return;
    }

    const viewport = scrollAreaRef.current;

    if (!viewport) {
      return;
    }

    updateScrollAffordances();
    viewport.addEventListener("scroll", updateScrollAffordances);
    window.addEventListener("resize", updateScrollAffordances);

    return () => {
      viewport.removeEventListener("scroll", updateScrollAffordances);
      window.removeEventListener("resize", updateScrollAffordances);
    };
  }, [isQuickActionsOpen, updateScrollAffordances]);

  const handleComposerMenuOpenChange = (nextOpen: boolean) => {
    setIsQuickActionsOpen(nextOpen);

    if (nextOpen) {
      posthog?.capture(TELLER_AGENT_ANALYTICS.composerMenuOpened, {
        surface: "drawer",
      });
    }
  };

  const handleQuickActionSelect = (action: QuickAction) => {
    if (UNAVAILABLE_QUICK_ACTION_IDS.has(action.id)) {
      return;
    }

    setInput(action.title);
    setIsQuickActionsOpen(false);
    posthog?.capture(TELLER_AGENT_ANALYTICS.composerOptionSelected, {
      surface: "drawer",
      optionId: action.id,
    });

    requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  };

  const handleSubmit = () => {
    if (!input.trim() || !isReady || !activeThreadId) {
      return;
    }

    setSendError(null);
    clearError();
    setIsComposerRecoveredAfterStream(false);
    shouldStickToBottomAfterSendRef.current = true;
    progressMessageStartIndexRef.current = messages.length;
    hasActiveGenerationRef.current = true;
    progressSawInFlightStatusRef.current = false;
    setProgressLabel(null);
    setTerminalProgressLock(null);
    lastTerminalProgressIdRef.current = null;
    setGenerationRunId(currentRunId => currentRunId + 1);
    if (terminalProgressTimerRef.current) {
      clearTimeout(terminalProgressTimerRef.current);
      terminalProgressTimerRef.current = null;
    }
    if (idleProgressTimerRef.current) {
      clearTimeout(idleProgressTimerRef.current);
      idleProgressTimerRef.current = null;
    }

    try {
      const sendResult = sendMessage({ text: input });
      void Promise.resolve(sendResult).catch(handleChatSendError);
    } catch {
      handleChatSendError();
    }

    setInput("");
    setIsHistoryOpen(false);
    setIsQuickActionsOpen(false);

    window.requestAnimationFrame(() => {
      if (!shouldStickToBottomAfterSendRef.current) {
        return;
      }

      void Promise.resolve(
        scrollConversationToBottom({
          animation: "instant",
          ignoreEscapes: true,
          duration: 350,
        })
      ).catch(() => undefined);
    });
  };

  const handleConversationWheel = (event: WheelEvent<HTMLDivElement>) => {
    if (event.deltaY < 0) {
      shouldStickToBottomAfterSendRef.current = false;
    }
  };

  const handleConversationTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    lastConversationTouchYRef.current = event.touches[0]?.clientY ?? null;
  };

  const handleConversationTouchMove = (event: TouchEvent<HTMLDivElement>) => {
    const nextTouchY = event.touches[0]?.clientY;

    if (nextTouchY == null || lastConversationTouchYRef.current == null) {
      lastConversationTouchYRef.current = nextTouchY ?? null;
      return;
    }

    if (nextTouchY > lastConversationTouchYRef.current + 4) {
      shouldStickToBottomAfterSendRef.current = false;
    }

    lastConversationTouchYRef.current = nextTouchY;
  };

  const handleConversationTouchEnd = () => {
    lastConversationTouchYRef.current = null;
  };

  const handleNewThread = async () => {
    try {
      setSendError(null);
      const response = await fetch(`${baseApi}/threads`, {
        method: "POST",
      });

      if (!response.ok) {
        setSendError(THREAD_OPERATION_ERROR_MESSAGE);
        console.error("[teller-agent][threads] Failed to create thread", {
          status: response.status,
        });
        return;
      }

      const payload = await response.json();
      const thread = payload?.thread as TellerThread | undefined;

      if (!thread?.id) {
        setSendError(THREAD_OPERATION_ERROR_MESSAGE);
        console.error(
          "[teller-agent][threads] Create thread response missing thread id"
        );
        return;
      }

      setIsHistoryOpen(false);
      setIsQuickActionsOpen(false);
      await activateThread(thread.id);
    } catch (error) {
      setSendError(THREAD_OPERATION_ERROR_MESSAGE);
      console.error("[teller-agent][threads] Failed to create thread", error);
      return;
    }
  };

  const handleHistoryOpen = async () => {
    try {
      setSendError(null);
      const response = await fetch(`${baseApi}/threads`);

      if (!response.ok) {
        setSendError(THREAD_OPERATION_ERROR_MESSAGE);
        console.error("[teller-agent][threads] Failed to list threads", {
          status: response.status,
        });
        return;
      }

      const payload = await response.json();
      setThreads(Array.isArray(payload?.threads) ? payload.threads : []);
      setIsQuickActionsOpen(false);
      isHistoryOpenRef.current = true;
      setIsHistoryOpen(true);
    } catch (error) {
      setSendError(THREAD_OPERATION_ERROR_MESSAGE);
      console.error("[teller-agent][threads] Failed to list threads", error);
      return;
    }
  };

  const handleHistoryClose = () => {
    isHistoryOpenRef.current = false;
    setIsHistoryOpen(false);
    setMessages(messagesRef.current);
  };

  const handleThreadSelect = async (threadId: string) => {
    try {
      setSendError(null);
      const response = await fetch(
        `${baseApi}/threads/${encodeURIComponent(threadId)}/select`,
        {
          method: "POST",
        }
      );

      if (!response.ok) {
        if (isHistoryOpenRef.current) {
          setSendError(THREAD_OPERATION_ERROR_MESSAGE);
        }
        console.error("[teller-agent][threads] Failed to select thread", {
          threadId,
          status: response.status,
        });
        return;
      }

      isHistoryOpenRef.current = false;
      setIsHistoryOpen(false);
      await activateThread(threadId);
    } catch (error) {
      if (isHistoryOpenRef.current) {
        setSendError(THREAD_OPERATION_ERROR_MESSAGE);
      }
      console.error("[teller-agent][threads] Failed to select thread", error);
      return;
    }
  };

  const handleTextareaKeyDown = (
    event: React.KeyboardEvent<HTMLTextAreaElement>
  ) => {
    if (
      event.key !== "Enter" ||
      event.shiftKey ||
      event.nativeEvent.isComposing
    ) {
      return;
    }

    event.preventDefault();
    handleSubmit();
  };

  return (
    <div
      className={cn(
        "relative flex size-full min-h-0 w-full flex-col p-0 md:p-6"
      )}
      data-layout="drawer"
    >
      <div className="flex h-full flex-col md:mx-auto md:w-full md:max-w-[40rem]">
        <AnimatePresence initial={false} mode="wait">
          {isHistoryOpen ? (
            <motion.div
              key="thread-history"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={THREAD_VIEW_TRANSITION}
              className="flex min-h-0 flex-1 flex-col px-4"
            >
              <div className="relative flex h-14 shrink-0 items-center justify-center">
                <button
                  type="button"
                  onClick={handleHistoryClose}
                  aria-label="Fechar histórico"
                  className="absolute left-0 inline-flex h-9 w-9 items-center justify-center rounded-full bg-secondary text-slate-700 transition-colors hover:bg-slate-200/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25"
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
                <h2 className="text-lg font-semibold text-slate-950">
                  Histórico
                </h2>
              </div>
              <div className="-mx-4 -mb-8 min-h-0 flex-1 space-y-2 overflow-y-auto px-4 pb-8 pt-10">
                {threads.length === 0 ? (
                  <p className="px-3 py-4 text-center text-sm text-muted-foreground">
                    Nenhuma conversa encontrada.
                  </p>
                ) : (
                  threads.map(thread => (
                    <button
                      key={thread.id}
                      type="button"
                      onClick={() => handleThreadSelect(thread.id)}
                      className={cn(
                        "flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl px-4 py-0 text-left text-sm transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25",
                        thread.id === activeThreadId ? "bg-secondary" : ""
                      )}
                    >
                      <span className="min-w-0 truncate">
                        {thread.title || "Nova conversa"}
                      </span>
                      {thread.metadata?.active ? (
                        <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[0.68rem] font-semibold text-primary">
                          Atual
                        </span>
                      ) : null}
                    </button>
                  ))
                )}
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="thread-chat"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={THREAD_VIEW_TRANSITION}
              className="flex min-h-0 flex-1 flex-col"
            >
              <Conversation
                className="min-h-0 flex-1"
                instance={conversationStickToBottom}
                onTouchEnd={handleConversationTouchEnd}
                onTouchMove={handleConversationTouchMove}
                onTouchStart={handleConversationTouchStart}
                onWheel={handleConversationWheel}
              >
                <ConversationContent>
                  {messages.map((message, messageIndex) => (
                    <div
                      key={message.id}
                      className={cn(messageIndex === 0 ? "pt-6" : "")}
                    >
                      {message.role === "assistant" ? (
                        <>
                          {message.parts
                            ?.filter(isNonEmptyReasoningPart)
                            .map((part, index) => (
                              <Reasoning
                                key={`${message.id}-reasoning-${index}`}
                                defaultOpen
                                isStreaming={part.state === "streaming"}
                              >
                                <ReasoningTrigger
                                  getThinkingMessage={() => "Raciocínio"}
                                />
                                <ReasoningContent>
                                  {part.text.trim()}
                                </ReasoningContent>
                              </Reasoning>
                            ))}
                        </>
                      ) : null}
                      {message.parts?.map((part, index) => {
                        if (part.type === "text") {
                          return (
                            <Message
                              key={`${message.id}-${index}`}
                              from={message.role}
                            >
                              <MessageContent className="group-[.is-user]:rounded-[1.5rem]">
                                <MessageResponse>{part.text}</MessageResponse>
                              </MessageContent>
                            </Message>
                          );
                        }

                        if (part.type?.startsWith("tool-")) {
                          return (
                            <Tool key={`${message.id}-${index}`}>
                              <ToolHeader
                                type={(part as ToolUIPart).type}
                                state={
                                  (part as ToolUIPart).state ||
                                  "output-available"
                                }
                                title={getTellerAgentToolLabel(part.type)}
                                className="cursor-pointer"
                              />
                              <ToolContent>
                                <ToolInput
                                  input={(part as ToolUIPart).input || {}}
                                />
                                <ToolOutput
                                  output={(part as ToolUIPart).output}
                                  errorText={(part as ToolUIPart).errorText}
                                />
                              </ToolContent>
                            </Tool>
                          );
                        }

                        return null;
                      })}
                    </div>
                  ))}
                  <AnimatePresence>
                    {progressLabel ? (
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
                          {progressLabel}
                        </Shimmer>
                      </motion.div>
                    ) : null}
                  </AnimatePresence>
                  <ConversationScrollButton />
                </ConversationContent>
              </Conversation>

              <Popover
                open={isQuickActionsOpen}
                onOpenChange={handleComposerMenuOpenChange}
              >
                <form
                  onSubmit={event => {
                    event.preventDefault();
                    handleSubmit();
                  }}
                  className="relative mt-4 w-full px-4 pb-2 md:mt-6"
                >
                  <div className="relative">
                    <AnimatePresence>
                      {isQuickActionsOpen ? (
                        <PopoverContent
                          forceMount
                          align="start"
                          side="top"
                          sideOffset={16}
                          portalled={false}
                          data-vaul-no-drag=""
                          className="mb-1 w-[min(100vw-2rem,26rem)] rounded-[2rem] border-white/70 bg-[linear-gradient(180deg,rgba(255,255,255,0.98)_0%,rgba(248,250,255,0.96)_100%)] p-2 shadow-[0_22px_60px_-32px_rgba(25,66,212,0.55),0_24px_48px_-24px_rgba(15,23,42,0.32)] backdrop-blur-xl"
                          onOpenAutoFocus={event => event.preventDefault()}
                        >
                          <div className="relative">
                            <div
                              aria-hidden="true"
                              className={cn(
                                "pointer-events-none absolute inset-x-0 top-0 z-10 h-12 rounded-t-[1.75rem] bg-gradient-to-b from-white via-white/95 to-transparent transition-opacity",
                                showTopFade ? "opacity-100" : "opacity-0"
                              )}
                            />
                            <div
                              aria-hidden="true"
                              className={cn(
                                "pointer-events-none absolute inset-x-0 bottom-0 z-10 h-10 rounded-b-[1.75rem] bg-gradient-to-t from-white via-white/90 to-transparent transition-opacity",
                                showBottomFade ? "opacity-100" : "opacity-0"
                              )}
                            />
                            <div
                              ref={scrollAreaRef}
                              data-vaul-no-drag=""
                              className="h-[26rem] overflow-y-auto overscroll-contain rounded-[1.75rem] pr-2 touch-pan-y"
                              style={{ WebkitOverflowScrolling: "touch" }}
                            >
                              <div className="grid grid-cols-3 gap-3 p-2 pb-5">
                                <button
                                  type="button"
                                  className={THREAD_ACTION_CARD_CLASS}
                                >
                                  <Camera
                                    className="h-6 w-6"
                                    strokeWidth={1.7}
                                  />
                                  <span>Câmera</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={handleNewThread}
                                  aria-label="Nova conversa"
                                  className={THREAD_ACTION_CARD_CLASS}
                                >
                                  <MessageCircle
                                    className="h-6 w-6"
                                    strokeWidth={1.7}
                                  />
                                  <span aria-hidden="true">Novo</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={handleHistoryOpen}
                                  className={THREAD_ACTION_CARD_CLASS}
                                >
                                  <History
                                    className="h-6 w-6"
                                    strokeWidth={1.7}
                                  />
                                  <span>Histórico</span>
                                </button>
                              </div>
                              <div className="space-y-1.5 px-2 pb-1">
                                {QUICK_ACTIONS.map(action => {
                                  const ActionIcon = action.icon;
                                  const isUnavailable =
                                    UNAVAILABLE_QUICK_ACTION_IDS.has(action.id);

                                  return (
                                    <button
                                      key={action.id}
                                      type="button"
                                      aria-disabled={isUnavailable}
                                      className={cn(
                                        "flex w-full items-start gap-3 rounded-[1.5rem] px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25",
                                        isUnavailable
                                          ? "cursor-default"
                                          : "hover:bg-primary/5"
                                      )}
                                      onClick={() =>
                                        handleQuickActionSelect(action)
                                      }
                                    >
                                      <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                                        <ActionIcon className="h-5 w-5" />
                                      </div>
                                      <div className="min-w-0">
                                        <div className="flex items-center gap-2">
                                          <p className="text-sm font-semibold text-slate-900">
                                            {action.title}
                                          </p>
                                          {action.id === "pix" ? (
                                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[0.65rem] font-semibold uppercase tracking-[0.08em] text-slate-500">
                                              Em breve
                                            </span>
                                          ) : null}
                                        </div>
                                        <p className="mt-0.5 text-sm leading-5 text-slate-500">
                                          {action.subtitle}
                                        </p>
                                      </div>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        </PopoverContent>
                      ) : null}
                    </AnimatePresence>

                    <div className="flex min-h-12 items-center gap-3">
                      {sendError ? (
                        <p
                          role="alert"
                          className="absolute -top-7 left-4 right-4 truncate text-sm text-destructive"
                        >
                          {sendError}
                        </p>
                      ) : null}
                      <AnimatePresence initial={false}>
                        {!hasInput ? (
                          <motion.div
                            key="quick-actions-trigger"
                            initial={{ opacity: 0, scale: 0.9, width: 0 }}
                            animate={{ opacity: 1, scale: 1, width: 46 }}
                            exit={{ opacity: 0, scale: 0.9, width: 0 }}
                            transition={{ duration: 0.16, ease: "easeOut" }}
                            className="shrink-0 overflow-hidden"
                          >
                            <PopoverTrigger asChild>
                              <button
                                type="button"
                                aria-label="Abrir ações rápidas"
                                data-testid="quick-actions-trigger"
                                data-state={
                                  isQuickActionsOpen ? "open" : "closed"
                                }
                                disabled={!isReady}
                                className="flex h-[2.85rem] w-[2.85rem] shrink-0 items-center justify-center rounded-full bg-secondary text-slate-500 transition-colors hover:bg-slate-200/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                <motion.span
                                  data-testid="quick-actions-trigger-icon"
                                  data-state={
                                    isQuickActionsOpen ? "open" : "closed"
                                  }
                                  className="relative flex h-7 w-7 items-center justify-center"
                                >
                                  <motion.span
                                    aria-hidden="true"
                                    animate={{
                                      opacity: isQuickActionsOpen ? 0 : 1,
                                      scale: isQuickActionsOpen ? 0.88 : 1,
                                      rotate: isQuickActionsOpen ? 45 : 0,
                                    }}
                                    transition={{
                                      duration: 0.18,
                                      ease: "easeOut",
                                    }}
                                    className="absolute inset-0 flex items-center justify-center"
                                  >
                                    <Plus
                                      className="h-6.9 w-6.9"
                                      strokeWidth={1.9}
                                    />
                                  </motion.span>
                                  <motion.span
                                    aria-hidden="true"
                                    animate={{
                                      opacity: isQuickActionsOpen ? 1 : 0,
                                      scale: isQuickActionsOpen ? 1 : 0.88,
                                      rotate: isQuickActionsOpen ? 0 : -45,
                                    }}
                                    transition={{
                                      duration: 0.18,
                                      ease: "easeOut",
                                    }}
                                    className="absolute inset-0 flex items-center justify-center"
                                  >
                                    <X className="h-6 w-6" strokeWidth={2.1} />
                                  </motion.span>
                                </motion.span>
                              </button>
                            </PopoverTrigger>
                          </motion.div>
                        ) : null}
                      </AnimatePresence>

                      <motion.div
                        layout
                        transition={{ duration: 0.2, ease: "easeOut" }}
                        className="min-w-0 flex-1"
                      >
                        <div
                          className={cn(
                            "flex gap-2 rounded-[2rem] bg-secondary px-4 transition-colors",
                            isComposerMultiline
                              ? "min-h-12 items-end"
                              : "h-12 items-center",
                            hasInput
                              ? "shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]"
                              : ""
                          )}
                        >
                          <Textarea
                            ref={textareaRef}
                            name="message"
                            rows={1}
                            onChange={event => setInput(event.target.value)}
                            onKeyDown={handleTextareaKeyDown}
                            className={cn(
                              "box-border flex-1 resize-none overflow-y-hidden border-0 bg-transparent px-0 py-3 text-base leading-6 text-slate-900 shadow-none placeholder:text-slate-400 focus-visible:ring-0 md:text-base md:leading-6",
                              isComposerMultiline ? "" : "h-12"
                            )}
                            style={composerTextareaStyle}
                            value={input}
                            placeholder={placeholder}
                            disabled={!isReady}
                          />

                          <motion.button
                            type={hasInput ? "submit" : "button"}
                            aria-hidden={!hasInput}
                            aria-label={
                              hasInput ? "Enviar mensagem" : undefined
                            }
                            data-testid={
                              hasInput ? "submit-button" : "microphone-button"
                            }
                            tabIndex={hasInput ? 0 : -1}
                            disabled={
                              hasInput ? !input.trim() || !isReady : true
                            }
                            animate={{
                              opacity: 1,
                              scale: 1,
                            }}
                            transition={{ duration: 0.16, ease: "easeOut" }}
                            className={cn(
                              "relative flex h-[2.28rem] w-[2.28rem] shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed",
                              hasInput && isComposerMultiline ? "mb-1.5" : "",
                              hasInput
                                ? "-mr-[0.5rem] bg-primary text-primary-foreground shadow-[0_14px_28px_-18px_rgba(25,66,212,0.95)] transition-transform hover:scale-[1.02] focus-visible:ring-primary/30 disabled:opacity-50"
                                : "-mr-[0.34rem] text-slate-500 focus-visible:ring-primary/25 disabled:opacity-100"
                            )}
                          >
                            <AnimatePresence initial={false} mode="popLayout">
                              {hasInput ? (
                                <motion.span
                                  key="send-icon"
                                  initial={{ opacity: 0, scale: 0.82, y: 2 }}
                                  animate={{ opacity: 1, scale: 1, y: 0 }}
                                  exit={{ opacity: 0, scale: 0.82, y: -2 }}
                                  transition={{
                                    duration: 0.14,
                                    ease: "easeOut",
                                  }}
                                  className="flex -translate-y-[1px] items-center justify-center"
                                >
                                  <ArrowUp size={22} strokeWidth={2.25} />
                                </motion.span>
                              ) : (
                                <motion.span
                                  key="mic-icon"
                                  initial={{ opacity: 0, scale: 0.82, y: 2 }}
                                  animate={{ opacity: 1, scale: 1, y: 0 }}
                                  exit={{ opacity: 0, scale: 0.82, y: -2 }}
                                  transition={{
                                    duration: 0.14,
                                    ease: "easeOut",
                                  }}
                                  className="flex items-center justify-center"
                                >
                                  <Mic className="h-[1.38rem] w-[1.38rem]" />
                                </motion.span>
                              )}
                            </AnimatePresence>
                          </motion.button>
                        </div>
                      </motion.div>
                    </div>
                  </div>
                </form>
              </Popover>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
