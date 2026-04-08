"use client";

import { useVirtualizer } from "@tanstack/react-virtual";
import { useRef, useMemo } from "react";
import { format, isSameDay, isValid, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { ArrowDown, ArrowUp, Users } from "lucide-react";
import { CategoryTransaction } from "@/hooks/use-category-transactions";
import { formatCurrency } from "@/lib/utils";
import { useSplitMode } from "@/components/finances/SplitModeContext";
import { getDisplayAmount } from "@/lib/split-view-utils";
import { UserSplitInfo } from "@/lib/api";
import { Badge } from "@/components/ui/badge";

interface TransactionItemProps {
  transaction: CategoryTransaction;
  splitInfo?: UserSplitInfo;
}

function getTransactionDate(transaction: CategoryTransaction) {
  const value = transaction.dateTime;
  if (!value) return null;

  if (value instanceof Date) {
    return isValid(value) ? value : null;
  }

  const parsedDate = parseISO(value);
  return isValid(parsedDate) ? parsedDate : null;
}

function TransactionItem({ transaction, splitInfo }: TransactionItemProps) {
  const date = getTransactionDate(transaction);

  const displayAmount = getDisplayAmount(
    Math.round(transaction.amount * 100),
    splitInfo
  );

  const formattedAmount = formatCurrency(displayAmount.primary / 100);
  const formattedSecondaryAmount = displayAmount.secondary
    ? formatCurrency(displayAmount.secondary / 100)
    : null;

  return (
    <div className="flex items-center justify-between py-4 border-b border-gray-100 hover:bg-gray-50 transition-colors">
      <div className="flex items-center space-x-3 min-w-0 flex-1">
        <div
          className={`p-2 rounded-full ${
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
        <div className="min-w-0">
          <p className="font-medium text-gray-900 break-words leading-tight">
            {transaction.transactionName}
          </p>
          <div className="flex items-center gap-2 text-sm text-gray-500">
            <span>{date ? format(date, "HH:mm", { locale: ptBR }) : "—"}</span>
            {transaction.isManual ? (
              <Badge variant="outline" className="text-[10px] uppercase">
                Manual
              </Badge>
            ) : null}
            {displayAmount.hasSplit && (
              <Users className="h-3.5 w-3.5" strokeWidth={2.5} />
            )}
          </div>
        </div>
      </div>
      <div
        className={`text-right shrink-0 pl-3 ${
          transaction.creditDebitType === "DEBITO"
            ? "text-red-500"
            : "text-green-500"
        }`}
      >
        <p className="font-medium">{formattedAmount}</p>
        {formattedSecondaryAmount && (
          <p className="text-sm text-gray-500">{formattedSecondaryAmount}</p>
        )}
      </div>
    </div>
  );
}

interface DateDividerProps {
  date: Date;
}

function DateDivider({ date }: DateDividerProps) {
  const currentYear = new Date().getFullYear();
  const transactionYear = date.getFullYear();
  const showYear = transactionYear !== currentYear;

  return (
    <div className="sticky top-0 z-10 bg-white border-b border-gray-200 py-2">
      <h3 className="text-sm font-medium text-gray-500">
        {format(date, showYear ? "d 'de' MMMM 'de' yyyy" : "d 'de' MMMM", {
          locale: ptBR,
        })}
      </h3>
    </div>
  );
}

interface CategoryTransactionListProps {
  transactions: CategoryTransaction[];
}

export function CategoryTransactionList({
  transactions,
}: CategoryTransactionListProps) {
  const parentRef = useRef<HTMLDivElement>(null);
  const { splitsByTransactionId } = useSplitMode();

  // Group transactions by date
  const groupedTransactions = useMemo(() => {
    const groups: Array<{
      type: "divider" | "transaction";
      date?: Date;
      transaction?: CategoryTransaction;
      splitInfo?: UserSplitInfo;
    }> = [];

    let lastDate: Date | null = null;

    transactions.forEach(transaction => {
      const date = getTransactionDate(transaction);
      const splitInfo = splitsByTransactionId[transaction.id];

      // Add date divider if it's a new day
      if (date && (!lastDate || !isSameDay(date, lastDate))) {
        groups.push({ type: "divider", date });
        lastDate = date;
      }

      groups.push({ type: "transaction", transaction, splitInfo });
    });

    return groups;
  }, [transactions, splitsByTransactionId]);

  const rowVirtualizer = useVirtualizer({
    count: groupedTransactions.length,
    getScrollElement: () => parentRef.current,
    measureElement: element => element.getBoundingClientRect().height,
    estimateSize: i => {
      const item = groupedTransactions[i];
      return item.type === "divider" ? 40 : 104;
    },
    overscan: 5,
  });

  if (transactions.length === 0) {
    return (
      <div className="text-center py-8 text-gray-500">
        Nenhuma transação encontrada para esta categoria.
      </div>
    );
  }

  return (
    <div
      ref={parentRef}
      className="overflow-auto"
      style={{ height: "min(600px, calc(100dvh - 200px))" }}
    >
      <div
        style={{
          height: `${rowVirtualizer.getTotalSize()}px`,
          width: "100%",
          position: "relative",
        }}
      >
        {rowVirtualizer.getVirtualItems().map(virtualRow => {
          const item = groupedTransactions[virtualRow.index];

          return (
            <div
              key={virtualRow.key}
              data-index={virtualRow.index}
              ref={rowVirtualizer.measureElement}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                transform: `translateY(${virtualRow.start}px)`,
              }}
            >
              {item.type === "divider" && item.date ? (
                <DateDivider date={item.date} />
              ) : item.transaction ? (
                <TransactionItem
                  transaction={item.transaction}
                  splitInfo={item.splitInfo}
                />
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
