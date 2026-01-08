"use client";

import { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Send, Loader2, Lightbulb, Trash2, Bug } from "lucide-react";
import { useAssistantChatbot } from "@/hooks/use-assistant-chatbot";
import { useLLMData } from "@/hooks/use-llm-data";
import { Layout } from "@/components/layout";
import { withAuth } from "@/hoc/withAuth";

function AssistantPage() {
  const { messages, isLoading, error, sendMessage, clearChat, clearError } =
    useAssistantChatbot();
  const llmData = useLLMData();
  const [inputMessage, setInputMessage] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleSendMessage = async () => {
    if (!inputMessage.trim()) return;

    await sendMessage(inputMessage);
    setInputMessage("");
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  return (
    <Layout>
      <div className="flex justify-center h-full">
        <div className="w-full max-w-[700px] flex flex-col h-full">
          {/* Chat Container */}
          <Card className="flex-1 flex flex-col min-h-[calc(100vh-200px)] md:min-h-[calc(100vh-120px)]">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="flex items-center gap-2"></CardTitle>
              <div className="flex items-center gap-2">
                <Dialog>
                  <DialogTrigger asChild>
                    <Button variant="outline" size="icon">
                      <Bug className="h-4 w-4" />
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="max-w-4xl mx-4 w-[calc(100vw-2rem)] left-1/2 top-1/2 -translate-x-[54%] md:-translate-x-1/2 -translate-y-1/2 rounded-2xl max-h-[80vh] overflow-y-auto">
                    <DialogHeader>
                      <DialogTitle className="flex items-center gap-2 mb-6">
                        <Bug className="h-5 w-5" />
                        Dados enviados para a LLM
                      </DialogTitle>
                    </DialogHeader>
                    <div className="space-y-6">
                      {llmData.isLoading ? (
                        <div className="flex items-center justify-center py-8">
                          <Loader2 className="h-6 w-6 animate-spin mr-2" />
                          <span>Carregando dados...</span>
                        </div>
                      ) : llmData.error ? (
                        <div className="text-center py-8">
                          <p className="text-red-600">❌ {llmData.error}</p>
                        </div>
                      ) : (
                        <>
                          {/* Resumo Financeiro */}
                          <div className="bg-gray-50 p-4 rounded-lg">
                            <h3 className="font-semibold mb-3 flex items-center gap-2">
                              <span className="text-lg">📊</span>
                              Resumo Financeiro (desde{" "}
                              {llmData.filterDateFormatted})
                            </h3>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                              <div>
                                <p className="text-gray-600">Total Gasto:</p>
                                <p className="font-semibold text-red-600">
                                  {llmData.totalSpent.toLocaleString("pt-BR", {
                                    style: "currency",
                                    currency: "BRL",
                                  })}
                                </p>
                              </div>
                              <div>
                                <p className="text-gray-600">Total Créditos:</p>
                                <p className="font-semibold text-green-600">
                                  {llmData.totalCredits.toLocaleString(
                                    "pt-BR",
                                    {
                                      style: "currency",
                                      currency: "BRL",
                                    }
                                  )}
                                </p>
                              </div>
                              <div>
                                <p className="text-gray-600">
                                  Número de Transações:
                                </p>
                                <p className="font-semibold">
                                  {llmData.creditCardTransactions.length}
                                </p>
                              </div>
                            </div>
                          </div>

                          {/* Principais Categorias */}
                          {llmData.topMCCs.length > 0 && (
                            <div className="bg-gray-50 p-4 rounded-lg">
                              <h3 className="font-semibold mb-3 flex items-center gap-2">
                                <span className="text-lg">🏷️</span>
                                Principais Categorias de Gastos (MCC)
                              </h3>
                              <div className="space-y-2">
                                {llmData.topMCCs.map(
                                  ({ mcc, total, count }) => (
                                    <div
                                      key={mcc}
                                      className="flex justify-between items-center text-sm"
                                    >
                                      <span>MCC {mcc}</span>
                                      <div className="text-right">
                                        <p className="font-semibold">
                                          {total.toLocaleString("pt-BR", {
                                            style: "currency",
                                            currency: "BRL",
                                          })}
                                        </p>
                                        <p className="text-gray-600">
                                          ({count} transações)
                                        </p>
                                      </div>
                                    </div>
                                  )
                                )}
                              </div>
                            </div>
                          )}

                          {/* Transações Detalhadas */}
                          <div className="bg-gray-50 p-4 rounded-lg">
                            <h3 className="font-semibold mb-3 flex items-center gap-2">
                              <span className="text-lg">💳</span>
                              Transações Detalhadas (
                              {llmData.creditCardTransactions.length}{" "}
                              transações)
                            </h3>
                            <div className="max-h-60 overflow-y-auto space-y-2">
                              {llmData.creditCardTransactions.map(
                                (tx, index) => {
                                  const rawDate =
                                    tx.transactionDate ??
                                    tx.transactionDateTime;
                                  const date = rawDate
                                    ? new Date(rawDate).toLocaleDateString(
                                        "pt-BR",
                                        {
                                          timeZone: "UTC",
                                        }
                                      )
                                    : "—";
                                  const amount = (
                                    tx.amount.amount as number
                                  ).toLocaleString("pt-BR", {
                                    style: "currency",
                                    currency: "BRL",
                                  });
                                  const type =
                                    tx.creditDebitType === "DEBITO"
                                      ? "Débito"
                                      : "Crédito";
                                  const typeColor =
                                    tx.creditDebitType === "DEBITO"
                                      ? "text-red-600"
                                      : "text-green-600";

                                  return (
                                    <div
                                      key={index}
                                      className="bg-white p-3 rounded border text-sm"
                                    >
                                      <div className="flex justify-between items-start">
                                        <div className="flex-1">
                                          <p className="font-medium">
                                            {String(tx.transactionName)}
                                          </p>
                                          <p className="text-gray-600 text-xs">
                                            {date} •{" "}
                                            {tx.organization.name || "N/A"}
                                          </p>
                                          {tx.payeeMCC !== null &&
                                            tx.payeeMCC !== undefined && (
                                              <p className="text-gray-500 text-xs">
                                                MCC: {tx.payeeMCC.toString()}
                                              </p>
                                            )}
                                        </div>
                                        <div className="text-right ml-4">
                                          <p
                                            className={`font-semibold ${typeColor}`}
                                          >
                                            {amount}
                                          </p>
                                          <p className="text-gray-600 text-xs">
                                            {type}
                                          </p>
                                        </div>
                                      </div>
                                    </div>
                                  );
                                }
                              )}
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  </DialogContent>
                </Dialog>
                <Dialog>
                  <DialogTrigger asChild>
                    <Button variant="outline" size="icon">
                      <Lightbulb className="h-4 w-4" />
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="max-w-2xl mx-4 w-[calc(100vw-2rem)] left-1/2 top-1/2 -translate-x-[54%] md:-translate-x-1/2 -translate-y-1/2 rounded-2xl">
                    <DialogHeader>
                      <DialogTitle className="flex items-center gap-2 mb-6">
                        <Lightbulb className="h-5 w-5" />
                        Dicas de uso
                      </DialogTitle>
                    </DialogHeader>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
                      <div>
                        <h4 className="font-semibold mb-3 flex items-center gap-2">
                          <span className="text-lg">📊</span>
                          Análise Financeira
                        </h4>
                        <ul className="space-y-2 text-gray-600">
                          <li>
                            • &ldquo;Analise meus gastos de dezembro&rdquo;
                          </li>
                          <li>
                            • &ldquo;Quais são meus maiores gastos?&rdquo;
                          </li>
                          <li>• &ldquo;Como posso economizar mais?&rdquo;</li>
                        </ul>
                      </div>
                      <div>
                        <h4 className="font-semibold mb-3 flex items-center gap-2">
                          <span className="text-lg">🏷️</span>
                          Categorização
                        </h4>
                        <ul className="space-y-2 text-gray-600">
                          <li>
                            • &ldquo;Categorize esta transação: Uber&rdquo;
                          </li>
                          <li>
                            • &ldquo;Que categoria usar para Netflix?&rdquo;
                          </li>
                          <li>• &ldquo;Explique o código MCC 5814&rdquo;</li>
                        </ul>
                      </div>
                    </div>
                  </DialogContent>
                </Dialog>
                <Button onClick={clearChat} variant="outline" size="icon">
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </CardHeader>

            <CardContent className="flex-1 flex flex-col p-0">
              {/* Messages Area */}
              <div className="flex-1 overflow-y-auto p-4">
                <div className="space-y-4">
                  {messages.map(message => (
                    <div
                      key={message.id}
                      className={`flex ${
                        message.role === "user"
                          ? "justify-end"
                          : "justify-start"
                      }`}
                    >
                      <div
                        className={`max-w-[80%] rounded-lg px-4 py-2 ${
                          message.role === "user"
                            ? "bg-blue-600 text-white"
                            : "bg-gray-100 text-gray-900"
                        }`}
                      >
                        <p className="whitespace-pre-wrap">{message.content}</p>
                        <p className="text-xs opacity-70 mt-1">
                          {message.timestamp.toLocaleTimeString()}
                        </p>
                      </div>
                    </div>
                  ))}

                  {isLoading && (
                    <div className="flex justify-start">
                      <div className="bg-gray-100 rounded-lg px-4 py-2">
                        <div className="flex items-center gap-2">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span className="text-gray-600">Digitando...</span>
                        </div>
                      </div>
                    </div>
                  )}

                  <div ref={messagesEndRef} />
                </div>
              </div>

              {/* Error Display */}
              {error && (
                <div className="px-4 py-2 bg-red-50 border-t border-red-200">
                  <p className="text-red-700 text-sm">❌ {error}</p>
                  <Button
                    onClick={clearError}
                    variant="ghost"
                    size="sm"
                    className="mt-1"
                  >
                    Fechar
                  </Button>
                </div>
              )}

              {/* Input Area */}
              <div className="p-4 border-t">
                <div className="flex gap-2">
                  <Input
                    value={inputMessage}
                    onChange={e => setInputMessage(e.target.value)}
                    onKeyPress={handleKeyPress}
                    placeholder="Digite sua mensagem..."
                    disabled={isLoading}
                    className="flex-1"
                  />
                  <Button
                    onClick={handleSendMessage}
                    disabled={!inputMessage.trim() || isLoading}
                    size="icon"
                  >
                    <Send className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </Layout>
  );
}

export default withAuth(AssistantPage);
