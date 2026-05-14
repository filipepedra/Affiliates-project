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
  brazilianAmount?: number | null;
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
  accountDbId?: string | null;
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
 * Tamanho máximo de texto para processar (proteção contra ReDoS)
 */
const MAX_TEXT_LENGTH = 5000;

/**
 * Tamanho padrão do lote para processamento em batch
 */
const DEFAULT_BATCH_SIZE = 1000;

/**
 * Função para normalizar texto removendo acentos e caracteres especiais
 */
function normalizeText(text: string): string {
  if (!text || typeof text !== "string") {
    return "";
  }

  // Proteção contra ReDoS: limitar tamanho do texto
  const truncatedText =
    text.length > MAX_TEXT_LENGTH ? text.substring(0, MAX_TEXT_LENGTH) : text;

  return truncatedText
    .normalize("NFD") // Decompõe caracteres acentuados
    .replace(/[\u0300-\u036f]/g, "") // Remove diacríticos
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ") // Substitui caracteres não-alfanuméricos por espaço
    .replace(/\s+/g, " ") // Normaliza múltiplos espaços
    .trim(); // Remove espaços das extremidades
}

/**
 * Regex para identificar transações de investimento baseado no nome da transação
 *
 * IMPORTANTE: Os padrões abaixo assumem texto normalizado (sem acentos, lowercase, caracteres especiais removidos)
 * pela função normalizeText(). Por isso, usamos apenas versões sem acento.
 *
 * Palavras-chave consideradas (versões normalizadas):
 * - "aplicacao", "aplicar", "aplicado" - ações de investir
 * - "cdb", "lci", "lca", "lc", "rdb", "debenture" - tipos de investimento de renda fixa
 * - "tesouro", "selic", "ipca", "prefixado" - títulos do tesouro
 * - "fundo", "fia", "fim", "fidc" - fundos de investimento
 * - "acao", "acoes", "equity" - investimentos em ações
 * - "etf", "bdr", "reit" - produtos de investimento
 * - "vgbl", "pgbl" - seguros com investimento
 * - "renda fixa", "renda variavel" - categorias de investimento
 * - "investimento", "investir", "investido" - termos gerais
 * - "resgate", "resgatar", "resgatado" - resgates de investimento
 * - "caixinha" - aplicações informais/poupança
 * - "xp", "btg", "rico", "clear", "genial", "inter" - corretoras conhecidas
 * - "nubank", "c6", "next", "picpay" - bancos digitais com investimentos
 * - "nu invest", "c6 invest", "next invest" - produtos de investimento específicos
 * - "rendimento", "dividendo", "juros" - retornos de investimento
 * - "portabilidade", "transferencia" - movimentações entre investimentos
 * - "corretagem" - taxas/operações de corretora (ex: COR CORRETAGEM B, COR CORRETAGEM B3)
 * - "operacoes b3", "cor b3" - operações na bolsa B3 (ex: COR OPERACOES B3)
 * - "itaucor" - corretora Itaú (ex: COR ITAUCOR COMPRA TD, COR ITAUCOR LIQUIDACAO)
 * - "operacoes em bolsa" - operações em bolsa de valores (ex: OPERACOES EM BOLSA PR ...)
 */
const INVESTMENT_REGEX = new RegExp(
  [
    // Ações de investir
    "\\baplicacao\\b|\\baplicar\\b|\\baplicado\\b",

    // Tipos de investimento de renda fixa
    "\\bcdb\\b|\\blci\\b|\\blca\\b|\\blc\\b|\\brdb\\b|\\bdebenture\\b",

    // Títulos do tesouro
    "\\btesouro\\b|\\bselic\\b|\\bipca\\b|\\bprefixado\\b|\\btn\\b|\\bltn\\b|\\bntn\\b",

    // Fundos de investimento
    "\\bfundo\\b|\\bfia\\b|\\bfim\\b|\\bfidc\\b|\\bfiagro\\b|\\bfiinfra\\b",

    // Ações e equity
    "\\bacao\\b|\\bacoes\\b|\\bequity\\b|\\bstock\\b",

    // Produtos de investimento
    "\\betf\\b|\\bbdr\\b|\\breit\\b|\\breits\\b",

    // Seguros com investimento
    "\\bvgbl\\b|\\bpgbl\\b",

    // Categorias de investimento
    "renda\\s+fixa|renda\\s+variavel",

    // Termos gerais de investimento
    "\\binvestimento\\b|\\binvestir\\b|\\binvestido\\b|\\binvestidor\\b",

    // Resgates
    "\\bresgate\\b|\\bresgatar\\b|\\bresgatado\\b",

    // Caixinha (aplicações informais)
    "\\bcaixinha\\b",

    // Corretoras conhecidas
    "\\bxp\\b|\\bbtg\\b|\\brico\\b|\\bclear\\b|\\bgenial\\b|\\binter\\b|\\bmodal\\b|\\bguide\\b",

    // Bancos digitais com investimentos
    "\\bnubank\\b|\\bc6\\b|\\bnext\\b|\\bpicpay\\b|\\bnu\\s+invest\\b|\\bc6\\s+invest\\b|\\bnext\\s+invest\\b",

    // Retornos de investimento
    "\\brendimento\\b|\\brendimentos\\b|\\bdividendo\\b|\\bdividendos\\b|\\bjuros\\b|\\bproventos\\b",

    // Movimentações entre investimentos
    "\\bportabilidade\\b|\\btransferencia\\b.*\\binvestimento\\b|\\binvestimento\\b.*\\btransferencia\\b",

    // Bolsa de valores e corretagem (padrões Itaú normalizados)
    // "corretagem" cobre: cor corretagem b, cor corretagem b3
    // "(?:operacoes|cor) b3" cobre: cor operacoes b3 (requer contexto para evitar falsos positivos)
    // "itaucor" cobre: cor itaucor compra td, cor itaucor liquidacao
    // "operacoes em bolsa" cobre: operacoes em bolsa pr ... (mais específico que bolsa isolado)
    "\\bcorretagem\\b|\\b(?:operacoes|cor)\\s+b3\\b|\\bitaucor\\b|\\boperacoes\\s+em\\s+bolsa\\b",

    // Termos específicos do Open Finance
    "resgate_aplic_financeira|aplic_financeira|aplicacao_financeira",
  ].join("|")
  // Nota: não usamos flag 'i' pois texto já está normalizado para lowercase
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
 * Regex para identificar termos de resgate/rendimento em transações CREDITO
 * Transações CREDITO só são investimentos se contiverem estes termos
 */
const WITHDRAWAL_KEYWORDS_REGEX = new RegExp(
  [
    "\\bresgate\\b",
    "\\bresgatar\\b",
    "\\bresgatado\\b",
    "\\brendimento\\b",
    "\\brendimentos\\b",
    "\\bdividendo\\b",
    "\\bdividendos\\b",
    "\\bproventos\\b",
    "\\bjuros\\b",
    "\\bvencimento\\b",
    "\\bamortizacao\\b",
  ].join("|")
  // Nota: não usamos flag 'i' pois texto já está normalizado para lowercase
);

/**
 * Regex para identificar falsos positivos comuns
 * Padrões que NÃO devem ser considerados investimentos mesmo contendo palavras-chave
 */
const FALSE_POSITIVE_REGEX = new RegExp(
  [
    // Juros de mora/atraso (não são rendimentos de investimento)
    "\\bjuros\\s+de\\s+mora\\b",
    "\\bjuros\\s+de\\s+atraso\\b",
    "\\bmora\\b",
    "\\batraso\\b",

    // Compras em lojas/estabelecimentos
    "\\bcompra\\s+(em|na|no)\\b",
    "\\bpagamento\\s+(em|na|no)\\b",
    "\\bloja\\b",
    "\\bmarket\\b",
    "\\bsupermercado\\b",
    "\\brestaurante\\b",

    // Transferências para pessoas/empresas (nomes próprios)
    // Bloqueamos transferências onde há 1-3 palavras entre "para/de/from" e keywords
    // Exemplos: "Transfer from João Silva Investimentos", "Pix para Maria dos Fundos"
    "\\btransfer\\s+from\\s+(?:[a-z]+\\s+){1,3}(investimentos|aplicacoes|fundos)\\b",
    "\\btransferencia\\s+para\\s+(?:[a-z]+\\s+){1,3}(investimentos|aplicacoes|fundos)\\b",
    "\\bpix\\s+para\\s+(?:[a-z]+\\s+){1,3}(investimentos|aplicacoes|fundos)\\b",
    "\\bted\\s+de\\s+(?:[a-z]+\\s+){1,3}(investimentos|aplicacoes|fundos)\\b",
  ].join("|")
  // Nota: não usamos flag 'i' pois texto já está normalizado para lowercase
);

/**
 * Verifica se o nome da transação indica investimento
 */
function hasInvestmentKeywords(transactionName: string): boolean {
  // Normalizar o texto removendo acentos para melhor matching
  const normalizedName = normalizeText(transactionName);

  // Primeiro, verificar se é um falso positivo conhecido
  if (FALSE_POSITIVE_REGEX.test(normalizedName)) {
    return false;
  }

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

  const normalizedName = normalizeText(transaction.transactionName);

  // Verificar se o nome da transação contém palavras-chave de investimento
  if (hasInvestmentKeywords(transaction.transactionName)) {
    // Para transações CREDITO, verificar se contém palavras de resgate/rendimento
    // Isso evita falsos positivos como "Salary from Fundo Investment Company"
    if (transaction.creditDebitType === "CREDITO") {
      return WITHDRAWAL_KEYWORDS_REGEX.test(normalizedName);
    }

    // Para transações DEBITO, aceitar qualquer palavra-chave de investimento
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
  batchSize: number = DEFAULT_BATCH_SIZE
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
 * Função para testar o regex com exemplos (para debug e validação manual)
 *
 * Esta função não é chamada automaticamente no código de produção.
 * Use-a em console/REPL para validar padrões de investimento.
 *
 * @example
 * // No console do Node.js ou navegador:
 * import { testInvestmentRegex } from './investment-identifier';
 * testInvestmentRegex();
 */
export function testInvestmentRegex(): void {
  const positiveTestCases = [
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

    // Padrões Itaú (issue #986) — forma normalizada
    "COR CORRETAGEM B",
    "COR CORRETAGEM B3",
    "COR ITAUCOR COMPRA TD",
    "COR OPERACOES B3",
    "COR ITAUCOR LIQUIDACAO",
    "OPERAÇÕES EM BOLSA PR 13/01/2026 NOTA Nº 127767520",
  ];

  // Casos que NÃO devem ser identificados como investimento (falsos positivos)
  const negativeTestCases = [
    // Transferências para pessoas/empresas
    "Transfer from João Investimentos",
    "Transferência para Maria dos Investimentos",
    "Pix para Pedro Aplicações",
    "TED de Carlos Fundos Ltda",

    // Juros de mora/atraso (não são rendimentos)
    "Juros de mora",
    "Juros de atraso",
    "Multa e juros de mora",
    "Cobrança de mora",

    // Compras em estabelecimentos
    "Compra na loja Rico Market",
    "Pagamento em XP Supermercado",
    "Compra no Restaurante Invest",
    "Loja Clear Store",
    "Market Rico",
    "Supermercado BTG",

    // Palavras com sufixo -ação
    "Transação Pix",
    "Operação bancária",
    "Negociação comercial",
    "Locação de imóvel",
    "Pagamento de educação",
    "Duplicação de documento",
    "Complicação no sistema",

    // Outros falsos positivos
    "Atraso no pagamento",
    "Compra em loja",
    "Pagamento na farmácia",

    // Programas sociais com "bolsa" — não devem ser investimento
    "Bolsa Familia Caixa",
    "Pagamento Bolsa de Estudos",
    "Recebimento Bolsa Atleta",
    "Bolsa Permanencia CAPES",
  ];

  console.log("🧪 Testando regex de investimentos:");
  console.log("=".repeat(50));

  console.log("\n✅ CASOS POSITIVOS (devem ser identificados):");
  positiveTestCases.forEach((testCase, index) => {
    const isMatch = hasInvestmentKeywords(testCase);
    const status = isMatch ? "✅" : "❌";
    console.log(`${status} ${index + 1}. ${testCase}`);
  });

  const positiveMatchCount = positiveTestCases.filter(
    hasInvestmentKeywords
  ).length;
  console.log(
    `\n📊 Resultado positivos: ${positiveMatchCount}/${positiveTestCases.length} identificados corretamente`
  );

  console.log("\n❌ NEGATIVE CASES (should NOT be identified):");
  negativeTestCases.forEach((testCase, index) => {
    const isMatch = hasInvestmentKeywords(testCase);
    const status = !isMatch ? "✅" : "❌";
    console.log(`${status} ${index + 1}. ${testCase}`);
  });

  const negativeMatchCount = negativeTestCases.filter(
    tc => !hasInvestmentKeywords(tc)
  ).length;
  console.log(
    `\n📊 Resultado negativos: ${negativeMatchCount}/${negativeTestCases.length} rejeitados corretamente`
  );

  console.log("\n" + "=".repeat(50));
  const totalCorrect = positiveMatchCount + negativeMatchCount;
  const totalCases = positiveTestCases.length + negativeTestCases.length;
  console.log(
    `🎯 TOTAL: ${totalCorrect}/${totalCases} casos corretos (${((totalCorrect / totalCases) * 100).toFixed(1)}%)`
  );
}
