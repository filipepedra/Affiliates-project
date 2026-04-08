import { NextRequest, NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { ZodError } from "zod";
import {
  deleteManualTransaction,
  getManualTransaction,
  ManualTransactionInvariantError,
  updateManualTransaction,
} from "@/lib/manual-transactions";
import { requireUser } from "@/lib/auth-helpers";
import { manualTransactionPatchSchema } from "@/lib/validations/manual-transactions";

export const dynamic = "force-dynamic";

function getFirstErrorMessage(error: ZodError) {
  return error.issues[0]?.message ?? "Dados inválidos";
}

export async function GET(
  _request: NextRequest,
  { params }: { params: { id: string } }
) {
  const authResult = await requireUser();
  if ("error" in authResult) {
    return authResult.error;
  }

  try {
    const manualTransaction = await getManualTransaction({
      id: params.id,
      userId: authResult.user.id,
    });

    if (!manualTransaction) {
      return NextResponse.json(
        { success: false, error: "Transação manual não encontrada" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      data: manualTransaction,
    });
  } catch (error) {
    Sentry.captureException(error, {
      tags: {
        action: "manual_transactions_get",
      },
      extra: {
        userId: authResult.user.id,
        manualTransactionId: params.id,
      },
    });

    console.error("[manual-transactions][get] unexpected error", {
      userId: authResult.user.id,
      manualTransactionId: params.id,
      error: error instanceof Error ? error.message : String(error),
    });

    return NextResponse.json(
      { success: false, error: "Erro interno do servidor" },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const authResult = await requireUser();
  if ("error" in authResult) {
    return authResult.error;
  }

  try {
    const body = await request.json();
    const parsed = manualTransactionPatchSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: getFirstErrorMessage(parsed.error) },
        { status: 400 }
      );
    }

    const manualTransaction = await updateManualTransaction({
      id: params.id,
      userId: authResult.user.id,
      input: parsed.data,
    });

    if (!manualTransaction) {
      return NextResponse.json(
        { success: false, error: "Transação manual não encontrada" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      data: manualTransaction,
    });
  } catch (error) {
    const tags = {
      action:
        error instanceof ManualTransactionInvariantError
          ? "manual_transactions_update_invariant"
          : "manual_transactions_update",
    };

    Sentry.captureException(error, {
      tags,
      extra: {
        userId: authResult.user.id,
        manualTransactionId: params.id,
      },
    });

    console.error("[manual-transactions][update] unexpected error", {
      userId: authResult.user.id,
      manualTransactionId: params.id,
      error: error instanceof Error ? error.message : String(error),
    });

    return NextResponse.json(
      { success: false, error: "Erro interno do servidor" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: { id: string } }
) {
  const authResult = await requireUser();
  if ("error" in authResult) {
    return authResult.error;
  }

  try {
    const deleted = await deleteManualTransaction({
      id: params.id,
      userId: authResult.user.id,
    });

    if (!deleted) {
      return NextResponse.json(
        { success: false, error: "Transação manual não encontrada" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      data: deleted,
    });
  } catch (error) {
    const tags = {
      action:
        error instanceof ManualTransactionInvariantError
          ? "manual_transactions_delete_invariant"
          : "manual_transactions_delete",
    };

    Sentry.captureException(error, {
      tags,
      extra: {
        userId: authResult.user.id,
        manualTransactionId: params.id,
      },
    });

    console.error("[manual-transactions][delete] unexpected error", {
      userId: authResult.user.id,
      manualTransactionId: params.id,
      error: error instanceof Error ? error.message : String(error),
    });

    return NextResponse.json(
      { success: false, error: "Erro interno do servidor" },
      { status: 500 }
    );
  }
}
