import * as Sentry from "@sentry/nextjs";
import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { getSplitBalanceWindow } from "@/lib/expense-splitting/split-balance-checkpoints";
import { buildSplitBalances } from "@/lib/expense-splitting/split-balances";
import { prisma } from "@/lib/prisma";
import {
  generateStaticPixCode,
  StaticPixGenerationError,
} from "@/lib/pix/static-pix";
import { generateSplitGroupPixCodeSchema } from "@/lib/validations/transaction-splits";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: {
    groupId: string;
  };
};

type ErrorCode =
  | "INVALID_REQUEST"
  | "UNAUTHORIZED"
  | "FORBIDDEN_GROUP_ACCESS"
  | "GROUP_OR_MEMBER_NOT_FOUND"
  | "PIX_KEY_UNAVAILABLE_OR_INVALID"
  | "PIX_CODE_GENERATION_FAILED";

function getMaskedError(error: unknown) {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack,
    };
  }

  return {
    name: "UnknownError",
    message: String(error),
    stack: undefined,
  };
}

function buildErrorResponse(status: number, code: ErrorCode, message: string) {
  return NextResponse.json(
    {
      success: false,
      error: {
        code,
        message,
      },
    },
    { status }
  );
}

function maskPixKey(value: string): string {
  if (value.length <= 4) {
    return "***";
  }

  return `***${value.slice(-4)}`;
}

export async function POST(request: Request, { params }: RouteContext) {
  const { groupId } = params;

  const session = await auth();
  if (!session?.userId) {
    return buildErrorResponse(401, "UNAUTHORIZED", "Não autorizado");
  }

  const requesterUser = await prisma.user.findUnique({
    where: { clerkId: session.userId },
    select: { id: true },
  });

  if (!requesterUser) {
    return buildErrorResponse(401, "UNAUTHORIZED", "Não autorizado");
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return buildErrorResponse(
      400,
      "INVALID_REQUEST",
      "Corpo da requisição inválido"
    );
  }

  const parsed = generateSplitGroupPixCodeSchema.safeParse(rawBody);
  if (!parsed.success) {
    return buildErrorResponse(
      400,
      "INVALID_REQUEST",
      parsed.error.issues[0]?.message ?? "Corpo da requisição inválido"
    );
  }

  const { recipientMemberId, keyType, amountCents } = parsed.data;

  const [requesterMembership, recipientMember] = await Promise.all([
    prisma.splitGroupMember.findFirst({
      where: {
        userId: requesterUser.id,
        groupId,
        status: "ACTIVE",
        group: { deletedAt: null },
      },
      select: { id: true },
    }),
    prisma.splitGroupMember.findFirst({
      where: {
        id: recipientMemberId,
        groupId,
        status: "ACTIVE",
        group: { deletedAt: null },
      },
      select: {
        id: true,
        userId: true,
        user: {
          select: {
            name: true,
            cpf: true,
            email: true,
          },
        },
      },
    }),
  ]);

  if (!requesterMembership) {
    return buildErrorResponse(
      403,
      "FORBIDDEN_GROUP_ACCESS",
      "Sem permissão para esse grupo"
    );
  }

  if (!recipientMember) {
    return buildErrorResponse(
      404,
      "GROUP_OR_MEMBER_NOT_FOUND",
      "Grupo ou membro não encontrado"
    );
  }

  const pixKey =
    keyType === "cpf" ? recipientMember.user.cpf : recipientMember.user.email;

  if (!pixKey) {
    return buildErrorResponse(
      422,
      "PIX_KEY_UNAVAILABLE_OR_INVALID",
      "Chave Pix indisponível para o membro selecionado"
    );
  }

  const { activeWindowCreatedAfter } = await getSplitBalanceWindow(
    prisma,
    groupId
  );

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
            email: true,
            imageUrl: true,
          },
        },
      },
    }),
  ]);

  const membersById = Object.fromEntries(
    activeMembers.map(member => [
      member.userId,
      {
        id: member.user.id,
        name: member.user.name,
        email: member.user.email,
        imageUrl: member.user.imageUrl,
      },
    ])
  );

  const balances = buildSplitBalances({
    splits,
    settlements,
    currentUserId: requesterUser.id,
    membersById,
  });

  const amountOwedToRecipientCents =
    balances.currentUserPayableTransfers.find(
      transfer => transfer.recipientUserId === recipientMember.userId
    )?.amountCents ?? 0;

  if (
    amountOwedToRecipientCents <= 0 ||
    amountCents > amountOwedToRecipientCents
  ) {
    console.info("split_group_settlement_pix_code_invalid_request", {
      routeAction: "post",
      groupId,
      userId: requesterUser.id,
      recipientUserId: recipientMember.userId,
      transferCount: balances.currentUserPayableTransfers.length,
      requestedAmountCents: amountCents,
      exceedsBalance: amountCents > amountOwedToRecipientCents,
    });

    return buildErrorResponse(
      400,
      "INVALID_REQUEST",
      "Valor de acerto inválido para o saldo pendente"
    );
  }

  try {
    const { copyPasteCode, txid } = generateStaticPixCode({
      amountCents,
      keyType,
      pixKey,
      merchantName: recipientMember.user.name,
    });

    console.info("split_group_settlement_pix_code_generated", {
      status: "success",
      groupId,
      requesterUserId: requesterUser.id,
      recipientMemberId,
      keyType,
      amountCents,
      txid,
      pixKeyMasked: maskPixKey(pixKey),
    });

    return NextResponse.json({
      copyPasteCode,
      txid,
      recipientMemberId,
      keyType,
      amountCents,
    });
  } catch (error) {
    if (error instanceof StaticPixGenerationError) {
      const maskedError = getMaskedError(error);
      console.error("split_group_settlement_pix_code_failed", {
        status: "error",
        code: error.code,
        groupId,
        requesterUserId: requesterUser.id,
        recipientMemberId,
        keyType,
        amountCents,
        error: maskedError,
      });

      if (
        error.code === "INVALID_MERCHANT_NAME" ||
        error.code === "INVALID_PIX_KEY"
      ) {
        return buildErrorResponse(
          422,
          "PIX_KEY_UNAVAILABLE_OR_INVALID",
          "Chave Pix indisponível ou inválida"
        );
      }

      Sentry.captureException(error, {
        tags: {
          action: "split_group_settlement_pix_code",
          status: "error",
          keyType,
          errorCode: error.code,
        },
        extra: {
          groupId,
          requesterUserId: requesterUser.id,
          recipientMemberId,
          amountCents,
        },
      });

      return buildErrorResponse(
        500,
        "PIX_CODE_GENERATION_FAILED",
        "Não foi possível gerar o código Pix"
      );
    }

    const maskedError = getMaskedError(error);
    console.error("split_group_settlement_pix_code_failed", {
      status: "error",
      code: "PIX_CODE_GENERATION_FAILED",
      groupId,
      requesterUserId: requesterUser.id,
      recipientMemberId,
      keyType,
      amountCents,
      error: maskedError,
    });

    Sentry.captureException(error, {
      tags: {
        action: "split_group_settlement_pix_code",
        status: "error",
        keyType,
      },
      extra: {
        groupId,
        requesterUserId: requesterUser.id,
        recipientMemberId,
        amountCents,
      },
    });

    return buildErrorResponse(
      500,
      "PIX_CODE_GENERATION_FAILED",
      "Não foi possível gerar o código Pix"
    );
  }
}
