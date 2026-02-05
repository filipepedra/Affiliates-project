import { callLLM } from "./llm-caller";
import { MCC_MAP, normalize, classifyByTransactionName } from "./utils";
import * as Sentry from "@sentry/nextjs";
import type {
  CreditCardDebitIdentifier,
  ClassificationResult,
  CategorizationOutcome,
} from "../types";
import { parseJsonResponse } from "./llm-json";
import creditCardDebitCategoriesExamples from "@/data/credit_card_debit_categories_examples.json";
import { UNCATEGORIZED_LABEL } from "@/lib/constants/category-labels";

type CategorizationErrorContext = {
  response?: string;
};

const RESPONSE_PREVIEW_MAX_CHARS = 200;

const buildResponsePreview = (response: string): string => {
  return response
    .replace(/\s+/g, " ")
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[EMAIL]")
    .replace(
      /\b(?:\+?55\s?)?(?:\(?\d{2}\)?\s?)?\d{4,5}[-.\s]?\d{4}\b/g,
      "[PHONE]"
    )
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, "[CPF]")
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/\d{4}-?\d{2}\b/g, "[CNPJ]")
    .replace(/\d/g, "X")
    .trim()
    .slice(0, RESPONSE_PREVIEW_MAX_CHARS);
};

const buildResponseDiagnostics = (response: string) => {
  return {
    responseLength: response.length,
    responsePreview: buildResponsePreview(response),
    hasMarkdownCodeFence: /```/g.test(response),
    hasCurlyQuotes: /[\u201C\u201D\u2018\u2019]/g.test(response),
  };
};

function captureCardCategorizationError(
  error: unknown,
  stage: string,
  context: CategorizationErrorContext = {}
): Error {
  const capturedError =
    error instanceof Error ? error : new Error(String(error));
  Sentry.captureException(capturedError, {
    tags: {
      "categorization.scope": "credit_card",
      "categorization.stage": stage,
    },
    extras: context.response
      ? buildResponseDiagnostics(context.response)
      : undefined,
  });
  return capturedError;
}

const STRICT_JSON_FORMAT_RULES = `
STRICT JSON FORMAT RULES:
- Reply with ONE valid JSON object only (nothing before/after).
- Use ASCII double quotes (") only. No curly quotes.
- All keys MUST be quoted with double quotes.
- No JavaScript comments or trailing comments.
- Do not wrap the JSON in markdown or code fences.
`;

/**
 * Credit Card Debit Identifier
 * Analyzes credit card debit transactions using LLM to understand merchant, MCC, time, and amount
 */
export async function creditCardDebitIdentifier(
  transactionName: string,
  amount: number,
  date: string,
  mcc: number | null,
  creditDebitType: string
): Promise<CreditCardDebitIdentifier | undefined> {
  try {
    const mccStr = mcc ? mcc.toString() : "";
    const mccDesc = MCC_MAP[mccStr] || "";

    // Construir contexto MCC explícito para reduzir alucinação
    const mccContext = mccDesc
      ? `MCC ${mccStr} significado: '${mccDesc}'.`
      : mccStr
        ? `MCC ${mccStr} sem significado conhecido.`
        : "MCC não informado.";

    const reasoningPrompt = `Você fará um raciocínio curto sobre esta transação.

Regras gerais:
1) Primeiro, APENAS ANALISANDO O NOME DO MERCHANT, classifique o nível de conhecimento (knowledge_level):
   - known: marcas/nomes notórios e amplamente reconhecidos (ex: "Starbucks", "McDonald's", "Nike", "Uber", "Mercado Livre")
   - inferred: nome permite dedução única e clara de UMA atividade específica (ex: "Padaria Central", "Farmácia São João", "Restaurante Geraldo")
   - hypothesis: nome ambíguo, múltiplas interpretações possíveis, ou composto incomum (ex: "Vetstecnologia", "Tech Store", "Vida Fitnes", "Ifd*Olga Ri Alimentos")
   - unknown: não consegue deduzir nada; precisaria pesquisar (ex: "Pagar.me", "Mercado Pago")

CRITÉRIOS RÍGIDOS PARA CLASSIFICAÇÃO:
- Se o nome tem 2+ interpretações plausíveis → hypothesis
- Se o nome é composto, neologismo, sigla, ou mistura domínios → hypothesis  
- Se você tem dúvida entre múltiplas atividades possíveis → hypothesis
- Só use "inferred" se conseguir nomear UMA atividade específica sem ambiguidade

REGRA DE PRECEDÊNCIA DO PRODUTO/SERVIÇO:
- Se o nome tem estrutura "plataforma/marca + produto/serviço explícito" (ex: "Smiles * Ubercredit", "Ifood * Farmacia X", "MercadoPago * Recarga TIM"), o produto/serviço explícito tem precedência sobre a plataforma/marca, mesmo com MCC conflitante
- Racional: o usuário comprou crédito Uber; a plataforma (Smiles/airline) é meio de venda/pagamento
- Nesses casos, classifique como known/inferred baseado no produto/serviço, não na plataforma

EXEMPLOS CONTRASTIVOS:
- "Vetstecnologia" → hypothesis (pode ser empresa vet, tech para vet, clínica com software, etc.)
- "Padaria Central" → inferred (comércio de pães/alimentos - atividade única e clara)
- "Tech Store" → hypothesis (software, hardware, assistência? - múltiplas possibilidades)
- "Smiles * Ubercredit" → known (produto: créditos Uber - precedência sobre plataforma Smiles)

2) Depois, escreva explicações curtas para cada fator: name, mcc, time, amount.
3) Não use markdown, não inclua texto fora do JSON e não chame ferramentas externas.

${STRICT_JSON_FORMAT_RULES}
- Nao use quebras de linha dentro de strings. Se precisar, use \\n.

Política de decisão para construir o summary:
- Decisão ÚNICA obrigatória: o summary deve conter uma decisão única, sem usar "ou". Não escreva disjunções.
- Se knowledge_level = known ⇒ o NOME é preponderante. Mesmo com MCC conflitante, a decisão segue o nome.
- Se knowledge_level = inferred ⇒ pondere nome × MCC. Em caso de conflito, escolha o lado mais consistente com o conjunto das evidências (nome + MCC + valor + horário).
- Se knowledge_level ∈ {hypothesis, unknown} ⇒ o MCC é preponderante. Havendo conflito entre nome e MCC, o MCC deve ter maior peso. Utilize os dados acessórios (valor, horário) para fazer um sanity check do MCC. Caso haja evidente incompatibilidade (ex: MCC de aluguel com valor de R$ 16), priorize a evidência mais plausível (nome + MCC + valor + horário). Registre em 1 frase a razão do desempate.
- Desempate geral (quando houver mais de uma hipótese plausível): priorize a evidência mais forte e específica presente no contexto do summary, por exemplo: (1) palavras-chave explícitas do domínio (termos que indiquem produto/serviço ou tipo de local), (2) sinais temporais relevantes (ex.: janela de horário que discrimine contextos), (3) plausibilidade do valor para o tipo de gasto. Registre em 1 frase a razão do desempate.

Defina também o status do MCC:
- mcc_status: "presente" | "ausente"
- mcc_fit: "alinhado" | "genérico" | "não_relacionado" (em relação ao domínio sugerido pelo nome; se o nome for fraco, avalie o domínio mais provável do contexto do summary)

Além do summary, você deve devolver a decisão de forma estruturada:
- decision_kind: rótulo curto do tipo de estabelecimento/serviço decidido (ex.: "aplicativo_de_transporte", "restaurante", "mercado", "farmácia", "loja_produtos_fitness", "plataforma_delivery", "assinatura", "serviço_pessoal", "posto_combustível", etc.).
- decision_basis: "nome" | "mcc" (qual evidência foi preponderante na decisão real)

Inclua esta pista factual do MCC (se conhecida):
${mccContext}

Formato de saída OBRIGATÓRIO (APENAS JSON, sem markdown):
{
"knowledge_level": "known|inferred|hypothesis|unknown",
"reason_name": "…",
"reason_mcc": "…",
"reason_time": "…",
"reason_amount": "…",
"mcc_status": "presente|ausente",
"mcc_fit": "alinhado|genérico|não_relacionado",
"summary": "síntese em 1-2 frases, com decisão única (sem 'ou'); se houver ambiguidade, inclua 1 frase explicando o critério de desempate aplicado",
"decision_kind": "rótulo_curto_da_decisão",
"decision_basis": "nome|mcc"
}

TRANSAÇÃO:
- Nome: ${transactionName}
- Valor: ${amount}
- Data/Hora: ${date}
- MCC: ${mcc}
- Tipo: ${creditDebitType}`;

    console.log(
      "🧠 CreditCardDebitIdentifier: Analyzing transaction (name, MCC, time, amount)..."
    );

    const response = await callLLM(reasoningPrompt, {
      schemaName: "creditCardDebitIdentifier",
    });

    const parsed = parseJsonResponse<CreditCardDebitIdentifier>(response);
    if (parsed) {
      console.log(
        "✅ CreditCardDebitIdentifier reasoning parsed successfully:",
        parsed
      );
      return parsed;
    }

    console.error("❌ Error parsing CreditCardDebitIdentifier JSON");
    console.error("Response that failed to parse:", response);
    const error = captureCardCategorizationError(
      new Error("CreditCardDebitIdentifier parse failed"),
      "creditCardDebitIdentifier.parse",
      { response }
    );

    throw error;
  } catch (error) {
    console.error("❌ Error requesting CreditCardDebitIdentifier:", error);
    const captured = captureCardCategorizationError(
      error,
      "creditCardDebitIdentifier.request"
    );
    throw captured;
  }
}

/**
 * Generic Credit Card Debit Classifier
 * Classifies credit card debit transactions based on summary from identifier
 */
export function creditCardDebitClassifierGeneric(summaryText: string): string {
  const categoriesList = creditCardDebitCategoriesExamples
    .map(
      (cat: { name: string; description: string }) =>
        `- ${cat.name}: ${cat.description}`
    )
    .join("\n");

  return `Você é um classificador de transações financeiras.

Sua ÚNICA tarefa é mapear o RESUMO (summary) fornecido pelo CreditCardDebitIdentifier para uma categoria específica.

SUMMARY DO CreditCardDebitIdentifier:
${summaryText}

🚫 PROIBIDO:
- NÃO analise dados originais da transação (MCC, valores, datas, nomes originais)
- NÃO faça sua própria interpretação dos dados brutos
- NÃO cite informações que não estão explicitamente na identificação conceitual acima

✅ PERMITIDO:
- Use APENAS o summary textual fornecido
- Mapeie a descrição conceitual para a categoria correta da lista
- NUNCA retorne "ABSTAIN"; se o summary parecer insuficiente, escolha a categoria mais próxima disponível e justifique sucintamente com base no próprio summary

CATEGORIAS DISPONÍVEIS (LISTA FECHADA):
${categoriesList}

TAREFA:
Analise a identificação conceitual acima e classifique-a em uma das categorias listadas.

EXEMPLOS DE MAPEAMENTO (a partir de summary):

1. Identificação: "Restaurante de comida japonesa com delivery"
   → Categoria: "Delivery de comida"
   → Motivo: Estabelecimento de comida com serviço de entrega

2. Identificação: "Supermercado de rede nacional"
   → Categoria: "Mercado"
   → Motivo: Estabelecimento de venda de produtos alimentícios e domésticos

3. Identificação: "Farmácia com medicamentos e produtos de saúde"
   → Categoria: "Saúde"
   → Motivo: Estabelecimento focado em produtos farmacêuticos e saúde

4. Identificação: "Serviço de transporte individual por aplicativo"
   → Categoria: "Transporte"
   → Motivo: Serviço de locomoção/transporte

5. Identificação: "Assinatura mensal de serviço de streaming"
   → Categoria: "Assinaturas"
   → Motivo: Pagamento recorrente por serviço digital

6. Identificação: "Compra de produto eletrônico em loja física"
   → Categoria: "Compras"
   → Motivo: Aquisição de bem material

7. Identificação: "Pagamento de imposto sobre operação financeira"
   → Categoria: "Taxas e tributos"
   → Motivo: Taxa governamental sobre transação financeira

8. Identificação: "Estabelecimento não identificado ou genérico"
   → Categoria: "Sem categoria"
   → Motivo: Escolha a categoria mais próxima disponível; quando ambíguo, justifique sucintamente

REGRAS ESPECIAIS PARA IFOOD:
- Se a identificação menciona "iFood" ou "Ifd", NUNCA retorne "ABSTAIN"
- Se não conseguir determinar o tipo específico, use "Delivery de comida"

${STRICT_JSON_FORMAT_RULES}

Analise esta transação e retorne APENAS um JSON válido no formato:
{"categoryName": "categoria_exata_da_lista", "confidence": 0.0_a_1.0, "reasons": ["motivo1", "motivo2", "motivo3"]}

CLASSIFIQUE A IDENTIFICAÇÃO ACIMA:`;
}

/**
 * iFood-specific Credit Card Debit Classifier
 * Specialized classifier for iFood transactions
 */
export function creditCardDebitClassifierIfood(summaryText: string): string {
  return `Você é um classificador especializado em transações iFood.

Sua ÚNICA tarefa é mapear o RESUMO (summary) fornecido pelo CreditCardDebitIdentifier para uma categoria específica.

SUMMARY DO CreditCardDebitIdentifier:
${summaryText}

🚫 PROIBIDO:
- NÃO analise dados originais da transação (MCC, valores, datas, nomes originais)
- NÃO faça sua própria interpretação dos dados brutos
- NÃO cite informações que não estão explicitamente na identificação conceitual acima
- NÃO use categorias que não estão na lista fechada abaixo
- NÃO invente categorias ou use conhecimento geral sobre categorias

✅ PERMITIDO:
- Use APENAS o summary fornecido. Não invente campos.
- Mapeie a descrição conceitual para a categoria correta da lista
- NUNCA retorne "ABSTAIN" para transações iFood
- USE EXCLUSIVAMENTE as categorias listadas abaixo

CATEGORIAS DISPONÍVEIS (LISTA FECHADA):
• Delivery de comida: Pedidos por aplicativo (iFood, Uber Eats, Rappi, etc.) em restaurantes, bares, docerias, etc., incluindo restaurantes que atuam apenas com delivery (ex: Domino's)
• Mercado: Supermercados, açougues, padarias, bombonieres, feiras, etc.
• Saúde: Farmácias, medicamentos, etc.
• Assinaturas: Ifood club
• Pets: Veterinário, ração, petshop, medicamentos para animais, etc.

TAREFA:
Analise a identificação conceitual acima e classifique-a em uma das categorias listadas.

⚠️ ATENÇÃO CRÍTICA: Você DEVE usar APENAS as categorias listadas acima. NÃO use nenhuma outra categoria, mesmo que pareça mais apropriada. Se a identificação não se encaixar perfeitamente, escolha a categoria mais próxima da lista.

EXEMPLOS DE MAPEAMENTO PARA IFOOD (a partir de summary):

1. Identificação: "Restaurante no iFood que serve comida japonesa"
   → Categoria: "Delivery de comida"
   → Motivo: Estabelecimento de comida no iFood

2. Identificação: "Cafeteria no iFood"
   → Categoria: "Delivery de comida"
   → Motivo: Cafeteria no iFood = delivery de comida

3. Identificação: "Supermercado no iFood Market"
   → Categoria: "Mercado"
   → Motivo: Estabelecimento de supermercado no iFood

4. Identificação: "Farmácia no iFood Pharmacy"
   → Categoria: "Saúde"
   → Motivo: Estabelecimento farmacêutico no iFood

5. Identificação: "Assinatura do iFood Club"
   → Categoria: "Assinaturas"
   → Motivo: Serviço de assinatura do iFood

6. Identificação: "Petshop no iFood"
   → Categoria: "Pets"
   → Motivo: Estabelecimento para animais de estimação

7. Identificação: "Estabelecimento iFood não identificado"
   → Categoria: "Delivery de comida"
   → Motivo: Default para transações iFood não identificadas

REGRAS ESPECIAIS PARA IFD:
- Se a identificação menciona "iFood" ou "Ifd", NUNCA retorne "ABSTAIN"
- Se não conseguir determinar o tipo específico, use "Delivery de comida"
- Cafeterias, restaurantes, bares, lanchonetes no iFood = "Delivery de comida" (não "Restaurantes e bares")
- Qualquer estabelecimento de comida no iFood = "Delivery de comida"

${STRICT_JSON_FORMAT_RULES}

Analise esta transação e retorne APENAS um JSON válido no formato:
{"categoryName": "categoria_exata_da_lista", "confidence": 0.0_a_1.0, "reasons": ["motivo1", "motivo2", "motivo3"]}

CLASSIFIQUE A IDENTIFICAÇÃO ACIMA:`;
}

/**
 * Apple-specific Credit Card Debit Classifier
 * Specialized classifier for Apple transactions
 */
export function creditCardDebitClassifierApple(summaryText: string): string {
  const categoriesList = creditCardDebitCategoriesExamples
    .map(
      (cat: { name: string; description: string }) =>
        `- ${cat.name}: ${cat.description}`
    )
    .join("\n");

  return `Você é um classificador especializado em transações Apple.

Sua ÚNICA tarefa é mapear o RESUMO (summary) fornecido pelo CreditCardDebitIdentifier para uma categoria específica.

SUMMARY DO CreditCardDebitIdentifier:
${summaryText}

🚫 PROIBIDO:
- NÃO analise dados originais da transação (MCC, valores, datas, nomes originais)
- NÃO faça sua própria interpretação dos dados brutos
- NÃO cite informações que não estão explicitamente na identificação conceitual acima

✅ PERMITIDO:
- Use APENAS o summary fornecido
- Mapeie a descrição conceitual para a categoria correta da lista
- NUNCA retorne "ABSTAIN"; se o summary parecer insuficiente, escolha a categoria mais próxima disponível e justifique sucintamente com base no próprio summary

CATEGORIAS DISPONÍVEIS (LISTA FECHADA):
${categoriesList}

TAREFA:
Analise a identificação conceitual acima e classifique-a em uma das categorias listadas.

EXEMPLOS DE MAPEAMENTO PARA APPLE:

1. Identificação: "Assinatura mensal do iCloud"
   → Categoria: "Assinaturas"
   → Motivo: Serviço de assinatura recorrente

2. Identificação: "Compra de iPhone em loja Apple"
   → Categoria: "Compras"
   → Motivo: Aquisição de produto físico

3. Identificação: "Assinatura do Apple Music"
   → Categoria: "Assinaturas"
   → Motivo: Serviço de streaming com assinatura

4. Identificação: "Serviço de reparo de MacBook"
   → Categoria: "Sem categoria"
   → Motivo: Serviço técnico/suporte

${STRICT_JSON_FORMAT_RULES}

Analise esta transação e retorne APENAS um JSON válido no formato:
{"categoryName": "categoria_exata_da_lista", "confidence": 0.0_a_1.0, "reasons": ["motivo1", "motivo2", "motivo3"]}

CLASSIFIQUE A IDENTIFICAÇÃO ACIMA:`;
}

/**
 * Credit Card Debit Classifier
 * Routes to the appropriate specialized classifier based on transaction name
 */
export async function creditCardDebitClassifier(
  summaryText: string,
  transactionName: string
): Promise<ClassificationResult | undefined> {
  try {
    let prompt: string;
    let classifierName: string;

    // Decidir qual classificador usar baseado no nome da transação
    if (transactionName.toLowerCase().includes("ifd")) {
      prompt = creditCardDebitClassifierIfood(summaryText);
      classifierName = "creditCardDebitClassifierIfood";
    } else if (transactionName.toLowerCase().includes("apple")) {
      prompt = creditCardDebitClassifierApple(summaryText);
      classifierName = "creditCardDebitClassifierApple";
    } else {
      prompt = creditCardDebitClassifierGeneric(summaryText);
      classifierName = "creditCardDebitClassifierGeneric";
    }

    console.log(`🏷️ ${classifierName}: Classifying transaction...`);

    const response = await callLLM(prompt, {
      schemaName: "classificationResult",
    });

    try {
      const parsed = parseJsonResponse<ClassificationResult>(response);
      if (!parsed) {
        throw new Error("LLM response is not valid JSON");
      }
      console.log("✅ Classification parsed successfully:", parsed);
      return parsed;
    } catch (parseError) {
      console.error("❌ Error parsing classification JSON:", parseError);
      console.error("Response that failed to parse:", response);
      const captured = captureCardCategorizationError(
        parseError,
        "creditCardDebitClassifier.parse",
        { response }
      );
      throw captured;
    }
  } catch (error) {
    console.error("❌ Error classifying card debit:", error);
    const captured = captureCardCategorizationError(
      error,
      "creditCardDebitClassifier"
    );
    throw captured;
  }
}

/**
 * Credit Card Credit Transaction Classifier
 * Classifies credit transactions on credit cards (refunds, cashback, etc.)
 */
export async function creditCardCreditClassifier(
  transactionName: string,
  transactionType: string
): Promise<ClassificationResult> {
  try {
    const normalizedTransactionType = normalize(transactionType);

    // 1) Verificar transactionType primeiro
    if (normalizedTransactionType.includes("cashback")) {
      return {
        categoryName: "Cashback e pontos",
        confidence: 0.95,
        reasons: ["transactionType indica cashback"],
      };
    }

    if (
      normalizedTransactionType.includes("estorno") ||
      normalizedTransactionType.includes("reembolso")
    ) {
      return {
        categoryName: "Estornos e reembolsos",
        confidence: 0.95,
        reasons: ["transactionType indica estorno/reembolso"],
      };
    }

    // 2) Classificar por palavra-chave no nome
    const category = classifyByTransactionName(transactionName);

    if (category) {
      return {
        categoryName: category,
        confidence: 0.8,
        reasons: [`Palavra-chave no nome indica ${category.toLowerCase()}`],
      };
    }

    // 3) Se não conseguiu classificar
    return {
      categoryName: UNCATEGORIZED_LABEL,
      confidence: 0.5,
      reasons: [
        "Sem regra determinística e sem palavra-chave identificável no nome da transação",
      ],
    };
  } catch (error) {
    console.error("❌ Error classifying card credit:", error);
    captureCardCategorizationError(error, "creditCardCreditClassifier");
    return {
      categoryName: UNCATEGORIZED_LABEL,
      confidence: 0.3,
      reasons: ["Erro na classificação automática"],
    };
  }
}

/**
 * Main Credit Card Transaction Categorization Function
 * Orchestrates the full categorization process for credit card transactions
 */
export async function creditCardTransactionCategorization(
  transactionName: string,
  amount: number,
  date: string,
  mcc: number | null,
  creditDebitType: string,
  transactionType?: string
): Promise<CategorizationOutcome> {
  try {
    // Verificar se é transação de CRÉDITO (entrada) ou DÉBITO (saída)
    if (creditDebitType === "CREDITO") {
      // CRÉDITO: Estornos, cashback, reembolsos, etc.
      // Nota: Transações de crédito no cartão não utilizam uma função de identificação (identifier)
      // pois são categorizadas diretamente com base em regras determinísticas e palavras-chave
      console.log("💳 Categorizing CREDIT card transaction...");

      const result = await creditCardCreditClassifier(
        transactionName,
        transactionType || ""
      );
      return { status: "ok", result };
    }

    // DÉBITO: Compras normais no cartão
    // 1. Primeiro, obter o summary do CreditCardDebitIdentifier
    const summary = await creditCardDebitIdentifier(
      transactionName,
      amount,
      date,
      mcc,
      creditDebitType
    );

    if (!summary?.summary) {
      console.error(
        "❌ CreditCardDebitIdentifier did not return a valid summary"
      );
      const error = captureCardCategorizationError(
        new Error("CreditCardDebitIdentifier did not return a valid summary"),
        "creditCardTransactionCategorization.identifier"
      );
      return { status: "error", error, reason: "missing_summary" };
    }

    // 2. Depois, classificar usando creditCardDebitClassifier
    const classificationResult = await creditCardDebitClassifier(
      summary.summary,
      transactionName
    );

    if (!classificationResult) {
      const error = captureCardCategorizationError(
        new Error("CreditCardDebitClassifier did not return a valid result"),
        "creditCardTransactionCategorization.classifier"
      );
      return { status: "error", error, reason: "missing_classification" };
    }

    return { status: "ok", result: classificationResult };
  } catch (error) {
    console.error("❌ Error categorizing transaction:", error);
    const captured = captureCardCategorizationError(
      error,
      "creditCardTransactionCategorization"
    );
    return { status: "error", error: captured, reason: "unexpected_error" };
  }
}
