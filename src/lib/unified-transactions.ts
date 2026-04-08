import { subDays, subMonths } from "date-fns";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { SerializedTransaction } from "@/lib/serializers/transaction";
import {
  getCategoryFilterLabels,
  normalizeCategoryForDisplay,
} from "@/lib/categories/category-display";
import {
  buildActiveGroupMembersByCpf,
  findInternalGroupTransferMatches,
} from "@/lib/expense-splitting/internal-group-transfer";
import { getCustomMonthPeriods } from "./transactions/date-utils";

type PrismaTransactionSelection = Pick<
  Prisma.UnifiedTransactionsSelect,
  | "id"
  | "transactionId"
  | "transactionName"
  | "transactionType"
  | "sourceType"
  | "paymentType"
  | "amount"
  | "currency"
  | "brazilianAmount"
  | "creditDebitType"
  | "transactionDate"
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
  monthlyTotals: Array<{ month: string; total: number; label: string }>;
  categoriesByMonth: Array<{
    month: string;
    label: string;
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
  days?: number;
  eligibleOnly?: boolean;
  includeInstallments?: boolean;
  groupId?: string;
  excludeRegisteredSettlements?: boolean;
  excludeInternalGroupTransfers?: boolean;
}

export type ParseUnifiedTransactionsResult =
  | { ok: true; params: UnifiedTransactionsQueryParams }
  | { ok: false; error: { status: number; message: string } };

export function parseUnifiedTransactionsQuery(
  searchParams: URLSearchParams
): ParseUnifiedTransactionsResult {
  type ParseUnifiedTransactionsError = Extract<
    ParseUnifiedTransactionsResult,
    { ok: false }
  >;
  const creditDebitTypeParam = searchParams.get("type");
  const category = searchParams.get("category");
  const viewParam = searchParams.get("view");
  const limitParam = searchParams.get("limit");
  const daysParam = searchParams.get("days");
  const eligibleOnlyParam = searchParams.get("eligibleOnly");
  const includeInstallmentsParam = searchParams.get("includeInstallments");
  const groupId = searchParams.get("groupId") ?? undefined;
  const excludeRegisteredSettlementsParam = searchParams.get(
    "excludeRegisteredSettlements"
  );
  const excludeInternalGroupTransfersParam = searchParams.get(
    "excludeInternalGroupTransfers"
  );

  const parsedLimit =
    limitParam !== null ? Number.parseInt(limitParam, 10) : undefined;
  const limit =
    typeof parsedLimit === "number" &&
    Number.isFinite(parsedLimit) &&
    parsedLimit > 0
      ? Math.min(parsedLimit, 500)
      : undefined;

  const view = UNIFIED_TRANSACTIONS_VIEWS.includes(
    viewParam as UnifiedTransactionsView
  )
    ? (viewParam as UnifiedTransactionsView)
    : undefined;

  const parsedDays =
    daysParam !== null ? Number.parseInt(daysParam, 10) : undefined;
  const days =
    typeof parsedDays === "number" && Number.isFinite(parsedDays)
      ? parsedDays
      : undefined;

  if (daysParam !== null && (!days || days <= 0)) {
    return {
      ok: false,
      error: {
        status: 400,
        message: "Parâmetro 'days' deve ser um número positivo",
      },
    };
  }

  let eligibleOnly: boolean | undefined;
  if (eligibleOnlyParam !== null) {
    if (["1", "true"].includes(eligibleOnlyParam)) {
      eligibleOnly = true;
    } else if (["0", "false"].includes(eligibleOnlyParam)) {
      eligibleOnly = false;
    } else {
      return {
        ok: false,
        error: {
          status: 400,
          message: "Parâmetro 'eligibleOnly' inválido",
        },
      };
    }
  }

  function parseBooleanFlag(
    value: string | null,
    paramName: string
  ): { ok: true; value: boolean | undefined } | ParseUnifiedTransactionsError {
    if (value === null) {
      return { ok: true, value: undefined };
    }
    if (["1", "true"].includes(value)) {
      return { ok: true, value: true };
    }
    if (["0", "false"].includes(value)) {
      return { ok: true, value: false };
    }
    return {
      ok: false,
      error: {
        status: 400,
        message: `Parâmetro '${paramName}' inválido`,
      },
    };
  }

  const excludeRegisteredSettlements = parseBooleanFlag(
    excludeRegisteredSettlementsParam,
    "excludeRegisteredSettlements"
  );
  if (!excludeRegisteredSettlements.ok) {
    return excludeRegisteredSettlements;
  }

  const excludeRegisteredSettlementsFlag = excludeRegisteredSettlements.value;
  const includeInstallments = parseBooleanFlag(
    includeInstallmentsParam,
    "includeInstallments"
  );
  if (!includeInstallments.ok) {
    return includeInstallments;
  }

  const includeInstallmentsFlag = includeInstallments.value;

  const excludeInternalGroupTransfers = parseBooleanFlag(
    excludeInternalGroupTransfersParam,
    "excludeInternalGroupTransfers"
  );
  if (!excludeInternalGroupTransfers.ok) {
    return excludeInternalGroupTransfers;
  }

  const excludeInternalGroupTransfersFlag = excludeInternalGroupTransfers.value;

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

    if (eligibleOnly && !isTypeValid) {
      return {
        ok: false,
        error: {
          status: 400,
          message: "Parâmetro 'eligibleOnly' exige type=DEBITO ou type=CREDITO",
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
        days,
        eligibleOnly,
        includeInstallments: includeInstallmentsFlag,
        groupId,
        excludeRegisteredSettlements: excludeRegisteredSettlementsFlag,
        excludeInternalGroupTransfers: excludeInternalGroupTransfersFlag,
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

  const resolvedCreditDebitType = isTypeValid
    ? (creditDebitTypeParam as UnifiedTransactionCreditDebitType)
    : undefined;

  if (eligibleOnly && !resolvedCreditDebitType) {
    return {
      ok: false,
      error: {
        status: 400,
        message: "Parâmetro 'eligibleOnly' exige type=DEBITO ou type=CREDITO",
      },
    };
  }

  return {
    ok: true,
    params: {
      creditDebitType: resolvedCreditDebitType,
      category,
      view,
      limit,
      days,
      eligibleOnly,
      includeInstallments: includeInstallmentsFlag,
      groupId,
      excludeRegisteredSettlements: excludeRegisteredSettlementsFlag,
      excludeInternalGroupTransfers: excludeInternalGroupTransfersFlag,
    },
  };
}

function mapUnifiedTransactionToSerialized(
  transaction: Prisma.UnifiedTransactionsGetPayload<{
    select: PrismaTransactionSelection;
  }>
): SerializedTransaction {
  const convertedAmount = Math.abs(
    transaction.brazilianAmount ?? transaction.amount
  );
  const originalAmount = transaction.amount;
  const originalCurrency = transaction.currency || "BRL";
  const currency =
    transaction.brazilianAmount !== null &&
    transaction.brazilianAmount !== undefined
      ? "BRL"
      : originalCurrency;

  return {
    id: transaction.id,
    accountId: transaction.accountId ?? undefined,
    name: transaction.transactionName,
    type: transaction.transactionType || transaction.sourceType,
    paymentType: transaction.paymentType || "",
    amount: convertedAmount,
    currency,
    brazilianAmount: transaction.brazilianAmount ?? transaction.amount,
    originalAmount,
    originalCurrency,
    sourceType: transaction.sourceType,
    isManual: transaction.sourceType === "manual",
    manualTransactionId:
      transaction.sourceType === "manual"
        ? transaction.transactionId
        : undefined,
    creditDebitType:
      transaction.creditDebitType as SerializedTransaction["creditDebitType"],
    dateTime: transaction.transactionDate,
    counterparty: undefined,
  };
}

interface FetchUnifiedTransactionsParams {
  userId: string;
  creditDebitType?: UnifiedTransactionCreditDebitType;
  category?: string | null;
  view?: UnifiedTransactionsView;
  limit?: number;
  days?: number;
  eligibleOnly?: boolean;
  includeInstallments?: boolean;
  groupId?: string;
  excludeRegisteredSettlements?: boolean;
  excludeInternalGroupTransfers?: boolean;
}

const UNIFIED_TRANSACTIONS_BATCH_SIZE = 500;
const UNIFIED_TRANSACTIONS_FILTER_SCAN_MULTIPLIER = 5;

export async function fetchUnifiedTransactions({
  userId,
  creditDebitType,
  category,
  view,
  limit = 100,
  days,
  eligibleOnly,
  includeInstallments,
  groupId,
  excludeRegisteredSettlements,
  excludeInternalGroupTransfers,
}: FetchUnifiedTransactionsParams): Promise<UnifiedTransactionsResult> {
  const categoryFilterLabels = category
    ? getCategoryFilterLabels(category)
    : null;
  const shouldIncludePendingUncategorized =
    category !== null &&
    category !== undefined &&
    normalizeCategoryForDisplay(category) === "Outros";

  const categoryFilterWhere = categoryFilterLabels
    ? shouldIncludePendingUncategorized
      ? {
          OR: [{ category: { in: categoryFilterLabels } }, { category: null }],
        }
      : { category: { in: categoryFilterLabels } }
    : null;

  const appendAndFilter = (
    where: Prisma.UnifiedTransactionsWhereInput,
    filter: Prisma.UnifiedTransactionsWhereInput
  ) => {
    if (!where.AND) {
      where.AND = [filter];
      return;
    }

    if (Array.isArray(where.AND)) {
      where.AND = [...where.AND, filter];
      return;
    }

    where.AND = [where.AND, filter];
  };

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
    isBillPayment: false,
    isInvestment: false,
    OR: [{ sameHolder: false }, { category: { not: null } }],
    ...(excludeRegisteredSettlements
      ? {
          splitSettlement: null,
        }
      : {}),
  };

  if (effectiveView === "transactions") {
    if (eligibleOnly && !creditDebitType) {
      throw new UnifiedTransactionsError(
        "Parâmetro 'eligibleOnly' exige type=DEBITO ou type=CREDITO",
        400
      );
    }

    if (creditDebitType && isValidUnifiedTransactionType(creditDebitType)) {
      baseWhere.creditDebitType = creditDebitType;
    }

    if (categoryFilterWhere) {
      appendAndFilter(baseWhere, categoryFilterWhere);
    }

    if (eligibleOnly) {
      if (!includeInstallments) {
        baseWhere.isInstallment = false;
      }
      baseWhere.isBillPayment = false;
      baseWhere.isInvestment = false;
      baseWhere.creditDebitType = creditDebitType;
      baseWhere.NOT = {
        transactionSplits: { some: { voidedAt: null } },
      };
    }

    if (eligibleOnly && groupId) {
      baseWhere.transactionDateTime = {
        gte: subDays(new Date(), days ?? 90),
      };
    } else if (days) {
      baseWhere.transactionDate = {
        gte: subDays(new Date(), days),
      };
    }

    const safeLimit = Math.min(Math.max(limit, 1), 500);
    const shouldFilterInternalTransfers =
      eligibleOnly &&
      groupId &&
      excludeInternalGroupTransfers &&
      creditDebitType === "DEBITO";
    const transactionSelect = {
      id: true,
      transactionId: true,
      userId: true,
      transactionName: true,
      amount: true,
      brazilianAmount: true,
      transactionDate: true,
      transactionDateTime: true,
      category: true,
      creditDebitType: true,
      transactionType: true,
      sourceType: true,
      paymentType: true,
      currency: true,
      accountId: true,
      partieCnpjCpf: true,
    } satisfies Prisma.UnifiedTransactionsSelect;

    if (!shouldFilterInternalTransfers) {
      const transactions = await prisma.unifiedTransactions.findMany({
        where: baseWhere,
        orderBy: [{ transactionDate: "desc" }, { id: "desc" }],
        take: safeLimit,
        select: transactionSelect,
      });

      return {
        view: "transactions",
        data: {
          transactions: transactions.map(mapUnifiedTransactionToSerialized),
          totalTransactions: transactions.length,
        },
      };
    }

    const activeMembersByCpf = await buildActiveGroupMembersByCpf(groupId);
    const preFilterScanLimit = Math.min(
      5000,
      Math.max(
        UNIFIED_TRANSACTIONS_BATCH_SIZE * 2,
        safeLimit * UNIFIED_TRANSACTIONS_FILTER_SCAN_MULTIPLIER
      )
    );
    type FilteredTransactionRow = Prisma.UnifiedTransactionsGetPayload<{
      select: typeof transactionSelect;
    }>;
    const filteredTransactions: FilteredTransactionRow[] = [];
    let skip = 0;

    while (
      filteredTransactions.length < safeLimit &&
      skip < preFilterScanLimit
    ) {
      const batchTake = Math.min(
        UNIFIED_TRANSACTIONS_BATCH_SIZE,
        preFilterScanLimit - skip
      );
      if (batchTake <= 0) {
        break;
      }

      const batch = await prisma.unifiedTransactions.findMany({
        where: baseWhere,
        orderBy: [{ transactionDate: "desc" }, { id: "desc" }],
        skip,
        take: batchTake,
        select: transactionSelect,
      });

      if (batch.length === 0) {
        break;
      }

      const internalTransferMatches = findInternalGroupTransferMatches({
        transactions: batch,
        currentUserId: userId,
        activeMembersByCpf,
      });

      const eligibleBatch = batch.filter(
        transaction => !internalTransferMatches.has(transaction.id)
      );
      filteredTransactions.push(...eligibleBatch);
      skip += batch.length;

      if (batch.length < batchTake) {
        break;
      }
    }

    const eligibleTransactions = filteredTransactions.slice(0, safeLimit);

    return {
      view: "transactions",
      data: {
        transactions: eligibleTransactions.map(
          mapUnifiedTransactionToSerialized
        ),
        totalTransactions: eligibleTransactions.length,
      },
    };
  }

  if (!isValidUnifiedTransactionType(creditDebitType ?? null)) {
    throw new UnifiedTransactionsError(
      "Parâmetro 'type' deve ser 'DEBITO' ou 'CREDITO'",
      400
    );
  }

  // Buscar monthStartDay do usuário
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { monthStartDay: true },
  });
  const monthStartDay = user?.monthStartDay || 1;

  // Criar períodos customizados (6 meses)
  const periods = getCustomMonthPeriods(6, monthStartDay);
  // Definir limites de data alinhados aos períodos agregados
  const firstPeriodStart = periods[0]?.start || subMonths(new Date(), 5);
  const lastPeriodEnd = periods.at(-1)?.end || new Date();

  const whereClause: Prisma.UnifiedTransactionsWhereInput = {
    ...baseWhere,
    creditDebitType,
    transactionDate: {
      gte: firstPeriodStart,
      lte: lastPeriodEnd,
    },
  };

  if (categoryFilterWhere) {
    appendAndFilter(whereClause, categoryFilterWhere);
  }

  if (effectiveView === "category") {
    const safeCategoryLimit = Math.min(Math.max(limit, 1), 2000);
    const detailedTransactions = await prisma.unifiedTransactions.findMany({
      where: whereClause,
      select: {
        id: true,
        transactionId: true,
        transactionName: true,
        amount: true,
        brazilianAmount: true,
        transactionDate: true,
        transactionDateTime: true,
        category: true,
        creditDebitType: true,
        transactionType: true,
        sourceType: true,
        paymentType: true,
        currency: true,
        accountId: true,
      },
      orderBy: { transactionDate: "desc" },
      take: safeCategoryLimit,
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
      brazilianAmount: true,
      transactionDate: true,
      category: true,
    },
  });

  // Inicializar estruturas de dados com os períodos
  const monthlyTotals: Record<string, number> = {};
  const categoriesByMonth: Record<string, Record<string, number>> = {};
  const overallCategories: Record<string, number> = {};

  periods.forEach(period => {
    monthlyTotals[period.key] = 0;
    categoriesByMonth[period.key] = {};
  });

  // Agrupar transações pelos períodos
  transactions.forEach(transaction => {
    const txDate = new Date(transaction.transactionDate);

    // Encontrar o período correto
    const period = periods.find(p => txDate >= p.start && txDate <= p.end);

    if (period) {
      const amount = Math.abs(
        transaction.brazilianAmount ?? transaction.amount
      );
      const txnCategory = normalizeCategoryForDisplay(transaction.category);

      monthlyTotals[period.key] += amount;

      if (!categoriesByMonth[period.key][txnCategory]) {
        categoriesByMonth[period.key][txnCategory] = 0;
      }
      categoriesByMonth[period.key][txnCategory] += amount;

      overallCategories[txnCategory] =
        (overallCategories[txnCategory] || 0) + amount;
    }
  });

  // Converter para arrays, mantendo a ordem dos períodos
  const monthlyData = periods.map(period => ({
    month: period.start.toISOString(),
    label: period.label,
    total: monthlyTotals[period.key] || 0,
  }));

  const categoriesByMonthData = periods.map(period => ({
    month: period.start.toISOString(),
    label: period.label,
    categories: Object.entries(categoriesByMonth[period.key] || {})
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
