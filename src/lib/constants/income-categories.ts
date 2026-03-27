import { UNCATEGORIZED_DISPLAY_LABEL } from "@/lib/constants/category-labels";

export const INCOME_CATEGORIES = [
  "Salário e renda",
  "Rendimentos",
  "Transferências",
  "Cashback e pontos",
  "Estornos e reembolsos",
  UNCATEGORIZED_DISPLAY_LABEL,
] as const;

export type IncomeCategory = (typeof INCOME_CATEGORIES)[number];

export const SALARY_CATEGORIES: IncomeCategory[] = ["Salário e renda"];

export const isValidIncomeCategory = (
  category: string
): category is IncomeCategory => {
  return INCOME_CATEGORIES.includes(category as IncomeCategory);
};

export const getIncomeCategoriesAsStringArray = (): string[] => {
  return [...INCOME_CATEGORIES];
};
