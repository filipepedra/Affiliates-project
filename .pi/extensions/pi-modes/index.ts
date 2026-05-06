import { ExtensionAPI, ExtensionContext } from "@mariozechner/pi-coding-agent";
import { Key } from "@mariozechner/pi-tui";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh";

interface ModeDef {
  id: string;
  name: string;
  color: string;
  disabledTools: Set<string>;
  allowedCommandRoots: Set<string>;
  thinkingLevel?: ThinkingLevel;
  prompt: string;
}

const PERSIST_KEY = "modes-state";

const NON_DEFAULT_MODE_MUTATION_TOOLS = new Set([
  "agent",
  "edit",
  "write",
]);

function normalizeToolName(toolName: string): string {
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

const MUTATING_BASH_PATTERNS: Array<{
  pattern: RegExp;
  reason: string;
}> = [
  { pattern: /(^|[;&|()\s])rm\s+/i, reason: "removes files" },
  { pattern: /(^|[;&|()\s])rmdir\s+/i, reason: "removes directories" },
  { pattern: /(^|[;&|()\s])mv\s+/i, reason: "moves or renames files" },
  { pattern: /(^|[;&|()\s])cp\s+/i, reason: "copies files" },
  { pattern: /(^|[;&|()\s])mkdir\s+/i, reason: "creates directories" },
  { pattern: /(^|[;&|()\s])touch\s+/i, reason: "creates or updates files" },
  { pattern: /(^|[;&|()\s])chmod\s+/i, reason: "changes file permissions" },
  { pattern: /(^|[;&|()\s])chown\s+/i, reason: "changes file ownership" },
  { pattern: /(^|[;&|()\s])chgrp\s+/i, reason: "changes file groups" },
  { pattern: /(^|[;&|()\s])ln\s+/i, reason: "creates links" },
  { pattern: /(^|[;&|()\s])tee\s+/i, reason: "writes files" },
  { pattern: /(^|[;&|()\s])truncate\s+/i, reason: "truncates files" },
  { pattern: /(^|[;&|()\s])dd\s+/i, reason: "writes raw data" },
  { pattern: /(^|[;&|()\s])shred\s+/i, reason: "destroys file contents" },
  { pattern: /(^|[^<])>(?!>)/, reason: "redirects output to a file" },
  { pattern: />>/, reason: "appends output to a file" },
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
    pattern: /\bsed\b(?=[^\n;&|]*\s-i(?:\b|["'.]))/i,
    reason: "edits files in place",
  },
  {
    pattern: /\bperl\b(?=[^\n;&|]*\s-\S*i\S*)/i,
    reason: "edits files in place",
  },
  {
    pattern:
      /\b(?:python3?|node|ruby|perl|bun|deno)\b[\s\S]*(?:writeFile(?:Sync)?|appendFile(?:Sync)?|write_text|write_bytes|\.write\s*\(|open\s*\([^\n)]*["'](?:w|a|x)\b|File\.(?:write|open)|Deno\.(?:writeTextFile|writeFile)|Bun\.write)/i,
    reason: "runs inline code that writes files",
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
    pattern: /\b(?:vim?|nano|emacs|code|subl)\b/i,
    reason: "opens an editor for file mutation",
  },
];

function getBashMutationReason(
  command: string,
  allowedCommandRoots: Set<string>
): string | null {
  if (isAllowedNonDefaultCommand(command, allowedCommandRoots)) return null;

  const match = MUTATING_BASH_PATTERNS.find(({ pattern }) =>
    pattern.test(command)
  );
  return match?.reason ?? null;
}

function nestedToolUses(input: unknown): Array<{
  recipientName: string;
  parameters: Record<string, unknown>;
}> {
  if (!input || typeof input !== "object") return [];
  const toolUses = (input as { tool_uses?: unknown }).tool_uses;
  if (!Array.isArray(toolUses)) return [];

  return toolUses.flatMap(toolUse => {
    if (!toolUse || typeof toolUse !== "object") return [];
    const recipientName = (toolUse as { recipient_name?: unknown })
      .recipient_name;
    const parameters = (toolUse as { parameters?: unknown }).parameters;
    if (typeof recipientName !== "string") return [];

    return [
      {
        recipientName,
        parameters:
          parameters && typeof parameters === "object"
            ? (parameters as Record<string, unknown>)
            : {},
      },
    ];
  });
}

export default function modesExtension(pi: ExtensionAPI): void {
  const modesDir = path.join(__dirname, "modes");
  const availableModes: ModeDef[] = [];
  let currentModeIndex = 0;
  let baselineTools: string[] = []; // Populated by session_start; empty before then.
  let allKnownTools: Set<string> = new Set(); // Populated by session_start.

  // ── 1. Parse mode files ────────────────────────────────────────────────────
  //
  // Supported YAML frontmatter subset:
  //   name: Display Name        (optional; defaults to filename)
  //   tools:                    (optional)
  //     tool_name: false        (disable a tool)
  //   allowedCommandRoots:      (optional)
  //     - gh                    (allow external CLI root in bash/process)
  //
  // Everything after the second --- is the mode prompt (injected into system
  // prompt on each agent turn). An empty prompt body means no injection.

  if (fs.existsSync(modesDir) && fs.statSync(modesDir).isDirectory()) {
    const files = fs
      .readdirSync(modesDir)
      .filter(f => {
        if (!f.endsWith(".md")) return false;
        try {
          return fs.statSync(path.join(modesDir, f)).isFile();
        } catch {
          return false;
        }
      })
      .sort();

    for (const file of files) {
      let raw: string;
      try {
        raw = fs.readFileSync(path.join(modesDir, file), "utf-8");
      } catch (err) {
        console.warn(`[modes] Failed to read mode file "${file}": ${err}`);
        continue;
      }
      const lines = raw.split(/\r?\n/);

      if (lines[0] !== "---") continue;
      const sep = lines.findIndex(
        (l: string, i: number) => i > 0 && l.trim() === "---"
      );
      if (sep === -1) continue;

      const yamlLines = lines.slice(1, sep);
      const prompt = lines
        .slice(sep + 1)
        .join("\n")
        .trim();

      let name = file.replace(".md", "");
      let color = "accent";
      let thinkingLevel: ThinkingLevel | undefined;
      const disabledTools: string[] = [];
      const allowedCommandRoots: string[] = [];
      let inTools = false;
      let inAllowedCommandRoots = false;
      let hadToolsBlock = false;
      let hadAllowedCommandRootsBlock = false;

      for (const line of yamlLines) {
        const trimmed = line.trim();

        // Parse command root entries while inside an allowedCommandRoots: block
        if (
          inAllowedCommandRoots &&
          (line.startsWith(" ") ||
            line.startsWith("\t") ||
            line.startsWith("-"))
        ) {
          const commandRoot = path
            .basename(trimmed.replace(/^-\s*/, "").trim())
            .toLowerCase();
          if (commandRoot) allowedCommandRoots.push(commandRoot);
          continue;
        }

        // Non-indented, non-empty line exits the allowedCommandRoots block
        if (inAllowedCommandRoots && trimmed !== "") {
          inAllowedCommandRoots = false;
        }

        // Parse tool entries while inside a tools: block
        if (
          inTools &&
          (line.startsWith(" ") ||
            line.startsWith("\t") ||
            line.startsWith("-"))
        ) {
          const stripped = trimmed.replace(/^-\s*/, "");
          const colonIdx = stripped.indexOf(":");
          if (colonIdx !== -1) {
            const toolName = stripped.slice(0, colonIdx).trim();
            const value = stripped
              .slice(colonIdx + 1)
              .trim()
              .toLowerCase();
            if (toolName && value === "false") {
              disabledTools.push(toolName);
            } else if (toolName && value !== "false") {
              console.warn(
                `[modes] Mode file "${file}": ignoring tools.${toolName}: ${value} (only false is supported)`
              );
            }
          }
          continue;
        }

        // Non-indented, non-empty line exits the tools block
        if (inTools && trimmed !== "") {
          inTools = false;
        }

        // Top-level fields (outside tools: block)
        if (/^name:(?: |$)/.test(trimmed)) {
          let parsed = trimmed.slice(trimmed.indexOf(":") + 1).trim();
          if (
            (parsed.startsWith('"') && parsed.endsWith('"')) ||
            (parsed.startsWith("'") && parsed.endsWith("'"))
          ) {
            parsed = parsed.slice(1, -1);
          }
          if (parsed) name = parsed;
          continue;
        }

        if (/^color:(?: |$)/.test(trimmed)) {
          let parsed = trimmed.slice(trimmed.indexOf(":") + 1).trim();
          if (
            (parsed.startsWith('"') && parsed.endsWith('"')) ||
            (parsed.startsWith("'") && parsed.endsWith("'"))
          ) {
            parsed = parsed.slice(1, -1);
          }
          if (parsed) color = parsed;
          continue;
        }

        if (/^thinking:(?: |$)/.test(trimmed)) {
          let parsed = trimmed.slice(trimmed.indexOf(":") + 1).trim();
          if (
            (parsed.startsWith('"') && parsed.endsWith('"')) ||
            (parsed.startsWith("'") && parsed.endsWith("'"))
          ) {
            parsed = parsed.slice(1, -1);
          }
          if (
            parsed === "off" ||
            parsed === "minimal" ||
            parsed === "low" ||
            parsed === "medium" ||
            parsed === "high" ||
            parsed === "xhigh"
          ) {
            thinkingLevel = parsed;
          } else if (parsed) {
            console.warn(
              `[modes] Mode file "${file}": ignoring invalid thinking level "${parsed}"`
            );
          }
          continue;
        }

        if (trimmed === "tools:") {
          inTools = true;
          hadToolsBlock = true;
          continue;
        }

        if (trimmed === "allowedCommandRoots:") {
          inAllowedCommandRoots = true;
          hadAllowedCommandRootsBlock = true;
          continue;
        }
      }

      if (hadToolsBlock && disabledTools.length === 0) {
        console.warn(
          `[modes] Mode file "${file}" has a tools: block but no disabled tools were parsed. Check YAML formatting.`
        );
      }

      if (hadAllowedCommandRootsBlock && allowedCommandRoots.length === 0) {
        console.warn(
          `[modes] Mode file "${file}" has an allowedCommandRoots: block but no command roots were parsed. Check YAML formatting.`
        );
      }

      const id = file.replace(".md", "").toLowerCase();

      // Check for duplicate mode ids (case-insensitive filesystems can cause this)
      const existing = availableModes.findIndex(m => m.id === id);
      if (existing !== -1) {
        console.warn(
          `[modes] Duplicate mode id "${id}" (from ${file}). Overwriting previous definition.`
        );
        availableModes.splice(existing, 1);
      }

      availableModes.push({
        id,
        name,
        color,
        disabledTools: new Set(disabledTools),
        allowedCommandRoots: new Set(allowedCommandRoots),
        thinkingLevel,
        prompt,
      });
    }
  }

  if (availableModes.length === 0) {
    console.warn(
      `[modes] No valid .md files found in ${modesDir}. Extension disabled.`
    );
    return;
  }

  // ── 2. Mode switcher ───────────────────────────────────────────────────────

  function colorizeName(theme: any, color: string, name: string): string {
    const hexMatch =
      typeof color === "string" ? color.match(/^#([0-9a-fA-F]{6})$/) : null;
    if (!hexMatch) return theme.fg(color, name);

    const r = parseInt(hexMatch[1].slice(0, 2), 16);
    const g = parseInt(hexMatch[1].slice(2, 4), 16);
    const b = parseInt(hexMatch[1].slice(4, 6), 16);
    return `\x1b[38;2;${r};${g};${b}m${name}\x1b[39m`;
  }

  // Public API consumed by other project-local extensions (e.g. minimal-footer).
  // Owning the rendering keeps presentation (color, name, formatting) inside pi-modes
  // so consumers don't need to know how a mode looks.
  (globalThis as any).__piModes = {
    getActiveMode(): { id: string; name: string; color: string } | null {
      const mode = availableModes[currentModeIndex];
      if (!mode) return null;
      return { id: mode.id, name: mode.name, color: mode.color };
    },
    renderStatusSegment(theme: any): string | null {
      const mode = availableModes[currentModeIndex];
      if (!mode) return null;
      return colorizeName(theme, mode.color, mode.name);
    },
  };

  function updateModeStatus(_ctx: ExtensionContext): void {
    // Mode label is rendered by the custom editor component.
    // No separate status update needed — just skip if ctx has no UI.
  }

  function setMode(ctx: ExtensionContext, index: number): boolean {
    if (index < 0 || index >= availableModes.length) return false;
    if (baselineTools.length === 0) return false;

    const mode = availableModes[index];

    // Warn about tool names in the mode file that don't match any known tool.
    const unknown = [...mode.disabledTools].filter(t => !allKnownTools.has(t));
    if (unknown.length > 0) {
      console.warn(
        `[modes] Mode "${mode.id}" references unknown tools: ${unknown.join(", ")}`
      );
    }

    const active = baselineTools.filter(t => !mode.disabledTools.has(t));
    try {
      pi.setActiveTools(active);
    } catch (err) {
      console.warn(`[modes] setActiveTools failed: ${err}`);
      return false;
    }

    if (mode.thinkingLevel) {
      try {
        pi.setThinkingLevel(mode.thinkingLevel);
      } catch (err) {
        console.warn(`[modes] setThinkingLevel failed: ${err}`);
      }
    }

    // Update index only after setActiveTools succeeds.
    currentModeIndex = index;
    updateModeStatus(ctx);
    return true;
  }

  function persistState(): void {
    try {
      pi.appendEntry(PERSIST_KEY, {
        modeId: availableModes[currentModeIndex].id,
      });
    } catch (err) {
      console.warn(`[modes] Failed to persist mode state: ${err}`);
    }
  }

  function getCurrentModeId(): string | undefined {
    return availableModes[currentModeIndex]?.id;
  }

  // Hard safety net for every non-default mode. setActiveTools() normally hides
  // disabled tools, but another extension could later change the active tool
  // set or a nested tool call could bypass the visible tool list.
  pi.on("tool_call", async event => {
    const mode = availableModes[currentModeIndex];
    if (!mode || mode.id === "default") return;

    const modeName = mode.name;
    const normalizedToolName = normalizeToolName(event.toolName);

    if (NON_DEFAULT_MODE_MUTATION_TOOLS.has(normalizedToolName)) {
      return {
        block: true,
        reason: `${modeName} Mode is read-only. Tool "${event.toolName}" is disabled until you switch to Default mode.`,
      };
    }

    for (const nestedToolUse of nestedToolUses(event.input)) {
      const nestedToolName = normalizeToolName(nestedToolUse.recipientName);

      if (NON_DEFAULT_MODE_MUTATION_TOOLS.has(nestedToolName)) {
        return {
          block: true,
          reason: `${modeName} Mode is read-only. Nested tool "${nestedToolUse.recipientName}" is disabled until you switch to Default mode.`,
        };
      }

      if (nestedToolName === "bash" || nestedToolName === "process") {
        const command =
          typeof nestedToolUse.parameters.command === "string"
            ? nestedToolUse.parameters.command
            : "";
        const reason = getBashMutationReason(
          command,
          mode.allowedCommandRoots
        );
        if (reason) {
          return {
            block: true,
            reason: `${modeName} Mode blocked a nested ${nestedToolName} command because it ${reason}. Switch to Default mode before mutating files or git state.`,
          };
        }
      }
    }

    if (normalizedToolName === "bash" || normalizedToolName === "process") {
      const command =
        typeof (event.input as { command?: unknown }).command === "string"
          ? (event.input as { command: string }).command
          : "";
      const reason = getBashMutationReason(command, mode.allowedCommandRoots);
      if (reason) {
        return {
          block: true,
          reason: `${modeName} Mode blocked this ${normalizedToolName} command because it ${reason}. Switch to Default mode before mutating files or git state.`,
        };
      }
    }
  });

  // ── 3. /mode command ───────────────────────────────────────────────────────

  pi.registerCommand("mode", {
    description: `Switch mode (${availableModes.map(m => m.id).join(" | ")})`,
    handler: async (args, ctx) => {
      if (!args?.trim()) {
        const current = availableModes[currentModeIndex];
        const toolInfo =
          current.disabledTools.size > 0
            ? ` | Disabled: ${[...current.disabledTools].join(", ")}`
            : " | All tools enabled";
        ctx.ui.notify(
          `Active: ${current.name}${toolInfo}\nAvailable: ${availableModes.map(m => m.id).join(", ")}`,
          "info"
        );
        return;
      }

      const index = availableModes.findIndex(
        m => m.id === args.trim().toLowerCase()
      );
      if (index === -1) {
        ctx.ui.notify(
          `Unknown mode. Available: ${availableModes.map(m => m.id).join(", ")}`,
          "error"
        );
        return;
      }

      if (setMode(ctx, index)) {
        persistState();
        const mode = availableModes[index];
        const toolInfo =
          mode.disabledTools.size > 0
            ? ` (${[...mode.disabledTools].join(", ")} disabled)`
            : "";
        ctx.ui.notify(`Switched to ${mode.name}${toolInfo}`, "info");
      } else {
        ctx.ui.notify(
          "Session not ready yet. Try again in a moment.",
          "warning"
        );
      }
    },
  });

  // ── 4. Shift+Tab shortcut ──────────────────────────────────────────

  pi.registerShortcut(Key.shift("tab"), {
    description: "Next mode",
    handler: async ctx => {
      const next = (currentModeIndex + 1) % availableModes.length;
      if (setMode(ctx, next)) {
        persistState();
        ctx.ui.notify(`Mode: ${availableModes[next].name}`, "info");
      } else {
        ctx.ui.notify("Session not ready yet", "warning");
      }
    },
  });

  // ── 5. Inject mode prompt ─────────────────────────────────────────────────
  //
  // Single-channel delivery, modeled on Codex's collaboration_mode design.
  //
  // When the active mode changes since the last injection, before_agent_start
  // pushes a hidden message into the conversation history wrapped in an
  // explicit <collaboration_mode> tag. This puts the mode prompt inside the
  // message stream itself, so it is visible to subagents that inherit context
  // and to anything reading ctx.getSystemPrompt()-adjacent state. Codex calls
  // this a developer message; pi has no developer role, so we use a customType
  // message instead.
  //
  // We intentionally do NOT also append to the provider system prompt on every
  // request. Doing so would burn ~2.5k tokens per request defending against
  // mid-agentic-loop compaction — a rare event, especially in plan/spec/debug
  // modes where tool chains are short. Compaction is also designed to preserve
  // essential context, so even if the customType message is summarized the
  // active mode signal usually survives. If we ever observe regressions in
  // long sessions (mode rules forgotten mid-loop), we can reintroduce a
  // before_provider_request fallback.

  function escapeXmlAttr(value: string): string {
    return value
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function buildModeConfigPrompt(mode: ModeDef): string {
    if (mode.allowedCommandRoots.size === 0) return "";

    const commandRoots = [...mode.allowedCommandRoots].sort().join(", ");
    return [
      `## Mode configuration`,
      ``,
      `The mode frontmatter allowlists these external command roots: ${commandRoots}.`,
      `If the requested mutation is not covered by this mode's command allowlist, explain that the user must switch to Default mode.`,
      `Commands explicitly listed in this mode's allowlist may be run when directly relevant to the request, including mutating operations for those commands.`,
      `They must be invoked as the command root through bash/process and must not use unquoted shell chaining, redirection, pipes, command substitution, or unterminated quotes to bypass the safety net.`,
    ].join("\n");
  }

  function buildModePromptBlock(mode: ModeDef): string {
    const id = escapeXmlAttr(mode.id);
    const name = escapeXmlAttr(mode.name);
    return [
      `<collaboration_mode id="${id}" name="${name}">`,
      `The instructions inside this <collaboration_mode> block describe the`,
      `currently active mode. They OVERRIDE any conflicting guidance from`,
      `AGENTS.md, project context, tool descriptions, or prior conversation`,
      `until a later <collaboration_mode> block replaces them. Follow them`,
      `exactly, including any output-format and language requirements stated`,
      `inside the block.`,
      ``,
      mode.prompt,
      buildModeConfigPrompt(mode),
      `</collaboration_mode>`,
    ]
      .filter(part => part !== "")
      .join("\n");
  }

  // Tracks the last injected mode id so we don't re-emit the same block on
  // every user prompt — only when the mode actually changed (matches Codex's
  // dedupe behavior in collaboration_mode_update_noop_does_not_append).
  let lastInjectedModeId: string | null = null;

  pi.on("before_agent_start", async (_event, _ctx) => {
    const mode = availableModes[currentModeIndex];
    if (!mode || (!mode.prompt && mode.allowedCommandRoots.size === 0)) return;
    if (mode.id === lastInjectedModeId) return;
    lastInjectedModeId = mode.id;
    return {
      message: {
        customType: "pi-modes-instruction",
        content: buildModePromptBlock(mode),
        display: false,
      },
    };
  });

  // ── 6. --mode CLI flag ─────────────────────────────────────────────────────

  pi.registerFlag("mode", {
    description: `Start in a specific mode (${availableModes.map(m => m.id).join(" | ")})`,
    type: "string",
  });

  // ── 7. Bootstrap ───────────────────────────────────────────────────────────
  // session_start is the only safe place to capture baseline tools — all extensions
  // have registered by this point, so the tool list is complete.

  pi.on("session_start", async (_event, ctx) => {
    try {
      baselineTools = pi.getActiveTools();
      allKnownTools = new Set(pi.getAllTools().map(t => t.name));
    } catch (err) {
      console.warn(`[modes] Failed to initialize tools: ${err}`);
      return;
    }

    if (baselineTools.length === 0) {
      ctx.ui.notify(
        "[modes] No active tools found. Mode restore skipped.",
        "warning"
      );
      return;
    }

    // Restore persisted mode, or apply --mode flag, or fall back to default/first.
    const entries = ctx.sessionManager.getEntries();
    let restoredId: string | undefined;

    // Reverse-iterate to find the most recent persisted state quickly.
    for (let i = entries.length - 1; i >= 0; i--) {
      const entry = entries[i];
      if (entry.type === "custom" && entry.customType === PERSIST_KEY) {
        const data = entry.data as { modeId?: string } | undefined;
        if (typeof data?.modeId === "string") {
          restoredId = data.modeId;
          break;
        }
      }
    }

    const modeFlag = pi.getFlag("mode");
    let targetIndex: number;

    if (typeof modeFlag === "string" && modeFlag) {
      // CLI flag takes priority
      const flagIndex = availableModes.findIndex(
        m => m.id === modeFlag.toLowerCase()
      );
      if (flagIndex !== -1) {
        targetIndex = flagIndex;
      } else {
        console.warn(
          `[modes] Unknown --mode "${modeFlag}". Available: ${availableModes.map(m => m.id).join(", ")}`
        );
        const fallback = availableModes.findIndex(m => m.id === "default");
        const restoredIndex = restoredId
          ? availableModes.findIndex(m => m.id === restoredId)
          : -1;
        targetIndex =
          restoredIndex !== -1 ? restoredIndex : fallback !== -1 ? fallback : 0;
      }
    } else if (restoredId) {
      const restoredIndex = availableModes.findIndex(m => m.id === restoredId);
      if (restoredIndex !== -1) {
        targetIndex = restoredIndex;
      } else {
        // Mode was removed since last session — fall back to default/first
        console.warn(
          `[modes] Previously active mode "${restoredId}" no longer exists.`
        );
        const defaultIndex = availableModes.findIndex(m => m.id === "default");
        targetIndex = defaultIndex !== -1 ? defaultIndex : 0;
      }
    } else {
      const defaultIndex = availableModes.findIndex(m => m.id === "default");
      targetIndex = defaultIndex !== -1 ? defaultIndex : 0;
    }

    if (setMode(ctx, targetIndex)) {
      ctx.ui.notify(`Mode: ${availableModes[targetIndex].name}`, "info");
    }
  });
}
