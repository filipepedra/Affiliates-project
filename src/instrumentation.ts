import * as Sentry from "@sentry/nextjs";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (process.env.NODE_ENV === "development") {
      const originalEmitWarning = process.emitWarning.bind(process);
      process.emitWarning = ((warning: string | Error, ...args: unknown[]) => {
        const code =
          typeof warning === "object" && warning !== null
            ? (warning as { code?: string }).code
            : (args[1] as { code?: string } | undefined)?.code;

        if (code === "DEP0169") {
          return;
        }

        return originalEmitWarning(warning as string | Error, ...(args as []));
      }) as typeof process.emitWarning;
    }

    await import("../sentry.server.config");
  }

  if (process.env.NEXT_RUNTIME === "edge") {
    await import("../sentry.edge.config");
  }
}

export const onRequestError = Sentry.captureRequestError;
