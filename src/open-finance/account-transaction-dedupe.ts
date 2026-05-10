import type { TransactionCreditDebitType } from "@prisma/client";

export const ITAU_ACCOUNT_ALIAS_WINDOW_HOURS = 48;
const PROCESSING_STATUS = "TRANSACAO_PROCESSANDO";
const SETTLED_STATUS = "TRANSACAO_EFETIVADA";

function normalizeText(value: string | null | undefined) {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Z0-9]+/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

function normalizeProviderName(providerName?: string | null) {
  return normalizeText(providerName);
}

export function isItauAccountProvider(providerName?: string | null) {
  return normalizeProviderName(providerName).includes("ITAU");
}

export function normalizeAccountTransactionName(value: string) {
  return normalizeText(value);
}

export function isItauProcessingSettledAliasPair(
  leftStatus: string,
  rightStatus: string
) {
  return (
    (leftStatus === PROCESSING_STATUS && rightStatus === SETTLED_STATUS) ||
    (leftStatus === SETTLED_STATUS && rightStatus === PROCESSING_STATUS)
  );
}

export function isItauProcessingAliasCandidate(status: string) {
  return status === PROCESSING_STATUS;
}

export function isWithinItauAccountAliasWindow(
  left: Date,
  right: Date,
  windowHours = ITAU_ACCOUNT_ALIAS_WINDOW_HOURS
) {
  const diffMs = Math.abs(left.getTime() - right.getTime());
  return diffMs <= windowHours * 60 * 60 * 1000;
}

export type AccountTransactionDedupeShape = {
  accountId: string;
  transactionName: string;
  amount: number;
  currency: string;
  creditDebitType: TransactionCreditDebitType | "CREDITO" | "DEBITO";
  type: string;
};

function utcDayKey(date: Date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(
    2,
    "0"
  )}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

export function buildItauAccountProviderDedupeKey(
  tx: AccountTransactionDedupeShape,
  canonicalDate: Date
) {
  return [
    "itau-account-alias",
    tx.accountId,
    utcDayKey(canonicalDate),
    Number(tx.amount).toFixed(2),
    tx.currency,
    tx.creditDebitType,
    tx.type,
    normalizeAccountTransactionName(tx.transactionName),
  ].join("|");
}

export function mergeProviderTransactionIds(
  existingIds: string[] | null | undefined,
  nextId: string
) {
  return Array.from(new Set([...(existingIds ?? []), nextId]));
}

export function shouldMergeItauAccountAlias({
  providerName,
  existing,
  incoming,
}: {
  providerName?: string | null;
  existing: AccountTransactionDedupeShape & {
    completedAuthorisedPaymentType: string;
    transactionDateTime: Date;
  };
  incoming: AccountTransactionDedupeShape & {
    completedAuthorisedPaymentType: string;
    transactionDateTime: Date;
  };
}) {
  if (!isItauAccountProvider(providerName)) return false;
  if (existing.accountId !== incoming.accountId) return false;
  if (
    Number(existing.amount).toFixed(2) !== Number(incoming.amount).toFixed(2)
  ) {
    return false;
  }
  if (existing.currency !== incoming.currency) return false;
  if (existing.creditDebitType !== incoming.creditDebitType) return false;
  if (existing.type !== incoming.type) return false;
  if (
    normalizeAccountTransactionName(existing.transactionName) !==
    normalizeAccountTransactionName(incoming.transactionName)
  ) {
    return false;
  }
  if (
    !isItauProcessingSettledAliasPair(
      existing.completedAuthorisedPaymentType,
      incoming.completedAuthorisedPaymentType
    )
  ) {
    return false;
  }
  return isWithinItauAccountAliasWindow(
    existing.transactionDateTime,
    incoming.transactionDateTime
  );
}

export function preferItauAccountAliasData<
  T extends { completedAuthorisedPaymentType: string },
>(existingData: T, incomingData: T): T {
  if (incomingData.completedAuthorisedPaymentType === SETTLED_STATUS) {
    return incomingData;
  }
  return existingData;
}
