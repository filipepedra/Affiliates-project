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

type SafeMastraValidationCause = {
  code?: string;
  message?: string;
};

function getSafeMastraValidationCause(output: unknown) {
  if (!output || typeof output !== "object") {
    return undefined;
  }

  const record = output as { code?: unknown; message?: unknown };
  const cause: SafeMastraValidationCause = {};

  if (typeof record.code === "string") {
    cause.code = record.code;
  }

  if (typeof record.message === "string") {
    cause.message = record.message;
  }

  return Object.keys(cause).length > 0 ? cause : undefined;
}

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
      throw new MastraToolValidationError(message, {
        cause: getSafeMastraValidationCause(output),
      });
    }

    return output;
  };

  return tool;
}
