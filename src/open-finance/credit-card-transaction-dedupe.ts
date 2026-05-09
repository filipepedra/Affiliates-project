const ITAU_ALIAS_PATTERN = /^02[AF]([A-Za-z0-9]{12,})([A-Za-z0-9]{8})$/;

function normalizeProviderName(providerName?: string | null) {
  return (providerName ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
}

export function isItauProvider(providerName?: string | null) {
  const normalized = normalizeProviderName(providerName);
  return normalized.includes("ITAU");
}

export function buildCreditCardProviderDedupeKey({
  transactionId,
  providerName,
}: {
  transactionId: string;
  providerName?: string | null;
}) {
  if (!isItauProvider(providerName)) {
    return transactionId;
  }

  const match = transactionId.match(ITAU_ALIAS_PATTERN);
  if (!match) {
    return transactionId;
  }

  return `itau:02:${match[1]}`;
}

export function mergeProviderTransactionIds(
  existingIds: string[] | null | undefined,
  nextId: string
) {
  return Array.from(new Set([...(existingIds ?? []), nextId]));
}
