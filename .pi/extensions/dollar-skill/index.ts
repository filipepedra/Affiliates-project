import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import {
  Box,
  Editor,
  Text,
  type AutocompleteProvider,
  type AutocompleteSuggestions,
} from "@mariozechner/pi-tui";

const DOLLAR_SKILL_PATTERN =
  /^\s*\$([a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?)(?:\s+([\s\S]*))?$/;
const EMBEDDED_DOLLAR_SKILL_PATTERN =
  /(?:^|\s)\$([a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?)(?=\s|$)/;
const DOLLAR_AUTOCOMPLETE_PATTERN = /(?:^|\s)\$([a-z0-9-]*)$/;
const DOLLAR_SKILL_TOKEN_PATTERN =
  /(^|\s)(\$[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?)(?=\s|$|\x1b)/g;

const DOLLAR_SKILL_PATCH_VERSION = 4;

const dollarSkillState = ((
  globalThis as typeof globalThis & {
    __dollarSkillState?: {
      knownSkillNames: Set<string>;
      getCommands?: () => ReturnType<ExtensionAPI["getCommands"]>;
      highlightToken?: (token: string) => string;
    };
  }
).__dollarSkillState ??= { knownSkillNames: new Set<string>() });

function formatDollarSkillToken(token: string) {
  return (
    dollarSkillState.highlightToken?.(token) ??
    `\x1b[38;2;137;221;219m${token}\x1b[39m`
  );
}

function getSkillCommands(pi: ExtensionAPI) {
  return pi
    .getCommands()
    .filter(
      command => command.source === "skill" && command.name.startsWith("skill:")
    )
    .map(command => ({
      commandName: command.name,
      skillName: command.name.slice("skill:".length),
      description: command.description,
    }))
    .sort((a, b) => a.skillName.localeCompare(b.skillName));
}

function filterSkillCommands(pi: ExtensionAPI, query: string) {
  const normalizedQuery = query.toLowerCase();
  return getSkillCommands(pi).filter(skill => {
    const haystack =
      `${skill.skillName} ${skill.description ?? ""}`.toLowerCase();
    return haystack.includes(normalizedQuery);
  });
}

function refreshKnownSkillNames(pi: ExtensionAPI) {
  dollarSkillState.knownSkillNames = new Set(
    getSkillCommands(pi).map(skill => skill.skillName)
  );
}

function refreshKnownSkillNamesFromGlobalCommands() {
  if (!dollarSkillState.getCommands) return;
  try {
    dollarSkillState.knownSkillNames = new Set(
      dollarSkillState
        .getCommands()
        .filter(
          command =>
            command.source === "skill" && command.name.startsWith("skill:")
        )
        .map(command => command.name.slice("skill:".length))
    );
  } catch {
    // pi.getCommands() is unavailable during part of extension startup.
  }
}

function highlightDollarSkillTokens(line: string) {
  refreshKnownSkillNamesFromGlobalCommands();
  return line.replace(
    DOLLAR_SKILL_TOKEN_PATTERN,
    (match, leadingWhitespace: string, token: string) => {
      const skillName = token.slice(1);
      if (!dollarSkillState.knownSkillNames.has(skillName)) return match;
      return `${leadingWhitespace}${formatDollarSkillToken(token)}`;
    }
  );
}

function patchEditorDollarAutocomplete() {
  const editorPrototype = Editor.prototype as typeof Editor.prototype & {
    __dollarSkillAutocompletePatchVersion?: number;
    __dollarSkillOriginalRender?: typeof Editor.prototype.render;
    __dollarSkillOriginalInsertCharacter?: typeof Editor.prototype.insertCharacter;
    autocompleteState?: unknown;
    tryTriggerAutocomplete?: () => void;
  };
  if (
    editorPrototype.__dollarSkillAutocompletePatchVersion ===
    DOLLAR_SKILL_PATCH_VERSION
  )
    return;

  const originalRender =
    editorPrototype.__dollarSkillOriginalRender ?? editorPrototype.render;
  editorPrototype.__dollarSkillOriginalRender = originalRender;
  editorPrototype.render = function patchedRender(
    this: typeof editorPrototype,
    width: number
  ) {
    const lines = originalRender.call(this, width) as string[];
    return lines.map(line => highlightDollarSkillTokens(line));
  };

  const originalInsertCharacter =
    editorPrototype.__dollarSkillOriginalInsertCharacter ??
    editorPrototype.insertCharacter;
  editorPrototype.__dollarSkillOriginalInsertCharacter =
    originalInsertCharacter;
  editorPrototype.insertCharacter = function patchedInsertCharacter(
    this: typeof editorPrototype,
    char: string,
    skipUndoCoalescing?: boolean
  ) {
    originalInsertCharacter.call(this, char, skipUndoCoalescing);

    if (
      char !== "$" ||
      this.autocompleteState ||
      typeof this.tryTriggerAutocomplete !== "function"
    ) {
      return;
    }

    const state = this.state;
    const currentLine = state.lines[state.cursorLine] ?? "";
    const textBeforeCursor = currentLine.slice(0, state.cursorCol);
    const charBeforeDollar = textBeforeCursor[textBeforeCursor.length - 2];
    if (
      textBeforeCursor.length === 1 ||
      charBeforeDollar === " " ||
      charBeforeDollar === "\t"
    ) {
      this.tryTriggerAutocomplete();
    }
  };

  editorPrototype.__dollarSkillAutocompletePatchVersion =
    DOLLAR_SKILL_PATCH_VERSION;
}

function showSelectedSkill(pi: ExtensionAPI, skillName: string) {
  pi.sendMessage({
    customType: "dollar-skill-selection",
    content: skillName,
    display: true,
    details: { skillName },
  });
}

function createDollarSkillAutocompleteProvider(
  pi: ExtensionAPI,
  current: AutocompleteProvider
): AutocompleteProvider {
  return {
    async getSuggestions(
      lines,
      cursorLine,
      cursorCol,
      options
    ): Promise<AutocompleteSuggestions | null> {
      const line = lines[cursorLine] ?? "";
      const beforeCursor = line.slice(0, cursorCol);
      const match = beforeCursor.match(DOLLAR_AUTOCOMPLETE_PATTERN);
      if (!match) {
        return current.getSuggestions(lines, cursorLine, cursorCol, options);
      }

      const query = match[1] ?? "";
      const skills = filterSkillCommands(pi, query);
      if (options.signal.aborted || skills.length === 0) {
        return current.getSuggestions(lines, cursorLine, cursorCol, options);
      }

      return {
        prefix: `$${query}`,
        items: skills.map(skill => ({
          value: `$${skill.skillName}`,
          label: skill.skillName,
          description: skill.description,
        })),
      };
    },

    applyCompletion(lines, cursorLine, cursorCol, item, prefix) {
      return current.applyCompletion(
        lines,
        cursorLine,
        cursorCol,
        item,
        prefix
      );
    },

    shouldTriggerFileCompletion(lines, cursorLine, cursorCol) {
      return (
        current.shouldTriggerFileCompletion?.(lines, cursorLine, cursorCol) ??
        true
      );
    },
  };
}

export default function dollarSkillExtension(pi: ExtensionAPI) {
  dollarSkillState.getCommands = () => pi.getCommands();
  patchEditorDollarAutocomplete();

  pi.registerMessageRenderer(
    "dollar-skill-selection",
    (message, _options, theme) => {
      dollarSkillState.highlightToken = token => theme.fg("accent", token);
      const skillName = String(
        (message.details as { skillName?: string } | undefined)?.skillName ??
          message.content
      );
      const box = new Box(1, 1, content =>
        theme.bg("customMessageBg", content)
      );
      box.addChild(
        new Text(
          `${theme.fg("accent", "Skill selecionada:")} ${theme.bold(theme.fg("success", `$${skillName}`))}`,
          0,
          0
        )
      );
      return box;
    }
  );

  pi.on("session_start", async (_event, ctx) => {
    dollarSkillState.highlightToken = token => ctx.ui.theme.fg("accent", token);
    refreshKnownSkillNames(pi);
    ctx.ui.addAutocompleteProvider(current =>
      createDollarSkillAutocompleteProvider(pi, current)
    );
  });

  pi.registerCommand("skills-palette", {
    description: "Open a palette with all skills and invoke the selected skill",
    handler: async (_args, ctx) => {
      const skillCommands = getSkillCommands(pi);
      if (skillCommands.length === 0) {
        ctx.ui.notify("Nenhuma skill disponível.", "warning");
        return;
      }

      const labels = skillCommands.map(skill => {
        return skill.description
          ? `${skill.skillName} — ${skill.description}`
          : skill.skillName;
      });
      const selected = await ctx.ui.select("Escolha uma skill", labels);
      if (!selected) return;

      const selectedIndex = labels.indexOf(selected);
      const skill = skillCommands[selectedIndex];
      showSelectedSkill(pi, skill.skillName);
      pi.sendUserMessage(`/${skill.commandName}`);
    },
  });

  pi.on("input", async (event, ctx) => {
    if (event.source === "extension") {
      return { action: "continue" };
    }

    const trimmed = event.text.trim();

    // Escape hatch: type "$$..." to send a literal dollar-prefixed message.
    if (event.text.trimStart().startsWith("$$")) {
      return { action: "transform", text: event.text.replace(/^\s*\$\$/, "$") };
    }

    if (trimmed === "$") {
      const skillCommands = getSkillCommands(pi);
      if (skillCommands.length === 0) {
        ctx.ui.notify("Nenhuma skill disponível.", "warning");
        return { action: "handled" };
      }

      const labels = skillCommands.map(skill => {
        return skill.description
          ? `${skill.skillName} — ${skill.description}`
          : skill.skillName;
      });
      const selected = await ctx.ui.select("Escolha uma skill", labels);
      if (!selected) {
        return { action: "handled" };
      }

      const selectedIndex = labels.indexOf(selected);
      const skill = skillCommands[selectedIndex];
      showSelectedSkill(pi, skill.skillName);
      return { action: "transform", text: `/${skill.commandName}` };
    }

    const match = event.text.match(DOLLAR_SKILL_PATTERN);
    const embeddedMatch = match
      ? undefined
      : event.text.match(EMBEDDED_DOLLAR_SKILL_PATTERN);
    if (!match && !embeddedMatch) {
      return { action: "continue" };
    }

    const skillName = match?.[1] ?? embeddedMatch?.[1] ?? "";
    const skillCommandName = `skill:${skillName}`;
    const skillExists = getSkillCommands(pi).some(command => {
      return command.commandName === skillCommandName;
    });

    if (!skillExists) {
      ctx.ui.notify(`Skill não encontrada: ${skillName}`, "warning");
      return { action: "handled" };
    }

    showSelectedSkill(pi, skillName);

    if (match) {
      const args = match[2] ?? "";
      const suffix = args.trim() ? ` ${args.trim()}` : "";
      return { action: "transform", text: `/${skillCommandName}${suffix}` };
    }

    const args = event.text.replace(EMBEDDED_DOLLAR_SKILL_PATTERN, " ").trim();
    const suffix = args ? ` ${args}` : "";
    return { action: "transform", text: `/${skillCommandName}${suffix}` };
  });
}
