/**
 * Utilitário para identificar transações de investimento
 */

export interface UnifiedTransaction {
  id?: string;
  sourceType: "account" | "credit_card";
  transactionId: string;
  transactionName: string;
  amount: number;
  currency: string;
  transactionDate: Date;
  transactionDateTime: Date;
  creditDebitType: "CREDITO" | "DEBITO";
  transactionType?: string | null;
  paymentType?: string | null;
  payeeMcc?: number | null;
  chargeNumber?: number | null;
  chargeIdentificator?: number | null;
  otherCreditsType?: string | null;
  feeType?: string | null;
  isInstallment: boolean;
  userId: string;
  accountId?: string | null;
  bankName?: string | null;
  sameHolder: boolean;
  partiePersonType?: string | null;
  partieCnpjCpf?: string | null;
  monthYear: string;
  dayOfWeek: number;
  amountAbs: number;
  isBillPayment?: boolean;
  isInvestment?: boolean;
}

/**
 * Função para normalizar texto removendo acentos
 */
function normalizeText(text: string): string {
  return text
    .normalize("NFD") // Decompõe caracteres acentuados
    .replace(/[\u0300-\u036f]/g, "") // Remove diacríticos
    .toLowerCase();
}

/**
 * Regex para identificar transações de investimento baseado no nome da transação
 *
 * Palavras-chave consideradas:
 * - "aplicação/aplicacao", "aplicar", "aplicado" - ações de investir
 * - "cdb", "lci", "lca", "lc", "rdb", "debênture/debenture" - tipos de investimento de renda fixa
 * - "tesouro", "selic", "ipca", "prefixado" - títulos do tesouro
 * - "fundo", "fia", "fim", "fidc" - fundos de investimento
 * - "ação/acao", "ações/acoes", "equity" - investimentos em ações
 * - "etf", "bdr", "reit" - produtos de investimento
 * - "vgbl", "pgbl" - seguros com investimento
 * - "renda fixa", "renda variável/variavel" - categorias de investimento
 * - "investimento", "investir", "investido" - termos gerais
 * - "resgate", "resgatar", "resgatado" - resgates de investimento
 * - "caixinha" - aplicações informais/poupança
 * - "xp", "btg", "rico", "clear", "genial", "inter" - corretoras conhecidas
 * - "nubank", "c6", "next", "picpay" - bancos digitais com investimentos
 * - "nu invest", "c6 invest", "next invest" - produtos de investimento específicos
 * - "rendimento", "dividendo", "juros" - retornos de investimento
 * - "portabilidade", "transferência" - movimentações entre investimentos
 */
const INVESTMENT_REGEX = new RegExp(
  [
    // Ações de investir (com e sem acento)
    "aplicacao|aplicar|aplicado",

    // Tipos de investimento de renda fixa (com e sem acento)
    "\\bcdb\\b|\\blci\\b|\\blca\\b|\\blc\\b|\\brdb\\b|debenture",

    // Títulos do tesouro
    "tesouro|selic|ipca|prefixado|\\btn\\b|\\bltn\\b|\\bntn\\b",

    // Fundos de investimento
    "\\bfundo\\b|\\bfia\\b|\\bfim\\b|\\bfidc\\b|\\bfiagro\\b|\\bfiinfra\\b",

    // Ações e equity (com e sem acento)
    "acao|acoes|equity|\\bstock\\b",

    // Produtos de investimento
    "\\betf\\b|\\bbdr\\b|\\breit\\b|\\breits\\b",

    // Seguros com investimento
    "\\bvgbl\\b|\\bpgbl\\b",

    // Categorias de investimento (com e sem acento)
    "renda\\s+fixa|renda\\s+variavel",

    // Termos gerais de investimento
    "investimento|investir|investido|investidor",

    // Resgates
    "resgate|resgatar|resgatado",

    // Caixinha (aplicações informais)
    "caixinha",

    // Corretoras conhecidas
    "\\bxp\\b|\\bbtg\\b|\\brico\\b|\\bclear\\b|\\bgenial\\b|\\binter\\b|\\bmodal\\b|\\bguide\\b",

    // Bancos digitais com investimentos
    "nubank|\\bc6\\b|\\bnext\\b|picpay|\\bnu\\s+invest\\b|\\bc6\\s+invest\\b|\\bnext\\s+invest\\b",

    // Retornos de investimento
    "rendimento|dividendo|\\bjuros\\b|\\bproventos\\b",

    // Movimentações entre investimentos
    "portabilidade|transferencia.*investimento|investimento.*transferencia",

    // Termos específicos do Open Finance
    "resgate_aplic_financeira|aplic_financeira|aplicacao_financeira",
  ].join("|"),
  "i" // Case insensitive
);

/**
 * Tipos de transação que indicam investimento
 */
const INVESTMENT_TRANSACTION_TYPES = [
  "RESGATE_APLIC_FINANCEIRA",
  "APLICACAO_FINANCEIRA",
  "APLIC_FINANCEIRA",
  "INVESTIMENTO",
  "RESGATE_INVESTIMENTO",
];

/**
 * Verifica se o nome da transação indica investimento
 */
function hasInvestmentKeywords(transactionName: string): boolean {
  // Normalizar o texto removendo acentos para melhor matching
  const normalizedName = normalizeText(transactionName);
  return INVESTMENT_REGEX.test(normalizedName);
}

/**
 * Verifica se o tipo da transação indica investimento
 */
function hasInvestmentTransactionType(
  transactionType: string | null | undefined
): boolean {
  if (!transactionType) return false;
  return INVESTMENT_TRANSACTION_TYPES.includes(transactionType.toUpperCase());
}

/**
 * Identifica se uma transação é um investimento
 */
export function identifyInvestment(transaction: UnifiedTransaction): boolean {
  // Deve ser uma transação de conta (não cartão)
  if (transaction.sourceType !== "account") {
    return false;
  }

  // Verificar se o tipo da transação indica investimento
  if (hasInvestmentTransactionType(transaction.transactionType)) {
    return true;
  }

  // Verificar se o nome da transação contém palavras-chave de investimento
  if (hasInvestmentKeywords(transaction.transactionName)) {
    // Se tem palavras-chave de investimento, considerar como investimento independente do creditDebitType
    // Isso captura tanto aplicações (DEBITO) quanto resgates (CREDITO)
    return true;
  }

  return false;
}

/**
 * Processa todas as transações e identifica investimentos
 */
export function processInvestments(
  transactions: UnifiedTransaction[]
): UnifiedTransaction[] {
  return transactions.map(transaction => ({
    ...transaction,
    isInvestment: identifyInvestment(transaction),
  }));
}

/**
 * Identifica investimentos em lote (otimizado para grandes volumes)
 */
export function processInvestmentsBatch(
  transactions: UnifiedTransaction[],
  batchSize: number = 1000
): UnifiedTransaction[] {
  const result: UnifiedTransaction[] = [];

  // Processar em lotes para evitar problemas de memória
  for (let i = 0; i < transactions.length; i += batchSize) {
    const batch = transactions.slice(i, i + batchSize);
    const processedBatch = processInvestments(batch);
    result.push(...processedBatch);
  }

  return result;
}

/**
 * Função para testar o regex com exemplos
 */
export function testInvestmentRegex(): void {
  const testCases = [
    // Testes originais
    "Aplicação em CDB",
    "XP Investimentos",
    "Resgate de aplicação financeira",
    "Aplicação em Tesouro Selic",
    "Fundo de investimento",
    "Compra de ações",
    "Transferência para investimento",
    "Nubank Invest",
    "C6 Investimentos",
    "Rendimento de investimento",
    "Dividendos recebidos",
    "Portabilidade de investimento",
    "RESGATE_APLIC_FINANCEIRA",
    "Aplicação em LCI",
    "Tesouro IPCA",
    "Fundo FIA",
    "ETF BOVA11",
    "BDR da Apple",
    "REIT de shopping",
    "Renda fixa",
    "Renda variável",
    "Juros de investimento",
    "Proventos de ações",
    "Transferência entre investimentos",
    "Aplicação financeira",
    "Resgate de CDB",
    "Compra de debêntures",
    "Investimento em fundo",
    "Aplicação em renda fixa",
    "Resgate de tesouro",
    "Dividendos de ações",
    "Rendimento de CDB",
    "Portabilidade de fundo",
    "Transferência de investimento",
    "Aplicação em LCA",
    "Tesouro prefixado",
    "Fundo de ações",
    "ETF de renda fixa",
    "BDR de tecnologia",
    "REIT de imóveis",
    "Investimento em ações",
    "Resgate de fundo",
    "Aplicação em debêntures",
    "Tesouro Selic",
    "Fundo de renda fixa",
    "ETF de ações",
    "BDR de varejo",
    "REIT de escritórios",
    "Investimento em renda variável",
    "Resgate de tesouro",
    "Aplicação em fundo",
    "Transferência de portabilidade",
    "Investimento em ETF",
    "Resgate de BDR",
    "Aplicação em REIT",
    "Tesouro de inflação",
    "Fundo de inflação",
    "ETF de inflação",
    "BDR de inflação",
    "REIT de inflação",
    "Investimento em inflação",
    "Resgate de inflação",
    "Aplicação em inflação",
    "Transferência de inflação",
    "Portabilidade de inflação",
    "Rendimento de inflação",
    "Dividendos de inflação",
    "Juros de inflação",
    "Proventos de inflação",

    // Novos testes para os termos adicionados
    // Testes com RDB
    "Resgate de RDB",
    "Aplicação em RDB",
    "RDB com rendimento",

    // Testes com caixinha
    "Caixinha de investimento",
    "Aplicação caixinha",
    "Resgate caixinha",

    // Testes com VGBL
    "Resgate VGBL",
    "Aplicação VGBL",
    "VGBL investimento",

    // Testes com PGBL
    "Resgate PGBL",
    "Aplicação PGBL",
    "PGBL investimento",

    // Testes com variações sem acento
    "Aplicacao em CDB",
    "Resgate de aplicacao financeira",
    "Compra de acoes",
    "Investimento em acoes",
    "Renda variavel",
    "Acao da Petrobras",
    "Acoes preferencias",
    "Transferencia de investimento",
  ];

  console.log("🧪 Testando regex de investimentos:");
  console.log("=".repeat(50));

  testCases.forEach((testCase, index) => {
    const isMatch = hasInvestmentKeywords(testCase);
    const status = isMatch ? "✅" : "❌";
    console.log(`${status} ${index + 1}. ${testCase}`);
  });

  const matchCount = testCases.filter(hasInvestmentKeywords).length;
  console.log("=".repeat(50));
  console.log(
    `📊 Resultado: ${matchCount}/${testCases.length} casos identificados como investimento`
  );
}
