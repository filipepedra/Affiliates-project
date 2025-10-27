import { format, subMonths } from "date-fns";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { SerializedTransaction } from "@/lib/serializers/transaction";

type PrismaTransactionSelection = Pick<
  Prisma.UnifiedTransactionsSelect,
  | "id"
  | "transactionName"
  | "transactionType"
  | "sourceType"
  | "paymentType"
  | "amount"
  | "currency"
  | "creditDebitType"
  | "transactionDateTime"
  | "accountId"
>;

export const UNIFIED_TRANSACTION_TYPES = ["DEBITO", "CREDITO"] as const;

export type UnifiedTransactionCreditDebitType =
  (typeof UNIFIED_TRANSACTION_TYPES)[number];

export const UNIFIED_TRANSACTIONS_VIEWS = [
  "summary",
  "category",
  "transactions",
] as const;

export type UnifiedTransactionsView =
  (typeof UNIFIED_TRANSACTIONS_VIEWS)[number];

export interface UnifiedTransactionsSummaryData {
  monthlyTotals: Array<{ month: string; total: number }>;
  categoriesByMonth: Array<{
    month: string;
    categories: Array<{ name: string; value: number }>;
  }>;
  overallCategories: Array<{ name: string; value: number }>;
  totalTransactions: number;
}

export interface UnifiedTransactionsListData {
  transactions: SerializedTransaction[];
  totalTransactions: number;
}

export type UnifiedTransactionsResult =
  | { view: "summary"; data: UnifiedTransactionsSummaryData }
  | { view: "category" | "transactions"; data: UnifiedTransactionsListData };

export class UnifiedTransactionsError extends Error {
  constructor(
    message: string,
    public readonly status: number = 400
  ) {
    super(message);
    this.name = "UnifiedTransactionsError";
  }
}

export function isValidUnifiedTransactionType(
  value: string | null
): value is UnifiedTransactionCreditDebitType {
  return (UNIFIED_TRANSACTION_TYPES as readonly string[]).includes(value ?? "");
}

export interface UnifiedTransactionsQueryParams {
  creditDebitType?: UnifiedTransactionCreditDebitType;
  category?: string | null;
  view?: UnifiedTransactionsView;
  limit?: number;
}

export type ParseUnifiedTransactionsResult =
  | { ok: true; params: UnifiedTransactionsQueryParams }
  | { ok: false; error: { status: number; message: string } };

export function parseUnifiedTransactionsQuery(
  searchParams: URLSearchParams
): ParseUnifiedTransactionsResult {
  const creditDebitTypeParam = searchParams.get("type");
  const category = searchParams.get("category");
  const viewParam = searchParams.get("view");
  const limitParam = searchParams.get("limit");

  const parsedLimit =
    limitParam !== null ? Number.parseInt(limitParam, 10) : undefined;
  const limit =
    typeof parsedLimit === "number" &&
    Number.isFinite(parsedLimit) &&
    parsedLimit > 0
      ? parsedLimit
      : undefined;

  const view = UNIFIED_TRANSACTIONS_VIEWS.includes(
    viewParam as UnifiedTransactionsView
  )
    ? (viewParam as UnifiedTransactionsView)
    : undefined;

  const hasTypeParam = creditDebitTypeParam !== null;
  const isTypeValid = isValidUnifiedTransactionType(creditDebitTypeParam);

  if (view !== "transactions") {
    if (!isTypeValid) {
      return {
        ok: false,
        error: {
          status: 400,
          message: "Parâmetro 'type' deve ser 'DEBITO' ou 'CREDITO'",
        },
      };
    }

    return {
      ok: true,
      params: {
        creditDebitType:
          creditDebitTypeParam as UnifiedTransactionCreditDebitType,
        category,
        view,
        limit,
      },
    };
  }

  if (hasTypeParam && !isTypeValid) {
    return {
      ok: false,
      error: {
        status: 400,
        message: "Parâmetro 'type' deve ser 'DEBITO' ou 'CREDITO'",
      },
    };
  }

  return {
    ok: true,
    params: {
      creditDebitType: isTypeValid
        ? (creditDebitTypeParam as UnifiedTransactionCreditDebitType)
        : undefined,
      category,
      view,
      limit,
    },
  };
}

function mapUnifiedTransactionToSerialized(
  transaction: Prisma.UnifiedTransactionsGetPayload<{
    select: PrismaTransactionSelection;
  }>
): SerializedTransaction {
  return {
    id: transaction.id,
    accountId: transaction.accountId ?? undefined,
    name: transaction.transactionName,
    type: transaction.transactionType || transaction.sourceType,
    paymentType: transaction.paymentType || "",
    amount: Math.abs(transaction.amount),
    currency: transaction.currency || "BRL",
    creditDebitType:
      transaction.creditDebitType as SerializedTransaction["creditDebitType"],
    dateTime: transaction.transactionDateTime,
    counterparty: undefined,
  };
}

interface FetchUnifiedTransactionsParams {
  userId: string;
  creditDebitType?: UnifiedTransactionCreditDebitType;
  category?: string | null;
  view?: UnifiedTransactionsView;
  limit?: number;
}

export async function fetchUnifiedTransactions({
  userId,
  creditDebitType,
  category,
  view,
  limit = 100,
}: FetchUnifiedTransactionsParams): Promise<UnifiedTransactionsResult> {
  const effectiveView: UnifiedTransactionsView =
    view === "transactions"
      ? "transactions"
      : category
        ? "category"
        : "summary";

  if (effectiveView !== "transactions") {
    if (!creditDebitType) {
      throw new UnifiedTransactionsError(
        "Parâmetro 'type' deve ser informado",
        400
      );
    }
  }

  const baseWhere: Prisma.UnifiedTransactionsWhereInput = {
    userId,
    sameHolder: false,
    isBillPayment: false,
    isInvestment: false,
  };

  if (effectiveView === "transactions") {
    if (creditDebitType && isValidUnifiedTransactionType(creditDebitType)) {
      baseWhere.creditDebitType = creditDebitType;
    }

    if (category) {
      baseWhere.category = category;
    }

    const safeLimit = Math.min(Math.max(limit, 1), 500);

    const transactions = await prisma.unifiedTransactions.findMany({
      where: baseWhere,
      orderBy: { transactionDateTime: "desc" },
      take: safeLimit,
      select: {
        id: true,
        transactionName: true,
        amount: true,
        transactionDateTime: true,
        category: true,
        creditDebitType: true,
        transactionType: true,
        sourceType: true,
        paymentType: true,
        currency: true,
        accountId: true,
      },
    });

    return {
      view: "transactions",
      data: {
        transactions: transactions.map(mapUnifiedTransactionToSerialized),
        totalTransactions: transactions.length,
      },
    };
  }

  if (!isValidUnifiedTransactionType(creditDebitType ?? null)) {
    throw new UnifiedTransactionsError(
      "Parâmetro 'type' deve ser 'DEBITO' ou 'CREDITO'",
      400
    );
  }

  const sixMonthsAgo = subMonths(new Date(), 5);
  const sixMonthsAgoStr = format(sixMonthsAgo, "yyyy-MM");

  const whereClause: Prisma.UnifiedTransactionsWhereInput = {
    ...baseWhere,
    creditDebitType,
    monthYear: {
      gte: sixMonthsAgoStr,
    },
  };

  if (category) {
    whereClause.category = category;
  }

  if (effectiveView === "category") {
    const detailedTransactions = await prisma.unifiedTransactions.findMany({
      where: whereClause,
      select: {
        id: true,
        transactionName: true,
        amount: true,
        transactionDateTime: true,
        category: true,
        creditDebitType: true,
        transactionType: true,
        sourceType: true,
        paymentType: true,
        currency: true,
        accountId: true,
      },
      orderBy: { transactionDateTime: "desc" },
    });

    return {
      view: "category",
      data: {
        transactions: detailedTransactions.map(
          mapUnifiedTransactionToSerialized
        ),
        totalTransactions: detailedTransactions.length,
      },
    };
  }

  const transactions = await prisma.unifiedTransactions.findMany({
    where: whereClause,
    select: {
      amount: true,
      monthYear: true,
      category: true,
    },
  });

  const monthlyTotals: Record<string, number> = {};
  const categoriesByMonth: Record<string, Record<string, number>> = {};
  const overallCategories: Record<string, number> = {};

  transactions.forEach(transaction => {
    const month = transaction.monthYear;
    const amount = Math.abs(transaction.amount);
    const txnCategory = transaction.category || "Sem categoria";

    monthlyTotals[month] = (monthlyTotals[month] || 0) + amount;

    if (!categoriesByMonth[month]) {
      categoriesByMonth[month] = {};
    }
    categoriesByMonth[month][txnCategory] =
      (categoriesByMonth[month][txnCategory] || 0) + amount;

    overallCategories[txnCategory] =
      (overallCategories[txnCategory] || 0) + amount;
  });

  const monthlyData = Object.entries(monthlyTotals)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, total]) => ({ month, total }));

  const categoriesByMonthData = Object.entries(categoriesByMonth)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, categories]) => ({
      month,
      categories: Object.entries(categories)
        .map(([name, value]) => ({ name, value }))
        .sort((a, b) => b.value - a.value),
    }));

  const overallCategoriesData = Object.entries(overallCategories)
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value);

  return {
    view: "summary",
    data: {
      monthlyTotals: monthlyData,
      categoriesByMonth: categoriesByMonthData,
      overallCategories: overallCategoriesData,
      totalTransactions: transactions.length,
    },
  };
}
