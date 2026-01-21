"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import {
  creditCardTransactionCategorization,
  creditCardDebitIdentifier,
} from "@/lib/transactions/categorization/credit-card-transaction-categorization";
import { accountTransactionCategorization } from "@/lib/transactions/categorization/account-transaction-categorization";
import type {
  CreditCardDebitIdentifier,
  AccountDebitIdentifierGeneric,
  AccountDebitIdentifierPJ,
  AccountCreditIdentifierGeneric,
  AccountCreditIdentifierPJ,
  ClassificationResult,
} from "@/lib/transactions/types";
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
  // Campos específicos do unifiedTransactions
  sourceType: string; // 'account' ou 'credit_card'
  partiePersonType?: string | null; // 'PESSOA_NATURAL' ou 'PESSOA_JURIDICA'
  sameHolder?: boolean;
  bankName?: string | null;
  isInstallment?: boolean;
  isBillPayment?: boolean;
  isInvestment?: boolean;
  // Campos calculados
  monthYear?: string;
  dayOfWeek?: number;
  amountAbs?: number;
}

interface TransactionWithCategories extends Transaction {
  creditCardDebitIdentifier?: CreditCardDebitIdentifier;
  accountDebitIdentifierGeneric?: AccountDebitIdentifierGeneric;
  accountDebitIdentifierPJ?: AccountDebitIdentifierPJ;
  accountCreditIdentifierGeneric?: AccountCreditIdentifierGeneric;
  accountCreditIdentifierPJ?: AccountCreditIdentifierPJ;
  classificationResult?: ClassificationResult;
  classifierType?: string; // Tipo do classificador usado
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

  const loadTransactions = async (count: number = transactionCount) => {
    try {
      setIsLoading(true);
      setError("");

      const url = new URL(
        "/api/unified-transactions-recent",
        window.location.origin
      );
      url.searchParams.set("limit", count.toString());
      if (targetUserId.trim()) {
        url.searchParams.set("userId", targetUserId.trim());
      }

      const res = await fetch(url.toString());
      const data = await res.json();

      if (data.success) {
        // Filtrar transações indesejadas
        const filteredTransactions = data.data.filter(
          (transaction: TransactionWithCategories) => {
            // Excluir transações com sameHolder=true, isBillPayment=true ou isInvestment=true
            return !(
              transaction.sameHolder === true ||
              transaction.isBillPayment === true ||
              transaction.isInvestment === true
            );
          }
        );

        setTransactions(filteredTransactions);
        console.log(
          `Carregadas ${data.data.length} transações, ${filteredTransactions.length} após filtro:`,
          filteredTransactions[0]
        ); // Debug
      } else {
        setError("Erro ao carregar transações");
      }
    } catch (fetchError) {
      setError(`Erro na requisição: ${fetchError}`);
    } finally {
      setIsLoading(false);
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
        // Categorização completa da transação
        console.log(
          `🔄 Processando transação ${i + 1}: ${transaction.transactionName} (${transaction.sourceType})`
        );

        // Lógica específica por tipo de transação
        if (transaction.sourceType === "credit_card") {
          // Usar a função unificada creditCardTransactionCategorization
          // que internamente decide entre creditCardCreditClassifier ou creditCardDebitClassifier
          console.log(
            `💳 Processando cartão de crédito (${transaction.creditDebitType})...`
          );

          // Para DÉBITO: obter o identifier para exibir detalhes
          if (transaction.creditDebitType !== "CREDITO") {
            const identifierResult = await creditCardDebitIdentifier(
              transaction.transactionName,
              transaction.amount.amount,
              transaction.transactionDateTime,
              transaction.payeeMCC,
              transaction.creditDebitType || "DEBITO"
            );
            transaction.creditCardDebitIdentifier = identifierResult;
          }

          const classificationResult =
            await creditCardTransactionCategorization(
              transaction.transactionName,
              transaction.amount.amount,
              transaction.transactionDateTime,
              transaction.payeeMCC,
              transaction.creditDebitType || "DEBITO",
              transaction.transactionType
            );
          transaction.classificationResult =
            classificationResult.status === "ok"
              ? classificationResult.result
              : undefined;

          // Definir tipo do classificador baseado no creditDebitType e nome
          if (transaction.creditDebitType === "CREDITO") {
            transaction.classifierType = "CreditCardCreditClassifier";
          } else {
            // Para débito, identificar qual classifier específico foi usado
            if (transaction.transactionName.toLowerCase().includes("ifd")) {
              transaction.classifierType = "CreditCardDebitClassifier (iFood)";
            } else if (
              transaction.transactionName.toLowerCase().includes("apple")
            ) {
              transaction.classifierType = "CreditCardDebitClassifier (Apple)";
            } else {
              transaction.classifierType =
                "CreditCardDebitClassifier (Generic)";
            }
          }
        } else if (transaction.sourceType === "account") {
          // Para conta: usar wrappers universais
          console.log(
            `🏦 Transação de conta - Tipo: ${transaction.creditDebitType}`
          );

          // Usar função unificada de categorização
          const result = await accountTransactionCategorization(
            transaction.transactionName,
            transaction.amount.amount,
            transaction.transactionDateTime,
            transaction.creditDebitType || "",
            transaction.transactionalAdditionalInfo || "",
            transaction.amount.currency || "",
            "" // partieCnpjCpf não disponível na estrutura atual
          );

          // Armazenar resultado da classificação
          transaction.classificationResult =
            result.status === "ok" ? result.result : undefined;

          // Definir tipo do classifier baseado no creditDebitType
          if (result.status === "ok") {
            transaction.classifierType =
              transaction.creditDebitType === "CREDITO"
                ? "AccountCreditClassifier"
                : "AccountDebitClassifier";
          }
        }

        transaction.isProcessing = false;
        setProcessedCount(i + 1);
        setTransactions([...updatedTransactions]);

        console.log(`✅ Transaction ${i + 1} processed successfully`);

        // Delay entre requisições para não sobrecarregar a API
        if (i < updatedTransactions.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
      } catch (error) {
        console.error(`❌ Error processing transaction ${i + 1}:`, error);
        transaction.isProcessing = false;
        setTransactions([...updatedTransactions]);
      }
    }

    setIsProcessing(false);
    console.log("🎉 Finished processing all transactions!");
  };

  const formatDate = (dateString: string) => {
    try {
      if (!dateString) {
        return "Sem data";
      }

      const date = new Date(dateString);

      // Verifica se a data é válida
      if (isNaN(date.getTime())) {
        console.warn("Invalid date:", dateString);
        return "Data inválida";
      }

      return date.toLocaleDateString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        timeZone: "UTC", // Forçar UTC para evitar problemas de fuso
      });
    } catch (error) {
      console.error("Error formatting date:", error);
      return "Erro na data";
    }
  };

  const formatAmount = (amount: number, currency: string) => {
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: currency || "BRL",
    }).format(amount);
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
          <p className="text-gray-600 mb-4">
            ℹ️ Transações filtradas: sameHolder=true, isBillPayment=true,
            isInvestment=true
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
                      Processando...
                    </>
                  ) : (
                    <>🚀 Processar Todas</>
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
                      <TableHead className="w-20">Tipo</TableHead>
                      <TableHead className="w-24">Entrada/Saída</TableHead>
                      <TableHead className="min-w-48">
                        Nome da Transação
                      </TableHead>
                      <TableHead className="w-20">Valor</TableHead>
                      <TableHead className="w-24">Código MCC</TableHead>
                      <TableHead className="min-w-96">
                        IdentifierAgent
                      </TableHead>
                      <TableHead className="min-w-48">
                        ClassifierAgent
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {transactions.map(transaction => (
                      <TableRow key={transaction.id}>
                        <TableCell className="text-sm">
                          {formatDate(transaction.transactionDateTime)}
                        </TableCell>
                        <TableCell className="text-sm">
                          <Badge
                            variant={
                              transaction.sourceType === "credit_card"
                                ? "default"
                                : "secondary"
                            }
                          >
                            {transaction.sourceType === "credit_card"
                              ? "💳 Cartão"
                              : "🏦 Conta"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-sm">
                          <Badge
                            variant={
                              transaction.creditDebitType === "CREDITO"
                                ? "default"
                                : transaction.creditDebitType === "DEBITO"
                                  ? "destructive"
                                  : "outline"
                            }
                          >
                            {transaction.creditDebitType === "CREDITO"
                              ? "📈 Entrada"
                              : transaction.creditDebitType === "DEBITO"
                                ? "📉 Saída"
                                : "❓ Indefinido"}
                          </Badge>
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
                              <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-blue-600"></div>
                              <span className="text-sm text-gray-500">
                                Processando...
                              </span>
                            </div>
                          ) : transaction.sourceType === "credit_card" &&
                            transaction.creditCardDebitIdentifier ? (
                            <div className="space-y-2">
                              <div className="flex items-center gap-2">
                                <Badge
                                  variant="outline"
                                  className="text-xs bg-blue-50 text-blue-700"
                                >
                                  creditCardDebitIdentifier
                                </Badge>
                              </div>
                              <div className="flex items-center gap-2">
                                <Badge
                                  variant={
                                    transaction.creditCardDebitIdentifier
                                      .knowledge_level === "known"
                                      ? "default"
                                      : transaction.creditCardDebitIdentifier
                                            .knowledge_level === "inferred"
                                        ? "secondary"
                                        : "outline"
                                  }
                                  className="text-xs"
                                >
                                  {
                                    transaction.creditCardDebitIdentifier
                                      .knowledge_level
                                  }
                                </Badge>
                                <Badge
                                  variant={
                                    transaction.creditCardDebitIdentifier
                                      .mcc_fit === "alinhado"
                                      ? "default"
                                      : transaction.creditCardDebitIdentifier
                                            .mcc_fit === "genérico"
                                        ? "secondary"
                                        : "destructive"
                                  }
                                  className="text-xs"
                                >
                                  MCC:{" "}
                                  {
                                    transaction.creditCardDebitIdentifier
                                      .mcc_fit
                                  }
                                </Badge>
                              </div>
                              <div className="text-xs font-medium">
                                {
                                  transaction.creditCardDebitIdentifier
                                    .decision_kind
                                }
                              </div>
                              <div className="text-xs text-gray-600">
                                {transaction.creditCardDebitIdentifier.summary}
                              </div>
                              <div className="text-xs text-gray-500">
                                Base:{" "}
                                {
                                  transaction.creditCardDebitIdentifier
                                    .decision_basis
                                }
                              </div>
                            </div>
                          ) : transaction.sourceType === "credit_card" &&
                            transaction.creditDebitType === "CREDITO" ? (
                            <div className="space-y-2">
                              <div className="flex items-center gap-2">
                                <Badge
                                  variant="outline"
                                  className="text-xs bg-green-50 text-green-700"
                                >
                                  Crédito (sem identifier)
                                </Badge>
                              </div>
                              <div className="text-xs text-gray-600">
                                Categorizado diretamente por regras
                                determinísticas (cashback, estorno, etc.)
                              </div>
                            </div>
                          ) : transaction.sourceType === "account" &&
                            (transaction.accountDebitIdentifierGeneric ||
                              transaction.accountDebitIdentifierPJ ||
                              transaction.accountCreditIdentifierGeneric ||
                              transaction.accountCreditIdentifierPJ) ? (
                            <div className="space-y-2">
                              {/* Exibir AccountDebitIdentifierGeneric (Generic) */}
                              {transaction.accountDebitIdentifierGeneric && (
                                <div className="space-y-2">
                                  <div className="flex items-center gap-2">
                                    <Badge
                                      variant="outline"
                                      className="text-xs bg-orange-50 text-orange-700"
                                    >
                                      accountDebitIdentifierGeneric
                                    </Badge>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <Badge
                                      variant={
                                        transaction
                                          .accountDebitIdentifierGeneric
                                          .knowledge_level === "known"
                                          ? "default"
                                          : transaction
                                                .accountDebitIdentifierGeneric
                                                .knowledge_level === "inferred"
                                            ? "secondary"
                                            : "outline"
                                      }
                                      className="text-xs"
                                    >
                                      {
                                        transaction
                                          .accountDebitIdentifierGeneric
                                          .knowledge_level
                                      }
                                    </Badge>
                                    <Badge
                                      variant={
                                        transaction
                                          .accountDebitIdentifierGeneric
                                          .amount_fit === "plausível"
                                          ? "default"
                                          : "destructive"
                                      }
                                      className="text-xs"
                                    >
                                      Valor:{" "}
                                      {
                                        transaction
                                          .accountDebitIdentifierGeneric
                                          .amount_fit
                                      }
                                    </Badge>
                                  </div>
                                  <div className="text-xs font-medium">
                                    {
                                      transaction.accountDebitIdentifierGeneric
                                        .decision_kind
                                    }
                                  </div>
                                  <div className="text-xs text-gray-600">
                                    {
                                      transaction.accountDebitIdentifierGeneric
                                        .summary
                                    }
                                  </div>
                                  <div className="text-xs text-gray-500">
                                    Base:{" "}
                                    {
                                      transaction.accountDebitIdentifierGeneric
                                        .decision_basis
                                    }
                                  </div>
                                </div>
                              )}

                              {/* Exibir AccountDebitIdentifierPJ (Com dados da empresa) */}
                              {transaction.accountDebitIdentifierPJ && (
                                <div className="space-y-2 border-l-2 border-blue-200 pl-2">
                                  <div className="flex items-center gap-2">
                                    <Badge
                                      variant="outline"
                                      className="text-xs bg-blue-50 text-blue-700"
                                    >
                                      accountDebitIdentifierPJ
                                    </Badge>
                                    <div className="text-xs text-blue-600 font-medium">
                                      🏢 Análise com dados da empresa
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <Badge
                                      variant={
                                        transaction.accountDebitIdentifierPJ
                                          .knowledge_level === "known"
                                          ? "default"
                                          : transaction.accountDebitIdentifierPJ
                                                .knowledge_level === "inferred"
                                            ? "secondary"
                                            : "outline"
                                      }
                                      className="text-xs"
                                    >
                                      {
                                        transaction.accountDebitIdentifierPJ
                                          .knowledge_level
                                      }
                                    </Badge>
                                    <Badge
                                      variant="secondary"
                                      className="text-xs"
                                    >
                                      Empresa:{" "}
                                      {(() => {
                                        const razaoSocial =
                                          transaction.accountDebitIdentifierPJ
                                            .reason_razao_social;
                                        return razaoSocial.length > 30
                                          ? razaoSocial.substring(0, 30) + "..."
                                          : razaoSocial;
                                      })()}
                                    </Badge>
                                  </div>
                                  <div className="text-xs font-medium">
                                    {
                                      transaction.accountDebitIdentifierPJ
                                        .decision_kind
                                    }
                                  </div>
                                  <div className="text-xs text-gray-600">
                                    {
                                      transaction.accountDebitIdentifierPJ
                                        .summary
                                    }
                                  </div>
                                  <div className="text-xs text-gray-500">
                                    Base:{" "}
                                    {
                                      transaction.accountDebitIdentifierPJ
                                        .decision_basis
                                    }
                                  </div>
                                </div>
                              )}

                              {/* Exibir AccountCreditIdentifier (Generic) */}
                              {transaction.accountCreditIdentifierGeneric && (
                                <div className="space-y-2">
                                  <div className="flex items-center gap-2">
                                    <Badge
                                      variant="outline"
                                      className="text-xs bg-green-50 text-green-700"
                                    >
                                      accountCreditIdentifierGeneric
                                    </Badge>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <Badge
                                      variant={
                                        transaction
                                          .accountCreditIdentifierGeneric
                                          .knowledge_level === "known"
                                          ? "default"
                                          : transaction
                                                .accountCreditIdentifierGeneric
                                                .knowledge_level === "inferred"
                                            ? "secondary"
                                            : "outline"
                                      }
                                      className="text-xs"
                                    >
                                      {
                                        transaction
                                          .accountCreditIdentifierGeneric
                                          .knowledge_level
                                      }
                                    </Badge>
                                    <Badge
                                      variant={
                                        transaction
                                          .accountCreditIdentifierGeneric
                                          .amount_fit === "plausível"
                                          ? "default"
                                          : "destructive"
                                      }
                                      className="text-xs"
                                    >
                                      Valor:{" "}
                                      {
                                        transaction
                                          .accountCreditIdentifierGeneric
                                          .amount_fit
                                      }
                                    </Badge>
                                  </div>
                                  <div className="text-xs font-medium">
                                    {
                                      transaction.accountCreditIdentifierGeneric
                                        .decision_kind
                                    }
                                  </div>
                                  <div className="text-xs text-gray-600">
                                    {
                                      transaction.accountCreditIdentifierGeneric
                                        .summary
                                    }
                                  </div>
                                  <div className="text-xs text-gray-500">
                                    Base:{" "}
                                    {
                                      transaction.accountCreditIdentifierGeneric
                                        .decision_basis
                                    }
                                  </div>
                                </div>
                              )}

                              {/* Exibir AccountCreditIdentifierPJ (Com dados da empresa) */}
                              {transaction.accountCreditIdentifierPJ && (
                                <div className="space-y-2">
                                  <div className="flex items-center gap-2">
                                    <Badge
                                      variant="outline"
                                      className="text-xs bg-green-50 text-green-700"
                                    >
                                      accountCreditIdentifierPJ
                                    </Badge>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <Badge
                                      variant={
                                        transaction.accountCreditIdentifierPJ
                                          .knowledge_level === "known"
                                          ? "default"
                                          : transaction
                                                .accountCreditIdentifierPJ
                                                .knowledge_level === "inferred"
                                            ? "secondary"
                                            : "outline"
                                      }
                                      className="text-xs"
                                    >
                                      {
                                        transaction.accountCreditIdentifierPJ
                                          .knowledge_level
                                      }
                                    </Badge>
                                    <Badge
                                      variant="secondary"
                                      className="text-xs"
                                    >
                                      Empresa:{" "}
                                      {(() => {
                                        const razaoSocial =
                                          transaction.accountCreditIdentifierPJ
                                            .reason_razao_social;
                                        return razaoSocial.length > 30
                                          ? razaoSocial.substring(0, 30) + "..."
                                          : razaoSocial;
                                      })()}
                                    </Badge>
                                  </div>
                                  <div className="text-xs font-medium">
                                    {
                                      transaction.accountCreditIdentifierPJ
                                        .decision_kind
                                    }
                                  </div>
                                  <div className="text-xs text-gray-600">
                                    {
                                      transaction.accountCreditIdentifierPJ
                                        .summary
                                    }
                                  </div>
                                  <div className="text-xs text-gray-500">
                                    Base:{" "}
                                    {
                                      transaction.accountCreditIdentifierPJ
                                        .decision_basis
                                    }
                                  </div>
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-gray-400 text-sm">
                              Não processado
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          {transaction.classificationResult ? (
                            <div className="space-y-1">
                              {transaction.classifierType && (
                                <Badge
                                  variant="outline"
                                  className="text-xs bg-purple-50 text-purple-700"
                                >
                                  {transaction.classifierType}
                                </Badge>
                              )}
                              <Badge
                                variant="default"
                                className="text-xs bg-blue-100 text-blue-800"
                              >
                                {transaction.classificationResult.categoryName}
                              </Badge>
                              <div className="text-xs text-gray-500">
                                Confiança:{" "}
                                {(
                                  transaction.classificationResult.confidence *
                                  100
                                ).toFixed(0)}
                                %
                              </div>
                              <div className="text-xs text-gray-400">
                                {transaction.classificationResult.reasons.join(
                                  ", "
                                )}
                              </div>
                            </div>
                          ) : (
                            <span className="text-gray-400 text-sm">
                              Não classificado
                            </span>
                          )}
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
