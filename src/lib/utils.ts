import { Links } from "@/open-finance/api";
import { type ClassValue, clsx } from "clsx";
import { format, subMonths } from "date-fns";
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
      page: 1,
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
