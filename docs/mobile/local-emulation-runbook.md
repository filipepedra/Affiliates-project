# Local Emulation Runbook — iPhone Simulator + WebView contra prod

Este runbook documenta o setup mínimo pra rodar o app Expo + WebView num worktree novo do Teller sem ter que descobrir o que está faltando a cada tentativa. Foi escrito depois que múltiplas sessões de debugging revelaram dependências espalhadas (env vars, prebuild iOS, mismatches de versão de React, Clerk pk_live bloqueando localhost, etc.).

> Caminho do worktree de exemplo neste documento: `/Users/alexaandrepaiva/worktrees/<nome>`. O repositório principal fica em `/Users/alexaandrepaiva/teller`.

## TL;DR

```bash
# 1. Criar worktree e entrar
cd /Users/alexaandrepaiva/teller
git worktree add ../worktrees/<nome> <branch>
cd ../worktrees/<nome>

# 2. Copiar segredos do repo principal (NUNCA commitados)
cp /Users/alexaandrepaiva/teller/.env .
cp /Users/alexaandrepaiva/teller/.env.local .
cp /Users/alexaandrepaiva/teller/apps/mobile/.env apps/mobile/

# 3. Garantir as duas vars críticas (verifique se já estão no .env.local copiado)
grep MOBILE_BRIDGE_SIGNING_SECRET .env.local || echo 'MOBILE_BRIDGE_SIGNING_SECRET=<gerar 32 bytes base64url>' >> .env.local
grep ^EXPO_PUBLIC_WEBAPP_URL apps/mobile/.env || echo 'EXPO_PUBLIC_WEBAPP_URL=https://app.useteller.com.br' >> apps/mobile/.env

# 4. Instalar deps (root + mobile)
npm install --legacy-peer-deps
npm --prefix apps/mobile install --legacy-peer-deps

# 5. Prebuild iOS + pods (necessário porque o app usa native modules: @react-native-cookies/cookies, @sentry/react-native, etc.)
cd apps/mobile
npx expo prebuild --clean --platform ios --no-install
cd ios && pod install && cd ../..

# 6. Booted simulator iPhone 17 (criar/erase se necessário)
xcrun simctl shutdown all
xcrun simctl boot 'iPhone 17' || xcrun simctl create 'iPhone 17' 'iPhone 17' iOS26.2
open -a Simulator

# 7. Rodar
npm run dev > /tmp/teller-dev.log 2>&1 &   # Next.js local (não é estritamente usado pelo WebView; útil pra abrir no Chrome)
npm run mobile:ios                         # Build + install + boot do dev client
```

App abre no iPhone 17 carregando o WebView contra `https://app.useteller.com.br` (prod com o último deploy mergeado).

---

## Por que cada passo importa

### Passo 1 — `git worktree add`

Worktrees novos partem do branch indicado. Mas worktrees compartilham o **mesmo** `.git/`, não os arquivos não rastreados — inclusive `.env*`, `apps/mobile/ios/` (gitignorado por causa do `expo prebuild`), `node_modules`. Esses precisam ser recriados a cada worktree.

### Passo 2 — Copiar segredos

Arquivos `.env*` são gitignorados. O conjunto mínimo é:

| Arquivo | O que contém | Crítico para |
| --- | --- | --- |
| `.env` | `pk_test_…`, `DATABASE_URL` (Neon prod), `NEXT_PUBLIC_BETTER_STACK_*`, etc. | Next.js dev server local. |
| `.env.local` | `pk_live_…` + `sk_live_…` Clerk (sobrescreve `pk_test_` do `.env`), `MOBILE_BRIDGE_SIGNING_SECRET`. | `npm run dev`; APIs locais (`/api/mobile/session/bridge`). |
| `apps/mobile/.env` | `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY="pk_live_…"`, `EXPO_PUBLIC_APP_PROFILE=development`, `EXPO_PUBLIC_WEBAPP_URL=https://app.useteller.com.br`, `EXPO_PUBLIC_WEBAPP_URL_DEVELOPMENT=https://app.useteller.com.br`. | Expo app config + bridge runtime. |

Os valores ficam no repo principal (`/Users/alexaandrepaiva/teller/...`). Outras máquinas devem manter um vault próprio com os mesmos valores.

### Passo 3 — Garantir as duas vars críticas

- **`MOBILE_BRIDGE_SIGNING_SECRET`** (server-only, em `.env.local`): obrigatória — sem ela `POST /api/mobile/session/bridge` lança 500 (`src/lib/mobile-bridge-signing.ts:14-17`). Em prod já está configurada no Vercel desde o PR #993; localmente precisa estar no `.env.local` se você for testar a bridge contra Next dev (raro — normalmente o WebView aponta pra prod).
- **`EXPO_PUBLIC_WEBAPP_URL`** (em `apps/mobile/.env`): tem que apontar pra `https://app.useteller.com.br`. **Não use `http://localhost:3000`**: o Clerk pk_live é restrito ao domínio `useteller.com.br` e recusa carregar dentro do WebView quando a página vem de localhost (`Production Keys are only allowed for domain "useteller.com.br"`). Plano Hobby do Clerk só permite adicionar subdomínios de `useteller.com.br` como satellite, e localhost não se qualifica.

### Passo 4 — `npm install --legacy-peer-deps`

`--legacy-peer-deps` é necessário hoje porque `@react-native-cookies/cookies@^6.2.1` declara peer dep React 18 enquanto o resto do mobile estack está em React 19.1.0. `@clerk/clerk-expo` também tem peer ranges restritos. Sem a flag, o `npm install` aborta com `ERESOLVE`.

Versões pinned em `apps/mobile/package.json` (não mexer sem motivo):

- `react: 19.1.0`, `react-dom: 19.1.0` — bate com o `react-native-renderer` embarcado no RN 0.81.5 (Expo SDK 54). Versões `^19.1.4` quebram com `Incompatible React versions: react@19.1.4 vs react-native-renderer@19.1.0` ao abrir o WebView.
- `expo-splash-screen: ~31.0.13` — versão SDK 54. `^55.x` é pra SDK 55 e arrasta React 19.1.4 → mesmo crash.
- `@types/react: ~19.1.10` — coerente com expo SDK 54.

### Passo 5 — `expo prebuild --clean` + `pod install`

`apps/mobile/ios/` é gerado por `expo prebuild` e está gitignorado. Worktrees novos não têm essa pasta. Sem ela, `npm run mobile:ios` falha. O `--clean` garante regeneração consistente (importante quando alguma dep mobile mudou versão entre branches).

`pod install` faz autolink dos native modules. Se você adicionar uma dep nova com módulo nativo (`@react-native-cookies/cookies`, `@react-native-async-storage/...`, `@sentry/react-native`, etc.), tem que rodar `pod install` novamente, senão o app crasha no runtime com `Invariant Violation: <NativeModule> not linked`.

A primeira build leva ~5–10 min (compila pods + ReactNative + Hermes). Rebuilds incrementais são bem mais rápidos.

### Passo 6 — Simulator

iPhone 17 com iOS 26.2 é o alvo padrão da equipe. Outros devices funcionam, mas alguns testes de UI assumem dimensões 393×852 (iPhone 17). Para começar do zero limpo (sem app, sem cookies de testes anteriores):

```bash
xcrun simctl shutdown all
xcrun simctl erase 'iPhone 17'   # apaga conteúdo, mantém o device
xcrun simctl boot 'iPhone 17'
open -a Simulator
```

### Passo 7 — Rodar

`npm run mobile:ios` faz build do dev client, instala no simulator booted e abre. Metro sobe automaticamente (porta 8081). Logs ficam em `/tmp/teller-ios-build.log` (ou no terminal — recomendado redirecionar pra arquivo nas runs longas).

`npm run dev` (Next.js localhost:3000) só é necessário se você for testar fluxos contra o backend local (mexer numa rota `/api/*` e ver localmente antes de deployar). O WebView mobile **não** consome esse Next local enquanto `EXPO_PUBLIC_WEBAPP_URL` apontar pra prod.

---

## Workflow recomendado por PR

```bash
# Voltar ao repo principal
cd /Users/alexaandrepaiva/teller
git fetch origin
git pull origin main

# Criar worktree pro PR
git worktree add ../worktrees/<pr-slug> <branch-do-pr>
cd ../worktrees/<pr-slug>

# Setup (uma vez por worktree)
cp /Users/alexaandrepaiva/teller/.env /Users/alexaandrepaiva/teller/.env.local .
cp /Users/alexaandrepaiva/teller/apps/mobile/.env apps/mobile/
npm install --legacy-peer-deps
npm --prefix apps/mobile install --legacy-peer-deps
(cd apps/mobile && npx expo prebuild --clean --platform ios --no-install && cd ios && pod install)

# Boot simulator limpo
xcrun simctl erase 'iPhone 17'
xcrun simctl boot 'iPhone 17'
open -a Simulator

# Rodar
npm run mobile:ios

# Quando terminar de testar
xcrun simctl shutdown all
lsof -ti:8081 | xargs -r kill -9
cd /Users/alexaandrepaiva/teller
git worktree remove ../worktrees/<pr-slug>   # opcional, libera disco
```

---

## Troubleshooting (erros que já vimos)

| Sintoma | Causa | Como resolver |
| --- | --- | --- |
| Bundle quebra com `Incompatible React versions: react@19.1.4 vs react-native-renderer@19.1.0`. | `apps/mobile/node_modules/react` ficou em 19.1.4 — geralmente porque alguma dep nova (ex.: `expo-splash-screen@^55`) puxou React mais novo. | `npm --prefix apps/mobile install --legacy-peer-deps`. Conferir versões pinned em `apps/mobile/package.json`. Não trocar pra `^19.1.4`. |
| `[runtime not ready]: Invariant Violation: @react-native-community/cookies: Add RNCookieManagerIOS.h…`. | `pod install` não rodou desde que o native module foi adicionado. | `cd apps/mobile/ios && pod install`. Rebuildar o app (`npm run mobile:ios`). |
| `POST /api/mobile/session/bridge` retorna 500 com `MOBILE_BRIDGE_SIGNING_SECRET not configured`. | Var server-only faltando. | Em local: `.env.local`. Em Vercel (preview/prod): Settings → Environment Variables. |
| WebView trava em "Production Keys are only allowed for domain useteller.com.br". | Clerk pk_live recusou o domínio do WebView (provavelmente localhost). | `EXPO_PUBLIC_WEBAPP_URL=https://app.useteller.com.br` em `apps/mobile/.env`. |
| Bridge handshake completa mas `/api/me` retorna 401 `unknown_user` e re-login não termina. | Usuário Clerk existe mas a `User` row foi cascade-deletada (ou nunca existiu). | Fluxo correto: bridge redireciona pra `/welcome` → preencher CPF → `/api/users/setup` cria row. Se quiser shortcut em dev, inserir row no Neon (`prisma user.upsert` com `clerkId`, `email`, `cpf` placeholder). |
| Sentry/log mobile reporta `auth_bridge.failure_kind = network_error` no handshake (`POST /api/mobile/session/bridge`), com `status: 0`. | `apps/mobile/.env` está com `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_…` enquanto o `EXPO_PUBLIC_WEBAPP_URL` aponta pra `app.useteller.com.br` (backend valida com `sk_live_…`). Token assinado pela instância test não verifica na prod → fetch cai no `catch` de `apps/mobile/src/auth/bridge-api.ts:97-103`. | Trocar a publishable key do mobile pra `pk_live_…` (mesmo valor de `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` em `.env.local`), force-close o app no Simulator e reabrir pra Metro rebundlar com a env nova. Vars `EXPO_PUBLIC_*` são inlined no bundle, então **basta** o force-close + reopen — não precisa rebuildar o `.app` nativo. |
| `Already signed in` no log do bridge page. | WebView com cookies Clerk stale de uma sessão anterior (delete-account sem clearWebViewSession, ou troca de instância Clerk). | `xcrun simctl erase 'iPhone 17'` + rebuild. Ou navegar dentro do app pra um fluxo de logout limpo. |
| Vercel preview retorna 401 com cookie `_vercel_sso_nonce`. | Deployment Protection ligado no projeto. | Desabilitar Deployment Protection no preview (Vercel Settings → Deployment Protection) ou aceitar que preview não é testável fora de browser autenticado e merge direto. |
| `gh pr merge --delete-branch` falha com `'main' is already used by worktree at /Users/alexaandrepaiva/teller`. | `gh` tenta `git checkout main` local; main está em outro worktree. | Mergeou na verdade (verifique com `gh pr view --json state`). Pra deletar a branch remota residual: `gh api -X DELETE repos/<owner>/<repo>/git/refs/heads/<branch>`. |

---

## Setup adicional (opcional)

- **Watchman**: se ver `Recrawled this watch N times…` warnings repetidos: `watchman watch-del-all && watchman watch-project .`.
- **Cmux / dev tools**: o terminal/IDE da equipe (Cmux) abre o simulator + browser inline; nada específico além disso é necessário.
- **Inngest worker** (`npx inngest-cli@latest dev -u http://localhost:3000/api/inngest`): só necessário pra testar fluxos de sync Open Finance localmente. Não bloqueia login/UX mobile.

---

## Quando atualizar este runbook

- Toda vez que uma nova dep nativa for adicionada (`pod install` torna-se obrigatório).
- Toda vez que uma env var nova ficar required (`MOBILE_BRIDGE_SIGNING_SECRET` foi a última).
- Toda vez que o Expo SDK mudar (vai puxar React/expo-splash-screen versions novas; revisar pins).
- Toda vez que o Clerk plan mudar (satellite domains, reverification, etc.).
