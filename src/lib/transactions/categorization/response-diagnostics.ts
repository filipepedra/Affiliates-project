export const RESPONSE_PREVIEW_MAX_CHARS = 240;

export function buildResponsePreview(
  response: string,
  maxChars = RESPONSE_PREVIEW_MAX_CHARS
): string {
  return response
    .replace(/\s+/g, " ")
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[EMAIL]")
    .replace(
      /\b(?:\+?55\s?)?(?:\(?\d{2}\)?\s?)?\d{4,5}[-.\s]?\d{4}\b/g,
      "[PHONE]"
    )
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, "[CPF]")
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, "[CNPJ]")
    .replace(/\d/g, "X")
    .trim()
    .slice(0, maxChars);
}

export function buildResponseDiagnostics(response: string) {
  return {
    responseLength: response.length,
    responsePreview: buildResponsePreview(response),
    hasMarkdownCodeFence: /```/.test(response),
    hasCurlyQuotes: /[\u201C\u201D\u2018\u2019]/.test(response),
  };
}

export type StructuredParseLogContext = {
  schemaName?: string;
  attempt?: number;
  maxAttempts?: number;
  candidateCount?: number;
  repairApplied?: boolean;
  fingerprintSuffix?: string;
  failureCode?: string;
};

export function buildStructuredResponseDiagnostics(
  response: string,
  context: StructuredParseLogContext = {}
) {
  return {
    ...buildResponseDiagnostics(response),
    structuredParse: {
      schemaName: context.schemaName,
      attempt: context.attempt,
      maxAttempts: context.maxAttempts,
      candidateCount: context.candidateCount,
      repairApplied: context.repairApplied,
      fingerprintSuffix: context.fingerprintSuffix,
      failureCode: context.failureCode,
    },
  };
}
