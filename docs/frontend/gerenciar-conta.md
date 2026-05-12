# Página `/gerenciar-conta`

Página dedicada (web + WebView mobile) para que o usuário gerencie a própria conta. Acessível pelo menu da foto de perfil em `src/components/user-nav.tsx` → "Gerenciar conta".

## Arquivos

- `src/app/gerenciar-conta/page.tsx` — componente da página.
- `src/app/gerenciar-conta/page.test.tsx` — testes de render, navegação e fluxo de exclusão (caminho feliz, WebView, erro).

## Estrutura visual

Usa o mesmo template das páginas internas com back button (ex.: `/notifications`):

- `<Layout showTellerButton={false}>` (sem TellerButton no rodapé porque essa página não é home).
- `<TitleHeader titleText="Gerenciar conta" backButtonFunction={() => router.push("/")}>` → ícone `ArrowLeft` em círculo branco com borda, canto superior esquerdo.
- Dois botões empilhados full-width:
  1. **Editar perfil** (primary, azul) → `useClerk().openUserProfile()` abre o modal hosted do Clerk.
  2. **Excluir Conta** (outline branco) → abre `<Drawer>` de confirmação.

## Drawer de confirmação (dois passos)

Para evitar exclusão acidental ou abuso de sessão comprometida (CWE-620 / CWE-862), o drawer força um **step-up auth** via reverificação Clerk antes de chamar `user.delete()`. O fluxo tem dois passos dentro do mesmo drawer.

### Passo 1 — `warn`

- Título: **Excluir conta**.
- Descrição: aviso de irreversibilidade + nota de que será enviado um código de verificação por email.
- Sticky footer:
  - **Cancelar** (primário) — fecha o drawer e reseta estado.
  - **Continuar** (outline, `aria-label="Excluir conta — continuar"`) — dispara `requestVerificationCode()` e avança para o passo `verify`.

### Passo 2 — `verify`

- Descrição mostra o email para onde o código foi enviado (`user.primaryEmailAddress.emailAddress`).
- Body do drawer: `<Input>` para o código (`one-time-code`, `inputMode="numeric"`, `aria-label="Código de verificação"`), mensagem de erro inline (`role="alert"`) e link **Reenviar código**.
- Sticky footer:
  - **Cancelar** — fecha o drawer e reseta estado.
  - **Excluir Conta** (`aria-label="Excluir conta — confirmar"`) — chama `handleConfirmDelete`.

## Step-up auth (reverificação de sessão)

Usa a API experimental de sessão do Clerk JS (disponível em `@clerk/clerk-react` 5.12 sob prefixo `__experimental_`). Não foi possível usar `useReverification` porque o hook só existe a partir de `@clerk/nextjs` 7.x, e o app está em 5.7.5.

`requestVerificationCode()`:

1. `session.__experimental_startVerification({ level: "firstFactor" })` — cria/retoma o desafio de reverificação no Clerk e retorna os fatores suportados.
2. Procura o fator `email_code` em `supportedFirstFactors`; se ausente, lança erro (caso defensivo — usuários social-only já vêm com email associado).
3. `session.__experimental_prepareFirstFactorVerification({ strategy: "email_code", emailAddressId })` — envia o código por email.
4. Em falha: toast `"Não foi possível enviar o código"` + Sentry tag `gerenciar-conta/reverification_prepare`, drawer permanece em `warn`.

`handleConfirmDelete()`:

1. Trim do código; vazio → erro inline `"Digite o código enviado por email."`.
2. `session.__experimental_attemptFirstFactorVerification({ strategy: "email_code", code })`:
   - `status === "complete"` → segue para o passo de exclusão.
   - Erro lançado ou status diferente → erro inline `"Código inválido. Tente novamente."` + Sentry tag `gerenciar-conta/reverification_attempt`; `user.delete()` **não** roda.

## Pipeline de exclusão (após reverificação OK)

Ordem importa para evitar race condition entre Clerk e cleanup nativo:

1. `user.delete()` — dispara o webhook `user.deleted` em `src/app/api/webhooks/clerk/route.ts`, que chama `deleteUserData(clerkId)` (`src/lib/delete-user.ts`) para cascade da `User` row, consents/tokens Open Finance, cartões, transações etc.
2. `signOut()` — best-effort; se Clerk já invalidou a sessão pelo delete, o erro é capturado em Sentry com tag `gerenciar-conta/post_delete_signout`, sem bloquear o fluxo.
3. `emitWebLogoutIntent("user")` — só agora avisa o app nativo (`src/lib/mobile-bridge-events.ts`) que o handler `web.logout_intent` em `apps/mobile/App.tsx` deve limpar `signOutNative()` + `clearWebViewSession()` + resetar bridge. Emitir antes do `user.delete()` causa 401 porque o native pode limpar os cookies de sessão durante o request.
4. Redirect:
   - **Desktop** (`window.ReactNativeWebView` ausente): `router.replace("/sign-up")`.
   - **Mobile WebView**: nenhum redirect web — o handler nativo de `web.logout_intent` reseta o `webAppUrl` para `""`, forçando `NativeSignInScreen`.

Erros de `user.delete()` são capturados em Sentry com tag `gerenciar-conta/user_delete`, mostram um toast `"Não foi possível excluir"` e o drawer fecha mantendo o usuário logado.

## Pós-exclusão e re-cadastro

Após a exclusão o mesmo usuário pode se cadastrar novamente com o mesmo email pelo mobile:

1. Native OAuth (Google/Apple) cria uma nova identidade Clerk.
2. Bridge handshake passa por `POST /api/mobile/session/bridge` que verifica o token e gera um ticket assinado.
3. WebView carrega `/mobile-bridge?ticket=...`, faz `signIn.create({strategy:"ticket"})`, chama `/api/me` que retorna **401 `{error:"unknown_user"}`** porque a `User` row ainda não existe.
4. A bridge page detecta `unknown_user` e emite `web.bridge_result {status:"success", reasonCode:"needs_setup"}` + `router.push("/welcome")`.
5. `/welcome` exibe o formulário de CPF; `POST /api/users/setup` cria a `User` row.

Ver `docs/mobile/auth-bridge.md` para detalhes do contrato do bridge e os reason codes.
