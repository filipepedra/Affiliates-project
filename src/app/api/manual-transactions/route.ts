import { NextRequest, NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { ZodError } from "zod";
import {
  createManualTransaction,
  listManualTransactions,
  ManualTransactionInvariantError,
} from "@/lib/manual-transactions";
import { requireUser } from "@/lib/auth-helpers";
import {
  manualTransactionCreateSchema,
  parseManualTransactionListQuery,
} from "@/lib/validations/manual-transactions";

export const dynamic = "force-dynamic";

function getFirstErrorMessage(error: ZodError) {
  return error.issues[0]?.message ?? "Dados inválidos";
}

export async function GET(request: NextRequest) {
  const authResult = await requireUser();
  if ("error" in authResult) {
    return authResult.error;
  }

  try {
    const { searchParams } = new URL(request.url);
    const parsedQuery = parseManualTransactionListQuery(searchParams);

    if (!parsedQuery.ok) {
      return NextResponse.json(
        { success: false, error: parsedQuery.error },
        { status: 400 }
      );
    }

    const data = await listManualTransactions({
      userId: authResult.user.id,
      ...parsedQuery.data,
    });

    return NextResponse.json({
      success: true,
      data,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro interno";
    if (message === "Cursor inválido") {
      return NextResponse.json(
        { success: false, error: message },
        { status: 400 }
      );
    }

    Sentry.captureException(error, {
      tags: {
        action: "manual_transactions_list",
      },
      extra: {
        userId: authResult.user.id,
      },
    });

    console.error("[manual-transactions][list] unexpected error", {
      userId: authResult.user.id,
      error: message,
    });

    return NextResponse.json(
      { success: false, error: "Erro interno do servidor" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const authResult = await requireUser();
  if ("error" in authResult) {
    return authResult.error;
  }

  try {
    const body = await request.json();
    const parsed = manualTransactionCreateSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: getFirstErrorMessage(parsed.error) },
        { status: 400 }
      );
    }

    const manualTransaction = await createManualTransaction({
      userId: authResult.user.id,
      input: parsed.data,
    });

    return NextResponse.json(
      {
        success: true,
        data: manualTransaction,
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof ManualTransactionInvariantError) {
      Sentry.captureException(error, {
        tags: {
          action: "manual_transactions_create_invariant",
        },
        extra: {
          userId: authResult.user.id,
        },
      });
    } else {
      Sentry.captureException(error, {
        tags: {
          action: "manual_transactions_create",
        },
        extra: {
          userId: authResult.user.id,
        },
      });
    }

    console.error("[manual-transactions][create] unexpected error", {
      userId: authResult.user.id,
      error: error instanceof Error ? error.message : String(error),
    });

    return NextResponse.json(
      { success: false, error: "Erro interno do servidor" },
      { status: 500 }
    );
  }
}
