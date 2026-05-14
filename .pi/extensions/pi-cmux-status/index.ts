import { createConnection, type Socket } from "node:net";
import { existsSync } from "node:fs";

type ExtensionAPI = {
  events: {
    emit(eventName: string, payload: unknown): void;
    on(eventName: string, handler: (event: unknown) => void): void;
  };
  on(eventName: string, handler: (event: unknown) => void): void;
};

type LogLevel = "DEBUG" | "INFO" | "WARN" | "ERROR";
type StatusKind = "Ready" | "Working" | "Waiting" | "Error";

type CmuxStatusOptions = {
  icon?: string;
  color?: string;
};

type RuntimeState = {
  agentRunning: boolean;
  activeToolCallIds: Set<string>;
  askUserQuestionToolCallIds: Set<string>;
  activeSubagentIds: Set<string>;
  hasError: boolean;
};

const OWNER_SYMBOL = Symbol.for("pi-cmux-status:owner");
const DEFAULT_SOCKET_PATH = "/tmp/cmux.sock";
const SOCKET_TIMEOUT_MS = 3_000;
const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const SPINNER_INTERVAL_MS = 120;
const ASK_USER_QUESTION_TOOL_NAME = "ask_user_question";

function log(
  pi: ExtensionAPI,
  action: string,
  detail: Record<string, unknown> = {},
  level: LogLevel = "INFO"
): void {
  pi.events.emit("log", {
    source: "pi-cmux-status",
    level,
    action,
    detail,
    ts: new Date().toISOString(),
  });
}

function quoteTextCommandArg(value: string): string {
  const clean = value.replace(/[\r\n]/g, " ");
  if (/[\s']/.test(clean)) {
    return `'${clean.replace(/'/g, "'\\''")}'`;
  }
  return clean;
}

function sendSocketTextCommand(
  socketPath: string,
  command: string
): Promise<string> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let buffer = "";

    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      fn();
    };

    const timeout = setTimeout(() => {
      settle(() => {
        socket.destroy();
        reject(new Error(`cmux text command timeout: ${command}`));
      });
    }, SOCKET_TIMEOUT_MS);

    const socket: Socket = createConnection({ path: socketPath });

    socket.setTimeout(SOCKET_TIMEOUT_MS);
    socket.on("timeout", () => {
      settle(() => {
        socket.destroy();
        reject(new Error(`cmux connect timeout: ${command}`));
      });
    });
    socket.on("error", error => {
      settle(() => reject(error));
    });
    socket.on("data", chunk => {
      buffer += chunk.toString();
      const newlineIndex = buffer.indexOf("\n");
      if (newlineIndex === -1) return;
      const line = buffer.slice(0, newlineIndex).trim();
      settle(() => {
        socket.end();
        resolve(line);
      });
    });
    socket.on("close", () => {
      settle(() => {
        if (buffer.trim()) {
          resolve(buffer.trim());
        } else {
          reject(new Error(`cmux socket closed before response: ${command}`));
        }
      });
    });
    socket.on("connect", () => {
      socket.setTimeout(0);
      socket.write(`${command}\n`);
    });
  });
}

function getOwnerStatusKey(): string | undefined {
  const surfaceId = process.env.CMUX_SURFACE_ID;
  const panelId = process.env.CMUX_PANEL_ID;

  if (!surfaceId) return undefined;
  if (panelId) return `pi-cmux-status:surface:${surfaceId}:panel:${panelId}`;
  return `pi-cmux-status:surface:${surfaceId}`;
}

function statusKindForState(state: RuntimeState): StatusKind {
  if (state.askUserQuestionToolCallIds.size > 0) return "Waiting";
  if (state.hasError) return "Error";
  if (state.agentRunning || state.activeToolCallIds.size > 0) return "Working";
  if (state.activeSubagentIds.size > 0) return "Working";
  return "Ready";
}

function formatStatusValue(state: RuntimeState, animationFrame = 0): string {
  const statusKind = statusKindForState(state);

  if (statusKind === "Working") {
    const prefix = SPINNER_FRAMES[animationFrame % SPINNER_FRAMES.length];
    return `${prefix} ${statusKind}`;
  }

  return statusKind;
}

function isErrorEvent(event: unknown): boolean {
  if (!event || typeof event !== "object") return false;
  const record = event as Record<string, unknown>;
  return Boolean(record.error || record.failed || record.status === "error");
}

function getEventId(event: unknown): string | undefined {
  if (!event || typeof event !== "object") return undefined;
  const record = event as Record<string, unknown>;
  const id =
    record.id ??
    record.subagentId ??
    record.subagent_id ??
    record.agentId ??
    record.agent_id ??
    record.runId ??
    record.run_id;
  return typeof id === "string" && id.length > 0 ? id : undefined;
}

function getToolCallId(event: unknown): string | undefined {
  if (!event || typeof event !== "object") return undefined;
  const id = (event as Record<string, unknown>).toolCallId;
  return typeof id === "string" && id.length > 0 ? id : undefined;
}

function getToolName(event: unknown): string | undefined {
  if (!event || typeof event !== "object") return undefined;
  const toolName = (event as Record<string, unknown>).toolName;
  return typeof toolName === "string" && toolName.length > 0
    ? toolName
    : undefined;
}

export const __testables = {
  formatStatusValue,
  getOwnerStatusKey,
  statusKindForState,
};

export default function piCmuxStatusExtension(pi: ExtensionAPI) {
  const globalOwner = globalThis as typeof globalThis & {
    [OWNER_SYMBOL]?: true;
  };

  if (globalOwner[OWNER_SYMBOL]) {
    log(pi, "extension_instance_ignored", {}, "DEBUG");
    return;
  }

  globalOwner[OWNER_SYMBOL] = true;

  const workspaceId = process.env.CMUX_WORKSPACE_ID;
  const statusKey = getOwnerStatusKey();
  const socketPath = process.env.CMUX_SOCKET_PATH ?? DEFAULT_SOCKET_PATH;

  if (!workspaceId || !statusKey) {
    log(
      pi,
      "cmux_owner_unresolved",
      {
        hasWorkspaceId: Boolean(workspaceId),
        hasStatusKey: Boolean(statusKey),
      },
      "DEBUG"
    );
    return;
  }

  const state: RuntimeState = {
    agentRunning: false,
    activeToolCallIds: new Set<string>(),
    askUserQuestionToolCallIds: new Set<string>(),
    activeSubagentIds: new Set<string>(),
    hasError: false,
  };

  let lastStatusValue: string | undefined;
  let lastStatusKind: StatusKind | undefined;
  let spinnerFrameIndex = 0;
  let spinnerTimer: ReturnType<typeof setInterval> | undefined;

  function buildSetStatusCommand(
    value: string,
    options: CmuxStatusOptions = {}
  ): string {
    let command = `set_status ${quoteTextCommandArg(statusKey)} ${quoteTextCommandArg(value)}`;
    if (options.icon) command += ` --icon=${quoteTextCommandArg(options.icon)}`;
    if (options.color)
      command += ` --color=${quoteTextCommandArg(options.color)}`;
    command += ` --tab=${quoteTextCommandArg(workspaceId)}`;
    return command;
  }

  function buildClearStatusCommand(): string {
    return `clear_status ${quoteTextCommandArg(statusKey)} --tab=${quoteTextCommandArg(workspaceId)}`;
  }

  async function executeCmuxCli(args: string[]): Promise<void> {
    const exec = (pi as unknown as { exec?: unknown }).exec;
    if (typeof exec !== "function") {
      throw new Error("pi.exec is not available");
    }
    await exec.call(pi, "cmux", args);
  }

  async function runCmuxCommand(
    socketCommand: string,
    cliArgs: string[]
  ): Promise<void> {
    try {
      if (!existsSync(socketPath)) {
        throw new Error(`cmux socket not found: ${socketPath}`);
      }
      await sendSocketTextCommand(socketPath, socketCommand);
      return;
    } catch (socketError) {
      log(
        pi,
        "socket_status_write_failed_using_cli_fallback",
        {
          socketPath,
          error:
            socketError instanceof Error
              ? socketError.message
              : String(socketError),
        },
        "DEBUG"
      );
    }

    try {
      await executeCmuxCli(cliArgs);
    } catch (cliError) {
      log(
        pi,
        "status_write_failed",
        {
          socketPath,
          error:
            cliError instanceof Error ? cliError.message : String(cliError),
        },
        "WARN"
      );
    }
  }

  function setStatus(value: string, options: CmuxStatusOptions = {}): void {
    const args = ["set_status", statusKey, value, `--tab=${workspaceId}`];
    if (options.icon) args.push(`--icon=${options.icon}`);
    if (options.color) args.push(`--color=${options.color}`);
    void runCmuxCommand(buildSetStatusCommand(value, options), args);
  }

  function clearStatus(): void {
    void runCmuxCommand(buildClearStatusCommand(), [
      "clear_status",
      statusKey,
      `--tab=${workspaceId}`,
    ]);
  }

  function statusOptions(kind: StatusKind): CmuxStatusOptions {
    if (kind === "Waiting") return { icon: "hourglass" };
    if (kind === "Error") return { icon: "exclamationmark.triangle.fill" };
    if (kind === "Ready") return { icon: "checkmark" };
    return {};
  }

  function stopSpinner(): void {
    if (!spinnerTimer) return;
    clearInterval(spinnerTimer);
    spinnerTimer = undefined;
    spinnerFrameIndex = 0;
  }

  function startSpinner(): void {
    if (spinnerTimer) return;
    spinnerTimer = setInterval(() => {
      const kind = statusKindForState(state);
      if (kind !== "Working") {
        stopSpinner();
        return;
      }
      spinnerFrameIndex++;
      setStatus(
        formatStatusValue(state, spinnerFrameIndex),
        statusOptions(kind)
      );
    }, SPINNER_INTERVAL_MS);
    spinnerTimer.unref?.();
  }

  function renderStatus(force = false): void {
    const kind = statusKindForState(state);
    const value = formatStatusValue(state, spinnerFrameIndex);

    if (kind === "Working") {
      startSpinner();
    } else {
      stopSpinner();
    }

    if (!force && value === lastStatusValue && kind === lastStatusKind) return;

    lastStatusValue = value;
    lastStatusKind = kind;
    setStatus(value, statusOptions(kind));
  }

  function resetRuntimeState(): void {
    state.agentRunning = false;
    state.activeToolCallIds.clear();
    state.askUserQuestionToolCallIds.clear();
    state.activeSubagentIds.clear();
    state.hasError = false;
  }

  function markSubagentActive(event: unknown): void {
    const id = getEventId(event);
    if (!id) return;
    state.activeSubagentIds.add(id);
    log(
      pi,
      "subagent_state_updated",
      { activeCount: state.activeSubagentIds.size, eventId: id },
      "DEBUG"
    );
    renderStatus();
  }

  function markSubagentInactive(event: unknown, failed: boolean): void {
    const id = getEventId(event);
    if (id) state.activeSubagentIds.delete(id);
    if (failed) state.hasError = true;
    log(
      pi,
      "subagent_state_updated",
      {
        activeCount: state.activeSubagentIds.size,
        eventId: id,
        failed,
      },
      "DEBUG"
    );
    renderStatus();
  }

  pi.on("session_start", () => {
    resetRuntimeState();
    lastStatusValue = undefined;
    lastStatusKind = undefined;
    renderStatus(true);
  });

  pi.on("input", () => {
    state.hasError = false;
    renderStatus();
  });

  pi.on("agent_start", () => {
    state.agentRunning = true;
    state.hasError = false;
    renderStatus();
  });

  pi.on("agent_end", event => {
    state.agentRunning = false;
    if (isErrorEvent(event)) state.hasError = true;
    renderStatus();
  });

  pi.on("tool_call", event => {
    if (getToolName(event) !== ASK_USER_QUESTION_TOOL_NAME) return;
    const toolCallId = getToolCallId(event);
    if (!toolCallId) return;
    state.askUserQuestionToolCallIds.add(toolCallId);
    renderStatus();
  });

  pi.on("tool_execution_start", event => {
    const toolCallId = getToolCallId(event);
    if (toolCallId) state.activeToolCallIds.add(toolCallId);
    renderStatus();
  });

  pi.on("tool_execution_end", event => {
    const toolCallId = getToolCallId(event);
    if (toolCallId) {
      state.activeToolCallIds.delete(toolCallId);
      if (getToolName(event) === ASK_USER_QUESTION_TOOL_NAME) {
        state.askUserQuestionToolCallIds.delete(toolCallId);
      }
    }
    if (isErrorEvent(event)) state.hasError = true;
    renderStatus();
  });

  pi.on("session_shutdown", () => {
    resetRuntimeState();
    stopSpinner();
    clearStatus();
  });

  pi.events.on("subagents:created", markSubagentActive);
  pi.events.on("subagents:started", markSubagentActive);
  pi.events.on("subagents:steered", event => {
    log(
      pi,
      "subagent_state_updated",
      { eventId: getEventId(event), steered: true },
      "DEBUG"
    );
  });
  pi.events.on("subagents:completed", event =>
    markSubagentInactive(event, false)
  );
  pi.events.on("subagents:failed", event => markSubagentInactive(event, true));

  renderStatus(true);
}
