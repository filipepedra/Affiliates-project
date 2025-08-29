"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export default function TesteGeminiPage() {
  const [transactionName, setTransactionName] = useState("");
  const [response, setResponse] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  // Função para construir o prompt padrão com as categorias
  const getDefaultPrompt = (customText: string) => {
    return `Essas são as categorias:
- Contas
- Assinaturas
- Delivery
- Saúde
- Serviços
- Restaurantes e bares
- Mercado
- Cuidados pessoais
- Compras
- Transporte
- Lazer
- Viagens
- Presentes e doações
- Serviços financeiros
- Impostos
- Educação
- Despesas não categorizadas

Indique a qual categoria esse nome de transação pertence: "${customText}"`;
  };

  const testGemini = async () => {
    try {
      setIsLoading(true);
      setResponse("");
      setError("");

      // Se não houver texto personalizado, usar um exemplo padrão
      const customText = transactionName.trim() || "Exemplo de transação";
      const fullPrompt = getDefaultPrompt(customText);

      const res = await fetch("/api/test-gemini", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: fullPrompt }),
      });

      const data = await res.json();

      if (data.success) {
        setResponse(data.response);
      } else {
        setError(data.error);
      }
    } catch (error) {
      setError(`Erro na requisição: ${error}`);
    } finally {
      setIsLoading(false);
    }
  };

  const testQuick = async () => {
    try {
      setIsLoading(true);
      setResponse("");
      setError("");

      const res = await fetch("/api/test-gemini");
      const data = await res.json();

      if (data.success) {
        setResponse(data.response);
      } else {
        setError(data.error);
      }
    } catch (error) {
      setError(`Erro na requisição: ${error}`);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="container mx-auto p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="text-center">
          <h1 className="text-4xl font-bold mb-2">🧪 Teste categorizador</h1>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <span>🚀 Teste de Categorização</span>
              <Badge variant="secondary">POST /api/test-gemini</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Nome da Transação:
              </label>
              <Input
                value={transactionName}
                onChange={e => setTransactionName(e.target.value)}
                placeholder="Ex: Drogaria São Paulo, Uber, Netflix..."
                disabled={isLoading}
              />
            </div>

            <Button
              onClick={testGemini}
              disabled={isLoading}
              className="w-full"
            >
              {isLoading ? "⏳ Categorizando..." : "🧠 Categorizar Transação"}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <span>⚡ Teste Rápido</span>
              <Badge variant="outline">GET /api/test-gemini</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Button
              onClick={testQuick}
              disabled={isLoading}
              variant="outline"
              className="w-full"
            >
              {isLoading ? "⏳ Testando..." : "⚡ Teste Rápido"}
            </Button>
          </CardContent>
        </Card>

        {error && (
          <Card className="border-red-200 bg-red-50">
            <CardContent className="pt-6">
              <div className="text-red-700">
                <h4 className="font-semibold mb-2">❌ Erro:</h4>
                <p>{error}</p>
              </div>
            </CardContent>
          </Card>
        )}

        {response && (
          <Card className="border-green-200 bg-green-50">
            <CardContent className="pt-6">
              <div className="text-green-700">
                <h4 className="font-semibold mb-2">✅ Retorno do Gemini:</h4>
                <div className="p-4 bg-white rounded border">
                  <p className="whitespace-pre-wrap">{response}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        <Card className="bg-blue-50 border-blue-200">
          <CardContent className="pt-6">
            <div className="text-blue-700">
              <h4 className="font-semibold mb-2">💡 Como usar:</h4>
              <ul className="list-disc list-inside space-y-1 text-sm">
                <li>Digite o nome de uma transação no campo acima</li>
                <li>
                  Clique em "Categorizar Transação" para obter a categoria
                </li>
                <li>
                  O Gemini analisará e indicará a categoria mais apropriada
                </li>
                <li>Use o "Teste Rápido" para uma resposta padrão</li>
                <li>Verifique o console do navegador para logs detalhados</li>
              </ul>
            </div>
          </CardContent>
        </Card>

        {/* Preview do prompt que será enviado */}
        {transactionName.trim() && (
          <Card className="bg-gray-50 border-gray-200">
            <CardContent className="pt-6">
              <div className="text-gray-700">
                <h4 className="font-semibold mb-2">👀 Preview do Prompt:</h4>
                <div className="p-4 bg-white rounded border text-sm">
                  <p className="whitespace-pre-wrap">
                    {getDefaultPrompt(transactionName.trim())}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
