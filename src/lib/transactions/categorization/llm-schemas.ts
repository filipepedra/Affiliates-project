import { z } from "zod";

const knowledgeLevelSchema = z.enum([
  "known",
  "inferred",
  "hypothesis",
  "unknown",
]);

const creditCardDebitIdentifierSchema = z.object({
  knowledge_level: knowledgeLevelSchema,
  reason_name: z.string(),
  reason_mcc: z.string(),
  reason_time: z.string(),
  reason_amount: z.string(),
  mcc_status: z.enum(["presente", "ausente"]),
  mcc_fit: z.enum(["alinhado", "genérico", "não_relacionado"]),
  summary: z.string(),
  decision_kind: z.string(),
  decision_basis: z.enum(["nome", "mcc"]),
});

const accountDebitIdentifierGenericSchema = z.object({
  knowledge_level: knowledgeLevelSchema,
  reason_description: z.string(),
  reason_amount: z.string(),
  reason_time: z.string(),
  reason_credit_debit: z.string(),
  amount_status: z.enum(["positivo", "negativo", "zero"]),
  amount_fit: z.enum(["plausível", "suspeito"]),
  credit_debit_consistency: z.enum(["consistente", "inconsistente"]),
  summary: z.string(),
  decision_kind: z.string(),
  decision_basis: z.enum(["descrição", "valor", "contexto"]),
});

const accountDebitIdentifierPJSchema = z.object({
  knowledge_level: knowledgeLevelSchema,
  reason_description: z.string(),
  reason_amount: z.string(),
  reason_time: z.string(),
  reason_credit_debit: z.string(),
  reason_razao_social: z.string(),
  reason_nome_fantasia: z.string(),
  reason_cnae: z.string(),
  amount_status: z.enum(["positivo", "negativo", "zero"]),
  summary: z.string(),
  decision_kind: z.string(),
  decision_basis: z.enum(["descrição", "valor", "contexto", "empresa"]),
});

const accountCreditIdentifierGenericSchema = z.object({
  knowledge_level: knowledgeLevelSchema,
  reason_description: z.string(),
  reason_amount: z.string(),
  reason_time: z.string(),
  reason_credit_debit: z.string(),
  amount_status: z.enum(["positivo", "negativo", "zero"]),
  amount_fit: z.enum(["plausível", "suspeito"]),
  credit_debit_consistency: z.enum(["consistente", "inconsistente"]),
  summary: z.string(),
  decision_kind: z.string(),
  decision_basis: z.enum(["descrição", "valor", "contexto"]),
});

const accountCreditIdentifierPJSchema = z.object({
  knowledge_level: knowledgeLevelSchema,
  reason_description: z.string(),
  reason_amount: z.string(),
  reason_time: z.string(),
  reason_credit_debit: z.string(),
  reason_razao_social: z.string(),
  reason_nome_fantasia: z.string(),
  reason_cnae: z.string(),
  amount_status: z.enum(["positivo", "negativo", "zero"]),
  amount_fit: z.enum(["plausível", "suspeito"]),
  credit_debit_consistency: z.enum(["consistente", "inconsistente"]),
  summary: z.string(),
  decision_kind: z.string(),
  decision_basis: z.enum(["descrição", "valor", "contexto", "empresa"]),
});

const classificationResultSchema = z.object({
  categoryName: z.string(),
  confidence: z.number().min(0).max(1),
  reasons: z.array(z.string()),
});

export const categorizationSchemas = {
  creditCardDebitIdentifier: creditCardDebitIdentifierSchema,
  accountDebitIdentifierGeneric: accountDebitIdentifierGenericSchema,
  accountDebitIdentifierPJ: accountDebitIdentifierPJSchema,
  accountCreditIdentifierGeneric: accountCreditIdentifierGenericSchema,
  accountCreditIdentifierPJ: accountCreditIdentifierPJSchema,
  classificationResult: classificationResultSchema,
};

export type CategorizationSchemaName = keyof typeof categorizationSchemas;
