import { Links } from "@/open-finance/api";
import { type ClassValue, clsx } from "clsx";
import { format, subMonths, startOfMonth, endOfMonth } from "date-fns";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCurrency(amount: number) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(amount);
}

/**
 * Retorna o primeiro dia do último mês completo.
 * Por exemplo, se hoje é 8 de setembro, retorna 1º de agosto.
 * Se hoje é 15 de janeiro, retorna 1º de dezembro do ano anterior.
 */
export function getLastCompleteMonthStart(): Date {
  const today = new Date();
  const lastMonth = subMonths(today, 1);
  return startOfMonth(lastMonth);
}

/**
 * Retorna o último dia do último mês completo.
 * Por exemplo, se hoje é 8 de setembro, retorna 31 de agosto.
 * Se hoje é 15 de janeiro, retorna 31 de dezembro do ano anterior.
 */
export function getLastCompleteMonthEnd(): Date {
  const today = new Date();
  const lastMonth = subMonths(today, 1);
  return endOfMonth(lastMonth);
}

export function getLastMonthWithData(data: { total: number }[]): number {
  // Guard against empty array to ensure robustness
  if (data.length === 0) {
    return 0;
  }

  // Find the last month (from right to left) that has a non-zero total
  for (let i = data.length - 1; i >= 0; i--) {
    if (data[i].total !== 0) {
      return i;
    }
  }

  // If no month has data, return the current month (last index)
  return data.length - 1;
}

export const sync1year = async <T>(
  accountId: string,
  syncFn: (
    accountId: string,
    params?: {
      fromBookingDate?: string; // Data inicial para filtrar transações (formato YYYY-MM-DD).
      toBookingDate?: string; // Data final para filtrar transações (formato YYYY-MM-DD).
      page?: number; //número da página de resultados (quando a paginação é baseada em páginas).
      pageSize?: number; //quantidade máxima de registros por página (geralmente até 50).
      paginationKey?: string;
      next?: string;
    }
  ) => Promise<{ transactions: T[]; links: Links }>,
  logCategory: "credit card" | "account"
) => {
  const now = new Date();
  const oneYearAgo = subMonths(now, 12);

  const fromBookingDate = format(oneYearAgo, "yyyy-MM-dd");
  const toBookingDate = format(now, "yyyy-MM-dd");

  console.log(
    `🔄 Starting chunk ${fromBookingDate} to ${toBookingDate} for ${logCategory} ${accountId}`
  );

  let page = 1;
  let next: string | undefined = undefined;
  let totalTransactions = 0;

  do {
    console.log(
      `📄 Processing page ${page} for chunk ${fromBookingDate} to ${toBookingDate} (${logCategory} ${accountId})`
    );
    const response = await syncFn(accountId, {
      fromBookingDate,
      toBookingDate,
      page,
      pageSize: 100,
      next,
    });

    totalTransactions += response.transactions.length;

    console.log(
      `✅ Processed ${response.transactions.length} transactions on page ${page} for chunk ${fromBookingDate} to ${toBookingDate} (${logCategory} ${accountId})`
    );

    next = response.links?.next; // paginationKey should be here;
    page++;
  } while (next);

  console.log(
    `✅ Completed chunk ${fromBookingDate} to ${toBookingDate} for ${logCategory} ${accountId}. Total transactions: ${totalTransactions}`
  );

  console.log(`✅ Completed 1-year sync for ${logCategory} ${accountId}`);
};
