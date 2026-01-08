import { useState, useEffect, useRef, useCallback } from "react";
import { useCurrentUser } from "./use-current-user";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: Date;
}

interface ChatbotResponse {
  success: boolean;
  response?: string;
  error?: string;
}

async function fetchWelcomeData() {
  try {
    const response = await fetch("/api/assistant/welcome-data", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });

    if (!response.ok) {
      throw new Error("Erro ao buscar dados de boas-vindas");
    }

    const data = await response.json();
    return data.success ? data.data : null;
  } catch (error) {
    console.warn("Error fetching welcome data:", error);
    return null;
  }
}

async function generatePersonalizedAnalysis(data: unknown) {
  try {
    const response = await fetch("/api/assistant/generate-analysis", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data }),
    });

    if (!response.ok) {
      throw new Error("Erro ao gerar análise");
    }

    const result = await response.json();
    return result.success
      ? result.analysis
      : "Vou analisar seus dados financeiros em breve!";
  } catch (error) {
    console.warn("Error generating analysis:", error);
    return "Vou analisar seus dados financeiros em breve!";
  }
}

export function useAssistantChatbot() {
  const { user, isLoading: userLoading } = useCurrentUser();
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasInitializedRef = useRef(false);
  const timersRef = useRef<NodeJS.Timeout[]>([]);

  const initializeWelcomeMessages = useCallback(async () => {
    if (!user) return;

    setIsLoading(true);

    try {
      // Fazer consultas SQL para obter dados personalizados
      const welcomeData = await fetchWelcomeData();

      const userName = user.name || "amigo";

      const welcomeMessages: Message[] = [
        {
          id: "welcome-1",
          role: "assistant",
          content: `👋 Oi, ${userName}!`,
          timestamp: new Date(),
        },
        {
          id: "welcome-2",
          role: "assistant",
          content:
            "Eu sou o Teller. De agora em diante, você nunca mais vai lidar com seu dinheiro sozinho. Estou aqui pra cuidar dele com você e deixar sua vida mais leve.",
          timestamp: new Date(),
        },
      ];

      // Adicionar análise personalizada baseada em SQL
      if (welcomeData) {
        const analysisMessage = await generatePersonalizedAnalysis(welcomeData);
        welcomeMessages.push({
          id: "welcome-3",
          role: "assistant",
          content: analysisMessage,
          timestamp: new Date(),
        });
      }

      welcomeMessages.push({
        id: "welcome-4",
        role: "assistant",
        content:
          "Agora posso responder suas perguntas sobre seus dados financeiros em tempo real! Que tal perguntar algo como 'Quanto gastei este mês?' ou 'Quais são minhas principais categorias de gastos?'",
        timestamp: new Date(),
      });

      // Adicionar mensagens com delays
      const delays = [0, 2000, 4000, 2000];
      let cumulativeDelay = 0;

      timersRef.current.forEach(timer => clearTimeout(timer));
      timersRef.current = [];

      for (let i = 0; i < welcomeMessages.length; i++) {
        if (i > 0) {
          cumulativeDelay += delays[i];
        }

        const timer = setTimeout(() => {
          setMessages(prev => {
            const messageExists = prev.some(
              msg => msg.id === welcomeMessages[i].id
            );
            if (messageExists) {
              return prev;
            }
            return [...prev, welcomeMessages[i]];
          });
          if (i === welcomeMessages.length - 1) {
            setIsLoading(false);
          }
        }, cumulativeDelay);

        timersRef.current.push(timer);
      }
    } catch (error) {
      console.error("Error initializing messages:", error);
      // Fallback para mensagem simples
      const fallbackMessage: Message = {
        id: "welcome-fallback",
        role: "assistant",
        content:
          "👋 Oi! Sou o Teller, seu assistente financeiro. Como posso te ajudar hoje?",
        timestamp: new Date(),
      };

      setMessages([fallbackMessage]);
      setIsLoading(false);
    }
  }, [user]);

  // Initialize with welcome messages
  useEffect(() => {
    if (user && !hasInitializedRef.current && !userLoading) {
      hasInitializedRef.current = true;
      initializeWelcomeMessages();
    }

    // Cleanup function to clear timers on unmount
    return () => {
      timersRef.current.forEach(timer => clearTimeout(timer));
      timersRef.current = [];
    };
  }, [user, userLoading, initializeWelcomeMessages]);

  const sendMessage = async (message: string): Promise<void> => {
    if (!message.trim() || isLoading) return;

    const userMessage: Message = {
      id: Date.now().toString(),
      role: "user",
      content: message.trim(),
      timestamp: new Date(),
    };

    setMessages(prev => [...prev, userMessage]);
    setIsLoading(true);
    setError(null);

    try {
      // Prepare conversation history (last 10 messages)
      const conversationHistory = messages.slice(-10).map(msg => ({
        role: msg.role,
        content: msg.content,
      }));

      const response = await fetch("/api/assistant/sql-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: userMessage.content,
          conversationHistory,
        }),
      });

      const data: ChatbotResponse = await response.json();

      if (data.success && data.response) {
        const assistantMessage: Message = {
          id: (Date.now() + 1).toString(),
          role: "assistant",
          content: data.response,
          timestamp: new Date(),
        };
        setMessages(prev => [...prev, assistantMessage]);
      } else {
        setError(data.error || "Erro ao enviar mensagem");
      }
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : "Erro desconhecido";
      setError(`Erro na requisição: ${errorMessage}`);
    } finally {
      setIsLoading(false);
    }
  };

  const clearChat = () => {
    // Clear any pending timers
    timersRef.current.forEach(timer => clearTimeout(timer));
    timersRef.current = [];

    setMessages([]);
    setError(null);

    // Reset initialization flag to trigger useEffect to reinitialize
    hasInitializedRef.current = false;
  };

  const clearError = () => setError(null);

  return {
    messages,
    isLoading,
    error,
    sendMessage,
    clearChat,
    clearError,
  };
}
