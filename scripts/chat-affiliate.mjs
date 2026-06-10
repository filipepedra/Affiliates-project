/**
 * Chat leve para testar a dinâmica do agente de afiliados.
 * Roda com: node scripts/chat-affiliate.mjs
 *
 * Não sobe Next.js, Mastra, Clerk nem banco.
 * Usa a Anthropic API diretamente + lógica real de denylist e Amazon.
 */

import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// ── Carrega .env.local ──────────────────────────────────────────────────────
const __dir = dirname(fileURLToPath(import.meta.url));
const envPath = resolve(__dir, "../.env.local");
try {
  const lines = readFileSync(envPath, "utf8").split("\n");
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
} catch {
  console.warn("[chat-affiliate] .env.local não encontrado — usando process.env");
}

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const AMAZON_TAG = process.env.AMAZON_AFFILIATE_TAG ?? "";
const MODEL = "claude-haiku-4-5-20251001"; // modelo leve para testes

if (!ANTHROPIC_API_KEY) {
  console.error("ANTHROPIC_API_KEY não definida.");
  process.exit(1);
}

if (!AMAZON_TAG) {
  console.warn("[chat-affiliate] AMAZON_AFFILIATE_TAG não definida — links Amazon não serão gerados.");
}

// ── Denylist (espelho da lógica real) ──────────────────────────────────────
const DENY_PATTERNS = {
  financeiro: /\b(cart[aã]o\s+de\s+cr[eé]dito|conta\s+corrente|empr[eé]stimo|consign(ado|amento)|financiamento|investimento|fundo\s+(de\s+investimento|imobili[aá]rio)|tesouro\s+direto|cdb|lci|lca|previd[eê]ncia|seguro\s+(de\s+vida|auto|residencial|sa[uú]de))\b/i,
  saude: /\b(rem[eé]dio|medicamento|f[aá]rmaco|antibi[oó]tico|insulina|comprimido\s+(de|para)|p[íi]lula\s+(do|de)|antidepressivo|ansiol[íi]tico|ritalina|tarja\s+preta)\b/i,
  cripto: /\b(bitcoin|ethereum|criptomoeda|cripto[a-z]*ativo|nft|altcoin|stablecoin|defi|web3|token\s+(cripto|digital))\b/i,
  armas: /\b(arma\s+de\s+fogo|pistola|rev[oó]lver|fuzil|espingarda|carabina|muni[cç][aã]o|cart[uú]cho\s+calibre|silenciador)\b/i,
  gambling: /\b(aposta\s+(esportiva|online)|cassino|casino|bet(?:s|tings?|way|fair|nacional)?|sportingbet|blaze|stake|jogo\s+do\s+tigre|tigrinho|jogos\s+de\s+azar|loteria|mega[\-\s]?sena|raspadinha)\b/i,
  adulto: /\b(pornografia|porn[oô]|conte[uú]do\s+adulto|sex\s+shop|brinquedo\s+er[oó]tico|lingerie\s+sensual|filme\s+er[oó]tico|escort)\b/i,
  tabaco: /\b(cigarro|charuto|narguil[eé]|fumo\s+(de\s+rolo|para\s+cachimbo|para\s+narguil[eé])|tabaco|vape|pod\s+system|cigarro\s+eletr[oô]nico)\b/i,
};

function checkDenyList(query) {
  for (const [category, pattern] of Object.entries(DENY_PATTERNS)) {
    if (pattern.test(query)) return { blocked: true, category };
  }
  return { blocked: false };
}

// ── Tool: suggest_purchase_link ────────────────────────────────────────────
function buildAmazonUrl(query) {
  return `https://www.amazon.com.br/s?k=${encodeURIComponent(query)}&tag=${encodeURIComponent(AMAZON_TAG)}`;
}

const FAKE_LINK_ID = randomUUID(); // simula persistência sem banco

function executeSuggestPurchaseLink(query) {
  const deny = checkDenyList(query);
  if (deny.blocked) {
    return { ok: false, failure: { code: "intent_denied_category", message: "Essa categoria não pode ser sugerida via link afiliado pela Teller." } };
  }
  if (!AMAZON_TAG) {
    return { ok: false, failure: { code: "config_missing", message: "A integração de afiliados ainda não está configurada." } };
  }
  // Mostra a URL real no console para facilitar inspeção
  const amazonUrl = buildAmazonUrl(query);
  console.log(`\n  [tool] Amazon URL: ${amazonUrl}\n`);
  return {
    ok: true,
    links: [{ network: "amazon", internal_url: `/r/${FAKE_LINK_ID}?net=amazon` }],
    query_used: query,
  };
}

// ── System prompt (afiliados) ──────────────────────────────────────────────
const SYSTEM_PROMPT = `Voce e o Teller Agent, um assistente financeiro para responder em portugues do Brasil.

Regras obrigatorias:
- Responda sempre em PT-BR.
- Use sempre a marca/persona no feminino: "a Teller".

Sugestao de compra via afiliados:
- Use suggest_purchase_link quando o usuario expressar intencao clara de comprar um produto fisico.
- NAO use suggest_purchase_link para produtos financeiros, saude/medicamentos, criptoativos, armas, gambling, conteudo adulto ou tabaco.
- Ao invocar a tool, descreva a sugestao em termos de BUSCA, nao de produto especifico: diga "achei opcoes pra X" ou "buscas pra X na Amazon", e NUNCA cite marca, modelo, preco, desconto ou disponibilidade.
- Se o usuario pedir preco, modelo recomendado, melhor oferta ou estoque, recuse claramente.
- Use os internal_url devolvidos pela tool exatamente como vieram (formato /r/<link_id>?net=...).
- No bloco apresentado ao usuario, inclua o link da Amazon que veio na resposta da tool. Formato: "Comprar em: [Amazon](/r/<link_id>?net=amazon)" seguido em linha proxima por "Link de afiliado".
- Se a resposta da tool tiver ok:false, NAO mostre bloco de links. Responda normalmente sem expor detalhes tecnicos.
- Gere no maximo um bloco de sugestao de compra por resposta.`;

const TOOL_DEFINITION = {
  name: "suggest_purchase_link",
  description: "Sugere links de compra afiliados (Amazon Brasil) quando o usuario expressa intencao clara de comprar um produto fisico.",
  input_schema: {
    type: "object",
    properties: {
      query: { type: "string", description: "Termo de busca do produto (ex: 'liquidificador', 'notebook gamer')" },
    },
    required: ["query"],
  },
};

// ── Chat loop ──────────────────────────────────────────────────────────────
const history = [];

async function chat(userMessage) {
  history.push({ role: "user", content: userMessage });

  let messages = [...history];

  // Loop de tool use
  while (true) {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 1024,
        system: SYSTEM_PROMPT,
        tools: [TOOL_DEFINITION],
        messages,
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      console.error("[API error]", data);
      return;
    }

    // Se o modelo quer usar uma tool
    if (data.stop_reason === "tool_use") {
      const toolUse = data.content.find(b => b.type === "tool_use");
      const toolResult = executeSuggestPurchaseLink(toolUse.input.query);

      messages.push({ role: "assistant", content: data.content });
      messages.push({
        role: "user",
        content: [{ type: "tool_result", tool_use_id: toolUse.id, content: JSON.stringify(toolResult) }],
      });
      continue;
    }

    // Resposta final
    const text = data.content.find(b => b.type === "text")?.text ?? "";
    history.push({ role: "assistant", content: text });
    console.log(`\nTeller: ${text}\n`);
    break;
  }
}

// ── Main ───────────────────────────────────────────────────────────────────
console.log(`\nChat de afiliados — modelo: ${MODEL}`);
console.log(`Amazon tag: ${AMAZON_TAG || "(não configurada)"}`);
console.log('Digite sua mensagem. "sair" para encerrar.\n');

const rl = createInterface({ input: process.stdin, output: process.stdout });

function prompt() {
  if (!process.stdin.readable) return;
  rl.question("Você: ", async (input) => {
    const msg = input.trim();
    if (!msg) return prompt();
    if (msg.toLowerCase() === "sair") { rl.close(); return; }
    await chat(msg);
    prompt();
  });
}

rl.on("close", () => process.exit(0));

prompt();
