# Mobile Auth Bridge (Expo + Clerk)

## Objetivo

O app mobile funciona como um wrapper do web app. Para evitar logins quebrados dentro da WebView, o login acontece nativamente via Clerk Expo e a sessão web é estabelecida por um bridge server-to-server. Assim o usuário entra uma vez no app e a WebView já carrega logada.

## Visao geral do fluxo

1) O app mobile autentica com Clerk (Google/Apple ou demo login).
2) O app mobile gera um JWT curto usando o template `mobile_bridge`.
3) O app chama `POST /api/mobile/session/bridge` com `Authorization: Bearer <jwt>`.
4) O backend valida o JWT, cria um sign-in token do Clerk e responde com `bridgeUrl`.
5) A WebView abre `/mobile-bridge?ticket=...`, que consome o ticket e cria a sessao web.
6) Se a WebView cair em `/demo-login` ou `/sign-in`, o app reexecuta o bridge automaticamente.

## Componentes

- Mobile (Expo):
  - `mobile/src/screens/AuthScreen.tsx`: login nativo (Google/Apple + demo email/senha).
  - `mobile/src/screens/WebWrapper.tsx`: WebView com re-bridge e retry.
  - `mobile/src/lib/bridge.ts`: chamada do endpoint bridge.
- Web (Next.js):
  - `src/app/api/mobile/session/bridge/route.ts`: valida JWT e gera sign-in token.
  - `src/app/mobile-bridge/page.tsx`: consome o ticket e estabelece a sessao web.

## Configuracao Clerk

- Habilitar Native Applications.
- Redirect URL: `teller://sso-callback`.
- Habilitar Google e Apple para nativo.
- JWT template `mobile_bridge` com TTL 5 minutos e claim `teller_bridge: true`.

## Variaveis de ambiente (mobile)

- `EXPO_PUBLIC_WEB_BASE_URL`: base do web app (prod ou dev).
- `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY`: chave publishable do Clerk.
- `EXPO_PUBLIC_POSTHOG_KEY` e `EXPO_PUBLIC_POSTHOG_HOST`: analytics.

## Observacoes de seguranca

- O JWT do mobile deve ser curto e de uso unico.
- O sign-in token do Clerk expira rapidamente (300s).
- Nunca enviar tokens em analytics ou logs.

## Troubleshooting

- Se a WebView abrir `/demo-login` repetidamente, verifique:
  - JWT template e claim `teller_bridge`.
  - `CLERK_SECRET_KEY` no backend.
  - Base URL configurada no app mobile.
- Se o login social nao abre, confirme o redirect `teller://sso-callback` no Clerk e o esquema no `app.json`.
