import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { isTaskDetails } from "../npm/node_modules/@juicesharp/rpiv-todo/state/replay.js";
import {
  commitState,
  replaceState,
} from "../npm/node_modules/@juicesharp/rpiv-todo/state/store.js";
import { applyTaskMutation } from "../npm/node_modules/@juicesharp/rpiv-todo/state/state-reducer.js";
import {
  EMPTY_STATE,
  type TaskState,
} from "../npm/node_modules/@juicesharp/rpiv-todo/state/state.js";

const TODO_WIDGET_KEY = "rpiv-todos";
const CLEAR_ENTRY_TYPE = "teller-todos-clear";

type ClearEntryData = {
  action: "clear";
  state: TaskState;
  timestamp: number;
};

function isClearEntryData(value: unknown): value is ClearEntryData {
  if (!value || typeof value !== "object") return false;
  const data = value as Record<string, unknown>;
  const state = data.state as Partial<TaskState> | undefined;
  return (
    data.action === "clear" &&
    typeof data.timestamp === "number" &&
    Boolean(state) &&
    Array.isArray(state?.tasks) &&
    typeof state?.nextId === "number"
  );
}

function cloneState(state: TaskState): TaskState {
  return {
    tasks: state.tasks.map(task => ({ ...task })),
    nextId: state.nextId,
  };
}

function replayWithLocalClearEntries(ctx: {
  sessionManager: { getBranch(): Iterable<unknown> };
}): TaskState {
  let state = cloneState(EMPTY_STATE);

  for (const entry of ctx.sessionManager.getBranch()) {
    const candidate = entry as {
      type?: string;
      customType?: string;
      data?: unknown;
      message?: { role?: string; toolName?: string; details?: unknown };
    };

    if (
      candidate.type === "message" &&
      candidate.message?.role === "toolResult" &&
      candidate.message.toolName === "todo" &&
      isTaskDetails(candidate.message.details)
    ) {
      state = cloneState({
        tasks: candidate.message.details.tasks,
        nextId: candidate.message.details.nextId,
      });
      continue;
    }

    if (
      candidate.type === "custom" &&
      candidate.customType === CLEAR_ENTRY_TYPE &&
      isClearEntryData(candidate.data)
    ) {
      state = cloneState(candidate.data.state);
    }
  }

  return state;
}

function syncStateAfterPackageReplay(
  ctx: Parameters<typeof replayWithLocalClearEntries>[0],
  hasUI: boolean,
  ui?: { setWidget: (key: string, value: unknown) => void }
) {
  setTimeout(() => {
    const state = replayWithLocalClearEntries(ctx);
    replaceState(state);
    if (hasUI && state.tasks.length === 0) {
      ui?.setWidget(TODO_WIDGET_KEY, undefined);
    }
  }, 0);
}

function registerClearCommand(pi: ExtensionAPI, name: string) {
  pi.registerCommand(name, {
    description: "Clear the current rpiv-todo list without sending a prompt",
    handler: async (_args, ctx) => {
      const result = applyTaskMutation(
        replayWithLocalClearEntries(ctx),
        "clear",
        { action: "clear" }
      );
      commitState(result.state);
      pi.appendEntry<ClearEntryData>(CLEAR_ENTRY_TYPE, {
        action: "clear",
        state: result.state,
        timestamp: Date.now(),
      });

      if (ctx.hasUI) {
        ctx.ui.setWidget(TODO_WIDGET_KEY, undefined);
        const count = result.op.kind === "clear" ? result.op.count : 0;
        ctx.ui.notify(
          count === 1 ? "1 todo limpo." : `${count} todos limpos.`,
          "info"
        );
      }
    },
  });
}

export default function todosClearExtension(pi: ExtensionAPI) {
  registerClearCommand(pi, "todos:clear");
  registerClearCommand(pi, "todo:clear");

  pi.on("session_start", async (_event, ctx) => {
    syncStateAfterPackageReplay(ctx, ctx.hasUI, ctx.hasUI ? ctx.ui : undefined);
  });
  pi.on("session_compact", async (_event, ctx) => {
    syncStateAfterPackageReplay(ctx, ctx.hasUI, ctx.hasUI ? ctx.ui : undefined);
  });
  pi.on("session_tree", async (_event, ctx) => {
    syncStateAfterPackageReplay(ctx, ctx.hasUI, ctx.hasUI ? ctx.ui : undefined);
  });
}
