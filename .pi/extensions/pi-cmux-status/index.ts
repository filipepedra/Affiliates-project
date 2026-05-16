import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { createConnection, type Socket } from "node:net";

type ExtensionContextLike = {
  sessionManager?: {
    getSessionFile?: () => string | undefined;
  };
};

type ExtensionAPI = {
  events: {
    emit(eventName: string, payload: unknown): void;
    on(eventName: string, handler: (event: unknown) => void): void;
  };
  on(
    eventName: string,
    handler: (event: unknown, ctx?: ExtensionContextLike) => void
  ): void;
};

type LogLevel = "DEBUG" | "INFO" | "WARN" | "ERROR";
type StatusKind = "Ready" | "Working" | "Waiting" | "Error";

type CmuxStatusOptions = {
  icon?: string;
  color?: string;
};

type CmuxRpcResult = {
  ok: boolean;
  result?: unknown;
  error?: unknown;
};

type RuntimeState = {
  agentRunning: boolean;
  activeToolCallIds: Set<string>;
  askUserQuestionToolCallIds: Set<string>;
  activeSubagentIds: Set<string>;
  hasError: boolean;
};

const OWNER_SYMBOL = Symbol.for("pi-cmux-status:owner");
const SUBAGENTS_MANAGER_SYMBOL = Symbol.for("pi-subagents:manager");
const DEFAULT_SOCKET_PATH = "/tmp/cmux.sock";
const SOCKET_TIMEOUT_MS = 3_000;
const RPC_TIMEOUT_MS = 10_000;
const MULTILINE_IDLE_TIMEOUT_MS = 50;
const LOCAL_PORT_CHECK_TIMEOUT_MS = 300;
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

function sendSocketTextCommandMultiline(
  socketPath: string,
  command: string
): Promise<string> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let buffer = "";
    let idleTimer: ReturnType<typeof setTimeout> | undefined;

    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (idleTimer) clearTimeout(idleTimer);
      fn();
    };

    const timeout = setTimeout(() => {
      settle(() => {
        socket.destroy();
        reject(new Error(`cmux text command timeout: ${command}`));
      });
    }, RPC_TIMEOUT_MS);

    const socket: Socket = createConnection({ path: socketPath });

    const finishWithBuffer = () => {
      settle(() => {
        socket.end();
        resolve(buffer.trim());
      });
    };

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
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(finishWithBuffer, MULTILINE_IDLE_TIMEOUT_MS);
      idleTimer.unref?.();
    });
    socket.on("close", finishWithBuffer);
    socket.on("connect", () => {
      socket.setTimeout(0);
      socket.write(`${command}\n`);
    });
  });
}

function sendSocketRpcCommand(
  socketPath: string,
  method: string,
  params: Record<string, unknown> = {}
): Promise<unknown> {
  const id = randomUUID();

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
        reject(new Error(`cmux RPC timeout: ${method}`));
      });
    }, RPC_TIMEOUT_MS);

    const socket: Socket = createConnection({ path: socketPath });

    socket.setTimeout(SOCKET_TIMEOUT_MS);
    socket.on("timeout", () => {
      settle(() => {
        socket.destroy();
        reject(new Error(`cmux connect timeout: ${method}`));
      });
    });
    socket.on("error", error => {
      settle(() => reject(error));
    });
    socket.on("data", chunk => {
      buffer += chunk.toString();
      const newlineIndex = buffer.indexOf("\n");
      if (newlineIndex === -1) return;
      const line = buffer.slice(0, newlineIndex);
      settle(() => {
        socket.end();
        try {
          const response = JSON.parse(line) as CmuxRpcResult;
          if (response.ok) {
            resolve(response.result);
            return;
          }

          const errorMessage =
            typeof response.error === "string"
              ? response.error
              : response.error != null
                ? JSON.stringify(response.error)
                : "unknown";
          reject(new Error(`cmux RPC error (${method}): ${errorMessage}`));
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          reject(new Error(`cmux RPC parse error (${method}): ${message}`));
        }
      });
    });
    socket.on("close", () => {
      settle(() =>
        reject(new Error(`cmux socket closed before response: ${method}`))
      );
    });
    socket.on("connect", () => {
      socket.setTimeout(0);
      socket.write(`${JSON.stringify({ id, method, params })}\n`);
    });
  });
}

function extractPiStatusSurfaceId(key: string): string | undefined {
  const match = key.match(/^pi-cmux-status:surface:([^:]+)(?::panel:[^:]+)?$/);
  return match?.[1];
}

function parseStatusKeys(rawStatusList: string): string[] {
  return rawStatusList
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => line.split("=")[0]?.trim())
    .filter((key): key is string => Boolean(key));
}

function parseReportedPorts(sidebarState: string): number[] {
  const portsLine = sidebarState
    .split(/\r?\n/)
    .find(line => line.startsWith("ports="));
  const rawPorts = portsLine?.slice("ports=".length).trim();
  if (!rawPorts || rawPorts === "none") return [];

  return Array.from(rawPorts.matchAll(/\b\d{1,5}\b/g))
    .map(match => Number(match[0]))
    .filter(port => Number.isInteger(port) && port > 0 && port <= 65535);
}

function extractSurfaceIds(surfacesResult: unknown): Set<string> {
  const surfaces = Array.isArray(surfacesResult)
    ? surfacesResult
    : ((surfacesResult as { surfaces?: unknown[] } | undefined)?.surfaces ??
      []);

  return new Set(
    surfaces.flatMap(surface => {
      if (!surface || typeof surface !== "object") return [];
      const record = surface as Record<string, unknown>;
      return [record.id, record.surface_id, record.surface_ref].filter(
        (id): id is string => typeof id === "string" && id.length > 0
      );
    })
  );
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

function isPrimarySession(ctx: ExtensionContextLike | undefined): boolean {
  const getSessionFile = ctx?.sessionManager?.getSessionFile;
  if (typeof getSessionFile !== "function") return true;

  try {
    return typeof getSessionFile.call(ctx.sessionManager) === "string";
  } catch {
    return true;
  }
}

function hasRunningSubagents(): boolean | undefined {
  const globalWithManager = globalThis as typeof globalThis & {
    [SUBAGENTS_MANAGER_SYMBOL]?: { hasRunning?: unknown };
  };
  const hasRunning = globalWithManager[SUBAGENTS_MANAGER_SYMBOL]?.hasRunning;
  if (typeof hasRunning !== "function") return undefined;

  try {
    return Boolean(hasRunning());
  } catch {
    return undefined;
  }
}

export const __testables = {
  extractPiStatusSurfaceId,
  extractSurfaceIds,
  formatStatusValue,
  getOwnerStatusKey,
  parseReportedPorts,
  parseStatusKeys,
  statusKindForState,
};

export default function piCmuxStatusExtension(pi: ExtensionAPI) {
  const instanceId = randomUUID();
  const globalOwner = globalThis as typeof globalThis & {
    [OWNER_SYMBOL]?: string;
  };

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

  const isActiveOwner = () => globalOwner[OWNER_SYMBOL] === instanceId;

  const state: RuntimeState = {
    agentRunning: false,
    activeToolCallIds: new Set<string>(),
    askUserQuestionToolCallIds: new Set<string>(),
    activeSubagentIds: new Set<string>(),
    hasError: false,
  };
  const terminalSubagentIds = new Set<string>();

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

  function buildClearStatusCommandForKey(key: string): string {
    return `clear_status ${quoteTextCommandArg(key)} --tab=${quoteTextCommandArg(workspaceId)}`;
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
    void clearStatusKey(statusKey);
  }

  async function clearStatusKey(key: string): Promise<void> {
    await runCmuxCommand(buildClearStatusCommandForKey(key), [
      "clear_status",
      key,
      `--tab=${workspaceId}`,
    ]);
  }

  async function runSocketTextCommandMultiline(
    command: string
  ): Promise<string> {
    if (!existsSync(socketPath)) {
      throw new Error(`cmux socket not found: ${socketPath}`);
    }
    return sendSocketTextCommandMultiline(socketPath, command);
  }

  async function runSocketRpcCommand(
    method: string,
    params: Record<string, unknown> = {}
  ): Promise<unknown> {
    if (!existsSync(socketPath)) {
      throw new Error(`cmux socket not found: ${socketPath}`);
    }
    return sendSocketRpcCommand(socketPath, method, params);
  }

  async function getLiveSurfaceIds(): Promise<Set<string>> {
    const surfaces = await runSocketRpcCommand("surface.list", {
      workspace_id: workspaceId,
    });
    return extractSurfaceIds(surfaces);
  }

  async function clearStalePiStatusEntries(): Promise<void> {
    const [rawStatusList, liveSurfaceIds] = await Promise.all([
      runSocketTextCommandMultiline(
        `list_status --tab=${quoteTextCommandArg(workspaceId)}`
      ),
      getLiveSurfaceIds(),
    ]);

    const staleStatusKeys = parseStatusKeys(rawStatusList).filter(key => {
      const statusSurfaceId = extractPiStatusSurfaceId(key);
      return Boolean(statusSurfaceId && !liveSurfaceIds.has(statusSurfaceId));
    });

    for (const key of staleStatusKeys) {
      await clearStatusKey(key);
    }

    if (staleStatusKeys.length > 0) {
      log(
        pi,
        "stale_pi_status_entries_cleared",
        {
          count: staleStatusKeys.length,
          liveSurfaceCount: liveSurfaceIds.size,
        },
        "DEBUG"
      );
    }
  }

  function canConnectToPort(port: number, host: string): Promise<boolean> {
    return new Promise(resolve => {
      const socket = createConnection({ host, port });
      const finish = (listening: boolean) => {
        socket.removeAllListeners();
        socket.destroy();
        resolve(listening);
      };

      socket.setTimeout(LOCAL_PORT_CHECK_TIMEOUT_MS);
      socket.on("connect", () => finish(true));
      socket.on("timeout", () => finish(false));
      socket.on("error", () => finish(false));
    });
  }

  async function isLocalPortListening(port: number): Promise<boolean> {
    return (
      (await canConnectToPort(port, "127.0.0.1")) ||
      (await canConnectToPort(port, "::1"))
    );
  }

  async function clearStalePortMetadata(): Promise<void> {
    const sidebarState = await runSocketTextCommandMultiline(
      `sidebar_state --tab=${quoteTextCommandArg(workspaceId)}`
    );
    const reportedPorts = parseReportedPorts(sidebarState);
    if (reportedPorts.length === 0) return;

    const listeningChecks = await Promise.all(
      reportedPorts.map(port => isLocalPortListening(port))
    );
    if (listeningChecks.some(Boolean)) return;

    await runCmuxCommand(
      `clear_ports --tab=${quoteTextCommandArg(workspaceId)}`,
      ["clear_ports", `--tab=${workspaceId}`]
    );
    log(pi, "stale_port_metadata_cleared", { ports: reportedPorts }, "DEBUG");
  }

  async function runStartupCleanup(): Promise<void> {
    try {
      await clearStalePiStatusEntries();
    } catch (error) {
      log(
        pi,
        "stale_pi_status_cleanup_failed",
        { error: error instanceof Error ? error.message : String(error) },
        "WARN"
      );
    }

    try {
      await clearStalePortMetadata();
    } catch (error) {
      log(
        pi,
        "stale_port_metadata_cleanup_failed",
        { error: error instanceof Error ? error.message : String(error) },
        "WARN"
      );
    }
  }

  function scheduleStartupCleanup(): void {
    void runStartupCleanup();
    setTimeout(() => {
      void runStartupCleanup();
    }, 1_500).unref?.();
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

  function reconcileSubagentState(): void {
    const hasRunning = hasRunningSubagents();
    if (hasRunning !== false || state.activeSubagentIds.size === 0) return;

    const activeCount = state.activeSubagentIds.size;
    state.activeSubagentIds.clear();
    log(
      pi,
      "subagent_state_reconciled",
      { activeCountBefore: activeCount, managerHasRunning: hasRunning },
      "DEBUG"
    );
  }

  function renderStatus(force = false): void {
    if (!isActiveOwner()) return;

    reconcileSubagentState();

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
    terminalSubagentIds.clear();
    state.hasError = false;
  }

  function markSubagentActive(event: unknown): void {
    if (!isActiveOwner()) return;

    const id = getEventId(event);
    if (!id || terminalSubagentIds.has(id)) return;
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
    if (!isActiveOwner()) return;

    const id = getEventId(event);
    if (id) {
      state.activeSubagentIds.delete(id);
      terminalSubagentIds.add(id);
      if (terminalSubagentIds.size > 500) {
        terminalSubagentIds.delete(terminalSubagentIds.values().next().value);
      }
    }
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

  pi.on("session_start", (_event, ctx) => {
    if (!isPrimarySession(ctx)) {
      log(pi, "extension_instance_ignored", { reason: "subagent_session" }, "DEBUG");
      return;
    }

    globalOwner[OWNER_SYMBOL] = instanceId;
    resetRuntimeState();
    lastStatusValue = undefined;
    lastStatusKind = undefined;
    renderStatus(true);
    scheduleStartupCleanup();
  });

  pi.on("input", () => {
    if (!isActiveOwner()) return;

    state.hasError = false;
    renderStatus();
  });

  pi.on("agent_start", () => {
    if (!isActiveOwner()) return;

    state.agentRunning = true;
    state.hasError = false;
    renderStatus();
  });

  pi.on("agent_end", event => {
    if (!isActiveOwner()) return;

    state.agentRunning = false;
    if (isErrorEvent(event)) state.hasError = true;
    renderStatus();
  });

  pi.on("tool_call", event => {
    if (!isActiveOwner()) return;

    if (getToolName(event) !== ASK_USER_QUESTION_TOOL_NAME) return;
    const toolCallId = getToolCallId(event);
    if (!toolCallId) return;
    state.askUserQuestionToolCallIds.add(toolCallId);
    renderStatus();
  });

  pi.on("tool_execution_start", event => {
    if (!isActiveOwner()) return;

    const toolCallId = getToolCallId(event);
    if (toolCallId) state.activeToolCallIds.add(toolCallId);
    renderStatus();
  });

  pi.on("tool_execution_end", event => {
    if (!isActiveOwner()) return;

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
    if (!isActiveOwner()) return;

    resetRuntimeState();
    stopSpinner();
    clearStatus();
    delete globalOwner[OWNER_SYMBOL];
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

}
