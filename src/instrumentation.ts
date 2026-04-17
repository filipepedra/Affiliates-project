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

type RequestErrorArgs = Parameters<typeof Sentry.captureRequestError>;

function resolveRequestErrorSource(
  request: RequestErrorArgs[1],
  errorContext: RequestErrorArgs[2]
) {
  const routePath = errorContext.routePath || request.path;

  if (routePath.startsWith("/api/")) {
    return "api-route" as const;
  }

  if (errorContext.routeType === "action") {
    return "server-action" as const;
  }

  return "server-component" as const;
}

export async function onRequestError(...args: RequestErrorArgs) {
  const [error, request, errorContext] = args;

  Sentry.captureRequestError(...args);

  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }

  const { capturePostHogException } = await import("./lib/posthog");

  await capturePostHogException(error, {
    source: resolveRequestErrorSource(request, errorContext),
    feature: "next-request-runtime",
    route: errorContext.routePath || request.path,
    functionName: errorContext.routeType,
    sentry: {
      tags: {
        router_kind: errorContext.routerKind,
        route_type: errorContext.routeType,
      },
      extra: {
        method: request.method,
      },
    },
  });
}
