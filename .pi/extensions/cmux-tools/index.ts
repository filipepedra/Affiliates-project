/**
 * Project-local cmux tools extension.
 *
 * Based on the MIT-licensed @e9n/pi-cmux tool/client implementation, vendored
 * here so this repository owns the cmux tool integration directly. Status and
 * sidebar notifications are intentionally left to @siddr/pi-cmux-status.
 */

import { createConnection } from "node:net";
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { CmuxClient } from "./client.ts";
import { createLogger } from "./logger.ts";
import { registerTools } from "./tools.ts";

export default function cmuxToolsExtension(pi: ExtensionAPI) {
  const log = createLogger(pi);
  const workspaceId = process.env.CMUX_WORKSPACE_ID;
  const surfaceId = process.env.CMUX_SURFACE_ID;
  const panelId = process.env.CMUX_PANEL_ID;
  const client = new CmuxClient({ log });

  if (!workspaceId || !surfaceId || !client.isAvailable()) {
    log(
      "tools_not_in_cmux",
      {
        hasWorkspaceId: !!workspaceId,
        hasSurfaceId: !!surfaceId,
        socketAvailable: client.isAvailable(),
        socketPath: client.socketPath,
      },
      "DEBUG"
    );
    return;
  }

  const { resetBrowserState } = registerTools(pi, client, log);

  function getCurrentPiStatusKey(): string {
    if (surfaceId && panelId) {
      return `pi-cmux-status:surface:${surfaceId}:panel:${panelId}`;
    }
    return `pi-cmux-status:surface:${surfaceId}`;
  }

  function parseStatusKeys(rawStatusList: string): string[] {
    return rawStatusList
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(Boolean)
      .map(line => line.split("=")[0]?.trim())
      .filter((key): key is string => Boolean(key));
  }

  async function clearStalePiStatusEntries(): Promise<void> {
    const currentStatusKey = getCurrentPiStatusKey();
    const rawStatusList = await client.textCmd(
      `list_status --tab=${workspaceId}`
    );
    const staleStatusKeys = parseStatusKeys(rawStatusList).filter(
      key => key.startsWith("pi-cmux-status:") && key !== currentStatusKey
    );

    await Promise.all(staleStatusKeys.map(key => client.clearStatus(key)));

    if (staleStatusKeys.length > 0) {
      log(
        "stale_pi_status_entries_cleared",
        { count: staleStatusKeys.length },
        "DEBUG"
      );
    }
  }

  function parseReportedPorts(sidebarState: string): number[] {
    const portsLine = sidebarState
      .split(/\r?\n/)
      .find(line => line.startsWith("ports="));
    const rawPorts = portsLine?.slice("ports=".length).trim();
    if (!rawPorts || rawPorts === "none") {
      return [];
    }

    return Array.from(rawPorts.matchAll(/\b\d{1,5}\b/g))
      .map(match => Number(match[0]))
      .filter(port => Number.isInteger(port) && port > 0 && port <= 65535);
  }

  function canConnectToPort(port: number, host: string): Promise<boolean> {
    return new Promise(resolve => {
      const socket = createConnection({ host, port });
      const finish = (listening: boolean) => {
        socket.removeAllListeners();
        socket.destroy();
        resolve(listening);
      };

      socket.setTimeout(300);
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
    const sidebarState = await client.textCmd(
      `sidebar_state --tab=${workspaceId}`
    );
    const reportedPorts = parseReportedPorts(sidebarState);
    if (reportedPorts.length === 0) {
      return;
    }

    const listeningChecks = await Promise.all(
      reportedPorts.map(port => isLocalPortListening(port))
    );
    const hasListeningPort = listeningChecks.some(Boolean);
    if (hasListeningPort) {
      return;
    }

    await client.textCmd(`clear_ports --tab=${workspaceId}`);
    log("stale_port_metadata_cleared", { ports: reportedPorts }, "DEBUG");
  }

  async function runStartupCleanup(): Promise<void> {
    try {
      await clearStalePiStatusEntries();
    } catch (error) {
      log(
        "stale_pi_status_cleanup_failed",
        { error: error instanceof Error ? error.message : String(error) },
        "WARN"
      );
    }

    try {
      await clearStalePortMetadata();
    } catch (error) {
      log(
        "stale_port_metadata_cleanup_failed",
        { error: error instanceof Error ? error.message : String(error) },
        "WARN"
      );
    }
  }

  void runStartupCleanup();

  pi.on("session_start", async () => {
    resetBrowserState();
    await runStartupCleanup();
  });

  pi.registerCommand("cmux-status", {
    description: "Show cmux connection status and environment info",
    handler: async (_args, ctx) => {
      const lines: string[] = [
        "## cmux Tools Status",
        "",
        `- **Socket**: ${client.socketPath} (${client.isAvailable() ? "✅ connected" : "❌ unavailable"})`,
        `- **Workspace ID**: ${workspaceId}`,
        `- **Surface ID**: ${surfaceId}`,
        "",
        "### Registered Tools",
        "cmux_list, cmux_split, cmux_read, cmux_send, cmux_close, cmux_notify, cmux_browser",
      ];

      ctx.ui.notify(lines.join("\n"), "info");
    },
  });

  pi.registerShortcut("ctrl+shift+w", {
    description: "List cmux panes",
    handler: async ctx => {
      try {
        const surfaces = await client.listSurfaces();
        if (!Array.isArray(surfaces) || surfaces.length === 0) {
          ctx.ui.notify("No cmux surfaces found", "info");
          return;
        }

        const surfaceMap = new Map<string, string>();
        const options = surfaces.map(surface => {
          const item = surface as Record<string, unknown>;
          const id = String(item.id ?? "?");
          const label = `${id}: ${String(item.title ?? item.cwd ?? "untitled")}`;
          surfaceMap.set(label, id);
          return label;
        });

        const choice = await ctx.ui.select("cmux Panes", options);
        if (!choice) return;

        await client.focusSurface(surfaceMap.get(choice) ?? choice);
      } catch (error) {
        ctx.ui.notify(
          `cmux error: ${error instanceof Error ? error.message : String(error)}`,
          "error"
        );
      }
    },
  });

  log("tools_initialized", {
    workspaceId,
    surfaceId,
    socketPath: client.socketPath,
  });
}
