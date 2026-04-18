"use client";

import { useEffect, useMemo, useRef } from "react";
import { toZonedTime } from "date-fns-tz";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatBrazilDate, BRAZIL_TIME_ZONE } from "@/lib/date-utils";
import type { SerializedTransaction } from "@/lib/serializers/transaction";
import { cn, formatCurrency } from "@/lib/utils";

interface AccountTransactionsListProps {
  transactions: SerializedTransaction[];
  isInitialLoading: boolean;
  isFetchingNextPage: boolean;
  hasMore: boolean;
  onLoadMore: () => void;
  errorMessage?: string | null;
  emptyMessage?: string;
}

interface GroupedTransaction {
  type: "divider" | "transaction";
  date?: Date;
  transaction?: SerializedTransaction;
}

function DateDivider({ date }: { date: Date }) {
  const currentYear = toZonedTime(new Date(), BRAZIL_TIME_ZONE).getFullYear();
  const transactionYear = toZonedTime(date, BRAZIL_TIME_ZONE).getFullYear();
  const showYear = transactionYear !== currentYear;

  return (
    <div className="sticky top-0 z-10 border-b border-[#e5e7eb] bg-white py-2">
      <h3 className="text-sm font-medium text-[#6b7280]">
        {formatBrazilDate(date, getDividerPattern(showYear))}
      </h3>
    </div>
  );
}

function TransactionItem({
  transaction,
}: {
  transaction: SerializedTransaction;
}) {
  const date = new Date(transaction.dateTime);
  const formattedAmount = formatCurrency(transaction.amount ?? 0);
  const showOriginalValue =
    transaction.originalCurrency &&
    transaction.originalCurrency !== "BRL" &&
    typeof transaction.originalAmount === "number";
  const formattedOriginalAmount = showOriginalValue
    ? new Intl.NumberFormat("pt-BR", {
        style: "currency",
        currency: transaction.originalCurrency,
      }).format(transaction.originalAmount)
    : null;

  const formatPaymentType = (paymentType: string): string => {
    return paymentType
      .toLowerCase()
      .replace(/_/g, " ")
      .replace(/^\w/, letter => letter.toUpperCase());
  };

  return (
    <div className="flex items-start justify-between gap-3 border-b border-[#f3f4f6] py-4 transition-colors last:border-b-0 hover:bg-[#fafafa]">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <div
          className={cn(
            "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
            transaction.creditDebitType === "DEBITO"
              ? "bg-red-100 text-red-500"
              : "bg-green-100 text-green-500"
          )}
        >
          {transaction.creditDebitType === "DEBITO" ? (
            <ArrowDown className="h-5 w-5" />
          ) : (
            <ArrowUp className="h-5 w-5" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="break-words text-[15px] font-medium leading-6 text-[#111827]">
            {transaction.name}
          </p>
          <p className="mt-1 text-sm text-[#6b7280]">
            {formatBrazilDate(date, TIME_PATTERN)}
            {transaction.paymentType ? (
              <span className="ml-1">
                • {formatPaymentType(transaction.paymentType)}
              </span>
            ) : null}
          </p>
        </div>
      </div>
      <div
        className={cn(
          "shrink-0 text-right",
          transaction.creditDebitType === "DEBITO"
            ? "text-red-500"
            : "text-green-500"
        )}
      >
        <p className="text-[15px] font-medium leading-6">{formattedAmount}</p>
        {showOriginalValue ? (
          <p className="mt-1 text-xs text-muted-foreground">
            Orig: {formattedOriginalAmount}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function AccountTransactionsList({
  transactions,
  isInitialLoading,
  isFetchingNextPage,
  hasMore,
  onLoadMore,
  errorMessage,
  emptyMessage = "Nenhuma transação encontrada.",
}: AccountTransactionsListProps) {
  const loadMoreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = loadMoreRef.current;

    if (!node || !hasMore || isInitialLoading || isFetchingNextPage) {
      return;
    }

    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          onLoadMore();
        }
      },
      {
        rootMargin: "200px 0px",
      }
    );

    observer.observe(node);

    return () => observer.disconnect();
  }, [
    hasMore,
    isFetchingNextPage,
    isInitialLoading,
    onLoadMore,
    transactions.length,
  ]);

  const groupedItems = useMemo(() => {
    const items: GroupedTransaction[] = [];
    let lastDateString: string | null = null;

    transactions.forEach(transaction => {
      const date = new Date(transaction.dateTime);
      if (Number.isNaN(date.getTime())) {
        return;
      }

      const dateKey = formatBrazilDate(date, DATE_KEY_PATTERN);
      if (dateKey !== lastDateString) {
        lastDateString = dateKey;
        items.push({ type: "divider", date });
      }

      items.push({ type: "transaction", transaction });
    });

    return items;
  }, [transactions]);

  if (isInitialLoading) {
    return (
      <div className="space-y-4 rounded-xl border border-[#e5e7eb] bg-white p-4">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-24 w-full rounded-lg" />
        <Skeleton className="h-24 w-full rounded-lg" />
      </div>
    );
  }

  if (errorMessage && transactions.length === 0) {
    return (
      <div className="rounded-xl border border-[#e5e7eb] bg-white p-6">
        <p className="text-center text-muted-foreground">{errorMessage}</p>
      </div>
    );
  }

  if (transactions.length === 0) {
    return (
      <div className="rounded-xl border border-[#e5e7eb] bg-white p-6">
        <p className="text-center text-muted-foreground">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-[#e5e7eb] bg-white">
      <div className="px-4">
        {groupedItems.map(item =>
          item.type === "divider" ? (
            <DateDivider
              key={`divider-${item.date?.toISOString()}`}
              date={item.date!}
            />
          ) : (
            <TransactionItem
              key={`transaction-${item.transaction?.id}`}
              transaction={item.transaction!}
            />
          )
        )}
      </div>

      <div
        ref={loadMoreRef}
        className="flex flex-col items-center gap-3 border-t border-[#f3f4f6] p-4"
      >
        {errorMessage ? (
          <p className="text-sm text-muted-foreground">{errorMessage}</p>
        ) : null}

        {isFetchingNextPage ? (
          <p className="text-sm text-muted-foreground">
            Carregando mais transações...
          </p>
        ) : hasMore ? (
          <Button
            type="button"
            variant="outline"
            onClick={onLoadMore}
            className="rounded-md border-[#e9ecf2] px-5"
          >
            Carregar mais
          </Button>
        ) : null}
      </div>
    </div>
  );
}

const TIME_PATTERN = "HH:mm";
const DATE_KEY_PATTERN = "yyyy-MM-dd";
const DIVIDER_PATTERN_BASE = "EEEE, d 'de' MMMM";
const DIVIDER_YEAR_SUFFIX = " 'de' yyyy";

const getDividerPattern = (showYear: boolean): string =>
  `${DIVIDER_PATTERN_BASE}${showYear ? DIVIDER_YEAR_SUFFIX : ""}`;
