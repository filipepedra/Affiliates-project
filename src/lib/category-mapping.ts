/**
 * TODO: REMOVER após migração do banco - normalização temporária de nomes
 *
 * Este arquivo contém mapeamento temporário para normalizar nomes de categorias
 * do banco de dados para os nomes de exibição no frontend.
 *
 * Após a migração do banco, este arquivo deve ser removido e os nomes
 * devem ser consistentes entre banco e frontend.
 */

// Mapeamento de nomes do banco para nomes de exibição
export const CATEGORY_NAME_MAPPING: Record<string, string> = {
  // Mapeamentos temporários - nomes antigos no banco → nomes novos no frontend
  "Outras entradas": "Outros",
  "Outros gastos": "Outros",
  "Cashback e rewards": "Cashback e pontos",
  "Cashback ou programa de pontos": "Cashback e pontos",
  "Transferências recebidas": "Transferências",
  "Transferências não categorizadas": "Transferências",
  "Estorno ou reembolso": "Estornos e reembolsos",

  // Adicionar outras inconsistências conforme necessário
};

/**
 * Normaliza o nome de uma categoria do banco para o nome de exibição
 * @param dbName Nome da categoria no banco de dados
 * @returns Nome normalizado para exibição
 */
export function normalizeCategoryName(dbName: string): string {
  if (!dbName) return "";

  // Se existe mapeamento específico, usar ele
  if (CATEGORY_NAME_MAPPING[dbName]) {
    return CATEGORY_NAME_MAPPING[dbName];
  }

  // Caso contrário, retornar o nome original
  return dbName;
}

/**
 * Normaliza uma lista de categorias
 * @param categories Lista de categorias do banco
 * @returns Lista com nomes normalizados
 */
export function normalizeCategoryList(categories: string[]): string[] {
  return categories.map(normalizeCategoryName);
}

/**
 * Converte nome de exibição para nome do banco (reverso da normalização)
 * @param displayName Nome normalizado de exibição
 * @returns Nome da categoria no banco de dados
 */
export function denormalizeCategoryName(displayName: string): string {
  if (!displayName) return "";

  // Procurar o nome original no mapeamento
  const dbName = Object.entries(CATEGORY_NAME_MAPPING).find(
    ([_, normalized]) => normalized === displayName
  )?.[0];

  // Se encontrou mapeamento reverso, retornar; senão, retornar o nome original
  return dbName || displayName;
}
