export const INVALID_PARTIE_CNPJ_CPF_PATTERNS = [
  "00000000000",
  "00000000000000",
];
export const EMPTY_PARTIE_CNPJ_CPF = "";

/**
 * Considera válido quando não é null/undefined/empty e não é a sequência de zeros.
 */
export function normalizePartieCnpjCpf(value?: string | null): string | null {
  const cleaned = value?.trim();

  if (!cleaned) return null;
  if (INVALID_PARTIE_CNPJ_CPF_PATTERNS.includes(cleaned)) return null;

  return cleaned;
}

/**
 * Cria a chave de cache/lookup.
 * - Usa 4 partes quando o partieCnpjCpf é válido (CPF/CNPJ não vazio e não all-zeros).
 * - Regride para 3 partes quando o partieCnpjCpf é inválido ou ausente, mantendo retrocompatibilidade
 *   com chaves antigas em produção e permitindo coexistência de ambos os formatos.
 */
export function buildCategoryKey(
  transactionName: string,
  sourceType: string,
  creditDebitType: string,
  partieCnpjCpf?: string | null
): string {
  const normalized = normalizePartieCnpjCpf(partieCnpjCpf);

  if (normalized) {
    return `${transactionName}|${sourceType}|${creditDebitType}|${normalized}`;
  }

  return `${transactionName}|${sourceType}|${creditDebitType}`;
}

/**
 * Valor persistido em banco para a coluna partieCnpjCpf
 * (mantém placeholder vazio quando não for válido).
 */
export function getPartieCnpjCpfKeyValue(value?: string | null): string {
  return normalizePartieCnpjCpf(value) ?? EMPTY_PARTIE_CNPJ_CPF;
}
