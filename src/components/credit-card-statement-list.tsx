"use client";

import { useEffect, useMemo, useRef } from "react";
import { toZonedTime } from "date-fns-tz";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SerializedTransaction } from "@/lib/serializers/transaction";
import { formatCurrency } from "@/lib/utils";
import { BRAZIL_TIME_ZONE, formatBrazilDate } from "@/lib/date-utils";

interface CreditCardStatementListProps {
  transactions: SerializedTransaction[];
  hasMore: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => Promise<unknown>;
  errorMessage?: string | null;
}

type GroupedTransaction =
  | { type: "divider"; date: Date }
  | { type: "transaction"; transaction: SerializedTransaction };

function CreditCardStatementItem({
  transaction,
}: {
  transaction: SerializedTransaction;
}) {
  const date = new Date(transaction.dateTime);
  const formattedAmount = formatCurrency(transaction.amount ?? 0);
  const metadataParts = [
    transaction.installment?.label,
    transaction.paymentType ? formatPaymentType(transaction.paymentType) : null,
  ].filter(Boolean);
  const showOriginalValue =
    transaction.originalCurrency &&
    transaction.originalCurrency !== "BRL" &&
    typeof transaction.originalAmount === "number";
  const formattedOriginalAmount = showOriginalValue
    ? new Intl.NumberFormat("pt-BR", {
        style: "currency",
        currency: transaction.originalCurrency,
      }).format(transaction.originalAmount!)
    : null;

  return (
    <div className="flex items-center justify-between border-b border-gray-100 py-4 transition-colors hover:bg-gray-50">
      <div className="flex items-center space-x-3">
        <div
          className={`rounded-full p-2 ${
            transaction.creditDebitType === "DEBITO"
              ? "bg-red-100"
              : "bg-green-100"
          }`}
        >
          {transaction.creditDebitType === "DEBITO" ? (
            <ArrowDown className="h-5 w-5 text-red-500" />
          ) : (
            <ArrowUp className="h-5 w-5 text-green-500" />
          )}
        </div>
        <div>
          <p className="font-medium text-gray-900">{transaction.name}</p>
          {metadataParts.length > 0 && (
            <p className="text-sm text-gray-500">{metadataParts.join(" • ")}</p>
          )}
        </div>
      </div>
      <div
        className={`text-right ${
          transaction.creditDebitType === "DEBITO"
            ? "text-red-500"
            : "text-green-500"
        }`}
      >
        <p className="font-medium">{formattedAmount}</p>
        {showOriginalValue && (
          <p className="text-xs text-muted-foreground">
            Orig: {formattedOriginalAmount}
          </p>
        )}
      </div>
    </div>
  );
}

function DateDivider({ date }: { date: Date }) {
  const currentYear = toZonedTime(new Date(), BRAZIL_TIME_ZONE).getFullYear();
  const transactionYear = toZonedTime(date, BRAZIL_TIME_ZONE).getFullYear();
  const showYear = transactionYear !== currentYear;

  return (
    <div className="sticky top-0 z-10 border-b border-gray-200 bg-white py-2">
      <h3 className="text-sm font-medium text-gray-500">
        {formatBrazilDate(date, getDividerPattern(showYear))}
      </h3>
    </div>
  );
}

export function CreditCardStatementList({
  transactions,
  hasMore,
  isFetchingNextPage,
  fetchNextPage,
  errorMessage,
}: CreditCardStatementListProps) {
  const sentinelRef = useRef<HTMLDivElement>(null);
  const fetchNextPageRef = useRef(fetchNextPage);
  const isFetchingNextPageRef = useRef(isFetchingNextPage);

  const groupedItems = useMemo(() => {
    const items: GroupedTransaction[] = [];
    let lastDateKey: string | null = null;

    transactions.forEach(transaction => {
      const date = new Date(transaction.dateTime);
      if (Number.isNaN(date.getTime())) {
        return;
      }

      const dateKey = formatBrazilDate(date, DATE_KEY_PATTERN);
      if (dateKey !== lastDateKey) {
        lastDateKey = dateKey;
        items.push({ type: "divider", date });
      }

      items.push({ type: "transaction", transaction });
    });

    return items;
  }, [transactions]);

  useEffect(() => {
    fetchNextPageRef.current = fetchNextPage;
  }, [fetchNextPage]);

  useEffect(() => {
    isFetchingNextPageRef.current = isFetchingNextPage;
  }, [isFetchingNextPage]);

  useEffect(() => {
    if (
      !hasMore ||
      !sentinelRef.current ||
      typeof IntersectionObserver === "undefined"
    ) {
      return;
    }

    const observer = new IntersectionObserver(
      entries => {
        if (
          entries.some(entry => entry.isIntersecting) &&
          !isFetchingNextPageRef.current
        ) {
          void fetchNextPageRef.current();
        }
      },
      { rootMargin: "320px 0px" }
    );

    observer.observe(sentinelRef.current);
    return () => observer.disconnect();
  }, [hasMore]);

  return (
    <div className="rounded-lg border border-gray-200 px-4">
      {groupedItems.map(item =>
        item.type === "divider" ? (
          <DateDivider
            key={`divider-${item.date.toISOString()}`}
            date={item.date}
          />
        ) : (
          <CreditCardStatementItem
            key={`transaction-${item.transaction.id}`}
            transaction={item.transaction}
          />
        )
      )}

      {(hasMore || isFetchingNextPage || errorMessage) && (
        <div className="flex flex-col items-center gap-3 py-4">
          <div
            ref={sentinelRef}
            aria-hidden="true"
            className="h-px w-full"
            data-testid="credit-card-statement-sentinel"
          />
          {errorMessage ? (
            <p className="text-sm text-muted-foreground">{errorMessage}</p>
          ) : null}
          {isFetchingNextPage ? (
            <p className="text-sm text-muted-foreground">
              Carregando mais transações...
            </p>
          ) : (
            <Button
              type="button"
              variant="outline"
              onClick={() => void fetchNextPage()}
            >
              Carregar mais
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function formatPaymentType(paymentType: string): string {
  return paymentType
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/^\w/, letter => letter.toUpperCase());
}

const DATE_KEY_PATTERN = "yyyy-MM-dd";
const DIVIDER_PATTERN_BASE = "EEEE, d 'de' MMMM";
const DIVIDER_YEAR_SUFFIX = " 'de' yyyy";

const getDividerPattern = (showYear: boolean): string =>
  `${DIVIDER_PATTERN_BASE}${showYear ? DIVIDER_YEAR_SUFFIX : ""}`;
