import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const __dir = dirname(fileURLToPath(import.meta.url));
try {
  const lines = readFileSync(resolve(__dir, "../.env.local"), "utf8").split("\n");
  for (const line of lines) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq === -1) continue;
    const key = t.slice(0, eq).trim();
    let val = t.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    if (!process.env[key]) process.env[key] = val;
  }
} catch {}

const KEY = process.env.ANTHROPIC_API_KEY;
const AMAZON_TAG = process.env.AMAZON_AFFILIATE_TAG ?? "";
const MODEL = "claude-haiku-4-5-20251001";
const PORT = 3333;

const DENY_PATTERNS = {
  financeiro: /\b(cart[aã]o\s+de\s+cr[eé]dito|conta\s+corrente|empr[eé]stimo|investimento|fundo|previd[eê]ncia|seguro)\b/i,
  saude: /\b(rem[eé]dio|medicamento|f[aá]rmaco|antibi[oó]tico|insulina|comprimido|p[íi]lula|antidepressivo)\b/i,
  cripto: /\b(bitcoin|ethereum|criptomoeda|nft)\b/i,
  armas: /\b(arma\s+de\s+fogo|pistola|rev[oó]lver|fuzil)\b/i,
  gambling: /\b(aposta|cassino|bet|blaze|stake|jogo\s+do\s+tigre)\b/i,
  adulto: /\b(pornografia|sex\s+shop|conte[uú]do\s+adulto)\b/i,
  tabaco: /\b(cigarro|charuto|tabaco|vape)\b/i,
};
function checkDeny(q) {
  for (const [c, p] of Object.entries(DENY_PATTERNS)) if (p.test(q)) return { blocked: true, category: c };
  return { blocked: false };
}

function executeTool(query) {
  if (checkDeny(query).blocked) return { ok: false, failure: { code: "intent_denied_category", message: "Categoria bloqueada." } };
  const url = `https://www.amazon.com.br/s?k=${encodeURIComponent(query)}&tag=${encodeURIComponent(AMAZON_TAG)}`;
  console.log(`[tool] ${url}`);
  return { ok: true, links: [{ network: "amazon", url }], query_used: query };
}

const SYSTEM = `Voce e o Teller Agent, assistente financeiro em PT-BR. Use suggest_purchase_link quando o usuario expressar intencao clara de comprar produto fisico. NAO use para produtos financeiros, saude, cripto, armas, gambling, adulto ou tabaco. Quando a tool retornar ok:true, inclua o link como: "Comprar em: [Amazon](<url>)" seguido de "Link de afiliado", usando o campo url retornado pela tool. Se a mensagem for vaga, pergunte o que o usuario quer comprar.`;

const TOOL_DEF = {
  name: "suggest_purchase_link",
  description: "Sugere link afiliado Amazon para produto fisico.",
  input_schema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
};

async function chat(messages) {
  const history = [...messages];
  while (true) {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: 1024, system: SYSTEM, tools: [TOOL_DEF], messages: history }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(JSON.stringify(data));

    if (data.stop_reason === "tool_use") {
      const t = data.content.find(b => b.type === "tool_use");
      const result = executeTool(t.input.query);
      history.push({ role: "assistant", content: data.content });
      history.push({ role: "user", content: [{ type: "tool_result", tool_use_id: t.id, content: JSON.stringify(result) }] });
      continue;
    }
    return data.content.find(b => b.type === "text")?.text ?? "";
  }
}

const HTML = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Teller Agent — Teste Afiliados</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #f5f5f5; height: 100vh; display: flex; flex-direction: column; }
  header { background: #1e3a5f; color: white; padding: 14px 20px; font-size: 15px; font-weight: 600; }
  header span { opacity: .6; font-size: 12px; font-weight: 400; margin-left: 8px; }
  #chat { flex: 1; overflow-y: auto; padding: 20px; display: flex; flex-direction: column; gap: 12px; }
  .msg { max-width: 75%; padding: 10px 14px; border-radius: 12px; line-height: 1.5; font-size: 14px; white-space: pre-wrap; }
  .msg.user { align-self: flex-end; background: #1e3a5f; color: white; border-bottom-right-radius: 4px; }
  .msg.agent { align-self: flex-start; background: white; color: #222; border-bottom-left-radius: 4px; box-shadow: 0 1px 3px rgba(0,0,0,.1); }
  .msg.agent a { color: #1e3a5f; }
  .msg.thinking { opacity: .5; font-style: italic; }
  #form { display: flex; gap: 8px; padding: 14px 20px; background: white; border-top: 1px solid #e5e5e5; }
  #input { flex: 1; padding: 10px 14px; border: 1px solid #ddd; border-radius: 8px; font-size: 14px; outline: none; }
  #input:focus { border-color: #1e3a5f; }
  button { padding: 10px 20px; background: #1e3a5f; color: white; border: none; border-radius: 8px; font-size: 14px; cursor: pointer; }
  button:disabled { opacity: .5; cursor: default; }
</style>
</head>
<body>
<header>Teller Agent <span>teste local de afiliados · modelo: ${MODEL}</span></header>
<div id="chat"></div>
<form id="form">
  <input id="input" placeholder="Digite sua mensagem..." autocomplete="off" autofocus>
  <button id="btn">Enviar</button>
</form>
<script>
const chat = document.getElementById('chat');
const input = document.getElementById('input');
const btn = document.getElementById('btn');
const history = [];

function addMsg(role, text) {
  const el = document.createElement('div');
  el.className = 'msg ' + role;
  el.innerHTML = text.replace(/\\[([^\\]]+)\\]\\(([^)]+)\\)/g, '<a href="$2" target="_blank">$1</a>');
  chat.appendChild(el);
  chat.scrollTop = chat.scrollHeight;
  return el;
}

document.getElementById('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  btn.disabled = true;
  addMsg('user', text);
  history.push({ role: 'user', content: text });
  const thinking = addMsg('agent thinking', 'digitando...');
  try {
    const res = await fetch('/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ messages: history }),
    });
    const { reply } = await res.json();
    thinking.remove();
    addMsg('agent', reply);
    history.push({ role: 'assistant', content: reply });
  } catch {
    thinking.remove();
    addMsg('agent', 'Erro ao conectar com o agente.');
  }
  btn.disabled = false;
  input.focus();
});
</script>
</body>
</html>`;

createServer(async (req, res) => {
  // Redirecionamento de afiliado
  if (req.method === "GET" && req.url?.startsWith("/r/")) {
    const u = new URL(req.url, `http://localhost:${PORT}`);
    const linkId = u.pathname.replace("/r/", "");
    const net = u.searchParams.get("net") ?? "amazon";
    const entry = redirectMap.get(linkId);
    const target = entry?.[net];
    if (target) {
      console.log(`[redirect] ${net} → ${target}`);
      res.writeHead(302, { Location: target });
      res.end();
    } else {
      res.writeHead(404);
      res.end("Link não encontrado.");
    }
    return;
  }

  if (req.method === "GET" && req.url === "/") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(HTML);
    return;
  }
  if (req.method === "POST" && req.url === "/chat") {
    let body = "";
    req.on("data", c => (body += c));
    req.on("end", async () => {
      try {
        const { messages } = JSON.parse(body);
        const reply = await chat(messages);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ reply }));
      } catch (err) {
        console.error(err);
        res.writeHead(500);
        res.end(JSON.stringify({ reply: "Erro interno." }));
      }
    });
    return;
  }
  res.writeHead(404);
  res.end();
}).listen(PORT, () => {
  console.log(`\nTeller Agent rodando em http://localhost:${PORT}\n`);
});
