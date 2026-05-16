import { isValidationError } from "@mastra/core/tools";

export class MastraToolValidationError extends Error {
  constructor(
    message: string,
    options?: {
      cause?: unknown;
    }
  ) {
    super(message, { cause: options?.cause });
    this.name = "MastraToolValidationError";
  }
}

type ToolWithOptionalExecute = {
  execute?: unknown;
};

export function throwOnMastraToolValidationError<
  TTool extends ToolWithOptionalExecute,
>(tool: TTool, message: string): TTool {
  if (typeof tool.execute !== "function") {
    return tool;
  }

  const originalExecute = tool.execute as (...args: unknown[]) => unknown;

  (tool as { execute?: (...args: unknown[]) => unknown }).execute = async (
    ...args: unknown[]
  ) => {
    const output = await originalExecute(...args);

    if (isValidationError(output)) {
      throw new MastraToolValidationError(message, { cause: output });
    }

    return output;
  };

  return tool;
}
