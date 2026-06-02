# Suggest Purchase Link Tool

## Overview

`suggest_purchase_link` is the Teller Agent monetization tool. When a user expresses a clear intent to buy a physical product, the agent invokes the tool, which returns affiliate-tagged search URLs in Amazon Brasil and Mercado Livre. The agent renders a compact bloco with the two links side by side, and the user clicks through to a server-side redirect that records the click and forwards to the affiliate URL with a SubID so reports reconcile back to our internal `linkId`.

The full v0 design is in `teller-brain/initiatives/specs/affiliate-links.md` (issue [`useteller/teller-brain#45`](https://github.com/edba93/teller-brain/issues/45)).

## Tool Surface

- Tool id: `suggest_purchase_link`
- Implementation: `src/mastra/tools/suggest-purchase-link.ts`
- Provider library: `src/lib/affiliate/*`
- Redirect endpoint: `src/app/api/r/[linkId]/route.ts`

### Input

```ts
{ query: string } // 1..200 chars
```

### Output

```ts
{
  ok: boolean;
  links?: { network: "amazon" | "mercadolivre"; internal_url: string }[];
  query_used?: string;
  failure?: { code: string; message: string };
}
```

The output is intentionally minimal. The schema does not carry price, brand, product name, or availability — even when the future deep-link provider is plugged in, the tool response to the LLM must stay sterile. This is the structural anti-hallucination guardrail: if the LLM does not have the value in the payload, it cannot cite it without inventing it, and that becomes detectable in eval.

`internal_url` always points to `/r/{linkId}?net={network}` on the same origin. The agent must include these URLs verbatim in the rendered bloco. Rewriting them to `amazon.com.br/...` or `mercadolivre.com.br/...` bypasses click tracking and breaks revenue attribution.

## When the Agent Invokes the Tool

The tool is invoked when the model recognizes clear purchase intent in the latest user message, for example:

- "quero comprar um liquidificador novo"
- "preciso de uma cadeira ergonomica"
- "onde encontro um X bom?"
- "meu Y quebrou, vou ter que comprar outro"

The agent must NOT invoke the tool when:

- The user is doing academic research, comparing concepts, or asking definitional questions.
- The query falls in the deny-list categories below.

Tool invocation happens in the same turn as intent detection — there is no consent step ("posso te mostrar onde comprar?"). The single-turn delivery is intentional; the disclosure (see "Disclosure" below) is what carries transparency.

## Deny-list

Categories that are filtered out at two layers — a system prompt rule and a keyword/regex backstop in `src/lib/affiliate/denylist.ts`:

- Produtos financeiros (cartão de crédito, conta corrente, empréstimo, investimento, fundos, previdência, seguro) — conflict of interest with the Teller financial agent.
- Saúde / medicamentos — ANVISA regulation and liability.
- Criptoativos / NFTs — CVM regulation and conflict of interest.
- Armas, munição — restricted commerce + TOS de redes.
- Gambling / apostas / cassino — regulation + brand safety.
- Conteúdo adulto — brand safety + TOS de redes.
- Tabaco — CONAR advertising restrictions.

When the deny-list triggers, the tool returns `{ ok: false, failure: { code: "intent_denied_category" } }`. The agent must answer the user in PT-BR without offering a link and, for financial categories, fall back to the Teller's general advisory rules.

## Disclosure

Every bloco rendered by the agent must include the label `Link de afiliado` immediately below the buttons. The wording is the minimum that satisfies Amazon Associates BR and Mercado Livre Afiliados disclosure requirements per CONAR rules; do not omit it and do not phrase the affiliate relationship in a more apologetic or expanded way (see decision rationale in the spec).

## Click Tracking and Attribution

When the user clicks an `internal_url`:

1. The browser navigates to `/r/{linkId}?net={network}` on the Teller app origin.
2. The route handler in `src/app/api/r/[linkId]/route.ts` validates `linkId` (uuid format) and `net`.
3. It looks up the `AffiliateLinkEvent` by `linkId`.
4. It rebuilds the affiliate URL via the same provider that generated it (deterministic from `queryUsed`).
5. It appends the SubID: `ascsubtag={linkId}` for Amazon, `matt_word={linkId}` for Mercado Livre.
6. It persists `AffiliateClick` best-effort (ip hashed with `APP_HMAC_SALT`, user agent) and emits `affiliate_link_clicked` to PostHog.
7. It returns a 302 to the final affiliate URL.

Conversion reports from Amazon Associates and ML Afiliados are matched back to `linkId` via the SubID, populating `AffiliateConversion` and emitting `affiliate_conversion` to PostHog.

## Storage

- `AffiliateLinkEvent` (Prisma, `affiliate_link_events` table) — generated when the tool runs.
- `AffiliateClick` (`affiliate_clicks`) — created on each redirect hit.
- `AffiliateConversion` (`affiliate_conversions`) — populated by the reconciliation job (ingests Amazon/ML reports daily; not part of this v0 PR).

The schema captures the minimum metadata needed for attribution. Raw IP is never stored — only `ip_hash = sha256(ip + APP_HMAC_SALT)`. Conversation transcripts are not stored.

## Failure Codes

- `missing_auth_context` — the Mastra request context did not include the required `userId`/`clerkUserId`. Treated as a generic failure to the user.
- `intent_denied_category` — the deny-list backstop matched a forbidden category.
- `config_missing` — neither `AMAZON_AFFILIATE_TAG` nor `ML_AFFILIATE_TAG` is configured. Tool returns a generic failure; deployment problem.
- `all_providers_failed` — all configured providers threw. Partial success (one provider returning a valid URL) is enough to succeed.
- `persistence_failure` — Prisma write to `AffiliateLinkEvent` failed.
- `execution_failure` — fallback bucket for unexpected exceptions.

All non-validation failures go through `captureServerException` (Sentry + PostHog) with `feature=teller-agent`, `functionName=suggest_purchase_link`, `mastra.tool_id=suggest_purchase_link`, and `api.failure_code=<code>` tags. The user always sees a friendly PT-BR fallback string from `FAILURE_USER_MESSAGES`, never raw error details.

## Environment

Server-only variables:

```env
AMAZON_AFFILIATE_TAG=
ML_AFFILIATE_TAG=
APP_HMAC_SALT=
```

`APP_HMAC_SALT` is also used by other features that hash PII for telemetry. Generate with `openssl rand -hex 32`. Without `APP_HMAC_SALT`, the click endpoint still works but the IP hash falls back to `sha256(ip)` without salt — strongly recommended to set this in production.

If neither `AMAZON_AFFILIATE_TAG` nor `ML_AFFILIATE_TAG` is set, the tool fails with `config_missing` and the user is told that the integration is unavailable. The endpoint `/r/[linkId]` returns 500 when the registry fails to build.

## Known TBDs

- **ML affiliate URL format**: the current `MercadoLivreProvider` uses `lista.mercadolivre.com.br/{slug}?matt_word={tag}` as a best-guess of the 2026 ML Afiliados spec. The painel oficial may require a different format (gerador de shortlink via API, querystring distinta, redirect intermediário). Confirm before production rollout and adjust the provider — the test suite covers the structural shape of the call, not the canonical 2026 URL.
- **Disclosure wording**: Amazon Associates BR may require literal text such as "Como Associado da Amazon, ganho com compras qualificadas". Confirm against vigente terms; if it does, lift the "Link de afiliado" copy to the required wording or surface it on a linked explainer page.

## Future Direction

The v0 resolver uses search-with-affiliate-tag URLs (zero hallucination by construction, no API of either retailer). The roadmap is to plug an alternative `AffiliateProvider` that consumes Amazon PA-API and ML deep-link APIs to point at specific products. Conversion typically goes up because the user skips the search results page; the invariant of the tool output schema (no price/product/availability) holds either way, so anti-hallucination guarantees do not regress.

Migration criteria — intentions detected per day, clickthrough on the bloco, ambient attribution revenue — are tracked as a follow-up against `teller-brain#45`.
