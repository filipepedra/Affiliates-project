import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";

// Cache em memória para performance
let mccCategoriesCache: Record<string, string> | null = null;

/**
 * Carrega o arquivo otimizado mcc-mappings-category-only.json
 */
const loadMCCCategories = (): Record<string, string> => {
  if (mccCategoriesCache) {
    return mccCategoriesCache;
  }

  try {
    const categoriesPath = path.join(
      process.cwd(),
      "src/data/mcc-mappings-category-only.json"
    );

    if (fs.existsSync(categoriesPath)) {
      const data = fs.readFileSync(categoriesPath, "utf-8");
      mccCategoriesCache = JSON.parse(data);
      return mccCategoriesCache || {};
    }

    console.warn("Arquivo mcc-mappings-category-only.json não encontrado");
    return {};
  } catch (error) {
    console.error("Erro ao carregar categorias MCC:", error);
    return {};
  }
};

/**
 * Busca categoria de um código MCC específico no arquivo otimizado
 */
const getCategoryByMCCSimple = (mccCode: string): string | null => {
  const categories = loadMCCCategories();
  return categories[mccCode] || null;
};

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const mccCode = searchParams.get("code");
  const mccCodes = searchParams.get("codes");

  try {
    if (mccCode) {
      // Busca única
      const category = getCategoryByMCCSimple(mccCode);

      if (!category) {
        return NextResponse.json(
          {
            success: false,
            error: "Código MCC não encontrado no mapeamento otimizado",
            code: mccCode,
          },
          { status: 404 }
        );
      }

      return NextResponse.json({
        success: true,
        data: {
          code: mccCode,
          category: category,
        },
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

      const categories = loadMCCCategories();
      const results: Record<string, string> = {};

      codes.forEach(code => {
        const category = categories[code];
        if (category) {
          results[code] = category;
        }
      });

      return NextResponse.json({
        success: true,
        data: results,
        found: Object.keys(results).length,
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
