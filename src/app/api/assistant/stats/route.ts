import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  getLastCompleteMonthStart,
  getLastCompleteMonthEnd,
} from "@/lib/utils";

export const dynamic = "force-dynamic";

interface TransactionStats {
  totalSpent: number;
  topCategories: Array<{
    mcc: string;
    total: number;
    count: number;
    emoji: string;
    name: string;
  }>;
}

// MCC to category mapping with emojis and names
const getMCCDetails = (mcc: string) => {
  const mccMap: { [key: string]: { name: string; emoji: string } } = {
    // Food & Restaurants
    "5411": { name: "Supermercados", emoji: "🛒" },
    "5812": { name: "Restaurantes", emoji: "🍽️" },
    "5814": { name: "Fast Food", emoji: "🍟" },
    "5499": { name: "Padarias", emoji: "🥖" },
    "5921": { name: "Bebidas", emoji: "🥤" },

    // Gas & Transportation
    "5541": { name: "Postos de Gasolina", emoji: "⛽" },
    "4111": { name: "Transporte", emoji: "🚗" },
    "4112": { name: "Transporte Público", emoji: "🚌" },
    "4121": { name: "Táxi/Uber", emoji: "🚕" },
    "3000": { name: "Companhias Aéreas", emoji: "✈️" },

    // Health & Pharmacy
    "5912": { name: "Farmácias", emoji: "💊" },
    "8011": { name: "Médicos", emoji: "👨‍⚕️" },
    "8021": { name: "Dentistas", emoji: "🦷" },

    // Shopping & Retail
    "5691": { name: "Roupas", emoji: "👕" },
    "5655": { name: "Esportes", emoji: "⚽" },
    "5732": { name: "Eletrônicos", emoji: "📱" },
    "5311": { name: "Lojas de Departamento", emoji: "🏬" },
    "5999": { name: "Compras Online", emoji: "💻" },

    // Entertainment
    "7997": { name: "Lazer e cultura", emoji: "🎬" },
    "7832": { name: "Cinema", emoji: "🎥" },
    "7991": { name: "Academia", emoji: "💪" },
    "5815": { name: "Streaming", emoji: "📺" },

    // Services
    "7230": { name: "Salão de Beleza", emoji: "💄" },
    "5200": { name: "Casa e Construção", emoji: "🏠" },
    "5300": { name: "Atacado", emoji: "📦" },
    "5943": { name: "Papelarias", emoji: "📝" },
    "6011": { name: "Bancos", emoji: "🏦" },

    // Common Brazilian MCCs
    "5942": { name: "Livrarias", emoji: "📖" },
    "5947": { name: "Presentes", emoji: "🎁" },
    "5948": { name: "Bagagem", emoji: "🧳" },
    "5964": { name: "Catálogo", emoji: "📰" },
    "5977": { name: "Cosméticos", emoji: "💋" },
  };

  return mccMap[mcc] || { name: "Outras Compras", emoji: "💳" };
};

export async function GET() {
  try {
    // Handle authentication
    let session;
    try {
      session = await auth();
      if (!session?.userId) {
        return new NextResponse("Não autorizado", { status: 401 });
      }
    } catch (error) {
      console.error("Error authenticating user:", error);
      return new NextResponse("Erro de autenticação", { status: 401 });
    }

    // Get user from database
    let dbUser;
    try {
      dbUser = await prisma.user.findUnique({
        where: { clerkId: session.userId },
      });

      if (!dbUser) {
        return new NextResponse("Usuário não encontrado", { status: 404 });
      }
    } catch (error) {
      console.error("Error fetching user from database:", error);

      return new NextResponse("Database error", { status: 500 });
    }

    // Get transactions from the last complete month only
    const filterDateStart = getLastCompleteMonthStart();
    const filterDateEnd = getLastCompleteMonthEnd();

    let transactions;
    try {
      transactions = await prisma.creditCardTransaction.findMany({
        where: {
          creditCard: {
            userId: dbUser.id,
          },
          transactionDateTime: {
            gte: filterDateStart,
            lte: filterDateEnd,
          },
          creditDebitType: "DEBITO", // Only debit transactions (expenses)
        },
        orderBy: { transactionDateTime: "desc" },
      });
    } catch (error) {
      console.error("Error fetching transactions:", error);
      return new NextResponse("Database error", { status: 500 });
    }

    // Calculate total spent
    const totalSpent = transactions.reduce((sum, tx) => sum + tx.amount, 0);

    // Group by MCC and get top 3
    const mccGroups: { [key: string]: { total: number; count: number } } = {};
    transactions.forEach(tx => {
      if (tx.payeeMCC) {
        const mcc = tx.payeeMCC.toString();
        if (!mccGroups[mcc]) {
          mccGroups[mcc] = { total: 0, count: 0 };
        }
        mccGroups[mcc].total += tx.amount;
        mccGroups[mcc].count += 1;
      }
    });

    const topCategories = Object.entries(mccGroups)
      .sort(([, a], [, b]) => b.total - a.total)
      .slice(0, 3)
      .map(([mcc, data]) => {
        const details = getMCCDetails(mcc);
        return {
          mcc,
          total: data.total,
          count: data.count,
          emoji: details.emoji,
          name: details.name,
        };
      });

    const stats: TransactionStats = {
      totalSpent,
      topCategories,
    };

    console.log(
      `📊 Generated stats for user: ${totalSpent} total, ${topCategories.length} categories`
    );

    return NextResponse.json({
      success: true,
      stats,
    });
  } catch (error) {
    console.error("❌ Error in assistant stats API:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Erro desconhecido",
      },
      { status: 500 }
    );
  }
}
