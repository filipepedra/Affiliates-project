import { TransactionCategory } from "@prisma/client";

export interface SerializedTransactionCategory {
  id: string;
  transactionName: string;
  category: string;
  creditDebitType: string;
  sourceType: string;
  partieCnpjCpf: string;
  createdAt: string;
  updatedAt: string;
}

export function serializeTransactionCategory(
  category: TransactionCategory
): SerializedTransactionCategory {
  return {
    id: category.id,
    transactionName: category.transactionName,
    category: category.category,
    creditDebitType: category.creditDebitType,
    sourceType: category.sourceType,
    partieCnpjCpf: category.partieCnpjCpf,
    createdAt: category.createdAt.toISOString(),
    updatedAt: category.updatedAt.toISOString(),
  };
}
