"use client";

import type { ReactNode } from "react";
import {
  Bank as PhosphorBank,
  ChartBar as PhosphorChartBar,
  CreditCard as PhosphorCreditCard,
} from "@phosphor-icons/react";
import {
  ArrowDown as FeatherArrowDown,
  ArrowUp as FeatherArrowUp,
  Divide as FeatherDivide,
} from "react-feather";
import { BankLogo } from "@/components/bank-logo";
import { Skeleton } from "@/components/ui/skeleton";
import { useAccounts } from "@/hooks/use-accounts";
import { useHomeFinancialSummary } from "@/hooks/use-home-financial-summary";
import { cn, formatCurrency } from "@/lib/utils";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useRouter } from "next/navigation";

const cardSurfaceClassName =
  "teller-minimal-shadow border border-border bg-white";
const secondaryCardSurfaceClassName =
  "teller-minimal-shadow border border-border bg-white";

const accountLogoScaleByBank: Record<string, string> = {
  "banco do brasil": "scale-[0.78]",
  bb: "scale-[0.78]",
};

interface ActionShortcutProps {
  icon: ReactNode;
  iconClassName?: string;
  label: string;
  onClick?: () => void;
}

function ActionShortcut({
  icon,
  iconClassName,
  label,
  onClick,
}: ActionShortcutProps) {
  const content = (
    <>
      <span
        className={cn(
          "teller-minimal-shadow flex h-11 w-11 items-center justify-center rounded-full border border-border bg-white",
          onClick &&
            "cursor-pointer transition-shadow hover:teller-hover-shadow",
          iconClassName
        )}
      >
        {icon}
      </span>
      <span className="text-sm font-semibold text-black/85">{label}</span>
    </>
  );

  if (!onClick) {
    return (
      <button
        type="button"
        disabled
        aria-disabled="true"
        className="flex flex-col items-center gap-1 disabled:cursor-not-allowed"
      >
        {content}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col items-center gap-1"
    >
      {content}
    </button>
  );
}

interface SummaryInfoCardProps {
  icon: ReactNode;
  title: string;
  className?: string;
  children: ReactNode;
  onClick?: () => void;
}

function SummaryInfoCard({
  icon,
  title,
  className,
  children,
  onClick,
}: SummaryInfoCardProps) {
  const cardClassName = cn(
    "flex min-h-[150px] w-full flex-col border px-[14px] pb-4 pt-3.5 text-left",
    secondaryCardSurfaceClassName,
    onClick &&
      "cursor-pointer transition-shadow hover:teller-hover-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
    className
  );

  const content = (
    <>
      <div className="mb-4 flex items-center gap-[5px] text-black/50">
        <span className="flex shrink-0 items-center justify-center">
          {icon}
        </span>
        <span className="translate-y-[-1px] text-sm font-medium leading-none">
          {title}
        </span>
      </div>
      {children}
    </>
  );

  if (!onClick) {
    return <div className={cardClassName}>{content}</div>;
  }

  return (
    <button type="button" onClick={onClick} className={cardClassName}>
      {content}
    </button>
  );
}

export function BankAccountsOverview() {
  const router = useRouter();
  const { accounts } = useAccounts();
  const {
    homeFinancialSummary,
    isLoadingHomeFinancialSummary,
    errorHomeFinancialSummary,
  } = useHomeFinancialSummary();

  const fallbackTotalBalance = accounts.reduce(
    (total, account) =>
      total +
      account.balance.available +
      (account.balance.automaticallyInvested ?? 0),
    0
  );
  const hasSummaryError = !!errorHomeFinancialSummary || !homeFinancialSummary;

  const renderSummaryMetric = (
    value: number,
    className?: string,
    skeletonWidth = "w-24"
  ) => {
    if (isLoadingHomeFinancialSummary) {
      return <Skeleton className={cn("mt-1 h-6", skeletonWidth)} />;
    }

    if (hasSummaryError) {
      return (
        <span className="text-sm font-medium text-muted-foreground">
          Em breve
        </span>
      );
    }

    return (
      <span className={cn("text-base font-medium leading-5", className)}>
        {formatCurrency(value)}
      </span>
    );
  };

  const totalBalance = hasSummaryError
    ? fallbackTotalBalance
    : homeFinancialSummary.totalBalance;

  const getAccountLogoScaleClassName = (bankName?: string) => {
    const normalizedBankName = bankName?.trim().toLowerCase() ?? "";
    return accountLogoScaleByBank[normalizedBankName] ?? "";
  };

  return (
    <section className="mx-auto flex w-full max-w-[360px] flex-col items-center gap-4 pb-4 pt-1">
      <div className="mt-2 flex w-full max-w-[320px] flex-col items-center gap-1 text-center">
        <div className="flex flex-col items-center gap-1">
          <span className="text-sm font-medium text-black/50">Saldo total</span>
          {isLoadingHomeFinancialSummary ? (
            <Skeleton className="h-16 w-[235px] max-w-full" />
          ) : (
            <span className="text-[2.7rem] font-semibold leading-none tracking-[-0.04em] text-black/90 md:text-5xl">
              {formatCurrency(totalBalance)}
            </span>
          )}
        </div>
      </div>

      <div className="mt-0.5 flex w-full max-w-[210px] items-start justify-between">
        <ActionShortcut
          icon={
            <FeatherArrowUp
              className="h-7 w-7 translate-y-[0.5px]"
              strokeWidth={1.85}
            />
          }
          label="Enviar"
        />
        <ActionShortcut
          icon={
            <FeatherArrowDown
              className="h-7 w-7 translate-y-px"
              strokeWidth={1.85}
            />
          }
          label="Receber"
        />
        <ActionShortcut
          icon={
            <FeatherDivide
              className="h-7 w-7 translate-y-[0.5px]"
              strokeWidth={1.85}
            />
          }
          label="Dividir"
          onClick={() => router.push("/split-group")}
        />
      </div>

      <button
        type="button"
        onClick={() => router.push("/accounts")}
        className={cn(
          "mt-5 w-full rounded-t-[18px] rounded-b-[8px] px-4 py-[13px] text-left transition-shadow hover:teller-hover-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
          cardSurfaceClassName
        )}
      >
        <div className="mb-4 flex items-center gap-[5px] text-black/50">
          <span className="flex shrink-0 items-center justify-center">
            <PhosphorBank size={18} weight="regular" />
          </span>
          <span className="translate-y-[-1px] text-sm font-medium leading-none">
            Contas
          </span>
        </div>

        {accounts.length === 0 ? (
          <p className="text-sm text-black/60">Nenhuma conta conectada</p>
        ) : (
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {accounts.map(account => (
              <div
                key={account.id}
                className="flex min-w-fit items-center gap-[6px] whitespace-nowrap"
              >
                <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted">
                  <div
                    className={cn(
                      "flex items-center justify-center",
                      getAccountLogoScaleClassName(account.bankName.shortName)
                    )}
                  >
                    <BankLogo
                      logo={account.organization.logo || undefined}
                      name={account.bankName.shortName}
                      size="sm"
                    />
                  </div>
                </div>
                <span className="text-base font-medium leading-5 text-black/60">
                  {formatCurrency(
                    account.balance.available +
                      (account.balance.automaticallyInvested ?? 0)
                  )}
                </span>
              </div>
            ))}
          </div>
        )}
      </button>

      <div className="-mt-1 grid w-full grid-cols-2 gap-2.5">
        <SummaryInfoCard
          icon={<PhosphorCreditCard size={18} weight="regular" />}
          title="Cartões"
          className="rounded-tl-[8px] rounded-tr-[8px] rounded-bl-[18px] rounded-br-[8px]"
          onClick={() => router.push("/credit-cards")}
        >
          <div className="space-y-2.5">
            <div className="space-y-1">
              <p className="text-sm font-medium leading-4 text-black/50">
                Fatura
              </p>
              <div className="text-black/60">
                {renderSummaryMetric(
                  homeFinancialSummary?.creditCards.totalBill ?? 0,
                  "text-base text-black/60",
                  "w-[82px]"
                )}
              </div>
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium leading-4 text-black/50">
                Limite
              </p>
              <div className="text-black/60">
                {renderSummaryMetric(
                  homeFinancialSummary?.creditCards.totalLimit ?? 0,
                  "text-base text-black/60",
                  "w-[96px]"
                )}
              </div>
            </div>
          </div>
        </SummaryInfoCard>

        <SummaryInfoCard
          icon={<PhosphorChartBar size={18} weight="regular" />}
          title="Análises"
          className="rounded-tl-[8px] rounded-tr-[8px] rounded-bl-[8px] rounded-br-[18px]"
          onClick={() => router.push("/analysis")}
        >
          <div className="space-y-2.5">
            <div className="space-y-1">
              <p className="text-sm font-medium leading-4 text-black/50">
                Receitas
              </p>
              <div className="flex items-center gap-1 text-[hsl(var(--income))]">
                <ArrowUp className="h-4 w-4" strokeWidth={2.35} />
                {renderSummaryMetric(
                  homeFinancialSummary?.income.currentPeriodTotal ?? 0,
                  "text-base text-[hsl(var(--income))]",
                  "w-[82px]"
                )}
              </div>
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium leading-4 text-black/50">
                Gastos
              </p>
              <div className="flex items-center gap-1 text-[hsl(var(--expense))]">
                <ArrowDown className="h-4 w-4" strokeWidth={2.35} />
                {renderSummaryMetric(
                  homeFinancialSummary?.expenses.currentPeriodTotal ?? 0,
                  "text-base text-[hsl(var(--expense))]",
                  "w-[82px]"
                )}
              </div>
            </div>
          </div>
        </SummaryInfoCard>
      </div>
    </section>
  );
}
