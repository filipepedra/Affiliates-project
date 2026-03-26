<proposed_plan>

# Plano: TTL no OpenFinanceTokenManager + Ajustes Inngest para 300s

**Resumo**

- Implementar **TTL simples (60 min)** no `openFinanceTokenManager` para evitar crescimento infinito em processos longos (Fluid Compute).
- Ajustar os **limites do fluxo de categorização** para aproveitar `maxDuration = 300s`, mantendo concorrência controlada.
- Tornar parâmetros **configuráveis via env** com defaults.
- Atualizar `docs/inngest-jobs.md` refletindo os novos valores e rationale.

---

## 1) TTL no `openFinanceTokenManager` (evitar crescimento infinito)

**Objetivo**
Evitar que o `Map` global de instâncias cresça indefinidamente quando o processo vive mais tempo (Fluid Compute).

**Estratégia (decidida)**

- TTL de **60 minutos**.
- Evicção **lazy on access** (quando `getInstance()` ou `getAllStatus()` for chamado).
- “Uso” medido por **último `getToken()`**.

**Mudanças**

- Em `src/open-finance/openFinanceTokenManager.ts`:
  1. Adicionar `lastUsedAt` no `OpenFinanceTokenManager` (timestamp).
  2. Atualizar `lastUsedAt` sempre que `getToken()` for chamado.
  3. No factory `OpenFinanceTokenManagerFactory`:
     - Criar `evictExpired()` que remove instâncias com `Date.now() - lastUsedAt > TTL`.
     - Chamar `evictExpired()` no início de `getInstance()` e `getAllStatus()`.
  4. TTL configurável via env:
     - `OPEN_FINANCE_TOKEN_MANAGER_TTL_MS` (default 60 min).

**API/Interfaces**

- Sem mudanças públicas.
- Novo env opcional: `OPEN_FINANCE_TOKEN_MANAGER_TTL_MS`.

**Edge cases**

- Se instância for evictada e depois requisitada, ela será recriada.
- Evicção não cancela refresh em andamento (lazy on access).

---

## 2) Ajustes Inngest para execução até 300s

**Objetivo**
Aproveitar Fluid Compute (300s) para reduzir timeouts e reenqueue, sem elevar demais concorrência e custo.

**Valores acordados**

- `maxDuration = 300s`
- `TIME_BUDGET_MS = 200s`
- `CHUNK_SIZE = 5`
- `worker concurrency = 4` (mantém)
- `CONCURRENT_LIMIT = 1` (mantém)
- `HARD_TIMEOUT_MS = 40s`

**Mudanças**

- `src/app/api/inngest/route.ts`:
  - `export const maxDuration = 300;`

- `src/inngest/functions/categorize-transactions.ts`:
  - `CHUNK_SIZE = 5`
  - `TIME_BUDGET_MS = 200000`

- `src/lib/transactions/categorization/llm-caller.ts`:
  - `HARD_TIMEOUT_MS = 40000`

**Config via env (com defaults)**
Adicionar (em `process.env`):

- `CATEGORIZATION_CHUNK_SIZE` (default 5)
- `CATEGORIZATION_TIME_BUDGET_MS` (default 200000)
- `CATEGORIZATION_CONCURRENT_LIMIT` (default 1)
- `CATEGORIZATION_HARD_TIMEOUT_MS` (default 40000)
- `OPEN_FINANCE_TOKEN_MANAGER_TTL_MS` (default 3600000)

---

## 3) Documentação

Atualizar `docs/inngest-jobs.md` para:

- Refletir novos valores (maxDuration 300s, time budget 200s, chunk 5, hard timeout 40s).
- Explicar rationale do aumento e do time budget com margem de segurança.
- Atualizar seção de parâmetros atuais e notas de time budget.

---

## Testes e validação

**Testes manuais**

1. Inngest Dev UI: disparar `transaction/categorize.requested` para um usuário com muitas transações.
2. Confirmar logs:
   - Não ocorre `Vercel Runtime Timeout Error: Task timed out after 60 seconds`.
   - `Time budget atingido` aparece menos frequentemente.
3. Verificar chunks:
   - `CHUNK_SIZE = 5` aparece nos logs.
   - Tempo total do chunk próximo de 200s (sem ultrapassar 300s).

**Monitoramento**

- Comparar:
  - volume de eventos `transaction/categorize.chunk`
  - reenqueue por `time_budget_exceeded`
  - total de transações categorizadas por execução

---

## Assunções e defaults

- O projeto estará **em Fluid Compute** (limite efetivo de 300s).
- TTL default = 60 min (`OPEN_FINANCE_TOKEN_MANAGER_TTL_MS`).
- Os valores acordados são defaults, ajustáveis via env.

</proposed_plan>
