"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import mccCodes from "@/data/mcc_codes.json";
import creditCardDebitCategoriesExamples from "@/data/credit_card_debit_categories_examples.json";
import accountDebitCategoriesExamples from "@/data/account_debit_categories_examples.json";
import accountCreditCategoriesExamples from "@/data/account_credit_categories_examples.json";
import { consultarCNPJ } from "@/lib/brasil-api";

interface Transaction {
  id: string;
  transactionDateTime: string; // Data da transação (campo principal)
  transactionName: string;
  payeeMCC: number | null;
  amount: {
    amount: number;
    currency: string;
  };
  creditDebitType?: string;
  transactionType?: string;
  transactionalAdditionalInfo?: string;
  paymentType?: string;
  // Campos específicos do unifiedTransactions
  sourceType: string; // 'account' ou 'credit_card'
  partiePersonType?: string | null; // 'PESSOA_NATURAL' ou 'PESSOA_JURIDICA'
  sameHolder?: boolean;
  bankName?: string | null;
  isInstallment?: boolean;
  isBillPayment?: boolean;
  isInvestment?: boolean;
  // Campos calculados
  monthYear?: string;
  dayOfWeek?: number;
  amountAbs?: number;
}

interface CreditCardDebitIdentifier {
  knowledge_level: "known" | "inferred" | "hypothesis" | "unknown";
  reason_name: string;
  reason_mcc: string;
  reason_time: string;
  reason_amount: string;
  mcc_status: "presente" | "ausente";
  mcc_fit: "alinhado" | "genérico" | "não_relacionado";
  summary: string;
  decision_kind: string;
  decision_basis: "nome" | "mcc";
}

interface AccountDebitIdentifierGeneric {
  knowledge_level: "known" | "inferred" | "hypothesis" | "unknown";
  reason_description: string;
  reason_amount: string;
  reason_time: string;
  reason_credit_debit: string;
  amount_status: "positivo" | "negativo" | "zero";
  amount_fit: "plausível" | "suspeito";
  credit_debit_consistency: "consistente" | "inconsistente";
  summary: string;
  decision_kind: string;
  decision_basis: "descrição" | "valor" | "contexto";
}

interface AccountDebitIdentifierPJ {
  knowledge_level: "known" | "inferred" | "hypothesis" | "unknown";
  reason_description: string;
  reason_amount: string;
  reason_time: string;
  reason_credit_debit: string;
  reason_razao_social: string;
  reason_nome_fantasia: string;
  reason_cnae: string;
  amount_status: "positivo" | "negativo" | "zero";
  summary: string;
  decision_kind: string;
  decision_basis: "descrição" | "valor" | "contexto" | "empresa";
}

interface AccountCreditIdentifierGeneric {
  knowledge_level: "known" | "inferred" | "hypothesis" | "unknown";
  reason_description: string;
  reason_amount: string;
  reason_time: string;
  reason_credit_debit: string;
  amount_status: "positivo" | "negativo" | "zero";
  amount_fit: "plausível" | "suspeito";
  credit_debit_consistency: "consistente" | "inconsistente";
  summary: string;
  decision_kind: string;
  decision_basis: "descrição" | "valor" | "contexto";
}

interface AccountCreditIdentifierPJ {
  knowledge_level: "known" | "inferred" | "hypothesis" | "unknown";
  reason_description: string;
  reason_amount: string;
  reason_time: string;
  reason_credit_debit: string;
  reason_razao_social: string;
  reason_nome_fantasia: string;
  reason_cnae: string;
  amount_status: "positivo" | "negativo" | "zero";
  amount_fit: "plausível" | "suspeito";
  credit_debit_consistency: "consistente" | "inconsistente";
  summary: string;
  decision_kind: string;
  decision_basis: "descrição" | "valor" | "contexto" | "empresa";
}

interface EmpresaData {
  razao_social?: string;
  nome_fantasia?: string;
  cnae_principal?: {
    codigo?: string;
    descricao?: string;
  };
  cnpj?: string;
  atividade_principal?: string;
  [key: string]: string | { codigo?: string; descricao?: string } | undefined;
}

interface ClassificationResult {
  categoryName: string;
  confidence: number;
  reasons: string[];
}

interface TransactionWithCategories extends Transaction {
  creditCardDebitIdentifier?: CreditCardDebitIdentifier;
  accountDebitIdentifierGeneric?: AccountDebitIdentifierGeneric;
  accountDebitIdentifierPJ?: AccountDebitIdentifierPJ;
  accountCreditIdentifierGeneric?: AccountCreditIdentifierGeneric;
  accountCreditIdentifierPJ?: AccountCreditIdentifierPJ;
  classificationResult?: ClassificationResult;
  classifierType?: string; // Tipo do classificador usado
  isProcessing?: boolean;
  isReasoningExpanded?: boolean;
}

interface MccCodeItem {
  mcc: string;
  combined_description?: string;
  edited_description?: string;
  usda_description?: string;
  irs_description?: string;
}

// Criar mapa MCC para busca rápida
const MCC_MAP: { [key: string]: string } = {};
(mccCodes as MccCodeItem[]).forEach((item: MccCodeItem) => {
  MCC_MAP[item.mcc] =
    item.combined_description ||
    item.edited_description ||
    item.usda_description ||
    item.irs_description ||
    "";
});

export default function TesteCategorizadorPage() {
  const [transactions, setTransactions] = useState<TransactionWithCategories[]>(
    []
  );
  const [isLoading, setIsLoading] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");
  const [processedCount, setProcessedCount] = useState(0);
  const [transactionCount, setTransactionCount] = useState(100);
  const [targetUserId, setTargetUserId] = useState("");

  // Função CreditCardDebitIdentifier: Análise completa da transação
  const creditCardDebitIdentifier = async (
    transactionName: string,
    amount: number,
    date: string,
    mcc: number | null,
    creditDebitType: string
  ): Promise<CreditCardDebitIdentifier | undefined> => {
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
3) Não use JSON de identificação, não chame ferramentas externas.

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
        "🧠 CreditCardDebitIdentifier: Analisando transação (nome, MCC, horário, valor)..."
      );

      const res = await fetch("/api/teste-categorizador", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: reasoningPrompt }),
      });

      const data = await res.json();

      if (data.success) {
        try {
          const cleanResponse = data.response
            .replace(/```json\n?|\n?```/g, "")
            .trim();

          const parsed = JSON.parse(cleanResponse);
          console.log(
            "✅ CreditCardDebitIdentifier reasoning parseado com sucesso:",
            parsed
          );
          return parsed;
        } catch (parseError) {
          console.error(
            "❌ Erro no parse do JSON do CreditCardDebitIdentifier:",
            parseError
          );
          console.error("Resposta que falhou no parse:", data.response);
          return undefined;
        }
      } else {
        console.error(
          "❌ API retornou erro no CreditCardDebitIdentifier:",
          data.error
        );
        return undefined;
      }
    } catch (error) {
      console.error(
        "❌ Erro na requisição do CreditCardDebitIdentifier:",
        error
      );
      return undefined;
    }
  };

  // Função accountDebitIdentifierGeneric: Análise de transações de conta corrente
  const accountDebitIdentifierGeneric = async (
    description: string,
    amount: number,
    date: string,
    creditDebitType: string = "",
    typeInfo: string = "",
    currency: string = "",
    partieCnpjCpf: string = ""
  ): Promise<AccountDebitIdentifierGeneric | undefined> => {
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
        "🧠 AccountDebitIdentifierGeneric: Analisando transação de conta (descrição, valor, horário, tipo)..."
      );

      const res = await fetch("/api/teste-categorizador", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: reasoningPrompt }),
      });

      const data = await res.json();

      if (data.success) {
        try {
          const cleanResponse = data.response
            .replace(/```json\n?|\n?```/g, "")
            .trim();

          const parsed = JSON.parse(cleanResponse);
          console.log(
            "✅ AccountDebitIdentifierGeneric reasoning parseado com sucesso:",
            parsed
          );
          return parsed;
        } catch (parseError) {
          console.error(
            "❌ Erro no parse do JSON do AccountDebitIdentifierGeneric:",
            parseError
          );
          console.error("Resposta que falhou no parse:", data.response);
          return undefined;
        }
      } else {
        console.error(
          "❌ API retornou erro no AccountDebitIdentifierGeneric:",
          data.error
        );
        return undefined;
      }
    } catch (error) {
      console.error(
        "❌ Erro na requisição do AccountDebitIdentifierGeneric:",
        error
      );
      return undefined;
    }
  };

  // Função auxiliar para formatar dados da empresa
  const formatEmpresaData = (empresaData: EmpresaData | null): string => {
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
  };

  // Função accountDebitIdentifierPJ: Análise de transações de conta corrente com dados de empresa (PJ)
  // Esta função será usada quando houver dados de empresa (CNPJ) disponíveis para a transação
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const accountDebitIdentifierPJ = async (
    description: string,
    amount: number,
    date: string,
    creditDebitType: string = "",
    typeInfo: string = "",
    currency: string = "",
    partieCnpjCpf: string = "",
    empresaData: EmpresaData | null = null
  ): Promise<AccountDebitIdentifierPJ | undefined> => {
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
        "🧠 AccountDebitIdentifierPJ: Analisando transação de conta com dados de empresa (razão social, CNAE, valor, horário, tipo)..."
      );

      const res = await fetch("/api/teste-categorizador", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: reasoningPrompt }),
      });

      const data = await res.json();

      if (data.success) {
        try {
          const cleanResponse = data.response
            .replace(/```json\n?|\n?```/g, "")
            .trim();

          const parsed = JSON.parse(cleanResponse);
          console.log(
            "✅ AccountDebitIdentifierPJ reasoning parseado com sucesso:",
            parsed
          );
          return parsed;
        } catch (parseError) {
          console.error(
            "❌ Erro no parse do JSON do AccountDebitIdentifierPJ:",
            parseError
          );
          console.error("Resposta que falhou no parse:", data.response);
          return undefined;
        }
      } else {
        console.error(
          "❌ API retornou erro no AccountDebitIdentifierPJ:",
          data.error
        );
        return undefined;
      }
    } catch (error) {
      console.error(
        "❌ Erro na requisição do AccountDebitIdentifierPJ:",
        error
      );
      return undefined;
    }
  };

  // Função accountCreditIdentifierGeneric: Análise de transações de RECEBIMENTO (crédito)
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const accountCreditIdentifierGeneric = async (
    description: string,
    amount: number,
    date: string,
    creditDebitType: string = "",
    typeInfo: string = "",
    currency: string = "",
    partieCnpjCpf: string = ""
  ): Promise<AccountCreditIdentifierGeneric | undefined> => {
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
        "🧠 AccountCreditIdentifierGeneric: Analisando transação de RECEBIMENTO (crédito)..."
      );

      const res = await fetch("/api/teste-categorizador", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: reasoningPrompt }),
      });

      const data = await res.json();

      if (data.success) {
        try {
          const cleanResponse = data.response
            .replace(/```json\n?|\n?```/g, "")
            .trim();

          const parsed = JSON.parse(cleanResponse);
          console.log(
            "✅ AccountCreditIdentifierGeneric reasoning parseado com sucesso:",
            parsed
          );
          return parsed;
        } catch (parseError) {
          console.error(
            "❌ Erro no parse do JSON do AccountCreditIdentifierGeneric:",
            parseError
          );
          console.error("Resposta que falhou no parse:", data.response);
          return undefined;
        }
      } else {
        console.error(
          "❌ API retornou erro no AccountCreditIdentifierGeneric:",
          data.error
        );
        return undefined;
      }
    } catch (error) {
      console.error(
        "❌ Erro na requisição do AccountCreditIdentifierGeneric:",
        error
      );
      return undefined;
    }
  };

  // Função accountCreditIdentifierPJ: Análise de transações de RECEBIMENTO (crédito) com dados de empresa
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const accountCreditIdentifierPJ = async (
    description: string,
    amount: number,
    date: string,
    creditDebitType: string = "",
    typeInfo: string = "",
    currency: string = "",
    partieCnpjCpf: string = "",
    empresaData: EmpresaData | null = null
  ): Promise<AccountCreditIdentifierPJ | undefined> => {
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
        "🧠 AccountCreditIdentifierPJ: Analisando transação de RECEBIMENTO (crédito) com dados de empresa..."
      );

      const res = await fetch("/api/teste-categorizador", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: reasoningPrompt }),
      });

      const data = await res.json();

      if (data.success) {
        try {
          const cleanResponse = data.response
            .replace(/```json\n?|\n?```/g, "")
            .trim();

          const parsed = JSON.parse(cleanResponse);
          console.log(
            "✅ AccountCreditIdentifierPJ reasoning parseado com sucesso:",
            parsed
          );
          return parsed;
        } catch (parseError) {
          console.error(
            "❌ Erro no parse do JSON do AccountCreditIdentifierPJ:",
            parseError
          );
          console.error("Resposta que falhou no parse:", data.response);
          return undefined;
        }
      } else {
        console.error(
          "❌ API retornou erro no AccountCreditIdentifierPJ:",
          data.error
        );
        return undefined;
      }
    } catch (error) {
      console.error(
        "❌ Erro na requisição do AccountCreditIdentifierPJ:",
        error
      );
      return undefined;
    }
  };

  // Função auxiliar para formatar categorias de crédito para o prompt
  const formatCreditCategoriesForPrompt = (): string => {
    return accountCreditCategoriesExamples
      .map(
        (cat: { name: string; description: string }) =>
          `- ${cat.name}: ${cat.description}`
      )
      .join("\n");
  };

  // Função auxiliar para normalizar texto (equivalente ao _normalize do Python)
  const _normalize = (text: string): string => {
    if (!text || typeof text !== "string") {
      return "";
    }

    // Remove acentos e normaliza
    const normalized = text
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, ""); // Remove diacríticos

    return normalized;
  };

  // Função auxiliar para classificar por nome da transação (equivalente ao _classify_by_name do Python)
  const _classifyByTransactionName = (
    transactionName: string
  ): string | null => {
    const nameNorm = _normalize(transactionName);

    // Estorno/Reembolso (incluindo "Crédito de" + algo)
    if (
      nameNorm.includes("estorno") ||
      nameNorm.includes("reembolso") ||
      nameNorm.startsWith("credito de")
    ) {
      return "Estorno ou reembolso";
    }

    // IOF = sempre Estorno (não Tributos)
    if (nameNorm.includes("iof")) {
      return "Estorno ou reembolso";
    }

    // Cashback
    if (
      nameNorm.includes("cashback") ||
      nameNorm.includes("pontos") ||
      nameNorm.includes("recompensa") ||
      nameNorm.includes("fidelidade")
    ) {
      return "Cashback ou programa de pontos";
    }

    return null;
  };

  // Função creditCardCreditClassifier: Categorização de créditos no cartão de crédito
  const creditCardCreditClassifier = async (
    transactionName: string,
    transactionType: string
  ): Promise<ClassificationResult | undefined> => {
    try {
      const normalizedTransactionType = _normalize(transactionType);

      // 1) Verificar transactionType primeiro
      if (normalizedTransactionType.includes("cashback")) {
        return {
          categoryName: "Cashback ou programa de pontos",
          confidence: 0.95,
          reasons: ["transactionType indica cashback"],
        };
      }

      if (
        normalizedTransactionType.includes("estorno") ||
        normalizedTransactionType.includes("reembolso")
      ) {
        return {
          categoryName: "Estorno ou reembolso",
          confidence: 0.95,
          reasons: ["transactionType indica estorno/reembolso"],
        };
      }

      // 2) Classificar por palavra-chave no nome
      const category = _classifyByTransactionName(transactionName);

      if (category) {
        return {
          categoryName: category,
          confidence: 0.8,
          reasons: [`Palavra-chave no nome indica ${category.toLowerCase()}`],
        };
      }

      // 3) Se não conseguiu classificar
      return {
        categoryName: "Outras entradas",
        confidence: 0.5,
        reasons: [
          "Sem regra determinística e sem palavra-chave identificável no nome da transação",
        ],
      };
    } catch (error) {
      console.error("❌ Erro na classificação de crédito do cartão:", error);
      return {
        categoryName: "Outras entradas",
        confidence: 0.3,
        reasons: ["Erro na classificação automática"],
      };
    }
  };

  // Função accountCreditClassifier: Classificação de transações de crédito de conta baseada no summary do AccountCreditIdentifier
  const accountCreditClassifier = async (
    summaryText: string
  ): Promise<ClassificationResult | undefined> => {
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
   → Categoria: "Cashback e rewards"
   → Motivo: Recompensa de programa de fidelidade

3. Identificação: "Dividendos de investimento em ações"
   → Categoria: "Rendimentos"
   → Motivo: Rendimento financeiro de investimento

4. Identificação: "PIX recebido de amigo para dividir conta"
   → Categoria: "Transferências recebidas"
   → Motivo: Transferência entre pessoas físicas

5. Identificação: "Reembolso de compra cancelada"
   → Categoria: "Outros"
   → Motivo: Receita eventual não categorizada

REGRAS ESPECIAIS PARA TRANSAÇÕES DE CRÉDITO:
- Se a identificação menciona "PIX", "TED" ou "DOC", analise se é de terceiros ou contas próprias
- Valores positivos geralmente indicam entradas (salários, vendas, transferências, rendimentos)
- Se não conseguir determinar o tipo específico, use "Outros" e justifique

Analise esta transação de crédito e retorne APENAS um JSON válido no formato:
{"categoryName": "categoria_exata_da_lista_ou_ABSTAIN", "confidence": 0.0_a_1.0, "reasons": ["motivo1", "motivo2", "motivo3"]}

SUMMARY DO AGENT 1:
${summaryText}

CLASSIFIQUE A IDENTIFICAÇÃO ACIMA:`;

      console.log(
        "🏷️ AccountCreditClassifier: Classificando transação de crédito de conta..."
      );

      const res = await fetch("/api/teste-categorizador", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: classificationPrompt }),
      });

      const data = await res.json();

      if (data.success) {
        try {
          const cleanResponse = data.response
            .replace(/```json\n?|\n?```/g, "")
            .trim();

          const parsed = JSON.parse(cleanResponse);
          console.log(
            "✅ AccountCreditClassifier parseado com sucesso:",
            parsed
          );
          return parsed;
        } catch (parseError) {
          console.error(
            "❌ Erro no parse do JSON do AccountCreditClassifier:",
            parseError
          );
          console.error("Resposta que falhou no parse:", data.response);
          return undefined;
        }
      } else {
        console.error(
          "❌ API retornou erro no AccountCreditClassifier:",
          data.error
        );
        return undefined;
      }
    } catch (error) {
      console.error("❌ Erro na classificação da transação de crédito:", error);
      return undefined;
    }
  };

  // Função accountCreditIdentifier: Wrapper inteligente que decide qual função usar para transações de crédito
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const accountCreditIdentifier = async (
    description: string,
    amount: number,
    date: string,
    creditDebitType: string = "",
    typeInfo: string = "",
    currency: string = "",
    partieCnpjCpf: string = ""
  ): Promise<
    AccountCreditIdentifierGeneric | AccountCreditIdentifierPJ | undefined
  > => {
    try {
      // Verificar se é CNPJ (14 dígitos) ou CPF (11 dígitos)
      const cleanCnpjCpf = partieCnpjCpf.replace(/\D/g, ""); // Remove caracteres não numéricos

      if (cleanCnpjCpf.length === 14) {
        // É CNPJ - usar accountCreditIdentifierPJ com dados da API Brasil
        console.log(
          "🏢 CNPJ detectado para transação de crédito, buscando dados da empresa via API Brasil..."
        );

        try {
          // Buscar dados reais da empresa via API Brasil
          const empresaData = await consultarCNPJ(cleanCnpjCpf);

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
            "❌ Erro ao buscar dados da empresa para transação de crédito:",
            apiError
          );
          // Fallback para função genérica se API falhar
          console.log("🔄 Fallback para accountCreditIdentifierGeneric...");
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
      } else {
        // É CPF ou não tem CNPJ/CPF - usar accountCreditIdentifierGeneric
        console.log(
          "👤 CPF ou sem identificação para transação de crédito, usando accountCreditIdentifierGeneric..."
        );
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
    } catch (error) {
      console.error("❌ Erro na função accountCreditIdentifier:", error);
      return undefined;
    }
  };

  // Função accountDebitIdentifier: Wrapper inteligente que decide qual função usar
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const accountDebitIdentifier = async (
    description: string,
    amount: number,
    date: string,
    creditDebitType: string = "",
    typeInfo: string = "",
    currency: string = "",
    partieCnpjCpf: string = ""
  ): Promise<
    AccountDebitIdentifierGeneric | AccountDebitIdentifierPJ | undefined
  > => {
    try {
      // Verificar se é CNPJ (14 dígitos) ou CPF (11 dígitos)
      const cleanCnpjCpf = partieCnpjCpf.replace(/\D/g, ""); // Remove caracteres não numéricos

      if (cleanCnpjCpf.length === 14) {
        // É CNPJ - usar accountDebitIdentifierPJ com dados da API Brasil
        console.log(
          "🏢 CNPJ detectado, buscando dados da empresa via API Brasil..."
        );

        try {
          // Buscar dados reais da empresa via API Brasil
          const empresaData = await consultarCNPJ(cleanCnpjCpf);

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
          console.error("❌ Erro ao buscar dados da empresa:", apiError);
          // Fallback para função genérica se API falhar
          console.log("🔄 Fallback para accountDebitIdentifierGeneric...");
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
      } else {
        // É CPF ou não tem CNPJ/CPF - usar accountDebitIdentifierGeneric
        console.log(
          "👤 CPF ou sem identificação, usando accountDebitIdentifierGeneric..."
        );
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
    } catch (error) {
      console.error("❌ Erro na função accountDebitIdentifier:", error);
      return undefined;
    }
  };

  // ===== WRAPPER UNIVERSAL: accountIdentifier =====
  // Engloba todas as funções identifier de conta (crédito e débito)
  const accountIdentifier = async (
    description: string,
    amount: number,
    date: string,
    creditDebitType: string = "",
    typeInfo: string = "",
    currency: string = "",
    partieCnpjCpf: string = ""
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
  }> => {
    console.log(
      `🔍 AccountIdentifier: Analisando transação - Tipo: ${creditDebitType}`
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
          partieCnpjCpf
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
          partieCnpjCpf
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
        console.log("⚠️ AccountIdentifier: Tipo de transação desconhecido");
        return { result: undefined, type: "unknown" };
      }
    } catch (error) {
      console.error(
        "❌ AccountIdentifier: Erro ao processar transação:",
        error
      );
      return { result: undefined, type: "unknown" };
    }
  };

  // ===== WRAPPER UNIVERSAL: accountClassifier =====
  // Engloba todas as funções classifier de conta (crédito e débito)
  const accountClassifier = async (
    summaryText: string,
    creditDebitType: string
  ): Promise<{
    result: ClassificationResult | undefined;
    type: "debit" | "credit" | "unknown";
  }> => {
    console.log(
      `🏷️ AccountClassifier: Classificando - Tipo: ${creditDebitType}`
    );

    try {
      if (creditDebitType === "CREDITO") {
        const result = await accountCreditClassifier(summaryText);
        return { result, type: "credit" };
      } else if (creditDebitType === "DEBITO") {
        const result = await accountDebitClassifier(summaryText);
        return { result, type: "debit" };
      } else {
        console.log("⚠️ AccountClassifier: Tipo de transação desconhecido");
        return { result: undefined, type: "unknown" };
      }
    } catch (error) {
      console.error("❌ AccountClassifier: Erro ao classificar:", error);
      return { result: undefined, type: "unknown" };
    }
  };

  // Função accountDebitClassifier: Classificação de transações de conta baseada no summary do AccountDebitIdentifier
  const accountDebitClassifier = async (
    summaryText: string
  ): Promise<ClassificationResult | undefined> => {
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
   → Categoria: "Transferências não categorizadas"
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

REGRAS ESPECIAIS PARA TRANSAÇÕES DE CONTA:
- Se a identificação menciona "PIX", "TED" ou "DOC", analise se é entre contas próprias ou para terceiros
- Valores negativos geralmente indicam saídas (pagamentos, saques, transferências)
- Valores positivos geralmente indicam entradas (depósitos, recebimentos, rendimentos)
- Se não conseguir determinar o tipo específico, use "Outros" e justifique

Analise esta transação de conta e retorne APENAS um JSON válido no formato:
{"categoryName": "categoria_exata_da_lista_ou_ABSTAIN", "confidence": 0.0_a_1.0, "reasons": ["motivo1", "motivo2", "motivo3"]}

CLASSIFIQUE A IDENTIFICAÇÃO ACIMA:`;

      console.log(
        "🏷️ AccountDebitClassifier: Classificando transação de conta..."
      );

      const res = await fetch("/api/teste-categorizador", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: classificationPrompt }),
      });

      const data = await res.json();

      if (data.success) {
        try {
          const cleanResponse = data.response
            .replace(/```json\n?|\n?```/g, "")
            .trim();

          const parsed = JSON.parse(cleanResponse);
          console.log(
            "✅ AccountDebitClassifier parseado com sucesso:",
            parsed
          );
          return parsed;
        } catch (parseError) {
          console.error(
            "❌ Erro no parse do JSON do AccountDebitClassifier:",
            parseError
          );
          console.error("Resposta que falhou no parse:", data.response);
          return undefined;
        }
      } else {
        console.error(
          "❌ API retornou erro no AccountDebitClassifier:",
          data.error
        );
        return undefined;
      }
    } catch (error) {
      console.error("❌ Erro na classificação da transação de conta:", error);
      return undefined;
    }
  };

  // Função creditCardDebitClassifierGeneric: Classificação baseada no summary do CreditCardDebitIdentifier
  const creditCardDebitClassifierGeneric = (summaryText: string) => {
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
   → Categoria: "Outros"
   → Motivo: Escolha a categoria mais próxima disponível; quando ambíguo, justifique sucintamente

REGRAS ESPECIAIS PARA IFOOD:
- Se a identificação menciona "iFood" ou "Ifd", NUNCA retorne "ABSTAIN"
- Se não conseguir determinar o tipo específico, use "Delivery de comida"

Analise esta transação e retorne APENAS um JSON válido no formato:
{"categoryName": "categoria_exata_da_lista", "confidence": 0.0_a_1.0, "reasons": ["motivo1", "motivo2", "motivo3"]}

CLASSIFIQUE A IDENTIFICAÇÃO ACIMA:`;
  };

  // Função creditCardDebitClassifierIfood: Classificação específica para iFood
  const creditCardDebitClassifierIfood = (summaryText: string) => {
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

Analise esta transação e retorne APENAS um JSON válido no formato:
{"categoryName": "categoria_exata_da_lista", "confidence": 0.0_a_1.0, "reasons": ["motivo1", "motivo2", "motivo3"]}

CLASSIFIQUE A IDENTIFICAÇÃO ACIMA:`;
  };

  // Função creditCardDebitClassifierApple: Classificação específica para Apple
  const creditCardDebitClassifierApple = (summaryText: string) => {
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
   → Categoria: "Outros"
   → Motivo: Serviço técnico/suporte

Analise esta transação e retorne APENAS um JSON válido no formato:
{"categoryName": "categoria_exata_da_lista", "confidence": 0.0_a_1.0, "reasons": ["motivo1", "motivo2", "motivo3"]}

CLASSIFIQUE A IDENTIFICAÇÃO ACIMA:`;
  };

  // Função para categorização completa da transação
  const creditCardTransactionCategorization = async (
    transactionName: string,
    amount: number,
    date: string,
    mcc: number | null,
    creditDebitType: string
  ): Promise<ClassificationResult | undefined> => {
    try {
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
          "❌ CreditCardDebitIdentifier não retornou summary válido"
        );
        return undefined;
      }

      // 2. Depois, classificar usando a função apropriada baseada no nome da transação
      let prompt: string;
      let classifierName: string;

      if (transactionName.toLowerCase().includes("ifd")) {
        prompt = creditCardDebitClassifierIfood(summary.summary);
        classifierName = "creditCardDebitClassifierIfood";
      } else if (transactionName.toLowerCase().includes("apple")) {
        prompt = creditCardDebitClassifierApple(summary.summary);
        classifierName = "creditCardDebitClassifierApple";
      } else {
        prompt = creditCardDebitClassifierGeneric(summary.summary);
        classifierName = "creditCardDebitClassifierGeneric";
      }

      console.log(`🏷️ ${classifierName}: Classificando transação...`);

      const res = await fetch("/api/teste-categorizador", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
      });

      const data = await res.json();

      if (data.success) {
        try {
          const cleanResponse = data.response
            .replace(/```json\n?|\n?```/g, "")
            .trim();

          const parsed = JSON.parse(cleanResponse);
          console.log("✅ Classificação parseada com sucesso:", parsed);
          return parsed;
        } catch (parseError) {
          console.error(
            "❌ Erro no parse do JSON da classificação:",
            parseError
          );
          console.error("Resposta que falhou no parse:", data.response);
          return undefined;
        }
      } else {
        console.error("❌ API retornou erro na classificação:", data.error);
        return undefined;
      }
    } catch (error) {
      console.error("❌ Erro na categorização da transação:", error);
      return undefined;
    }
  };

  const loadTransactions = async (count: number = transactionCount) => {
    try {
      setIsLoading(true);
      setError("");

      const url = new URL(
        "/api/unified-transactions-recent",
        window.location.origin
      );
      url.searchParams.set("limit", count.toString());
      if (targetUserId.trim()) {
        url.searchParams.set("userId", targetUserId.trim());
      }

      const res = await fetch(url.toString());
      const data = await res.json();

      if (data.success) {
        // Filtrar transações indesejadas
        const filteredTransactions = data.data.filter(
          (transaction: TransactionWithCategories) => {
            // Excluir transações com sameHolder=true, isBillPayment=true ou isInvestment=true
            return !(
              transaction.sameHolder === true ||
              transaction.isBillPayment === true ||
              transaction.isInvestment === true
            );
          }
        );

        setTransactions(filteredTransactions);
        console.log(
          `Carregadas ${data.data.length} transações, ${filteredTransactions.length} após filtro:`,
          filteredTransactions[0]
        ); // Debug
      } else {
        setError("Erro ao carregar transações");
      }
    } catch (fetchError) {
      setError(`Erro na requisição: ${fetchError}`);
    } finally {
      setIsLoading(false);
    }
  };

  // Processar todas as categorizações
  const processAllCategorizations = async () => {
    if (isProcessing) return;

    setIsProcessing(true);
    setProcessedCount(0);
    setError("");

    const updatedTransactions = [...transactions];

    for (let i = 0; i < updatedTransactions.length; i++) {
      const transaction = updatedTransactions[i];

      // Marcar como processando
      transaction.isProcessing = true;
      setTransactions([...updatedTransactions]);

      try {
        // Categorização completa da transação
        console.log(
          `🔄 Processando transação ${i + 1}: ${transaction.transactionName} (${transaction.sourceType})`
        );

        // Lógica específica por tipo de transação
        if (transaction.sourceType === "credit_card") {
          if (transaction.creditDebitType === "CREDITO") {
            // Para créditos no cartão: usar creditCardCreditClassifier
            console.log("💳 Processando crédito no cartão...");

            const classificationResult = await creditCardCreditClassifier(
              transaction.transactionName,
              transaction.transactionType || ""
            );
            transaction.classificationResult = classificationResult;
            transaction.classifierType = "CreditCardCreditClassifier";
          } else {
            // Para débitos no cartão: usar agentes existentes
            const result = await creditCardDebitIdentifier(
              transaction.transactionName,
              transaction.amount.amount,
              transaction.transactionDateTime,
              transaction.payeeMCC,
              transaction.creditDebitType || "DEBITO"
            );
            transaction.creditCardDebitIdentifier = result;

            // Categorização completa usando o fluxo: CreditCardDebitIdentifier -> CreditCardDebitClassifier
            const classificationResult =
              await creditCardTransactionCategorization(
                transaction.transactionName,
                transaction.amount.amount,
                transaction.transactionDateTime,
                transaction.payeeMCC,
                transaction.creditDebitType || "DEBITO"
              );
            transaction.classificationResult = classificationResult;

            // Definir tipo do classificador baseado no nome da transação
            if (transaction.transactionName.toLowerCase().includes("ifd")) {
              transaction.classifierType = "CreditCardDebitClassifierIfood";
            } else if (
              transaction.transactionName.toLowerCase().includes("apple")
            ) {
              transaction.classifierType = "CreditCardDebitClassifierApple";
            } else {
              transaction.classifierType = "CreditCardDebitClassifierGeneric";
            }
          }
        } else if (transaction.sourceType === "account") {
          // Para conta: usar wrappers universais
          console.log(
            `🏦 Transação de conta - Tipo: ${transaction.creditDebitType}`
          );

          // 1. Identificar usando wrapper universal
          const identifierResult = await accountIdentifier(
            transaction.transactionName,
            transaction.amount.amount,
            transaction.transactionDateTime,
            transaction.creditDebitType || "",
            transaction.transactionalAdditionalInfo || "",
            transaction.amount.currency || "",
            "" // partieCnpjCpf não disponível na estrutura atual
          );

          // 2. Armazenar resultado do identifier baseado no tipo
          if (identifierResult.result) {
            if (identifierResult.type === "debit_pj") {
              transaction.accountDebitIdentifierPJ =
                identifierResult.result as AccountDebitIdentifierPJ;
            } else if (identifierResult.type === "debit_generic") {
              transaction.accountDebitIdentifierGeneric =
                identifierResult.result as AccountDebitIdentifierGeneric;
            } else if (identifierResult.type === "credit_pj") {
              transaction.accountCreditIdentifierPJ =
                identifierResult.result as AccountCreditIdentifierPJ;
            } else if (identifierResult.type === "credit_generic") {
              transaction.accountCreditIdentifierGeneric =
                identifierResult.result as AccountCreditIdentifierGeneric;
            }
          }

          // 3. Classificar usando wrapper universal se temos summary
          if (identifierResult.summary && identifierResult.result) {
            console.log("🏷️ Classificando transação de conta...");

            const classifierResult = await accountClassifier(
              identifierResult.summary,
              transaction.creditDebitType || ""
            );

            transaction.classificationResult = classifierResult.result;
            transaction.classifierType =
              classifierResult.type === "credit"
                ? "AccountCreditClassifier"
                : "AccountDebitClassifier";
          } else {
            transaction.classificationResult = undefined;
            transaction.classifierType = undefined;
          }
        }

        transaction.isProcessing = false;
        setProcessedCount(i + 1);
        setTransactions([...updatedTransactions]);

        console.log(`✅ Transação ${i + 1} processada com sucesso`);

        // Delay entre requisições para não sobrecarregar a API
        if (i < updatedTransactions.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
      } catch (error) {
        console.error(`❌ Erro no processamento da transação ${i + 1}:`, error);
        transaction.isProcessing = false;
        setTransactions([...updatedTransactions]);
      }
    }

    setIsProcessing(false);
    console.log("🎉 Processamento de todas as transações concluído!");
  };

  const formatDate = (dateString: string) => {
    try {
      if (!dateString) {
        return "Sem data";
      }

      const date = new Date(dateString);

      // Verifica se a data é válida
      if (isNaN(date.getTime())) {
        console.warn("Data inválida:", dateString);
        return "Data inválida";
      }

      return date.toLocaleDateString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        timeZone: "UTC", // Forçar UTC para evitar problemas de fuso
      });
    } catch (error) {
      console.error("Erro ao formatar data:", error);
      return "Erro na data";
    }
  };

  const formatAmount = (amount: number, currency: string) => {
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: currency || "BRL",
    }).format(amount);
  };

  if (isLoading) {
    return (
      <div className="container mx-auto p-8">
        <div className="max-w-7xl mx-auto space-y-6">
          <div className="text-center">
            <h1 className="text-4xl font-bold mb-2">
              🧪 Teste categorizador [ADMIN]
            </h1>
            <p className="text-gray-600">Carregando transações...</p>
          </div>
          <Card>
            <CardContent className="p-6">
              <div className="space-y-4">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-16 w-full" />
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="text-center">
          <h1 className="text-4xl font-bold mb-2">
            🧪 Teste categorizador [ADMIN]
          </h1>
          <p className="text-gray-600 mb-4">
            ℹ️ Transações filtradas: sameHolder=true, isBillPayment=true,
            isInvestment=true
          </p>
        </div>

        {error && (
          <Card className="border-red-200 bg-red-50">
            <CardContent className="p-4">
              <div className="text-red-700">
                <h4 className="font-semibold mb-2">❌ Erro:</h4>
                <p>{error}</p>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Controles de carregamento */}
        <Card>
          <CardHeader>
            <CardTitle>⚙️ Configurações</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-2">
                <Label
                  htmlFor="transaction-count"
                  className="text-sm font-medium"
                >
                  Quantidade de transações:
                </Label>
                <Input
                  id="transaction-count"
                  type="number"
                  min="1"
                  max="1000"
                  value={transactionCount.toString()}
                  onChange={e => {
                    const value = e.target.value;
                    if (value === "" || value === "0") {
                      setTransactionCount(1);
                    } else {
                      const numValue = parseInt(value, 10);
                      if (!isNaN(numValue) && numValue >= 1) {
                        setTransactionCount(numValue);
                      }
                    }
                  }}
                  className="w-24"
                />
              </div>
              <div className="flex items-center gap-2">
                <Label htmlFor="target-user-id" className="text-sm font-medium">
                  User ID (opcional):
                </Label>
                <Input
                  id="target-user-id"
                  type="text"
                  placeholder="user_xxx..."
                  value={targetUserId}
                  onChange={e => setTargetUserId(e.target.value)}
                  className="w-48"
                />
              </div>
              <Button
                onClick={() => loadTransactions(transactionCount)}
                disabled={isLoading || transactionCount < 1}
                className="bg-blue-600 hover:bg-blue-700"
              >
                {isLoading ? (
                  <>
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                    Carregando...
                  </>
                ) : (
                  <>📊 Carregar Transações</>
                )}
              </Button>
              {transactions.length > 0 && (
                <div className="text-sm text-gray-600">
                  {transactions.length} transações carregadas
                  {targetUserId.trim() && (
                    <span className="ml-2 text-blue-600 font-medium">
                      • User: {targetUserId}
                    </span>
                  )}
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between">
              <span>📊 Transações Recentes ({transactions.length})</span>
              <div className="flex items-center gap-4">
                {isProcessing && (
                  <Badge variant="secondary">
                    Processando: {processedCount}/{transactions.length}
                  </Badge>
                )}
                <Button
                  onClick={() => processAllCategorizations()}
                  disabled={isProcessing || transactions.length === 0}
                  className="bg-purple-600 hover:bg-purple-700"
                >
                  {isProcessing ? (
                    <>
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                      Processando...
                    </>
                  ) : (
                    <>🚀 Processar Todas</>
                  )}
                </Button>
              </div>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {transactions.length === 0 ? (
              <div className="text-center py-8">
                <p className="text-gray-500">Nenhuma transação encontrada</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-24">Data</TableHead>
                      <TableHead className="w-20">Tipo</TableHead>
                      <TableHead className="w-24">Entrada/Saída</TableHead>
                      <TableHead className="min-w-48">
                        Nome da Transação
                      </TableHead>
                      <TableHead className="w-20">Valor</TableHead>
                      <TableHead className="w-24">Código MCC</TableHead>
                      <TableHead className="min-w-96">
                        IdentifierAgent
                      </TableHead>
                      <TableHead className="min-w-48">
                        ClassifierAgent
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {transactions.map(transaction => (
                      <TableRow key={transaction.id}>
                        <TableCell className="text-sm">
                          {formatDate(transaction.transactionDateTime)}
                        </TableCell>
                        <TableCell className="text-sm">
                          <Badge
                            variant={
                              transaction.sourceType === "credit_card"
                                ? "default"
                                : "secondary"
                            }
                          >
                            {transaction.sourceType === "credit_card"
                              ? "💳 Cartão"
                              : "🏦 Conta"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-sm">
                          <Badge
                            variant={
                              transaction.creditDebitType === "CREDITO"
                                ? "default"
                                : transaction.creditDebitType === "DEBITO"
                                  ? "destructive"
                                  : "outline"
                            }
                          >
                            {transaction.creditDebitType === "CREDITO"
                              ? "📈 Entrada"
                              : transaction.creditDebitType === "DEBITO"
                                ? "📉 Saída"
                                : "❓ Indefinido"}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-medium">
                          {transaction.transactionName}
                        </TableCell>
                        <TableCell className="text-sm">
                          {formatAmount(
                            transaction.amount.amount,
                            transaction.amount.currency
                          )}
                        </TableCell>
                        <TableCell className="text-sm">
                          {transaction.payeeMCC || "-"}
                        </TableCell>
                        <TableCell>
                          {transaction.isProcessing ? (
                            <div className="flex items-center gap-2">
                              <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-blue-600"></div>
                              <span className="text-sm text-gray-500">
                                Processando...
                              </span>
                            </div>
                          ) : transaction.sourceType === "credit_card" &&
                            transaction.creditCardDebitIdentifier ? (
                            <div className="space-y-2">
                              <div className="flex items-center gap-2">
                                <Badge
                                  variant="outline"
                                  className="text-xs bg-blue-50 text-blue-700"
                                >
                                  creditCardDebitIdentifier
                                </Badge>
                              </div>
                              <div className="flex items-center gap-2">
                                <Badge
                                  variant={
                                    transaction.creditCardDebitIdentifier
                                      .knowledge_level === "known"
                                      ? "default"
                                      : transaction.creditCardDebitIdentifier
                                            .knowledge_level === "inferred"
                                        ? "secondary"
                                        : "outline"
                                  }
                                  className="text-xs"
                                >
                                  {
                                    transaction.creditCardDebitIdentifier
                                      .knowledge_level
                                  }
                                </Badge>
                                <Badge
                                  variant={
                                    transaction.creditCardDebitIdentifier
                                      .mcc_fit === "alinhado"
                                      ? "default"
                                      : transaction.creditCardDebitIdentifier
                                            .mcc_fit === "genérico"
                                        ? "secondary"
                                        : "destructive"
                                  }
                                  className="text-xs"
                                >
                                  MCC:{" "}
                                  {
                                    transaction.creditCardDebitIdentifier
                                      .mcc_fit
                                  }
                                </Badge>
                              </div>
                              <div className="text-xs font-medium">
                                {
                                  transaction.creditCardDebitIdentifier
                                    .decision_kind
                                }
                              </div>
                              <div className="text-xs text-gray-600">
                                {transaction.creditCardDebitIdentifier.summary}
                              </div>
                              <div className="text-xs text-gray-500">
                                Base:{" "}
                                {
                                  transaction.creditCardDebitIdentifier
                                    .decision_basis
                                }
                              </div>
                            </div>
                          ) : transaction.sourceType === "account" &&
                            (transaction.accountDebitIdentifierGeneric ||
                              transaction.accountDebitIdentifierPJ ||
                              transaction.accountCreditIdentifierGeneric ||
                              transaction.accountCreditIdentifierPJ) ? (
                            <div className="space-y-2">
                              {/* Exibir AccountDebitIdentifierGeneric (Generic) */}
                              {transaction.accountDebitIdentifierGeneric && (
                                <div className="space-y-2">
                                  <div className="flex items-center gap-2">
                                    <Badge
                                      variant="outline"
                                      className="text-xs bg-orange-50 text-orange-700"
                                    >
                                      accountDebitIdentifierGeneric
                                    </Badge>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <Badge
                                      variant={
                                        transaction
                                          .accountDebitIdentifierGeneric
                                          .knowledge_level === "known"
                                          ? "default"
                                          : transaction
                                                .accountDebitIdentifierGeneric
                                                .knowledge_level === "inferred"
                                            ? "secondary"
                                            : "outline"
                                      }
                                      className="text-xs"
                                    >
                                      {
                                        transaction
                                          .accountDebitIdentifierGeneric
                                          .knowledge_level
                                      }
                                    </Badge>
                                    <Badge
                                      variant={
                                        transaction
                                          .accountDebitIdentifierGeneric
                                          .amount_fit === "plausível"
                                          ? "default"
                                          : "destructive"
                                      }
                                      className="text-xs"
                                    >
                                      Valor:{" "}
                                      {
                                        transaction
                                          .accountDebitIdentifierGeneric
                                          .amount_fit
                                      }
                                    </Badge>
                                  </div>
                                  <div className="text-xs font-medium">
                                    {
                                      transaction.accountDebitIdentifierGeneric
                                        .decision_kind
                                    }
                                  </div>
                                  <div className="text-xs text-gray-600">
                                    {
                                      transaction.accountDebitIdentifierGeneric
                                        .summary
                                    }
                                  </div>
                                  <div className="text-xs text-gray-500">
                                    Base:{" "}
                                    {
                                      transaction.accountDebitIdentifierGeneric
                                        .decision_basis
                                    }
                                  </div>
                                </div>
                              )}

                              {/* Exibir AccountDebitIdentifierPJ (Com dados da empresa) */}
                              {transaction.accountDebitIdentifierPJ && (
                                <div className="space-y-2 border-l-2 border-blue-200 pl-2">
                                  <div className="flex items-center gap-2">
                                    <Badge
                                      variant="outline"
                                      className="text-xs bg-blue-50 text-blue-700"
                                    >
                                      accountDebitIdentifierPJ
                                    </Badge>
                                    <div className="text-xs text-blue-600 font-medium">
                                      🏢 Análise com dados da empresa
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <Badge
                                      variant={
                                        transaction.accountDebitIdentifierPJ
                                          .knowledge_level === "known"
                                          ? "default"
                                          : transaction.accountDebitIdentifierPJ
                                                .knowledge_level === "inferred"
                                            ? "secondary"
                                            : "outline"
                                      }
                                      className="text-xs"
                                    >
                                      {
                                        transaction.accountDebitIdentifierPJ
                                          .knowledge_level
                                      }
                                    </Badge>
                                    <Badge
                                      variant="secondary"
                                      className="text-xs"
                                    >
                                      Empresa:{" "}
                                      {(() => {
                                        const razaoSocial =
                                          transaction.accountDebitIdentifierPJ
                                            .reason_razao_social;
                                        return razaoSocial.length > 30
                                          ? razaoSocial.substring(0, 30) + "..."
                                          : razaoSocial;
                                      })()}
                                    </Badge>
                                  </div>
                                  <div className="text-xs font-medium">
                                    {
                                      transaction.accountDebitIdentifierPJ
                                        .decision_kind
                                    }
                                  </div>
                                  <div className="text-xs text-gray-600">
                                    {
                                      transaction.accountDebitIdentifierPJ
                                        .summary
                                    }
                                  </div>
                                  <div className="text-xs text-gray-500">
                                    Base:{" "}
                                    {
                                      transaction.accountDebitIdentifierPJ
                                        .decision_basis
                                    }
                                  </div>
                                </div>
                              )}

                              {/* Exibir AccountCreditIdentifier (Generic) */}
                              {transaction.accountCreditIdentifierGeneric && (
                                <div className="space-y-2">
                                  <div className="flex items-center gap-2">
                                    <Badge
                                      variant="outline"
                                      className="text-xs bg-green-50 text-green-700"
                                    >
                                      accountCreditIdentifierGeneric
                                    </Badge>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <Badge
                                      variant={
                                        transaction
                                          .accountCreditIdentifierGeneric
                                          .knowledge_level === "known"
                                          ? "default"
                                          : transaction
                                                .accountCreditIdentifierGeneric
                                                .knowledge_level === "inferred"
                                            ? "secondary"
                                            : "outline"
                                      }
                                      className="text-xs"
                                    >
                                      {
                                        transaction
                                          .accountCreditIdentifierGeneric
                                          .knowledge_level
                                      }
                                    </Badge>
                                    <Badge
                                      variant={
                                        transaction
                                          .accountCreditIdentifierGeneric
                                          .amount_fit === "plausível"
                                          ? "default"
                                          : "destructive"
                                      }
                                      className="text-xs"
                                    >
                                      Valor:{" "}
                                      {
                                        transaction
                                          .accountCreditIdentifierGeneric
                                          .amount_fit
                                      }
                                    </Badge>
                                  </div>
                                  <div className="text-xs font-medium">
                                    {
                                      transaction.accountCreditIdentifierGeneric
                                        .decision_kind
                                    }
                                  </div>
                                  <div className="text-xs text-gray-600">
                                    {
                                      transaction.accountCreditIdentifierGeneric
                                        .summary
                                    }
                                  </div>
                                  <div className="text-xs text-gray-500">
                                    Base:{" "}
                                    {
                                      transaction.accountCreditIdentifierGeneric
                                        .decision_basis
                                    }
                                  </div>
                                </div>
                              )}

                              {/* Exibir AccountCreditIdentifierPJ (Com dados da empresa) */}
                              {transaction.accountCreditIdentifierPJ && (
                                <div className="space-y-2">
                                  <div className="flex items-center gap-2">
                                    <Badge
                                      variant="outline"
                                      className="text-xs bg-green-50 text-green-700"
                                    >
                                      accountCreditIdentifierPJ
                                    </Badge>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <Badge
                                      variant={
                                        transaction.accountCreditIdentifierPJ
                                          .knowledge_level === "known"
                                          ? "default"
                                          : transaction
                                                .accountCreditIdentifierPJ
                                                .knowledge_level === "inferred"
                                            ? "secondary"
                                            : "outline"
                                      }
                                      className="text-xs"
                                    >
                                      {
                                        transaction.accountCreditIdentifierPJ
                                          .knowledge_level
                                      }
                                    </Badge>
                                    <Badge
                                      variant="secondary"
                                      className="text-xs"
                                    >
                                      Empresa:{" "}
                                      {(() => {
                                        const razaoSocial =
                                          transaction.accountCreditIdentifierPJ
                                            .reason_razao_social;
                                        return razaoSocial.length > 30
                                          ? razaoSocial.substring(0, 30) + "..."
                                          : razaoSocial;
                                      })()}
                                    </Badge>
                                  </div>
                                  <div className="text-xs font-medium">
                                    {
                                      transaction.accountCreditIdentifierPJ
                                        .decision_kind
                                    }
                                  </div>
                                  <div className="text-xs text-gray-600">
                                    {
                                      transaction.accountCreditIdentifierPJ
                                        .summary
                                    }
                                  </div>
                                  <div className="text-xs text-gray-500">
                                    Base:{" "}
                                    {
                                      transaction.accountCreditIdentifierPJ
                                        .decision_basis
                                    }
                                  </div>
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-gray-400 text-sm">
                              Não processado
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          {transaction.classificationResult ? (
                            <div className="space-y-1">
                              {transaction.classifierType && (
                                <Badge
                                  variant="outline"
                                  className="text-xs bg-purple-50 text-purple-700"
                                >
                                  {transaction.classifierType}
                                </Badge>
                              )}
                              <Badge
                                variant="default"
                                className="text-xs bg-blue-100 text-blue-800"
                              >
                                {transaction.classificationResult.categoryName}
                              </Badge>
                              <div className="text-xs text-gray-500">
                                Confiança:{" "}
                                {(
                                  transaction.classificationResult.confidence *
                                  100
                                ).toFixed(0)}
                                %
                              </div>
                              <div className="text-xs text-gray-400">
                                {transaction.classificationResult.reasons.join(
                                  ", "
                                )}
                              </div>
                            </div>
                          ) : (
                            <span className="text-gray-400 text-sm">
                              Não classificado
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
