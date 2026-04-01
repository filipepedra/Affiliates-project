# Mobile Auth Bridge (#517 PR1)

## Objetivo

Sincronizar autenticacao nativa (Clerk Expo) e sessao web no WebView com handshake deterministico e logout bidirecional.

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

### Native -> Web

- `native.app_lifecycle`
  - `state: "active" | "inactive" | "background"`
- `native.session_hint`
  - `hasNativeSession: boolean`
- `native.auth_sync_stage`
  - `stage: "requesting_ticket" | "bridging" | "synced" | "failed"`

## Fluxo PR1

1. Se nao existir sessao nativa, o app exibe login nativo com Google via `useSSO` (browser seguro do sistema, sem OAuth dentro do WebView).
2. Com sessao nativa valida, o app solicita JWT assinado do Clerk (`teller_bridge`, com fallback para token padrao de sessao).
3. Nativo chama `POST /api/mobile/session/bridge` com `Authorization: Bearer <jwt>` e `x-handshake-id`.
4. API retorna apenas `bridgeUrl` para `/mobile-bridge?ticket=...&handshakeId=...` (sem devolver `ticket` separado no body).
5. WebView navega para `bridgeUrl` e a web cria sessao first-party.
6. Web publica `web.bridge_result` (sucesso/falha) e `web.auth_state` quando autenticada.
7. Quando web dispara logout, publica `web.logout_intent` e o nativo limpa a sessao Clerk.

## URL base confiavel da ponte

- Para gerar `bridgeUrl` com origem confiavel em producao, configure `APP_BASE_URL` no servidor (ou `NEXT_PUBLIC_APP_URL` como fallback).
- A rota nao usa cabecalhos encaminhados (`x-forwarded-host`/`x-forwarded-proto`) para montar URL com token.

## Regras de parsing e resiliencia

- Toda mensagem recebida da web passa por `parseBridgeEventFromWeb`.
- Payload invalido, versao incorreta ou `type` desconhecido retorna `null`.
- Mensagens desconhecidas sao ignoradas sem crash.
- Handshake concorrente e bloqueado por lock de orquestracao (`inFlight`).
- Enquanto a ponte nao gera `bridgeUrl`, o app nativo nao abre a tela web antiga de login; ele mostra estado de sincronizacao e retry explicito em caso de falha.
- Cada etapa do handshake possui timeout defensivo; se token/bridge ticket travar, o estado vai para falha recuperavel (sem spinner infinito).

## Observabilidade

- Logs internos (mobile): `init`, `native_login_started`, `native_login_success`, `native_login_cancelled`, `native_login_failed`, `ticket_requested`, `bridge_navigation`, `web_authenticated`, `logout_sync_started`, `logout_sync_done`, `logout_sync_failed`.
- Sentry (mobile): falhas do handshake/logout com tags `platform`, `auth_stage`, `failure_kind`.
- Sem logs de token/ticket/sessao em texto claro.

## Fora de escopo (fica para PR2)

- Refresh/rebridge em foreground.
- Politica de retry/backoff.
- Recuperacao automatica de expiracao de sessao.
- Dedupe de eventos equivalentes.
