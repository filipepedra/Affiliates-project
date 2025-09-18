import { NextRequest, NextResponse } from "next/server";
import { getAllMCCMappings, clearMCCMappingsCache } from "@/lib/mcc-mapping";

export async function GET(request: NextRequest) {
  try {
    const mappings = await getAllMCCMappings();

    return NextResponse.json(mappings, {
      headers: {
        "Cache-Control": "public, max-age=3600", // Cache por 1 hora
      },
    });
  } catch (error) {
    console.error("Erro ao buscar mapeamentos MCC:", error);
    return NextResponse.json(
      { error: "Erro interno do servidor" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const { mappings } = await request.json();

    if (!mappings || typeof mappings !== "object") {
      return NextResponse.json(
        { success: false, error: "Dados de mapeamentos inválidos" },
        { status: 400 }
      );
    }

    // Validar estrutura dos dados
    const mappingEntries = Object.entries(mappings);
    for (const [code, mapping] of mappingEntries) {
      if (!mapping || typeof mapping !== "object") {
        return NextResponse.json(
          { success: false, error: `Mapeamento inválido para código ${code}` },
          { status: 400 }
        );
      }

      const requiredFields = [
        "description",
        "category",
        "confidence",
        "reasoning",
        "verified",
      ];
      for (const field of requiredFields) {
        if (!(field in mapping)) {
          return NextResponse.json(
            {
              success: false,
              error: `Campo '${field}' faltando no código ${code}`,
            },
            { status: 400 }
          );
        }
      }
    }

    // Salvar no arquivo JSON
    const fs = await import("fs");
    const path = await import("path");

    const mappingsPath = path.join(process.cwd(), "src/data/mcc-mappings.json");

    // Criar backup antes de salvar
    const backupPath = path.join(
      process.cwd(),
      "src/data/mcc-mappings.backup.json"
    );
    if (fs.existsSync(mappingsPath)) {
      await fs.promises.copyFile(mappingsPath, backupPath);
    }

    // Salvar os novos dados
    await fs.promises.writeFile(
      mappingsPath,
      JSON.stringify(mappings, null, 2)
    );

    // Limpar cache para forçar reload dos novos dados
    clearMCCMappingsCache();

    console.log(
      `✅ Mapeamentos MCC salvos com sucesso: ${Object.keys(mappings).length} códigos`
    );

    return NextResponse.json({
      success: true,
      message: "Mapeamentos salvos com sucesso",
      count: Object.keys(mappings).length,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("❌ Erro ao salvar mapeamentos MCC:", error);
    return NextResponse.json(
      { success: false, error: "Erro interno do servidor" },
      { status: 500 }
    );
  }
}
