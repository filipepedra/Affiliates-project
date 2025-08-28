"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export default function TesteGeminiPage() {
  const [prompt, setPrompt] = useState("");
  const [response, setResponse] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  const testGemini = async () => {
    try {
      setIsLoading(true);
      setResponse("");
      setError("");

      const res = await fetch("/api/test-gemini", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: prompt || "Olá, teste!" }),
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
          <h1 className="text-4xl font-bold mb-2">🧪 Teste do Gemini</h1>
          <p className="text-muted-foreground">
            Teste a API do Google Gemini de forma simples e direta
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <span>🚀 Teste Personalizado</span>
              <Badge variant="secondary">POST /api/test-gemini</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <Input
              value={prompt}
              onChange={e => setPrompt(e.target.value)}
              placeholder="Digite algo para testar (opcional)"
              disabled={isLoading}
            />

            <Button
              onClick={testGemini}
              disabled={isLoading}
              className="w-full"
            >
              {isLoading ? "⏳ Testando..." : "🧠 Testar Gemini"}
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
                <h4 className="font-semibold mb-2">✅ Resposta do Gemini:</h4>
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
                <li>
                  Digite um prompt personalizado e clique em "Testar Gemini"
                </li>
                <li>Ou use o "Teste Rápido" para uma resposta padrão</li>
                <li>Verifique o console do navegador para logs detalhados</li>
                <li>Verifique o terminal para logs do servidor</li>
              </ul>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
