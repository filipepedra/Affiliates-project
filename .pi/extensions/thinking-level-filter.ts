import { AgentSession } from "@mariozechner/pi-coding-agent";
import type { ThinkingLevel } from "@mariozechner/pi-agent-core";

const THINKING_LEVEL_FILTER_PATCH_VERSION = 1;
const ALLOWED_THINKING_LEVELS = new Set<ThinkingLevel>([
  "medium",
  "high",
  "xhigh",
]);

function patchThinkingLevelCycle() {
  const sessionPrototype =
    AgentSession.prototype as typeof AgentSession.prototype & {
      __thinkingLevelFilterPatchVersion?: number;
      __thinkingLevelFilterOriginalGetAvailableThinkingLevels?: typeof AgentSession.prototype.getAvailableThinkingLevels;
    };

  if (
    sessionPrototype.__thinkingLevelFilterPatchVersion ===
    THINKING_LEVEL_FILTER_PATCH_VERSION
  ) {
    return;
  }

  const originalGetAvailableThinkingLevels =
    sessionPrototype.__thinkingLevelFilterOriginalGetAvailableThinkingLevels ??
    sessionPrototype.getAvailableThinkingLevels;

  sessionPrototype.__thinkingLevelFilterOriginalGetAvailableThinkingLevels =
    originalGetAvailableThinkingLevels;
  sessionPrototype.getAvailableThinkingLevels =
    function patchedGetAvailableThinkingLevels() {
      const levels = originalGetAvailableThinkingLevels.call(
        this
      ) as ThinkingLevel[];
      const filteredLevels = levels.filter(level =>
        ALLOWED_THINKING_LEVELS.has(level)
      );

      return filteredLevels.length > 0 ? filteredLevels : levels;
    };

  sessionPrototype.__thinkingLevelFilterPatchVersion =
    THINKING_LEVEL_FILTER_PATCH_VERSION;
}

export default function thinkingLevelFilterExtension() {
  patchThinkingLevelCycle();
}
