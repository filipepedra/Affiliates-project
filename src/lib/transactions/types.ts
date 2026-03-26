import { SerializedTransaction } from "../serializers/transaction";

export type GroupedTransactions = {
  [key: string]: SerializedTransaction[];
  total: SerializedTransaction[];
};

export type Budget = {
  category: string;
  amount: number;
  period: "monthly" | "quarterly" | "yearly";
};

export type TransactionWithBalance = SerializedTransaction & {
  runningBalance: number;
};

export type Frequency = "daily" | "weekly" | "monthly" | "quarterly";

export type ChangeDirection = "increase" | "decrease" | "stable";

export type BudgetStatus = "over" | "warning" | "good";

export type TransactionSummary = {
  total: number;
  credits: number;
  debits: number;
  transactionCount: number;
};

// Categorization types
export interface CreditCardDebitIdentifier {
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

export interface AccountDebitIdentifierGeneric {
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

export interface AccountDebitIdentifierPJ {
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

export interface AccountCreditIdentifierGeneric {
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

export interface AccountCreditIdentifierPJ {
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

export interface EmpresaData {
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

export interface ClassificationResult {
  categoryName: string;
  confidence: number;
  reasons: string[];
}

export type CategorizationOutcome =
  | { status: "ok"; result: ClassificationResult }
  | { status: "no_result"; reason: string }
  | { status: "error"; error: Error; reason: string };
