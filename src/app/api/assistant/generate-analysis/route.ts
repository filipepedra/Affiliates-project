import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { GEMINI_API_VERSION, GEMINI_MODEL } from "@/lib/ai/langchain-gemini";
import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

// Verificar se a API key está configurada
if (!process.env.GOOGLE_API_KEY) {
  throw new Error(
    "GOOGLE_API_KEY não está configurada. Adicione GOOGLE_API_KEY no arquivo .env.local"
  );
}

// Configurar o modelo LangChain com Gemini
const llm = new ChatGoogleGenerativeAI({
  apiKey: process.env.GOOGLE_API_KEY,
  model: GEMINI_MODEL,
  maxOutputTokens: 2048,
  temperature: 0.7, // Temperatura mais alta para análises criativas
  apiVersion: GEMINI_API_VERSION,
});

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.userId) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const { data } = await request.json();

    if (!data.hasData) {
      return NextResponse.json({
        success: true,
        analysis:
          "Para começar, que tal conectar suas contas bancárias? Assim posso te ajudar com análises personalizadas dos seus dados financeiros!",
      });
    }

    // Gerar análise personalizada usando apenas LLM (sem SQL)
    const analysisPrompt = `
Com base nos seguintes dados do usuário, gere uma análise personalizada e insights:

Dados do mês de ${data.monthName}:
- Total gasto: R$ ${data.totalSpent.toFixed(2)}
- Total de créditos: R$ ${data.totalCredits.toFixed(2)}
- Número de transações: ${data.transactionCount}
- Principais categorias: ${data.topCategories
      .map((c: { mcc: string | number; total: number }) => {
        return `MCC ${c.mcc} (R$ ${c.total.toFixed(2)})`;
      })
      .join(", ")}
- Gasto do mês anterior: R$ ${data.previousMonthSpent.toFixed(2)}

Gere uma análise em português brasileiro que seja:
1. Pessoal e acolhedora
2. Educativa sobre finanças
3. Com insights práticos
4. Sugerindo perguntas que o usuário pode fazer
5. Máximo 200 palavras

Foque em padrões, comparações e dicas úteis.
`;

    console.log(
      "🚀 [Generate Analysis] Starting personalized analysis generation"
    );
    console.log("👤 [Generate Analysis] User:", session.userId);
    console.log("📊 [Generate Analysis] Received data:", {
      monthName: data.monthName,
      totalSpent: data.totalSpent,
      totalCredits: data.totalCredits,
      transactionCount: data.transactionCount,
      topCategories: data.topCategories,
      previousMonthSpent: data.previousMonthSpent,
    });
    console.log("=".repeat(80));

    console.log("📝 [Generate Analysis] Prompt sent to generate analysis:");
    console.log("=".repeat(80));
    console.log(analysisPrompt);
    console.log("=".repeat(80));

    const response = await llm.invoke(analysisPrompt);

    console.log("🤖 [Generate Analysis] LLM response:");
    console.log("=".repeat(80));
    console.log(response.content || response);
    console.log("=".repeat(80));

    console.log(
      "✅ [Generate Analysis] Personalized analysis generated successfully!"
    );
    console.log("=".repeat(80));

    return NextResponse.json({
      success: true,
      analysis: response.content || response,
    });
  } catch (error) {
    console.error("Error generating analysis:", error);
    return NextResponse.json(
      { success: false, error: "Erro ao gerar análise" },
      { status: 500 }
    );
  }
}
