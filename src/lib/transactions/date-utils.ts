import {
  format,
  getWeek,
  startOfDay,
  endOfDay,
  subMonths,
  addMonths,
  startOfMonth,
} from "date-fns";
import { ptBR } from "date-fns/locale";
import { fromZonedTime, getTimezoneOffset, toZonedTime } from "date-fns-tz";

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
 * Get the start date of a custom month period for a given reference month
 * Regra de negócio:
 * - Se monthStartDay <= 14: período começa no mês de referência
 * - Se monthStartDay >= 15: período começa no mês anterior
 *
 * @param referenceDate Data de referência (mês que queremos o período)
 * @param monthStartDay Dia de início do mês (1-28)
 * @returns Data de início do período
 */
function createBrazilMidnightFromParts(
  year: number,
  month: number,
  day: number
): Date {
  const local = startOfDay(new Date(year, month, day));
  const offset = getTimezoneOffset(BRAZIL_TIMEZONE, local);
  return new Date(local.getTime() - offset);
}

function getPeriodStartForMonth(
  referenceDate: Date,
  monthStartDay: number
): Date {
  // referenceDate is expected to already represent the Brazil-local day (we call this
  // method from `getCustomMonthPeriods` after normalizing `referenceDate` to the
  // America/Sao_Paulo timezone), so using `getFullYear()`/`getMonth()` here remains
  // consistent with Brasília dates.
  const referenceYear = referenceDate.getFullYear();
  const referenceMonth = referenceDate.getMonth();

  if (monthStartDay <= 14) {
    // Período começa no mês de referência
    return createBrazilMidnightFromParts(
      referenceYear,
      referenceMonth,
      monthStartDay
    );
  } else {
    // Período começa no mês anterior
    const prevMonth = referenceMonth === 0 ? 11 : referenceMonth - 1;
    const prevYear = referenceMonth === 0 ? referenceYear - 1 : referenceYear;
    return createBrazilMidnightFromParts(prevYear, prevMonth, monthStartDay);
  }
}

/**
 * Get the start date of a custom month period that contains the given date
 * For example, if monthStartDay is 5, and date is Oct 10, returns Oct 5
 * If date is Oct 3, returns Sep 5 (previous month)
 */
export function getCustomMonthStart(date: Date, monthStartDay: number): Date {
  const year = date.getFullYear();
  const month = date.getMonth();

  // Primeiro, tentamos o período do mês atual
  const currentMonthStart = getPeriodStartForMonth(
    new Date(year, month, 1),
    monthStartDay
  );
  // Calcular fim diretamente sem recursão
  const nextStart = addMonths(currentMonthStart, 1);
  const currentMonthEnd = endOfDay(new Date(nextStart.getTime() - 1));

  // Se a data está dentro do período do mês atual, retornamos o início desse período
  if (date >= currentMonthStart && date <= currentMonthEnd) {
    return currentMonthStart;
  }

  // Caso contrário, pertence ao período anterior
  const prevMonth = month === 0 ? 11 : month - 1;
  const prevYear = month === 0 ? year - 1 : year;
  return getPeriodStartForMonth(
    new Date(prevYear, prevMonth, 1),
    monthStartDay
  );
}

/**
 * Get the end date of a custom month period based on monthStartDay
 * For example, if monthStartDay is 5, and date is Oct 10, returns Nov 4 23:59:59
 */
export function getCustomMonthEnd(date: Date, monthStartDay: number): Date {
  const start = getCustomMonthStart(date, monthStartDay);
  // Calcular o próximo período: adicionar um mês ao início
  const nextStart = addMonths(start, 1);
  // O fim é um segundo antes do início do próximo período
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
 *
 * Regra de negócio:
 * - Se monthStartDay <= 14: período do mês de referência começa nesse dia do mês de referência
 * - Se monthStartDay >= 15: período do mês de referência começa nesse dia do mês anterior
 * - O label sempre é o nome do mês de referência
 * - Apenas períodos que já começaram são incluídos (start <= today)
 * - Sempre retorna exatamente `months` períodos válidos, buscando mais para trás se necessário
 */
const BRAZIL_TIMEZONE = "America/Sao_Paulo";

function getBrazilianDayInfo() {
  const nowUtc = new Date();
  const nowInBrazil = toZonedTime(nowUtc, BRAZIL_TIMEZONE);
  const brazilStartOfDay = startOfDay(nowInBrazil);
  return {
    day: nowInBrazil.getDate(),
    brazilStartOfDay,
    brazilTodayUtc: fromZonedTime(brazilStartOfDay, BRAZIL_TIMEZONE),
  };
}

function toBrazilMidnight(date: Date): Date {
  const brazilTime = toZonedTime(date, BRAZIL_TIMEZONE);
  const brazilStartOfDay = startOfDay(brazilTime);
  return fromZonedTime(brazilStartOfDay, BRAZIL_TIMEZONE);
}

function getAnchorReferenceDate(
  todayReference: Date,
  dayOfMonth: number,
  monthStartDay: number
) {
  const shouldUseNextMonth = dayOfMonth >= monthStartDay;
  const candidate = shouldUseNextMonth
    ? addMonths(todayReference, 1)
    : todayReference;
  return startOfMonth(candidate);
}

export function getCustomMonthPeriods(
  months: number,
  monthStartDay: number
): Array<{ start: Date; end: Date; label: string; key: string }> {
  if (monthStartDay < 1 || monthStartDay > 28) {
    throw new Error("monthStartDay must be between 1 and 28");
  }
  const { day, brazilStartOfDay, brazilTodayUtc } = getBrazilianDayInfo();
  const anchorReference = getAnchorReferenceDate(
    brazilStartOfDay,
    day,
    monthStartDay
  );

  const periods: Array<{ start: Date; end: Date; label: string; key: string }> =
    [];

  let i = 0;
  while (periods.length < months) {
    const referenceDate = subMonths(anchorReference, i);
    const start = getPeriodStartForMonth(referenceDate, monthStartDay);
    const nextStartReference = addMonths(referenceDate, 1);
    const nextStart = getPeriodStartForMonth(nextStartReference, monthStartDay);

    const startBrazil = toBrazilMidnight(start);
    const nextStartBrazil = toBrazilMidnight(nextStart);
    const end = new Date(nextStartBrazil.getTime() - 1);

    if (startBrazil.getTime() <= brazilTodayUtc.getTime()) {
      const monthName = format(referenceDate, "MMMM", { locale: ptBR });
      const key = format(referenceDate, "yyyy-MM");
      periods.push({ start: startBrazil, end, label: monthName, key });
    }

    i += 1;
    // We sometimes need to walk past the requested `months` to find `months` valid periods
    // (especially when the current date falls before the custom start day), so the +12 acts
    // as a safety net to stop the loop if something goes wrong instead of looping forever.
    if (i > months + 12) {
      break;
    }
  }

  return periods.reverse();
}
