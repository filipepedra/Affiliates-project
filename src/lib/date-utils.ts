import { formatInTimeZone } from "date-fns-tz";
import { ptBR } from "date-fns/locale";
import type { FormatOptions } from "date-fns";

export const BRAZIL_TIME_ZONE = "America/Sao_Paulo";

/**
 * Format a Date/number in Brazil time (America/Sao_Paulo) using pt-BR locale.
 *
 * This helper always uses the Brazil timezone and pt-BR locale so callers
 * cannot accidentally override those settings. Use it when rendering
 * transaction timestamps or dividers for `/financas` views.
 */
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
