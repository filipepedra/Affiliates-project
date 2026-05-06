import type {
  ExtensionAPI,
  ExtensionContext,
} from "@mariozechner/pi-coding-agent";

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const DEFAULT_INTERVAL_MS = 80;

export default function sessionTitleSpinner(pi: ExtensionAPI) {
  let timer: ReturnType<typeof setInterval> | undefined;
  let frameIndex = 0;

  function getBaseTitle(): string {
    const session = pi.getSessionName();
    return session ? `π - ${session}` : "π";
  }

  function setBaseTitle(ctx: ExtensionContext): void {
    if (!ctx.hasUI) return;
    ctx.ui.setTitle(getBaseTitle());
  }

  function stop(ctx: ExtensionContext): void {
    if (timer) {
      clearInterval(timer);
      timer = undefined;
    }
    frameIndex = 0;
    setBaseTitle(ctx);
  }

  function start(ctx: ExtensionContext): void {
    if (!ctx.hasUI) return;

    stop(ctx);

    const tick = () => {
      const frame =
        SPINNER_FRAMES[frameIndex % SPINNER_FRAMES.length] ??
        SPINNER_FRAMES[0]!;
      ctx.ui.setTitle(`${frame} ${getBaseTitle()}`);
      frameIndex++;
    };

    tick();
    timer = setInterval(tick, DEFAULT_INTERVAL_MS);
  }

  pi.on("session_start", async (_event, ctx) => {
    setBaseTitle(ctx);
  });

  pi.on("agent_start", async (_event, ctx) => {
    start(ctx);
  });

  pi.on("agent_end", async (_event, ctx) => {
    stop(ctx);
  });

  pi.on("session_shutdown", async (_event, ctx) => {
    stop(ctx);
  });
}
