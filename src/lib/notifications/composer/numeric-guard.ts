const NUMBER_LIKE_TOKEN_PATTERN =
  /R\$\s?\d{1,3}(?:\.\d{3})*(?:,\d{2})?|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|\d+(?:[.,]\d+)?%|\d{1,3}(?:\.\d{3})*(?:,\d+)?/g;

const UNSUPPORTED_CHANNEL_PHRASES = [
  "responda aqui",
  "responda no whatsapp",
  "toque para abrir whatsapp",
  "abra no whatsapp",
  "envie uma mensagem",
  "mande uma mensagem",
  "clique para abrir o whatsapp",
];

function normalizeNumericToken(token: string): string {
  return token
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.,;:!?]+$/g, "");
}

export function extractNumericTokens(text: string): string[] {
  const matches = text.match(NUMBER_LIKE_TOKEN_PATTERN) ?? [];

  return matches.map(normalizeNumericToken).filter(token => token.length > 0);
}

export function buildAllowedNumericTokenSet(values: string[]): Set<string> {
  const allowedTokens = new Set<string>();

  for (const value of values) {
    for (const token of extractNumericTokens(value)) {
      allowedTokens.add(token);
    }
  }

  return allowedTokens;
}

export function findUnsupportedChannelInstruction(text: string): string | null {
  const normalized = text.toLowerCase();

  for (const phrase of UNSUPPORTED_CHANNEL_PHRASES) {
    if (normalized.includes(phrase)) {
      return phrase;
    }
  }

  return null;
}
