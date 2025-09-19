import { NextResponse } from "next/server";
import { getAllMCCMappings } from "@/lib/mcc-mapping";
import fs from "fs";
import path from "path";

export async function POST() {
  try {
    // Buscar todos os mapeamentos
    const allMappings = await getAllMCCMappings();

    // Criar arquivo otimizado apenas com code -> category
    const optimizedMappings: Record<string, string> = {};

    Object.entries(allMappings).forEach(([code, mapping]) => {
      optimizedMappings[code] = mapping.category;
    });

    // Salvar no arquivo otimizado
    const optimizedPath = path.join(
      process.cwd(),
      "src/data/mcc-mappings-category-only.json"
    );

    await fs.promises.writeFile(
      optimizedPath,
      JSON.stringify(optimizedMappings, null, 2)
    );

    console.log(
      `✅ Arquivo otimizado criado com ${Object.keys(optimizedMappings).length} códigos MCC`
    );

    return NextResponse.json({
      success: true,
      message: "Arquivo otimizado criado com sucesso",
      count: Object.keys(optimizedMappings).length,
      filePath: "src/data/mcc-mappings-category-only.json",
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("❌ Erro ao criar arquivo otimizado:", error);
    return NextResponse.json(
      { success: false, error: "Erro interno do servidor" },
      { status: 500 }
    );
  }
}
