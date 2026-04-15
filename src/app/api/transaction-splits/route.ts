import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import * as Sentry from "@sentry/nextjs";
import { createHash } from "crypto";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { createTransactionSplitSchema } from "@/lib/validations/transaction-splits";
import { createManualTransactionWithProjection } from "@/lib/manual-transactions";
import type { ManualTransactionCreateInput } from "@/lib/validations/manual-transactions";
import { buildGroupMonthlySummary } from "@/lib/expense-splitting/group-monthly-summary";
import { buildSplitBalances } from "@/lib/expense-splitting/split-balances";
import {
  getSplitBalanceWindow,
  maybeCreateSplitBalanceCheckpoint,
  rollbackSplitBalanceCheckpointsAfter,
} from "@/lib/expense-splitting/split-balance-checkpoints";
import { getCustomMonthPeriods } from "@/lib/transactions/date-utils";
import {
  assertEligibleUnifiedTransaction,
  calculateShareAmounts,
  calculateShareBpsFromWeights,
  toCents,
  TransactionSplitEligibilityError,
  TOTAL_BASIS_POINTS,
} from "@/lib/transaction-splits";
import { EXPENSE_SPLIT_ERROR_CODES } from "@/lib/expense-splitting/error-codes";

export const dynamic = "force-dynamic";

const SPLIT_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const SPLIT_RATE_LIMIT_MAX = 20;
const SPLIT_CREATE_TRANSACTION_TIMEOUT_MS = 15_000;
const SPLIT_CREATE_TRANSACTION_MAX_WAIT_MS = 5_000;

function parseHistoryDateParam(value: string | null): Date | null {
  if (!value) {
    return null;
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return parsed;
}

function hashGroupId(groupId: string) {
  return createHash("sha256").update(groupId).digest("hex").slice(0, 16);
}

function hashUserId(userId: string) {
  return createHash("sha256").update(userId).digest("hex").slice(0, 16);
}

function compareStringsAscending(a: string, b: string) {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function sortParticipantsByUserId<T extends { userId: string }>(
  items: T[]
): T[] {
  return [...items].sort((a, b) => compareStringsAscending(a.userId, b.userId));
}

function bucketAmountCents(
  amountCents: number
): "<100" | "100-10000" | ">10000" {
  if (amountCents < 100) {
    return "<100";
  }
  if (amountCents <= 10000) {
    return "100-10000";
  }
  return ">10000";
}

type TransactionSplitPaginationCursor = {
  transactionDateTime: Date;
  id: string;
};

type TransactionSplitCursorSource = {
  id: string;
  unifiedTransaction: {
    transactionDateTime: Date;
  };
};

function encodeTransactionSplitCursor(split: TransactionSplitCursorSource) {
  return Buffer.from(
    JSON.stringify({
      transactionDateTime:
        split.unifiedTransaction.transactionDateTime.toISOString(),
      id: split.id,
    }),
    "utf8"
  ).toString("base64url");
}

function extractTransactionSplitCursorSource(
  split: unknown
): TransactionSplitCursorSource | null {
  if (typeof split !== "object" || split === null) {
    return null;
  }

  const splitObject = split as {
    id?: unknown;
    unifiedTransaction?: unknown;
  };
  if (typeof splitObject.id !== "string") {
    return null;
  }

  if (
    typeof splitObject.unifiedTransaction !== "object" ||
    splitObject.unifiedTransaction === null
  ) {
    return null;
  }

  const unifiedTransaction = splitObject.unifiedTransaction as {
    transactionDateTime?: unknown;
  };
  if (!(unifiedTransaction.transactionDateTime instanceof Date)) {
    return null;
  }

  return {
    id: splitObject.id,
    unifiedTransaction: {
      transactionDateTime: unifiedTransaction.transactionDateTime,
    },
  };
}

function decodeTransactionSplitCursor(
  cursor: string
): TransactionSplitPaginationCursor | null {
  try {
    const parsed = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8")
    ) as Partial<{
      transactionDateTime: string;
      id: string;
    }>;

    if (
      typeof parsed !== "object" ||
      parsed === null ||
      typeof parsed.transactionDateTime !== "string" ||
      typeof parsed.id !== "string" ||
      parsed.id.trim().length === 0 ||
      parsed.id.trim().length > 64
    ) {
      return null;
    }

    const transactionDateTime = new Date(parsed.transactionDateTime);
    if (Number.isNaN(transactionDateTime.getTime())) {
      return null;
    }

    return {
      transactionDateTime,
      id: parsed.id.trim(),
    };
  } catch {
    return null;
  }
}

function buildTransactionSplitCursorWhere(
  cursor: TransactionSplitPaginationCursor
): Prisma.TransactionSplitWhereInput {
  return {
    OR: [
      {
        unifiedTransaction: {
          transactionDateTime: {
            lt: cursor.transactionDateTime,
          },
        },
      },
      {
        unifiedTransaction: {
          transactionDateTime: {
            equals: cursor.transactionDateTime,
          },
        },
        id: {
          lt: cursor.id,
        },
      },
    ],
  };
}

export async function GET(request: NextRequest) {
  const authResult = await requireUser({ request });
  if ("error" in authResult) {
    return authResult.error;
  }

  const { user } = authResult;
  const { searchParams } = new URL(request.url);
  const groupId = searchParams.get("groupId") ?? undefined;
  const daysParam = searchParams.get("days");
  const days = daysParam ? parseInt(daysParam, 10) : undefined;
  let daysWindowStart: Date | undefined;
  const rawView = searchParams.get("view");
  const isValidView =
    rawView === null ||
    rawView === "active" ||
    rawView === "ids" ||
    rawView === "summary" ||
    rawView === "balances" ||
    rawView === "history" ||
    rawView === "checkpoint";

  if (!isValidView) {
    return NextResponse.json(
      { success: false, error: "Parâmetros inválidos" },
      { status: 400 }
    );
  }

  const view = rawView === null ? "active" : rawView;

  // Pagination parameters
  const limit = Math.min(
    Math.max(1, parseInt(searchParams.get("limit") ?? "20", 10) || 20),
    100
  );
  const rawCursor = searchParams.get("cursor");
  const paginationCursor =
    rawCursor && (view === "active" || view === "history" || view === "ids")
      ? decodeTransactionSplitCursor(rawCursor)
      : null;
  const historyEndAtParam = searchParams.get("historyEndAt");
  const historyStartAfterParam = searchParams.get("historyStartAfter");
  const hasHistoryRangeParams =
    Boolean(historyEndAtParam) || Boolean(historyStartAfterParam);
  const historyEndAt = parseHistoryDateParam(historyEndAtParam);
  const historyStartAfter = parseHistoryDateParam(historyStartAfterParam);

  if (
    rawCursor &&
    (view === "active" || view === "history" || view === "ids") &&
    !paginationCursor
  ) {
    console.warn("[transaction-splits][pagination] Invalid cursor param", {
      view,
      groupIdHash: groupId ? hashGroupId(groupId) : null,
      userIdHash: hashUserId(user.id),
    });
    return NextResponse.json(
      { success: false, error: "Cursor inválido" },
      { status: 400 }
    );
  }

  if (view === "history" && hasHistoryRangeParams) {
    if (historyEndAtParam && !historyEndAt) {
      console.warn("[transaction-splits][history] Invalid historyEndAt param", {
        groupId,
        userId: user.id,
      });
      return NextResponse.json(
        { success: false, error: "Parâmetro de histórico inválido" },
        { status: 400 }
      );
    }

    if (historyStartAfterParam && !historyStartAfter) {
      console.warn(
        "[transaction-splits][history] Invalid historyStartAfter param",
        {
          groupId,
          userId: user.id,
        }
      );
      return NextResponse.json(
        { success: false, error: "Parâmetro de histórico inválido" },
        { status: 400 }
      );
    }

    if (
      historyEndAt &&
      historyStartAfter &&
      historyStartAfter >= historyEndAt
    ) {
      console.warn("[transaction-splits][history] Invalid history range", {
        groupId,
        userId: user.id,
      });
      return NextResponse.json(
        { success: false, error: "Parâmetro de histórico inválido" },
        { status: 400 }
      );
    }
  }

  const where: Prisma.TransactionSplitWhereInput = {
    voidedAt: null,
    ...(groupId ? { groupId } : {}),
    group: {
      members: {
        some: { userId: user.id, status: "ACTIVE" },
      },
    },
  };

  if (Number.isFinite(days) && days && days > 0) {
    const windowStart = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    daysWindowStart = windowStart;
    where.unifiedTransaction = {
      transactionDateTime: { gte: windowStart },
    };
  }

  if (view === "summary") {
    if (!groupId) {
      return NextResponse.json(
        { success: false, error: "Grupo inválido" },
        { status: 400 }
      );
    }

    try {
      const currentUser = await prisma.user.findUnique({
        where: { id: user.id },
        select: { monthStartDay: true },
      });
      const monthStartDay = currentUser?.monthStartDay ?? 1;
      const periods = getCustomMonthPeriods(6, monthStartDay);
      const earliestPeriodStart = periods[0]?.start ?? new Date(0);
      const summaryWindowStart =
        daysWindowStart && daysWindowStart > earliestPeriodStart
          ? daysWindowStart
          : earliestPeriodStart;

      if (!currentUser) {
        console.warn(
          "[transaction-splits][summary] User not found, using default monthStartDay=1",
          { userId: user.id, groupId }
        );
      }

      const splits = await prisma.transactionSplit.findMany({
        where: {
          ...where,
          unifiedTransaction: {
            transactionDateTime: { gte: summaryWindowStart },
          },
        },
        select: {
          id: true,
          unifiedTransactionId: true,
          unifiedTransaction: {
            select: {
              transactionDateTime: true,
              creditDebitType: true,
            },
          },
          participants: {
            select: {
              userId: true,
              shareAmountCents: true,
            },
          },
        },
      });

      const summary = buildGroupMonthlySummary({
        splits: splits.map(split => ({
          id: split.id,
          unifiedTransactionId: split.unifiedTransactionId,
          transactionDateTime: split.unifiedTransaction.transactionDateTime,
          creditDebitType: split.unifiedTransaction.creditDebitType,
          participants: split.participants,
        })),
        currentUserId: user.id,
        monthStartDay,
      });

      return NextResponse.json({
        success: true,
        data: summary,
      });
    } catch (error) {
      Sentry.captureException(error, {
        tags: {
          action: "transaction_splits_summary",
        },
        extra: {
          groupId,
        },
      });

      return NextResponse.json(
        { success: false, error: "Erro ao buscar resumo dos gastos" },
        { status: 500 }
      );
    }
  }

  if (view === "balances") {
    if (!groupId) {
      return NextResponse.json(
        { success: false, error: "Grupo inválido" },
        { status: 400 }
      );
    }

    let splitCount = 0;
    let settlementCount = 0;
    let activeMemberCount = 0;

    try {
      const [hasActiveMembership, { activeWindowCreatedAfter }] =
        await Promise.all([
          prisma.splitGroupMember.findFirst({
            where: {
              groupId,
              userId: user.id,
              status: "ACTIVE",
              group: {
                deletedAt: null,
              },
            },
            select: { id: true },
          }),
          getSplitBalanceWindow(prisma, groupId),
        ]);

      if (!hasActiveMembership) {
        return NextResponse.json({
          success: true,
          data: {
            transfers: [],
            currentUserPayableTransfers: [],
            currentUserBalanceView: {
              youOweTotalCents: 0,
              owedToYouTotalCents: 0,
              youOwe: [],
              owedToYou: [],
              isSettledForCurrentUser: true,
            },
          },
        });
      }

      const [splits, settlements, activeMembers] = await Promise.all([
        prisma.transactionSplit.findMany({
          where: {
            groupId,
            voidedAt: null,
            ...(activeWindowCreatedAfter
              ? { createdAt: { gt: activeWindowCreatedAfter } }
              : {}),
          },
          select: {
            unifiedTransaction: {
              select: {
                userId: true,
                creditDebitType: true,
              },
            },
            participants: {
              select: {
                userId: true,
                shareAmountCents: true,
              },
            },
          },
        }),
        prisma.splitSettlement.findMany({
          where: {
            groupId,
            ...(activeWindowCreatedAfter
              ? { createdAt: { gt: activeWindowCreatedAfter } }
              : {}),
          },
          select: {
            payerUserId: true,
            recipientUserId: true,
            amountCents: true,
          },
        }),
        prisma.splitGroupMember.findMany({
          where: {
            groupId,
            status: "ACTIVE",
          },
          select: {
            userId: true,
            user: {
              select: {
                id: true,
                name: true,
                imageUrl: true,
              },
            },
          },
        }),
      ]);
      splitCount = splits.length;
      settlementCount = settlements.length;
      activeMemberCount = activeMembers.length;

      const membersById = Object.fromEntries(
        activeMembers.map(member => [
          member.userId,
          {
            id: member.user.id,
            name: member.user.name,
            imageUrl: member.user.imageUrl,
          },
        ])
      );

      const balances = buildSplitBalances({
        splits,
        settlements,
        currentUserId: user.id,
        membersById,
      });

      return NextResponse.json({
        success: true,
        data: balances,
      });
    } catch (error) {
      Sentry.captureException(error, {
        tags: {
          action: "transaction_splits_balances",
        },
        extra: {
          groupId,
          splitCount,
          settlementCount,
          activeMemberCount,
        },
      });

      console.error(
        "[transaction-splits][balances] Failed to compute balances",
        {
          groupId,
          userId: user.id,
          splitCount,
          settlementCount,
          activeMemberCount,
        }
      );

      return NextResponse.json(
        { success: false, error: "Erro ao buscar saldo de divisão" },
        { status: 500 }
      );
    }
  }

  if (view === "checkpoint") {
    if (!groupId) {
      return NextResponse.json(
        { success: false, error: "Grupo inválido" },
        { status: 400 }
      );
    }

    try {
      const hasActiveMembership = await prisma.splitGroupMember.findFirst({
        where: {
          groupId,
          userId: user.id,
          status: "ACTIVE",
          group: {
            deletedAt: null,
          },
        },
        select: { id: true },
      });

      if (!hasActiveMembership) {
        return NextResponse.json({
          success: true,
          data: {
            latestCheckpointAt: null,
            historicalSplitCount: 0,
            checkpoints: [],
          },
        });
      }

      const checkpoints = await prisma.splitBalanceCheckpoint.findMany({
        where: { groupId },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      });

      const latestCheckpointAtDate = checkpoints[0]?.createdAt ?? null;
      const historicalSplitCount = latestCheckpointAtDate
        ? await prisma.transactionSplit.count({
            where: {
              groupId,
              voidedAt: null,
              createdAt: { lte: latestCheckpointAtDate },
            },
          })
        : 0;

      return NextResponse.json({
        success: true,
        data: {
          latestCheckpointAt: latestCheckpointAtDate?.toISOString() ?? null,
          historicalSplitCount,
          checkpoints: checkpoints.map((checkpoint, index) => ({
            checkpointAt: checkpoint.createdAt.toISOString(),
            previousCheckpointAt:
              checkpoints[index + 1]?.createdAt.toISOString() ?? null,
          })),
        },
      });
    } catch (error) {
      Sentry.captureException(error, {
        tags: {
          action: "transaction_splits_checkpoint",
        },
        extra: {
          groupId,
        },
      });

      return NextResponse.json(
        { success: false, error: "Erro ao buscar checkpoint do grupo" },
        { status: 500 }
      );
    }
  }

  let latestCheckpointAt: Date | null = null;
  if (groupId && (view === "active" || view === "history")) {
    const checkpointWindow = await getSplitBalanceWindow(prisma, groupId);
    latestCheckpointAt = checkpointWindow.latestCheckpointAt;
  }

  if (view === "history" && !latestCheckpointAt) {
    return NextResponse.json({
      success: true,
      data: [],
      pagination: {
        nextCursor: null,
        hasMore: false,
        limit,
      },
    });
  }

  const listWhere: Prisma.TransactionSplitWhereInput = {
    ...where,
    ...(view === "active" && latestCheckpointAt
      ? { createdAt: { gt: latestCheckpointAt } }
      : {}),
    ...(view === "history"
      ? {
          ...(hasHistoryRangeParams
            ? {
                createdAt: {
                  ...(historyEndAt ? { lte: historyEndAt } : {}),
                  ...(historyStartAfter ? { gt: historyStartAfter } : {}),
                },
              }
            : latestCheckpointAt
              ? { createdAt: { lte: latestCheckpointAt } }
              : {}),
        }
      : {}),
  };

  const include =
    view === "active" || view === "history"
      ? {
          group: { select: { id: true, name: true, icon: true } },
          participants: {
            include: {
              user: {
                select: { id: true, name: true, email: true, imageUrl: true },
              },
            },
          },
          unifiedTransaction: {
            select: {
              id: true,
              userId: true,
              sourceType: true,
              transactionName: true,
              amount: true,
              brazilianAmount: true,
              currency: true,
              transactionDateTime: true,
              creditDebitType: true,
            },
          },
        }
      : undefined;
  const select =
    view === "ids"
      ? {
          id: true,
          unifiedTransactionId: true,
          unifiedTransaction: {
            select: { transactionDateTime: true },
          },
        }
      : undefined;

  let splits;
  try {
    splits = await prisma.transactionSplit.findMany({
      where: paginationCursor
        ? {
            AND: [
              listWhere,
              buildTransactionSplitCursorWhere(paginationCursor),
            ],
          }
        : listWhere,
      ...(include ? { include } : {}),
      ...(select ? { select } : {}),
      orderBy: [
        {
          unifiedTransaction: {
            transactionDateTime: "desc",
          },
        },
        {
          id: "desc",
        },
      ],
      take: limit + 1, // Fetch one extra to determine if there are more results
    });
  } catch (error) {
    Sentry.captureException(error, {
      tags: {
        action: "transaction_splits_list",
        view,
      },
      extra: {
        groupIdHash: groupId ? hashGroupId(groupId) : null,
        userIdHash: hashUserId(user.id),
        hasCursor: Boolean(paginationCursor),
        hasHistoryRangeParams,
      },
    });

    console.error("[transaction-splits][list] Failed to fetch splits", {
      view,
      groupIdHash: groupId ? hashGroupId(groupId) : null,
      userIdHash: hashUserId(user.id),
      hasCursor: Boolean(paginationCursor),
      hasHistoryRangeParams,
    });

    return NextResponse.json(
      { success: false, error: "Erro ao buscar divisões" },
      { status: 500 }
    );
  }

  // Check if there are more results
  const hasMore = splits.length > limit;
  const data = hasMore ? splits.slice(0, limit) : splits;
  const lastSplit = data[data.length - 1];
  const nextCursorSource = extractTransactionSplitCursorSource(lastSplit);
  const nextCursor =
    hasMore && nextCursorSource
      ? encodeTransactionSplitCursor(nextCursorSource)
      : null;

  return NextResponse.json({
    success: true,
    data,
    pagination: {
      nextCursor,
      hasMore,
      limit,
    },
  });
}

export async function POST(request: Request) {
  const authResult = await requireUser({ request });
  if ("error" in authResult) {
    return authResult.error;
  }

  const { user } = authResult;

  const body = await request.json();
  const parsed = createTransactionSplitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: parsed.error.errors[0]?.message },
      { status: 400 }
    );
  }

  const splitSource = parsed.data.source === "manual" ? "manual" : "existing";
  const { groupId, participants, useDefaultWeights } = parsed.data;
  const isManualSplit = splitSource === "manual";
  let existingUnifiedTransactionId: string | null = null;
  let manualTransactionInput: ManualTransactionCreateInput | null = null;
  if (parsed.data.source === "manual") {
    manualTransactionInput = parsed.data.manualTransaction;
  } else {
    existingUnifiedTransactionId = parsed.data.unifiedTransactionId;
  }

  const [existingTransaction, group, existingSplit, activeMembersCount] =
    await Promise.all([
      existingUnifiedTransactionId
        ? prisma.unifiedTransactions.findFirst({
            where: { id: existingUnifiedTransactionId, userId: user.id },
          })
        : Promise.resolve(null),
      prisma.splitGroup.findFirst({
        where: { id: groupId, deletedAt: null },
        select: {
          id: true,
          members: {
            where: { userId: user.id, status: "ACTIVE" },
            select: { role: true },
          },
        },
      }),
      existingUnifiedTransactionId
        ? prisma.transactionSplit.findFirst({
            where: {
              unifiedTransactionId: existingUnifiedTransactionId,
              voidedAt: null,
            },
            select: { id: true },
          })
        : Promise.resolve(null),
      prisma.splitGroupMember.count({
        where: { groupId, status: "ACTIVE" },
      }),
    ]);

  if (existingSplit) {
    return NextResponse.json(
      {
        success: false,
        error: "Split já existe para essa transação",
        code: EXPENSE_SPLIT_ERROR_CODES.splitExists,
      },
      { status: 409 }
    );
  }

  if (!isManualSplit && !existingTransaction) {
    return NextResponse.json(
      {
        success: false,
        error: "Transação não encontrada",
        code: EXPENSE_SPLIT_ERROR_CODES.transactionNotFound,
      },
      { status: 404 }
    );
  }

  if (!group) {
    console.warn("Transaction split create: group not found or deleted", {
      groupId,
      userId: user.id,
    });
    return NextResponse.json(
      {
        success: false,
        error: "Grupo não encontrado",
        code: EXPENSE_SPLIT_ERROR_CODES.groupNotFound,
      },
      { status: 404 }
    );
  }

  if (group.members.length === 0) {
    console.warn("Transaction split create: user not active in group", {
      groupId,
      userId: user.id,
    });
    return NextResponse.json(
      {
        success: false,
        error: "Sem permissão",
        code: EXPENSE_SPLIT_ERROR_CODES.forbidden,
      },
      { status: 403 }
    );
  }

  const splitTransactionType =
    existingTransaction?.creditDebitType ??
    (manualTransactionInput?.type === "expense" ? "DEBITO" : "CREDITO");
  const rateLimitWindowStart = new Date(
    Date.now() - SPLIT_RATE_LIMIT_WINDOW_MS
  );
  const recentSplitCount = await prisma.transactionSplit.count({
    where: {
      createdByUserId: user.id,
      createdAt: { gte: rateLimitWindowStart },
      voidedAt: null,
    },
  });

  if (recentSplitCount >= SPLIT_RATE_LIMIT_MAX) {
    return NextResponse.json(
      {
        success: false,
        error: "Limite de divisões atingido. Tente novamente em alguns minutos",
        code: EXPENSE_SPLIT_ERROR_CODES.rateLimit,
      },
      { status: 429 }
    );
  }

  if (existingTransaction) {
    try {
      assertEligibleUnifiedTransaction({
        creditDebitType: existingTransaction.creditDebitType,
        isBillPayment: existingTransaction.isBillPayment,
        isInvestment: existingTransaction.isInvestment,
      });
    } catch (error) {
      if (error instanceof TransactionSplitEligibilityError) {
        return NextResponse.json(
          {
            success: false,
            error: error.message,
            code: EXPENSE_SPLIT_ERROR_CODES.ineligibleTransaction,
          },
          { status: 400 }
        );
      }
      throw error;
    }
  }

  if (activeMembersCount < 2) {
    return NextResponse.json(
      {
        success: false,
        error: "Grupo precisa de pelo menos 2 membros ativos",
        code: EXPENSE_SPLIT_ERROR_CODES.insufficientMembers,
      },
      { status: 400 }
    );
  }

  const normalizedParticipants = useDefaultWeights
    ? sortParticipantsByUserId(participants)
    : participants.filter(participant => (participant.shareBps ?? 0) > 0);

  if (
    !useDefaultWeights &&
    normalizedParticipants.length !== participants.length
  ) {
    console.warn(
      "[transaction-splits][post] Dropping zero-share participants from payload",
      {
        groupIdHash: hashGroupId(groupId),
        userIdHash: hashUserId(user.id),
        droppedCount: participants.length - normalizedParticipants.length,
      }
    );
  }

  if (isManualSplit && !manualTransactionInput) {
    return NextResponse.json(
      { success: false, error: "Transação manual inválida" },
      { status: 400 }
    );
  }

  const participantIds = normalizedParticipants.map(
    participant => participant.userId
  );
  const uniqueParticipantIds = Array.from(new Set(participantIds));
  const groupMembers = await prisma.splitGroupMember.findMany({
    where: {
      groupId,
      userId: { in: uniqueParticipantIds },
      status: "ACTIVE",
    },
    select: { userId: true, defaultWeight: true },
  });

  if (groupMembers.length !== uniqueParticipantIds.length) {
    return NextResponse.json(
      {
        success: false,
        error: "Participantes inválidos",
        code: EXPENSE_SPLIT_ERROR_CODES.invalidParticipants,
      },
      { status: 400 }
    );
  }

  const manualInput = manualTransactionInput;

  if (!existingTransaction && !manualInput) {
    return NextResponse.json(
      { success: false, error: "Transação manual inválida" },
      { status: 400 }
    );
  }

  let amountToUse: number;
  if (existingTransaction) {
    amountToUse = Number(
      existingTransaction.brazilianAmount ?? existingTransaction.amount
    );
  } else {
    amountToUse = manualInput!.amount;
  }
  const totalCents = toCents(amountToUse);

  let shareBps: number[];
  let shareAmounts: number[];
  if (useDefaultWeights) {
    const memberWeightByUserId = new Map(
      groupMembers.map(member => [member.userId, member.defaultWeight ?? 1])
    );
    const weights = normalizedParticipants.map(
      participant => memberWeightByUserId.get(participant.userId) ?? 1
    );
    try {
      shareBps = calculateShareBpsFromWeights(weights);
      shareAmounts = calculateShareAmounts(totalCents, shareBps);
    } catch {
      return NextResponse.json(
        {
          success: false,
          error: "Pesos padrão inválidos para divisão",
          code: EXPENSE_SPLIT_ERROR_CODES.invalidParticipants,
        },
        { status: 400 }
      );
    }
  } else {
    shareBps = normalizedParticipants.map(
      participant => participant.shareBps ?? 0
    );
    const total = shareBps.reduce((sum, value) => sum + value, 0);
    if (total !== TOTAL_BASIS_POINTS) {
      return NextResponse.json(
        {
          success: false,
          error: `A soma de shareBps deve ser ${TOTAL_BASIS_POINTS}`,
          code: EXPENSE_SPLIT_ERROR_CODES.invalidShareBps,
        },
        { status: 400 }
      );
    }

    shareAmounts = calculateShareAmounts(totalCents, shareBps);
  }

  const participantShares = normalizedParticipants.map(
    (participant, index) => ({
      ...participant,
      shareBps: shareBps[index] ?? 0,
      shareAmountCents: shareAmounts[index] ?? 0,
    })
  );

  const persistedParticipants = participantShares.filter(
    participant => participant.shareBps > 0
  );

  if (persistedParticipants.length === 0) {
    return NextResponse.json(
      {
        success: false,
        error: "Selecione pelo menos 1 participante com percentual maior que 0",
        code: EXPENSE_SPLIT_ERROR_CODES.invalidParticipants,
      },
      { status: 400 }
    );
  }

  if (persistedParticipants.length === 1) {
    const onlyParticipant = persistedParticipants[0];
    if (splitTransactionType === "CREDITO") {
      return NextResponse.json(
        {
          success: false,
          error:
            "Transações de crédito precisam de mais de um participante com percentual maior que 0",
          code: EXPENSE_SPLIT_ERROR_CODES.invalidParticipants,
        },
        { status: 400 }
      );
    }

    if (onlyParticipant.userId === user.id) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Esse split não gera valor a acertar. Selecione outra pessoa ou inclua mais participantes.",
          code: EXPENSE_SPLIT_ERROR_CODES.invalidParticipants,
        },
        { status: 400 }
      );
    }
  }

  const shareAmountTotal = persistedParticipants.reduce(
    (sum, participant) => sum + participant.shareAmountCents,
    0
  );

  if (shareAmountTotal !== totalCents) {
    const invariantError = new Error(
      "Calculated shareAmountCents does not match totalCents"
    );
    console.error("[transaction-splits][post] share amount invariant failed", {
      routeAction: "post",
      source: splitSource,
      groupIdHash: hashGroupId(groupId),
      userIdHash: hashUserId(user.id),
      participantCount: persistedParticipants.length,
      totalCentsBucket: bucketAmountCents(totalCents),
      shareAmountTotalBucket: bucketAmountCents(shareAmountTotal),
    });
    Sentry.captureException(invariantError, {
      tags: {
        action: "transaction_splits_create",
        source: splitSource,
        group_id_hash: hashGroupId(groupId),
        user_id_hash: hashUserId(user.id),
      },
      extra: {
        participantCount: persistedParticipants.length,
        totalCentsBucket: bucketAmountCents(totalCents),
        shareAmountTotalBucket: bucketAmountCents(shareAmountTotal),
      },
    });
    return NextResponse.json(
      {
        success: false,
        error: "Não foi possível criar divisão",
      },
      { status: 500 }
    );
  }

  let createdSplit;
  try {
    const transactionResult = await prisma.$transaction(
      async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${groupId}))`;

        let splitTransaction;
        if (existingTransaction) {
          splitTransaction = existingTransaction;
        } else {
          if (!manualInput) {
            throw new Error("Manual transaction payload missing");
          }
          splitTransaction = await createManualTransactionWithProjection({
            db: tx,
            userId: user.id,
            input: manualInput,
          }).then(result => result.unifiedTransaction);
        }
        const splitUnifiedTransactionId = splitTransaction.id;

        const splitBalanceWindow = await getSplitBalanceWindow(tx, groupId);
        const shouldRollbackLatestCheckpoints =
          Boolean(splitBalanceWindow.latestCheckpointAt) &&
          splitTransaction.transactionDateTime <=
            splitBalanceWindow.latestCheckpointAt!;

        let rollbackResult: {
          removedCheckpointsCount: number;
          reopenedBalanceWindow: boolean;
          groupIdHash: string;
        } | null = null;

        if (shouldRollbackLatestCheckpoints) {
          rollbackResult = await rollbackSplitBalanceCheckpointsAfter({
            db: tx,
            groupId,
            transactionTimestamp: splitTransaction.transactionDateTime,
            skipAdvisoryLock: true,
          });
        }

        const split = await tx.transactionSplit.create({
          data: {
            unifiedTransactionId: splitUnifiedTransactionId,
            groupId,
            createdByUserId: user.id,
            participants: {
              create: persistedParticipants.map(participant => ({
                userId: participant.userId,
                shareBps: participant.shareBps,
                shareAmountCents: participant.shareAmountCents,
              })),
            },
          },
          include: {
            group: { select: { id: true, name: true, icon: true } },
            participants: {
              include: {
                user: {
                  select: { id: true, name: true, email: true, imageUrl: true },
                },
              },
            },
            unifiedTransaction: {
              select: {
                id: true,
                userId: true,
                sourceType: true,
                transactionName: true,
                amount: true,
                brazilianAmount: true,
                currency: true,
                transactionDateTime: true,
                creditDebitType: true,
              },
            },
          },
        });

        await maybeCreateSplitBalanceCheckpoint({
          db: tx,
          groupId,
          skipAdvisoryLock: true,
        });

        return { split, rollbackResult };
      },
      {
        maxWait: SPLIT_CREATE_TRANSACTION_MAX_WAIT_MS,
        timeout: SPLIT_CREATE_TRANSACTION_TIMEOUT_MS,
      }
    );

    createdSplit = transactionResult.split;

    if (transactionResult.rollbackResult) {
      console.info("[transaction-splits] checkpoint rollback applied", {
        routeAction: "post",
        source: splitSource,
        groupIdHash: transactionResult.rollbackResult.groupIdHash,
        removedCheckpointsCount:
          transactionResult.rollbackResult.removedCheckpointsCount,
        reopenedBalanceWindow:
          transactionResult.rollbackResult.reopenedBalanceWindow,
      });
    }
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.toLowerCase().includes("splitbalancecheckpoint")
    ) {
      Sentry.captureException(error, {
        tags: {
          action: "transaction_splits_checkpoint_rollback",
          route: "transaction-splits.post",
          source: splitSource,
          group_id_hash: hashGroupId(groupId),
        },
      });
    }

    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "Split já existe para essa transação",
          code: EXPENSE_SPLIT_ERROR_CODES.splitExists,
        },
        { status: 409 }
      );
    }

    Sentry.captureException(error, {
      tags: {
        action: "transaction_splits_create",
        source: splitSource,
        group_id_hash: hashGroupId(groupId),
        user_id_hash: hashUserId(user.id),
      },
    });

    return NextResponse.json(
      {
        success: false,
        error: "Não foi possível criar divisão",
      },
      { status: 500 }
    );
  }

  return NextResponse.json(
    { success: true, data: createdSplit },
    { status: 201 }
  );
}
