"use client";

import { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Send, Bot, User, Loader2, Lightbulb, Trash2 } from "lucide-react";
import { useAssistantChatbot } from "@/hooks/use-assistant-chatbot";
import { DashboardShell } from "@/components/dashboard-shell";
import { withAuth } from "@/hoc/withAuth";

function ChatbotPage() {
  const { messages, isLoading, error, sendMessage, clearChat, clearError } =
    useAssistantChatbot();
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
    <DashboardShell>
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
                            • &ldquo;Quais são minhas maiores despesas?&rdquo;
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
                      className={`flex gap-3 ${
                        message.role === "user"
                          ? "justify-end"
                          : "justify-start"
                      }`}
                    >
                      {message.role === "assistant" && (
                        <div className="flex-shrink-0">
                          <div className="w-8 h-8 bg-blue-100 rounded-full flex items-center justify-center">
                            <Bot className="h-4 w-4 text-blue-600" />
                          </div>
                        </div>
                      )}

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

                      {message.role === "user" && (
                        <div className="flex-shrink-0">
                          <div className="w-8 h-8 bg-gray-100 rounded-full flex items-center justify-center">
                            <User className="h-4 w-4 text-gray-600" />
                          </div>
                        </div>
                      )}
                    </div>
                  ))}

                  {isLoading && (
                    <div className="flex gap-3 justify-start">
                      <div className="flex-shrink-0">
                        <div className="w-8 h-8 bg-blue-100 rounded-full flex items-center justify-center">
                          <Bot className="h-4 w-4 text-blue-600" />
                        </div>
                      </div>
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
    </DashboardShell>
  );
}

export default withAuth(ChatbotPage);
