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
  monthYear: string;
  dayOfWeek: number;
  amountAbs: number;
  isBillPayment?: boolean;
}

/**
 * Palavras-chave que indicam pagamento de fatura de cartão
 */
const BILL_PAYMENT_KEYWORDS = [
  "cartao",
  "credito",
  "fatura",
  "pagamento",
  "conta",
  "visa",
  "mastercard",
  "elo",
  "amex",
  "diners",
  "nubank",
  "itau",
  "bradesco",
  "santander",
  "bb",
  "banco do brasil",
  "caixa",
  "inter",
  "next",
  "c6",
  "original",
  "safra",
  "pan",
  "banrisul",
  "sicredi",
  "sicoob",
  "pagamento fatura",
  "pgto fatura",
  "fatura cartao",
  "cartao credito",
  "ted",
  "doc",
  "pix",
  "transferencia",
];

/**
 * Verifica se o nome da transação contém palavras-chave de pagamento de fatura
 */
function hasBillPaymentKeywords(transactionName: string): boolean {
  const name = transactionName.toLowerCase();
  return BILL_PAYMENT_KEYWORDS.some(keyword => name.includes(keyword));
}

/**
 * Verifica se existe uma transação correspondente no cartão de crédito
 */
function findCorrespondingCreditCardTransaction(
  accountTransaction: UnifiedTransaction,
  allTransactions: UnifiedTransaction[]
): UnifiedTransaction | null {
  return (
    allTransactions.find(
      tx =>
        tx.sourceType === "credit_card" &&
        tx.creditDebitType === "CREDITO" &&
        tx.transactionType === "PAGAMENTO" &&
        tx.userId === accountTransaction.userId &&
        Math.abs(tx.amount - Math.abs(accountTransaction.amount)) < 0.01 && // Valores iguais (tolerância de 1 centavo)
        Math.abs(
          tx.transactionDateTime.getTime() -
            accountTransaction.transactionDateTime.getTime()
        ) <
          24 * 60 * 60 * 1000 // Mesmo dia (tolerância de 24h)
    ) || null
  );
}

/**
 * Verifica se existe uma transação correspondente na conta
 */
function findCorrespondingAccountTransaction(
  creditCardTransaction: UnifiedTransaction,
  allTransactions: UnifiedTransaction[]
): UnifiedTransaction | null {
  return (
    allTransactions.find(
      tx =>
        tx.sourceType === "account" &&
        tx.creditDebitType === "DEBITO" &&
        tx.userId === creditCardTransaction.userId &&
        Math.abs(tx.amount - Math.abs(creditCardTransaction.amount)) < 0.01 && // Valores iguais (tolerância de 1 centavo)
        Math.abs(
          tx.transactionDateTime.getTime() -
            creditCardTransaction.transactionDateTime.getTime()
        ) <
          24 * 60 * 60 * 1000 // Mesmo dia (tolerância de 24h)
    ) || null
  );
}

/**
 * Identifica se uma transação é um pagamento de fatura de cartão de crédito
 */
export function identifyBillPayment(
  transaction: UnifiedTransaction,
  allTransactions: UnifiedTransaction[] = []
): boolean {
  // Se já é uma transação de cartão de crédito com tipo PAGAMENTO
  if (
    transaction.sourceType === "credit_card" &&
    transaction.transactionType === "PAGAMENTO" &&
    transaction.creditDebitType === "CREDITO"
  ) {
    return true;
  }

  // Se é uma transação de conta (saída) que pode ser pagamento de fatura
  if (
    transaction.sourceType === "account" &&
    transaction.creditDebitType === "DEBITO"
  ) {
    // Verificar se o nome da transação sugere pagamento de cartão
    if (hasBillPaymentKeywords(transaction.transactionName)) {
      return true;
    }

    // Verificar se existe transação correspondente no cartão
    const correspondingCreditCardTransaction =
      findCorrespondingCreditCardTransaction(transaction, allTransactions);

    if (correspondingCreditCardTransaction) {
      return true;
    }

    // Verificar se é transferência para o mesmo titular (mesmo banco/instituição)
    if (
      transaction.sameHolder &&
      hasBillPaymentKeywords(transaction.transactionName)
    ) {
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
    isBillPayment: identifyBillPayment(transaction, transactions),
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
