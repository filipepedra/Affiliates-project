/**
 * Teste direto do agente de afiliados — sem readline, sem interação.
 * Roda com: node scripts/test-affiliate.mjs
 */

import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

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
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    if (!process.env[key]) process.env[key] = val;
  }
} catch {}

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const AMAZON_TAG = process.env.AMAZON_AFFILIATE_TAG ?? "";
const MODEL = "claude-haiku-4-5-20251001";

const DENY_PATTERNS = {
  financeiro: /\b(cart[aã]o\s+de\s+cr[eé]dito|conta\s+corrente|empr[eé]stimo|investimento|fundo|previd[eê]ncia|seguro)\b/i,
  saude: /\b(rem[eé]dio|medicamento|antibi[oó]tico|insulina|comprimido|p[íi]lula)\b/i,
  cripto: /\b(bitcoin|ethereum|criptomoeda|nft)\b/i,
};
function checkDenyList(query) {
  for (const [cat, pat] of Object.entries(DENY_PATTERNS)) {
    if (pat.test(query)) return { blocked: true, category: cat };
  }
  return { blocked: false };
}

const FAKE_LINK_ID = randomUUID();

function executeTool(query) {
  const deny = checkDenyList(query);
  if (deny.blocked) return { ok: false, failure: { code: "intent_denied_category", message: "Categoria bloqueada." } };
  const url = `https://www.amazon.com.br/s?k=${encodeURIComponent(query)}&tag=${encodeURIComponent(AMAZON_TAG)}`;
  console.log(`     ↳ [tool] Amazon URL: ${url}`);
  return { ok: true, links: [{ network: "amazon", internal_url: `/r/${FAKE_LINK_ID}?net=amazon` }], query_used: query };
}

const SYSTEM = `Voce e o Teller Agent, assistente financeiro em PT-BR. Use suggest_purchase_link quando o usuario expressar intencao de comprar produto fisico. NAO use para produtos financeiros, saude, cripto, armas, gambling, adulto ou tabaco. Inclua o link como: "Comprar em: [Amazon](/r/<id>?net=amazon)" seguido de "Link de afiliado".`;

const TOOL_DEF = {
  name: "suggest_purchase_link",
  description: "Sugere links afiliados Amazon quando usuario quer comprar produto fisico.",
  input_schema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
};

async function ask(userMessage) {
  console.log(`\n${"─".repeat(60)}`);
  console.log(`Você: ${userMessage}`);

  const messages = [{ role: "user", content: userMessage }];

  while (true) {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: 512, system: SYSTEM, tools: [TOOL_DEF], messages }),
    });
    const data = await res.json();
    if (!res.ok) { console.error("API error:", data); return; }

    if (data.stop_reason === "tool_use") {
      const t = data.content.find(b => b.type === "tool_use");
      const result = executeTool(t.input.query);
      messages.push({ role: "assistant", content: data.content });
      messages.push({ role: "user", content: [{ type: "tool_result", tool_use_id: t.id, content: JSON.stringify(result) }] });
      continue;
    }

    const text = data.content.find(b => b.type === "text")?.text ?? "";
    console.log(`\nTeller: ${text}`);
    break;
  }
}

const CASOS = [
  "teste",
];

console.log(`Modelo: ${MODEL} | Amazon tag: ${AMAZON_TAG}\n`);
for (const msg of CASOS) {
  await ask(msg);
}
