import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, resolveTargetUser } from "@/lib/admin/utils";
import {
  fetchUnifiedTransactions,
  isValidUnifiedTransactionType,
  UnifiedTransactionsError,
  UnifiedTransactionsView,
} from "@/lib/unified-transactions";

export async function GET(request: NextRequest) {
  const adminResult = await requireAdmin();
  if ("error" in adminResult) {
    return adminResult.error;
  }

  const { searchParams } = new URL(request.url);
  const targetResult = await resolveTargetUser(searchParams);
  if ("error" in targetResult) {
    return targetResult.error;
  }

  const creditDebitType = searchParams.get("type");
  const category = searchParams.get("category");
  const view =
    (searchParams.get("view") as UnifiedTransactionsView | null) ?? undefined;
  const limitParam = searchParams.get("limit");
  const limit = parseInt(limitParam || "100", 10);

  if (
    view !== "transactions" &&
    !isValidUnifiedTransactionType(creditDebitType)
  ) {
    return NextResponse.json(
      {
        success: false,
        error: "Parâmetro 'type' deve ser 'DEBITO' ou 'CREDITO'",
      },
      { status: 400 }
    );
  }

  try {
    const result = await fetchUnifiedTransactions({
      userId: targetResult.user.id,
      creditDebitType: isValidUnifiedTransactionType(creditDebitType)
        ? creditDebitType
        : undefined,
      category,
      view,
      limit: Number.isFinite(limit) ? limit : undefined,
    });

    return NextResponse.json({ success: true, data: result.data });
  } catch (error) {
    if (error instanceof UnifiedTransactionsError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: error.status }
      );
    }

    console.error("Erro ao buscar transações unificadas (admin):", error);
    return NextResponse.json(
      { success: false, error: "Erro interno do servidor" },
      { status: 500 }
    );
  }
}
