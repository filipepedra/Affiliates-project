import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import * as Sentry from "@sentry/nextjs";
import { createHash } from "crypto";
import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { buildSplitBalances } from "@/lib/expense-splitting/split-balances";
import {
  getSplitBalanceWindow,
  maybeCreateSplitBalanceCheckpoint,
  rollbackSplitBalanceCheckpointsAfter,
} from "@/lib/expense-splitting/split-balance-checkpoints";
import { EXPENSE_SPLIT_ERROR_CODES } from "@/lib/expense-splitting/error-codes";
import { normalizeGroupMemberCpf } from "@/lib/expense-splitting/group-member-cpf";
import { findInternalGroupTransferMatches } from "@/lib/expense-splitting/internal-group-transfer";
import { serializeSplitSettlement } from "@/lib/serializers/split-settlement";
import { toCents } from "@/lib/transaction-splits";
import { createSplitSettlementSchema } from "@/lib/validations/split-settlements";

export const dynamic = "force-dynamic";

const SETTLEMENT_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const SETTLEMENT_RATE_LIMIT_MAX = 8;
const ELIGIBLE_SETTLEMENT_CANDIDATE_LIMIT = 500;
const DEFAULT_CANDIDATE_WINDOW_DAYS = 90;

class SettlementResponseError extends Error {
  status: number;
  payload: {
    success: false;
    error: string;
    code?: string;
  };

  constructor(
    status: number,
    payload: {
      success: false;
      error: string;
      code?: string;
    }
  ) {
    super(payload.error);
    this.name = "SettlementResponseError";
    this.status = status;
    this.payload = payload;
  }
}

function hashGroupId(groupId: string) {
  return createHash("sha256").update(groupId).digest("hex").slice(0, 16);
}

function isPixTransaction(transaction: {
  transactionType?: string | null;
  paymentType?: string | null;
}) {
  // Only rely on structured fields. `transactionName` is free-text and can
  // cause false positives (e.g. a merchant name containing "PIX").
  const joined = [transaction.transactionType, transaction.paymentType]
    .filter(Boolean)
    .join(" ")
    .toUpperCase();

  return joined.includes("PIX");
}

async function assertActiveMembership(groupId: string, userId: string) {
  const membership = await prisma.splitGroupMember.findFirst({
    where: {
      groupId,
      userId,
      status: "ACTIVE",
      group: { deletedAt: null },
    },
    select: { id: true },
  });

  return Boolean(membership);
}

type DbClient = Prisma.TransactionClient | typeof prisma;

type ActiveGroupMembersByCpf = Map<
  string,
  Array<{
    userId: string;
    name: string | null;
  }>
>;

async function getActiveMembershipAndMembersByCpf({
  db = prisma,
  groupId,
  currentUserId,
}: {
  db?: DbClient;
  groupId: string;
  currentUserId: string;
}): Promise<{
  hasActiveMembership: boolean;
  activeMembersByCpf: ActiveGroupMembersByCpf;
}> {
  const members = await db.splitGroupMember.findMany({
    where: {
      groupId,
      status: "ACTIVE",
      group: { deletedAt: null },
    },
    select: {
      userId: true,
      user: {
        select: {
          cpf: true,
          name: true,
        },
      },
    },
  });

  const activeMembersByCpf: ActiveGroupMembersByCpf = new Map();
  members.forEach(member => {
    const cpf = normalizeGroupMemberCpf(member.user.cpf);
    if (!cpf) {
      return;
    }

    const existing = activeMembersByCpf.get(cpf) ?? [];
    existing.push({
      userId: member.userId,
      name: member.user.name,
    });
    activeMembersByCpf.set(cpf, existing);
  });

  return {
    hasActiveMembership: members.some(
      member => member.userId === currentUserId
    ),
    activeMembersByCpf,
  };
}

async function getAmountOwedToRecipientInActiveWindow({
  db = prisma,
  groupId,
  currentUserId,
  recipientUserId,
  activeWindowCreatedAfter,
}: {
  db?: DbClient;
  groupId: string;
  currentUserId: string;
  recipientUserId: string;
  activeWindowCreatedAfter?: Date | null;
}) {
  const resolvedActiveWindowCreatedAfter =
    activeWindowCreatedAfter === undefined
      ? (await getSplitBalanceWindow(db, groupId)).activeWindowCreatedAfter
      : activeWindowCreatedAfter;

  const splits = await db.transactionSplit.findMany({
    where: {
      groupId,
      voidedAt: null,
      ...(resolvedActiveWindowCreatedAfter
        ? { createdAt: { gt: resolvedActiveWindowCreatedAfter } }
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
  });
  const settlements = await db.splitSettlement.findMany({
    where: {
      groupId,
      ...(resolvedActiveWindowCreatedAfter
        ? { createdAt: { gt: resolvedActiveWindowCreatedAfter } }
        : {}),
    },
    select: {
      payerUserId: true,
      recipientUserId: true,
      amountCents: true,
    },
  });

  const balances = buildSplitBalances({
    splits,
    settlements,
    currentUserId,
    membersById: {},
  });

  return (
    balances.youOwe.find(entry => entry.userId === recipientUserId)
      ?.amountCents ?? 0
  );
}

async function getAmountsOwedByRecipientInActiveWindow({
  db = prisma,
  groupId,
  currentUserId,
  activeWindowCreatedAfter,
}: {
  db?: DbClient;
  groupId: string;
  currentUserId: string;
  activeWindowCreatedAfter?: Date | null;
}) {
  const resolvedActiveWindowCreatedAfter =
    activeWindowCreatedAfter === undefined
      ? (await getSplitBalanceWindow(db, groupId)).activeWindowCreatedAfter
      : activeWindowCreatedAfter;

  const splits = await db.transactionSplit.findMany({
    where: {
      groupId,
      voidedAt: null,
      ...(resolvedActiveWindowCreatedAfter
        ? { createdAt: { gt: resolvedActiveWindowCreatedAfter } }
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
  });
  const settlements = await db.splitSettlement.findMany({
    where: {
      groupId,
      ...(resolvedActiveWindowCreatedAfter
        ? { createdAt: { gt: resolvedActiveWindowCreatedAfter } }
        : {}),
    },
    select: {
      payerUserId: true,
      recipientUserId: true,
      amountCents: true,
    },
  });

  const balances = buildSplitBalances({
    splits,
    settlements,
    currentUserId,
    membersById: {},
  });

  return new Map(
    balances.youOwe.map(entry => [entry.userId, entry.amountCents] as const)
  );
}

function getCandidateWindowStart() {
  const fallback = new Date();
  fallback.setDate(fallback.getDate() - DEFAULT_CANDIDATE_WINDOW_DAYS);
  return fallback;
}

function serializeSettlements(
  currentUserId: string,
  settlements: Array<
    Prisma.SplitSettlementGetPayload<{
      include: {
        payer: { select: { name: true } };
        recipient: { select: { name: true } };
        unifiedTransaction: {
          select: {
            transactionName: true;
            amount: true;
            brazilianAmount: true;
            transactionDateTime: true;
          };
        };
      };
    }>
  >
) {
  return settlements.map(settlement =>
    serializeSplitSettlement({
      settlement,
      currentUserId,
      payerName: settlement.payer.name,
      recipientName: settlement.recipient.name,
      transactionName: settlement.unifiedTransaction.transactionName,
      transactionAmount:
        settlement.unifiedTransaction.brazilianAmount ??
        settlement.unifiedTransaction.amount,
      transactionDateTime: settlement.unifiedTransaction.transactionDateTime,
    })
  );
}

export async function GET(request: NextRequest) {
  const authResult = await requireUser();
  if ("error" in authResult) {
    return authResult.error;
  }

  const { user } = authResult;
  const { searchParams } = new URL(request.url);
  const groupId = searchParams.get("groupId");
  const viewParam = searchParams.get("view");
  const historyEndAtParam = searchParams.get("historyEndAt");
  const historyStartAfterParam = searchParams.get("historyStartAfter");
  const view = viewParam === "recent" ? "active" : viewParam;
  const hasHistoryRangeParams =
    historyEndAtParam !== null || historyStartAfterParam !== null;

  const historyEndAt = historyEndAtParam ? new Date(historyEndAtParam) : null;
  const historyStartAfter = historyStartAfterParam
    ? new Date(historyStartAfterParam)
    : null;

  if (historyEndAtParam && Number.isNaN(historyEndAt?.getTime())) {
    return NextResponse.json(
      { success: false, error: "Parâmetro historyEndAt inválido" },
      { status: 400 }
    );
  }

  if (historyStartAfterParam && Number.isNaN(historyStartAfter?.getTime())) {
    return NextResponse.json(
      { success: false, error: "Parâmetro historyStartAfter inválido" },
      { status: 400 }
    );
  }

  if (!groupId || !["active", "history", "eligible"].includes(view ?? "")) {
    return NextResponse.json(
      { success: false, error: "Parâmetros inválidos" },
      { status: 400 }
    );
  }

  if (view === "history" && historyStartAfter && !historyEndAt) {
    return NextResponse.json(
      {
        success: false,
        error: "Parâmetros inválidos: historyStartAfter exige historyEndAt",
      },
      { status: 400 }
    );
  }

  if (view === "active" || view === "history") {
    const hasMembership = await assertActiveMembership(groupId, user.id);
    if (!hasMembership) {
      return NextResponse.json(
        { success: false, error: "Sem permissão" },
        { status: 403 }
      );
    }

    try {
      const { latestCheckpointAt } = await getSplitBalanceWindow(
        prisma,
        groupId
      );

      if (view === "history" && !latestCheckpointAt) {
        return NextResponse.json({
          success: true,
          data: [],
        });
      }

      const settlements = await prisma.splitSettlement.findMany({
        where: {
          groupId,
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
        },
        include: {
          payer: { select: { name: true } },
          recipient: { select: { name: true } },
          unifiedTransaction: {
            select: {
              transactionName: true,
              amount: true,
              brazilianAmount: true,
              transactionDateTime: true,
            },
          },
        },
        orderBy: [
          { unifiedTransaction: { transactionDateTime: "desc" } },
          { id: "desc" },
        ],
      });

      return NextResponse.json({
        success: true,
        data: serializeSettlements(user.id, settlements),
      });
    } catch (error) {
      Sentry.captureException(error, {
        tags: { action: "split_settlements_list" },
        extra: {
          groupId,
          unifiedTransactionId: null,
          payerUserId: null,
          recipientUserId: null,
          hasUser: true,
        },
      });
      return NextResponse.json(
        { success: false, error: "Erro ao buscar pagamentos registrados" },
        { status: 500 }
      );
    }
  }

  try {
    const { hasActiveMembership, activeMembersByCpf } =
      await getActiveMembershipAndMembersByCpf({
        groupId,
        currentUserId: user.id,
      });
    if (!hasActiveMembership) {
      return NextResponse.json(
        { success: false, error: "Sem permissão" },
        { status: 403 }
      );
    }

    const candidateWindowStart = getCandidateWindowStart();

    const candidateTransactions = await prisma.unifiedTransactions.findMany({
      where: {
        userId: user.id,
        creditDebitType: "DEBITO",
        isInstallment: false,
        isBillPayment: false,
        isInvestment: false,
        splitSettlement: null,
        transactionSplits: {
          none: {
            voidedAt: null,
          },
        },
        transactionDateTime: { gt: candidateWindowStart },
      },
      select: {
        id: true,
        userId: true,
        transactionName: true,
        amount: true,
        brazilianAmount: true,
        transactionDateTime: true,
        transactionType: true,
        paymentType: true,
        partieCnpjCpf: true,
      },
      orderBy: { transactionDateTime: "desc" },
      take: ELIGIBLE_SETTLEMENT_CANDIDATE_LIMIT,
    });

    const pixTransactions = candidateTransactions.filter(transaction =>
      isPixTransaction(transaction)
    );
    const matches = findInternalGroupTransferMatches({
      transactions: pixTransactions.map(transaction => ({
        id: transaction.id,
        userId: transaction.userId,
        partieCnpjCpf: transaction.partieCnpjCpf,
      })),
      currentUserId: user.id,
      activeMembersByCpf,
    });
    const amountOwedByRecipient = await getAmountsOwedByRecipientInActiveWindow(
      {
        groupId,
        currentUserId: user.id,
      }
    );

    const eligible = pixTransactions
      .filter(transaction => {
        const recipientUserId = matches.get(transaction.id)?.userId;
        if (!recipientUserId) {
          return false;
        }

        return (amountOwedByRecipient.get(recipientUserId) ?? 0) > 0;
      })
      .map(transaction => ({
        id: transaction.id,
        name: transaction.transactionName,
        amount: transaction.brazilianAmount ?? transaction.amount,
        dateTime: transaction.transactionDateTime.toISOString(),
        recipientName: matches.get(transaction.id)?.name || "Membro",
      }));

    return NextResponse.json({
      success: true,
      data: eligible,
    });
  } catch (error) {
    Sentry.captureException(error, {
      tags: { action: "split_settlements_eligible" },
      extra: {
        groupId,
        unifiedTransactionId: null,
        hasUser: true,
        recipientUserId: null,
      },
    });

    return NextResponse.json(
      { success: false, error: "Erro ao buscar PIX elegíveis" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const authResult = await requireUser();
  if ("error" in authResult) {
    return authResult.error;
  }

  const { user } = authResult;
  const body = await request.json();
  const parsed = createSplitSettlementSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: parsed.error.errors[0]?.message },
      { status: 400 }
    );
  }

  const { groupId, unifiedTransactionId } = parsed.data;

  try {
    const created = await prisma.$transaction(
      async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${groupId}))`;

        const rateLimitWindowStart = new Date(
          Date.now() - SETTLEMENT_RATE_LIMIT_WINDOW_MS
        );
        const membershipState = await getActiveMembershipAndMembersByCpf({
          db: tx,
          groupId,
          currentUserId: user.id,
        });
        const recentSettlementCount = await tx.splitSettlement.count({
          where: {
            createdByUserId: user.id,
            groupId,
            createdAt: { gte: rateLimitWindowStart },
          },
        });
        const transaction = await tx.unifiedTransactions.findFirst({
          where: {
            id: unifiedTransactionId,
            userId: user.id,
          },
          select: {
            id: true,
            userId: true,
            transactionName: true,
            amount: true,
            brazilianAmount: true,
            transactionDateTime: true,
            transactionType: true,
            paymentType: true,
            creditDebitType: true,
            partieCnpjCpf: true,
            splitSettlement: {
              select: { id: true },
            },
            transactionSplits: {
              where: { voidedAt: null },
              select: { id: true },
              take: 1,
            },
          },
        });
        const splitBalanceWindow = await getSplitBalanceWindow(tx, groupId);
        const shouldRollbackLatestCheckpoints =
          Boolean(splitBalanceWindow.latestCheckpointAt) &&
          transaction?.transactionDateTime !== undefined &&
          transaction.transactionDateTime <=
            splitBalanceWindow.latestCheckpointAt!;

        let rollbackResult: {
          removedCheckpointsCount: number;
          reopenedBalanceWindow: boolean;
          groupIdHash: string;
        } | null = null;
        let activeWindowCreatedAfterForCheckpoint =
          splitBalanceWindow.activeWindowCreatedAfter;

        if (!membershipState.hasActiveMembership) {
          throw new SettlementResponseError(403, {
            success: false,
            error: "Sem permissão",
            code: EXPENSE_SPLIT_ERROR_CODES.forbidden,
          });
        }

        if (!transaction) {
          console.warn(
            "[split-settlements] invalid settlement transaction not found",
            {
              groupId,
              unifiedTransactionId,
              createdByUserId: user.id,
            }
          );
          throw new SettlementResponseError(404, {
            success: false,
            error: "Transação não encontrada",
            code: EXPENSE_SPLIT_ERROR_CODES.transactionNotFound,
          });
        }

        if (recentSettlementCount >= SETTLEMENT_RATE_LIMIT_MAX) {
          throw new SettlementResponseError(429, {
            success: false,
            error:
              "Limite de pagamentos registrados atingido. Tente novamente em alguns minutos",
            code: EXPENSE_SPLIT_ERROR_CODES.rateLimit,
          });
        }

        if (transaction.splitSettlement) {
          console.warn("[split-settlements] duplicate settlement attempt", {
            groupId,
            unifiedTransactionId,
            createdByUserId: user.id,
          });
          throw new SettlementResponseError(409, {
            success: false,
            error: "Pagamento já registrado",
            code: EXPENSE_SPLIT_ERROR_CODES.settlementExists,
          });
        }

        if (transaction.transactionSplits.length > 0) {
          console.warn(
            "[split-settlements] duplicate split-backed settlement attempt",
            {
              groupId,
              unifiedTransactionId,
              createdByUserId: user.id,
            }
          );
          throw new SettlementResponseError(409, {
            success: false,
            error: "Essa transação já foi usada em um item do grupo",
            code: EXPENSE_SPLIT_ERROR_CODES.settlementInvalid,
          });
        }

        if (
          transaction.creditDebitType !== "DEBITO" ||
          !isPixTransaction(transaction)
        ) {
          console.warn(
            "[split-settlements] invalid non-pix settlement attempt",
            {
              groupId,
              unifiedTransactionId,
              createdByUserId: user.id,
            }
          );
          throw new SettlementResponseError(400, {
            success: false,
            error: "Somente PIX de saída são válidos para registrar pagamento",
            code: EXPENSE_SPLIT_ERROR_CODES.settlementInvalid,
          });
        }

        const matches = findInternalGroupTransferMatches({
          transactions: [
            {
              id: transaction.id,
              userId: transaction.userId,
              partieCnpjCpf: transaction.partieCnpjCpf,
            },
          ],
          currentUserId: user.id,
          activeMembersByCpf: membershipState.activeMembersByCpf,
        });

        const recipient = matches.get(transaction.id);
        if (!recipient) {
          console.warn(
            "[split-settlements] invalid member match for settlement",
            {
              groupId,
              unifiedTransactionId,
              createdByUserId: user.id,
            }
          );
          throw new SettlementResponseError(400, {
            success: false,
            error: "A transação não é elegível para pagamento registrado",
            code: EXPENSE_SPLIT_ERROR_CODES.settlementInvalid,
          });
        }

        const amount = transaction.brazilianAmount ?? transaction.amount;
        const transactionAmountCents = toCents(amount);
        const amountOwedToRecipientCents =
          await getAmountOwedToRecipientInActiveWindow({
            db: tx,
            groupId,
            currentUserId: user.id,
            recipientUserId: recipient.userId,
            activeWindowCreatedAfter:
              splitBalanceWindow.activeWindowCreatedAfter,
          });

        if (amountOwedToRecipientCents <= 0) {
          console.warn(
            "[split-settlements] no outstanding balance in active window for settlement",
            {
              groupId,
              unifiedTransactionId,
              createdByUserId: user.id,
              recipientUserId: recipient.userId,
            }
          );
          throw new SettlementResponseError(400, {
            success: false,
            error: "Não há saldo pendente nesta janela para esse pagamento",
            code: EXPENSE_SPLIT_ERROR_CODES.settlementInvalid,
          });
        }

        if (shouldRollbackLatestCheckpoints) {
          try {
            rollbackResult = await rollbackSplitBalanceCheckpointsAfter({
              db: tx,
              groupId,
              transactionTimestamp: transaction.transactionDateTime,
              skipAdvisoryLock: true,
            });
            if (rollbackResult.reopenedBalanceWindow) {
              activeWindowCreatedAfterForCheckpoint = (
                await getSplitBalanceWindow(tx, groupId)
              ).activeWindowCreatedAfter;
            }
          } catch (error) {
            const message =
              error instanceof Error ? error.message : "unknown rollback error";
            throw new Error(`splitBalanceCheckpointRollback:${message}`);
          }
        }

        const createdSettlement = await tx.splitSettlement.create({
          data: {
            groupId,
            unifiedTransactionId,
            createdByUserId: user.id,
            payerUserId: user.id,
            recipientUserId: recipient.userId,
            amountCents: transactionAmountCents,
          },
          include: {
            payer: { select: { name: true } },
            recipient: { select: { name: true } },
            unifiedTransaction: {
              select: {
                transactionName: true,
                amount: true,
                brazilianAmount: true,
                transactionDateTime: true,
              },
            },
          },
        });

        try {
          await maybeCreateSplitBalanceCheckpoint({
            db: tx,
            groupId,
            skipAdvisoryLock: true,
            activeWindowCreatedAfter: activeWindowCreatedAfterForCheckpoint,
          });
        } catch (error) {
          const message =
            error instanceof Error ? error.message : "unknown checkpoint error";
          throw new Error(`splitBalanceCheckpointAfterCreate:${message}`);
        }

        if (rollbackResult) {
          console.info("[split-settlements] checkpoint rollback applied", {
            routeAction: "post",
            groupIdHash: rollbackResult.groupIdHash,
            selectedTransactionId: unifiedTransactionId,
            removedCheckpointsCount: rollbackResult.removedCheckpointsCount,
            reopenedBalanceWindow: rollbackResult.reopenedBalanceWindow,
          });
        }

        return createdSettlement;
      },
      { timeout: 15000 }
    );

    return NextResponse.json(
      {
        success: true,
        data: serializeSplitSettlement({
          settlement: created,
          currentUserId: user.id,
          payerName: created.payer.name,
          recipientName: created.recipient.name,
          transactionName: created.unifiedTransaction.transactionName,
          transactionAmount:
            created.unifiedTransaction.brazilianAmount ??
            created.unifiedTransaction.amount,
          transactionDateTime: created.unifiedTransaction.transactionDateTime,
        }),
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof SettlementResponseError) {
      return NextResponse.json(error.payload, { status: error.status });
    }

    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      console.warn(
        "[split-settlements] duplicate settlement create constraint",
        {
          groupId,
          unifiedTransactionId,
          createdByUserId: user.id,
        }
      );
      return NextResponse.json(
        {
          success: false,
          error: "Pagamento já registrado",
          code: EXPENSE_SPLIT_ERROR_CODES.settlementExists,
        },
        { status: 409 }
      );
    }

    const isCheckpointError =
      error instanceof Error &&
      error.message.includes("splitBalanceCheckpointAfterCreate");

    const isRollbackError =
      error instanceof Error &&
      error.message.includes("splitBalanceCheckpointRollback");

    if (isRollbackError) {
      Sentry.captureException(error, {
        tags: {
          action: "split_settlement_checkpoint_rollback",
          route: "split-settlements.post",
          group_id_hash: hashGroupId(groupId),
        },
      });
    } else {
      Sentry.captureException(error, {
        tags: {
          action: "split_settlement_create",
          route: "split-settlements.post",
          group_id_hash: hashGroupId(groupId),
        },
        extra: {
          unifiedTransactionId,
          hasUser: true,
          checkpointStep: isCheckpointError ? "after_create" : null,
        },
      });
    }

    return NextResponse.json(
      { success: false, error: "Erro ao registrar pagamento" },
      { status: 500 }
    );
  }
}
