import * as path from "path";

export const NON_DEFAULT_MODE_MUTATION_TOOLS = new Set(["agent", "edit", "write"]);

export function normalizeToolName(toolName: string): string {
  const segments = toolName.split(/[.:/]/).filter(Boolean);
  return (segments.at(-1) ?? toolName).toLowerCase();
}

function readShellWord(
  command: string,
  start: number
): { word: string; end: number } | null {
  let i = start;
  let word = "";
  let quote: "'" | '"' | null = null;
  let escaped = false;

  while (i < command.length && /\s/.test(command[i])) i++;
  if (i >= command.length) return null;

  for (; i < command.length; i++) {
    const char = command[i];

    if (escaped) {
      word += char;
      escaped = false;
      continue;
    }

    if (char === "\\" && quote !== "'") {
      escaped = true;
      continue;
    }

    if (quote) {
      if (char === quote) {
        quote = null;
      } else {
        word += char;
      }
      continue;
    }

    if (char === "'" || char === '"') {
      quote = char;
      continue;
    }

    if (/\s/.test(char) || ";|&<>\n\r".includes(char)) break;
    word += char;
  }

  return word ? { word, end: i } : null;
}

function getPrimaryShellExecutable(command: string): string | null {
  let cursor = 0;
  let word = readShellWord(command, cursor);

  while (word && /^[A-Za-z_][A-Za-z0-9_]*=/.test(word.word)) {
    cursor = word.end;
    word = readShellWord(command, cursor);
  }

  if (!word) return null;
  return path.basename(word.word).toLowerCase();
}

function hasUnsafeShellSyntaxForAllowedCommand(command: string): boolean {
  let quote: "'" | '"' | null = null;
  let escaped = false;

  for (let i = 0; i < command.length; i++) {
    const char = command[i];
    const next = command[i + 1];

    if (escaped) {
      escaped = false;
      continue;
    }

    if (char === "\\" && quote !== "'") {
      escaped = true;
      continue;
    }

    if (quote === "'") {
      if (char === "'") quote = null;
      continue;
    }

    if (quote === '"') {
      if (char === '"') {
        quote = null;
      } else if (char === "`" || (char === "$" && next === "(")) {
        return true;
      }
      continue;
    }

    if (char === "'" || char === '"') {
      quote = char;
      continue;
    }

    if (
      char === "`" ||
      (char === "$" && next === "(") ||
      ";|&<>\n\r".includes(char)
    ) {
      return true;
    }
  }

  return quote !== null;
}

function isAllowedNonDefaultCommand(
  command: string,
  allowedCommandRoots: Set<string>
): boolean {
  const executable = getPrimaryShellExecutable(command);
  return (
    !!executable &&
    allowedCommandRoots.has(executable) &&
    !hasUnsafeShellSyntaxForAllowedCommand(command)
  );
}

type MutatingBashPattern = {
  pattern: RegExp;
  reason: string;
  includeQuotedContent?: boolean;
  prefilter?: (command: string) => boolean;
};

function normalizeCommandForMutationScan(
  command: string,
  { includeQuotedContent = false }: { includeQuotedContent?: boolean } = {}
): string {
  let normalized = "";
  let quote: "'" | '"' | null = null;
  let escaped = false;

  for (let i = 0; i < command.length; i++) {
    const char = command[i];

    if (escaped) {
      normalized += char;
      escaped = false;
      continue;
    }

    if (char === "\\" && quote !== "'") {
      escaped = true;
      continue;
    }

    if (quote) {
      if (char === quote) {
        quote = null;
      } else {
        normalized += includeQuotedContent ? char : " ";
      }
      continue;
    }

    if (char === "'" || char === '"') {
      quote = char;
      normalized += " ";
      continue;
    }

    normalized += char;
  }

  return normalized;
}

function shellCommandInvocations(command: string): string[] {
  const invocations: string[] = [];
  let cursor = 0;
  let expectsCommand = true;

  while (cursor < command.length) {
    while (cursor < command.length && /\s/.test(command[cursor])) cursor++;
    if (cursor >= command.length) break;

    const char = command[cursor];
    if (";|&()\n\r".includes(char)) {
      expectsCommand = true;
      cursor++;
      continue;
    }

    if ("<>".includes(char)) {
      cursor++;
      continue;
    }

    const word = readShellWord(command, cursor);
    if (!word) {
      cursor++;
      continue;
    }

    if (expectsCommand) {
      if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(word.word)) {
        cursor = word.end;
        continue;
      }

      invocations.push(path.basename(word.word).toLowerCase());
      expectsCommand = false;
    }

    cursor = word.end;
  }

  return invocations;
}

function hasShellCommandInvocation(
  command: string,
  executables: ReadonlySet<string>
): boolean {
  return shellCommandInvocations(command).some(executable =>
    executables.has(executable)
  );
}

const INLINE_SCRIPT_EXECUTABLES = new Set([
  "python",
  "python2",
  "python3",
  "node",
  "ruby",
  "perl",
  "bun",
  "deno",
]);

const EDITOR_EXECUTABLES = new Set([
  "vi",
  "vim",
  "nano",
  "emacs",
  "code",
  "subl",
  "hx",
  "helix",
  "micro",
  "ed",
  "ex",
]);

const MUTATING_BASH_PATTERNS: MutatingBashPattern[] = [
  {
    pattern: /\bfind\b[^\n;&|]*(?:\s-delete\b|\s-exec(?:dir)?\b)/i,
    reason: "runs find with mutating actions",
  },
  {
    pattern:
      /\bxargs\b[^\n;&|]*\b(?:rm|rmdir|mv|cp|chmod|chown|chgrp|tee|truncate|dd|shred|sed|gsed)\b/i,
    reason: "runs xargs with a mutating command",
  },
  { pattern: /(^|[;&|()\s])rm(?:\s|$)/i, reason: "removes files" },
  { pattern: /(^|[;&|()\s])rmdir(?:\s|$)/i, reason: "removes directories" },
  { pattern: /(^|[;&|()\s])mv(?:\s|$)/i, reason: "moves or renames files" },
  { pattern: /(^|[;&|()\s])cp(?:\s|$)/i, reason: "copies files" },
  { pattern: /(^|[;&|()\s])mkdir(?:\s|$)/i, reason: "creates directories" },
  {
    pattern: /(^|[;&|()\s])touch(?:\s|$)/i,
    reason: "creates or updates files",
  },
  {
    pattern: /(^|[;&|()\s])chmod(?:\s|$)/i,
    reason: "changes file permissions",
  },
  { pattern: /(^|[;&|()\s])chown(?:\s|$)/i, reason: "changes file ownership" },
  { pattern: /(^|[;&|()\s])chgrp(?:\s|$)/i, reason: "changes file groups" },
  { pattern: /(^|[;&|()\s])ln(?:\s|$)/i, reason: "creates links" },
  { pattern: /(^|[;&|()\s])tee(?:\s|$)/i, reason: "writes files" },
  { pattern: /(^|[;&|()\s])truncate(?:\s|$)/i, reason: "truncates files" },
  { pattern: /(^|[;&|()\s])dd(?:\s|$)/i, reason: "writes raw data" },
  { pattern: /(^|[;&|()\s])shred(?:\s|$)/i, reason: "destroys file contents" },
  { pattern: />>/, reason: "appends output to a file" },
  { pattern: /(^|[^<>])>(?!>)/, reason: "redirects output to a file" },
  {
    pattern:
      /\b(?:npm|pnpm|yarn)\s+(?:install|uninstall|update|ci|link|publish|add|remove|dlx)\b/i,
    reason: "changes dependencies or generated files",
  },
  {
    pattern:
      /\b(?:npm|pnpm|yarn)\s+run\s+[^\n;&|]*(?:fix|format|write|generate|migrate|push|deploy|seed|reset)\b/i,
    reason: "runs a likely mutating script",
  },
  {
    pattern:
      /\bnpx\s+[^\n;&|]*(?:prisma\s+generate|prisma\s+migrate|prisma\s+db\s+(?:push|seed|execute|reset)|eslint\b[^\n;&|]*--fix|prettier\b[^\n;&|]*--write)\b/i,
    reason: "runs codegen, migrations, or fixers",
  },
  {
    pattern:
      /\b(?:pip|pipx|uv|poetry|bundle|gem|cargo)\s+(?:install|uninstall|update|add|remove|publish)\b/i,
    reason: "changes dependencies",
  },
  {
    pattern: /\bbrew\s+(?:install|uninstall|upgrade|update|tap)\b/i,
    reason: "changes the local toolchain",
  },
  {
    pattern: /\bapt(?:-get)?\s+(?:install|remove|purge|update|upgrade)\b/i,
    reason: "changes system packages",
  },
  {
    pattern:
      /\bgit\s+(?:add|commit|push|pull|merge|rebase|reset|checkout|switch|restore|stash|cherry-pick|revert|tag|init|clone|worktree\s+(?:add|move|remove|prune|repair)|branch\s+-[dD])\b/i,
    reason: "changes git state",
  },
  {
    pattern: /\bg?sed\b(?=[^\n;&|]*(?:\s-i(?:\b|["'.])|\s--in-?place\b))/i,
    reason: "edits files in place",
  },
  {
    pattern: /\bperl\b(?=[^\n;&|]*\s-\S*i\S*)/i,
    reason: "edits files in place",
  },
  {
    pattern:
      /\b(?:python3?|node|ruby|perl|bun|deno)\b[\s\S]{0,2000}(?:writeFile(?:Sync)?|appendFile(?:Sync)?|write_text|write_bytes|\.write\s*\(|open\s*\([^\n)]*["'](?:w|a|x)\b|File\.(?:write|open)|Deno\.(?:writeTextFile|writeFile)|Bun\.write)/i,
    reason: "runs inline code that writes files",
    includeQuotedContent: true,
    prefilter: command =>
      hasShellCommandInvocation(command, INLINE_SCRIPT_EXECUTABLES),
  },
  { pattern: /\b(?:sudo|su)\b/i, reason: "escalates privileges" },
  { pattern: /\b(?:kill|pkill|killall)\b/i, reason: "kills processes" },
  { pattern: /\b(?:reboot|shutdown)\b/i, reason: "changes machine state" },
  {
    pattern:
      /\b(?:systemctl|service)\s+\S+\s+(?:start|stop|restart|enable|disable)\b/i,
    reason: "changes service state",
  },
  {
    pattern: /./,
    reason: "opens an editor for file mutation",
    prefilter: command =>
      hasShellCommandInvocation(command, EDITOR_EXECUTABLES),
  },
];

export function getBashMutationReason(
  command: string,
  allowedCommandRoots: Set<string>
): string | null {
  if (isAllowedNonDefaultCommand(command, allowedCommandRoots)) return null;

  const commandWithoutQuotedContent = normalizeCommandForMutationScan(command);
  const commandWithQuotedContent = normalizeCommandForMutationScan(command, {
    includeQuotedContent: true,
  });
  const match = MUTATING_BASH_PATTERNS.find(
    ({ pattern, includeQuotedContent, prefilter }) => {
      if (prefilter && !prefilter(command)) return false;
      return pattern.test(
        includeQuotedContent
          ? commandWithQuotedContent
          : commandWithoutQuotedContent
      );
    }
  );
  return match?.reason ?? null;
}

const READ_ONLY_PROCESS_ACTIONS = new Set(["list", "output", "logs"]);

export function getProcessMutationReason(
  input: Record<string, unknown>
): string | null {
  const action = input.action;

  if (typeof action !== "string") {
    return "does not specify a read-only process action";
  }

  if (READ_ONLY_PROCESS_ACTIONS.has(action)) return null;

  return `uses mutating process action "${action}"`;
}

type NestedToolUse = {
  recipientName: string;
  parameters: Record<string, unknown>;
};

const MAX_NESTED_TOOL_USE_DEPTH = 10;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : null;
}

function parseToolParameters(value: unknown): Record<string, unknown> {
  const record = asRecord(value);
  if (record) return record;

  if (typeof value !== "string") return {};

  try {
    const parsed = JSON.parse(value) as unknown;
    return asRecord(parsed) ?? {};
  } catch {
    return {};
  }
}

export function nestedToolUses(
  input: unknown,
  depth = 0,
  seen = new WeakSet<object>()
): NestedToolUse[] {
  const record = asRecord(input);
  if (!record) return [];
  if (depth >= MAX_NESTED_TOOL_USE_DEPTH) return [];
  if (seen.has(record)) return [];
  seen.add(record);

  const nested: NestedToolUse[] = [];

  const toolUses = record.tool_uses;
  if (Array.isArray(toolUses)) {
    for (const toolUse of toolUses) {
      const toolUseRecord = asRecord(toolUse);
      if (!toolUseRecord) continue;

      const recipientName = toolUseRecord.recipient_name;
      if (typeof recipientName !== "string") continue;

      const parameters = parseToolParameters(toolUseRecord.parameters);
      nested.push(
        { recipientName, parameters },
        ...nestedToolUses(parameters, depth + 1, seen)
      );
    }
  }

  const toolCalls = record.tool_calls;
  if (Array.isArray(toolCalls)) {
    for (const toolCall of toolCalls) {
      const toolCallRecord = asRecord(toolCall);
      const functionRecord = asRecord(toolCallRecord?.function);
      const recipientName = functionRecord?.name ?? toolCallRecord?.name;
      if (typeof recipientName !== "string") continue;

      const parameters = parseToolParameters(
        functionRecord?.arguments ?? toolCallRecord?.arguments
      );
      nested.push(
        { recipientName, parameters },
        ...nestedToolUses(parameters, depth + 1, seen)
      );
    }
  }

  const content = record.content;
  if (Array.isArray(content)) {
    for (const contentBlock of content) {
      const contentRecord = asRecord(contentBlock);
      if (contentRecord?.type !== "tool_use") continue;

      const recipientName = contentRecord.name;
      if (typeof recipientName !== "string") continue;

      const parameters = parseToolParameters(contentRecord.input);
      nested.push(
        { recipientName, parameters },
        ...nestedToolUses(parameters, depth + 1, seen)
      );
    }
  }

  return nested;
}
