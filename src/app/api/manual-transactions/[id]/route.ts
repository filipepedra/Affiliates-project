import { NextRequest, NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import {
  deleteManualTransaction,
  ManualTransactionDeleteConflictError,
  getManualTransaction,
  ManualTransactionInvariantError,
  ManualTransactionUpdateConflictError,
  updateManualTransaction,
} from "@/lib/manual-transactions";
import { requireUser } from "@/lib/auth-helpers";
import {
  manualTransactionPatchSchema,
  ManualTransactionValidationError,
} from "@/lib/validations/manual-transactions";
import { getFirstZodErrorMessage } from "@/lib/validations/zod-helpers";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const authResult = await requireUser({ request });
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
  const authResult = await requireUser({ request });
  if ("error" in authResult) {
    return authResult.error;
  }

  try {
    const body = await request.json();
    const parsed = manualTransactionPatchSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: getFirstZodErrorMessage(parsed.error) },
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
    if (error instanceof ManualTransactionValidationError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 400 }
      );
    }

    if (error instanceof ManualTransactionUpdateConflictError) {
      return NextResponse.json(
        { success: false, error: error.publicMessage },
        { status: 409 }
      );
    }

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
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const authResult = await requireUser({ request });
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
    if (error instanceof ManualTransactionDeleteConflictError) {
      return NextResponse.json(
        { success: false, error: error.publicMessage },
        { status: 409 }
      );
    }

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
