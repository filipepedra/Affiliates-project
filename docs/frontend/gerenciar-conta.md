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

## Drawer de confirmação

- Título: **Excluir conta**.
- Descrição: aviso de irreversibilidade e lista dos dados removidos (contas, transações, categorias, grupos).
- Sticky footer empilhado:
  - **Cancelar** (top, primário azul) — fecha o drawer sem efeito colateral.
  - **Excluir Conta** (bottom, outline branco) — chama `handleDelete`.
- Ambos os botões da confirmação têm `aria-label` específico (`"Excluir conta — abrir confirmação"` na página, `"Excluir conta — confirmar"` no drawer) para evitar ambiguidade em testes e leitores de tela.

## Fluxo `handleDelete`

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
