"use client";

import { toZonedTime } from "date-fns-tz";
import { ArrowDown, ArrowUp } from "lucide-react";
import type { SerializedTransaction } from "@/lib/serializers/transaction";
import { formatCurrency } from "@/lib/utils";
import { BRAZIL_TIME_ZONE, formatBrazilDate } from "@/lib/date-utils";

export type GroupedTransaction =
  | { type: "divider"; date: Date }
  | { type: "transaction"; transaction: SerializedTransaction };

interface TransactionListItemProps {
  transaction: SerializedTransaction;
  showTime?: boolean;
}

export function TransactionListItem({
  transaction,
  showTime = true,
}: TransactionListItemProps) {
  const date = new Date(transaction.dateTime);
  const formattedAmount = formatCurrency(transaction.amount ?? 0);
  const metadataParts = [
    showTime ? formatBrazilDate(date, TIME_PATTERN) : null,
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
          {metadataParts.length > 0 ? (
            <p className="text-sm text-gray-500">{metadataParts.join(" • ")}</p>
          ) : null}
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
        {showOriginalValue ? (
          <p className="text-xs text-muted-foreground">
            Orig: {formattedOriginalAmount}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function TransactionDateDivider({ date }: { date: Date }) {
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

export function groupTransactionsByDate(
  transactions: SerializedTransaction[]
): GroupedTransaction[] {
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
}

function formatPaymentType(paymentType: string): string {
  return paymentType
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/^\w/, letter => letter.toUpperCase());
}

const TIME_PATTERN = "HH:mm";
const DATE_KEY_PATTERN = "yyyy-MM-dd";
const DIVIDER_PATTERN_BASE = "EEEE, d 'de' MMMM";
const DIVIDER_YEAR_SUFFIX = " 'de' yyyy";

const getDividerPattern = (showYear: boolean): string =>
  `${DIVIDER_PATTERN_BASE}${showYear ? DIVIDER_YEAR_SUFFIX : ""}`;
