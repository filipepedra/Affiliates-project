import { NextRequest, NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import { auth } from "@clerk/nextjs/server";
import { subMonths, format } from "date-fns";

const prisma = new PrismaClient();

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const creditDebitType = searchParams.get("type"); // "DEBITO" ou "CREDITO"

    // Validar parâmetro type
    if (!creditDebitType || !["DEBITO", "CREDITO"].includes(creditDebitType)) {
      return NextResponse.json(
        {
          success: false,
          error: "Parâmetro 'type' deve ser 'DEBITO' ou 'CREDITO'",
        },
        { status: 400 }
      );
    }

    // Buscar usuário autenticado
    const { userId: clerkUserId } = await auth();
    if (!clerkUserId) {
      return NextResponse.json(
        { success: false, error: "Usuário não autenticado" },
        { status: 401 }
      );
    }

    // Buscar o usuário no banco pelo Clerk ID
    const user = await prisma.user.findUnique({
      where: { clerkId: clerkUserId },
      select: { id: true },
    });

    if (!user) {
      return NextResponse.json(
        { success: false, error: "Usuário não encontrado no banco de dados" },
        { status: 404 }
      );
    }

    // Calcular data de 6 meses atrás
    const sixMonthsAgo = subMonths(new Date(), 5);
    const sixMonthsAgoStr = format(sixMonthsAgo, "yyyy-MM");

    console.log(
      `🔍 Buscando transações unificadas: userId=${user.id}, type=${creditDebitType}, desde=${sixMonthsAgoStr}`
    );

    // Buscar transações filtradas
    const transactions = await prisma.unifiedTransactions.findMany({
      where: {
        userId: user.id,
        creditDebitType: creditDebitType,
        sameHolder: false,
        isBillPayment: false,
        isInvestment: false,
        monthYear: {
          gte: sixMonthsAgoStr,
        },
      },
      select: {
        amount: true,
        monthYear: true,
        category: true,
      },
    });

    console.log(`✅ Encontradas ${transactions.length} transações unificadas`);

    // Agrupar por mês
    const monthlyTotals: Record<string, number> = {};
    const categoriesByMonth: Record<string, Record<string, number>> = {};
    const overallCategories: Record<string, number> = {};

    transactions.forEach(transaction => {
      const month = transaction.monthYear;
      const amount = Math.abs(transaction.amount); // Usar valor absoluto
      const category = transaction.category || "Sem categoria";

      // Total por mês
      monthlyTotals[month] = (monthlyTotals[month] || 0) + amount;

      // Categorias por mês
      if (!categoriesByMonth[month]) {
        categoriesByMonth[month] = {};
      }
      categoriesByMonth[month][category] =
        (categoriesByMonth[month][category] || 0) + amount;

      // Total geral por categoria
      overallCategories[category] = (overallCategories[category] || 0) + amount;
    });

    // Converter para arrays ordenados
    const monthlyData = Object.entries(monthlyTotals)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, total]) => ({ month, total }));

    const categoriesByMonthData = Object.entries(categoriesByMonth)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, categories]) => ({
        month,
        categories: Object.entries(categories)
          .map(([name, value]) => ({ name, value }))
          .sort((a, b) => b.value - a.value),
      }));

    const overallCategoriesData = Object.entries(overallCategories)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);

    const response = {
      success: true,
      data: {
        monthlyTotals: monthlyData,
        categoriesByMonth: categoriesByMonthData,
        overallCategories: overallCategoriesData,
        totalTransactions: transactions.length,
      },
    };

    console.log(
      `📊 Dados processados: ${monthlyData.length} meses, ${overallCategoriesData.length} categorias`
    );
    return NextResponse.json(response);
  } catch (error) {
    console.error("❌ Erro ao buscar transações unificadas:", error);
    return NextResponse.json(
      { success: false, error: "Erro interno do servidor" },
      { status: 500 }
    );
  } finally {
    await prisma.$disconnect();
  }
}
