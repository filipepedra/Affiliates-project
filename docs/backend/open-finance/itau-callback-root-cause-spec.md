# Spec: Correção Definitiva do Callback de Consentimento Itaú

## Contexto

Após dois PRs mergeados (#843, #847), o erro "Falha ao concluir autorização" persiste.
Esta spec documenta os root causes confirmados por investigação de código e as correções necessárias.

---

## Root Causes Identificados

### RC-1 — Best-effort sync é fire-and-forget (desktop + mobile)

**Arquivo:** `src/app/nova-conexao/callback/page.tsx:289-309`

Quando Celcoin redireciona para o callback **sem** sinal explícito de sucesso (sem `code`,
sem `status`, sem `outcome`) mas **com** `consentId` ou `state` na URL — cenário plausível
quando o onboard-ui do Celcoin faz a troca do `code` no servidor e redireciona de volta
apenas com metadados de correlação — o fluxo atual:

1. `resolveOutcomeFromParams` retorna `"provider_error"` (nenhum parâmetro reconhecido).
2. Um sync de consents é disparado em background (`.catch()`), **sem await**.
3. O erro `"Falha ao concluir autorização"` é exibido **imediatamente**.
4. O sync termina com sucesso (consent aparece como `AUTHORISED` no Celcoin), mas o resultado é **ignorado** — a UI já mostrou o erro.

```
Celcoin → ?consentId=xxx → provider_error → mostra erro
                                ↓ (background, sem await)
                          syncConsents() → AUTHORISED
                                ↓ (ignorado)
                          nada acontece
```

**Evidência no código:**
```typescript
// page.tsx:297-303 — fire-and-forget: resultado nunca é verificado
syncConsentsAsyncRef.current().catch(err =>
  Sentry.captureException(err, { tags: { stage: "best_effort_sync" }, level: "warning" })
);
// Erro exibido ANTES do sync terminar
setUiState(mapOutcomeToUiState(normalizedCallback.outcome)); // "Falha ao concluir autorização"
return;
```

---

### RC-2 — Mobile deep link falha quando `consentId` ausente do callback FAPI (mobile)

**Arquivos:** `src/lib/open-finance/mobile-consent-callback.ts:36-48`,
`apps/mobile/src/open-finance/consent-callback.ts:buildCallbackKey`,
`apps/mobile/App.tsx:1247-1261`

O callback FAPI padrão do Itaú (OIDC hybrid flow) envia:
```
/nova-conexao/callback#code=xxx&id_token=xxx&state=XYZ
```

`consentId` **não é** um parâmetro OIDC padrão — só está presente se o Celcoin o anexar
explicitamente. `buildCallbackKey` exige **ambos** `consentId` e `state`:

```typescript
// mobile-consent-callback.ts:36-48
export function buildCallbackKey(consentId?: string, state?: string): string | undefined {
  if (!normalizedConsentId || !normalizedState) {
    return undefined; // ← qualquer um ausente → undefined
  }
  return `${normalizedConsentId}:${normalizedState}`;
}
```

Consequência na web (callback page) quando `consentId` é ausente:
- `callbackKey` = `undefined`
- `callbackKeyHash` = `undefined`
- Deep link: `teller://open-finance-callback?outcome=success&resumeUrl=...&state=XYZ` (sem `consentId`)

Consequência no app mobile (App.tsx:1247):
```typescript
if (!parsedCallback.callbackKey || !parsedCallback.callbackKeyHash) {
  // navega para provider_error → "Falha ao concluir autorização"
  setWebAppUrl(buildConsentDestinationUrl({ outcome: "provider_error" }));
  return;
}
```

---

### RC-3 — Sem visibilidade diagnóstica no Sentry para o caminho provider_error

Não há nenhuma captura Sentry quando `outcome === "provider_error"` sem contexto. Em produção,
não temos como saber o que chegou na URL do callback (quais parâmetros, de qual origem).

---

## Arquitetura do Fluxo (confirmada pela investigação)

```
[Web] useBankConnection → POST /api/consents/create → Celcoin Smart Keys API
                                    ↓
                      retorna { authorizationUrl, id }
                                    ↓
              window.location.assign(authorizationUrl)
                                    ↓
                    [Celcoin onboard-ui handles bank auth]
                                    ↓
              Itaú autoriza → Celcoin troca o code (servidor)
                                    ↓
              Celcoin redireciona → /nova-conexao/callback
              (formato do redirect: DESCONHECIDO sem logs)
                                    ↓
            [Web Callback Page] — lê window.location.search + hash
```

O formato exato do redirect do Celcoin para nosso callback **não está documentado** e nunca
foi observado em produção com logs detalhados.

---

## Fixes

### Fix 1 — Await best-effort sync (RC-1) ★ CRÍTICO

**Arquivo:** `src/app/nova-conexao/callback/page.tsx`

Quando `outcome === "provider_error"` E `consentId || state` está presente:
- Exibir estado de loading ("Verificando autorização...")
- **Await** `syncConsentsAsync()`
- Se sync **sucede** → redirecionar para `/conexoes-bancos` com SUCCESS_STATE
- Se sync **falha** → mostrar erro normalmente

```typescript
// ANTES (fire-and-forget)
syncConsentsAsyncRef.current().catch(err => Sentry.captureException(err, {...}));
setUiState(mapOutcomeToUiState("provider_error")); // erro imediato
return;

// DEPOIS (awaited)
setUiState({ status: "loading", title: "Verificando autorização...", ... });
try {
  await syncConsentsAsyncRef.current();
  // Sync bem-sucedido = consent AUTHORISED no Celcoin = redirecionar
  setUiState(SUCCESS_STATE);
  redirectHandle = setTimeout(() => routerPushRef.current("/conexoes-bancos"), SUCCESS_REDIRECT_DELAY_MS);
  return;
} catch (err) {
  Sentry.captureException(err, { tags: { stage: "best_effort_sync" }, level: "warning" });
}
setUiState(mapOutcomeToUiState("provider_error")); // só agora, se sync falhou
```

### Fix 2 — buildCallbackKey aceita state sozinho (RC-2)

**Arquivos:** `src/lib/open-finance/mobile-consent-callback.ts`,
`apps/mobile/src/open-finance/consent-callback.ts`

Permitir que `state` sozinho sirva como chave de deduplicação quando `consentId` é ausente:

```typescript
export function buildCallbackKey(consentId?: string, state?: string): string | undefined {
  const id = consentId?.trim();
  const st = state?.trim();
  if (id && st) return `${id}:${st}`;
  if (st) return `state:${st}`;   // ← novo fallback
  return undefined;
}
```

> **Nota:** A mudança no `apps/mobile/` requer novo build e release do app.
> A mudança no `src/lib/` tem efeito imediato no fluxo web.

### Fix 3 — Sentry diagnóstico antecipado (RC-3)

**Arquivo:** `src/app/nova-conexao/callback/page.tsx`

Adicionar captura Sentry no início do callback handler com as chaves dos parâmetros
(nunca os valores — contém code FAPI), permitindo diagnóstico em produção:

```typescript
Sentry.captureMessage("open_finance_callback_received", {
  level: "info",
  tags: { flow: "open_finance_consent", stage: "callback_received" },
  extra: {
    codeSource,
    outcome: normalizedCallback.outcome,
    paramKeys: [...searchParams.keys()].sort().join(","),
    route: routeMetadata,
  },
});
```

---

## Impacto / Riscos

| Fix | Risco | Mitigação |
|-----|-------|-----------|
| Fix 1 (await sync) | Mostrar sucesso quando sync passa mas consent ainda em AWAITING | Aceitável: background job atualiza em minutos; melhor que mostrar falsa falha |
| Fix 1 (await sync) | UX: ~2s de loading extra para o caso provider_error+context | Aceitável: só afeta caminho de erro ambíguo |
| Fix 2 (state fallback) | Hash de deduplicação diferente: `state:XYZ` vs `id:state` | Sem colisão — prefixo `state:` diferencia do formato antigo |
| Fix 2 mobile | Requer novo build/release do app | Release necessário; web fix é imediato |
| Fix 3 (Sentry info) | Volume de eventos Sentry | Nível `"info"` — não afeta alertas de erro |

---

## Testes Necessários

- `provider_error + consentId`: verifica que loading é exibido, sync é awaited, redireciona ao sucesso se sync ok
- `provider_error + consentId + sync falha`: verifica que erro é exibido após sync falhar
- `provider_error sem context`: sem mudança — erro imediato
- `buildCallbackKey(undefined, "XYZ")`: retorna `"state:XYZ"` (não undefined)
- `buildCallbackKey("c1", "XYZ")`: retorna `"c1:XYZ"` (comportamento existente preservado)
- Mobile: deep link com apenas `state` no callback → app não navega para provider_error

---

## Ordem de Deploy

1. Web app (esta spec) — imediato após PR
2. Verificar Sentry para confirmar formato real do Celcoin callback
3. Mobile app — release separado após confirmação do Sentry
