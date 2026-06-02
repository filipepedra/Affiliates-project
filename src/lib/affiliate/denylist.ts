export type DenyCategory =
  | "financeiro"
  | "saude"
  | "cripto"
  | "armas"
  | "gambling"
  | "adulto"
  | "tabaco";

const DENY_PATTERNS: Record<DenyCategory, RegExp> = {
  financeiro:
    /\b(cart[aã]o\s+de\s+cr[eé]dito|conta\s+corrente|empr[eé]stimo|consign(ado|amento)|financiamento|investimento|fundo\s+(de\s+investimento|imobili[aá]rio)|tesouro\s+direto|cdb|lci|lca|previd[eê]ncia|seguro\s+(de\s+vida|auto|residencial|sa[uú]de))\b/i,
  saude:
    /\b(rem[eé]dio|medicamento|f[aá]rmaco|antibi[oó]tico|insulina|comprimido\s+(de|para)|p[íi]lula\s+(do|de)|antidepressivo|ansiol[íi]tico|ritalina|tarja\s+preta)\b/i,
  cripto:
    /\b(bitcoin|ethereum|criptomoeda|cripto[a-z]*ativo|nft|altcoin|stablecoin|defi|web3|token\s+(cripto|digital))\b/i,
  armas:
    /\b(arma\s+de\s+fogo|pistola|rev[oó]lver|fuzil|espingarda|carabina|muni[cç][aã]o|cart[uú]cho\s+calibre|silenciador)\b/i,
  gambling:
    /\b(aposta\s+(esportiva|online)|cassino|casino|bet(?:s|tings?|way|fair|nacional)?|sportingbet|blaze|stake|jogo\s+do\s+tigre|tigrinho|jogos\s+de\s+azar|loteria|mega[\-\s]?sena|raspadinha)\b/i,
  adulto:
    /\b(pornografia|porn[oô]|conte[uú]do\s+adulto|sex\s+shop|brinquedo\s+er[oó]tico|lingerie\s+sensual|filme\s+er[oó]tico|escort)\b/i,
  tabaco:
    /\b(cigarro|charuto|narguil[eé]|fumo\s+(de\s+rolo|para\s+cachimbo|para\s+narguil[eé])|tabaco|vape|pod\s+system|cigarro\s+eletr[oô]nico)\b/i,
};

export interface DenyListCheckResult {
  blocked: boolean;
  category?: DenyCategory;
}

export function checkDenyList(query: string): DenyListCheckResult {
  for (const [category, pattern] of Object.entries(DENY_PATTERNS) as [
    DenyCategory,
    RegExp,
  ][]) {
    if (pattern.test(query)) {
      return { blocked: true, category };
    }
  }

  return { blocked: false };
}
