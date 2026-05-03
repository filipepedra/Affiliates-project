import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { __resetState } from "../npm/node_modules/@juicesharp/rpiv-todo/state/store.js";

const TODO_WIDGET_KEY = "rpiv-todos";
const CLEAR_TODOS_PROMPT =
  "Use the `todo` tool exactly once with `{\"action\":\"clear\"}` to clear the todo list. Do not call any other tools for this request. After the tool call, reply only: `Todos limpos.`";

function registerClearCommand(pi: ExtensionAPI, name: string) {
  pi.registerCommand(name, {
    description: "Clear the current rpiv-todo list",
    handler: async (_args, ctx) => {
      // Hide the overlay immediately for better UX. The follow-up message below
      // asks the agent to call the real `todo` tool so the clear is persisted in
      // the session branch and survives /reload/compaction.
      __resetState();
      if (ctx.hasUI) {
        ctx.ui.setWidget(TODO_WIDGET_KEY, undefined);
        ctx.ui.notify("Limpando todos...", "info");
      }

      if (ctx.isIdle()) {
        pi.sendUserMessage(CLEAR_TODOS_PROMPT);
      } else {
        pi.sendUserMessage(CLEAR_TODOS_PROMPT, { deliverAs: "followUp" });
      }
    },
  });
}

export default function todosClearExtension(pi: ExtensionAPI) {
  registerClearCommand(pi, "todos:clear");
  registerClearCommand(pi, "todo:clear");
}
