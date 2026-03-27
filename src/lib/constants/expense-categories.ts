/**
 * Categorias de gastos centralizadas para o sistema Teller
 *
 * Este arquivo é a fonte única de verdade para todas as categorias de gastos.
 * Qualquer mudança aqui será refletida automaticamente em todo o sistema.
 */

import { UNCATEGORIZED_DISPLAY_LABEL } from "@/lib/constants/category-labels";

export const EXPENSE_CATEGORIES = [
  "Moradia",
  "Serviços financeiros",
  "Restaurantes e bares",
  "Mercado",
  "Delivery de comida",
  "Compras",
  "Cuidados pessoais",
  "Presentes e doações",
  "Educação",
  "Lazer e cultura",
  "Pets",
  "Saúde",
  "Transporte",
  "Assinaturas",
  "Transferências",
  "Viagens",
  "Saques",
  "Taxas e tributos",
  UNCATEGORIZED_DISPLAY_LABEL,
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

/**
 * Mapa de cores para cada categoria
 * Usado consistentemente em toda a interface
 *
 * @deprecated Prefer `getCategoryColors` from `@/lib/categories/category-style`.
 */
export const EXPENSE_CATEGORY_COLORS: Record<ExpenseCategory, string> = {
  Moradia: "bg-amber-100 text-amber-800 border-amber-200",
  "Serviços financeiros": "bg-cyan-100 text-cyan-800 border-cyan-200",
  "Restaurantes e bares": "bg-orange-100 text-orange-800 border-orange-200",
  Mercado: "bg-green-100 text-green-800 border-green-200",
  "Delivery de comida": "bg-red-100 text-red-800 border-red-200",
  Compras: "bg-purple-100 text-purple-800 border-purple-200",
  "Cuidados pessoais": "bg-indigo-100 text-indigo-800 border-indigo-200",
  "Presentes e doações": "bg-pink-100 text-pink-800 border-pink-200",
  Educação: "bg-blue-100 text-blue-800 border-blue-200",
  "Lazer e cultura": "bg-violet-100 text-violet-800 border-violet-200",
  Pets: "bg-yellow-100 text-yellow-800 border-yellow-200",
  Saúde: "bg-rose-100 text-rose-800 border-rose-200",
  Transporte: "bg-sky-100 text-sky-800 border-sky-200",
  Assinaturas: "bg-emerald-100 text-emerald-800 border-emerald-200",
  Transferências: "bg-gray-100 text-gray-800 border-gray-200",
  Viagens: "bg-teal-100 text-teal-800 border-teal-200",
  Saques: "bg-lime-100 text-lime-800 border-lime-200",
  "Taxas e tributos": "bg-zinc-100 text-zinc-800 border-zinc-200",
  [UNCATEGORIZED_DISPLAY_LABEL]: "bg-gray-100 text-gray-800 border-gray-200",
};

/**
 * Cores simplificadas para admin interface (sem border)
 *
 * @deprecated Prefer `getCategoryColors` from `@/lib/categories/category-style`.
 */
export const EXPENSE_CATEGORY_COLORS_SIMPLE: Record<ExpenseCategory, string> = {
  Moradia: "bg-amber-100 text-amber-800",
  "Serviços financeiros": "bg-cyan-100 text-cyan-800",
  "Restaurantes e bares": "bg-orange-100 text-orange-800",
  Mercado: "bg-green-100 text-green-800",
  "Delivery de comida": "bg-red-100 text-red-800",
  Compras: "bg-purple-100 text-purple-800",
  "Cuidados pessoais": "bg-indigo-100 text-indigo-800",
  "Presentes e doações": "bg-pink-100 text-pink-800",
  Educação: "bg-blue-100 text-blue-800",
  "Lazer e cultura": "bg-violet-100 text-violet-800",
  Pets: "bg-yellow-100 text-yellow-800",
  Saúde: "bg-rose-100 text-rose-800",
  Transporte: "bg-sky-100 text-sky-800",
  Assinaturas: "bg-emerald-100 text-emerald-800",
  Transferências: "bg-gray-100 text-gray-800",
  Viagens: "bg-teal-100 text-teal-800",
  Saques: "bg-lime-100 text-lime-800",
  "Taxas e tributos": "bg-zinc-100 text-zinc-800",
  [UNCATEGORIZED_DISPLAY_LABEL]: "bg-gray-100 text-gray-800",
};

/**
 * Função helper para obter cor de uma categoria
 *
 * @deprecated Prefer `getCategoryColors` from `@/lib/categories/category-style`.
 */
export const getCategoryColor = (
  category: string,
  withBorder: boolean = true
): string => {
  const colors = withBorder
    ? EXPENSE_CATEGORY_COLORS
    : EXPENSE_CATEGORY_COLORS_SIMPLE;
  return (
    colors[category as ExpenseCategory] || colors[UNCATEGORIZED_DISPLAY_LABEL]
  );
};

/**
 * Função helper para validar se uma categoria é válida
 */
export const isValidExpenseCategory = (
  category: string
): category is ExpenseCategory => {
  return EXPENSE_CATEGORIES.includes(category as ExpenseCategory);
};

/**
 * Função helper para obter lista de categorias como string array
 * Útil para prompts e interfaces que precisam de array simples
 */
export const getExpenseCategoriesAsStringArray = (): string[] => {
  return [...EXPENSE_CATEGORIES];
};

/**
 * Função helper para formatar categorias para prompts
 */
export const formatCategoriesForPrompt = (): string => {
  return EXPENSE_CATEGORIES.map(cat => `- ${cat}`).join("\n");
};

// Backward compatibility - manter os nomes antigos como alias
export const MCC_CATEGORIES = EXPENSE_CATEGORIES;
export type MCCCategory = ExpenseCategory;
export const isValidMCCCategory = isValidExpenseCategory;
