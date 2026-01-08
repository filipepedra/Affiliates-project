function stripJsonCodeFences(response: string): string {
  return response
    .replace(/```json\\s*/gi, "")
    .replace(/```/g, "")
    .trim();
}

function extractFirstJsonSubstring(text: string): string | null {
  let start = -1;
  const stack: string[] = [];
  let inString = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];

    if (inString) {
      if (char === "\\\\") {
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
        return text.slice(start, i + 1);
      }
    }
  }

  return null;
}

export function parseJsonResponse<T>(response: string): T | null {
  const cleaned = stripJsonCodeFences(response);

  try {
    return JSON.parse(cleaned) as T;
  } catch {
    // Fall through to substring extraction.
  }

  const extracted = extractFirstJsonSubstring(cleaned);
  if (!extracted) {
    return null;
  }

  try {
    return JSON.parse(extracted) as T;
  } catch {
    return null;
  }
}
