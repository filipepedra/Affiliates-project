/**
 * Utilitário para identificar pagamentos de fatura de cartão de crédito
 */

import { buildBillPaymentProviderScopeKey } from "./bill-payment-provider-scope";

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
  accountDbId?: string | null;
  bankName?: string | null;
  sameHolder: boolean;
  partiePersonType?: string | null;
  partieCnpjCpf?: string | null;
  monthYear: string;
  dayOfWeek: number;
  amountAbs: number;
  isBillPayment?: boolean;
}

export type BillPaymentProviderScope = "itau" | "other";

type BillPaymentOptions = {
  providerScope?: BillPaymentProviderScope;
};

type ProcessBillPaymentsOptions = {
  providerScopeByTransactionId?: Map<string, BillPaymentProviderScope>;
};

/**
 * Verifica se o nome da transação contém palavras-chave de pagamento de fatura
 * Usa regex para identificar padrões específicos de pagamento de cartão
 */
function hasBillPaymentKeywords(transactionName: string): boolean {
  const name = normalizeTransactionName(transactionName).toLowerCase();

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

function normalizeTransactionName(transactionName: string): string {
  return transactionName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function hasItauCreditCardBillPaymentKeywords(
  transactionName: string
): boolean {
  const name = normalizeTransactionName(transactionName).toLowerCase();

  const patterns = [
    /pagamento\s+(de\s+)?fatura/,
    /pgto\s+(de\s+)?fatura/,
    /pag(?:to|amento)\s+(de\s+)?cartao/,
    /total\s+(da\s+)?fatura/,
    /fechamento\s+(da\s+)?fatura/,
    /fatura\s+(fechada|cartao|itau|itaucard)/,
    /itaucard\s+(fatura|pagamento|pgto)/,
    /^pagamento\s+com\s+saldo$/,
  ];

  return patterns.some(pattern => pattern.test(name));
}

function hasItauAccountBillPaymentKeywords(transactionName: string): boolean {
  const name = normalizeTransactionName(transactionName).toLowerCase();

  const patterns = [
    /deb(?:ito)?\s+aut(?:omatico)?\s+(?:cartao|fatura)/,
    /deb(?:ito)?\s+(?:cartao|fatura)\s+(?:credito|itau|itaucard)/,
    /pag(?:amento|to)?\s+(?:de\s+)?cartao\s+(?:credito\s+)?(?:itau|itaucard)/,
    /cartao\s+itau(?:card)?/,
    /itaucard\s+(?:fatura|pag(?:to|amento)|debito)/,
    /fatura\s+itau(?:card)?/,
    /fatura\s+paga\s+(?:itau|itaucard|uniclass)/,
    // Itaú em extrato bancário identifica débito automático da fatura como
    // "ITAU <PRODUTO> <SUFIXO-DO-CARTÃO>", onde o sufixo é um trecho com
    // estilo de PAN mascarado (>=4 dígitos, opcionalmente com hífen),
    // ancorado no fim da string.
    // Ex.: "ITAU BLACK 3115-2097", "ITAU VISA 1234-5678", "ITAU PLATINUM 12345678".
    // Tiers Itaú: black, gold, platinum, infinite, signature, uniclass,
    // personnalite, nanquim. Redes co-brandeadas: visa, mastercard, elo,
    // amex, diners, hipercard.
    /^itau\s+(?:black|visa|mastercard|gold|platinum|infinite|signature|uniclass|personnalite|elo|amex|diners|hipercard|nanquim)\b.*?\s+[\d-]{4,}$/,
  ];

  return patterns.some(pattern => pattern.test(name));
}

/**
 * Identifica se uma transação é um pagamento de fatura de cartão de crédito
 */
export function identifyBillPayment(
  transaction: UnifiedTransaction,
  options: BillPaymentOptions = {}
): boolean {
  // Cenário 1: Transação de cartão de crédito com tipo PAGAMENTO
  if (
    transaction.sourceType === "credit_card" &&
    transaction.transactionType === "PAGAMENTO" &&
    transaction.creditDebitType === "CREDITO"
  ) {
    return true;
  }

  if (options.providerScope === "itau") {
    if (
      transaction.sourceType === "credit_card" &&
      transaction.creditDebitType === "CREDITO" &&
      hasItauCreditCardBillPaymentKeywords(transaction.transactionName)
    ) {
      return true;
    }

    if (
      transaction.sourceType === "account" &&
      transaction.creditDebitType === "DEBITO" &&
      hasItauAccountBillPaymentKeywords(transaction.transactionName)
    ) {
      return true;
    }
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
  transactions: UnifiedTransaction[],
  options: ProcessBillPaymentsOptions = {}
): UnifiedTransaction[] {
  return transactions.map(transaction => ({
    ...transaction,
    isBillPayment: identifyBillPayment(transaction, {
      providerScope: options.providerScopeByTransactionId?.get(
        buildBillPaymentProviderScopeKey(transaction)
      ),
    }),
  }));
}

/**
 * Identifica pagamentos de fatura em lote (otimizado para grandes volumes)
 */
export function processBillPaymentsBatch(
  transactions: UnifiedTransaction[],
  batchSize: number = 1000,
  options: ProcessBillPaymentsOptions = {}
): UnifiedTransaction[] {
  const result: UnifiedTransaction[] = [];

  // Processar em lotes para evitar problemas de memória
  for (let i = 0; i < transactions.length; i += batchSize) {
    const batch = transactions.slice(i, i + batchSize);
    const processedBatch = processBillPayments(batch, options);
    result.push(...processedBatch);
  }

  return result;
}
