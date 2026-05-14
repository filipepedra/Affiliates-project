import { endOfDay, subDays, subMonths } from "date-fns";
import { ConsentStatus, type Prisma } from "@prisma/client";
import { fromZonedTime, toZonedTime } from "date-fns-tz";
import { prisma } from "@/lib/prisma";
import { SerializedTransaction } from "@/lib/serializers/transaction";
import {
  getCategoryFilterLabels,
  normalizeCategoryForDisplay,
} from "@/lib/categories/category-display";
import { BRAZIL_TIME_ZONE } from "@/lib/date-utils";
import {
  buildActiveGroupMembersByCpf,
  findInternalGroupTransferMatches,
} from "@/lib/expense-splitting/internal-group-transfer";
import {
  MAX_ACCOUNT_IDS_FILTER_COUNT,
  MAX_CREDIT_CARD_ACCOUNT_IDS_FILTER_COUNT,
  MAX_UNIFIED_TRANSACTIONS_CURSOR_BYTES,
  MAX_UNIFIED_TRANSACTIONS_DAYS,
  MAX_UNIFIED_TRANSACTIONS_FILTER_VALUE_BYTES,
} from "@/lib/unified-transactions-constants";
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
  | "category"
  | "chargeNumber"
  | "chargeIdentificator"
>;

export const UNIFIED_TRANSACTION_TYPES = ["DEBITO", "CREDITO"] as const;
export const UNIFIED_TRANSACTION_SOURCE_TYPES = [
  "account",
  "credit_card",
  "manual",
] as const;

export type UnifiedTransactionCreditDebitType =
  (typeof UNIFIED_TRANSACTION_TYPES)[number];
export type UnifiedTransactionSourceType =
  (typeof UNIFIED_TRANSACTION_SOURCE_TYPES)[number];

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
  totalTransactions?: number;
  pagination: {
    nextCursor: string | null;
    hasMore: boolean;
    limit: number;
  };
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

export function isValidUnifiedTransactionSourceType(
  value: string | null
): value is UnifiedTransactionSourceType {
  return (UNIFIED_TRANSACTION_SOURCE_TYPES as readonly string[]).includes(
    value ?? ""
  );
}

export interface UnifiedTransactionsQueryParams {
  creditDebitType?: UnifiedTransactionCreditDebitType;
  sourceType?: UnifiedTransactionSourceType;
  accountIds?: string[];
  category?: string | null;
  view?: UnifiedTransactionsView;
  limit?: number;
  cursor?: string;
  days?: number;
  eligibleOnly?: boolean;
  includeInstallments?: boolean;
  groupId?: string;
  excludeRegisteredSettlements?: boolean;
  excludeInternalGroupTransfers?: boolean;
  creditCardAccountId?: string;
  creditCardAccountIds?: string[];
  statementMode?: boolean;
  skipTotalCount?: boolean;
  knownTotalTransactions?: number;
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
  const sourceTypeParam = searchParams.get("sourceType");
  const accountIds = [
    ...new Set(searchParams.getAll("accountIds[]").filter(Boolean)),
  ];
  const category = searchParams.get("category");
  const viewParam = searchParams.get("view");
  const limitParam = searchParams.get("limit");
  const cursor = searchParams.get("cursor") ?? undefined;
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
  const creditCardAccountId =
    searchParams.get("creditCardAccountId") ?? undefined;
  const creditCardAccountIds = [
    ...new Set(searchParams.getAll("creditCardAccountIds[]").filter(Boolean)),
  ];
  const statementModeParam = searchParams.get("statementMode");
  const skipTotalCountParam = searchParams.get("skipTotalCount");
  const knownTotalTransactionsParam = searchParams.get(
    "knownTotalTransactions"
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
  const parsedKnownTotalTransactions =
    knownTotalTransactionsParam !== null
      ? Number.parseInt(knownTotalTransactionsParam, 10)
      : undefined;
  const knownTotalTransactions =
    typeof parsedKnownTotalTransactions === "number" &&
    Number.isFinite(parsedKnownTotalTransactions) &&
    parsedKnownTotalTransactions >= 0
      ? parsedKnownTotalTransactions
      : undefined;

  const hasExceededByteLength = (value: string, maxBytes: number) =>
    Buffer.byteLength(value, "utf8") > maxBytes;

  const validateStringLength = (
    value: string | undefined | null,
    paramName: string,
    maxBytes: number
  ): ParseUnifiedTransactionsResult | null => {
    if (!value || !hasExceededByteLength(value, maxBytes)) {
      return null;
    }

    return {
      ok: false,
      error: {
        status: 400,
        message: `Parâmetro '${paramName}' excede o limite de ${maxBytes} bytes`,
      },
    };
  };

  const validateArrayValuesLength = (
    values: string[],
    paramName: string,
    maxBytes: number
  ): ParseUnifiedTransactionsResult | null => {
    const oversizedValue = values.find(value =>
      hasExceededByteLength(value, maxBytes)
    );
    if (!oversizedValue) {
      return null;
    }

    return {
      ok: false,
      error: {
        status: 400,
        message: `Cada valor de '${paramName}' deve ter no máximo ${maxBytes} bytes`,
      },
    };
  };

  if (daysParam !== null && (!days || days <= 0)) {
    return {
      ok: false,
      error: {
        status: 400,
        message: "Parâmetro 'days' deve ser um número positivo",
      },
    };
  }

  if (days && days > MAX_UNIFIED_TRANSACTIONS_DAYS) {
    return {
      ok: false,
      error: {
        status: 400,
        message: `Parâmetro 'days' deve ser menor ou igual a ${MAX_UNIFIED_TRANSACTIONS_DAYS}`,
      },
    };
  }

  if (
    knownTotalTransactionsParam !== null &&
    knownTotalTransactions === undefined
  ) {
    return {
      ok: false,
      error: {
        status: 400,
        message:
          "Parâmetro 'knownTotalTransactions' deve ser um número inteiro maior ou igual a zero",
      },
    };
  }

  if (accountIds.length > MAX_ACCOUNT_IDS_FILTER_COUNT) {
    return {
      ok: false,
      error: {
        status: 400,
        message: `Parâmetro 'accountIds[]' suporta no máximo ${MAX_ACCOUNT_IDS_FILTER_COUNT} contas`,
      },
    };
  }

  const oversizedCursor = validateStringLength(
    cursor,
    "cursor",
    MAX_UNIFIED_TRANSACTIONS_CURSOR_BYTES
  );
  if (oversizedCursor) {
    return oversizedCursor;
  }

  const oversizedCategory = validateStringLength(
    category,
    "category",
    MAX_UNIFIED_TRANSACTIONS_FILTER_VALUE_BYTES
  );
  if (oversizedCategory) {
    return oversizedCategory;
  }

  const oversizedGroupId = validateStringLength(
    groupId,
    "groupId",
    MAX_UNIFIED_TRANSACTIONS_FILTER_VALUE_BYTES
  );
  if (oversizedGroupId) {
    return oversizedGroupId;
  }

  const oversizedAccountIds = validateArrayValuesLength(
    accountIds,
    "accountIds[]",
    MAX_UNIFIED_TRANSACTIONS_FILTER_VALUE_BYTES
  );
  if (oversizedAccountIds) {
    return oversizedAccountIds;
  }

  const oversizedCreditCardAccountId = validateStringLength(
    creditCardAccountId,
    "creditCardAccountId",
    MAX_UNIFIED_TRANSACTIONS_FILTER_VALUE_BYTES
  );
  if (oversizedCreditCardAccountId) {
    return oversizedCreditCardAccountId;
  }

  const oversizedCreditCardAccountIds = validateArrayValuesLength(
    creditCardAccountIds,
    "creditCardAccountIds[]",
    MAX_UNIFIED_TRANSACTIONS_FILTER_VALUE_BYTES
  );
  if (oversizedCreditCardAccountIds) {
    return oversizedCreditCardAccountIds;
  }

  if (creditCardAccountIds.length > MAX_CREDIT_CARD_ACCOUNT_IDS_FILTER_COUNT) {
    return {
      ok: false,
      error: {
        status: 400,
        message: `Parâmetro 'creditCardAccountIds[]' suporta no máximo ${MAX_CREDIT_CARD_ACCOUNT_IDS_FILTER_COUNT} contas`,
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
  const statementMode = parseBooleanFlag(statementModeParam, "statementMode");
  if (!statementMode.ok) {
    return statementMode;
  }

  const statementModeFlag = statementMode.value;
  const skipTotalCount = parseBooleanFlag(
    skipTotalCountParam,
    "skipTotalCount"
  );
  if (!skipTotalCount.ok) {
    return skipTotalCount;
  }

  const skipTotalCountFlag = skipTotalCount.value;

  const hasTypeParam = creditDebitTypeParam !== null;
  const isTypeValid = isValidUnifiedTransactionType(creditDebitTypeParam);
  const hasSourceTypeParam = sourceTypeParam !== null;
  const isSourceTypeValid =
    isValidUnifiedTransactionSourceType(sourceTypeParam);

  if (hasSourceTypeParam && !isSourceTypeValid) {
    return {
      ok: false,
      error: {
        status: 400,
        message:
          "Parâmetro 'sourceType' deve ser 'account', 'credit_card' ou 'manual'",
      },
    };
  }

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
        sourceType: isSourceTypeValid
          ? (sourceTypeParam as UnifiedTransactionSourceType)
          : undefined,
        accountIds,
        category,
        view,
        limit,
        cursor,
        days,
        eligibleOnly,
        includeInstallments: includeInstallmentsFlag,
        groupId,
        excludeRegisteredSettlements: excludeRegisteredSettlementsFlag,
        excludeInternalGroupTransfers: excludeInternalGroupTransfersFlag,
        skipTotalCount: skipTotalCountFlag,
        knownTotalTransactions,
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

  const resolvedCreditCardAccountIds =
    creditCardAccountIds.length > 0
      ? creditCardAccountIds
      : creditCardAccountId
        ? [creditCardAccountId]
        : [];
  const resolvedCreditCardAccountId =
    resolvedCreditCardAccountIds[0] ?? creditCardAccountId;

  if (statementModeFlag && resolvedCreditCardAccountIds.length === 0) {
    return {
      ok: false,
      error: {
        status: 400,
        message:
          "Parâmetro 'creditCardAccountId' ou 'creditCardAccountIds[]' é obrigatório quando statementMode=1",
      },
    };
  }

  return {
    ok: true,
    params: {
      creditDebitType: resolvedCreditDebitType,
      sourceType: isSourceTypeValid
        ? (sourceTypeParam as UnifiedTransactionSourceType)
        : undefined,
      accountIds,
      category,
      view,
      limit,
      cursor,
      days,
      eligibleOnly,
      includeInstallments: includeInstallmentsFlag,
      groupId,
      excludeRegisteredSettlements: excludeRegisteredSettlementsFlag,
      excludeInternalGroupTransfers: excludeInternalGroupTransfersFlag,
      creditCardAccountId: resolvedCreditCardAccountId,
      creditCardAccountIds: resolvedCreditCardAccountIds,
      statementMode: statementModeFlag,
      skipTotalCount: skipTotalCountFlag,
      knownTotalTransactions,
    },
  };
}

type InstallmentSummaryMap = Map<string, { count: number; total: number }>;

function getStatementCutoffInBrazil(now: Date = new Date()) {
  const nowInBrazil = toZonedTime(now, BRAZIL_TIME_ZONE);
  return fromZonedTime(endOfDay(nowInBrazil), BRAZIL_TIME_ZONE);
}

function getInstallmentSummaryKey(
  accountId: string,
  chargeIdentificator: number
) {
  return `${accountId}:${chargeIdentificator}`;
}

async function buildInstallmentSummaryByKey(
  userId: string,
  transactions: Array<
    Prisma.UnifiedTransactionsGetPayload<{
      select: PrismaTransactionSelection;
    }>
  >
): Promise<InstallmentSummaryMap> {
  const keys = transactions
    .filter(
      transaction =>
        transaction.accountId !== null &&
        transaction.accountId !== undefined &&
        transaction.chargeIdentificator !== null &&
        transaction.chargeIdentificator !== undefined &&
        transaction.chargeNumber !== null &&
        transaction.chargeNumber !== undefined
    )
    .map(transaction => ({
      accountId: transaction.accountId!,
      chargeIdentificator: transaction.chargeIdentificator!,
    }));

  if (keys.length === 0) {
    return new Map();
  }

  const accountIds = [...new Set(keys.map(key => key.accountId))];
  const chargeIdentificators = [
    ...new Set(keys.map(key => key.chargeIdentificator)),
  ];

  const groupedInstallments = await prisma.unifiedTransactions.groupBy({
    by: ["accountId", "chargeIdentificator"],
    where: {
      userId,
      sourceType: "credit_card",
      accountId: { in: accountIds },
      chargeIdentificator: { in: chargeIdentificators },
      chargeNumber: { not: null },
    },
    _count: { id: true },
    _max: { chargeNumber: true },
  });

  const summaryByKey: InstallmentSummaryMap = new Map();
  for (const groupedInstallment of groupedInstallments) {
    if (
      groupedInstallment.accountId === null ||
      groupedInstallment.chargeIdentificator === null ||
      groupedInstallment._max.chargeNumber === null
    ) {
      continue;
    }

    summaryByKey.set(
      getInstallmentSummaryKey(
        groupedInstallment.accountId,
        groupedInstallment.chargeIdentificator
      ),
      {
        count: groupedInstallment._count.id,
        total: groupedInstallment._max.chargeNumber,
      }
    );
  }

  return summaryByKey;
}

function buildInstallmentMetadata(
  transaction: Prisma.UnifiedTransactionsGetPayload<{
    select: PrismaTransactionSelection;
  }>,
  installmentSummaryByKey: InstallmentSummaryMap
): SerializedTransaction["installment"] {
  if (
    transaction.chargeNumber === null ||
    transaction.chargeNumber === undefined
  ) {
    return null;
  }

  const current = transaction.chargeNumber;
  if (
    transaction.accountId === null ||
    transaction.accountId === undefined ||
    transaction.chargeIdentificator === null ||
    transaction.chargeIdentificator === undefined
  ) {
    return {
      current,
      total: null,
      label: `Parcela ${current}`,
    };
  }

  const summary = installmentSummaryByKey.get(
    getInstallmentSummaryKey(
      transaction.accountId,
      transaction.chargeIdentificator
    )
  );
  const hasReliableTotal =
    summary !== undefined && summary.count >= 2 && summary.total >= current;
  const total = hasReliableTotal ? summary.total : null;

  return {
    current,
    total,
    label: total ? `${current}/${total}` : `Parcela ${current}`,
  };
}

function mapUnifiedTransactionToSerialized(
  transaction: Prisma.UnifiedTransactionsGetPayload<{
    select: PrismaTransactionSelection;
  }>,
  installmentSummaryByKey: InstallmentSummaryMap = new Map()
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
    category: transaction.category ?? null,
    installment: buildInstallmentMetadata(transaction, installmentSummaryByKey),
    creditDebitType:
      transaction.creditDebitType as SerializedTransaction["creditDebitType"],
    dateTime: transaction.transactionDate,
    counterparty: undefined,
  };
}

interface FetchUnifiedTransactionsParams {
  userId: string;
  creditDebitType?: UnifiedTransactionCreditDebitType;
  sourceType?: UnifiedTransactionSourceType;
  accountIds?: string[];
  category?: string | null;
  view?: UnifiedTransactionsView;
  limit?: number;
  cursor?: string;
  days?: number;
  eligibleOnly?: boolean;
  includeInstallments?: boolean;
  groupId?: string;
  excludeRegisteredSettlements?: boolean;
  excludeInternalGroupTransfers?: boolean;
  creditCardAccountId?: string;
  creditCardAccountIds?: string[];
  statementMode?: boolean;
  skipTotalCount?: boolean;
  knownTotalTransactions?: number;
  monthStartDay?: number;
  verifiedCreditCardAccountIds?: string[];
}

const UNIFIED_TRANSACTIONS_BATCH_SIZE = 500;

type UnifiedTransactionsCursor = {
  transactionDate: string;
  id: string;
};

type TransactionCursorRow = {
  id: string;
  transactionDate: Date;
};

async function resolveAccessibleAccountDbIds(
  userId: string,
  accountDbIds: string[] | undefined
) {
  if (!accountDbIds || accountDbIds.length === 0) {
    return accountDbIds;
  }

  const accessibleAccounts = await prisma.userAccountAccess.findMany({
    where: {
      userId,
      accountDbId: {
        in: accountDbIds,
      },
      consent: {
        status: ConsentStatus.AUTHORISED,
      },
    },
    select: {
      accountDbId: true,
    },
  });

  const accessibleAccountDbIds = new Set(
    accessibleAccounts.map(access => access.accountDbId)
  );

  return accountDbIds.filter(accountDbId =>
    accessibleAccountDbIds.has(accountDbId)
  );
}

export async function resolveAccessibleCreditCardAccountIds(
  userId: string,
  creditCardAccountIds: string[] | undefined
) {
  if (!creditCardAccountIds || creditCardAccountIds.length === 0) {
    return creditCardAccountIds;
  }

  const accessibleCreditCards = await prisma.creditCard.findMany({
    where: {
      userId,
      creditCardAccountId: {
        in: creditCardAccountIds,
      },
      consent: {
        status: ConsentStatus.AUTHORISED,
      },
    },
    select: {
      creditCardAccountId: true,
    },
  });

  const accessibleCreditCardIds = new Set(
    accessibleCreditCards.map(card => card.creditCardAccountId)
  );

  return creditCardAccountIds.filter(creditCardAccountId =>
    accessibleCreditCardIds.has(creditCardAccountId)
  );
}

function encodeUnifiedTransactionsCursor(
  value: UnifiedTransactionsCursor
): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function decodeUnifiedTransactionsCursor(
  cursor: string
): UnifiedTransactionsCursor {
  try {
    const parsed = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8")
    ) as Partial<UnifiedTransactionsCursor>;

    if (
      typeof parsed?.id !== "string" ||
      typeof parsed?.transactionDate !== "string"
    ) {
      throw new Error("invalid cursor payload");
    }

    if (Number.isNaN(new Date(parsed.transactionDate).getTime())) {
      throw new Error("invalid cursor date");
    }

    return {
      id: parsed.id,
      transactionDate: parsed.transactionDate,
    };
  } catch {
    throw new UnifiedTransactionsError("Cursor inválido", 400);
  }
}

function buildTransactionsPagination<T extends TransactionCursorRow>(
  transactions: T[],
  limit: number
) {
  const hasMore = transactions.length > limit;
  const pageTransactions = hasMore
    ? transactions.slice(0, limit)
    : transactions;
  const lastTransaction = pageTransactions.at(-1);

  return {
    pageTransactions,
    pagination: {
      hasMore,
      nextCursor:
        hasMore && lastTransaction
          ? encodeUnifiedTransactionsCursor({
              transactionDate: lastTransaction.transactionDate.toISOString(),
              id: lastTransaction.id,
            })
          : null,
      limit,
    },
  };
}

export async function fetchUnifiedTransactions({
  userId,
  creditDebitType,
  sourceType,
  accountIds,
  category,
  view,
  limit = 100,
  cursor,
  days,
  eligibleOnly,
  includeInstallments,
  groupId,
  excludeRegisteredSettlements,
  excludeInternalGroupTransfers,
  creditCardAccountId,
  creditCardAccountIds,
  statementMode,
  skipTotalCount,
  knownTotalTransactions,
  monthStartDay: providedMonthStartDay,
  verifiedCreditCardAccountIds,
}: FetchUnifiedTransactionsParams): Promise<UnifiedTransactionsResult> {
  const categoryFilterLabels = category
    ? getCategoryFilterLabels(category)
    : null;
  const accessibleAccountIds = await resolveAccessibleAccountDbIds(
    userId,
    accountIds
  );
  const requestedCreditCardAccountIds =
    creditCardAccountIds && creditCardAccountIds.length > 0
      ? creditCardAccountIds
      : creditCardAccountId
        ? [creditCardAccountId]
        : undefined;
  const accessibleCreditCardAccountIds =
    verifiedCreditCardAccountIds ??
    (await resolveAccessibleCreditCardAccountIds(
      userId,
      requestedCreditCardAccountIds
    ));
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

    if (statementMode) {
      if (
        !accessibleCreditCardAccountIds ||
        accessibleCreditCardAccountIds.length === 0
      ) {
        throw new UnifiedTransactionsError(
          "Parâmetro 'creditCardAccountId' ou 'creditCardAccountIds[]' é obrigatório quando statementMode=1",
          400
        );
      }

      baseWhere.sourceType = "credit_card";
      baseWhere.accountId = {
        in: accessibleCreditCardAccountIds,
      };
    }

    if (creditDebitType && isValidUnifiedTransactionType(creditDebitType)) {
      baseWhere.creditDebitType = creditDebitType;
    }

    if (
      !statementMode &&
      sourceType &&
      isValidUnifiedTransactionSourceType(sourceType)
    ) {
      baseWhere.sourceType = sourceType;
    }

    if (
      !statementMode &&
      accountIds &&
      accountIds.length > 0 &&
      (!accessibleAccountIds || accessibleAccountIds.length === 0)
    ) {
      throw new UnifiedTransactionsError(
        "Parâmetro 'accountIds[]' inválido",
        400
      );
    }

    if (
      !statementMode &&
      accessibleAccountIds &&
      accessibleAccountIds.length > 0
    ) {
      baseWhere.accountDbId = {
        in: accessibleAccountIds,
      };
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

    if (statementMode) {
      const existingTransactionDateFilter =
        baseWhere.transactionDate &&
        typeof baseWhere.transactionDate === "object" &&
        !Array.isArray(baseWhere.transactionDate)
          ? baseWhere.transactionDate
          : {};
      baseWhere.transactionDate = {
        ...existingTransactionDateFilter,
        lte: getStatementCutoffInBrazil(),
      };
    }

    const safeLimit = Math.min(Math.max(limit, 1), 500);
    const decodedCursor = cursor
      ? decodeUnifiedTransactionsCursor(cursor)
      : undefined;
    const countWhere: Prisma.UnifiedTransactionsWhereInput = {
      ...baseWhere,
      ...(Array.isArray(baseWhere.AND) ? { AND: [...baseWhere.AND] } : {}),
    };

    if (decodedCursor) {
      const cursorDate = new Date(decodedCursor.transactionDate);
      appendAndFilter(baseWhere, {
        OR: [
          { transactionDate: { lt: cursorDate } },
          {
            AND: [
              { transactionDate: cursorDate },
              { id: { lt: decodedCursor.id } },
            ],
          },
        ],
      });
    }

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
      chargeNumber: true,
      chargeIdentificator: true,
    } satisfies Prisma.UnifiedTransactionsSelect;

    if (!shouldFilterInternalTransfers) {
      const shouldReuseKnownTotalCount =
        Boolean(skipTotalCount) &&
        Boolean(decodedCursor) &&
        typeof knownTotalTransactions === "number";
      const transactionsWithLookahead =
        await prisma.unifiedTransactions.findMany({
          where: baseWhere,
          orderBy: [{ transactionDate: "desc" }, { id: "desc" }],
          take: safeLimit + 1,
          select: transactionSelect,
        });
      const totalTransactions = shouldReuseKnownTotalCount
        ? knownTotalTransactions
        : skipTotalCount
          ? undefined
          : await prisma.unifiedTransactions.count({ where: countWhere });
      const { pageTransactions, pagination } = buildTransactionsPagination(
        transactionsWithLookahead,
        safeLimit
      );
      const installmentSummaryByKey = await buildInstallmentSummaryByKey(
        userId,
        pageTransactions
      );

      return {
        view: "transactions",
        data: {
          transactions: pageTransactions.map(transaction =>
            mapUnifiedTransactionToSerialized(
              transaction,
              installmentSummaryByKey
            )
          ),
          totalTransactions,
          pagination,
        },
      };
    }

    const activeMembersByCpf = await buildActiveGroupMembersByCpf(groupId);
    type FilteredTransactionRow = Prisma.UnifiedTransactionsGetPayload<{
      select: typeof transactionSelect;
    }>;
    const getEligibleBatch = (batch: FilteredTransactionRow[]) => {
      const internalTransferMatches = findInternalGroupTransferMatches({
        transactions: batch,
        currentUserId: userId,
        activeMembersByCpf,
      });

      return batch.filter(
        transaction => !internalTransferMatches.has(transaction.id)
      );
    };

    const collectEligibleTransactions = async ({
      where,
      stopAfter,
    }: {
      where: Prisma.UnifiedTransactionsWhereInput;
      stopAfter?: number;
    }) => {
      const collectedTransactions: FilteredTransactionRow[] = [];
      let totalEligibleTransactions = 0;
      let skip = 0;

      while (
        stopAfter === undefined ||
        collectedTransactions.length < stopAfter
      ) {
        const batch = await prisma.unifiedTransactions.findMany({
          where,
          orderBy: [{ transactionDate: "desc" }, { id: "desc" }],
          skip,
          take: UNIFIED_TRANSACTIONS_BATCH_SIZE,
          select: transactionSelect,
        });

        if (batch.length === 0) {
          break;
        }

        const eligibleBatch = getEligibleBatch(batch);
        totalEligibleTransactions += eligibleBatch.length;

        if (stopAfter !== undefined) {
          const remainingTransactions =
            stopAfter - collectedTransactions.length;
          if (remainingTransactions > 0) {
            collectedTransactions.push(
              ...eligibleBatch.slice(0, remainingTransactions)
            );
          }
        }

        skip += batch.length;

        if (batch.length < UNIFIED_TRANSACTIONS_BATCH_SIZE) {
          break;
        }
      }

      return {
        transactions: collectedTransactions,
        totalTransactions: totalEligibleTransactions,
      };
    };
    const shouldReuseKnownTotalCount =
      Boolean(skipTotalCount) &&
      Boolean(decodedCursor) &&
      typeof knownTotalTransactions === "number";
    const pageCandidateTransactions = await collectEligibleTransactions({
      where: baseWhere,
      stopAfter: safeLimit + 1,
    });
    const totalTransactions = shouldReuseKnownTotalCount
      ? knownTotalTransactions
      : skipTotalCount
        ? undefined
        : (
            await collectEligibleTransactions({
              where: countWhere,
            })
          ).totalTransactions;

    const { pageTransactions, pagination } = buildTransactionsPagination(
      pageCandidateTransactions.transactions,
      safeLimit
    );
    const installmentSummaryByKey = await buildInstallmentSummaryByKey(
      userId,
      pageTransactions
    );

    return {
      view: "transactions",
      data: {
        transactions: pageTransactions.map(transaction =>
          mapUnifiedTransactionToSerialized(
            transaction,
            installmentSummaryByKey
          )
        ),
        totalTransactions,
        pagination,
      },
    };
  }

  if (!isValidUnifiedTransactionType(creditDebitType ?? null)) {
    throw new UnifiedTransactionsError(
      "Parâmetro 'type' deve ser 'DEBITO' ou 'CREDITO'",
      400
    );
  }

  // Read monthStartDay once so summary/category windows align with billing cycles.
  const monthStartDay =
    providedMonthStartDay ??
    (
      await prisma.user.findUnique({
        where: { id: userId },
        select: { monthStartDay: true },
      })
    )?.monthStartDay ??
    1;

  // Build the six custom monthly periods used by the aggregate views.
  const periods = getCustomMonthPeriods(6, monthStartDay);
  // Use the first/last period bounds so every aggregate query matches the UI.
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
        chargeNumber: true,
        chargeIdentificator: true,
      },
      orderBy: { transactionDate: "desc" },
      take: safeCategoryLimit,
    });
    const installmentSummaryByKey = await buildInstallmentSummaryByKey(
      userId,
      detailedTransactions
    );

    return {
      view: "category",
      data: {
        transactions: detailedTransactions.map(transaction =>
          mapUnifiedTransactionToSerialized(
            transaction,
            installmentSummaryByKey
          )
        ),
        totalTransactions: detailedTransactions.length,
        pagination: {
          nextCursor: null,
          hasMore: false,
          limit: safeCategoryLimit,
        },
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

  // Initialize result buckets for every requested period.
  const monthlyTotals: Record<string, number> = {};
  const categoriesByMonth: Record<string, Record<string, number>> = {};
  const overallCategories: Record<string, number> = {};

  periods.forEach(period => {
    monthlyTotals[period.key] = 0;
    categoriesByMonth[period.key] = {};
  });

  // Assign each transaction to its matching custom period bucket.
  transactions.forEach(transaction => {
    const txDate = new Date(transaction.transactionDate);

    // Find the custom period that owns the current transaction date.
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

  // Convert period dictionaries back into ordered response arrays.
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
