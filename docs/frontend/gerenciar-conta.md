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
  - **Cancelar** — fecha o drawer e reseta estado. Continua habilitado enquanto o código está sendo enviado (`isSendingCode`); só é desabilitado durante `user.delete()` em curso.
  - **Excluir Conta** (`aria-label="Excluir conta — confirmar"`) — chama `handleConfirmDelete`. Desabilitado enquanto o input do código estiver vazio.
- Botão **Reenviar código** (`<button type="button">`, não um link) abaixo do input. Após cada envio bem-sucedido o botão entra em cooldown de **30 s** com o label `Reenviar (00:SS)` decrementando a cada segundo. Quando o cooldown chega a zero o label volta a `Reenviar código` e o botão se reabilita.
- Mensagem inline `Código Reenviado` (`role="status"`) aparece por 3 s após cada reenvio bem-sucedido.

### Bypass para conta de revisão de loja (App Review)

Para o email **`reviewuseteller@gmail.com`** o fluxo OTP é **ignorado**: o passo `verify` não é alcançado e o pipeline `user.delete()` → `signOut()` → `emitWebLogoutIntent("user")` → redirect roda direto a partir do botão "Excluir Conta" do passo `warn` (que muda o label para `Excluir Conta` quando a conta de bypass é detectada). A descrição do drawer também muda para "Conta de revisão detectada — a exclusão será feita sem código de verificação." Esse atalho existe exclusivamente para os reviewers de Apple/Google poderem exercitar a operação sem precisar acessar a inbox da conta. A string com o email vive em `REVIEW_BYPASS_EMAIL` (`src/app/gerenciar-conta/page.tsx`); manter sincronizada com as credenciais documentadas na submissão da App Store.

**Hardening do bypass**: a comparação só passa se o `verification.status` do `primaryEmailAddress` for `"verified"` no objeto da sessão Clerk. Email puro seria trivialmente spoofável; exigir o status de verificação da Clerk eleva a barra para "atacante controla o inbox", o que está fora do modelo de ameaça.

Por que **não** pinar a um `userId` (alternativa considerada e rejeitada): a conta de revisão é criada e excluída a cada ciclo de App Review para exercitar justamente o fluxo de delete, então o `userId` da Clerk rotaciona enquanto o email permanece fixo. Pinar a `userId` exigiria re-provisionar uma env var a cada submissão. Clerk impõe unicidade de email na instância — manter a conta de revisão proativamente provisionada elimina a janela em que outro usuário poderia "reivindicar" esse email.

### Limite de tentativas (CWE-307)

Após **`MAX_OTP_ATTEMPTS = 5`** tentativas inválidas, `handleConfirmDelete` reseta o drawer para o passo `warn`, limpa o `emailAddressId` cacheado (forçando um `startVerification` fresco no próximo "Continuar") e exibe o toast **"Muitas tentativas"**. Defesa-em-profundidade — o Clerk continua sendo o limite real do lado servidor.

- Lista completa dos `aria-label` da página, para referência em testes/leitores de tela:
  - Botão de entrada: `Excluir conta — abrir confirmação`.
  - Avançar para verificação: `Excluir conta — continuar`.
  - Confirmar exclusão após código: `Excluir conta — confirmar`.
  - Input do código: `Código de verificação`.

## Step-up auth (reverificação de sessão)

A reverificação usa a API experimental de sessão do Clerk JS (acessada como `session.__experimental_*Verification` nas versões atuais de `@clerk/clerk-react`). Não foi possível usar o hook `useReverification`/`__experimental_useReverification` porque ele só passou a ser exportado em versões posteriores de `@clerk/nextjs` (major 7.x); o app está em uma versão 5.x.

Toda a interação com a API experimental fica encapsulada em `src/lib/clerk-reverification.ts` (`startEmailCodeReverification`, `prepareEmailCodeReverification`, `attemptEmailCodeReverification`), que faz feature-detect de cada método e lança um erro descritivo se a versão instalada do Clerk não expuser mais o método experimental. O wrapper também **falha alto** se um `preferredEmailAddressId` foi passado e o Clerk não devolveu nenhum fator correspondente — isso garante que o OTP nunca seja enviado para um email secundário enquanto a UI mostra o primary email do usuário.

**Migração futura**: quando `@clerk/nextjs` for bumpado para um major que exporte `useReverification`, o alvo é substituir o conteúdo do módulo `clerk-reverification.ts` por um wrapper desse hook. O `TODO(clerk-upgrade)` no topo do módulo marca o seam exato. Testes unitários do wrapper vivem em `src/lib/clerk-reverification.test.ts`.

`requestVerificationCode()`:

1. **Primeira chamada**: `startEmailCodeReverification(session, user.primaryEmailAddress.id)` — cria o desafio de reverificação e devolve o `emailAddressId` do fator `email_code` que casa com o email primário. Se o id preferido foi passado e o Clerk **não** devolver um fator correspondente, o wrapper **lança** (em vez de mandar o OTP pra um email secundário enquanto a UI mostra o primário). Esse id é cacheado em um `useRef` para que reenvios não rodem `startVerification` novamente.
2. `prepareEmailCodeReverification(session, emailAddressId)` — envia o código por email.
3. **Reenvio** (botão "Reenviar código"): reutiliza o `emailAddressId` cacheado e chama apenas `prepareEmailCodeReverification`, evitando duplicar `startVerification`.
4. Em falha: toast `"Não foi possível enviar o código"` + Sentry com tags `component="gerenciar-conta"` e `phase="reverification_prepare"`. O drawer permanece em `warn`.

`handleConfirmDelete()`:

1. `attemptEmailCodeReverification(session, code)`:
   - `status === "complete"` → segue para o passo de exclusão.
   - `status` diferente OU erro lançado → erro inline `"Código inválido. Tente novamente."` + Sentry com tags `component="gerenciar-conta"` e `phase="reverification_attempt"`; `user.delete()` **não** roda.

## Pipeline de exclusão (após reverificação OK)

Ordem importa para evitar race condition entre Clerk e cleanup nativo:

1. `user.delete()` — dispara o webhook `user.deleted` em `src/app/api/webhooks/clerk/route.ts`, que chama `deleteUserData(clerkId)` (`src/lib/delete-user.ts`) para cascade da `User` row, consents/tokens Open Finance, cartões, transações etc.
2. `signOut()` — best-effort; se Clerk já invalidou a sessão pelo delete, o erro é capturado em Sentry com tags `component="gerenciar-conta"` e `phase="post_delete_signout"`, sem bloquear o fluxo.
3. `emitWebLogoutIntent("user")` — só agora avisa o app nativo (`src/lib/mobile-bridge-events.ts`) que o handler `web.logout_intent` em `apps/mobile/App.tsx` deve limpar `signOutNative()` + `clearWebViewSession()` + resetar bridge. Emitir antes do `user.delete()` causa 401 porque o native pode limpar os cookies de sessão durante o request.
4. Redirect:
   - **Desktop** (`window.ReactNativeWebView` ausente): `router.replace("/sign-up")`.
   - **Mobile WebView**: nenhum redirect web — o handler nativo de `web.logout_intent` reseta o `webAppUrl` para `""`, forçando `NativeSignInScreen`.

Erros de `user.delete()` são capturados em Sentry com tags `component="gerenciar-conta"` e `phase="user_delete"`, mostram um toast `"Não foi possível excluir"` e o drawer fecha mantendo o usuário logado.

## Limpeza do WebView (`clearWebViewSession`)

Chamado pelo handler nativo de `web.logout_intent` em `apps/mobile/src/webview/web-app-container.tsx`; a orquestração (ordem dos passos, try/catch independentes e log de skip) vive em `apps/mobile/src/webview/clear-web-view-session.ts` (`performClearWebViewSession`). Limpa, nessa ordem:

1. **Cookies HTTP** via `@react-native-cookies/cookies` (`CookieManager.clearAll(true)`).
2. **HTTP cache** do WebView via `webViewRef.clearCache?.(true)`.
3. **Web storage do JS context** via `injectJavaScript` rodando `WEB_STORAGE_CLEAR_SCRIPT` (`apps/mobile/src/webview/clear-web-storage.ts`): `localStorage.clear()`, `sessionStorage.clear()` e `indexedDB.deleteDatabase` para cada banco listado por `indexedDB.databases()`. Garante que identificadores persistentes (PostHog `distinct_id`, caches de feature flags, metadados de sessão Clerk em `localStorage`, drafts e caches locais) não sobrevivam entre usuários no mesmo device.
4. **Remount do WebView** via key bump (`setReloadCount(c => c + 1)`).

Cada passo é envolvido em `try/catch` independente e falhas são reportadas via `logInternalError` (`webview.clear_cookies_failed`, `webview.clear_cache_failed`, `webview.clear_web_storage_failed`) sem interromper os passos seguintes — fallback gracioso preserva o comportamento anterior se qualquer etapa falhar.

> Cobertura native completa (`WKWebsiteDataStore.removeData`) está fora de escopo: a camada JS atende cross-account analytics linkage e replay de identidade. Service Worker registrations só serão tratados quando o PWA SW for ativado em produção.

> **Caveat IndexedDB em iOS WKWebView**: `indexedDB.databases()` ainda não é suportado em iOS WKWebView (nem em Firefox). O script faz guard via `typeof indexedDB.databases === 'function'` e silenciosamente pula esse passo no iOS — o que significa que bancos IndexedDB criados pela web app sobrevivem ao logout em iOS. Mitigação principal: o app web atual não usa IndexedDB para identidade (PostHog/Clerk gravam em `localStorage`/cookies). Quando algum subsistema passar a usar IndexedDB nesse contexto, considerar (a) hardcode da lista de DB names para `deleteDatabase` direto, ou (b) bump para `WKWebsiteDataStore.removeData` via native module.

## Pós-exclusão e re-cadastro

Após a exclusão o mesmo usuário pode se cadastrar novamente com o mesmo email pelo mobile:

1. Native OAuth (Google/Apple) cria uma nova identidade Clerk.
2. Bridge handshake passa por `POST /api/mobile/session/bridge` que verifica o token e gera um ticket assinado.
3. WebView carrega `/mobile-bridge?ticket=...`, faz `signIn.create({strategy:"ticket"})`, chama `/api/me` que retorna **401 `{error:"unknown_user"}`** porque a `User` row ainda não existe.
4. A bridge page detecta `unknown_user` e emite `web.bridge_result {status:"success", reasonCode:"needs_setup"}` + `router.push("/welcome")`.
5. `/welcome` exibe o formulário de CPF; `POST /api/users/setup` cria a `User` row.

Ver `docs/mobile/auth-bridge.md` para detalhes do contrato do bridge e os reason codes.
