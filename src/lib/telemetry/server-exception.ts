import * as Sentry from "@sentry/nextjs";
import {
  capturePostHogException,
  resolveServerExceptionDistinctId,
  type ServerExceptionContext,
} from "@/lib/posthog";

function compactRecord<T>(
  record: Record<string, T | undefined>
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(record).filter(([, value]) => value !== undefined)
  ) as Record<string, T>;
}

export async function captureServerException(
  error: unknown,
  context: ServerExceptionContext
) {
  const distinctId = resolveServerExceptionDistinctId(context);

  Sentry.captureException(error, {
    level: context.sentry?.level,
    tags: compactRecord({
      feature: context.feature,
      source: context.source,
      route: context.route,
      function_name: context.functionName,
      ...context.sentry?.tags,
    }),
    extra: compactRecord({
      distinctId,
      userId: context.userId,
      jobId: context.jobId,
      syncRunId: context.syncRunId,
      ...context.sentry?.extra,
    }),
  });

  await capturePostHogException(error, {
    ...context,
    distinctId,
  });
}
