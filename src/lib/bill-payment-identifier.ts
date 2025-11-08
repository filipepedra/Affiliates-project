/**
 * Utilitário para identificar pagamentos de fatura de cartão de crédito
 */

export interface UnifiedTransaction {
  id?: string;
  sourceType: "account" | "credit_card";
  transactionId: string;
  transactionName: string;
  amount: number;
  currency: string;
  transactionDate: Date;
  transactionDateTime: Date;
  creditDebitType: "CREDITO" | "DEBITO";
  transactionType?: string | null;
  paymentType?: string | null;
  payeeMcc?: number | null;
  chargeNumber?: number | null;
  chargeIdentificator?: number | null;
  otherCreditsType?: string | null;
  feeType?: string | null;
  isInstallment: boolean;
  userId: string;
  accountId?: string | null;
  bankName?: string | null;
  sameHolder: boolean;
  partiePersonType?: string | null;
  partieCnpjCpf?: string | null;
  monthYear: string;
  dayOfWeek: number;
  amountAbs: number;
  isBillPayment?: boolean;
}

/**
 * Verifica se o nome da transação contém palavras-chave de pagamento de fatura
 * Usa regex para identificar padrões específicos de pagamento de cartão
 */
function hasBillPaymentKeywords(transactionName: string): boolean {
  const name = transactionName.toLowerCase();

  const patterns = [
    /pagamento\s+(de\s+)?fatura/,
    /pgto\s+(de\s+)?fatura/,
    /pagamento\s+(de\s+)?cartao/,
    /pgto\s+(de\s+)?cartao/,
    /fatura\s+(de\s+)?cartao/,
    /cartao\s+(de\s+)?credito/,
    /(visa|mastercard|elo|amex|diners)\s+(pagamento|pgto|fatura|cartao)/,
  ];

  return patterns.some(pattern => pattern.test(name));
}

/**
 * Identifica se uma transação é um pagamento de fatura de cartão de crédito
 */
export function identifyBillPayment(transaction: UnifiedTransaction): boolean {
  // Cenário 1: Transação de cartão de crédito com tipo PAGAMENTO
  if (
    transaction.sourceType === "credit_card" &&
    transaction.transactionType === "PAGAMENTO" &&
    transaction.creditDebitType === "CREDITO"
  ) {
    return true;
  }

  // Cenário 2: Transação de conta com palavras-chave de pagamento de cartão
  if (
    transaction.sourceType === "account" &&
    transaction.creditDebitType === "DEBITO"
  ) {
    if (hasBillPaymentKeywords(transaction.transactionName)) {
      return true;
    }
  }

  return false;
}

/**
 * Processa todas as transações e identifica pagamentos de fatura
 * Esta função deve ser chamada com todas as transações de um usuário para funcionar corretamente
 */
export function processBillPayments(
  transactions: UnifiedTransaction[]
): UnifiedTransaction[] {
  return transactions.map(transaction => ({
    ...transaction,
    isBillPayment: identifyBillPayment(transaction),
  }));
}

/**
 * Identifica pagamentos de fatura em lote (otimizado para grandes volumes)
 */
export function processBillPaymentsBatch(
  transactions: UnifiedTransaction[],
  batchSize: number = 1000
): UnifiedTransaction[] {
  const result: UnifiedTransaction[] = [];

  // Processar em lotes para evitar problemas de memória
  for (let i = 0; i < transactions.length; i += batchSize) {
    const batch = transactions.slice(i, i + batchSize);
    const processedBatch = processBillPayments(batch);
    result.push(...processedBatch);
  }

  return result;
}
