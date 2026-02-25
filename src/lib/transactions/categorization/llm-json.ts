type JsonRepairKind =
  | "none"
  | "remove_trailing_commas"
  | "escape_string_controls"
  | "remove_trailing_commas_then_escape_controls";

type ParseAttemptDiagnostic = {
  candidateIndex: number;
  candidateLength: number;
  repairKind: JsonRepairKind;
  parsed: boolean;
  errorMessage?: string;
};

export type ParseJsonDiagnostics = {
  responseLength: number;
  normalizedLength: number;
  candidateCount: number;
  hadCodeFence: boolean;
  normalizedSmartQuotes: boolean;
  removedInvisibleChars: boolean;
  parsedCandidateIndex: number | null;
  parsedWithRepair: boolean;
  attempts: ParseAttemptDiagnostic[];
};

export type ParseJsonResult<T> = {
  parsed: T | null;
  diagnostics: ParseJsonDiagnostics;
};

const INVISIBLE_CHARS_REGEX = /[\u200B-\u200D\u2060\uFEFF]/g;
const SMART_DOUBLE_QUOTES_REGEX = /[\u201C\u201D]/g;
const SMART_SINGLE_QUOTES_REGEX = /[\u2018\u2019]/g;

function normalizeRawResponse(response: string) {
  const hadCodeFence = /```/.test(response);
  const strippedFences = response
    .replace(/```(?:json)?\s*/gi, "")
    .replace(/```/g, "");
  const removedInvisibleChars =
    INVISIBLE_CHARS_REGEX.test(strippedFences) ||
    strippedFences.charCodeAt(0) === 0xfeff;
  const withoutInvisible = strippedFences.replace(INVISIBLE_CHARS_REGEX, "");
  const normalizedSmartQuotes =
    SMART_DOUBLE_QUOTES_REGEX.test(withoutInvisible) ||
    SMART_SINGLE_QUOTES_REGEX.test(withoutInvisible);
  const normalizedQuotes = withoutInvisible
    .replace(SMART_DOUBLE_QUOTES_REGEX, '"')
    .replace(SMART_SINGLE_QUOTES_REGEX, "'");

  return {
    text: normalizedQuotes.trim(),
    hadCodeFence,
    normalizedSmartQuotes,
    removedInvisibleChars,
  };
}

function extractJsonCandidates(text: string): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();
  const trimmed = text.trim();
  if (trimmed.length > 0) {
    seen.add(trimmed);
    candidates.push(trimmed);
  }

  let start = -1;
  const stack: string[] = [];
  let inString = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];

    if (inString) {
      if (char === "\\") {
        i += 1;
        continue;
      }
      if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
      continue;
    }

    if (start === -1) {
      if (char === "{" || char === "[") {
        start = i;
        stack.push(char === "{" ? "}" : "]");
      }
      continue;
    }

    if (char === "{" || char === "[") {
      stack.push(char === "{" ? "}" : "]");
      continue;
    }

    if (stack.length > 0 && char === stack[stack.length - 1]) {
      stack.pop();
      if (stack.length === 0) {
        const candidate = text.slice(start, i + 1).trim();
        if (candidate.length > 0 && !seen.has(candidate)) {
          seen.add(candidate);
          candidates.push(candidate);
        }
        start = -1;
      }
    }
  }

  return candidates;
}

function removeTrailingCommas(candidate: string): string {
  let inString = false;
  let escaped = false;
  let result = "";

  for (let i = 0; i < candidate.length; i += 1) {
    const char = candidate[i];

    if (escaped) {
      result += char;
      escaped = false;
      continue;
    }

    if (char === "\\") {
      result += char;
      escaped = true;
      continue;
    }

    if (char === '"') {
      inString = !inString;
      result += char;
      continue;
    }

    if (!inString && char === ",") {
      let lookahead = i + 1;
      while (
        lookahead < candidate.length &&
        /\s/.test(candidate[lookahead] ?? "")
      ) {
        lookahead += 1;
      }
      const nextChar = candidate[lookahead];
      if (nextChar === "}" || nextChar === "]") {
        continue;
      }
    }

    result += char;
  }

  return result;
}

function escapeStringControls(candidate: string): string {
  let inString = false;
  let escaped = false;
  let result = "";

  for (let i = 0; i < candidate.length; i += 1) {
    const char = candidate[i];

    if (!inString) {
      if (char === '"') {
        inString = true;
      }
      result += char;
      continue;
    }

    if (escaped) {
      result += char;
      escaped = false;
      continue;
    }

    if (char === "\\") {
      result += char;
      escaped = true;
      continue;
    }

    if (char === '"') {
      inString = false;
      result += char;
      continue;
    }

    if (char === "\n") {
      result += "\\n";
      continue;
    }

    if (char === "\r") {
      result += "\\r";
      continue;
    }

    if (char === "\t") {
      result += "\\t";
      continue;
    }

    const code = char.charCodeAt(0);
    if (code < 0x20) {
      result += `\\u${code.toString(16).padStart(4, "0")}`;
      continue;
    }

    result += char;
  }

  return result;
}

function buildRepairCandidate(
  candidate: string,
  repairKind: JsonRepairKind
): string {
  switch (repairKind) {
    case "none":
      return candidate;
    case "remove_trailing_commas":
      return removeTrailingCommas(candidate);
    case "escape_string_controls":
      return escapeStringControls(candidate);
    case "remove_trailing_commas_then_escape_controls":
      return escapeStringControls(removeTrailingCommas(candidate));
    default:
      return candidate;
  }
}

export function parseJsonResponseWithDiagnostics<T>(
  response: string
): ParseJsonResult<T> {
  const normalized = normalizeRawResponse(response);
  const candidates = extractJsonCandidates(normalized.text);
  const attempts: ParseAttemptDiagnostic[] = [];

  const diagnostics: ParseJsonDiagnostics = {
    responseLength: response.length,
    normalizedLength: normalized.text.length,
    candidateCount: candidates.length,
    hadCodeFence: normalized.hadCodeFence,
    normalizedSmartQuotes: normalized.normalizedSmartQuotes,
    removedInvisibleChars: normalized.removedInvisibleChars,
    parsedCandidateIndex: null,
    parsedWithRepair: false,
    attempts,
  };

  const repairOrder: JsonRepairKind[] = [
    "none",
    "remove_trailing_commas",
    "escape_string_controls",
    "remove_trailing_commas_then_escape_controls",
  ];

  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = candidates[index];
    for (const repairKind of repairOrder) {
      const candidateToParse = buildRepairCandidate(candidate, repairKind);
      try {
        const parsed = JSON.parse(candidateToParse) as T;
        attempts.push({
          candidateIndex: index,
          candidateLength: candidate.length,
          repairKind,
          parsed: true,
        });
        diagnostics.parsedCandidateIndex = index;
        diagnostics.parsedWithRepair = repairKind !== "none";
        return { parsed, diagnostics };
      } catch (error) {
        attempts.push({
          candidateIndex: index,
          candidateLength: candidate.length,
          repairKind,
          parsed: false,
          errorMessage: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  return {
    parsed: null,
    diagnostics,
  };
}

export function parseJsonResponse<T>(response: string): T | null {
  return parseJsonResponseWithDiagnostics<T>(response).parsed;
}
