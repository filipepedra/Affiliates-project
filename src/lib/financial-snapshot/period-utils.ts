import { SnapshotGranularity } from "@prisma/client";
import { fromZonedTime, toZonedTime } from "date-fns-tz";

export const SNAPSHOT_TIME_ZONE = "America/Sao_Paulo";

export interface SnapshotPeriod {
  granularity: SnapshotGranularity;
  periodKey: string;
  periodStart: Date;
  periodEnd: Date;
}

export const SNAPSHOT_RETENTION_COUNTS: Record<SnapshotGranularity, number> = {
  DAY: 30,
  WEEK: 12,
  MONTH: 12,
  YEAR: 4,
};

const pad2 = (value: number) => String(value).padStart(2, "0");

function localDateParts(date: Date) {
  const local = toZonedTime(date, SNAPSHOT_TIME_ZONE);
  return {
    year: local.getFullYear(),
    month: local.getMonth() + 1,
    day: local.getDate(),
  };
}

function utcForSaoPauloLocal(year: number, month: number, day: number): Date {
  return fromZonedTime(
    `${year}-${pad2(month)}-${pad2(day)}T00:00:00.000`,
    SNAPSHOT_TIME_ZONE
  );
}

function addLocalDays(
  parts: { year: number; month: number; day: number },
  days: number
) {
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  date.setUTCDate(date.getUTCDate() + days);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

function startOfIsoWeekParts(parts: {
  year: number;
  month: number;
  day: number;
}) {
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  const dayOfWeek = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() - dayOfWeek + 1);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

function getIsoWeekYearAndNumber(parts: {
  year: number;
  month: number;
  day: number;
}) {
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  const dayOfWeek = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayOfWeek);
  const weekYear = date.getUTCFullYear();
  const yearStart = new Date(Date.UTC(weekYear, 0, 1));
  const week = Math.ceil(
    ((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7
  );
  return { weekYear, week };
}

function parseWeekKey(periodKey: string) {
  const match = /^(\d{4})-W(\d{2})$/.exec(periodKey);
  if (!match) throw new Error(`Invalid week period key: ${periodKey}`);
  const year = Number(match[1]);
  const week = Number(match[2]);
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4DayOfWeek = jan4.getUTCDay() || 7;
  jan4.setUTCDate(jan4.getUTCDate() - jan4DayOfWeek + 1 + (week - 1) * 7);
  return {
    year: jan4.getUTCFullYear(),
    month: jan4.getUTCMonth() + 1,
    day: jan4.getUTCDate(),
  };
}

export function getPeriodKey(
  granularity: SnapshotGranularity,
  date: Date = new Date()
): string {
  const parts = localDateParts(date);
  if (granularity === "DAY") {
    return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
  }
  if (granularity === "MONTH") {
    return `${parts.year}-${pad2(parts.month)}`;
  }
  if (granularity === "YEAR") {
    return `${parts.year}`;
  }
  const { weekYear, week } = getIsoWeekYearAndNumber(parts);
  return `${weekYear}-W${pad2(week)}`;
}

export function resolveSnapshotPeriod(
  granularity: SnapshotGranularity,
  periodKey: string
): SnapshotPeriod {
  if (granularity === "DAY") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(periodKey)) {
      throw new Error(`Invalid DAY period key: ${periodKey}`);
    }
    const [year, month, day] = periodKey.split("-").map(Number);
    if (
      year < 2000 ||
      year > 2200 ||
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > 31
    ) {
      throw new Error(`Invalid DAY period key: ${periodKey}`);
    }
    const endParts = addLocalDays({ year, month, day }, 1);
    return {
      granularity,
      periodKey,
      periodStart: utcForSaoPauloLocal(year, month, day),
      periodEnd: utcForSaoPauloLocal(
        endParts.year,
        endParts.month,
        endParts.day
      ),
    };
  }

  if (granularity === "WEEK") {
    const startParts = parseWeekKey(periodKey);
    const endParts = addLocalDays(startParts, 7);
    return {
      granularity,
      periodKey,
      periodStart: utcForSaoPauloLocal(
        startParts.year,
        startParts.month,
        startParts.day
      ),
      periodEnd: utcForSaoPauloLocal(
        endParts.year,
        endParts.month,
        endParts.day
      ),
    };
  }

  if (granularity === "MONTH") {
    if (!/^\d{4}-\d{2}$/.test(periodKey)) {
      throw new Error(`Invalid MONTH period key: ${periodKey}`);
    }
    const [year, month] = periodKey.split("-").map(Number);
    if (year < 2000 || year > 2200 || month < 1 || month > 12) {
      throw new Error(`Invalid MONTH period key: ${periodKey}`);
    }
    const endYear = month === 12 ? year + 1 : year;
    const endMonth = month === 12 ? 1 : month + 1;
    return {
      granularity,
      periodKey,
      periodStart: utcForSaoPauloLocal(year, month, 1),
      periodEnd: utcForSaoPauloLocal(endYear, endMonth, 1),
    };
  }

  if (!/^\d{4}$/.test(periodKey)) {
    throw new Error(`Invalid YEAR period key: ${periodKey}`);
  }
  const year = Number(periodKey);
  if (year < 2000 || year > 2200) {
    throw new Error(`Invalid YEAR period key: ${periodKey}`);
  }
  return {
    granularity,
    periodKey,
    periodStart: utcForSaoPauloLocal(year, 1, 1),
    periodEnd: utcForSaoPauloLocal(year + 1, 1, 1),
  };
}

export function getPeriodForDate(
  granularity: SnapshotGranularity,
  date: Date = new Date()
): SnapshotPeriod {
  return resolveSnapshotPeriod(granularity, getPeriodKey(granularity, date));
}

export function getPreviousPeriodKey(
  granularity: SnapshotGranularity,
  periodKey: string
): string {
  const period = resolveSnapshotPeriod(granularity, periodKey);
  return getPeriodKey(granularity, new Date(period.periodStart.getTime() - 1));
}

export function getPreviousPeriodKeys(
  granularity: SnapshotGranularity,
  periodKey: string,
  count: number
): string[] {
  const keys: string[] = [];
  let cursor = periodKey;
  for (let index = 0; index < count; index += 1) {
    cursor = getPreviousPeriodKey(granularity, cursor);
    keys.push(cursor);
  }
  return keys;
}

export function listRetentionPeriods(
  granularity: SnapshotGranularity,
  now: Date = new Date()
): SnapshotPeriod[] {
  const periods: SnapshotPeriod[] = [];
  let periodKey = getPeriodKey(granularity, now);
  const total = SNAPSHOT_RETENTION_COUNTS[granularity];

  for (let index = 0; index < total; index += 1) {
    periods.push(resolveSnapshotPeriod(granularity, periodKey));
    periodKey = getPreviousPeriodKey(granularity, periodKey);
  }

  return periods;
}

export function listAllRetentionPeriods(now: Date = new Date()) {
  return [
    ...listRetentionPeriods("DAY", now),
    ...listRetentionPeriods("WEEK", now),
    ...listRetentionPeriods("MONTH", now),
    ...listRetentionPeriods("YEAR", now),
  ];
}

export function getCurrentIsoWeekStart(date: Date = new Date()) {
  const parts = startOfIsoWeekParts(localDateParts(date));
  return utcForSaoPauloLocal(parts.year, parts.month, parts.day);
}
