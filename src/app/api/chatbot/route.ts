import {
  langchainModel,
  validateLangChainGeminiConfig,
} from "@/lib/ai/langchain-gemini";
import { auth } from "@clerk/nextjs/server";
import { SerializedCreditCardTransaction } from "@/lib/serializers/credit-card-transaction";

async function fetchCreditCardTransactions(userId: string) {
  try {
    // Import prisma and serializer directly to avoid internal API call
    const { prisma } = await import("@/lib/prisma");
    const { serializeCreditCardTransaction } = await import(
      "@/lib/serializers/credit-card-transaction"
    );

    // Get user from database
    const dbUser = await prisma.user.findUnique({
      where: { clerkId: userId },
    });

    if (!dbUser) {
      console.warn("User not found for chatbot context");
      return null;
    }

    // Default filter: transactions from August 1st of current year
    const currentYear = new Date().getFullYear();
    const filterDate = new Date(`${currentYear}-08-01T00:00:00`);

    // Fetch credit card transactions from database filtered by date
    const transactions = await prisma.creditCardTransaction.findMany({
      where: {
        creditCard: {
          userId: dbUser.id,
        },
        transactionDateTime: {
          gte: filterDate,
        },
      },
      orderBy: { transactionDateTime: "desc" },
      include: {
        creditCard: {
          include: {
            consent: {
              select: {
                organizationLogo: true,
                organizationName: true,
              },
            },
          },
        },
      },
      // Limit to avoid overwhelming the Gemini context
      take: 50,
    });

    // Serialize transactions
    const serializedTransactions = transactions.map(
      serializeCreditCardTransaction
    );

    console.log(
      `📊 Loaded ${serializedTransactions.length} credit card transactions for chatbot context`
    );

    return serializedTransactions;
  } catch (error) {
    console.warn("Error fetching credit card transactions for context:", error);
    return null;
  }
}

interface MCCGroup {
  total: number;
  count: number;
  transactions: SerializedCreditCardTransaction[];
}

export async function POST(request: Request) {
  try {
    // Validar configuração antes de fazer a requisição
    const configValidation = validateLangChainGeminiConfig();
    if (!configValidation.isValid) {
      return Response.json(
        {
          success: false,
          error: configValidation.error,
        },
        { status: 500 }
      );
    }

    const { message, conversationHistory } = await request.json();

    // Get user session for context
    let session;
    try {
      session = await auth();
    } catch (error) {
      console.warn("Could not get user session for context:", error);
    }

    if (!message || typeof message !== "string") {
      return Response.json(
        {
          success: false,
          error: "Mensagem é obrigatória",
        },
        { status: 400 }
      );
    }

    console.log("🤖 Chatbot recebeu mensagem:", message);

    // Fetch credit card transactions for context
    let creditCardTransactions: SerializedCreditCardTransaction[] | null = null;
    if (session?.userId) {
      creditCardTransactions = await fetchCreditCardTransactions(
        session.userId
      );
    }

    // Construir o contexto do chatbot
    let systemPrompt = `Você é um assistente virtual especializado em finanças pessoais e Open Finance. 
Você ajuda usuários a entender suas transações bancárias, categorizar gastos, analisar padrões de consumo e dar dicas de educação financeira.

Contexto do sistema:
- Este é um aplicativo de Open Finance que centraliza dados bancários
- Os usuários podem ver transações, saldos, cartões de crédito
- Você pode ajudar com categorização de transações e análise financeira

Instruções:
- Seja sempre educado e prestativo
- Foque em educação financeira e análise de dados bancários
- Se não souber algo específico sobre o sistema, seja honesto
- Use linguagem clara e acessível
- Sugira dicas práticas de economia quando apropriado
- Quando analisar transações, use valores em reais (R$) formatados adequadamente`;

    // Add credit card transactions context if available
    if (creditCardTransactions && creditCardTransactions.length > 0) {
      // Calculate summary statistics
      const totalSpent = creditCardTransactions
        .filter(tx => tx.creditDebitType === "DEBITO")
        .reduce((sum: number, tx) => sum + (tx.amount.amount as number), 0);

      const totalCredits = creditCardTransactions
        .filter(tx => tx.creditDebitType === "CREDITO")
        .reduce((sum: number, tx) => sum + (tx.amount.amount as number), 0);

      // Group by merchant categories (MCC)
      const mccGroups: { [key: string]: MCCGroup } = {};
      creditCardTransactions.forEach(tx => {
        if (tx.creditDebitType === "DEBITO" && tx.payeeMCC) {
          const mcc = tx.payeeMCC.toString();
          if (!mccGroups[mcc]) {
            mccGroups[mcc] = { total: 0, count: 0, transactions: [] };
          }
          mccGroups[mcc].total += tx.amount.amount as number;
          mccGroups[mcc].count += 1;
          mccGroups[mcc].transactions.push(tx);
        }
      });

      const topMCCs = Object.entries(mccGroups)
        .sort(([, a], [, b]) => b.total - a.total)
        .slice(0, 5);

      systemPrompt += `

DADOS FINANCEIROS DO USUÁRIO (Transações de Cartão de Crédito desde 1º de agosto):

RESUMO FINANCEIRO:
- Total gasto: ${totalSpent.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
- Total de créditos: ${totalCredits.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
- Número de transações: ${creditCardTransactions.length}

PRINCIPAIS CATEGORIAS DE GASTOS (por MCC):
${topMCCs
  .map(
    ([mcc, data]) =>
      `- MCC ${mcc}: ${data.total.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} (${data.count} transações)`
  )
  .join("\n")}

TRANSAÇÕES RECENTES (últimas 10):
${creditCardTransactions
  .slice(0, 10)
  .map(tx => {
    const date = new Date(tx.transactionDateTime as Date).toLocaleDateString(
      "pt-BR"
    );
    const amount = (tx.amount.amount as number).toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
    });
    const type = tx.creditDebitType === "DEBITO" ? "Débito" : "Crédito";
    return `- ${date}: ${tx.transactionName} - ${amount} (${type})${tx.payeeMCC ? ` - MCC: ${tx.payeeMCC}` : ""}`;
  })
  .join("\n")}

Use essas informações para fornecer análises personalizadas, identificar padrões de gastos e responder perguntas sobre os hábitos financeiros do usuário.`;
    }

    systemPrompt += `\n\nResponda de forma conversacional e útil.`;

    // Construir o histórico da conversa se existir
    let fullPrompt = systemPrompt + "\n\n";

    if (conversationHistory && Array.isArray(conversationHistory)) {
      fullPrompt += "Histórico da conversa:\n";
      conversationHistory.forEach(
        (entry: { role: string; content: string }) => {
          if (entry.role === "user") {
            fullPrompt += `Usuário: ${entry.content}\n`;
          } else if (entry.role === "assistant") {
            fullPrompt += `Assistente: ${entry.content}\n`;
          }
        }
      );
      fullPrompt += "\n";
    }

    fullPrompt += `Usuário: ${message}\nAssistente:`;

    const response = await langchainModel.invoke(fullPrompt);

    console.log("✅ Chatbot via LangChain respondeu com sucesso");

    return Response.json({
      success: true,
      response: response.content,
      model: "gemini-1.5-flash",
      framework: "langchain",
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("❌ Erro no chatbot:", error);
    return Response.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Erro desconhecido",
        timestamp: new Date().toISOString(),
      },
      { status: 500 }
    );
  }
}
