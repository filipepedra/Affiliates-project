"use client";

import "@/app/globals.css";

import { useChat } from "@ai-sdk/react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowUp } from "react-feather";
import {
  Bell,
  CircleDollarSign,
  Goal,
  Mic,
  PiggyBank,
  Plus,
  ScanSearch,
  Users,
  WalletCards,
  X,
  type LucideIcon,
} from "lucide-react";
import { usePostHog } from "posthog-js/react";
import { DefaultChatTransport, type ToolUIPart } from "ai";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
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
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolOutput,
} from "@/components/ai-elements/tool";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { TELLER_AGENT_ANALYTICS } from "@/lib/analytics/teller-agent-events";
import { cn } from "@/lib/utils";

type AgentChatPageProps = {
  api: string;
  layout?: "page" | "drawer";
  placeholder?: string;
};

type QuickAction = {
  id: string;
  title: string;
  subtitle: string;
  icon: LucideIcon;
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
    subtitle: "Receba avisos importantes no momento certo",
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
];

const COMPOSER_PLACEHOLDER = "Fale com a Teller";
const MAX_COMPOSER_LINES = 9;
const COMPOSER_LINE_HEIGHT = 24;
const COMPOSER_VERTICAL_PADDING = 12;
const SINGLE_LINE_COMPOSER_HEIGHT =
  COMPOSER_LINE_HEIGHT + COMPOSER_VERTICAL_PADDING * 2;
const UNAVAILABLE_QUICK_ACTION_IDS = new Set(["pix"]);

export function AgentChatPage({
  api,
  layout = "page",
  placeholder = COMPOSER_PLACEHOLDER,
}: AgentChatPageProps) {
  const [input, setInput] = useState("");
  const [isQuickActionsOpen, setIsQuickActionsOpen] = useState(false);
  const [showTopFade, setShowTopFade] = useState(false);
  const [showBottomFade, setShowBottomFade] = useState(false);
  const [isComposerMultiline, setIsComposerMultiline] = useState(false);
  const [composerTextareaStyle, setComposerTextareaStyle] =
    useState<CSSProperties>({
      height: `${SINGLE_LINE_COMPOSER_HEIGHT}px`,
      minHeight: `${SINGLE_LINE_COMPOSER_HEIGHT}px`,
      overflowY: "hidden",
    });
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const posthog = usePostHog();

  const { messages, setMessages, sendMessage, status } = useChat({
    transport: new DefaultChatTransport({ api }),
  });
  const messagesRef = useRef(messages);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    const abortController = new AbortController();
    const bootstrapApi = `${api.replace(/\/$/, "")}/bootstrap`;

    const hydrateMessages = async () => {
      try {
        const response = await fetch(api, {
          signal: abortController.signal,
        });

        if (!response.ok) {
          setMessages([]);
          return;
        }

        const hydratedMessages = await response.json();
        const nextMessages = Array.isArray(hydratedMessages)
          ? hydratedMessages
          : [];

        if (messagesRef.current.length === 0) {
          setMessages(nextMessages);
        }

        if (nextMessages.length > 0 || messagesRef.current.length > 0) {
          return;
        }

        const bootstrapResponse = await fetch(bootstrapApi, {
          method: "POST",
          signal: abortController.signal,
        });

        if (!bootstrapResponse.ok) {
          return;
        }

        const bootstrapMessages = await bootstrapResponse.json();

        if (messagesRef.current.length === 0) {
          setMessages(
            Array.isArray(bootstrapMessages) ? bootstrapMessages : []
          );
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }

        if (messagesRef.current.length === 0) {
          setMessages([]);
        }
      }
    };

    void hydrateMessages();

    return () => {
      abortController.abort();
    };
  }, [api, setMessages]);

  const hasInput = input.length > 0;
  const isReady = status === "ready";
  const isDrawerLayout = layout === "drawer";

  useEffect(() => {
    if (hasInput) {
      setIsQuickActionsOpen(false);
    }
  }, [hasInput]);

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
        surface: layout,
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
      surface: layout,
      optionId: action.id,
    });

    requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  };

  const handleSubmit = () => {
    if (!input.trim() || !isReady) {
      return;
    }

    sendMessage({ text: input });
    setInput("");
    setIsQuickActionsOpen(false);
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
        "relative flex size-full w-full flex-col",
        isDrawerLayout ? "min-h-0 p-0 md:p-6" : "h-screen p-4 md:p-6"
      )}
      data-layout={layout}
    >
      <div
        className={cn(
          "flex h-full flex-col",
          isDrawerLayout ? "md:mx-auto md:w-full md:max-w-[40rem]" : ""
        )}
      >
        <Conversation className="h-full">
          <ConversationContent>
            {messages.map(message => (
              <div key={message.id}>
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
                            (part as ToolUIPart).state || "output-available"
                          }
                          className="cursor-pointer"
                        />
                        <ToolContent>
                          <ToolInput input={(part as ToolUIPart).input || {}} />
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
            className={cn(
              "relative w-full px-4",
              isDrawerLayout ? "mt-4 md:mt-6" : "mt-8 md:mt-20"
            )}
          >
            <div className="relative">
              <AnimatePresence>
                {isQuickActionsOpen ? (
                  <PopoverContent
                    forceMount
                    align={isDrawerLayout ? "start" : "center"}
                    side="top"
                    sideOffset={16}
                    portalled={!isDrawerLayout}
                    data-vaul-no-drag=""
                    className={cn(
                      "w-[min(100vw-2rem,26rem)] rounded-[2rem] border-white/70 bg-[linear-gradient(180deg,rgba(255,255,255,0.98)_0%,rgba(248,250,255,0.96)_100%)] p-2 shadow-[0_22px_60px_-32px_rgba(25,66,212,0.55),0_24px_48px_-24px_rgba(15,23,42,0.32)] backdrop-blur-xl",
                      isDrawerLayout ? "mb-1" : "mb-2"
                    )}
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
                        className="h-[20.5rem] overflow-y-auto overscroll-contain rounded-[1.75rem] pr-2 touch-pan-y"
                        style={{ WebkitOverflowScrolling: "touch" }}
                      >
                        <div className="space-y-1.5 px-2 pt-2 pb-1">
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
                                onClick={() => handleQuickActionSelect(action)}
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

              <div
                className={cn(
                  "flex items-center gap-3",
                  isDrawerLayout ? "min-h-12" : "min-h-12 md:px-1"
                )}
              >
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
                          data-state={isQuickActionsOpen ? "open" : "closed"}
                          disabled={!isReady}
                          className="flex translate-y-[1px] h-[2.85rem] w-[2.85rem] shrink-0 items-center justify-center rounded-full bg-secondary text-slate-500 transition-colors hover:bg-secondary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <motion.span
                            data-testid="quick-actions-trigger-icon"
                            data-state={isQuickActionsOpen ? "open" : "closed"}
                            className="relative flex h-7 w-7 items-center justify-center"
                          >
                            <motion.span
                              aria-hidden="true"
                              animate={{
                                opacity: isQuickActionsOpen ? 0 : 1,
                                scale: isQuickActionsOpen ? 0.88 : 1,
                                rotate: isQuickActionsOpen ? 45 : 0,
                              }}
                              transition={{ duration: 0.18, ease: "easeOut" }}
                              className="absolute inset-0 flex items-center justify-center"
                            >
                              <Plus className="h-6.9 w-6.9" strokeWidth={1.9} />
                            </motion.span>
                            <motion.span
                              aria-hidden="true"
                              animate={{
                                opacity: isQuickActionsOpen ? 1 : 0,
                                scale: isQuickActionsOpen ? 1 : 0.88,
                                rotate: isQuickActionsOpen ? 0 : -45,
                              }}
                              transition={{ duration: 0.18, ease: "easeOut" }}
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
                        isComposerMultiline ? "" : "h-12",
                        isDrawerLayout ? "" : "md:py-3"
                      )}
                      style={composerTextareaStyle}
                      value={input}
                      placeholder={placeholder}
                      disabled={!isReady}
                    />

                    <motion.button
                      type={hasInput ? "submit" : "button"}
                      aria-hidden={!hasInput}
                      aria-label={hasInput ? "Enviar mensagem" : undefined}
                      data-testid={
                        hasInput ? "submit-button" : "microphone-button"
                      }
                      tabIndex={hasInput ? 0 : -1}
                      disabled={hasInput ? !input.trim() || !isReady : true}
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
                            transition={{ duration: 0.14, ease: "easeOut" }}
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
                            transition={{ duration: 0.14, ease: "easeOut" }}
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
      </div>
    </div>
  );
}
