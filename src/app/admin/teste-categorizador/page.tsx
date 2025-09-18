"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatCategoriesForPrompt } from "@/lib/constants/expense-categories";

export default function TesteCategorizadorPage() {
  const [transactionName, setTransactionName] = useState("");
  const [mccCode, setMccCode] = useState("");
  const [response, setResponse] = useState("");
  const [mccResponse, setMccResponse] = useState("");
  const [mccCategoryResult, setMccCategoryResult] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  // Função categorizar a transação pelo nome
  const getCategoryByTransactionNamePrompt = (customText: string) => {
    return `1. Indique a qual categoria esse nome de transação pertence: "${customText}", essas são as categorias:
${formatCategoriesForPrompt()}
2. Avalie a confiança dessa categorização em uma escala de 0 a 1.
3. Faça uma breve explicação de por que essa categoria foi escolhida.

Responda somente com esse JSON e nada mais:
{
  "categoryName": "Category Name",
  "confidence": 0.85,
  "reasoning": "Brief explanation of why this category was chosen"
}`;
  };

  // Função para categorizar a transação pelo código MCC
  const getCategoryByMccPrompt = (mccCode: string) => {
    return `Faça a avaliação de uma transação de cartão de crédito baseada no seu código MCC:
    1. Consulte a definição desse código MCC: "${mccCode}"
    2. Encaixe essa definição em uma das categorias abaixo:
${formatCategoriesForPrompt()}

3. Avalie a confiança dessa categorização em uma escala de 0 a 1.
4. Faça uma breve explicação de por que essa categoria foi escolhida.

Responda somente com esse JSON e nada mais:
{
  "definition": "Definição do código MCC",
  "categoryName": "Category Name",
  "confidence": 0.85,
  "reasoning": "Brief explanation of why this category was chosen"
}`;
  };

  const testGemini = async () => {
    try {
      setIsLoading(true);
      setResponse("");
      setMccResponse("");
      setMccCategoryResult("");
      setError("");

      // Se não houver texto personalizado, usar um exemplo padrão
      const customText = transactionName.trim() || "Exemplo de transação";
      const fullPrompt = getCategoryByTransactionNamePrompt(customText);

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

      // Se houver código MCC, enviar para categorização também
      if (mccCode.trim()) {
        // Primeiro tenta buscar no mapeamento local
        const mccRes = await fetch(`/api/mcc-category?code=${mccCode.trim()}`);
        const mccData = await mccRes.json();

        if (mccData.success) {
          setMccCategoryResult(JSON.stringify(mccData.data, null, 2));
        } else {
          setMccCategoryResult(
            `Código MCC ${mccCode.trim()} não encontrado no mapeamento`
          );
        }

        // Também faz a categorização via Gemini para comparação
        const mccPrompt = getCategoryByMccPrompt(mccCode.trim());

        const geminiRes = await fetch("/api/test-gemini", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: mccPrompt }),
        });

        const geminiData = await geminiRes.json();

        if (geminiData.success) {
          setMccResponse(geminiData.response);
        }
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
          <h1 className="text-4xl font-bold mb-2">
            🧪 Teste categorizador [ADMIN]
          </h1>
          <p className="text-gray-600">
            Ferramenta administrativa para testar categorização de transações
          </p>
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

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Código MCC:
              </label>
              <Input
                value={mccCode}
                onChange={e => setMccCode(e.target.value)}
                placeholder="Ex: 5912, 5814, 5541..."
                disabled={isLoading}
              />
              <p className="text-xs text-gray-500 mt-1">
                Código MCC (Merchant Category Code) - opcional, ajuda na
                categorização
              </p>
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
                <h4 className="font-semibold mb-2">
                  ✅ Retorno do Gemini [Nome da transação]:
                </h4>
                <div className="p-4 bg-white rounded border">
                  <p className="whitespace-pre-wrap">{response}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {mccCategoryResult && (
          <Card className="border-blue-200 bg-blue-50">
            <CardContent className="pt-6">
              <div className="text-blue-700">
                <h4 className="font-semibold mb-2">
                  🎯 Categoria do Mapeamento Local [Código MCC]:
                </h4>
                <div className="p-4 bg-white rounded border">
                  <p className="whitespace-pre-wrap">{mccCategoryResult}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {mccResponse && (
          <Card className="border-green-200 bg-green-50">
            <CardContent className="pt-6">
              <div className="text-green-700">
                <h4 className="font-semibold mb-2">
                  ✅ Comparação Gemini [Código MCC]:
                </h4>
                <div className="p-4 bg-white rounded border">
                  <p className="whitespace-pre-wrap">{mccResponse}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Preview dos prompts que serão enviados */}
        {(transactionName.trim() || mccCode.trim()) && (
          <Card className="bg-gray-50 border-gray-200">
            <CardContent className="pt-6">
              <div className="text-gray-700">
                <h4 className="font-semibold mb-2">👀 Prompts:</h4>

                {transactionName.trim() && (
                  <div className="mb-4">
                    <h5 className="font-medium text-gray-600 mb-2">
                      📝 Prompt para Nome da Transação:
                    </h5>
                    <div className="p-4 bg-white rounded border text-sm">
                      <p className="whitespace-pre-wrap">
                        {getCategoryByTransactionNamePrompt(
                          transactionName.trim()
                        )}
                      </p>
                    </div>
                  </div>
                )}

                {mccCode.trim() && (
                  <div>
                    <h5 className="font-medium text-gray-600 mb-2">
                      🔢 Prompt para Código MCC:
                    </h5>
                    <div className="p-4 bg-white rounded border text-sm">
                      <p className="whitespace-pre-wrap">
                        {getCategoryByMccPrompt(mccCode.trim())}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
