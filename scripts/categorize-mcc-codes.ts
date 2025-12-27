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

const BATCH_SIZE = 10; // Processar 10 códigos por vez
const DELAY_BETWEEN_BATCHES = 2000; // 2 segundos entre lotes

async function loadMCCCodes(): Promise<MCCCode[]> {
  const filePath = path.join(process.cwd(), "src/data/mcc_codes.json");
  const data = await fs.readFile(filePath, "utf-8");
  return JSON.parse(data);
}

async function loadExistingMappings(): Promise<Record<string, MCCMapping>> {
  try {
    const filePath = path.join(process.cwd(), "src/data/mcc-mappings.json");
    const data = await fs.readFile(filePath, "utf-8");
    return JSON.parse(data);
  } catch (error) {
    console.log("No existing mappings found, starting from scratch");
    return {};
  }
}

function createPrompt(batch: MCCCode[]): string {
  return `Você é um especialista em categorização de transações financeiras. Analise os códigos MCC (Merchant Category Code) abaixo e categorize cada um deles.

Para cada código MCC, você deve:
1. Analisar a descrição do estabelecimento
2. Escolher UMA categoria das opções disponíveis
3. Dar uma nota de confiança de 0 a 1 (onde 1 = muito confiante)
4. Explicar brevemente o motivo da escolha

Categorias disponíveis:
${formatCategoriesForPrompt()}

IMPORTANTE: 
- Escolha sempre a categoria mais específica possível
- Se houver dúvida entre duas categorias, escolha a mais comum
- Mantenha consistência nas escolhas
- Use confiança alta (0.8-1.0) apenas quando tiver certeza absoluta

Responda APENAS com um JSON válido no formato:
{
  "mappings": {
    "CÓDIGO_MCC": {
      "category": "Nome da Categoria",
      "confidence": 0.85,
      "reasoning": "Explicação breve"
    }
  }
}

Códigos para categorizar:
${batch.map(code => `${code.mcc}: ${code.combined_description}`).join("\n")}`;
}

async function callGeminiAPI(prompt: string): Promise<GeminiResponse> {
  const maxRetries = 3;
  let lastError: Error;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetch(
        "http://localhost:3000/api/teste-categorizador",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt }),
        }
      );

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
          return parsed;
        } catch (parseError) {
          console.error("Error parsing response:", data.response);
          throw new Error(`Parse error: ${parseError}`);
        }
      } else {
        throw new Error(data.error || "Invalid API response");
      }
    } catch (error) {
      lastError = error as Error;
      console.error(
        `Attempt ${attempt}/${maxRetries} failed:`,
        error instanceof Error ? error.message : error
      );

      if (attempt < maxRetries) {
        const delay = 1000 * attempt; // Delay progressivo
        console.log(`Waiting ${delay}ms before the next attempt...`);
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }
  }

  throw lastError!;
}

async function processBatch(
  batch: MCCCode[],
  batchNumber: number,
  results: Record<string, MCCMapping>
): Promise<void> {
  console.log(`\n🔄 Processing batch ${batchNumber} (${batch.length} codes)`);

  const prompt = createPrompt(batch);

  try {
    const parsed = await callGeminiAPI(prompt);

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
      `✅ Batch ${batchNumber} processed successfully (${Object.keys(parsed.mappings).length} codes)`
    );
  } catch (error) {
    console.error(`❌ Error in batch ${batchNumber}:`, error);
    throw error;
  }
}

async function main() {
  try {
    console.log("🚀 Starting automatic MCC code categorization");

    // Carregar códigos MCC
    console.log("📂 Loading MCC codes...");
    const mccCodes = await loadMCCCodes();
    console.log(`📊 ${mccCodes.length} MCC codes loaded`);

    // Carregar mapeamentos existentes
    console.log("📂 Loading existing mappings...");
    const existingMappings = await loadExistingMappings();
    const existingCount = Object.keys(existingMappings).length;
    console.log(`📊 ${existingCount} existing mappings found`);

    // Filtrar códigos que ainda não foram mapeados
    const unmappedCodes = mccCodes.filter(code => !existingMappings[code.mcc]);
    console.log(`📊 ${unmappedCodes.length} codes need mapping`);

    if (unmappedCodes.length === 0) {
      console.log("✅ All codes are already mapped!");
      return;
    }

    // Dividir em lotes
    const batches: MCCCode[][] = [];
    for (let i = 0; i < unmappedCodes.length; i += BATCH_SIZE) {
      batches.push(unmappedCodes.slice(i, i + BATCH_SIZE));
    }

    console.log(
      `📦 ${batches.length} batches will be processed (${BATCH_SIZE} codes per batch)`
    );

    // Processar cada lote
    const results: Record<string, MCCMapping> = { ...existingMappings };

    for (let i = 0; i < batches.length; i++) {
      const batch = batches[i];
      const batchNumber = i + 1;

      try {
        await processBatch(batch, batchNumber, results);

        // Delay entre lotes (exceto no último)
        if (i < batches.length - 1) {
          console.log(`⏳ Waiting ${DELAY_BETWEEN_BATCHES}ms...`);
          await new Promise(resolve =>
            setTimeout(resolve, DELAY_BETWEEN_BATCHES)
          );
        }
      } catch (error) {
        console.error(`❌ Batch ${batchNumber} failed, stopping execution`);
        break;
      }
    }

    // Salvar mapeamentos
    const outputPath = path.join(process.cwd(), "src/data/mcc-mappings.json");
    await fs.writeFile(outputPath, JSON.stringify(results, null, 2));

    const totalMapped = Object.keys(results).length;
    const newlyMapped = totalMapped - existingCount;

    console.log("\n🎉 Categorization completed!");
    console.log(`📊 Total mappings: ${totalMapped}`);
    console.log(`📊 New mappings: ${newlyMapped}`);
    console.log(`📁 File saved at: ${outputPath}`);

    // Estatísticas por categoria
    const categoryStats: Record<string, number> = {};
    Object.values(results).forEach(mapping => {
      categoryStats[mapping.category] =
        (categoryStats[mapping.category] || 0) + 1;
    });

    console.log("\n📈 Distribution by category:");
    Object.entries(categoryStats)
      .sort(([, a], [, b]) => b - a)
      .forEach(([category, count]) => {
        console.log(`  ${category}: ${count} codes`);
      });
  } catch (error) {
    console.error("❌ Fatal error:", error);
    process.exit(1);
  }
}

// Executar se chamado diretamente
if (require.main === module) {
  main();
}

export { main };
