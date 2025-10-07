import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { prisma } from "@/lib/prisma";

// Verificar se a API key está configurada
if (!process.env.GOOGLE_API_KEY) {
  throw new Error(
    "GOOGLE_API_KEY não está configurada. Adicione GOOGLE_API_KEY no arquivo .env.local"
  );
}

// Verificar se a DATABASE_URL está configurada
if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL não está configurada. Adicione DATABASE_URL no arquivo .env"
  );
}

// Configurar o modelo LangChain com Gemini
const llm = new ChatGoogleGenerativeAI({
  apiKey: process.env.GOOGLE_API_KEY,
  model: "gemini-2.5-flash", // Versão mais recente disponível na API v1
  maxOutputTokens: 2048,
  temperature: 0.1, // Baixa temperatura para queries SQL mais precisas
  apiVersion: "v1", // Usar versão estável v1 em vez de v1beta
});

// Função para serializar dados com BigInt
function serializeForJson(data: unknown): string {
  return JSON.stringify(data, (key, value) =>
    typeof value === "bigint" ? value.toString() : value
  );
}

// Função para executar query SQL no banco de dados
async function executeSqlQuery(query: string, userId: string) {
  try {
    // Limpar markdown da query (remover ```sql e ```)
    const cleanQuery = query
      .replace(/```sql\s*/g, "")
      .replace(/```\s*/g, "")
      .trim();

    // Substituir placeholders na query
    const finalQuery = cleanQuery.replace(/\{userId\}/g, userId);

    console.log("🔍 Executando query SQL:", finalQuery);

    // Executar query usando Prisma
    const result = await prisma.$queryRawUnsafe(finalQuery);

    console.log("✅ Resultado da query:", result);
    return result;
  } catch (error) {
    console.error("❌ Erro ao executar query SQL:", error);
    throw error;
  }
}

// Função para gerar query SQL baseada na pergunta
async function generateSqlQuery(question: string) {
  // Obter data atual para referência
  const currentDate = new Date();
  const currentDateStr = currentDate.toISOString().split("T")[0]; // YYYY-MM-DD

  const prompt = `
Você é um especialista em SQL e análise financeira. Gere uma query SQL para responder à pergunta do usuário.

DATA ATUAL: ${currentDateStr} (${currentDate.toLocaleDateString("pt-BR", { timeZone: "UTC" })})

Estrutura da tabela "UnifiedTransactions":
- id: String (Identificador único)
- sourceType: String ('account' ou 'credit_card')
- transactionId: String (ID original da transação)
- transactionName: String (Nome da transação - use para buscar destinatários, lojas, marcas, estabelecimentos)
- amount: Float (Valor da transação)
- currency: String (Moeda, padrão 'BRL')
- transactionDate: DateTime (Data da transação)
- transactionDateTime: DateTime (Timestamp completo)
- creditDebitType: String ('CREDITO' ou 'DEBITO')
- transactionType: String ('PAGAMENTO', 'TARIFA', etc.)
- paymentType: String ('A_VISTA' ou 'A_PRAZO', apenas cartão)
- payeeMcc: Int (Código MCC do estabelecimento)
- chargeNumber: Int (Número da parcela)
- chargeIdentificator: Int (ID da cobrança)
- otherCreditsType: String (Tipo de crédito)
- feeType: String (Tipo de tarifa)
- isInstallment: Boolean (Se é parcelado)
- userId: String (ID do usuário)
- accountId: String (ID da conta)
- organizationName: String (Nome da organização)
- monthYear: String (Ano-mês no formato 'YYYY-MM')
- dayOfWeek: Int (Dia da semana 1-7)
- amountAbs: Float (Valor absoluto)

Regras importantes:
1. SEMPRE filtre por "userId" = '{userId}' para mostrar apenas dados do usuário atual
2. Use valores em reais (BRL) nos resultados
3. Para análises de gastos, use "creditDebitType" = 'DEBITO'
4. Para análises de receitas, use "creditDebitType" = 'CREDITO'
5. Use "monthYear" para agrupamentos por mês
6. Use "payeeMcc" para categorização de gastos
7. Seja preciso com as consultas SQL
8. Use PostgreSQL syntax
9. Para datas, use CURRENT_DATE, CURRENT_MONTH, etc.
10. Para o mês atual, use: EXTRACT(YEAR FROM CURRENT_DATE) || '-' || LPAD(EXTRACT(MONTH FROM CURRENT_DATE)::text, 2, '0')
11. SEMPRE use aspas duplas para nomes de tabelas e colunas: "UnifiedTransactions", "userId", "amount", etc.

REGRAS ESPECÍFICAS PARA BUSCA:
12. Para buscar transferências para pessoas, lojas, marcas, estabelecimentos comerciais, comércios, sites ou qualquer destinatário: use o campo "transactionName" com busca case-insensitive
13. Use ILIKE para busca case-insensitive: "transactionName" ILIKE '%termo%'
14. Para busca sem acentos, use múltiplas variações com OR quando necessário: 
    "transactionName" ILIKE '%termo%' OR "transactionName" ILIKE '%término%' OR "transactionName" ILIKE '%termino%'
    - Crie variações comuns: á/a, é/e, í/i, ó/o, ú/u, ç/c, ã/a, õ/o
    - Exemplo: "café" -> "cafe" OR "café"
15. Para múltiplas transações sem especificação de período: considere os últimos 60 dias (CURRENT_DATE - INTERVAL '60 days')
16. SEMPRE inclua informações sobre período de tempo e número de transações nos resultados
17. REGRAS IMPORTANTES PARA GROUP BY:
    - Todas as colunas no SELECT que não são funções de agregação (COUNT, SUM, AVG, MIN, MAX) DEVEM estar no GROUP BY
    - Se quiser mostrar uma data específica, use MIN() ou MAX() em vez de coluna direta
    - Exemplo correto: SELECT "monthYear", COUNT(*), MIN("transactionDate") FROM ... GROUP BY "monthYear"
    - Exemplo incorreto: SELECT "monthYear", "transactionDate", COUNT(*) FROM ... GROUP BY "monthYear"

Pergunta do usuário: "${question}"

IMPORTANTE: Retorne APENAS a query SQL pura, sem markdown, sem explicações, sem texto adicional. Apenas a query SQL que pode ser executada diretamente no banco de dados. Use '{userId}' (com aspas simples) como placeholder para o ID do usuário.
`;

  console.log("📝 [SQLDatabaseChain] Prompt enviado para gerar query SQL:");
  console.log("=".repeat(80));
  console.log(prompt);
  console.log("=".repeat(80));

  const response = await llm.invoke(prompt);
  const sqlQuery = response.content as string;

  console.log("🤖 [SQLDatabaseChain] Query SQL gerada:");
  console.log("=".repeat(80));
  console.log(sqlQuery);
  console.log("=".repeat(80));

  return sqlQuery;
}

// Função para interpretar resultados e gerar resposta final
async function interpretResults(
  question: string,
  sqlResult: unknown,
  sqlQuery: string
) {
  // Obter data atual para referência
  const currentDate = new Date();
  const currentDateStr = currentDate.toLocaleDateString("pt-BR", {
    timeZone: "UTC",
  });

  const prompt = `
Você é um assistente financeiro especializado em análise de dados bancários.

Pergunta do usuário: "${question}"

Query SQL executada:
${sqlQuery}

Resultado da query:
${serializeForJson(sqlResult)}

Instruções:
1. Analise o resultado da query SQL
2. Responda à pergunta do usuário de forma clara e educativa
3. Use valores em reais (BRL) formatados adequadamente
4. Explique o que os dados significam
5. Se houver insights interessantes, mencione-os
6. Seja preciso e útil
7. Responda em português brasileiro
8. SEMPRE inclua na resposta:
   - O número total de transações consideradas
   - O período de tempo analisado (ex: "últimos 60 dias", "mês de dezembro", etc.)
   - Data atual como referência: ${currentDateStr}

IMPORTANTE: Seja sempre transparente sobre o escopo dos dados analisados (quantas transações e em qual período).

Resposta:
`;

  const response = await llm.invoke(prompt);
  return response.content as string;
}

// Função principal para criar respostas baseadas em SQL
export async function createSqlDatabaseChain() {
  try {
    return {
      invoke: async ({ input, userId }: { input: string; userId: string }) => {
        try {
          console.log("🚀 [SQLDatabaseChain] Iniciando fluxo NL2SQL");
          console.log("👤 [SQLDatabaseChain] Usuário:", userId);
          console.log("❓ [SQLDatabaseChain] Pergunta:", input);
          console.log("=".repeat(80));

          // 1. Gerar query SQL
          const sqlQuery = await generateSqlQuery(input);

          // 2. Executar query no banco
          const sqlResult = await executeSqlQuery(sqlQuery, userId);

          // 3. Interpretar resultados e gerar resposta final
          const finalResponse = await interpretResults(
            input,
            sqlResult,
            sqlQuery
          );

          console.log(
            "✅ [SQLDatabaseChain] Fluxo NL2SQL concluído com sucesso!"
          );
          console.log("=".repeat(80));

          return {
            content: finalResponse,
            sqlQuery: sqlQuery,
            sqlResult: sqlResult,
          };
        } catch (error) {
          console.error("❌ [SQLDatabaseChain] Erro no fluxo SQL:", error);
          // Fallback para resposta sem SQL
          const fallbackResponse = await llm.invoke(`
Você é um assistente financeiro. Houve um erro ao consultar o banco de dados.

Pergunta do usuário: "${input}"

Responda de forma educativa explicando que houve um problema técnico e sugira formas alternativas de obter a informação.
`);
          return {
            content: fallbackResponse.content,
            error: "Erro ao executar consulta SQL",
          };
        }
      },
    };
  } catch (error) {
    console.error("Erro ao criar SqlDatabaseChain:", error);
    throw error;
  }
}

// Função para validar a configuração
export function validateSqlDatabaseConfig() {
  if (!process.env.GOOGLE_API_KEY) {
    return {
      isValid: false,
      error: "GOOGLE_API_KEY não encontrada",
    };
  }

  if (!process.env.DATABASE_URL) {
    return {
      isValid: false,
      error: "DATABASE_URL não encontrada",
    };
  }

  if (!process.env.GOOGLE_API_KEY.startsWith("AIza")) {
    return {
      isValid: false,
      error: "GOOGLE_API_KEY parece estar em formato incorreto",
    };
  }

  return {
    isValid: true,
    error: null,
  };
}
