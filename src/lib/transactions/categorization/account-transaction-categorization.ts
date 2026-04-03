import { callLLM } from "./llm-caller";
import { formatCreditCategoriesForPrompt } from "./utils";
import { parseJsonResponse } from "./llm-json";
import * as Sentry from "@sentry/nextjs";
import type { TransactionPersonType } from "@prisma/client";
import type {
  AccountDebitIdentifierGeneric,
  AccountDebitIdentifierPJ,
  AccountCreditIdentifierGeneric,
  AccountCreditIdentifierPJ,
  ClassificationResult,
  CategorizationOutcome,
  EmpresaData,
} from "../types";
import { consultarCNPJ, validarCNPJ } from "@/lib/brasil-api";
import accountDebitCategoriesExamples from "@/data/account_debit_categories_examples.json";

/**
 * Format empresa data for prompt
 */
function formatEmpresaData(empresaData: EmpresaData | null): string {
  if (!empresaData) {
    return "- Nenhum dado de empresa disponível";
  }

  const razaoSocial = empresaData.razao_social || "N/A";
  const nomeFantasia = empresaData.nome_fantasia || "N/A";
  const cnaeCodigo = empresaData.cnae_principal?.codigo || "N/A";
  const cnaeDescricao = empresaData.cnae_principal?.descricao || "N/A";

  return `- Razão Social: ${razaoSocial}
- Nome Fantasia: ${nomeFantasia}
- CNAE Principal: ${cnaeCodigo} - ${cnaeDescricao}`;
}

function captureAccountCategorizationError(
  error: unknown,
  stage: string
): Error {
  const capturedError =
    error instanceof Error ? error : new Error(String(error));
  Sentry.captureException(capturedError, {
    tags: {
      "categorization.scope": "account",
      "categorization.stage": stage,
    },
  });
  return capturedError;
}

type BrasilApiLookupDecision =
  | "pj_valid_cnpj_lookup"
  | "skip_natural_person"
  | "skip_unknown_person_type"
  | "skip_invalid_cnpj";

export function getBrasilApiLookupDecision(
  partiePersonType?: TransactionPersonType | null,
  partieCnpjCpf: string = ""
): {
  shouldUseBrasilApi: boolean;
  decision: BrasilApiLookupDecision;
  cleanCnpj: string;
} {
  const cleanCnpj = partieCnpjCpf.replace(/\D/g, "");

  if (partiePersonType === "PESSOA_NATURAL") {
    return {
      shouldUseBrasilApi: false,
      decision: "skip_natural_person",
      cleanCnpj,
    };
  }

  if (partiePersonType !== "PESSOA_JURIDICA") {
    return {
      shouldUseBrasilApi: false,
      decision: "skip_unknown_person_type",
      cleanCnpj,
    };
  }

  if (!validarCNPJ(cleanCnpj)) {
    return {
      shouldUseBrasilApi: false,
      decision: "skip_invalid_cnpj",
      cleanCnpj,
    };
  }

  return {
    shouldUseBrasilApi: true,
    decision: "pj_valid_cnpj_lookup",
    cleanCnpj,
  };
}

function logBrasilApiLookupRouting(
  creditDebitType: string,
  partiePersonType: TransactionPersonType | null | undefined,
  decision: BrasilApiLookupDecision
) {
  console.log(`[account-categorization-routing] ${decision}`, {
    creditDebitType,
    partiePersonType: partiePersonType ?? null,
  });
}

/**
 * Account Debit Identifier - Generic
 * Analyzes debit transactions from checking account (generic, no company data)
 */
export async function accountDebitIdentifierGeneric(
  description: string,
  amount: number,
  date: string,
  creditDebitType: string = "",
  typeInfo: string = "",
  currency: string = "",
  partieCnpjCpf: string = ""
): Promise<AccountDebitIdentifierGeneric | undefined> {
  try {
    const reasoningPrompt = `Você fará um raciocínio curto sobre esta transação de conta corrente.

Regras gerais:
1) Primeiro, APENAS ANALISANDO A DESCRIÇÃO, classifique o nível de conhecimento (knowledge_level):
   - known: descrições claras e específicas (ex: "PIX para João Silva", "Saque ATM", "Aplicação CDB")
   - inferred: descrição permite dedução única e clara de UMA atividade específica (ex: "Transferência conta poupança", "Pagamento boleto energia")
   - hypothesis: descrição ambígua, múltiplas interpretações possíveis (ex: "Transferência", "Movimentação", "Operação")
   - unknown: não consegue deduzir nada; precisaria mais informações

2) Depois, escreva explicações curtas para cada fator: description, amount, time, credit_debit_type.

3) Não use JSON de identificação, não chame ferramentas externas.

Política de decisão para construir o summary:
- Decisão ÚNICA obrigatória: o summary deve conter uma decisão única, sem usar "ou"
- Se knowledge_level = known ⇒ a DESCRIÇÃO é preponderante
- Se knowledge_level = inferred ⇒ pondere descrição × valor × horário × tipo crédito/débito
- Se knowledge_level ∈ {hypothesis, unknown} ⇒ use o valor, horário e tipo crédito/débito para fazer inferências plausíveis
- Considere o tipo crédito/débito: "DEBITO" geralmente indica saída, "CREDITO" indica entrada

Defina também o status do valor:
- amount_status: "positivo" | "negativo" | "zero"
- amount_fit: "plausível" | "suspeito" (em relação ao tipo de transação inferido)
- credit_debit_consistency: "consistente" | "inconsistente" (se o tipo crédito/débito é consistente com o valor e descrição)

Além do summary, você deve devolver a decisão de forma estruturada:
- decision_kind: rótulo curto do tipo de transação decidido (ex.: "transferência_interna", "saque", "investimento", "pagamento", "depósito", etc.)
- decision_basis: "descrição" | "valor" | "contexto" (qual evidência foi preponderante na decisão real)

Formato de saída OBRIGATÓRIO (APENAS JSON, sem markdown):
{
"knowledge_level": "known|inferred|hypothesis|unknown",
"reason_description": "…",
"reason_amount": "…",
"reason_time": "…",
"reason_credit_debit": "…",
"amount_status": "positivo|negativo|zero",
"amount_fit": "plausível|suspeito",
"credit_debit_consistency": "consistente|inconsistente",
"summary": "síntese em 1-2 frases, com decisão única (sem 'ou'); se houver ambiguidade, inclua 1 frase explicando o critério de desempate aplicado",
"decision_kind": "rótulo_curto_da_decisão",
"decision_basis": "descrição|valor|contexto"
}

TRANSAÇÃO DE CONTA:
- Descrição: ${description}
- Valor: ${amount}
- Data: ${date}
- Tipo Crédito/Débito: ${creditDebitType}
- Tipo adicional: ${typeInfo}
- Moeda: ${currency}
- CPF/CNPJ da parte: ${partieCnpjCpf}`;

    console.log(
      "🧠 AccountDebitIdentifierGeneric: Analyzing account transaction (description, amount, time, type)..."
    );

    const response = await callLLM(reasoningPrompt, {
      schemaName: "accountDebitIdentifierGeneric",
    });

    try {
      const parsed = parseJsonResponse<AccountDebitIdentifierGeneric>(response);
      if (!parsed) {
        throw new Error("LLM response is not valid JSON");
      }
      console.log(
        "✅ AccountDebitIdentifierGeneric reasoning parsed successfully:",
        parsed
      );
      return parsed;
    } catch (parseError) {
      console.error(
        "❌ Error parsing JSON for AccountDebitIdentifierGeneric:",
        parseError
      );
      console.error("Response that failed to parse:", response);
      const captured = captureAccountCategorizationError(
        parseError,
        "accountDebitIdentifierGeneric.parse"
      );
      throw captured;
    }
  } catch (error) {
    console.error("❌ Error requesting AccountDebitIdentifierGeneric:", error);
    const captured = captureAccountCategorizationError(
      error,
      "accountDebitIdentifierGeneric.request"
    );
    throw captured;
  }
}

/**
 * Account Debit Identifier - PJ (Legal Entity)
 * Analyzes debit transactions with company data (CNPJ)
 */
export async function accountDebitIdentifierPJ(
  description: string,
  amount: number,
  date: string,
  creditDebitType: string = "",
  typeInfo: string = "",
  currency: string = "",
  partieCnpjCpf: string = "",
  empresaData: EmpresaData | null = null
): Promise<AccountDebitIdentifierPJ | undefined> {
  try {
    const empresaDataFormatted = formatEmpresaData(empresaData);

    const reasoningPrompt = `Você fará um raciocínio curto sobre esta transação de conta corrente.

Regras gerais:
1) Primeiro, APENAS ANALISANDO A RAZÃO SOCIAL, classifique o nível de conhecimento (knowledge_level):
   - known: empresas notórias e amplamente reconhecidas (ex: "IFOOD", "UBER", "AMAZON", "NETFLIX", "SPOTIFY")
   - inferred: razão social permite dedução única e clara de UMA atividade específica (ex: "FARMACIA SAO JOAO", "PADARIA CENTRAL", "POSTO PREMIER", "HOSPITAL SAO LUCAS", "ESCOLA MUNICIPAL")
   - hypothesis: razão social ambígua, múltiplas interpretações possíveis (ex: "TECH SOLUTIONS", "SERVICOS GERAIS", "COMERCIO LTDA")
   - unknown: não consegue deduzir nada; precisaria mais informações

2) Depois, escreva explicações curtas para cada fator: description, amount, time, razão_social, nome_fantasia, cnae.

3) Não use JSON de identificação, não chame ferramentas externas.

ANÁLISE OBRIGATÓRIA DOS DADOS DA EMPRESA:
- RAZÃO SOCIAL: classifique em known (empresas notórias) | inferred (atividade clara) | hypothesis (ambíguo) | unknown
- CNAE: analise como evidência importante

Política de decisão para construir o summary:
- Decisão ÚNICA obrigatória: o summary deve conter uma decisão única, sem usar "ou"
- Analise TODAS as evidências: descrição, valor, horário, tipo crédito/débito, razão social, CNAE, nome fantasia
- Se há conflito entre evidências, escolha a mais consistente com o conjunto
- Considere o tipo crédito/débito: "DEBITO" geralmente indica saída, "CREDITO" indica entrada

Defina também o status do valor:
- amount_status: "positivo" | "negativo" | "zero"

Além do summary, você deve devolver a decisão de forma estruturada:
- decision_kind: rótulo curto do tipo de transação decidido (ex.: "transferência_interna", "saque", "investimento", "pagamento", "depósito", etc.)
- decision_basis: "descrição" | "valor" | "contexto" | "empresa" (qual evidência foi preponderante na decisão real)

Formato de saída OBRIGATÓRIO (APENAS JSON, sem markdown):
{
"knowledge_level": "known|inferred|hypothesis|unknown",
"reason_description": "…",
"reason_amount": "…",
"reason_time": "…",
"reason_credit_debit": "…",
"reason_razao_social": "…",
"reason_nome_fantasia": "…",
"reason_cnae": "análise do CNAE como evidência",
"amount_status": "positivo|negativo|zero",
"summary": "síntese em 1-2 frases, com decisão única (sem 'ou'); se houver ambiguidade, inclua 1 frase explicando o critério de desempate aplicado",
"decision_kind": "rótulo_curto_da_decisão",
"decision_basis": "descrição|valor|contexto|empresa"
}

TRANSAÇÃO DE CONTA:
- Descrição: ${description}
- Valor: ${amount}
- Data: ${date}
- Tipo Crédito/Débito: ${creditDebitType}
- Tipo adicional: ${typeInfo}
- Moeda: ${currency}
- CPF/CNPJ da parte: ${partieCnpjCpf}

DADOS DA EMPRESA:
${empresaDataFormatted}`;

    console.log(
      "🧠 AccountDebitIdentifierPJ: Analyzing account transaction with company data (legal name, CNAE, amount, time, type)..."
    );

    const response = await callLLM(reasoningPrompt, {
      schemaName: "accountDebitIdentifierPJ",
    });

    try {
      const parsed = parseJsonResponse<AccountDebitIdentifierPJ>(response);
      if (!parsed) {
        throw new Error("LLM response is not valid JSON");
      }
      console.log(
        "✅ AccountDebitIdentifierPJ reasoning parsed successfully:",
        parsed
      );
      return parsed;
    } catch (parseError) {
      console.error(
        "❌ Error parsing JSON for AccountDebitIdentifierPJ:",
        parseError
      );
      console.error("Response that failed to parse:", response);
      const captured = captureAccountCategorizationError(
        parseError,
        "accountDebitIdentifierPJ.parse"
      );
      throw captured;
    }
  } catch (error) {
    console.error("❌ Error requesting AccountDebitIdentifierPJ:", error);
    const captured = captureAccountCategorizationError(
      error,
      "accountDebitIdentifierPJ.request"
    );
    throw captured;
  }
}

/**
 * Account Credit Identifier - Generic
 * Analyzes credit (incoming) transactions from checking account
 */
export async function accountCreditIdentifierGeneric(
  description: string,
  amount: number,
  date: string,
  creditDebitType: string = "",
  typeInfo: string = "",
  currency: string = "",
  partieCnpjCpf: string = ""
): Promise<AccountCreditIdentifierGeneric | undefined> {
  try {
    const reasoningPrompt = `Você fará um raciocínio curto sobre esta transação de RECEBIMENTO (crédito).

Regras gerais:
1) Primeiro, APENAS ANALISANDO A DESCRIÇÃO, classifique o nível de conhecimento (knowledge_level):
   - known: descrições claras e específicas (ex: "PIX recebido de João Silva", "Salário", "Venda produto")
   - inferred: descrição permite dedução única e clara de UMA atividade específica (ex: "Transferência recebida", "Pagamento cliente", "Reembolso")
   - hypothesis: descrição ambígua, múltiplas interpretações possíveis (ex: "Transferência", "Recebimento", "Depósito")
   - unknown: não consegue deduzir nada; precisaria mais informações

2) Depois, escreva explicações curtas para cada fator: description, amount, time, credit_debit_type.

3) Não use JSON de identificação, não chame ferramentas externas.

Política de decisão para construir o summary:
- Decisão ÚNICA obrigatória: o summary deve conter uma decisão única, sem usar "ou"
- Se knowledge_level = known ⇒ a DESCRIÇÃO é preponderante
- Se knowledge_level = inferred ⇒ pondere descrição × valor × horário × tipo crédito/débito
- Se knowledge_level ∈ {hypothesis, unknown} ⇒ use o valor, horário e tipo crédito/débito para fazer inferências plausíveis
- Considere o tipo crédito/débito: "CREDITO" indica entrada de dinheiro

Defina também o status do valor:
- amount_status: "positivo" | "negativo" | "zero"
- amount_fit: "plausível" | "suspeito" (em relação ao tipo de transação inferido)
- credit_debit_consistency: "consistente" | "inconsistente" (se o tipo crédito/débito é consistente com o valor e descrição)

Além do summary, você deve devolver a decisão de forma estruturada:
- decision_kind: rótulo curto do tipo de transação decidido (ex.: "salario", "venda", "reembolso", "transferencia", "investimento", etc.)
- decision_basis: "descrição" | "valor" | "contexto" (qual evidência foi preponderante na decisão real)

Formato de saída OBRIGATÓRIO (APENAS JSON, sem markdown):
{
"knowledge_level": "known|inferred|hypothesis|unknown",
"reason_description": "…",
"reason_amount": "…",
"reason_time": "…",
"reason_credit_debit": "…",
"amount_status": "positivo|negativo|zero",
"amount_fit": "plausível|suspeito",
"credit_debit_consistency": "consistente|inconsistente",
"summary": "síntese em 1-2 frases, com decisão única (sem 'ou'); se houver ambiguidade, inclua 1 frase explicando o critério de desempate aplicado",
"decision_kind": "rótulo_curto_da_decisão",
"decision_basis": "descrição|valor|contexto"
}

TRANSAÇÃO DE CRÉDITO:
- Descrição: ${description}
- Valor: ${amount}
- Data: ${date}
- Tipo Crédito/Débito: ${creditDebitType}
- Tipo adicional: ${typeInfo}
- Moeda: ${currency}
- CPF/CNPJ da parte: ${partieCnpjCpf}`;

    console.log(
      "🧠 AccountCreditIdentifierGeneric: Analyzing INCOMING (credit) transaction..."
    );

    const response = await callLLM(reasoningPrompt, {
      schemaName: "accountCreditIdentifierGeneric",
    });

    try {
      const parsed =
        parseJsonResponse<AccountCreditIdentifierGeneric>(response);
      if (!parsed) {
        throw new Error("LLM response is not valid JSON");
      }
      console.log(
        "✅ AccountCreditIdentifierGeneric reasoning parsed successfully:",
        parsed
      );
      return parsed;
    } catch (parseError) {
      console.error(
        "❌ Error parsing JSON for AccountCreditIdentifierGeneric:",
        parseError
      );
      console.error("Response that failed to parse:", response);
      const captured = captureAccountCategorizationError(
        parseError,
        "accountCreditIdentifierGeneric.parse"
      );
      throw captured;
    }
  } catch (error) {
    console.error("❌ Error requesting AccountCreditIdentifierGeneric:", error);
    const captured = captureAccountCategorizationError(
      error,
      "accountCreditIdentifierGeneric.request"
    );
    throw captured;
  }
}

/**
 * Account Credit Identifier - PJ (Legal Entity)
 * Analyzes credit transactions with company data
 */
export async function accountCreditIdentifierPJ(
  description: string,
  amount: number,
  date: string,
  creditDebitType: string = "",
  typeInfo: string = "",
  currency: string = "",
  partieCnpjCpf: string = "",
  empresaData: EmpresaData | null = null
): Promise<AccountCreditIdentifierPJ | undefined> {
  try {
    const empresaDataFormatted = formatEmpresaData(empresaData);

    const reasoningPrompt = `Você fará um raciocínio curto sobre esta transação de RECEBIMENTO (crédito).

Regras gerais:
1) Primeiro, APENAS ANALISANDO A RAZÃO SOCIAL, classifique o nível de conhecimento (knowledge_level):
   - known: empresas notórias e amplamente reconhecidas (ex: "GOOGLE", "MICROSOFT", "AMAZON", "NETFLIX", "SPOTIFY")
   - inferred: razão social permite dedução única e clara de UMA atividade específica (ex: "EMPRESA DE SOFTWARE", "LOJA DE ROUPAS", "CLINICA MEDICA")
   - hypothesis: razão social ambígua, múltiplas interpretações possíveis (ex: "SERVICOS GERAIS", "COMERCIO LTDA")
   - unknown: não consegue deduzir nada; precisaria mais informações

2) Depois, escreva explicações curtas para cada fator: description, amount, time, razão_social, nome_fantasia, cnae.

3) Não use JSON de identificação, não chame ferramentas externas.

ANÁLISE OBRIGATÓRIA DOS DADOS DA EMPRESA:
- RAZÃO SOCIAL: classifique em known (empresas notórias) | inferred (atividade clara) | hypothesis (ambíguo) | unknown
- CNAE: analise como evidência importante

Política de decisão para construir o summary:
- Decisão ÚNICA obrigatória: o summary deve conter uma decisão única, sem usar "ou"
- Analise TODAS as evidências: descrição, valor, horário, tipo crédito/débito, razão social, CNAE, nome fantasia
- Se há conflito entre evidências, escolha a mais consistente com o conjunto
- Considere o tipo crédito/débito: "CREDITO" indica entrada de dinheiro
- Foque em "QUEM está enviando" e "POR QUÊ"

Defina também o status do valor:
- amount_status: "positivo" | "negativo" | "zero"
- amount_fit: "plausível" | "suspeito" (em relação ao tipo de transação inferido)
- credit_debit_consistency: "consistente" | "inconsistente" (se o tipo crédito/débito é consistente com o valor e descrição)

Além do summary, você deve devolver a decisão de forma estruturada:
- decision_kind: rótulo curto do tipo de transação decidido (ex.: "salario", "venda", "reembolso", "transferencia", "investimento", etc.)
- decision_basis: "descrição" | "valor" | "contexto" | "empresa" (qual evidência foi preponderante na decisão real)

Formato de saída OBRIGATÓRIO (APENAS JSON, sem markdown):
{
"knowledge_level": "known|inferred|hypothesis|unknown",
"reason_description": "…",
"reason_amount": "…",
"reason_time": "…",
"reason_credit_debit": "…",
"reason_razao_social": "…",
"reason_nome_fantasia": "…",
"reason_cnae": "análise do CNAE como evidência",
"amount_status": "positivo|negativo|zero",
"amount_fit": "plausível|suspeito",
"credit_debit_consistency": "consistente|inconsistente",
"summary": "síntese em 1-2 frases, com decisão única (sem 'ou'); se houver ambiguidade, inclua 1 frase explicando o critério de desempate aplicado",
"decision_kind": "rótulo_curto_da_decisão",
"decision_basis": "descrição|valor|contexto|empresa"
}

TRANSAÇÃO DE CRÉDITO:
- Descrição: ${description}
- Valor: ${amount}
- Data: ${date}
- Tipo Crédito/Débito: ${creditDebitType}
- Tipo adicional: ${typeInfo}
- Moeda: ${currency}
- CPF/CNPJ da parte: ${partieCnpjCpf}

DADOS DA EMPRESA:
${empresaDataFormatted}`;

    console.log(
      "🧠 AccountCreditIdentifierPJ: Analyzing INCOMING (credit) transaction with company data..."
    );

    const response = await callLLM(reasoningPrompt, {
      schemaName: "accountCreditIdentifierPJ",
    });

    try {
      const parsed = parseJsonResponse<AccountCreditIdentifierPJ>(response);
      if (!parsed) {
        throw new Error("LLM response is not valid JSON");
      }
      console.log(
        "✅ AccountCreditIdentifierPJ reasoning parsed successfully:",
        parsed
      );
      return parsed;
    } catch (parseError) {
      console.error(
        "❌ Error parsing JSON for AccountCreditIdentifierPJ:",
        parseError
      );
      console.error("Response that failed to parse:", response);
      const captured = captureAccountCategorizationError(
        parseError,
        "accountCreditIdentifierPJ.parse"
      );
      throw captured;
    }
  } catch (error) {
    console.error("❌ Error requesting AccountCreditIdentifierPJ:", error);
    const captured = captureAccountCategorizationError(
      error,
      "accountCreditIdentifierPJ.request"
    );
    throw captured;
  }
}

/**
 * Account Debit Identifier Wrapper
 * Intelligently decides whether to use generic or PJ identifier based on CNPJ presence
 */
async function accountDebitIdentifier(
  description: string,
  amount: number,
  date: string,
  creditDebitType: string = "",
  typeInfo: string = "",
  currency: string = "",
  partieCnpjCpf: string = "",
  partiePersonType?: TransactionPersonType | null
): Promise<
  AccountDebitIdentifierGeneric | AccountDebitIdentifierPJ | undefined
> {
  try {
    const lookupDecision = getBrasilApiLookupDecision(
      partiePersonType,
      partieCnpjCpf
    );

    logBrasilApiLookupRouting(
      creditDebitType,
      partiePersonType,
      lookupDecision.decision
    );

    if (lookupDecision.shouldUseBrasilApi) {
      // Use accountDebitIdentifierPJ with Brasil API company data
      console.log("🏢 Fetching company data via Brasil API for debit flow...");

      try {
        const empresaData = await consultarCNPJ(lookupDecision.cleanCnpj);

        return await accountDebitIdentifierPJ(
          description,
          amount,
          date,
          creditDebitType,
          typeInfo,
          currency,
          partieCnpjCpf,
          empresaData
        );
      } catch (apiError) {
        console.error("❌ Error fetching company data:", apiError);
        captureAccountCategorizationError(
          apiError,
          "accountDebitIdentifier.cnpj_lookup"
        );
        // Fallback to generic identifier when lookup fails unexpectedly.
        return await accountDebitIdentifierGeneric(
          description,
          amount,
          date,
          creditDebitType,
          typeInfo,
          currency,
          partieCnpjCpf
        );
      }
    }

    return await accountDebitIdentifierGeneric(
      description,
      amount,
      date,
      creditDebitType,
      typeInfo,
      currency,
      partieCnpjCpf
    );
  } catch (error) {
    console.error("❌ Error in accountDebitIdentifier:", error);
    const captured = captureAccountCategorizationError(
      error,
      "accountDebitIdentifier"
    );
    throw captured;
  }
}

/**
 * Account Credit Identifier Wrapper
 * Intelligently decides whether to use generic or PJ identifier based on CNPJ presence
 */
async function accountCreditIdentifier(
  description: string,
  amount: number,
  date: string,
  creditDebitType: string = "",
  typeInfo: string = "",
  currency: string = "",
  partieCnpjCpf: string = "",
  partiePersonType?: TransactionPersonType | null
): Promise<
  AccountCreditIdentifierGeneric | AccountCreditIdentifierPJ | undefined
> {
  try {
    const lookupDecision = getBrasilApiLookupDecision(
      partiePersonType,
      partieCnpjCpf
    );

    logBrasilApiLookupRouting(
      creditDebitType,
      partiePersonType,
      lookupDecision.decision
    );

    if (lookupDecision.shouldUseBrasilApi) {
      console.log(
        "🏢 Fetching company data via Brasil API for credit flow..."
      );

      try {
        const empresaData = await consultarCNPJ(lookupDecision.cleanCnpj);

        return await accountCreditIdentifierPJ(
          description,
          amount,
          date,
          creditDebitType,
          typeInfo,
          currency,
          partieCnpjCpf,
          empresaData
        );
      } catch (apiError) {
        console.error(
          "❌ Error fetching company data for credit transaction:",
          apiError
        );
        captureAccountCategorizationError(
          apiError,
          "accountCreditIdentifier.cnpj_lookup"
        );
        // Fallback to generic identifier when lookup fails unexpectedly.
        return await accountCreditIdentifierGeneric(
          description,
          amount,
          date,
          creditDebitType,
          typeInfo,
          currency,
          partieCnpjCpf
        );
      }
    }

    return await accountCreditIdentifierGeneric(
      description,
      amount,
      date,
      creditDebitType,
      typeInfo,
      currency,
      partieCnpjCpf
    );
  } catch (error) {
    console.error("❌ Error in accountCreditIdentifier:", error);
    const captured = captureAccountCategorizationError(
      error,
      "accountCreditIdentifier"
    );
    throw captured;
  }
}

/**
 * Account Debit Classifier
 * Classifies debit transactions based on summary from identifier
 */
export async function accountDebitClassifier(
  summaryText: string
): Promise<ClassificationResult | undefined> {
  try {
    const accountCategories = accountDebitCategoriesExamples
      .map(
        (cat: { name: string; description: string }) =>
          `- ${cat.name}: ${cat.description}`
      )
      .join("\n");

    const classificationPrompt = `Você é um classificador de transações financeiras de conta corrente.

Sua ÚNICA tarefa é mapear o RESUMO (summary) fornecido pelo Agent 1 para uma categoria específica.

SUMMARY DO AGENT 1:
${summaryText}

🚫 PROIBIDO:
- NÃO analise dados originais da transação (valores, datas, nomes originais)
- NÃO faça sua própria interpretação dos dados brutos
- NÃO cite informações que não estão explicitamente na identificação conceitual acima

✅ PERMITIDO:
- Use APENAS o summary textual fornecido
- Mapeie a descrição conceitual para a categoria correta da lista
- NUNCA retorne "ABSTAIN"; se o summary parecer insuficiente, escolha a categoria mais próxima disponível e justifique sucintamente com base no próprio summary

CATEGORIAS DISPONÍVEIS (LISTA FECHADA):
${accountCategories}

TAREFA:
Analise a identificação conceitual acima e classifique-a em uma das categorias listadas.

EXEMPLOS DE MAPEAMENTO (a partir de summary):

1. Identificação: "PIX enviado para terceiro"
   → Categoria: "Transferências"
   → Motivo: Transferência para outra pessoa

2. Identificação: "Saque em caixa eletrônico"
   → Categoria: "Saques"
   → Motivo: Retirada de dinheiro físico

3. Identificação: "Pagamento de boleto de conta de luz"
   → Categoria: "Moradia"
   → Motivo: Conta de energia elétrica

4. Identificação: "Compra com débito em supermercado"
   → Categoria: "Mercado"
   → Motivo: Compra de produtos alimentícios

Analise esta transação e retorne APENAS um JSON válido no formato:
{"categoryName": "categoria_exata_da_lista", "confidence": 0.0_a_1.0, "reasons": ["motivo1", "motivo2", "motivo3"]}

CLASSIFIQUE A IDENTIFICAÇÃO ACIMA:`;

    console.log("🏷️ AccountDebitClassifier: Classifying debit transaction...");

    const response = await callLLM(classificationPrompt, {
      schemaName: "classificationResult",
    });

    try {
      const parsed = parseJsonResponse<ClassificationResult>(response);
      if (!parsed) {
        throw new Error("LLM response is not valid JSON");
      }
      console.log(
        "✅ AccountDebitClassifier: Classification parsed successfully:",
        parsed
      );
      return parsed;
    } catch (parseError) {
      console.error(
        "❌ Error parsing JSON for AccountDebitClassifier:",
        parseError
      );
      console.error("Response that failed to parse:", response);
      const captured = captureAccountCategorizationError(
        parseError,
        "accountDebitClassifier.parse"
      );
      throw captured;
    }
  } catch (error) {
    console.error("❌ Error classifying debit transaction:", error);
    const captured = captureAccountCategorizationError(
      error,
      "accountDebitClassifier"
    );
    throw captured;
  }
}

/**
 * Account Credit Classifier
 * Classifies credit (incoming) transactions based on summary from identifier
 */
export async function accountCreditClassifier(
  summaryText: string
): Promise<ClassificationResult | undefined> {
  try {
    const creditCategories = formatCreditCategoriesForPrompt();

    const classificationPrompt = `Você é um especialista em categorização de transações financeiras de RECEBIMENTOS.

CREDIT_RULES = """
REGRAS ESPECIAIS PARA TRANSAÇÕES DE CRÉDITO (RECEBIMENTOS):
- Se a identificação menciona "PIX", "TED" ou "DOC", analise se é de terceiros ou contas próprias
- Valores positivos indicam entrada de dinheiro na conta
- Foque em "QUEM está enviando" e "POR QUÊ"
- Se não conseguir determinar o tipo específico, use "Outros" e justifique
- Considere o contexto da transação para determinar a categoria mais apropriada
"""

🚫 PROIBIDO:
- NÃO analise dados originais da transação (valores, datas, nomes originais)
- NÃO faça sua própria interpretação dos dados brutos
- NÃO cite informações que não estão explicitamente na identificação conceitual acima

✅ PERMITIDO:
- Use APENAS o summary textual fornecido
- Mapeie a descrição conceitual para a categoria correta da lista
- NUNCA retorne "ABSTAIN"; se o summary parecer insuficiente, escolha a categoria mais próxima disponível e justifique sucintamente com base no próprio summary

CATEGORIAS DISPONÍVEIS (LISTA FECHADA):
${creditCategories}

TAREFA:
Analise a identificação conceitual acima e classifique-a em uma das categorias listadas.

EXEMPLOS DE MAPEAMENTO (a partir de summary):

1. Identificação: "PIX recebido de cliente para pagamento de serviços"
   → Categoria: "Salário e renda"
   → Motivo: Pagamento por serviços prestados

2. Identificação: "Cashback do cartão de crédito"
   → Categoria: "Cashback e pontos"
   → Motivo: Recompensa de programa de fidelidade

3. Identificação: "Dividendos de investimento em ações"
   → Categoria: "Rendimentos"
   → Motivo: Rendimento financeiro de investimento

4. Identificação: "PIX recebido de amigo para dividir conta"
   → Categoria: "Transferências"
   → Motivo: Transferência entre pessoas físicas

SUMMARY DO AGENT 1:
${summaryText}

Analise esta transação e retorne APENAS um JSON válido no formato:
{"categoryName": "categoria_exata_da_lista", "confidence": 0.0_a_1.0, "reasons": ["motivo1", "motivo2", "motivo3"]}

CLASSIFIQUE A IDENTIFICAÇÃO ACIMA:`;

    console.log(
      "🏷️ AccountCreditClassifier: Classifying credit transaction..."
    );

    const response = await callLLM(classificationPrompt, {
      schemaName: "classificationResult",
    });

    try {
      const parsed = parseJsonResponse<ClassificationResult>(response);
      if (!parsed) {
        throw new Error("LLM response is not valid JSON");
      }
      console.log(
        "✅ AccountCreditClassifier: Classificação parseada com sucesso:",
        parsed
      );
      return parsed;
    } catch (parseError) {
      console.error(
        "❌ Error parsing JSON for AccountCreditClassifier:",
        parseError
      );
      console.error("Response that failed to parse:", response);
      const captured = captureAccountCategorizationError(
        parseError,
        "accountCreditClassifier.parse"
      );
      throw captured;
    }
  } catch (error) {
    console.error("❌ Error classifying credit transaction:", error);
    const captured = captureAccountCategorizationError(
      error,
      "accountCreditClassifier"
    );
    throw captured;
  }
}

/**
 * Universal Account Identifier
 * Routes to appropriate identifier based on transaction type (credit/debit)
 */
export async function accountIdentifier(
  description: string,
  amount: number,
  date: string,
  creditDebitType: string = "",
  typeInfo: string = "",
  currency: string = "",
  partieCnpjCpf: string = "",
  partiePersonType?: TransactionPersonType | null
): Promise<{
  result:
    | AccountDebitIdentifierGeneric
    | AccountDebitIdentifierPJ
    | AccountCreditIdentifierGeneric
    | AccountCreditIdentifierPJ
    | undefined;
  type:
    | "debit_generic"
    | "debit_pj"
    | "credit_generic"
    | "credit_pj"
    | "unknown";
  summary?: string;
  decision_kind?: string;
  decision_basis?: string;
}> {
  console.log(
    `🔍 AccountIdentifier: Analyzing transaction - Type: ${creditDebitType}`
  );

  try {
    if (creditDebitType === "CREDITO") {
      // Fluxo de Crédito
      const creditResult = await accountCreditIdentifier(
        description,
        amount,
        date,
        creditDebitType,
        typeInfo,
        currency,
        partieCnpjCpf,
        partiePersonType
      );

      if (!creditResult) {
        return { result: undefined, type: "unknown" };
      }

      // Determinar tipo específico
      const isPJ = "reason_razao_social" in creditResult;
      const type = isPJ ? "credit_pj" : "credit_generic";

      return {
        result: creditResult,
        type,
        summary: creditResult.summary,
        decision_kind: creditResult.decision_kind,
        decision_basis: creditResult.decision_basis,
      };
    } else if (creditDebitType === "DEBITO") {
      // Fluxo de Débito
      const debitResult = await accountDebitIdentifier(
        description,
        amount,
        date,
        creditDebitType,
        typeInfo,
        currency,
        partieCnpjCpf,
        partiePersonType
      );

      if (!debitResult) {
        return { result: undefined, type: "unknown" };
      }

      // Determinar tipo específico
      const isPJ = "reason_razao_social" in debitResult;
      const type = isPJ ? "debit_pj" : "debit_generic";

      return {
        result: debitResult,
        type,
        summary: debitResult.summary,
        decision_kind: debitResult.decision_kind,
        decision_basis: debitResult.decision_basis,
      };
    } else {
      console.log("⚠️ AccountIdentifier: Unknown transaction type");
      return { result: undefined, type: "unknown" };
    }
  } catch (error) {
    console.error("❌ AccountIdentifier: Error processing transaction:", error);
    const captured = captureAccountCategorizationError(
      error,
      "accountIdentifier"
    );
    throw captured;
  }
}

/**
 * Universal Account Classifier
 * Routes to appropriate classifier based on transaction type (credit/debit)
 */
export async function accountClassifier(
  summaryText: string,
  creditDebitType: string
): Promise<{
  result: ClassificationResult | undefined;
  type: "debit" | "credit" | "unknown";
}> {
  console.log(`🏷️ AccountClassifier: Classifying - Type: ${creditDebitType}`);

  try {
    if (creditDebitType === "CREDITO") {
      const result = await accountCreditClassifier(summaryText);
      return { result, type: "credit" };
    } else if (creditDebitType === "DEBITO") {
      const result = await accountDebitClassifier(summaryText);
      return { result, type: "debit" };
    } else {
      console.log("⚠️ AccountClassifier: Unknown transaction type");
      return { result: undefined, type: "unknown" };
    }
  } catch (error) {
    console.error("❌ AccountClassifier: Error classifying:", error);
    const captured = captureAccountCategorizationError(
      error,
      "accountClassifier"
    );
    throw captured;
  }
}

/**
 * Main Account Transaction Categorization Function
 * Orchestrates the full categorization process for account transactions
 *
 * This is the main entry point that combines:
 * 1. accountIdentifier() - Analyzes the transaction and generates summary
 * 2. accountClassifier() - Classifies based on the summary
 *
 * @param description - Transaction description
 * @param amount - Transaction amount
 * @param date - Transaction date
 * @param creditDebitType - "CREDITO" or "DEBITO"
 * @param typeInfo - Additional type information
 * @param currency - Currency code
 * @param partieCnpjCpf - CPF/CNPJ of the counterparty
 * @param partiePersonType - Counterparty person type from Open Finance
 * @returns Classification result with category, confidence, and reasons
 */
export async function accountTransactionCategorization(
  description: string,
  amount: number,
  date: string,
  creditDebitType: string = "",
  typeInfo: string = "",
  currency: string = "",
  partieCnpjCpf: string = "",
  partiePersonType?: TransactionPersonType | null
): Promise<CategorizationOutcome> {
  try {
    console.log(
      `🔄 AccountTransactionCategorization: Iniciando categorização completa - Tipo: ${creditDebitType}`
    );

    if (creditDebitType !== "CREDITO" && creditDebitType !== "DEBITO") {
      return {
        status: "no_result",
        reason: "unsupported_credit_debit_type",
      };
    }

    // 1. Primeiro, obter o summary do AccountIdentifier
    const identifierResult = await accountIdentifier(
      description,
      amount,
      date,
      creditDebitType,
      typeInfo,
      currency,
      partieCnpjCpf,
      partiePersonType
    );

    if (!identifierResult.result?.summary) {
      console.error("❌ AccountIdentifier did not return a valid summary");
      const error = captureAccountCategorizationError(
        new Error("AccountIdentifier did not return a valid summary"),
        "accountTransactionCategorization.identifier"
      );
      return { status: "error", error, reason: "missing_summary" };
    }

    console.log(
      `✅ AccountIdentifier completado - Tipo: ${identifierResult.type}`
    );

    // 2. Depois, classificar usando o AccountClassifier
    const classifierResult = await accountClassifier(
      identifierResult.result.summary,
      creditDebitType
    );

    if (!classifierResult.result) {
      console.error("❌ AccountClassifier did not return a valid result");
      const error = captureAccountCategorizationError(
        new Error("AccountClassifier did not return a valid result"),
        "accountTransactionCategorization.classifier"
      );
      return { status: "error", error, reason: "missing_classification" };
    }

    console.log(
      "✅ Account categorization completed:",
      classifierResult.result
    );
    return { status: "ok", result: classifierResult.result };
  } catch (error) {
    console.error("❌ Error categorizing account transaction:", error);
    const captured = captureAccountCategorizationError(
      error,
      "accountTransactionCategorization"
    );
    return { status: "error", error: captured, reason: "unexpected_error" };
  }
}
