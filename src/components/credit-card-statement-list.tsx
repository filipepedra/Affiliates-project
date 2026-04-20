"use client";

import { useEffect, useMemo, useRef } from "react";
import { Button } from "@/components/ui/button";
import type { SerializedTransaction } from "@/lib/serializers/transaction";
import {
  groupTransactionsByDate,
  TransactionDateDivider,
  TransactionListItem,
} from "@/components/transaction-list-shared";

interface CreditCardStatementListProps {
  transactions: SerializedTransaction[];
  hasMore: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => Promise<unknown>;
  errorMessage?: string | null;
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
  const hasMoreRef = useRef(hasMore);
  const groupedItems = useMemo(
    () => groupTransactionsByDate(transactions),
    [transactions]
  );

  useEffect(() => {
    fetchNextPageRef.current = fetchNextPage;
  }, [fetchNextPage]);

  useEffect(() => {
    isFetchingNextPageRef.current = isFetchingNextPage;
  }, [isFetchingNextPage]);

  useEffect(() => {
    hasMoreRef.current = hasMore;
  }, [hasMore]);

  useEffect(() => {
    if (!sentinelRef.current || typeof IntersectionObserver === "undefined") {
      return;
    }

    const observer = new IntersectionObserver(
      entries => {
        if (
          entries.some(entry => entry.isIntersecting) &&
          hasMoreRef.current &&
          !isFetchingNextPageRef.current
        ) {
          void fetchNextPageRef.current();
        }
      },
      { rootMargin: "320px 0px" }
    );

    observer.observe(sentinelRef.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="rounded-lg border border-gray-200 px-4">
      {groupedItems.map(item =>
        item.type === "divider" ? (
          <TransactionDateDivider
            key={`divider-${item.date.toISOString()}`}
            date={item.date}
          />
        ) : (
          <TransactionListItem
            key={`transaction-${item.transaction.id}`}
            transaction={item.transaction}
            showTime={false}
          />
        )
      )}

      <div
        ref={sentinelRef}
        aria-hidden="true"
        className="h-px w-full"
        data-testid="credit-card-statement-sentinel"
      />

      {(hasMore || isFetchingNextPage || errorMessage) && (
        <div className="flex flex-col items-center gap-3 py-4">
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
