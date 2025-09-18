import { promises as fs } from "fs";
import path from "path";
import {
  EXPENSE_CATEGORIES,
  formatCategoriesForPrompt,
} from "../src/lib/constants/expense-categories";

interface MCCCode {
  mcc: string;
  edited_description: string;
  combined_description: string;
  usda_description: string;
  irs_description: string;
  irs_reportable: string;
  id: number;
}

interface MCCMapping {
  description: string;
  category: string;
  confidence: number;
  reasoning: string;
  verified: boolean;
}

interface GeminiResponse {
  mappings: Record<
    string,
    {
      category: string;
      confidence: number;
      reasoning: string;
    }
  >;
}

const categorizeWithGemini = async (
  mccCodes: MCCCode[]
): Promise<Record<string, MCCMapping>> => {
  const batchSize = 20; // Processar em lotes menores para melhor qualidade
  const results: Record<string, MCCMapping> = {};
  const totalBatches = Math.ceil(mccCodes.length / batchSize);

  console.log(
    `🚀 Iniciando categorização de ${mccCodes.length} códigos MCC em ${totalBatches} lotes`
  );

  for (let i = 0; i < mccCodes.length; i += batchSize) {
    const batch = mccCodes.slice(i, i + batchSize);
    const batchNumber = Math.floor(i / batchSize) + 1;

    console.log(
      `📦 Processando lote ${batchNumber}/${totalBatches} (códigos ${i + 1}-${Math.min(i + batchSize, mccCodes.length)})`
    );

    const prompt = `Você é um especialista em códigos MCC (Merchant Category Code). 
Categorize cada código MCC nas seguintes categorias do sistema Teller:

${formatCategoriesForPrompt()}

INSTRUÇÕES IMPORTANTES:
1. Analise cuidadosamente cada descrição
2. Escolha a categoria mais apropriada
3. Se não tiver certeza, use "Outros"
4. Considere o contexto brasileiro quando possível

Para cada código MCC, forneça:
- category: Uma das categorias listadas acima
- confidence: Nível de confiança de 0.0 a 1.0
- reasoning: Breve explicação da escolha

RESPONDA APENAS com este JSON (sem markdown, sem explicações extras):
{
  "mappings": {
    "0742": {
      "category": "Pets",
      "confidence": 0.95,
      "reasoning": "Serviços veterinários são claramente relacionados a pets"
    }
  }
}

Códigos para categorizar:
${batch.map(code => `${code.mcc}: ${code.combined_description}`).join("\n")}`;

    try {
      const response = await fetch("http://localhost:3000/api/test-gemini", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const data = await response.json();

      if (data.success && data.response) {
        try {
          // Limpar a resposta removendo markdown se houver
          const cleanResponse = data.response
            .replace(/```json\n?|\n?```/g, "")
            .trim();
          const parsed: GeminiResponse = JSON.parse(cleanResponse);

          // Processar cada mapeamento
          Object.entries(parsed.mappings).forEach(([code, mapping]) => {
            const originalCode = batch.find(c => c.mcc === code);
            if (originalCode) {
              results[code] = {
                description: originalCode.combined_description,
                category: mapping.category,
                confidence: mapping.confidence,
                reasoning: mapping.reasoning,
                verified: false,
              };
            }
          });

          console.log(
            `✅ Lote ${batchNumber} processado com sucesso (${Object.keys(parsed.mappings).length} códigos)`
          );
        } catch (parseError) {
          console.error(
            `❌ Erro ao parsear resposta do lote ${batchNumber}:`,
            parseError
          );
          console.log("Resposta recebida:", data.response);
        }
      } else {
        console.error(
          `❌ Erro na API do lote ${batchNumber}:`,
          data.error || "Resposta inválida"
        );
      }
    } catch (error) {
      console.error(`❌ Erro na requisição do lote ${batchNumber}:`, error);
    }

    // Delay entre lotes para não sobrecarregar a API
    if (i + batchSize < mccCodes.length) {
      console.log("⏳ Aguardando 2 segundos antes do próximo lote...");
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  }

  console.log(
    `🎉 Categorização concluída! ${Object.keys(results).length}/${mccCodes.length} códigos processados`
  );
  return results;
};

const main = async () => {
  try {
    console.log("🔍 Carregando códigos MCC...");

    // Carregar códigos MCC originais
    const mccCodesPath = path.join(process.cwd(), "src/data/mcc_codes.json");
    const mccCodesData = await fs.readFile(mccCodesPath, "utf-8");
    const mccCodes: MCCCode[] = JSON.parse(mccCodesData);

    console.log(`📊 Carregados ${mccCodes.length} códigos MCC`);

    // Categorizar com Gemini
    const mappings = await categorizeWithGemini(mccCodes);

    if (Object.keys(mappings).length === 0) {
      console.error(
        "❌ Nenhum código foi categorizado. Verifique os logs de erro acima."
      );
      process.exit(1);
    }

    // Salvar mapeamentos
    const outputPath = path.join(process.cwd(), "src/data/mcc-mappings.json");
    await fs.writeFile(outputPath, JSON.stringify(mappings, null, 2));

    // Estatísticas
    const stats = EXPENSE_CATEGORIES.reduce(
      (acc, category) => {
        acc[category] = Object.values(mappings).filter(
          m => m.category === category
        ).length;
        return acc;
      },
      {} as Record<string, number>
    );

    console.log("\n📈 Estatísticas por categoria:");
    Object.entries(stats).forEach(([category, count]) => {
      if (count > 0) {
        console.log(`  ${category}: ${count} códigos`);
      }
    });

    const lowConfidence = Object.values(mappings).filter(
      m => m.confidence < 0.7
    ).length;
    const unverified = Object.values(mappings).filter(m => !m.verified).length;

    console.log(`\n📋 Resumo:`);
    console.log(
      `  ✅ Total processado: ${Object.keys(mappings).length} códigos`
    );
    console.log(`  ⚠️  Baixa confiança (<0.7): ${lowConfidence} códigos`);
    console.log(`  🔍 Não verificados: ${unverified} códigos`);
    console.log(`  📁 Arquivo salvo em: ${outputPath}`);

    console.log("\n🎯 Próximos passos:");
    console.log(
      "  1. Acesse /admin/mcc-categorization para revisar as categorizações"
    );
    console.log("  2. Foque nos códigos com baixa confiança");
    console.log("  3. Verifique e aprove as categorizações corretas");
  } catch (error) {
    console.error("❌ Erro na categorização:", error);
    process.exit(1);
  }
};

// Executar apenas se chamado diretamente
if (require.main === module) {
  main();
}

export { main as categorizeMCCCodes };
