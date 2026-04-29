import * as Sentry from "@sentry/nextjs";
import { parsePositiveIntEnv } from "@/lib/env-utils";
import type {
  NotificationPayload,
  NotificationRunInput,
  NotificationSnapshot,
} from "../contracts";
import type { NotificationPayloadRendererPort } from "../ports";
import type { InsightCandidate } from "../contracts";
import {
  composeSingleNotificationPayload,
  type NotificationComposerCaptureException,
  type NotificationComposerLogger,
  type NotificationComposerModelInvoker,
  type NotificationComposerStyleProfile,
} from "./compose-single-notification-payload";
import {
  fetchMonthlyExpenseBaseline,
  type HistoricalExpenseBaseline,
} from "./fetch-monthly-expense-baseline";

const DEFAULT_COMPOSER_TIMEOUT_MS = 15000;

type ComposeNotificationPayloadsParams = {
  input: NotificationRunInput;
  snapshot: NotificationSnapshot;
  selectedCandidates: InsightCandidate[];
};

export type NotificationComposerDeps = {
  invokeModel?: NotificationComposerModelInvoker;
  captureException?: NotificationComposerCaptureException;
  logger?: NotificationComposerLogger;
  styleProfile?: NotificationComposerStyleProfile;
};

function buildTimeoutError(timeoutMs: number): Error {
  const error = new Error(
    `Notification composer exceeded timeout of ${timeoutMs}ms`
  );
  error.name = "NotificationComposerTimeoutError";
  return error;
}

async function defaultInvokeModel(params: {
  prompt: string;
  schema: unknown;
  timeoutMs: number;
}): Promise<string> {
  const { generateGeminiText } = await import("@/lib/ai/gemini-client");
  const modelPromise = generateGeminiText(params.prompt, {
    schema: params.schema,
    temperature: 0,
    maxOutputTokens: 512,
  });

  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(buildTimeoutError(params.timeoutMs));
    }, params.timeoutMs);
  });

  try {
    return await Promise.race([modelPromise, timeoutPromise]);
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
  }
}

function defaultCaptureException(
  error: unknown,
  context: Record<string, unknown>
): void {
  Sentry.captureException(error, context);
}

const defaultLogger: NotificationComposerLogger = {
  info: console.info.bind(console),
  warn: console.warn.bind(console),
  error: console.error.bind(console),
};

export async function composeNotificationPayloads(
  params: ComposeNotificationPayloadsParams,
  deps: NotificationComposerDeps = {}
): Promise<NotificationPayload[]> {
  const logger = deps.logger ?? defaultLogger;
  const invokeModel = deps.invokeModel ?? defaultInvokeModel;
  const captureException = deps.captureException ?? defaultCaptureException;
  const timeoutMs = parsePositiveIntEnv(
    process.env.NOTIFICATIONS_COMPOSER_TIMEOUT_MS,
    DEFAULT_COMPOSER_TIMEOUT_MS
  );
  const styleProfile = deps.styleProfile ?? "default";
  const payloads: NotificationPayload[] = [];

  // Hoist the monthly baseline fetch so it runs once per (userId, period)
  // regardless of how many weekly_digest candidates there are, avoiding N+1 queries.
  let weeklyCaseBaseline: HistoricalExpenseBaseline | null | undefined;
  if (styleProfile === "weekly_analysis_followup") {
    try {
      weeklyCaseBaseline = await fetchMonthlyExpenseBaseline(
        params.input.userId,
        new Date(params.input.period.startAt)
      );
    } catch (err) {
      logger.warn(
        "Failed to fetch monthly expense baseline; falling back to cold-start",
        { userId: params.input.userId, err }
      );
      weeklyCaseBaseline = null;
    }
  }

  logger.info("Notification composer start", {
    candidateCount: params.selectedCandidates.length,
  });

  for (const candidate of params.selectedCandidates) {
    if (!candidate.eligible) {
      logger.info("Notification composer skipped ineligible candidate", {
        candidateId: candidate.id,
      });
      continue;
    }

    const result = await composeSingleNotificationPayload({
      input: params.input,
      snapshot: params.snapshot,
      candidate,
      candidateCount: params.selectedCandidates.length,
      timeoutMs,
      invokeModel,
      captureException,
      styleProfile,
      weeklyCaseBaseline,
    });

    if (result.usedFallback && result.fallbackReason) {
      logger.warn("Notification composer used fallback", {
        candidateId: candidate.id,
        fallbackReason: result.fallbackReason,
      });
    }

    payloads.push(result.payload);
  }

  logger.info("Notification composer finish", {
    candidateCount: params.selectedCandidates.length,
    payloadCount: payloads.length,
  });

  return payloads;
}

export function createNotificationPayloadRenderer(
  deps: NotificationComposerDeps = {}
): NotificationPayloadRendererPort {
  return {
    renderPayloads(params) {
      return composeNotificationPayloads(params, deps);
    },
  };
}

export const defaultNotificationPayloadRenderer =
  createNotificationPayloadRenderer();
