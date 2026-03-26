# Mobile Auth Bridge (Prep for #517)

## Objetivo

Definir um contrato estavel de mensagens entre WebView e camada nativa para permitir a implementacao do handshake de autenticacao no #517 sem refatorar a base do wrapper.

## Contrato atual

- Local: `apps/mobile/src/bridge/contracts.ts`
- Versao: `"1.0"`

### Web -> Native

- `web.auth_state`
  - `authenticated: boolean`
- `web.logout_intent`
  - `reason?: "user" | "expired" | "unknown"`

### Native -> Web

- `native.app_lifecycle`
  - `state: "active" | "inactive" | "background"`
- `native.session_hint`
  - `hasNativeSession: boolean`

## Regras de parsing

- Toda mensagem recebida da web passa por `parseBridgeEventFromWeb`.
- Payload invalido, versao incorreta ou `type` desconhecido retorna `null`.
- Mensagens desconhecidas sao ignoradas sem crash.

## Fora de escopo nesta fase

- Login nativo Clerk completo.
- Rebridge automatico por token/session.
- Exchange de credenciais/tokens.

Esses pontos ficam para #517.
