import { GoogleGenerativeAI } from "@google/generative-ai";

// Verificar se a API key está configurada
if (!process.env.GOOGLE_API_KEY) {
  throw new Error(
    "GOOGLE_API_KEY não está configurada. Adicione GOOGLE_API_KEY no arquivo .env.local"
  );
}

// Configurar o cliente Gemini
export const gemini = new GoogleGenerativeAI(process.env.GOOGLE_API_KEY);

// Obter o modelo
export const model = gemini.getGenerativeModel({
  model: "gemini-1.5-flash",
  generationConfig: {
    maxOutputTokens: 2048,
    temperature: 0.7,
  },
});

// Função para validar a configuração
export function validateGeminiConfig() {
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
