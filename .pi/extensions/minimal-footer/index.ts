import type {
  ExtensionAPI,
  ExtensionContext,
} from "@mariozechner/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@mariozechner/pi-tui";

function formatContextWindow(contextWindow: number) {
  if (contextWindow >= 1_000_000) {
    return `${Math.round(contextWindow / 1_000_000)}m`;
  }

  if (contextWindow >= 1_000) {
    return `${Math.round(contextWindow / 1_000)}k`;
  }

  return String(contextWindow);
}

function formatContextUsage(percent: number | null, contextWindow: number) {
  const percentText = percent === null ? "?" : `${percent.toFixed(1)}%`;
  return `${percentText}/${formatContextWindow(contextWindow)}`;
}

function formatModelStatus(pi: ExtensionAPI, ctx: ExtensionContext) {
  const modelName = ctx.model?.id ?? "no-model";
  if (!ctx.model?.reasoning) return modelName;

  const thinkingLevel = pi.getThinkingLevel() ?? "off";
  return thinkingLevel === "off"
    ? `${modelName} • thinking off`
    : `${modelName} • ${thinkingLevel}`;
}

function getModeStatusSegment(theme: any): string | null {
  const api = (globalThis as any).__piModes;
  if (!api || typeof api.renderStatusSegment !== "function") return null;
  const segment = api.renderStatusSegment(theme);
  return typeof segment === "string" && segment.length > 0 ? segment : null;
}

export default function minimalFooterExtension(pi: ExtensionAPI) {
  pi.on("session_start", async (_event, ctx) => {
    ctx.ui.setFooter((tui, theme, footerData) => {
      const unsubscribe = footerData.onBranchChange(() => tui.requestRender());
      const interval = setInterval(() => tui.requestRender(), 1_000);

      return {
        dispose() {
          unsubscribe();
          clearInterval(interval);
        },
        invalidate() {},
        render(width: number): string[] {
          const branch = footerData.getGitBranch() ?? "no-branch";
          const usage = ctx.getContextUsage();
          const context = usage
            ? formatContextUsage(usage.percent, usage.contextWindow)
            : "?";
          const right = formatModelStatus(pi, ctx);

          const modeSegment = getModeStatusSegment(theme);
          const baseLeft = `${branch} | ${context}`;
          const leftText = modeSegment
            ? `${modeSegment}${theme.fg("dim", ` | ${baseLeft}`)}`
            : theme.fg("dim", baseLeft);

          const leftWidth = visibleWidth(leftText);
          const rightWidth = visibleWidth(right);
          const padding = " ".repeat(
            Math.max(1, width - leftWidth - rightWidth)
          );
          const footer = `${leftText}${padding}${theme.fg("dim", right)}`;

          return [truncateToWidth(footer, width)];
        },
      };
    });
  });
}
