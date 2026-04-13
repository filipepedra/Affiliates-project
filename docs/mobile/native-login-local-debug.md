# Native Login Local Debug (iOS)

## Objetivo

Iterar no login nativo (Google/Apple) localmente sem depender de envio contínuo ao TestFlight.

## Pré-requisitos

1. macOS com Xcode instalado.
2. iOS Simulator disponível.
3. Dependências instaladas:
   - Na raiz: `npm install`
   - No mobile: `npm --prefix apps/mobile install`
4. `apps/mobile/.env` configurado com:
   - `EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY`
   - `EXPO_PUBLIC_APP_PROFILE=development`
   - `EXPO_PUBLIC_WEBAPP_URL_DEVELOPMENT=http://<SEU_IP_LAN>:3000`

## Comandos rápidos

1. Backend web local:
   - `npm run dev`
2. Worker local (Inngest):
   - `npx inngest-cli@latest dev -u http://localhost:3000/api/inngest`
3. Expo LAN:
   - `npm run mobile:start:lan`
4. Build iOS Release no simulador (mais próximo de standalone):
   - `npm run mobile:ios:release`
5. Logs do app no simulador:
   - `npm run mobile:ios:logs`
6. Testes de deep link:
   - `npm run mobile:deeplink:oauth-native`
   - `npm run mobile:deeplink:sso`

## Fluxo recomendado de debug local

1. Suba web + inngest + expo.
2. Rode `npm run mobile:ios:release` para abrir app standalone no simulador.
3. Tente `Entrar com Google`.
4. Se falhar, capture:
   - painel de diagnóstico da própria tela de login;
   - saída do comando `npm run mobile:ios:logs`;
   - saída do Metro (`npm run mobile:start:lan`).
5. Execute os dois comandos de deep link para validar `scheme`.
6. Compartilhe os logs/capturas para iterar no código sem nova rodada TestFlight.

## Como interpretar rápido o painel de diagnóstico

1. `errorClass=redirect_configuration`:
   - foco em `redirectUrl` e `candidate[...]`.
2. `clerkErrorCode` preenchido:
   - indica erro categorizado do Clerk (use como pivô principal).
3. `authSessionType=error`:
   - falha antes de `createdSessionId`, normalmente configuração/redirect/provider.

## Limites do debug local

1. Simulador não replica 100% o ambiente de TestFlight/App Store (assinatura/distribuição/políticas de provider).
2. A validação final continua sendo em device físico distribuído (internal/TestFlight).
3. Mesmo assim, local reduz a maior parte das iterações de código e observabilidade.
