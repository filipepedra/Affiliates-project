"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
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
import { AdminUserCombobox } from "@/components/admin/admin-user-combobox";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  useAdminTellerAgentConversationDetail,
  useAdminTellerAgentConversations,
} from "@/hooks/use-admin-teller-agent-conversations";
import { useAdminUserSelection } from "@/hooks/use-admin-user-selection";
import type {
  AdminTellerAgentConversationMessagePart,
  AdminTellerAgentPeriodDays,
} from "@/lib/admin/teller-agent-conversations";
import { getTellerAgentToolLabel } from "@/lib/teller-agent/tool-labels";
import { cn } from "@/lib/utils";
import type { ToolUIPart } from "ai";

const PERIOD_OPTIONS: AdminTellerAgentPeriodDays[] = [7, 30, 90];
const FILTER_CONTROL_CLASSNAME =
  "h-10 rounded-lg bg-background px-4 text-sm shadow-sm md:text-sm";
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

function isToolPart(
  part: AdminTellerAgentConversationMessagePart
): part is Extract<
  AdminTellerAgentConversationMessagePart,
  { type: `tool-${string}` }
> {
  return part.type.startsWith("tool-");
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
}

export default function AdminTellerAgentConversationsPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const selectedThreadId = searchParams.get("threadId") ?? "";
  const [page, setPage] = useState(1);
  const [periodDays, setPeriodDays] = useState<AdminTellerAgentPeriodDays>(90);
  const [threadIdFilter, setThreadIdFilter] = useState("");
  const {
    visibleUsers,
    selectedUserId,
    selectedUser,
    searchValue,
    setSearchValue,
    setSelectedUserId,
    isInitialLoading,
    isSearchingUsers,
    showSearchEmptyState,
    initialLoadError,
    searchError,
    invalidUrlUserMessage,
  } = useAdminUserSelection();

  const listQuery = useAdminTellerAgentConversations({
    page,
    periodDays,
    userId: selectedUserId,
    threadId: threadIdFilter,
  });
  const detailQuery = useAdminTellerAgentConversationDetail(selectedThreadId);

  const conversations = listQuery.data?.conversations ?? [];
  const pagination = listQuery.data?.pagination;

  const selectedConversation = useMemo(
    () => conversations.find(item => item.threadId === selectedThreadId),
    [conversations, selectedThreadId]
  );

  useEffect(() => {
    if (listQuery.isLoading || listQuery.isError) {
      return;
    }

    const selectedThreadIsVisible = conversations.some(
      item => item.threadId === selectedThreadId
    );

    if (selectedThreadId && selectedThreadIsVisible) {
      return;
    }

    const params = new URLSearchParams(searchParams.toString());

    if (conversations.length === 0) {
      if (!selectedThreadId) {
        return;
      }

      params.delete("threadId");
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname);
      return;
    }

    params.set("threadId", conversations[0].threadId);
    router.replace(`${pathname}?${params.toString()}`);
  }, [
    conversations,
    listQuery.isError,
    listQuery.isLoading,
    pathname,
    router,
    searchParams,
    selectedThreadId,
  ]);

  const selectThread = (threadId: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("threadId", threadId);
    router.replace(`${pathname}?${params.toString()}`);
  };

  const resetPage = () => setPage(1);
  const selectUser: Parameters<
    typeof AdminUserCombobox
  >[0]["setSelectedUserId"] = (nextUserId, nextUser) => {
    setSelectedUserId(nextUserId, nextUser);
    resetPage();
  };

  return (
    <div className="container mx-auto p-4 lg:p-8">
      <div className="mb-12">
        <h1 className="text-3xl font-bold">Teller Agent Conversas</h1>
      </div>

      <div className="mx-auto grid w-fit gap-4 lg:grid-cols-[420px_minmax(0,390px)]">
        <Card className="flex flex-col lg:h-[calc(100vh-180px)] lg:overflow-hidden">
          <CardHeader className="shrink-0">
            <div className="grid gap-3">
              <Select
                value={String(periodDays)}
                onValueChange={value => {
                  setPeriodDays(Number(value) as AdminTellerAgentPeriodDays);
                  resetPage();
                }}
              >
                <SelectTrigger
                  id="periodDays"
                  className={FILTER_CONTROL_CLASSNAME}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PERIOD_OPTIONS.map(days => (
                    <SelectItem key={days} value={String(days)}>
                      Últimos {days} dias
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="grid gap-2">
                {isInitialLoading ? (
                  <Skeleton className="h-9 w-full" />
                ) : initialLoadError ? (
                  <p className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                    Não foi possível carregar a lista de usuários.
                  </p>
                ) : (
                  <AdminUserCombobox
                    users={visibleUsers}
                    selectedUser={selectedUser}
                    setSelectedUserId={selectUser}
                    searchValue={searchValue}
                    setSearchValue={setSearchValue}
                    isSearchingUsers={isSearchingUsers}
                    showSearchEmptyState={showSearchEmptyState}
                    searchError={searchError}
                    triggerClassName={FILTER_CONTROL_CLASSNAME}
                  />
                )}
                {invalidUrlUserMessage ? (
                  <p className="text-sm text-destructive">
                    {invalidUrlUserMessage}
                  </p>
                ) : null}
              </div>
              <Input
                id="threadIdFilter"
                placeholder="thread id"
                className={FILTER_CONTROL_CLASSNAME}
                value={threadIdFilter}
                onChange={event => {
                  setThreadIdFilter(event.target.value);
                  resetPage();
                }}
              />
            </div>
          </CardHeader>
          <CardContent className="flex min-h-0 flex-1 flex-col border-t p-0">
            <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 pt-6">
              {listQuery.isLoading ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  Carregando conversas...
                </p>
              ) : listQuery.isError ? (
                <p className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                  Não consegui carregar as conversas.
                </p>
              ) : conversations.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  Nenhuma conversa encontrada para os filtros selecionados.
                </p>
              ) : (
                <div className="space-y-2 pr-1">
                  {conversations.map(conversation => (
                    <button
                      key={conversation.threadId}
                      type="button"
                      onClick={() => selectThread(conversation.threadId)}
                      className={cn(
                        "w-full rounded-lg border p-3 text-left transition hover:bg-muted",
                        conversation.threadId === selectedThreadId &&
                          "border-primary bg-primary/5"
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate font-medium">
                            {conversation.title}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {conversation.userName ?? "Sem nome"} ·{" "}
                            {conversation.userEmail}
                          </p>
                        </div>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {conversation.userMessageCount}/
                          {conversation.messageCount}
                        </span>
                      </div>
                      <p className="mt-4 line-clamp-2 text-sm text-muted-foreground">
                        {conversation.lastUserMessagePreview ??
                          "Sem mensagens do usuário."}
                      </p>
                      <p className="mt-5 text-xs font-medium text-muted-foreground">
                        {formatDateTime(conversation.latestActivityAt)}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex shrink-0 items-center justify-between border-t px-6 py-4 text-sm text-muted-foreground">
              <span>
                Página {pagination?.page ?? page} de{" "}
                {pagination?.totalPages ?? 1}
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page <= 1 || listQuery.isLoading}
                  onClick={() => setPage(current => Math.max(1, current - 1))}
                >
                  Anterior
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={
                    listQuery.isLoading ||
                    !pagination ||
                    page >= pagination.totalPages
                  }
                  onClick={() => setPage(current => current + 1)}
                >
                  Próxima
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="w-full max-w-[390px] lg:h-[calc(100vh-180px)] lg:overflow-hidden">
          <CardHeader>
            <CardTitle>
              {detailQuery.data?.title ??
                selectedConversation?.title ??
                "Detalhe da conversa"}
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              {detailQuery.data
                ? `${detailQuery.data.userName ?? "Sem nome"} · ${detailQuery.data.userEmail}`
                : "Selecione uma conversa para revisar as mensagens."}
            </p>
          </CardHeader>
          <CardContent className="p-0 lg:max-h-[calc(100%-110px)] lg:overflow-y-auto">
            {!selectedThreadId ? (
              <p className="py-12 text-center text-sm text-muted-foreground">
                Selecione uma conversa na lista.
              </p>
            ) : detailQuery.isLoading ? (
              <p className="py-12 text-center text-sm text-muted-foreground">
                Carregando mensagens...
              </p>
            ) : detailQuery.isError ? (
              <p className="m-6 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                Conversa da Teller não encontrada ou fora do escopo atual.
              </p>
            ) : detailQuery.data?.messages.length === 0 ? (
              <p className="py-12 text-center text-sm text-muted-foreground">
                Nenhuma mensagem textual disponível nesta conversa.
              </p>
            ) : (
              <div
                className="mx-auto flex w-full max-w-[40rem] flex-col gap-8 p-4"
                data-testid="conversation-messages"
              >
                {detailQuery.data?.messages.map((message, messageIndex) => (
                  <div
                    key={message.id}
                    className={cn(messageIndex === 0 ? "pt-6" : "")}
                  >
                    {(message.parts?.length
                      ? message.parts
                      : [{ type: "text" as const, text: message.text }]
                    ).map((part, index) => {
                      if (part.type === "reasoning") {
                        return message.role === "assistant" ? (
                          <Reasoning
                            key={`${message.id}-reasoning-${index}`}
                            defaultOpen
                            isStreaming={part.state === "streaming"}
                          >
                            <ReasoningTrigger
                              getThinkingMessage={() => "Raciocínio"}
                            />
                            <ReasoningContent>
                              <MessageResponse>
                                {part.text.trim()}
                              </MessageResponse>
                            </ReasoningContent>
                          </Reasoning>
                        ) : null;
                      }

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

                      if (isToolPart(part)) {
                        return (
                          <Tool key={`${message.id}-${index}`}>
                            <ToolHeader
                              type={part.type as ToolUIPart["type"]}
                              state={getToolState(part.state)}
                              title={getTellerAgentToolLabel(part.type)}
                              className="cursor-pointer"
                            />
                            <ToolContent>
                              <ToolInput input={part.input || {}} />
                              <ToolOutput
                                output={part.output}
                                errorText={part.errorText}
                              />
                            </ToolContent>
                          </Tool>
                        );
                      }

                      return null;
                    })}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
