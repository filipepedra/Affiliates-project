import { format, getDay } from "date-fns";
import type { UnifiedTransaction } from "@/lib/investment-identifier";

/**
 * Função para normalizar CPF/CNPJ removendo caracteres especiais
 */
export function normalizeDocument(
  document: string | null | undefined
): string | null {
  if (!document) return null;
  return document.replace(/[^\d]/g, "");
}

/**
 * Normaliza um CPF/CNPJ para 11 dígitos se for CPF
 * Remove apenas padding conhecido (primeiros 3 zeros se tem 14 dígitos)
 * Preserva CPFs legítimos que começam com zero (ex: 01234567890)
 */
export function normalizeCpfForComparison(
  document: string,
  partiePersonType?: string | null
): string {
  // Se temos certeza que é pessoa jurídica, retornar como está
  if (partiePersonType === "PESSOA_JURIDICA") {
    return document;
  }

  // Se tem exatamente 14 dígitos e começa com "000", é CPF com padding
  if (document.length === 14 && document.startsWith("000")) {
    return document.substring(3); // Remove apenas os 3 primeiros zeros
  }

  // Se tem 11 dígitos, retornar como está (pode começar com 0 legítimo)
  if (document.length === 11) {
    return document;
  }

  // Se não é 11 nem 14 dígitos, retornar como está (CNPJ ou formato inválido)
  return document;
}

/**
 * Função para normalizar texto: remove acentos, converte para maiúsculas, remove caracteres especiais
 */
export function normalizeText(text: string | null | undefined): string | null {
  if (!text) return null;

  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // Remove acentos
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, " ") // Remove caracteres especiais
    .replace(/\s+/g, " ") // Remove espaços múltiplos
    .trim();
}

/**
 * Função para verificar se o nome do usuário está presente no transactionName
 * Alternativa B: Parcial mas rigoroso - verifica se o primeiro nome + pelo menos um sobrenome estão presentes
 */
export function checkNameInTransaction(
  userName: string | null | undefined,
  transactionName: string | null | undefined
): boolean {
  if (!userName || !transactionName) return false;

  const normalizedName = normalizeText(userName);
  const normalizedTransaction = normalizeText(transactionName);

  if (!normalizedName || !normalizedTransaction) return false;

  // Alternativa B: Parcial mas rigoroso (nome + sobrenome mínimo)
  const nameParts = normalizedName.split(" ").filter(part => part.length > 0);

  // Precisa ter pelo menos 2 partes (nome + sobrenome)
  if (nameParts.length < 2) return false;

  // Verifica se o primeiro nome + pelo menos um sobrenome estão presentes
  const firstName = nameParts[0];
  const hasFirstName = normalizedTransaction.includes(firstName);

  if (!hasFirstName) return false;

  // Verifica se pelo menos um sobrenome está presente
  const hasLastName = nameParts
    .slice(1)
    .some(lastName => normalizedTransaction.includes(lastName));

  return hasLastName;
}

/**
 * Função para verificar se a transação é entre contas do mesmo titular
 * Verifica por CPF (considerando diferentes formatos de padding) ou por nome completo no transactionName
 */
export function isSameHolder(
  userCpf: string | null | undefined,
  partieCnpjCpf: string | null | undefined,
  partiePersonType?: string | null,
  userName?: string | null,
  transactionName?: string | null
): boolean {
  // Verificação por CPF
  if (userCpf && partieCnpjCpf) {
    const normalizedUserCpf = normalizeDocument(userCpf);
    const normalizedPartieCpf = normalizeDocument(partieCnpjCpf);

    if (!normalizedUserCpf || !normalizedPartieCpf) return false;

    // Se é pessoa jurídica, não pode ser o mesmo titular
    if (partiePersonType === "PESSOA_JURIDICA") {
      return false;
    }

    // Normalizar ambos para 11 dígitos (remove apenas padding conhecido)
    const userCpfStandardized = normalizeCpfForComparison(
      normalizedUserCpf,
      "PESSOA_NATURAL" // userCpf é sempre de pessoa natural
    );
    const partieCpfStandardized = normalizeCpfForComparison(
      normalizedPartieCpf,
      partiePersonType
    );

    // Se partieDocument não é 11 dígitos após normalização, é CNPJ
    if (partieCpfStandardized.length !== 11) {
      return false;
    }

    // Comparar CPFs normalizados
    if (userCpfStandardized === partieCpfStandardized) {
      return true;
    }
  }

  // Verificação por nome completo
  if (userName && transactionName) {
    return checkNameInTransaction(userName, transactionName);
  }

  return false;
}

/**
 * Função para determinar a data mais relevante para análise
 * Opção 1: Para compras parceladas, usar billPostDate; senão, usar transactionDateTime
 */
export function getTransactionDate(
  transactionDateTime: Date,
  billPostDate: Date | null,
  paymentType: string | null
): Date {
  // Para compras parceladas, usar data da fatura se disponível
  if (paymentType === "A_PRAZO" && billPostDate) {
    return billPostDate;
  }

  // Para compras à vista ou sem data de fatura, usar data da transação
  return transactionDateTime;
}

/**
 * Transforma transação de conta para formato unificado
 */
type AccountTransactionLike = {
  transactionId: string;
  transactionName: string;
  transactionDateTime: Date;
  amount: number;
  brazilianAmount?: number | null;
  currency?: string | null;
  creditDebitType: "CREDITO" | "DEBITO";
  userId: string | null;
  accountId: string;
  accountDbId?: string | null;
  partieCnpjCpf?: string | null;
  partiePersonType?: string | null;
  user?: { cpf?: string | null; name?: string | null } | null;
  account?: { organizationName?: string | null } | null;
};

type CreditCardTransactionLike = {
  transactionId: string;
  transactionName: string;
  transactionDateTime: Date;
  billPostDate: Date | null;
  paymentType: string | null;
  otherCreditsType?: string | null;
  chargeNumber?: number | null;
  amount: number;
  brazilianAmount?: number | null;
  currency?: string | null;
  creditDebitType: "CREDITO" | "DEBITO";
  transactionType?: string | null;
  payeeMCC?: number | null;
  chargeIdentificator?: number | null;
  feeType?: string | null;
  userId: string | null;
  creditCardAccountId: string;
  creditCard?: { consent?: { organizationName?: string | null } | null } | null;
};

export function transformAccountTransaction(
  tx: AccountTransactionLike
): UnifiedTransaction {
  if (!tx.userId) {
    throw new Error("Missing userId for account transaction");
  }
  const transactionDate = getTransactionDate(
    tx.transactionDateTime,
    null, // Contas não têm billPostDate
    null // Contas não têm paymentType
  );

  const sameHolder = isSameHolder(
    tx.user?.cpf,
    tx.partieCnpjCpf,
    tx.partiePersonType,
    tx.user?.name,
    tx.transactionName
  );

  // Para transações de conta, usar o partiePersonType do Open Finance
  const partiePersonType = tx.partiePersonType || null;

  const convertedAmount = tx.brazilianAmount ?? tx.amount;

  return {
    sourceType: "account",
    transactionId: tx.transactionId,
    transactionName: tx.transactionName,
    amount: tx.amount,
    brazilianAmount: convertedAmount,
    currency: tx.currency || "BRL",
    transactionDate,
    transactionDateTime: tx.transactionDateTime,
    creditDebitType: tx.creditDebitType,
    // Contas sempre são pagamentos
    paymentType: null,
    payeeMcc: null,
    chargeNumber: null,
    chargeIdentificator: null,
    otherCreditsType: null,
    feeType: null,
    isInstallment: false,
    userId: tx.userId,
    accountId: tx.accountId,
    accountDbId: tx.accountDbId ?? null,
    bankName: tx.account?.organizationName || null,
    sameHolder,
    partiePersonType,
    partieCnpjCpf: tx.partieCnpjCpf || null,
    monthYear: format(transactionDate, "yyyy-MM"),
    dayOfWeek: getDay(transactionDate) + 1, // 1-7 (domingo = 1)
    amountAbs: Math.abs(convertedAmount),
    isBillPayment: false, // Será calculado posteriormente
    isInvestment: false, // Será calculado posteriormente
  };
}

/**
 * Transforma transação de cartão de crédito para formato unificado
 */
export function transformCreditCardTransaction(
  tx: CreditCardTransactionLike
): UnifiedTransaction {
  if (!tx.userId) {
    throw new Error("Missing userId for credit card transaction");
  }
  const transactionDate = getTransactionDate(
    tx.transactionDateTime,
    tx.billPostDate,
    tx.paymentType
  );

  // Determinar se é parcelado
  const isInstallment = Boolean(
    tx.paymentType === "A_PRAZO" ||
    tx.otherCreditsType === "PARCELAMENTO_FATURA" ||
    (tx.chargeNumber && tx.chargeNumber > 1)
  );

  // Transações de cartão não têm partieCnpjCpf, então sameHolder é sempre false
  const sameHolder = false;

  // Transações de cartão são sempre para pessoa jurídica (estabelecimentos comerciais)
  const partiePersonType = "PESSOA_JURIDICA";

  const convertedAmount = tx.brazilianAmount ?? tx.amount;

  return {
    sourceType: "credit_card",
    transactionId: tx.transactionId,
    transactionName: tx.transactionName,
    amount: tx.amount,
    brazilianAmount: convertedAmount,
    currency: tx.currency || "BRL",
    transactionDate,
    transactionDateTime: tx.transactionDateTime,
    creditDebitType: tx.creditDebitType,
    transactionType: tx.transactionType,
    paymentType: tx.paymentType,
    payeeMcc: tx.payeeMCC ?? null,
    chargeNumber: tx.chargeNumber,
    chargeIdentificator: tx.chargeIdentificator ?? null,
    otherCreditsType: tx.otherCreditsType,
    feeType: tx.feeType,
    isInstallment,
    userId: tx.userId,
    accountId: tx.creditCardAccountId,
    bankName: tx.creditCard?.consent?.organizationName || null,
    sameHolder,
    partiePersonType,
    monthYear: format(transactionDate, "yyyy-MM"),
    dayOfWeek: getDay(transactionDate) + 1, // 1-7 (domingo = 1)
    amountAbs: Math.abs(convertedAmount),
    isBillPayment: false, // Será calculado posteriormente
    isInvestment: false, // Será calculado posteriormente
  };
}
