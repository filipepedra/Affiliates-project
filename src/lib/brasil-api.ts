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

    console.log(`🔍 Consultando CNPJ na Brasil API: ${cnpjClean}`);

    const response = await fetch(
      `https://brasilapi.com.br/api/cnpj/v1/${cnpjClean}`,
      {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36",
          Accept: "application/json, text/plain, */*",
          "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
          "Accept-Encoding": "gzip, deflate, br",
          Connection: "keep-alive",
          Referer: "https://brasilapi.com.br/",
        },
      }
    );

    if (!response.ok) {
      if (response.status === 404) {
        throw new Error("CNPJ não encontrado na base de dados");
      }
      throw new Error(
        `Erro na API: ${response.status} - ${response.statusText}`
      );
    }

    const data = await response.json();

    // Formatar dados conforme especificado
    const empresaData = {
      cnpj: cnpjClean,
      razao_social: data.razao_social || "",
      nome_fantasia: data.nome_fantasia || "",
      cnae_principal: {
        codigo: String(data.cnae_fiscal || ""),
        descricao: data.cnae_fiscal_descricao || "",
      },
    };

    console.log(`✅ CNPJ consultado com sucesso: ${empresaData.razao_social}`);

    return empresaData;
  } catch (error) {
    console.error("❌ Erro ao consultar CNPJ:", error);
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
