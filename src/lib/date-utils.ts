import { formatInTimeZone } from "date-fns-tz";
import { ptBR } from "date-fns/locale";
import type { FormatOptions } from "date-fns";

export const BRAZIL_TIME_ZONE = "America/Sao_Paulo";

export function formatBrazilDate(
  date: Date | number,
  pattern: string,
  options?: Omit<FormatOptions, "locale">
): string {
  return formatInTimeZone(date, BRAZIL_TIME_ZONE, pattern, {
    ...options,
    locale: ptBR,
  });
}
