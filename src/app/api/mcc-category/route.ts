import { NextRequest, NextResponse } from "next/server";
import { getCategoryByMCC, getCategoriesByMCCs } from "@/lib/mcc-mapping";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const mccCode = searchParams.get("code");
  const mccCodes = searchParams.get("codes");

  try {
    if (mccCode) {
      // Busca única
      const category = await getCategoryByMCC(mccCode);

      if (!category) {
        return NextResponse.json(
          { success: false, error: "Código MCC não encontrado", code: mccCode },
          { status: 404 }
        );
      }

      return NextResponse.json({
        success: true,
        data: category,
      });
    }

    if (mccCodes) {
      // Busca múltipla
      const codes = mccCodes
        .split(",")
        .map(code => code.trim())
        .filter(Boolean);

      if (codes.length === 0) {
        return NextResponse.json(
          { success: false, error: "Nenhum código MCC válido fornecido" },
          { status: 400 }
        );
      }

      const categories = await getCategoriesByMCCs(codes);

      return NextResponse.json({
        success: true,
        data: categories,
        found: Object.keys(categories).length,
        requested: codes.length,
      });
    }

    return NextResponse.json(
      { success: false, error: 'Parâmetro "code" ou "codes" é obrigatório' },
      { status: 400 }
    );
  } catch (error) {
    console.error("Erro ao buscar categoria MCC:", error);
    return NextResponse.json(
      { success: false, error: "Erro interno do servidor" },
      { status: 500 }
    );
  }
}
