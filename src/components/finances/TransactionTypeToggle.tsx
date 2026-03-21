"use client";

import { cn } from "@/lib/utils";
import type { UnifiedTransactionCreditDebitType } from "@/lib/unified-transactions";

export type TransactionTypeToggleValue = UnifiedTransactionCreditDebitType;

type TransactionTypeToggleProps = {
  value: TransactionTypeToggleValue;
  onChange: (value: TransactionTypeToggleValue) => void;
  debitLabel?: string;
  creditLabel?: string;
  ariaLabel?: string;
};

export function TransactionTypeToggle({
  value,
  onChange,
  debitLabel = "Gastos",
  creditLabel = "Receitas",
  ariaLabel = "Tipo de transação para dividir",
}: TransactionTypeToggleProps) {
  const tabItems: Array<{
    label: string;
    value: TransactionTypeToggleValue;
  }> = [
    { label: debitLabel, value: "DEBITO" },
    { label: creditLabel, value: "CREDITO" },
  ];

  return (
    <div
      className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-muted/70 p-1 text-muted-foreground"
      aria-label={ariaLabel}
      role="tablist"
    >
      {tabItems.map(item => (
        <button
          key={item.value}
          type="button"
          role="tab"
          aria-selected={value === item.value}
          className={cn(
            "inline-flex flex-1 items-center justify-center whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold ring-offset-background transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
            value === item.value
              ? "bg-background text-foreground shadow"
              : "text-muted-foreground"
          )}
          onClick={() => onChange(item.value)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
