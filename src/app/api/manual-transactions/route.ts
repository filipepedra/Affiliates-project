import { NextRequest, NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import {
  createManualTransaction,
  ManualTransactionCursorError,
  listManualTransactions,
  ManualTransactionInvariantError,
} from "@/lib/manual-transactions";
import { requireUser } from "@/lib/auth-helpers";
import {
  manualTransactionCreateSchema,
  ManualTransactionValidationError,
  parseManualTransactionListQuery,
} from "@/lib/validations/manual-transactions";
import { getFirstZodErrorMessage } from "@/lib/validations/zod-helpers";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authResult = await requireUser({ request });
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
    if (error instanceof ManualTransactionCursorError) {
      return NextResponse.json(
        { success: false, error: error.message },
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
      error: error instanceof Error ? error.message : String(error),
    });

    return NextResponse.json(
      { success: false, error: "Erro interno do servidor" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const authResult = await requireUser({ request });
  if ("error" in authResult) {
    return authResult.error;
  }

  try {
    const body = await request.json();
    const parsed = manualTransactionCreateSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: getFirstZodErrorMessage(parsed.error) },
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
    if (error instanceof ManualTransactionValidationError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 400 }
      );
    }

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
