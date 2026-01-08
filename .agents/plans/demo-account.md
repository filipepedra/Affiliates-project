# Plano: Conta Demo para YCombinator

## Problema

Criar uma conta de teste para a aplicação da YCombinator que:

- Permita acesso sem usar credenciais Google pessoais
- Contenha dados reais de demonstração (cópia dos dados de produção do usuário atual)
- Seja simples e rápido de implementar

## Solução Escolhida

Habilitar autenticação por email/senha no Clerk e criar uma conta demo com dados copiados.

## Estado Atual

### Autenticação (Clerk)

- **Configuração atual**: `src/components/client-providers.tsx`
  - ClerkProvider com localização ptBR
  - afterSignOutUrl: "/sign-in"
- **Login page**: `src/components/login-form.tsx`
  - Somente OAuth (Google, Apple, Facebook)
  - Usa `signIn.authenticateWithRedirect()` para social login
  - Não há campos de email/senha

- **Rotas de autenticação**:
  - `/sign-in` → usa LoginForm (só OAuth)
  - `/sign-up` → usa componente SignUp do Clerk com OAuth
  - `/login` → página alternativa com LoginForm

- **Middleware**: `src/middleware.ts`
  - clerkMiddleware() básico protegendo rotas

### Modelo de Dados (Prisma)

```prisma
model User {
  id                    String @id @default(cuid())
  clerkId               String @unique
  email                 String @unique
  cpf                   String @unique
  name                  String?
  accessLevel           AccessLevel @default(USER)
  monthStartDay         Int @default(1)

  // Relações
  accounts              Account[]
  consents              Consent[]
  creditCards           CreditCard[]
  creditCardTransactions CreditCardTransaction[]
  transactions          Transaction[]
}
```

Dados relacionados ao usuário:

- **Accounts** → accountId, consentId, userId
- **Consents** → consentId, userId, status
- **CreditCard** → creditCardAccountId, userId, consentId
- **CreditCardTransaction** → transactionId, userId, creditCardAccountId, billId
- **CreditCardBill** → billId, creditCardAccountId
- **Transaction** → transactionId, userId, accountId
- **UnifiedTransactions** → userId, accountId, transactionId

### Scripts Existentes

- `scripts/delete-user-data.ts` - deleta dados de usuário (referência para entender relacionamentos)
- `scripts/neon-dump-restore.ts` - backup/restore de database
- Nenhum script de cópia de dados entre usuários

## Mudanças Propostas

### 1. Habilitar Email/Senha no Clerk Dashboard

**Ação manual no Clerk Dashboard:**

1. Acessar: **User & Authentication → Email, Phone, Username**
2. Habilitar: **"Email address"**
3. Habilitar: **"Password"**
4. **IMPORTANTE**: Desmarcar **"Verify at sign-up"** para permitir emails fake sem confirmação
5. Salvar configurações

> **Por que desabilitar verificação?** Isso permite criar uma conta com email fake (ex: `demo@teller-demo.com`) sem precisar criar o email de verdade ou confirmar via inbox. Para um demo YC, isso é suficiente e muito mais rápido.

### 2. Atualizar LoginForm para Suportar Email/Senha

**Arquivo**: `src/components/login-form.tsx`

**Mudanças**:

- Adicionar campos de email e password usando react-hook-form
- Adicionar método `handleEmailPasswordSignIn()` usando `signIn.create()`
- Manter botões OAuth existentes
- Adicionar separador "ou" entre email/senha e OAuth

### 3. Script de Cópia de Dados para Conta Demo

**Novo arquivo**: `scripts/setup-demo-account.ts`

**Funcionalidade**:

- Input: SOURCE_USER_ID (clerkId do usuário origem) e DEMO_USER_ID (clerkId do usuário demo)
- Buscar usuário origem e todas suas relações no Prisma
- Criar registros duplicados com novos IDs mas mantendo estrutura:
  - User (atualizar email, cpf, clerkId)
  - Consents (novo consentId, manter relacionamentos)
  - Accounts (novo accountId, referenciar novos consentIds)
  - CreditCards (novo creditCardAccountId, referenciar novos consentIds)
  - CreditCardBills (novo billId, referenciar novos creditCardAccountIds)
  - CreditCardTransactions (novo transactionId, referenciar novos billIds/creditCardAccountIds/userId)
  - Transactions (novo transactionId, referenciar novos accountIds/userId)
  - UnifiedTransactions (referenciar novo userId/accountIds)

**Abordagem**:

- Transação Prisma única para garantir atomicidade
- Mapeamento de IDs antigos → novos para preservar relacionamentos
- Logging detalhado do processo

### 4. Processo de Setup da Conta Demo

**Passos**:

1. Habilitar email/senha no Clerk Dashboard (com verificação desabilitada)
2. Criar conta no app em produção usando sign-up:
   - Email: `demo@teller-demo.com` (ou qualquer email fake)
   - Senha: `Demo2024!YC` (ou similar segura)
   - Nome: "Demo YCombinator" (ou similar)
3. Anotar o clerkId da conta demo:
   - Opção A: Via Clerk Dashboard → Users → buscar demo@teller-demo.com
   - Opção B: Via DB query no Prisma Studio
4. Anotar o clerkId da sua conta atual (mesmos métodos)
5. Rodar script: `npm run setup:demo <SOURCE_CLERK_ID> <DEMO_CLERK_ID>`
6. Validar dados copiados:
   - Fazer login na conta demo
   - Verificar dashboard, transações, cartões
7. Compartilhar credenciais com YC

### 5. Adicionar Script ao package.json

```json
"setup:demo": "tsx scripts/setup-demo-account.ts"
```

## Arquivos a Criar/Modificar

### Criar

- `scripts/setup-demo-account.ts` - script de cópia de dados

### Modificar

- `src/components/login-form.tsx` - adicionar suporte email/senha
- `package.json` - adicionar script setup:demo

## Riscos e Considerações

1. **Email fake**: Sem verificação habilitada, qualquer email funciona - mas não haverá recuperação de senha via email real
2. **Dados sensíveis**: O script copiará dados reais - revisar se há informações sensíveis antes de compartilhar
3. **Tokens/Credenciais de API**: Consents copiados terão tokens expirados - conta demo não conseguirá fazer sync real com bancos
4. **CPF único**: Precisará gerar CPF fake válido para conta demo (constraint unique no DB)
5. **Múltiplos testadores**: Se múltiplas pessoas do YC testarem simultaneamente, podem ver ações uns dos outros

## Validação

Após implementação, validar:

- [ ] Login com email/senha funciona na página `/sign-in`
- [ ] Sign-up com email/senha funciona (se necessário criar outra conta demo)
- [ ] Dados da conta demo aparecem corretamente no dashboard
- [ ] Todas as páginas principais funcionam (dashboard, transações, cartões, contas)
- [ ] Não há erros de relacionamento quebrado no console/logs
- [ ] OAuth ainda funciona para outros usuários
