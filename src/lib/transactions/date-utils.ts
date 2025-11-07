import { format, getWeek, startOfDay, endOfDay, subMonths, addMonths } from "date-fns";
import { ptBR } from "date-fns/locale";

export const formatDate = (date: Date): string => {
  return format(date, "yyyy-MM-dd");
};

export const getWeekNumber = (date: Date): string => {
  const week = getWeek(date, { locale: ptBR });
  return format(date, `yyyy-'W'${week.toString().padStart(2, "0")}`);
};

export const getMonthKey = (date: Date): string => {
  return format(date, "yyyy-MM");
};

export const getQuarterKey = (date: Date): string => {
  return format(date, "yyyy-'Q'q");
};

export const formatDateForDisplay = (date: Date): string => {
  return format(date, "dd/MM/yyyy", { locale: ptBR });
};

/**
 * Get the start date of a custom month period based on monthStartDay
 * For example, if monthStartDay is 5, and date is Oct 10, returns Oct 5
 * If date is Oct 3, returns Sep 5 (previous month)
 */
export function getCustomMonthStart(date: Date, monthStartDay: number): Date {
  const year = date.getFullYear();
  const month = date.getMonth();
  const day = date.getDate();

  if (day < monthStartDay) {
    // Belongs to previous month's period
    const prevMonth = month === 0 ? 11 : month - 1;
    const prevYear = month === 0 ? year - 1 : year;
    return startOfDay(new Date(prevYear, prevMonth, monthStartDay));
  } else {
    // Belongs to current month's period
    return startOfDay(new Date(year, month, monthStartDay));
  }
}

/**
 * Get the end date of a custom month period based on monthStartDay
 * For example, if monthStartDay is 5, and date is Oct 10, returns Nov 4 23:59:59
 */
export function getCustomMonthEnd(date: Date, monthStartDay: number): Date {
  const start = getCustomMonthStart(date, monthStartDay);
  const nextStart = addMonths(start, 1);
  return endOfDay(new Date(nextStart.getTime() - 1));
}

/**
 * Get a month key string for a custom month period
 * Returns format like "2024-10" for the calendar month that contains the start day
 */
export function getCustomMonthKey(date: Date, monthStartDay: number): string {
  const customStart = getCustomMonthStart(date, monthStartDay);
  return format(customStart, "yyyy-MM");
}

/**
 * Check if a date falls within a custom month period
 */
export function isInCustomMonth(
  date: Date,
  targetMonth: Date,
  monthStartDay: number
): boolean {
  const dateCustomStart = getCustomMonthStart(date, monthStartDay);
  const targetCustomStart = getCustomMonthStart(targetMonth, monthStartDay);
  return dateCustomStart.getTime() === targetCustomStart.getTime();
}

/**
 * Get custom month periods for the last X months
 * Returns array of { start: Date, end: Date, label: string, key: string }
 */
export function getCustomMonthPeriods(
  months: number,
  monthStartDay: number
): Array<{ start: Date; end: Date; label: string; key: string }> {
  const today = new Date();
  const periods: Array<{ start: Date; end: Date; label: string; key: string }> = [];

  for (let i = 0; i < months; i++) {
    const referenceDate = subMonths(today, i);
    const start = getCustomMonthStart(referenceDate, monthStartDay);
    const end = getCustomMonthEnd(referenceDate, monthStartDay);
    const key = getCustomMonthKey(referenceDate, monthStartDay);
    
    // Format label based on the calendar month of the start date
    const monthName = format(start, "MMMM", { locale: ptBR });
    periods.push({ start, end, label: monthName, key });
  }

  return periods.reverse();
}
