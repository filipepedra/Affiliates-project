import {
  TransactionCategory,
  UserCategoryRule,
  CategoryRuleType,
} from "@prisma/client";

export interface SerializedTransactionCategory {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface SerializedUserCategoryRule {
  id: string;
  identifier: string;
  type: CategoryRuleType;
  category: SerializedTransactionCategory;
  createdAt: string;
  updatedAt: string;
}

export function serializeTransactionCategory(
  category: TransactionCategory
): SerializedTransactionCategory {
  return {
    id: category.id,
    name: category.name,
    description: category.description,
    isActive: category.isActive,
    createdAt: category.createdAt.toISOString(),
  };
}

export function serializeUserCategoryRule(
  rule: UserCategoryRule & { category: TransactionCategory }
): SerializedUserCategoryRule {
  return {
    id: rule.id,
    identifier: rule.identifier,
    type: rule.type,
    category: serializeTransactionCategory(rule.category),
    createdAt: rule.createdAt.toISOString(),
    updatedAt: rule.updatedAt.toISOString(),
  };
}
