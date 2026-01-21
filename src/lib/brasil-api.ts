import type { EmpresaData } from "@/lib/transactions/types";

const DEFAULT_CNPJ_CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const MAX_CNPJ_CACHE_ENTRIES = 1000;

type CnpjCacheEntry = {
  value: EmpresaData;
  expiresAt: number;
};

const cnpjCache = new Map<string, CnpjCacheEntry>();
const cnpjInFlight = new Map<string, Promise<EmpresaData>>();

function getCnpjCacheTtlMs(): number {
  const envTtl = Number.parseInt(process.env.CNPJ_CACHE_TTL_MS ?? "", 10);
  if (Number.isFinite(envTtl) && envTtl > 0) {
    return envTtl;
  }
  return DEFAULT_CNPJ_CACHE_TTL_MS;
}

function getCachedCnpj(cnpj: string): EmpresaData | null {
  const cached = cnpjCache.get(cnpj);
  if (!cached) return null;
  if (Date.now() > cached.expiresAt) {
    cnpjCache.delete(cnpj);
    return null;
  }
  return cached.value;
}

function setCachedCnpj(cnpj: string, value: EmpresaData) {
  if (cnpjCache.size >= MAX_CNPJ_CACHE_ENTRIES) {
    const oldestKey = cnpjCache.keys().next().value;
    if (oldestKey) {
      cnpjCache.delete(oldestKey);
    }
  }
  cnpjCache.set(cnpj, {
    value,
    expiresAt: Date.now() + getCnpjCacheTtlMs(),
  });
}

export function clearCnpjCache(): void {
  cnpjCache.clear();
  cnpjInFlight.clear();
}

/**
 * Função para consultar dados de CNPJ na Brasil API
 * @param cnpj - CNPJ com ou sem formatação
 * @returns Dados da empresa no formato especificado
 */
export async function consultarCNPJ(cnpj: string) {
  try {
    // Remove formatação do CNPJ (mantém apenas números)
    const cnpjClean = cnpj.replace(/[^\d]/g, "");

    // Valida se tem 14 dígitos
    if (cnpjClean.length !== 14) {
      throw new Error("CNPJ deve ter 14 dígitos");
    }

    const cached = getCachedCnpj(cnpjClean);
    if (cached) {
      return cached;
    }

    const inFlight = cnpjInFlight.get(cnpjClean);
    if (inFlight) {
      return await inFlight;
    }

    console.log(`🔍 Consultando CNPJ na Brasil API: ${cnpjClean}`);

    // Configurar timeout de 10 segundos
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);

    const fetchPromise = (async () => {
      try {
        const response = await fetch(
          `https://brasilapi.com.br/api/cnpj/v1/${cnpjClean}`,
          {
            signal: controller.signal,
            headers: {
              Accept: "application/json",
              "User-Agent": "OpenBank/1.0",
            },
          }
        );

        clearTimeout(timeoutId);

        if (!response.ok) {
          if (response.status === 404) {
            throw new Error("CNPJ não encontrado na base de dados");
          }
          if (response.status === 429) {
            throw new Error("Muitas requisições. Tente novamente mais tarde.");
          }
          throw new Error(
            `Erro na API: ${response.status} - ${response.statusText}`
          );
        }

        const data = await response.json();

        // Formatar dados conforme especificado
        const empresaData: EmpresaData = {
          cnpj: cnpjClean,
          razao_social: data.razao_social || "",
          nome_fantasia: data.nome_fantasia || "",
          cnae_principal: {
            codigo: String(data.cnae_fiscal || ""),
            descricao: data.cnae_fiscal_descricao || "",
          },
        };

        setCachedCnpj(cnpjClean, empresaData);

        console.log(
          `✅ CNPJ fetched successfully: ${empresaData.razao_social}`
        );

        return empresaData;
      } catch (fetchError) {
        clearTimeout(timeoutId);

        // Tratar erros específicos
        if (fetchError instanceof Error) {
          if (fetchError.name === "AbortError") {
            throw new Error(
              "Timeout: A requisição demorou mais de 10 segundos"
            );
          }
          if (fetchError.message.includes("fetch failed")) {
            throw new Error(
              "Erro de conexão com a Brasil API. Verifique sua internet."
            );
          }
        }

        throw fetchError;
      }
    })();

    cnpjInFlight.set(cnpjClean, fetchPromise);

    try {
      return await fetchPromise;
    } finally {
      cnpjInFlight.delete(cnpjClean);
    }
  } catch (error) {
    console.error("❌ Error fetching CNPJ:", error);
    throw error;
  }
}

/**
 * Função auxiliar para validar CNPJ
 * @param cnpj - CNPJ para validar
 * @returns true se válido, false caso contrário
 */
export function validarCNPJ(cnpj: string): boolean {
  const cnpjClean = cnpj.replace(/[^\d]/g, "");

  if (cnpjClean.length !== 14) return false;

  // Verifica se todos os dígitos são iguais
  if (/^(\d)\1+$/.test(cnpjClean)) return false;

  // Algoritmo de validação do CNPJ
  let soma = 0;
  let peso = 2;

  // Calcula primeiro dígito verificador
  for (let i = 11; i >= 0; i--) {
    soma += parseInt(cnpjClean[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }

  const resto = soma % 11;
  const digito1 = resto < 2 ? 0 : 11 - resto;

  if (parseInt(cnpjClean[12]) !== digito1) return false;

  // Calcula segundo dígito verificador
  soma = 0;
  peso = 2;

  for (let i = 12; i >= 0; i--) {
    soma += parseInt(cnpjClean[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }

  const resto2 = soma % 11;
  const digito2 = resto2 < 2 ? 0 : 11 - resto2;

  return parseInt(cnpjClean[13]) === digito2;
}
