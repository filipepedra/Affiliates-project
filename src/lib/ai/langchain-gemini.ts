import { ChatGoogleGenerativeAI } from "@langchain/google-genai";

// Verificar se a API key está configurada
if (!process.env.GOOGLE_API_KEY) {
  throw new Error(
    "GOOGLE_API_KEY não está configurada. Adicione GOOGLE_API_KEY no arquivo .env.local"
  );
}

// Modelo com temperatura 0 (determinístico) - ideal para categorização
export const langchainModel = new ChatGoogleGenerativeAI({
  apiKey: process.env.GOOGLE_API_KEY,
  model: "gemini-2.5-flash", // Versão otimizada para velocidade
  maxOutputTokens: 4096,
  temperature: 0,
  apiVersion: "v1", // Usar versão estável v1 em vez de v1beta
  modelKwargs: {
    response_mime_type: "application/json", // Garante JSON puro
  },
});

// Modelo com temperatura 0.7 (criativo) - ideal para geração de texto
export const langchainModelCreative = new ChatGoogleGenerativeAI({
  apiKey: process.env.GOOGLE_API_KEY,
  model: "gemini-2.5-pro", // Mantém pro para qualidade de resposta criativa
  maxOutputTokens: 4096,
  temperature: 0.7,
  apiVersion: "v1", // Usar versão estável v1 em vez de v1beta
  modelKwargs: {
    response_mime_type: "application/json", // Garante JSON puro
  },
});

// Função para validar a configuração
export function validateLangChainGeminiConfig() {
  if (!process.env.GOOGLE_API_KEY) {
    return {
      isValid: false,
      error: "GOOGLE_API_KEY não encontrada",
    };
  }

  if (!process.env.GOOGLE_API_KEY.startsWith("AIza")) {
    return {
      isValid: false,
      error: "GOOGLE_API_KEY parece estar em formato incorreto",
    };
  }

  return {
    isValid: true,
    error: null,
  };
}
