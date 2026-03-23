import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import * as Sentry from "@sentry/nextjs";
import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { buildSplitBalances } from "@/lib/expense-splitting/split-balances";
import { getSplitBalanceWindow } from "@/lib/expense-splitting/split-balance-checkpoints";
import { EXPENSE_SPLIT_ERROR_CODES } from "@/lib/expense-splitting/error-codes";
import { findInternalGroupTransferMatches } from "@/lib/expense-splitting/internal-group-transfer";
import { serializeSplitSettlement } from "@/lib/serializers/split-settlement";
import { normalizeDocument } from "@/lib/transactions/unified-transactions/unified-transactions";
import { createSplitSettlementSchema } from "@/lib/validations/split-settlements";

export const dynamic = "force-dynamic";

const SETTLEMENT_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const SETTLEMENT_RATE_LIMIT_MAX = 8;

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

function toCents(amount: number) {
  // Apply epsilon after scaling; adding it before multiplication is ineffective.
  return Math.round(amount * 100 + Number.EPSILON);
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

type ActiveGroupMembersByCpf = Map<
  string,
  Array<{
    userId: string;
    name: string | null;
  }>
>;

function normalizeCpf(value: string | null | undefined): string | null {
  const normalized = normalizeDocument(value ?? null);
  if (!normalized || normalized.length !== 11) {
    return null;
  }

  return normalized;
}

async function getActiveMembershipAndMembersByCpf({
  groupId,
  currentUserId,
}: {
  groupId: string;
  currentUserId: string;
}): Promise<{
  hasActiveMembership: boolean;
  activeMembersByCpf: ActiveGroupMembersByCpf;
}> {
  const members = await prisma.splitGroupMember.findMany({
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
    const cpf = normalizeCpf(member.user.cpf);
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
    hasActiveMembership: members.some(member => member.userId === currentUserId),
    activeMembersByCpf,
  };
}

async function getAmountOwedToRecipientInActiveWindow({
  groupId,
  currentUserId,
  recipientUserId,
}: {
  groupId: string;
  currentUserId: string;
  recipientUserId: string;
}) {
  const { activeWindowCreatedAfter } = await getSplitBalanceWindow(prisma, groupId);

  const [splits, settlements] = await Promise.all([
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
  ]);

  const balances = buildSplitBalances({
    splits,
    settlements,
    currentUserId,
    membersById: {},
  });

  return (
    balances.youOwe.find(entry => entry.userId === recipientUserId)?.amountCents ?? 0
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
  const view = searchParams.get("view");

  if (!groupId || !["full", "eligible"].includes(view ?? "")) {
    return NextResponse.json(
      { success: false, error: "Parâmetros inválidos" },
      { status: 400 }
    );
  }

  if (view === "full") {
    const hasMembership = await assertActiveMembership(groupId, user.id);
    if (!hasMembership) {
      return NextResponse.json(
        { success: false, error: "Sem permissão" },
        { status: 403 }
      );
    }

    try {
      const settlements = await prisma.splitSettlement.findMany({
        where: { groupId },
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
        orderBy: { unifiedTransaction: { transactionDateTime: "desc" } },
      });

      return NextResponse.json({
        success: true,
        data: settlements.map(settlement =>
          serializeSplitSettlement({
            settlement,
            payerName: settlement.payer.name,
            recipientName: settlement.recipient.name,
            transactionName: settlement.unifiedTransaction.transactionName,
            transactionAmount:
              settlement.unifiedTransaction.brazilianAmount ??
              settlement.unifiedTransaction.amount,
            transactionDateTime: settlement.unifiedTransaction.transactionDateTime,
          })
        ),
      });
    } catch (error) {
      Sentry.captureException(error, {
        tags: { action: "split_settlements_list" },
        extra: {
          groupId,
          unifiedTransactionId: null,
          payerUserId: null,
          recipientUserId: null,
          userId: user.id,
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

    const ELIGIBLE_SETTLEMENT_CANDIDATE_LIMIT = 500;
    const ELIGIBLE_SETTLEMENT_CANDIDATE_DAYS = 90;
    const createdAfter = new Date();
    createdAfter.setDate(createdAfter.getDate() - ELIGIBLE_SETTLEMENT_CANDIDATE_DAYS);

    const candidateTransactions = await prisma.unifiedTransactions.findMany({
      where: {
        userId: user.id,
        creditDebitType: "DEBITO",
        isInstallment: false,
        isBillPayment: false,
        isInvestment: false,
        splitSettlement: null,
        transactionDateTime: { gt: createdAfter },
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

    const eligible = pixTransactions
      .filter(transaction => matches.has(transaction.id))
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
        payerUserId: user.id,
        recipientUserId: null,
        userId: user.id,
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
  const { hasActiveMembership, activeMembersByCpf } =
    await getActiveMembershipAndMembersByCpf({
      groupId,
      currentUserId: user.id,
    });
  if (!hasActiveMembership) {
    return NextResponse.json(
      {
        success: false,
        error: "Sem permissão",
        code: EXPENSE_SPLIT_ERROR_CODES.forbidden,
      },
      { status: 403 }
    );
  }

  const rateLimitWindowStart = new Date(
    Date.now() - SETTLEMENT_RATE_LIMIT_WINDOW_MS
  );
  const recentSettlementCount = await prisma.splitSettlement.count({
    where: {
      createdByUserId: user.id,
      groupId,
      createdAt: { gte: rateLimitWindowStart },
    },
  });

  if (recentSettlementCount >= SETTLEMENT_RATE_LIMIT_MAX) {
    return NextResponse.json(
      {
        success: false,
        error:
          "Limite de pagamentos registrados atingido. Tente novamente em alguns minutos",
        code: EXPENSE_SPLIT_ERROR_CODES.rateLimit,
      },
      { status: 429 }
    );
  }

  const transaction = await prisma.unifiedTransactions.findFirst({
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
    },
  });

  if (!transaction) {
    console.warn("[split-settlements] invalid settlement transaction not found", {
      groupId,
      unifiedTransactionId,
      createdByUserId: user.id,
    });
    return NextResponse.json(
      {
        success: false,
        error: "Transação não encontrada",
        code: EXPENSE_SPLIT_ERROR_CODES.transactionNotFound,
      },
      { status: 404 }
    );
  }

  if (transaction.splitSettlement) {
    console.warn("[split-settlements] duplicate settlement attempt", {
      groupId,
      unifiedTransactionId,
      createdByUserId: user.id,
    });
    return NextResponse.json(
      {
        success: false,
        error: "Pagamento já registrado",
        code: EXPENSE_SPLIT_ERROR_CODES.settlementExists,
      },
      { status: 409 }
    );
  }

  if (transaction.creditDebitType !== "DEBITO" || !isPixTransaction(transaction)) {
    console.warn("[split-settlements] invalid non-pix settlement attempt", {
      groupId,
      unifiedTransactionId,
      createdByUserId: user.id,
    });
    return NextResponse.json(
      {
        success: false,
        error: "Somente PIX de saída são válidos para registrar pagamento",
        code: EXPENSE_SPLIT_ERROR_CODES.settlementInvalid,
      },
      { status: 400 }
    );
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
    activeMembersByCpf,
  });

  const recipient = matches.get(transaction.id);
  if (!recipient) {
    console.warn("[split-settlements] invalid member match for settlement", {
      groupId,
      unifiedTransactionId,
      createdByUserId: user.id,
    });
    return NextResponse.json(
      {
        success: false,
        error: "A transação não é elegível para pagamento registrado",
        code: EXPENSE_SPLIT_ERROR_CODES.settlementInvalid,
      },
      { status: 400 }
    );
  }

  const amount = transaction.brazilianAmount ?? transaction.amount;
  const transactionAmountCents = toCents(amount);
  const amountOwedToRecipientCents = await getAmountOwedToRecipientInActiveWindow({
    groupId,
    currentUserId: user.id,
    recipientUserId: recipient.userId,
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
    return NextResponse.json(
      {
        success: false,
        error: "Não há saldo pendente nesta janela para esse pagamento",
        code: EXPENSE_SPLIT_ERROR_CODES.settlementInvalid,
      },
      { status: 400 }
    );
  }

  const appliedAmountCents = Math.min(
    transactionAmountCents,
    amountOwedToRecipientCents
  );

  try {
    const created = await prisma.splitSettlement.create({
      data: {
        groupId,
        unifiedTransactionId,
        createdByUserId: user.id,
        payerUserId: user.id,
        recipientUserId: recipient.userId,
        amountCents: appliedAmountCents,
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

    return NextResponse.json(
      {
        success: true,
        data: serializeSplitSettlement({
          settlement: created,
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
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      console.warn("[split-settlements] duplicate settlement create constraint", {
        groupId,
        unifiedTransactionId,
        createdByUserId: user.id,
      });
      return NextResponse.json(
        {
          success: false,
          error: "Pagamento já registrado",
          code: EXPENSE_SPLIT_ERROR_CODES.settlementExists,
        },
        { status: 409 }
      );
    }

    Sentry.captureException(error, {
      tags: { action: "split_settlement_create" },
      extra: {
        groupId,
        unifiedTransactionId,
        payerUserId: user.id,
        hasRecipient: Boolean(recipient?.userId),
      },
    });

    return NextResponse.json(
      { success: false, error: "Erro ao registrar pagamento" },
      { status: 500 }
    );
  }
}
