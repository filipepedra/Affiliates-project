import { formatInTimeZone, fromZonedTime, toZonedTime } from "date-fns-tz";

import type { WeeklySnapshotPeriod } from "./snapshot-types";

const BRAZIL_NOTIFICATIONS_TIME_ZONE = "America/Sao_Paulo" as const;
const WEEKLY_PERIOD_KIND = "calendar_week" as const;
const WEEKLY_WEEK_DEFINITION = "monday_to_sunday" as const;
const CANONICAL_WEEK_REF_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function assertValidDate(date: Date, context: string): void {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new Error(`${context} must be a valid Date`);
  }
}

function formatBrasiliaIso(date: Date): string {
  return formatInTimeZone(
    date,
    BRAZIL_NOTIFICATIONS_TIME_ZONE,
    "yyyy-MM-dd'T'HH:mm:ss.SSSXXX"
  );
}

function formatWeekRefFromUtcDate(date: Date): string {
  const year = String(date.getUTCFullYear()).padStart(4, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function formatWeekRefFromParts(parts: {
  year: number;
  month: number;
  day: number;
}): string {
  return `${String(parts.year).padStart(4, "0")}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

function parseCanonicalWeekRef(weekRef: string): Date {
  if (!CANONICAL_WEEK_REF_REGEX.test(weekRef)) {
    throw new Error("weekRef must match YYYY-MM-DD");
  }

  const [year, month, day] = weekRef.split("-").map(Number);
  const utcDate = new Date(Date.UTC(year, month - 1, day));

  const isValidCalendarDate =
    !Number.isNaN(utcDate.getTime()) &&
    utcDate.getUTCFullYear() === year &&
    utcDate.getUTCMonth() === month - 1 &&
    utcDate.getUTCDate() === day;

  if (!isValidCalendarDate) {
    throw new Error("weekRef must be a valid calendar date");
  }

  return utcDate;
}

function normalizeWeekRefToMonday(weekRefDateUtc: Date): {
  year: number;
  month: number;
  day: number;
} {
  const utcDay = weekRefDateUtc.getUTCDay();

  if (utcDay !== 0 && utcDay !== 1) {
    throw new Error("weekRef must be a Monday or Sunday");
  }

  if (utcDay === 1) {
    return {
      year: weekRefDateUtc.getUTCFullYear(),
      month: weekRefDateUtc.getUTCMonth() + 1,
      day: weekRefDateUtc.getUTCDate(),
    };
  }

  const mondayUtcDate = new Date(
    Date.UTC(
      weekRefDateUtc.getUTCFullYear(),
      weekRefDateUtc.getUTCMonth(),
      weekRefDateUtc.getUTCDate() - 6
    )
  );

  return {
    year: mondayUtcDate.getUTCFullYear(),
    month: mondayUtcDate.getUTCMonth() + 1,
    day: mondayUtcDate.getUTCDate(),
  };
}

function buildWeeklyPeriodFromWeekRefParts(parts: {
  year: number;
  month: number;
  day: number;
}): WeeklySnapshotPeriod {
  const startLocal = new Date(
    parts.year,
    parts.month - 1,
    parts.day,
    0,
    0,
    0,
    0
  );
  const endLocal = new Date(
    parts.year,
    parts.month - 1,
    parts.day + 6,
    23,
    59,
    59,
    999
  );

  const startInstant = fromZonedTime(
    startLocal,
    BRAZIL_NOTIFICATIONS_TIME_ZONE
  );
  const endInstant = fromZonedTime(endLocal, BRAZIL_NOTIFICATIONS_TIME_ZONE);

  return {
    kind: WEEKLY_PERIOD_KIND,
    weekDefinition: WEEKLY_WEEK_DEFINITION,
    timezone: BRAZIL_NOTIFICATIONS_TIME_ZONE,
    weekRef: formatWeekRefFromParts(parts),
    startAt: formatBrasiliaIso(startInstant),
    endAt: formatBrasiliaIso(endInstant),
  };
}

export function getWeeklyPeriodFromWeekRef(
  weekRef: string
): WeeklySnapshotPeriod {
  return buildWeeklyPeriodFromWeekRefParts(
    normalizeWeekRefToMonday(parseCanonicalWeekRef(weekRef))
  );
}

export function shiftWeekRef(weekRef: string, weeksDelta: number): string {
  if (!Number.isInteger(weeksDelta)) {
    throw new Error("weeksDelta must be an integer");
  }

  const { year, month, day } = normalizeWeekRefToMonday(
    parseCanonicalWeekRef(weekRef)
  );
  const shiftedUtcDate = new Date(
    Date.UTC(year, month - 1, day + weeksDelta * 7)
  );
  const shiftedTime = shiftedUtcDate.getTime();

  if (Number.isNaN(shiftedTime)) {
    throw new RangeError("weeksDelta results in an invalid shifted weekRef");
  }

  return formatWeekRefFromUtcDate(shiftedUtcDate);
}

export function getLastCompleteWeeklyPeriod(
  referenceInstant: Date
): WeeklySnapshotPeriod {
  assertValidDate(referenceInstant, "referenceInstant");

  const referenceLocal = toZonedTime(
    referenceInstant,
    BRAZIL_NOTIFICATIONS_TIME_ZONE
  );
  const daysSinceMonday = (referenceLocal.getDay() + 6) % 7;
  const currentWeekStartLocal = new Date(
    referenceLocal.getFullYear(),
    referenceLocal.getMonth(),
    referenceLocal.getDate() - daysSinceMonday,
    0,
    0,
    0,
    0
  );
  const lastCompleteWeekStartLocal = new Date(currentWeekStartLocal);

  lastCompleteWeekStartLocal.setDate(lastCompleteWeekStartLocal.getDate() - 7);

  // Local getters here intentionally read the Brazil wall-clock fields after `toZonedTime`.
  return getWeeklyPeriodFromWeekRef(
    formatWeekRefFromParts({
      year: lastCompleteWeekStartLocal.getFullYear(),
      month: lastCompleteWeekStartLocal.getMonth() + 1,
      day: lastCompleteWeekStartLocal.getDate(),
    })
  );
}
