"use client";

import { useVirtualizer, VirtualItem } from "@tanstack/react-virtual";
import { useMemo, useRef } from "react";
import { SerializedTransaction } from "@/lib/serializers/transaction";
import {
  groupTransactionsByDate,
  TransactionDateDivider,
  TransactionListItem,
} from "@/components/transaction-list-shared";

interface RecentTransactionsListProps {
  transactions: SerializedTransaction[];
}

export function RecentTransactionsList({
  transactions,
}: RecentTransactionsListProps) {
  const parentRef = useRef<HTMLDivElement>(null);
  const groupedItems = useMemo(
    () => groupTransactionsByDate(transactions),
    [transactions]
  );

  const rowVirtualizer = useVirtualizer({
    count: groupedItems.length,
    getScrollElement: () => parentRef.current,
    estimateSize: index => (groupedItems[index].type === "divider" ? 50 : 100),
    overscan: 5,
  });

  return (
    <div ref={parentRef} className="rounded-lg border border-gray-200">
      <div
        style={{
          height:
            transactions.length > 0
              ? `${rowVirtualizer.getTotalSize()}px`
              : "100%",
          width: "100%",
          position: "relative",
        }}
      >
        {transactions.length === 0 ? (
          <div className="flex h-full items-center justify-center">
            <p className="text-gray-500">Nenhuma transação encontrada</p>
          </div>
        ) : null}
        {rowVirtualizer.getVirtualItems().map((virtualRow: VirtualItem) => {
          const item = groupedItems[virtualRow.index];

          return (
            <div
              key={
                item.type === "divider"
                  ? `divider-${item.date?.toISOString()}`
                  : `transaction-${item.transaction?.id}`
              }
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                height: `${virtualRow.size}px`,
                transform: `translateY(${virtualRow.start}px)`,
              }}
            >
              {item.type === "divider" ? (
                <TransactionDateDivider date={item.date} />
              ) : (
                <TransactionListItem transaction={item.transaction} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
