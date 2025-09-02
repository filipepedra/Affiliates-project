import { model, validateGeminiConfig } from "@/lib/ai/gemini";

export async function POST(request: Request) {
  try {
    // Validar configuração antes de fazer a requisição
    const configValidation = validateGeminiConfig();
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

    // Construir o contexto do chatbot
    const systemPrompt = `Você é um assistente virtual especializado em finanças pessoais e Open Finance. 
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

Responda de forma conversacional e útil.`;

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

    const result = await model.generateContent(fullPrompt);
    const response = await result.response;

    console.log("✅ Chatbot respondeu com sucesso");

    return Response.json({
      success: true,
      response: response.text(),
      model: "gemini-1.5-flash",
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
