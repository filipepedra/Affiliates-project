/**
 * Project-local cmux tools extension.
 *
 * Based on the MIT-licensed @e9n/pi-cmux tool/client implementation, vendored
 * here so this repository owns the cmux tool integration directly. Status and
 * sidebar notifications are intentionally left to @siddr/pi-cmux-status.
 */

import { basename } from "node:path";
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { CmuxClient } from "./client.ts";
import { createLogger } from "./logger.ts";
import { registerTools } from "./tools.ts";

export default function cmuxToolsExtension(pi: ExtensionAPI) {
  const log = createLogger(pi);
  const workspaceId = process.env.CMUX_WORKSPACE_ID;
  const surfaceId = process.env.CMUX_SURFACE_ID;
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

  function safe(fn: () => Promise<void>): void {
    fn().catch(error => {
      log(
        "tools_hook_error",
        { error: error instanceof Error ? error.message : String(error) },
        "WARN"
      );
    });
  }

  function updateWorkspaceName() {
    const name = pi.getSessionName() ?? basename(process.cwd());
    safe(() => client.renameWorkspace(`π - ${name}`));
  }

  pi.on("session_start", async () => {
    resetBrowserState();
    updateWorkspaceName();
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
