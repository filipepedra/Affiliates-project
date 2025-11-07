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
 * Get the start date of a custom month period for a given reference month
 * Regra de negócio:
 * - Se monthStartDay <= 14: período começa no mês de referência
 * - Se monthStartDay >= 15: período começa no mês anterior
 * 
 * @param referenceDate Data de referência (mês que queremos o período)
 * @param monthStartDay Dia de início do mês (1-28)
 * @returns Data de início do período
 */
function getPeriodStartForMonth(
  referenceDate: Date,
  monthStartDay: number
): Date {
  const referenceYear = referenceDate.getFullYear();
  const referenceMonth = referenceDate.getMonth();

  if (monthStartDay <= 14) {
    // Período começa no mês de referência
    return startOfDay(new Date(referenceYear, referenceMonth, monthStartDay));
  } else {
    // Período começa no mês anterior
    const prevMonth = referenceMonth === 0 ? 11 : referenceMonth - 1;
    const prevYear = referenceMonth === 0 ? referenceYear - 1 : referenceYear;
    return startOfDay(new Date(prevYear, prevMonth, monthStartDay));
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
  return getPeriodStartForMonth(new Date(prevYear, prevMonth, 1), monthStartDay);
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
export function getCustomMonthPeriods(
  months: number,
  monthStartDay: number
): Array<{ start: Date; end: Date; label: string; key: string }> {
  const today = startOfDay(new Date());
  const periods: Array<{ start: Date; end: Date; label: string; key: string }> = [];
  
  // Buscar períodos começando do mês atual e indo para trás
  // Continuar até termos `months` períodos válidos
  let i = 0;
  while (periods.length < months) {
    const referenceDate = subMonths(today, i);
    
    // Calcular início do período baseado na regra de negócio
    const start = getPeriodStartForMonth(referenceDate, monthStartDay);
    
    // Só incluir períodos que já começaram
    if (start <= today) {
      // Calcular fim do período (um mês depois do início)
      const nextStart = addMonths(start, 1);
      const end = endOfDay(new Date(nextStart.getTime() - 1));
      
      // Label sempre é o nome do mês de referência, não o mês onde começa
      const monthName = format(referenceDate, "MMMM", { locale: ptBR });
      const key = format(referenceDate, "yyyy-MM");
      
      console.log(`[getCustomMonthPeriods] Incluindo período:`, {
        label: monthName,
        start: format(start, "dd/MM/yyyy"),
        end: format(end, "dd/MM/yyyy"),
        key,
        monthStartDay,
      });
      
      periods.push({ start, end, label: monthName, key });
    } else {
      console.log(`[getCustomMonthPeriods] Pulando período (não começou):`, {
        label: format(referenceDate, "MMMM", { locale: ptBR }),
        start: format(start, "dd/MM/yyyy"),
        today: format(today, "dd/MM/yyyy"),
      });
    }
    
    i++;
    
    // Limite de segurança para evitar loop infinito (buscar no máximo 12 meses para trás)
    if (i > 12) {
      break;
    }
  }

  console.log(`[getCustomMonthPeriods] Total de períodos retornados: ${periods.length}`);
  return periods.reverse();
}
