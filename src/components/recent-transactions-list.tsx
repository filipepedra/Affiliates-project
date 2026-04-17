"use client";

import { useVirtualizer, VirtualItem } from "@tanstack/react-virtual";
import { useRef, useMemo } from "react";
import { SerializedTransaction } from "@/lib/serializers/transaction";
import { formatCurrency } from "@/lib/utils";
import { toZonedTime } from "date-fns-tz";
import { ArrowDown, ArrowUp } from "lucide-react";
import { formatBrazilDate, BRAZIL_TIME_ZONE } from "@/lib/date-utils";

interface TransactionItemProps {
  transaction: SerializedTransaction;
}

function TransactionItem({ transaction }: TransactionItemProps) {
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
      }).format(transaction.originalAmount!)
    : null;

  const formatPaymentType = (paymentType: string): string => {
    return paymentType
      .toLowerCase()
      .replace(/_/g, " ")
      .replace(/^\w/, l => l.toUpperCase());
  };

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
          <p className="font-medium text-gray-900">{transaction.name}</p>
          <p className="text-sm text-gray-500">
            {formatBrazilDate(date, TIME_PATTERN)}
            {transaction.installment && (
              <span className="ml-1">• {transaction.installment.label}</span>
            )}
            {transaction.paymentType && (
              <span className="ml-1">
                • {formatPaymentType(transaction.paymentType)}
              </span>
            )}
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
        {showOriginalValue && (
          <p className="text-xs text-muted-foreground">
            Orig: {formattedOriginalAmount}
          </p>
        )}
      </div>
    </div>
  );
}

interface DateDividerProps {
  date: Date;
}

function DateDivider({ date }: DateDividerProps) {
  const currentYear = toZonedTime(new Date(), BRAZIL_TIME_ZONE).getFullYear();
  const transactionYear = toZonedTime(date, BRAZIL_TIME_ZONE).getFullYear();
  const showYear = transactionYear !== currentYear;

  return (
    <div className="sticky top-0 z-10 bg-white border-b border-gray-200 py-2">
      <h3 className="text-sm font-medium text-gray-500">
        {formatBrazilDate(date, getDividerPattern(showYear))}
      </h3>
    </div>
  );
}

interface GroupedTransaction {
  type: "divider" | "transaction";
  date?: Date;
  transaction?: SerializedTransaction;
}

interface RecentTransactionsListProps {
  transactions: SerializedTransaction[];
}

export function RecentTransactionsList({
  transactions,
}: RecentTransactionsListProps) {
  const parentRef = useRef<HTMLDivElement>(null);

  // Group transactions by date and create virtual items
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
        {transactions.length === 0 && (
          <div className="flex items-center justify-center h-full">
            <p className="text-gray-500">Nenhuma transação encontrada</p>
          </div>
        )}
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
                <DateDivider date={item.date!} />
              ) : (
                <TransactionItem transaction={item.transaction!} />
              )}
            </div>
          );
        })}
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
