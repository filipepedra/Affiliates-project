"use client";

import { useVirtualizer } from "@tanstack/react-virtual";
import { useRef, useMemo } from "react";
import { format, isSameDay, isValid, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { ArrowDown, ArrowUp } from "lucide-react";
import { CategoryTransaction } from "@/hooks/use-category-transactions";

interface TransactionItemProps {
  transaction: CategoryTransaction;
}

function getTransactionDate(value: CategoryTransaction["transactionDateTime"]) {
  if (!value) {
    return null;
  }

  if (value instanceof Date) {
    return isValid(value) ? value : null;
  }

  const parsedDate = parseISO(value);

  return isValid(parsedDate) ? parsedDate : null;
}

function TransactionItem({ transaction }: TransactionItemProps) {
  const date = getTransactionDate(transaction.transactionDateTime);

  const formattedAmount = new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(transaction.amount);

  return (
    <div className="flex items-center justify-between py-4 border-b border-gray-100 hover:bg-gray-50 transition-colors">
      <div className="flex items-center space-x-3">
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
        <div>
          <p className="font-medium text-gray-900">
            {transaction.transactionName}
          </p>
          <p className="text-sm text-gray-500">
            {date ? format(date, "HH:mm", { locale: ptBR }) : "—"}
          </p>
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

  // Group transactions by date
  const groupedTransactions = useMemo(() => {
    const groups: Array<{
      type: "divider" | "transaction";
      date?: Date;
      transaction?: CategoryTransaction;
    }> = [];

    let lastDate: Date | null = null;

    transactions.forEach(transaction => {
      const date = getTransactionDate(transaction.transactionDateTime);

      // Add date divider if it's a new day
      if (date && (!lastDate || !isSameDay(date, lastDate))) {
        groups.push({ type: "divider", date });
        lastDate = date;
      }

      groups.push({ type: "transaction", transaction });
    });

    return groups;
  }, [transactions]);

  const rowVirtualizer = useVirtualizer({
    count: groupedTransactions.length,
    getScrollElement: () => parentRef.current,
    estimateSize: i => {
      const item = groupedTransactions[i];
      return item.type === "divider" ? 40 : 72;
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
    <div ref={parentRef} className="overflow-auto" style={{ height: "600px" }}>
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
              key={virtualRow.index}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                height: `${virtualRow.size}px`,
                transform: `translateY(${virtualRow.start}px)`,
              }}
            >
              {item.type === "divider" && item.date ? (
                <DateDivider date={item.date} />
              ) : item.transaction ? (
                <TransactionItem transaction={item.transaction} />
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
