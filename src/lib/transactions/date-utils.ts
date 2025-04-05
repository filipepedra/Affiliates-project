import { format, getWeek } from "date-fns";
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
