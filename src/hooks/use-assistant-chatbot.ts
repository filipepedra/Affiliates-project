import { useState, useEffect, useRef } from "react";
import { useCurrentUser } from "./use-current-user";
import { getLastCompleteMonthStart } from "@/lib/utils";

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
  model?: string;
  timestamp?: string;
}

interface TransactionStats {
  totalSpent: number;
  topCategories: Array<{
    mcc: string;
    total: number;
    count: number;
    emoji: string;
    name: string;
  }>;
}

// MCC to category mapping with emojis and names
const getMCCDetails = (mcc: string) => {
  const mccMap: { [key: string]: { name: string; emoji: string } } = {
    "5411": { name: "Supermercados", emoji: "🛒" },
    "5812": { name: "Restaurantes", emoji: "🍽️" },
    "5814": { name: "Fast Food", emoji: "🍟" },
    "5541": { name: "Postos de Gasolina", emoji: "⛽" },
    "5912": { name: "Farmácias", emoji: "💊" },
    "5691": { name: "Roupas", emoji: "👕" },
    "5655": { name: "Esportes", emoji: "⚽" },
    "5732": { name: "Eletrônicos", emoji: "📱" },
    "5311": { name: "Lojas de Departamento", emoji: "🏬" },
    "5499": { name: "Lojas Diversas", emoji: "🛍️" },
    "4111": { name: "Transporte", emoji: "🚗" },
    "7997": { name: "Entretenimento", emoji: "🎬" },
    "5999": { name: "Compras Online", emoji: "💻" },
    "5200": { name: "Casa e Construção", emoji: "🏠" },
    "5300": { name: "Atacado", emoji: "📦" },
  };

  return mccMap[mcc] || { name: "Outros", emoji: "💳" };
};

async function fetchTransactionStats(): Promise<TransactionStats | null> {
  try {
    const response = await fetch("/api/assistant/stats");

    if (!response.ok) {
      console.warn("Failed to fetch transaction stats:", response.status);
      return null;
    }

    const data = await response.json();
    return data.success ? data.stats : null;
  } catch (error) {
    console.warn("Error fetching transaction stats:", error);
    return null;
  }
}

export function useAssistantChatbot() {
  const { user, isLoading: userLoading } = useCurrentUser();
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasInitializedRef = useRef(false);
  const timersRef = useRef<NodeJS.Timeout[]>([]);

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
  }, [user, userLoading]);

  const initializeWelcomeMessages = async () => {
    if (!user) return;

    setIsLoading(true);

    // Get transaction stats
    const stats = await fetchTransactionStats();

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

    // Add analysis message if we have stats
    if (stats && stats.totalSpent > 0) {
      const lastMonth = getLastCompleteMonthStart();
      const monthName = lastMonth.toLocaleDateString("pt-BR", {
        month: "long",
      });

      const analysisMessage = `Para começar, dei uma olhada rápida nas suas transações de ${monthName}, aqui vai um raio-X:

💳 Você gastou ${stats.totalSpent.toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
      })} no total.

${
  stats.topCategories.length > 0
    ? stats.topCategories
        .map(
          cat =>
            `${cat.emoji} ${cat.name}: ${cat.total.toLocaleString("pt-BR", {
              style: "currency",
              currency: "BRL",
            })} (${cat.count} transação${cat.count > 1 ? "ões" : ""})`
        )
        .join("\n")
    : "📊 Ainda estou analisando suas categorias de gastos..."
}`;

      welcomeMessages.push({
        id: "welcome-3",
        role: "assistant",
        content: analysisMessage,
        timestamp: new Date(),
      });
    } else {
      const lastMonth = getLastCompleteMonthStart();
      const monthName = lastMonth.toLocaleDateString("pt-BR", {
        month: "long",
      });

      welcomeMessages.push({
        id: "welcome-3",
        role: "assistant",
        content: `Para começar, dei uma olhada rápida nas suas transações de ${monthName}, aqui vai um raio-X:\n\n💳 Parece que ainda não temos dados suficientes para uma análise completa. Que tal conectar suas contas bancárias primeiro?`,
        timestamp: new Date(),
      });
    }

    welcomeMessages.push({
      id: "welcome-4",
      role: "assistant",
      content:
        "Quer que eu te mostre onde dá pra economizar sem abrir mão do que você gosta?",
      timestamp: new Date(),
    });

    // Add messages with specific delays
    const delays = [0, 2000, 5000, 2000]; // Imediato, 2s, 5s, 2s
    let cumulativeDelay = 0;

    // Clear any existing timers
    timersRef.current.forEach(timer => clearTimeout(timer));
    timersRef.current = [];

    for (let i = 0; i < welcomeMessages.length; i++) {
      if (i > 0) {
        cumulativeDelay += delays[i];
      }

      const timer = setTimeout(() => {
        setMessages(prev => {
          // Check if message already exists to prevent duplicates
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
  };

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

      const response = await fetch("/api/chatbot", {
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
