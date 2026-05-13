# Mobile Auth Bridge (#517 PR1 + PR2)

## Objetivo

Sincronizar autenticacao nativa (Clerk Expo) e sessao web no WebView com handshake deterministico, logout bidirecional e recuperacao automatica de expiracao/desync.

## Contrato de mensagens

- Local: `apps/mobile/src/bridge/contracts.ts`
- Versao: `"1.0"`

### Web -> Native

- `web.auth_state`
  - `isAuthenticated: boolean`
- `web.bridge_result`
  - `status: "success" | "failed"`
  - `reasonCode?: string`
  - `handshakeId?: string`
- `web.logout_intent`
  - `reason?: "user" | "expired" | "unknown"`
- `web.ready`
  - `page?: string`
- `web.app_stuck`
  - `reason?: string`
- `web.open_finance_consent_start`
  - `authorizationUrl: string` (apenas `http/https`, validado e sanitizado)
  - `correlation?: { consentId?: string; state?: string; callbackPath?: string }`
- `web.app_stuck`
  - `payload: {}` (objeto vazio)
  - Emitido por `BridgeTimeoutGuard` (`src/components/bridge-timeout-guard.tsx`) quando `isLoaded` do Clerk continua `false` após 8 segundos dentro do WebView. Sinaliza ao nativo que a web travou após o handshake e que um reload completo do WebView é necessário. O handler nativo é implementado na issue #934.

### Native -> Web

- `native.app_lifecycle`
  - `state: "active" | "inactive" | "background"`
- `native.session_hint`
  - `hasNativeSession: boolean`
- `native.auth_sync_stage`
  - `stage: "requesting_ticket" | "bridging" | "synced" | "failed"`

## Fluxo principal (PR1)

1. Se nao existir sessao nativa, o app exibe login nativo com Google e Apple via `useSSO` (browser seguro do sistema, sem OAuth dentro do WebView).
   - Em `production`, o app usa modo `strict`: nao usa o redirect default do Clerk e tenta somente callbacks nativos explicitamente allowlistados.
   - A ordem de `strict` e: `teller://oauth-native-callback`, `teller:///oauth-native-callback`, `teller://sso-callback`, `teller:///sso-callback`, `teller://callback`, `teller:///callback`.
   - Em `development/preview`, o app pode usar a estrategia de variantes para diagnostico com `EXPO_PUBLIC_NATIVE_REDIRECT_MODE=variants`.
   - O modo pode ser forçado por `EXPO_PUBLIC_NATIVE_REDIRECT_MODE=strict|variants`; o default e `strict` em `production` e `variants` fora de producao.
   - O modo `variants` tenta o redirect default do Clerk e depois a lista ordenada de callbacks nativos (`oauth-native-callback`, `sso-callback` e `callback`, com variacoes `://` e `:///`) para casar com a allowlist configurada na instância Clerk.
2. Com sessao nativa valida, o app solicita JWT assinado do Clerk (`teller_bridge`, com fallback para token padrao de sessao).
3. Nativo chama `POST /api/mobile/session/bridge` com `Authorization: Bearer <jwt>` e `x-handshake-id`.
4. API retorna apenas `bridgeUrl` para `/mobile-bridge?ticket=...&handshakeId=...` (sem devolver `ticket` separado no body).
5. WebView navega para `bridgeUrl` e a web cria sessao first-party. Durante esse passo, subframes `about:blank` criados pela stack Clerk/WebKit são permitidos somente quando o `mainDocumentURL` pertence a uma origem allowlistada; top-level `about:blank` continua bloqueado pela política de navegação.
6. Web publica `web.bridge_result` (sucesso/falha) e `web.auth_state` quando autenticada.
7. Quando web dispara logout, publica `web.logout_intent` e o nativo limpa a sessao Clerk.

## Abertura visual e splash (Issue #983)

- A arquitetura continua sendo Expo wrapper + WebView: a UI financeira autenticada permanece web-rendered.
- `apps/mobile/App.tsx` controla `expo-splash-screen` em escopo global com `preventAutoHideAsync()` e fade curto. A política de hide passa por `decideSplashHideStrategy` (`apps/mobile/src/splash/splash-hide-controller.ts`), que mapeia o estado para `hide_now | wait_for_webview | wait`:
  - `hide_now` (esconde imediatamente): bootstrap failure, tela nativa de login pronta, ou `nativeAuthEnabled === false`.
  - `wait_for_webview` (Issue #1003): caminho autenticado com `webAppUrl` definido — o splash só é escondido após o primeiro `onLoadEnd` do WebView cuja URL bate com a origem do web app (`urlOriginMatches`), evitando flash branco entre splash colorido e a primeira pintura. Um fallback de `SPLASH_WEBVIEW_FALLBACK_MS = 3000` ms libera o splash caso o `onLoadEnd` não dispare.
  - `wait`: superfície substituta ainda não está pronta.
- Eventos de log emitidos pelo controle do splash: `splash.hide_fallback` (timer de 3 s disparou) e `splash.hide_failed` (falha no `SplashScreen.hideAsync`).
- `apps/mobile/assets/splash-icon.png` permanece o PNG editável manualmente; alterações de arte precisam de rebuild/reinstall nativo para atualizar assets gerados.
- `OpeningOverlay` (`apps/mobile/src/ui/opening-overlay.tsx`) é apenas uma camada nativa sobre o WebView. Ela não substitui a arquitetura web.
- Estados visuais do overlay:
  - `checking_session`: shell de home Teller com logo, avatar skeleton, botão Teller mock e skeletons de conteúdo.
  - `bridging`: mesmo shell, sem spinner, enquanto a bridge navega/autentica.
  - quando a web confirma sessão autenticada (`web.bridge_result success` ou `web.auth_state=true` aceito), o overlay faz fade out e o WebView fica interativo.
  - quando a sessão nativa não existe ou é forçada para login, o overlay sai e a tela nativa de login aparece.
- O fluxo normal de abertura/login-return não usa `ActivityIndicator` nativo nem spinner fullscreen web; a home skeleton protege dados sensíveis enquanto a sessão/dados carregam.
- `withAuth` renderiza `HomeLoadingSkeleton` enquanto `useUser().isLoaded === false` **e** durante a transição não autenticada (`isLoaded && !isSignedIn`), enquanto o `useEffect` despacha `router.replace("/sign-up")`. Em ambos os casos, preserva layout, logo, botão Teller e avatar skeleton sem expor dados protegidos.
- `UserNav` mantém o espaço do avatar com skeleton enquanto Clerk ainda não carregou.

## Autenticacao backend dual-channel (Issue #518)

- Rotas protegidas de fase 1 aceitam dois canais de autenticacao:
  - `web_session`: sessao cookie-based do Clerk (comportamento web atual, sem mudanca de payload de sucesso).
  - `mobile_bearer`: `Authorization: Bearer <jwt>` validado no backend com `verifyToken`.
- Ordem de resolucao:
  1. Tenta sessao web via Clerk.
  2. Se nao houver sessao web, avalia Bearer token.
- Regras de validacao do Bearer:
  - Aceita somente quando `teller_bridge === true`.
  - Resolucao de `userId` segue dois caminhos:
    - Se `sub` ja for um `user_*`, o backend usa `sub` diretamente.
    - Se `sub` nao for `user_*`, o backend tenta resolver via `sid` com Clerk Session API.
  - Rejeita token malformado/expirado/invalido, sem bridge claim, sem subject valido ou sem resolucao valida de sessao.
- Mapeamento de rejeicao (fase 1):
  - `401`: credencial ausente/malformada/invalida, usuario local inexistente ou sessao web ausente.
  - `403`: token valido, mas sem permissao para caminho mobile bearer (ex.: sem `teller_bridge` ou sem subject resolvivel).
  - `500`: configuracao de servidor ausente para validacao bearer (ex.: `CLERK_SECRET_KEY`).
- Observabilidade de autenticacao:
  - Sentry com tags `auth.channel`, `auth.failure_code` e `api.route_group`.
  - Logs internos registram apenas decisao de caminho/categoria de rejeicao (sem JWT, `sid`, ticket ou claims brutas).

## Recuperacao web na bridge page

- Se `/mobile-bridge` nao recebe `ticket`, ou se o sign-in por `ticket` falha, a pagina entra em estado de recuperacao visual.
- A rota `POST /api/mobile/session/bridge` assina o handshake com HMAC-SHA256 usando `MOBILE_BRIDGE_SIGNING_SECRET` (env var server-only, obrigatório) e inclui `expectedClerkId` e `bridgeSig` na URL da bridge. `bridgeSig` é a prova de que a URL foi emitida pelo servidor — sem ela, a bridge page rejeita qualquer sign-out preventivo.
  - O payload assinado é `{window_5min}:{handshakeId}:{expectedClerkId}`. O servidor aceita a janela atual e a anterior para tolerar races de virada de janela.
  - Verificacao de assinatura ocorre via `POST /api/mobile/session/bridge/verify` (endpoint público, com rate-limit por IP de 20 req/60s e validacao de comprimento dos parametros).
- Depois de `setActive`, `/mobile-bridge` consulta `GET /api/me` e só emite `web.bridge_result success` quando o `user.clerkId` retornado pelo backend corresponde ao `expectedClerkId`.
- Se já existe sessao web ativa com `userId` diferente de `expectedClerkId`, `/mobile-bridge` verifica a assinatura `bridgeSig` antes de fazer sign-out preventivo. Se a assinatura for inválida, emite `ticket_invalid` sem sign-out.
- Em divergencia de identidade, a ponte falha fechada com `reasonCode=identity_mismatch`, nao renderiza o app autenticado, registra telemetria com hashes/sanitizados e mostra apenas a acao `Tentar novamente`.
- Quando não há `ticket`, mas o usuário já está autentificado (geralmente porque o OAuth acabou de criar a sessao web), a ponte emite `web.bridge_result` com `success` e redireciona para `/` sem recriar a UI de recuperacao.
- O estado de recuperacao exibe branding Teller e duas acoes explicitas de login social:
  - `Entrar com Google` -> `oauth_google`
  - `Entrar com Apple` -> `oauth_apple`
- As duas acoes disparam `signIn.authenticateWithRedirect` no proprio contexto web, com retorno para `/mobile-bridge?handshakeId=...`.
- Quando o retorno OAuth conclui com sessao ativa (mesmo sem `ticket`), a bridge emite `web.bridge_result` com `success` e redireciona para `/`.
- Falhas OAuth mantem mensagem generica em PT-BR para usuario e logs tecnicos em ingles sem PII.

## Politica de refresh e recuperacao (PR2)

- Ao voltar para foreground (`AppState -> active`), o app executa `refresh_check_started` e decide se precisa re-bridge com base em `lastSyncedAt` (janela minima de 60s), mas ignora refresh quando a web ja reportou estado autenticado estavel.
- Se a web publica `web.auth_state=false` enquanto a sessao nativa ainda existe, o app agenda `session_desync_detected` apos uma janela de carencia de **1500ms** (`LOGOUT_DESYNC_GRACE_MS`). Durante o delete-account / logout normal o `web.auth_state=false` chega ~milissegundos antes do `web.logout_intent`; quando o `web.logout_intent` chega primeiro ele limpa a sessao nativa (`signOutNative`) e cancela o timer (`auth_bridge.desync_grace_resolved`), evitando rebridge supérfluo e ruido no Sentry. Se a janela expira com `hasNativeSession=true` (desync real, sem logout_intent), entao `session_desync_detected` dispara + rebridge automatico.
- Se a web publica `web.auth_state=true` durante uma sessao nativa, o app só considera o estado sincronizado quando o evento traz `clerkId` compatível com a identidade esperada do handshake. Sem identidade resolvida, o app aguarda `web.bridge_result`; com mismatch, força reautenticacao.
- Rebridge de recuperacao usa retry limitado com backoff exponencial:
  - tentativas maximas: 2 retries apos a primeira falha;
  - backoff: 1200ms, 2400ms (cap 8000ms).
- Eventos `web.auth_state` equivalentes dentro da mesma janela (4s) sao deduplicados para evitar storm de reprocessamento.
- Se o budget de retry esgotar (ou falha nao-retryable), o estado vira falha terminal deterministica (`RECOVERY_EXHAUSTED`).
- Em falha terminal de handshake inicial ou `web_ready` (incluindo timeout de bridge), o app força saida da sessao nativa e vai direto para `login_required` sem tela intermediaria de acoes.
- Em recovery por foreground/desync, o app tenta re-bridge automatico dentro do budget; quando o budget esgota ou a falha nao e retryable, tambem força saida e vai para `login_required`.
- Quando a web emite `web.app_stuck`, o app marca `failureKind=web_stuck`, registra `web_app_stuck_after_bridge` no Sentry e usa a politica de UI terminal sem expor tela manual de sincronizacao. Esse caminho nao revoga a sessao nativa diretamente.
- Quando a web sinaliza logout/expiracao e nao existe sessao nativa, o app entra direto em estado logged-out estavel sem restart.

## Consent callback deep-link (Issue #519)

### Objetivo

- Evitar consentimento Open Finance dentro do WebView.
- Abrir autorizacao no browser do sistema e retornar ao app por deep-link deterministico.
- Impedir side effects duplicados quando callback/deep-link e reaberto.

### Fluxo

1. Web cria consentimento e emite `web.open_finance_consent_start` quando roda em `ReactNativeWebView`.
2. Expo recebe o evento e abre `authorizationUrl` com `expo-web-browser` (browser do sistema).
3. Provider retorna para `/nova-conexao/callback` (web intermediaria).
4. A pagina de callback normaliza payload (`consentId`, `state`, `outcome`) e tenta `teller://open-finance-callback?...`.
   - Tentativa de deep-link ocorre apenas quando o user-agent corresponde a dispositivo movel (`iphone|ipad|ipod|android`); em outros casos, segue fallback web seguro.
5. Expo recebe deep-link, valida `resumeUrl` (mesma origem da web app), aplica dedupe por `consentId + state`, e recarrega WebView para URL de resume.
6. Web completa sincronizacao/UX final:
   - `success` -> sincroniza consentimentos e navega para `/conexoes-bancos`;
   - `cancelled` -> estado seguro com CTA de nova tentativa;
   - `invalid_state|expired_state|timeout|provider_error` -> estado seguro com orientacao de retry.

### Idempotencia (mobile)

- Chave de idempotencia: `consentId + ":" + state`.
- Logs usam apenas hash da chave (`callbackKeyHash`), nunca a chave em claro.
- Persistencia: AsyncStorage com TTL de 24h (`open_finance_consent_resume_keys_v1`).
- Reabertura do mesmo callback/deep-link dentro da TTL gera `resume_deduped` e evita duplicar transicoes.

### Idempotencia (web callback relay)

- A pagina `/nova-conexao/callback` aplica dedupe adicional em `localStorage` com TTL de 24h (`open_finance_callback_processed_keys_v1`).
- Objetivo: evitar reprocessamento no relay web quando o callback e reaberto no navegador.
- O dedupe web nao substitui o dedupe mobile (AsyncStorage); as duas camadas sao complementares.

## Endpoint GET /api/me

Usado exclusivamente pela bridge page para verificar a identidade do usuário web depois do `setActive`.

- **Auth:** requer sessão web ativa (cookie Clerk). Retorna `401` sem sessão.
- **Resposta (200):** `{ user: { clerkId: string } }` — apenas `clerkId` é retornado; nenhum campo PII adicional é exposto.
- **Resposta (401) com body JSON `{ error: "unknown_user" }`:** identidade Clerk válida porém sem `User` row no DB local (estado natural de um cadastro novo via OAuth, ou pós-exclusão de conta). O bridge page lê esse body e emite `web.bridge_result {status:"success", reasonCode:"needs_setup"}` para o nativo, depois redireciona o WebView para `/welcome` que provisiona a `User` via `POST /api/users/setup`.
- **Resposta (500):** `{ error: "identity_missing" }` — `clerkId` ausente ou nulo após autenticação (indica estado Clerk inconsistente).
- **Timeout no cliente:** a bridge page usa `IDENTITY_CHECK_TIMEOUT_MS = 10 000 ms` (menor que o `BRIDGE_SIGN_IN_TIMEOUT_MS = 15 000 ms`), pois é uma requisição same-origin sem round-trip externo.
- **Implementação:** `src/app/api/me/route.ts` via `requireUser({ routeGroup: "me" })` em `src/lib/auth-helpers.ts`. O 401 `unknown_user` é retornado como `NextResponse.json({error:"unknown_user"}, {status:401})`; outros 401 dessa função permanecem com body de texto plano via `buildAuthErrorResponse`.

## Reason codes do `web.bridge_result`

`src/lib/mobile-bridge-events.ts` e `apps/mobile/src/bridge/contracts.ts` definem o union `BridgeResultReasonCode`:

| Código              | Quem emite                                                  | Significado                                                                                                                                              |
| ------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ticket_missing`    | bridge page                                                 | A URL chegou sem `ticket`.                                                                                                                               |
| `ticket_invalid`    | bridge page                                                 | `signIn.create({strategy:"ticket"})` falhou com erro de ticket inválido.                                                                                 |
| `ticket_expired`    | bridge page                                                 | Ticket expirado (Clerk retorna código com `expired`).                                                                                                    |
| `ticket_incomplete` | bridge page                                                 | `signIn.create` retornou sem `createdSessionId`.                                                                                                         |
| `clerk_unavailable` | bridge page                                                 | Clerk não carregou em tempo, falhou rede ou retornou `identity_check_failed:<status>`.                                                                   |
| `identity_mismatch` | bridge page                                                 | `expectedClerkId` da URL não bate com `/api/me`, ou veio ausente e detectamos sessão residual na rota "already signed in".                               |
| `needs_setup`       | bridge page                                                 | Sucesso parcial: Clerk autenticou mas `/api/me` retornou `unknown_user`. Native deve manter overlay enquanto WebView navega para `/welcome` (CPF setup). |
| `unknown`           | bridge page                                                 | Erro inesperado.                                                                                                                                         |
| `retry_requested`   | bridge page (`emitBridgeFailure` em paths de retry manual). |                                                                                                                                                          |
| `reauth_requested`  | nativo (forceReauthenticate).                               |                                                                                                                                                          |

## URL base confiavel da ponte

- Para gerar `bridgeUrl` com origem confiavel em producao, configure `APP_BASE_URL` no servidor (ou `NEXT_PUBLIC_APP_URL` como fallback).
- A rota nao usa cabecalhos encaminhados (`x-forwarded-host`/`x-forwarded-proto`) para montar URL com token.
- `MOBILE_BRIDGE_SIGNING_SECRET` é obrigatório para operacao da bridge: sem ele, `POST /api/mobile/session/bridge` lança excecao na criacao do ticket. Configure com um valor aleatório de no mínimo 32 caracteres, diferente por ambiente.

## Rotacao do `MOBILE_BRIDGE_SIGNING_SECRET`

O ticket de bridge usa janelas HMAC de 5 min (`WINDOW_SECONDS = 300` em `src/lib/mobile-bridge-signing.ts`) e `verifyBridgeHandshake` aceita a janela atual **e a anterior** para tolerar virada de janela. Isso significa que a vida util efetiva de uma assinatura pode chegar a **2 × 5 min = 10 min** (no pior caso, sig emitida no inicio da janela anterior). Trocar o segredo diretamente invalida todos os tickets ainda dentro dessa janela (`auth_denied` em massa). Para rotacionar sem interrupcao visivel, use o segredo opcional `MOBILE_BRIDGE_SIGNING_SECRET_PREVIOUS`:

- `signBridgeHandshake` sempre usa `MOBILE_BRIDGE_SIGNING_SECRET` (atual).
- `verifyBridgeHandshake` aceita `bridgeSig` valida contra `MOBILE_BRIDGE_SIGNING_SECRET` **ou** `MOBILE_BRIDGE_SIGNING_SECRET_PREVIOUS` (quando configurado), dentro da janela efetiva de até 10 min.
- Sem `_PREVIOUS` configurado (ou vazio/igual ao atual), o comportamento e identico ao anterior.

Runbook (Vercel, por ambiente):

1. Setar `MOBILE_BRIDGE_SIGNING_SECRET_PREVIOUS = <segredo atual>`.
2. Setar `MOBILE_BRIDGE_SIGNING_SECRET = <novo segredo>` (≥ 32 chars aleatorios, diferente do anterior).
3. Aguardar ≥ 11 minutos (janela efetiva de até 10 min + 1 min de margem) para que todos os tickets emitidos com o segredo antigo expirem naturalmente.
4. Remover `MOBILE_BRIDGE_SIGNING_SECRET_PREVIOUS`.

Em caso de leak suspeito, o passo 3 pode ser reduzido — qualquer ticket emitido com o segredo vazado expira em ≤ 10 min de qualquer forma. O `_PREVIOUS` so existe para evitar `auth_denied` durante a transicao programada.

## Regras de parsing e resiliencia

- Toda mensagem recebida da web passa por `parseBridgeEventFromWeb`.
- Payload invalido, versao incorreta ou `type` desconhecido retorna `null`.
- Mensagens desconhecidas sao ignoradas sem crash.
- Handshake concorrente e bloqueado por lock de orquestracao (`inFlight`).
- Enquanto a ponte nao gera `bridgeUrl`, o app nativo mantém o overlay de abertura com skeleton de home, sem spinner.
- Cada etapa do handshake possui timeout defensivo; se token/bridge ticket travar, o app finaliza em `login_required` (sem spinner infinito).
- O timeout de espera por evento web da bridge e de 15s (`BRIDGE_WEB_EVENT_TIMEOUT_MS=15000`) para reduzir tempo de erro percebido.
- Esse timeout nativo (15s) cobre o guard web-side de stuck (8s), garantindo fallback nativo mesmo quando o evento nao chega.
- Durante recovery, retries sao agendados com budget finito e timeout limpo ao concluir/logout.
- Quando a web emite `web.app_stuck`, o app marca `failureKind=web_stuck`, registra `web_app_stuck_after_bridge` no Sentry e remove a tela intermediaria de acoes; a revogacao da sessao nativa permanece restrita aos caminhos de falha terminal/recovery exaurido.

## BridgeTimeoutGuard (cold start self-heal)

- Componente web `src/components/bridge-timeout-guard.tsx`, montado em `src/components/layout.tsx` **fora** da Suspense boundary.
- Ativo somente quando `window.ReactNativeWebView` está definido (dentro do WebView iOS).
- Inicia timer de 8 segundos no mount. Se `isLoaded` do Clerk permanecer `false` ao fim do timer, o componente:
  1. Captura Sentry `web_app_stuck_after_bridge` (level `error`) com `waitedMs` e `pathname`.
  2. Emite `web.app_stuck` ao nativo via `postMessage`.
- Timer é cancelado no unmount (render bem-sucedido = não travado).
- O handler nativo de `web.app_stuck` (implementado em #934) executa reload completo do WebView.
- Nomes de eventos centralizados em `src/lib/mobile-bridge-observability.ts`:
  - `SENTRY_WEB_APP_STUCK = "web_app_stuck_after_bridge"`
  - `SENTRY_CLERK_SLOW_INIT = "clerk_slow_init_in_webview"`
  - `POSTHOG_MOBILE_BRIDGE_DASHBOARD_MOUNTED = "mobile_bridge_dashboard_mounted"`

## Observabilidade

- Logs internos (mobile): `init`, `native_login_started`, `native_login_success`, `native_login_cancelled`, `native_login_failed`, `ticket_requested`, `bridge_navigation`, `web_authenticated`, `logout_sync_started`, `logout_sync_done`, `logout_sync_failed`, `refresh_check_started`, `refresh_check_skipped`, `session_desync_detected`, `recovery_retry_scheduled`, `recovery_success`, `recovery_terminal_failure`. Os eventos de login nativo incluem `provider` (`google` ou `apple`).
  - Logs adicionais do fluxo unificado: `auth_bridge.app_open_auth_attempt`, `auth_bridge.auth_success_latency`, `auth_bridge.web_event_timeout`, `auth_bridge.login_required_transition`, `auth_bridge.identity_expected`, `auth_bridge.identity_mismatch_detected` e `auth_bridge.web_auth_state_waiting_for_identity`.
- Logs internos (consent flow #519): `consent_start`, `deep_link_opened`, `callback_received`, `resume_started`, `resume_deduped`, `resume_completed`, `resume_failed`.
  - Incluir somente: `callbackKeyHash` e metadados de rota sanitizados (`pathname` + chaves de query), sem payload sensivel.
- Sentry (web — cold start): `web_app_stuck_after_bridge` (error) quando `BridgeTimeoutGuard` dispara; `clerk_slow_init_in_webview` (warning) quando Clerk demora mais de 3 s para inicializar dentro do WebView. Ambos incluem `elapsedMs`/`waitedMs` e são gated por `window.ReactNativeWebView`.
- PostHog (web): `mobile_bridge_dashboard_mounted` no primeiro render bem-sucedido do dashboard após o bridge (gated por `window.ReactNativeWebView`). Permite confirmar em produção que a navegação SPA pós-bridge está resolvendo corretamente.
- PostHog (mobile): eventos privacy-safe do fluxo de abertura/bridge via `apps/mobile/src/observability/posthog.ts`, habilitados apenas quando há `EXPO_PUBLIC_POSTHOG_KEY` e o profile é `preview` ou `production`:
  - `mobile_opening_overlay_shown` com `{ state, platform, profile }`.
  - `mobile_opening_overlay_hidden` com `{ reason, elapsed_ms, platform, profile }`.
  - `mobile_bridge_ready` com `{ trigger, elapsed_ms, platform, profile }`.
  - `mobile_bridge_failed` com `{ failure_kind, trigger, platform, profile }`.
  - Nunca enviar tokens, URLs brutas de bridge, email, CPF ou dados transacionais.
- Sentry (mobile): falhas do handshake/logout e recovery com tags `platform`, `auth_stage`, `failure_kind`; falhas de login nativo incluem `provider` (`google` ou `apple`) quando aplicavel.
  - Mismatch de identidade captura `mobile_auth_identity_mismatch` com tags `auth.channel=mobile_bridge`, `bridge.correlation_id`, `env`, `route_group` e extras `expectedClerkIdHash`, `resolvedClerkIdHash`. Esses hashes sao ofuscacao (salt publico via `NEXT_PUBLIC_BRIDGE_HASH_OBFUSCATION_SALT`/`EXPO_PUBLIC_BRIDGE_HASH_OBFUSCATION_SALT`), nao anonimizacao criptografica — configurar data-scrubbing no Sentry para esses campos e a defesa primaria contra PII (Settings → Security → Data Scrubbing).
  - Consent callback (#519): erros de parse/shape/deep-link/resume com tags obrigatorias:
    - `flow=open_finance_consent`
    - `channel=mobile`
    - `stage` (`consent_start|deep_link_opened|callback_received|resume_started|resume_deduped|resume_completed|resume_failed`)
    - `outcome` (`success|cancelled|invalid_state|expired_state|timeout|provider_error|unknown`)
  - Login nativo tambem grava breadcrumb `mobile.auth.native_login` por tentativa de `startSSOFlow`, com metadados sanitizados: `provider`, `profile`, `nativeRedirectMode`, `redirectCandidateIndex`, `selectedRedirectUrl`, `clerkInstanceHost`, `publishableKeyPrefix`, `bundleId`, `scheme`, `authSessionType`, `hasCreatedSessionId`, `hasSetActive`, `errorClass`.
  - Excecoes de login nativo sao classificadas em `redirect_configuration`, `provider_configuration`, `flow_cancelled`, `incomplete_result`, `unexpected_error`.
  - Tags para triagem em TestFlight: `mobile.auth.native.provider`, `mobile.auth.native.profile`, `mobile.auth.native.redirect_mode`, `mobile.auth.native.redirect_candidate_index`, `mobile.auth.native.auth_session_type`, `mobile.auth.native.error_class`.
  - Extras para diferenciar falha de callback vs falha de provider: `mobile.auth.native.has_created_session_id`, `mobile.auth.native.has_set_active`, `mobile.auth.native.selected_redirect_url`, `mobile.auth.native.clerk_instance_host`, `mobile.auth.native.publishable_key_prefix`, `mobile.auth.native.bundle_id`, `mobile.auth.native.scheme`.
  - `session_desync_detected`
  - `refresh_rebridge_failed`
  - `refresh_rebridge_exhausted`
- Sem logs de token/ticket/sessao em texto claro.
- Comportamento atual do diagnostico visual: em falha de `Entrar com Google/Apple`, a tela exibe `debugId` em producao e, fora de producao, tambem exibe `errorClass` + contexto sanitizado (`profile`, `nativeRedirectMode`, `redirectCandidateIndex`, `selectedRedirectUrl`, `clerkInstanceHost`, `publishableKeyPrefix`, `bundleId`, `scheme`, `redirectUrl`, `redirectUrlCandidates`, `clerkErrorCode`, `authSessionType`, `message`).
- Guardrail de startup: em `production`, se o modo efetivo nao for `strict`, o app registra falha de bootstrap visivel e deixa o diagnostico da tela explicito para evitar builds "quase certos".

## Checklist operacional TestFlight (native sign-in)

- App config: `apps/mobile/app.json` com `scheme: "teller"` e `ios.bundleIdentifier: "com.useteller.app"`.
- Runtime profile: `apps/mobile/eas.json` define `EXPO_PUBLIC_APP_PROFILE` em `preview/production` e URLs de web app coerentes.
- Redirect strategy: `EXPO_PUBLIC_NATIVE_REDIRECT_MODE=strict|variants` deve estar alinhado ao perfil e, em `production`, permanecer `strict`.
- Clerk Native API: Native Application iOS cadastrada com Team ID + Bundle ID corretos.
- Clerk Social Connections: Google + Apple com credenciais nativas publicadas para o app iOS.
- Redirect/callback allowlist no provider e Clerk cobrindo callback nativo (`teller://oauth-native-callback`, `teller:///oauth-native-callback`, `teller://sso-callback`, `teller:///sso-callback`, `teller://callback` e `teller:///callback`).
- Evidencia Sentry: um erro reproduzido de login nativo deve trazer `errorClass` + `redirectCandidateIndex` para decidir se o bloqueio é de callback/redirect ou configuração de provider.
