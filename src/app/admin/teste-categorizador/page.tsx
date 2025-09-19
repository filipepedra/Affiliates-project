"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatCategoriesForPrompt } from "@/lib/constants/expense-categories";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";

interface Transaction {
  id: string;
  transactionDateTime: string; // Data da transação (campo principal)
  transactionName: string;
  payeeMCC: number | null;
  amount: {
    amount: number;
    currency: string;
  };
  creditDebitType?: string;
  transactionType?: string;
  transactionalAdditionalInfo?: string;
  paymentType?: string;
}

interface CategoryResult {
  categoryName?: string;
  confidence?: number;
  reasoning?: string;
  error?: string;
}

interface TransactionWithCategories extends Transaction {
  stringCategory?: CategoryResult;
  mccCategory?: string;
  enhancedCategory?: CategoryResult;
  isProcessing?: boolean;
  isReasoningExpanded?: boolean;
}

export default function TesteCategorizadorPage() {
  const [transactions, setTransactions] = useState<TransactionWithCategories[]>(
    []
  );
  const [isLoading, setIsLoading] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");
  const [processedCount, setProcessedCount] = useState(0);
  const [transactionCount, setTransactionCount] = useState(100);
  const [targetUserId, setTargetUserId] = useState("");

  // Função para categorizar a transação pelo nome (método original)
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

  // Função para categorização melhorada com mais contexto
  const getEnhancedCategoryPrompt = (transaction: Transaction) => {
    const date = new Date(transaction.transactionDateTime);
    const dayOfWeek = date.toLocaleDateString("pt-BR", { weekday: "long" });
    const isWeekend = date.getDay() === 0 || date.getDay() === 6;

    return `Analise esta transação de cartão de crédito e categorize-a baseado em TODAS as informações disponíveis:

INFORMAÇÕES DA TRANSAÇÃO:
- Nome: "${transaction.transactionName}"
- Valor: R$ ${transaction.amount.amount.toFixed(2)}
- Data: ${date.toLocaleDateString("pt-BR")} (${dayOfWeek}${isWeekend ? " - Fim de semana" : ""})
- Código MCC: ${transaction.payeeMCC || "Não informado"}
- Tipo: ${transaction.creditDebitType || "Não informado"}
${transaction.transactionalAdditionalInfo ? `- Informações adicionais: "${transaction.transactionalAdditionalInfo}"` : ""}

CONTEXTO PARA ANÁLISE:
- Valores baixos (até R$ 50): podem ser taxas, pequenas compras, lanches
- Valores médios (R$ 50-500): compras do dia a dia, restaurantes, serviços
- Valores altos (acima de R$ 500): podem ser eletrônicos, móveis, viagens
- Fins de semana: mais propensos a lazer, restaurantes, entretenimento
- Dias úteis: trabalho, transporte, alimentação no trabalho
- Código MCC: use como dica, mas priorize o contexto geral

CATEGORIAS DISPONÍVEIS:
${formatCategoriesForPrompt()}

INSTRUÇÕES:
1. Analise TODAS as informações fornecidas
2. Considere o valor, data, nome e contexto
3. Use o código MCC como dica adicional (não como regra absoluta)
4. Avalie a confiança da categorização (0 a 1)
5. Explique seu raciocínio considerando todas as informações

Responda APENAS com este JSON:
{
  "categoryName": "Nome da Categoria",
  "confidence": 0.85,
  "reasoning": "Explicação detalhada considerando valor, data, nome e contexto"
}`;
  };

  const loadTransactions = async (count: number = transactionCount) => {
    try {
      setIsLoading(true);
      setError("");

      const url = new URL(
        "/api/credit-card-transactions-recent",
        window.location.origin
      );
      url.searchParams.set("limit", count.toString());
      if (targetUserId.trim()) {
        url.searchParams.set("userId", targetUserId.trim());
      }

      const res = await fetch(url.toString());
      const data = await res.json();

      if (data.success) {
        setTransactions(data.data);
        console.log(`Carregadas ${data.data.length} transações:`, data.data[0]); // Debug
      } else {
        setError("Erro ao carregar transações");
      }
    } catch (fetchError) {
      setError(`Erro na requisição: ${fetchError}`);
    } finally {
      setIsLoading(false);
    }
  };

  // Categorizar por nome usando Gemini (método original)
  const categorizeByName = async (
    transactionName: string
  ): Promise<CategoryResult> => {
    try {
      const prompt = getCategoryByTransactionNamePrompt(transactionName);

      console.log(
        "Enviando prompt para Gemini:",
        prompt.substring(0, 100) + "..."
      );

      const res = await fetch("/api/teste-categorizador", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
      });

      const data = await res.json();
      console.log("Resposta completa da API:", data);

      if (data.success) {
        try {
          // Log da resposta para debug
          console.log("Resposta bruta do Gemini:", data.response);

          // Limpar a resposta removendo possível markdown
          const cleanResponse = data.response
            .replace(/```json\n?|\n?```/g, "")
            .trim();

          console.log("Resposta limpa para parse:", cleanResponse);

          const parsed = JSON.parse(cleanResponse);

          console.log("JSON parseado com sucesso:", parsed);

          return {
            categoryName: parsed.categoryName,
            confidence: parsed.confidence,
            reasoning: parsed.reasoning,
          };
        } catch (parseError) {
          console.error("❌ Erro no parse do JSON:", parseError);
          console.error("Resposta que falhou no parse:", data.response);
          return {
            error: `Erro ao processar JSON do Gemini. Resposta: "${data.response?.substring(0, 100)}..."`,
          };
        }
      } else {
        console.error("❌ API retornou erro:", data.error);
        return { error: data.error || "Erro na API" };
      }
    } catch (error) {
      console.error("❌ Erro na requisição para Gemini:", error);
      return { error: `Erro na requisição: ${error}` };
    }
  };

  // Categorizar com método melhorado (contexto completo)
  const categorizeWithEnhancedContext = async (
    transaction: Transaction
  ): Promise<CategoryResult> => {
    try {
      const prompt = getEnhancedCategoryPrompt(transaction);

      console.log(
        "Enviando prompt melhorado para Gemini:",
        prompt.substring(0, 100) + "..."
      );

      const res = await fetch("/api/teste-categorizador", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
      });

      const data = await res.json();
      console.log("Resposta completa da API (método melhorado):", data);

      if (data.success) {
        try {
          // Log da resposta para debug
          console.log(
            "Resposta bruta do Gemini (método melhorado):",
            data.response
          );

          // Limpar a resposta removendo possível markdown
          const cleanResponse = data.response
            .replace(/```json\n?|\n?```/g, "")
            .trim();

          console.log(
            "Resposta limpa para parse (método melhorado):",
            cleanResponse
          );

          const parsed = JSON.parse(cleanResponse);

          console.log("JSON parseado com sucesso (método melhorado):", parsed);

          return {
            categoryName: parsed.categoryName,
            confidence: parsed.confidence,
            reasoning: parsed.reasoning,
          };
        } catch (parseError) {
          console.error(
            "❌ Erro no parse do JSON (método melhorado):",
            parseError
          );
          console.error("Resposta que falhou no parse:", data.response);
          return {
            error: `Erro ao processar JSON do Gemini. Resposta: "${data.response?.substring(0, 100)}..."`,
          };
        }
      } else {
        console.error("❌ API retornou erro (método melhorado):", data.error);
        return { error: data.error || "Erro na API" };
      }
    } catch (error) {
      console.error(
        "❌ Erro na requisição para Gemini (método melhorado):",
        error
      );
      return { error: `Erro na requisição: ${error}` };
    }
  };

  // Categorizar por MCC usando arquivo otimizado
  const categorizeByMCC = async (mccCode: number): Promise<string> => {
    try {
      const res = await fetch(`/api/mcc-category?code=${mccCode}`);
      const data = await res.json();

      if (data.success) {
        return data.data.category;
      } else {
        return "Não encontrado";
      }
    } catch {
      return "Erro na busca";
    }
  };

  // Processar todas as categorizações
  const processAllCategorizations = async () => {
    if (isProcessing) return;

    setIsProcessing(true);
    setProcessedCount(0);
    setError("");

    const updatedTransactions = [...transactions];

    for (let i = 0; i < updatedTransactions.length; i++) {
      const transaction = updatedTransactions[i];

      // Marcar como processando
      transaction.isProcessing = true;
      setTransactions([...updatedTransactions]);

      try {
        // Categorização por nome (método original)
        console.log(
          `Processando transação ${i + 1}: ${transaction.transactionName}`
        );

        const stringCategory = await categorizeByName(
          transaction.transactionName
        );
        transaction.stringCategory = stringCategory;

        // Categorização melhorada (contexto completo)
        const enhancedCategory =
          await categorizeWithEnhancedContext(transaction);
        transaction.enhancedCategory = enhancedCategory;

        // Categorização por MCC (só se tiver código MCC)
        if (transaction.payeeMCC) {
          const mccCategory = await categorizeByMCC(transaction.payeeMCC);
          transaction.mccCategory = mccCategory;
        } else {
          transaction.mccCategory = "Sem código MCC";
        }

        transaction.isProcessing = false;
        setProcessedCount(i + 1);
        setTransactions([...updatedTransactions]);

        console.log(`✅ Transação ${i + 1} processada com sucesso`);

        // Delay entre requisições para não sobrecarregar a API
        if (i < updatedTransactions.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
      } catch (error) {
        console.error(`❌ Erro no processamento da transação ${i + 1}:`, error);
        transaction.isProcessing = false;
        transaction.stringCategory = { error: "Erro no processamento" };
        transaction.mccCategory = "Erro";
        setTransactions([...updatedTransactions]);
      }
    }

    setIsProcessing(false);
    console.log("🎉 Processamento de todas as transações concluído!");
  };

  const formatDate = (dateString: string) => {
    try {
      if (!dateString) {
        return "Sem data";
      }

      const date = new Date(dateString);

      // Verifica se a data é válida
      if (isNaN(date.getTime())) {
        console.warn("Data inválida:", dateString);
        return "Data inválida";
      }

      return date.toLocaleDateString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      });
    } catch (error) {
      console.error("Erro ao formatar data:", error);
      return "Erro na data";
    }
  };

  const formatAmount = (amount: number, currency: string) => {
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: currency || "BRL",
    }).format(amount);
  };

  const toggleReasoningExpansion = (transactionId: string) => {
    setTransactions(prev =>
      prev.map(transaction =>
        transaction.id === transactionId
          ? {
              ...transaction,
              isReasoningExpanded: !transaction.isReasoningExpanded,
            }
          : transaction
      )
    );
  };

  const getCategorizationStatus = (transaction: TransactionWithCategories) => {
    if (!transaction.stringCategory?.categoryName || !transaction.mccCategory) {
      return "processing";
    }

    const mccCat = transaction.mccCategory.toLowerCase().trim();

    // Casos especiais
    if (mccCat === "sem código mcc") {
      return "no_mcc";
    }
    if (mccCat === "não encontrado" || mccCat === "erro") {
      return "mcc_error";
    }

    // Comparar categorias (case-insensitive)
    const stringCat = transaction.stringCategory.categoryName
      .toLowerCase()
      .trim();

    return stringCat === mccCat ? "equal" : "different";
  };

  if (isLoading) {
    return (
      <div className="container mx-auto p-8">
        <div className="max-w-7xl mx-auto space-y-6">
          <div className="text-center">
            <h1 className="text-4xl font-bold mb-2">
              🧪 Teste categorizador [ADMIN]
            </h1>
            <p className="text-gray-600">Carregando transações...</p>
          </div>
          <Card>
            <CardContent className="p-6">
              <div className="space-y-4">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-16 w-full" />
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="text-center">
          <h1 className="text-4xl font-bold mb-2">
            🧪 Teste categorizador [ADMIN]
          </h1>
          <p className="text-gray-600">
            Análise de transações recentes com categorização por nome e MCC
          </p>
        </div>

        {error && (
          <Card className="border-red-200 bg-red-50">
            <CardContent className="p-4">
              <div className="text-red-700">
                <h4 className="font-semibold mb-2">❌ Erro:</h4>
                <p>{error}</p>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Controles de carregamento */}
        <Card>
          <CardHeader>
            <CardTitle>⚙️ Configurações</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-2">
                <Label
                  htmlFor="transaction-count"
                  className="text-sm font-medium"
                >
                  Quantidade de transações:
                </Label>
                <Input
                  id="transaction-count"
                  type="number"
                  min="1"
                  max="1000"
                  value={transactionCount.toString()}
                  onChange={e => {
                    const value = e.target.value;
                    if (value === "" || value === "0") {
                      setTransactionCount(1);
                    } else {
                      const numValue = parseInt(value, 10);
                      if (!isNaN(numValue) && numValue >= 1) {
                        setTransactionCount(numValue);
                      }
                    }
                  }}
                  className="w-24"
                />
              </div>
              <div className="flex items-center gap-2">
                <Label htmlFor="target-user-id" className="text-sm font-medium">
                  User ID (opcional):
                </Label>
                <Input
                  id="target-user-id"
                  type="text"
                  placeholder="user_xxx..."
                  value={targetUserId}
                  onChange={e => setTargetUserId(e.target.value)}
                  className="w-48"
                />
              </div>
              <Button
                onClick={() => loadTransactions(transactionCount)}
                disabled={isLoading || transactionCount < 1}
                className="bg-blue-600 hover:bg-blue-700"
              >
                {isLoading ? (
                  <>
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                    Carregando...
                  </>
                ) : (
                  <>📊 Carregar Transações</>
                )}
              </Button>
              {transactions.length > 0 && (
                <div className="text-sm text-gray-600">
                  {transactions.length} transações carregadas
                  {targetUserId.trim() && (
                    <span className="ml-2 text-blue-600 font-medium">
                      • User: {targetUserId}
                    </span>
                  )}
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Tabela de resumo de status */}
        {transactions.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>📈 Resumo de Categorizações</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="text-center p-4 bg-green-50 rounded-lg border border-green-200">
                  <div className="text-2xl font-bold text-green-700">
                    {
                      transactions.filter(
                        t => getCategorizationStatus(t) === "equal"
                      ).length
                    }
                  </div>
                  <div className="text-sm text-green-600">✅ Igual</div>
                </div>
                <div className="text-center p-4 bg-yellow-50 rounded-lg border border-yellow-200">
                  <div className="text-2xl font-bold text-yellow-700">
                    {
                      transactions.filter(
                        t => getCategorizationStatus(t) === "no_mcc"
                      ).length
                    }
                  </div>
                  <div className="text-sm text-yellow-600">
                    📋 Sem código MCC
                  </div>
                </div>
                <div className="text-center p-4 bg-red-50 rounded-lg border border-red-200">
                  <div className="text-2xl font-bold text-red-700">
                    {
                      transactions.filter(
                        t => getCategorizationStatus(t) === "different"
                      ).length
                    }
                  </div>
                  <div className="text-sm text-red-600">⚠️ Divergência</div>
                </div>
                <div className="text-center p-4 bg-gray-50 rounded-lg border border-gray-200">
                  <div className="text-2xl font-bold text-gray-700">
                    {
                      transactions.filter(
                        t =>
                          getCategorizationStatus(t) === "processing" ||
                          !getCategorizationStatus(t)
                      ).length
                    }
                  </div>
                  <div className="text-sm text-gray-600">⏳ Processando</div>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              <span>📊 Transações Recentes ({transactions.length})</span>
              <div className="flex items-center gap-4">
                {isProcessing && (
                  <Badge variant="secondary">
                    Processando: {processedCount}/{transactions.length}
                  </Badge>
                )}
                <Button
                  onClick={() => processAllCategorizations()}
                  disabled={isProcessing || transactions.length === 0}
                  className="bg-purple-600 hover:bg-purple-700"
                >
                  {isProcessing ? (
                    <>
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                      Categorizando...
                    </>
                  ) : (
                    <>🚀 Categorizar Todas</>
                  )}
                </Button>
              </div>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {transactions.length === 0 ? (
              <div className="text-center py-8">
                <p className="text-gray-500">Nenhuma transação encontrada</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-24">Data</TableHead>
                      <TableHead className="min-w-48">
                        Nome da Transação
                      </TableHead>
                      <TableHead className="w-20">Valor</TableHead>
                      <TableHead className="w-24">Código MCC</TableHead>
                      <TableHead className="min-w-96">
                        Categorização por String
                      </TableHead>
                      <TableHead className="min-w-96">
                        Categorização Melhorada
                      </TableHead>
                      <TableHead className="w-40">
                        Categorização por MCC
                      </TableHead>
                      <TableHead className="w-48">
                        Diferenças Detectadas
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {transactions.map(transaction => (
                      <TableRow key={transaction.id}>
                        <TableCell className="text-sm">
                          {formatDate(transaction.transactionDateTime)}
                        </TableCell>
                        <TableCell className="font-medium">
                          {transaction.transactionName}
                        </TableCell>
                        <TableCell className="text-sm">
                          {formatAmount(
                            transaction.amount.amount,
                            transaction.amount.currency
                          )}
                        </TableCell>
                        <TableCell className="text-sm">
                          {transaction.payeeMCC || "-"}
                        </TableCell>
                        <TableCell>
                          {transaction.isProcessing ? (
                            <div className="flex items-center gap-2">
                              <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-purple-600"></div>
                              <span className="text-sm text-gray-500">
                                Processando...
                              </span>
                            </div>
                          ) : transaction.stringCategory ? (
                            transaction.stringCategory.error ? (
                              <Badge
                                variant="destructive"
                                className="text-xs"
                                title={transaction.stringCategory.error}
                              >
                                Erro no processamento
                              </Badge>
                            ) : (
                              <div className="space-y-1">
                                <Badge variant="default" className="text-xs">
                                  {transaction.stringCategory.categoryName}
                                </Badge>
                                <div className="text-xs text-gray-500">
                                  Confiança:{" "}
                                  {(
                                    (transaction.stringCategory.confidence ||
                                      0) * 100
                                  ).toFixed(0)}
                                  %
                                </div>
                                <div className="text-xs text-gray-400 max-w-80">
                                  {transaction.stringCategory.reasoning &&
                                  transaction.stringCategory.reasoning.length >
                                    100 ? (
                                    <div>
                                      <div
                                        className={`leading-relaxed break-words ${
                                          !transaction.isReasoningExpanded
                                            ? "line-clamp-2"
                                            : ""
                                        }`}
                                      >
                                        {transaction.stringCategory.reasoning}
                                      </div>
                                      <button
                                        onClick={() =>
                                          toggleReasoningExpansion(
                                            transaction.id
                                          )
                                        }
                                        className="text-blue-500 hover:text-blue-700 text-xs mt-1 underline"
                                      >
                                        {transaction.isReasoningExpanded
                                          ? "Ver menos"
                                          : "Ver mais"}
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="leading-relaxed break-words">
                                      {transaction.stringCategory.reasoning}
                                    </div>
                                  )}
                                </div>
                              </div>
                            )
                          ) : (
                            <span className="text-gray-400 text-sm">
                              Não processado
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          {transaction.isProcessing ? (
                            <div className="flex items-center gap-2">
                              <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-green-600"></div>
                              <span className="text-sm text-gray-500">
                                Processando...
                              </span>
                            </div>
                          ) : transaction.enhancedCategory ? (
                            transaction.enhancedCategory.error ? (
                              <Badge variant="destructive" className="text-xs">
                                {transaction.enhancedCategory.error}
                              </Badge>
                            ) : (
                              <div className="space-y-1">
                                <Badge
                                  variant="default"
                                  className="text-xs bg-green-100 text-green-800"
                                >
                                  {transaction.enhancedCategory.categoryName}
                                </Badge>
                                <div className="text-xs text-gray-500">
                                  Confiança:{" "}
                                  {(
                                    (transaction.enhancedCategory.confidence ||
                                      0) * 100
                                  ).toFixed(0)}
                                  %
                                </div>
                                <div
                                  className="text-xs text-gray-400 max-w-80 leading-relaxed break-words"
                                  title={transaction.enhancedCategory.reasoning}
                                >
                                  {transaction.enhancedCategory.reasoning &&
                                  transaction.enhancedCategory.reasoning
                                    .length > 100 ? (
                                    <div>
                                      <div
                                        className={`leading-relaxed break-words ${
                                          !transaction.isReasoningExpanded
                                            ? "line-clamp-2"
                                            : ""
                                        }`}
                                      >
                                        {transaction.enhancedCategory.reasoning}
                                      </div>
                                      <button
                                        onClick={() =>
                                          toggleReasoningExpansion(
                                            transaction.id
                                          )
                                        }
                                        className="text-blue-500 hover:text-blue-700 text-xs mt-1 underline"
                                      >
                                        {transaction.isReasoningExpanded
                                          ? "Ver menos"
                                          : "Ver mais"}
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="leading-relaxed break-words">
                                      {transaction.enhancedCategory.reasoning}
                                    </div>
                                  )}
                                </div>
                              </div>
                            )
                          ) : (
                            <span className="text-gray-400 text-sm">
                              Não processado
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          {transaction.isProcessing ? (
                            <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-blue-600"></div>
                          ) : transaction.mccCategory ? (
                            <Badge
                              variant={
                                transaction.mccCategory === "Não encontrado" ||
                                transaction.mccCategory === "Sem código MCC"
                                  ? "outline"
                                  : "secondary"
                              }
                              className="text-xs"
                            >
                              {transaction.mccCategory}
                            </Badge>
                          ) : (
                            <span className="text-gray-400 text-sm">
                              Não processado
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          {(() => {
                            const status = getCategorizationStatus(transaction);

                            if (transaction.isProcessing) {
                              return (
                                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-orange-600"></div>
                              );
                            }

                            switch (status) {
                              case "no_mcc":
                                return (
                                  <Badge
                                    variant="outline"
                                    className="text-xs bg-yellow-50 text-yellow-700 border-yellow-300"
                                  >
                                    📋 Sem código MCC
                                  </Badge>
                                );
                              case "mcc_error":
                                return (
                                  <Badge
                                    variant="destructive"
                                    className="text-xs"
                                  >
                                    ❌ Erro MCC
                                  </Badge>
                                );
                              case "different":
                                return (
                                  <div className="space-y-1">
                                    <Badge
                                      variant="destructive"
                                      className="text-xs"
                                    >
                                      ⚠️ Divergência
                                    </Badge>
                                    <div className="text-xs text-gray-600">
                                      <div className="font-medium">
                                        String:{" "}
                                        {
                                          transaction.stringCategory
                                            ?.categoryName
                                        }
                                      </div>
                                      <div className="font-medium">
                                        MCC: {transaction.mccCategory}
                                      </div>
                                    </div>
                                  </div>
                                );
                              case "equal":
                                return (
                                  <Badge
                                    variant="default"
                                    className="text-xs bg-green-100 text-green-800"
                                  >
                                    ✅ Igual
                                  </Badge>
                                );
                              default:
                                return (
                                  <span className="text-gray-400 text-sm">
                                    Não processado
                                  </span>
                                );
                            }
                          })()}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
