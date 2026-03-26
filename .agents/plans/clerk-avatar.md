# Backfill + Login Sync de `imageUrl` (Clerk)

**Resumo**

- Criar um script unico para backfill de `imageUrl` (apenas usuarios com `imageUrl` nulo).
- Atualizar `GET /api/users` para sincronizar com Clerk quando `imageUrl` estiver vazio ou com cache temporal.
- Adicionar `imageUrlSyncedAt` ao modelo `User` para controlar a janela de refresh.

---

## Objetivo e Sucesso

- Preencher `imageUrl` para usuarios antigos sem avatar salvo.
- Manter `imageUrl` atualizado quando o usuario troca a foto no Google/Clerk, sem chamar Clerk a cada request.
- Sucesso: usuarios antigos passam a ter avatar; `imageUrl` e atualizado automaticamente dentro de uma janela definida.

---

## Mudancas Principais

1. **DB/Schema**
   - Adicionar `imageUrlSyncedAt: DateTime?` em `User`.

2. **API**
   - `GET /api/users` faz sync com Clerk quando:
     - `imageUrl` esta `null`, ou
     - `imageUrlSyncedAt` esta mais antigo que a janela definida.

3. **Script**
   - Novo `scripts/backfill-user-image-url.ts` para backfill unico via Clerk, apenas usuarios com `imageUrl` nulo.

---

## Detalhes de Implementacao (Decision Complete)

### 1) Schema e Migration

- `prisma/schema.prisma`:
  - adicionar `imageUrlSyncedAt DateTime?`.
- Nova migration:
  - `ALTER TABLE "User" ADD COLUMN "imageUrlSyncedAt" TIMESTAMP;`.

### 2) Login Sync em `GET /api/users`

**Arquivo**: `src/app/api/users/route.ts`

**Fluxo proposto**:

1. `auth()` para obter `userId`.
2. Buscar `user` no DB via `clerkId`.
3. Se `user` nao existe -> 404 (mantem comportamento).
4. Definir `shouldSyncImage` quando:
   - `user.imageUrl` e `null`, **ou**
   - `imageUrlSyncedAt` e `null`, **ou**
   - `imageUrlSyncedAt` e mais antigo que `SYNC_TTL_MS`.

5. Se `shouldSyncImage`:
   - Chamar `clerkClient.users.getUser(userId)` (server-only).
   - Extrair `imageUrl` e validar `https://` (mesma regra do setup).
   - Atualizar DB com:
     - `imageUrl` (ou `null` se invalida/ausente).
     - `imageUrlSyncedAt = now`.
   - Em erro: log em ingles e continuar retornando o usuario atual do DB (fail open).

**Constantes**:

- `IMAGE_URL_SYNC_TTL_DAYS = 7` (janela de refresh semanal).
- `SYNC_TTL_MS = IMAGE_URL_SYNC_TTL_DAYS * 24 * 60 * 60 * 1000`.

### 3) Script de Backfill

**Arquivo**: `scripts/backfill-user-image-url.ts`

**Comportamento**:

- Buscar no DB usuarios com `imageUrl = null`.
- Para cada usuario:
  - `clerkClient.users.getUser(clerkId)`.
  - Validar `imageUrl` (`https://`).
  - Atualizar `imageUrl` e `imageUrlSyncedAt`.
- Processar em batches para respeitar limite.

**CLI flags**:

- `--dry-run` (default `true`).
- `--limit=<n>` (default `0` = sem limite).
- `--batch=<n>` (default `50`).
- `--concurrency=<n>` (default `5`).
- `--refresh-missing-only` (default `true`, sem flag).

**Logs**:

- Resumo final: total lidos, atualizados, falhas.
- Erros em ingles; sem PII desnecessaria.

**Package.json**:

- Adicionar script: `db:backfill-user-image-url: "tsx scripts/backfill-user-image-url.ts"`.

---

## Mudancas de Tipos/Assinaturas

- `User` model: novo campo `imageUrlSyncedAt: DateTime?`.
- Nova funcao utilitaria sugerida (opcional): `shouldSyncImageUrl(user)` no `route.ts` para legibilidade.

---

## Casos de Teste

Adicionar `src/app/api/users/route.test.ts` (ou atualizar se existir):

1. **Retorna usuario sem sync**: `imageUrl` presente e `imageUrlSyncedAt` recente -> nao chama Clerk.
2. **Sync quando vazio**: `imageUrl = null` -> chama Clerk, atualiza DB, retorna com `imageUrl`.
3. **Sync quando stale**: `imageUrlSyncedAt` antigo -> chama Clerk, atualiza.
4. **Clerk retorna sem https**: salva `null`.
5. **Clerk erro**: nao falha endpoint, retorna dado do DB e loga erro.

---

## Rollout

1. Deploy com migration.
2. Rodar script em producao:
   - `npm run db:backfill-user-image-url -- --dry-run`
   - validar output
   - rodar sem `--dry-run`.
3. Monitorar logs por falhas do Clerk.

---

## Assumptions e Defaults

- Janela de refresh: **7 dias**.
- Backfill apenas usuarios com `imageUrl` vazio.
- `imageUrl` valido apenas se `https://`.
- Erros de sync nao devem impedir `GET /api/users` de responder.
