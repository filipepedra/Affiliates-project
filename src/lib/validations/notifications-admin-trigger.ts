import { z } from "zod";
import { formatInTimeZone } from "date-fns-tz";
import { getWeeklyPeriodFromWeekRef } from "@/lib/notifications/weekly-snapshot";

const BRAZIL_TIME_ZONE = "America/Sao_Paulo" as const;
const INVALID_USER_ID_MESSAGE = "userId is required";
const INVALID_MODE_MESSAGE = "mode must be either dry_run or live";
const INVALID_WEEK_REF_MESSAGE =
  "weekRef must be a canonical week reference (YYYY-MM-DD, Monday or Sunday)";
const INVALID_EXPLICIT_PERIOD_MESSAGE =
  "explicitPeriod.startAt and explicitPeriod.endAt must be valid ISO datetimes";
const INVALID_EXPLICIT_PERIOD_WEEK_REF_MESSAGE =
  "explicitPeriod.startAt must resolve to a Monday or Sunday in America/Sao_Paulo";
const INVALID_SELECTOR_MESSAGE =
  "Exactly one selector is required: weekRef or explicitPeriod";
const INVALID_MAX_NOTIFICATIONS_MESSAGE = "maxNotifications must be 1";
const INVALID_PERIOD_RANGE_MESSAGE =
  "explicitPeriod.startAt must be earlier than explicitPeriod.endAt";

const explicitPeriodSchema = z.object({
  startAt: z.string({
    required_error: INVALID_EXPLICIT_PERIOD_MESSAGE,
    invalid_type_error: INVALID_EXPLICIT_PERIOD_MESSAGE,
  }),
  endAt: z.string({
    required_error: INVALID_EXPLICIT_PERIOD_MESSAGE,
    invalid_type_error: INVALID_EXPLICIT_PERIOD_MESSAGE,
  }),
  weekDefinition: z
    .enum(["monday_to_sunday", "sunday_to_saturday"])
    .optional(),
});

export const manualWeeklyDigestTriggerRequestSchema = z
  .object({
    userId: z
      .string({
        required_error: INVALID_USER_ID_MESSAGE,
        invalid_type_error: INVALID_USER_ID_MESSAGE,
      })
      .trim()
      .min(1, INVALID_USER_ID_MESSAGE),
    mode: z.enum(["dry_run", "live"], {
      required_error: INVALID_MODE_MESSAGE,
      invalid_type_error: INVALID_MODE_MESSAGE,
    }),
    weekRef: z.string().optional(),
    explicitPeriod: explicitPeriodSchema.optional(),
    maxNotifications: z
      .number({
        invalid_type_error: INVALID_MAX_NOTIFICATIONS_MESSAGE,
      })
      .int(INVALID_MAX_NOTIFICATIONS_MESSAGE)
      .optional()
      .default(1),
  })
  .superRefine((data, ctx) => {
    const hasWeekRef = typeof data.weekRef === "string";
    const hasExplicitPeriod = data.explicitPeriod !== undefined;

    if (hasWeekRef === hasExplicitPeriod) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: INVALID_SELECTOR_MESSAGE,
        path: ["weekRef"],
      });
      return;
    }

    if (data.maxNotifications !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: INVALID_MAX_NOTIFICATIONS_MESSAGE,
        path: ["maxNotifications"],
      });
    }

    if (hasWeekRef) {
      try {
        getWeeklyPeriodFromWeekRef(data.weekRef!);
      } catch {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: INVALID_WEEK_REF_MESSAGE,
          path: ["weekRef"],
        });
      }

      return;
    }

    const startAt = new Date(data.explicitPeriod!.startAt);
    const endAt = new Date(data.explicitPeriod!.endAt);

    if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: INVALID_EXPLICIT_PERIOD_MESSAGE,
        path: ["explicitPeriod"],
      });
      return;
    }

    const explicitPeriodWeekRef = formatInTimeZone(
      startAt,
      BRAZIL_TIME_ZONE,
      "yyyy-MM-dd"
    );
    try {
      getWeeklyPeriodFromWeekRef(explicitPeriodWeekRef);
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: INVALID_EXPLICIT_PERIOD_WEEK_REF_MESSAGE,
        path: ["explicitPeriod", "startAt"],
      });
      return;
    }

    if (startAt.getTime() >= endAt.getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: INVALID_PERIOD_RANGE_MESSAGE,
        path: ["explicitPeriod"],
      });
    }
  });

export type ManualWeeklyDigestTriggerRequest = z.infer<
  typeof manualWeeklyDigestTriggerRequestSchema
>;
