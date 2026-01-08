<!-- dd02987e-8e49-4cdd-bc14-419fe8fbb56a d05c444c-9dc6-445d-a81d-084f6cf19759 -->

# Configurar Cron Job Completo com Unified Transactions e Categorização

## Objetivo

Atualizar o cron job existente para incluir sincronização de unifiedTransactions e categorização automática, seguindo o mesmo padrão do endpoint manual.

## Alterações de Código

### 1. Atualizar endpoint do cron job

**Arquivo:** `src/app/api/cron/sync-transactions/route.ts`

- Importar `syncUnifiedTransactionsForUsers` do `@/lib/cron-sync`
- Após `performDailyTransactionSync()`, verificar se há usuários com novas transações
- Se houver, chamar `syncUnifiedTransactionsForUsers()` com a lista de `usersWithNewTransactions`
- Incluir o resultado de `unifiedTransactions` na resposta JSON
- Atualizar tratamento de erro para incluir `unifiedTransactions` no retorno de erro

### 2. Atualizar vercel.json

**Arquivo:** `vercel.json`

- Adicionar configuração de `maxDuration` para `src/app/api/cron/sync-transactions/route.ts` com valor `300` (máximo permitido no plano Hobby - 5 minutos)
- Adicionar seção `crons` com:
- `path`: `/api/cron/sync-transactions`
- `schedule`: `"0 3 * * 0"` (semanalmente aos domingos às 3:00 UTC)

## Configuração na Vercel

### Passo 1: Configurar variável de ambiente CRON_SECRET

1. Acesse o dashboard da Vercel
2. Vá em Settings → Environment Variables
3. Adicione nova variável:

- **Key:** `CRON_SECRET`
- **Value:** gere um valor aleatório seguro (ex: usar `openssl rand -hex 32` ou gerador online)
- **Environments:** selecione Production (e Preview se necessário)

4. Salve a variável

### Passo 2: Verificar configuração do projeto

1. Vá em Settings → General
2. Verifique se o projeto está usando o plano correto (Hobby permite 2 cron jobs, 1x por dia cada)
3. Para cron jobs mais frequentes, será necessário plano pago

### Passo 3: Deploy e teste

1. Faça commit das alterações no código
2. Faça push para o repositório
3. Aguarde o deploy na Vercel
4. Verifique os logs em Deployment → Functions para confirmar que o cron está funcionando
5. Opcionalmente, teste manualmente chamando o endpoint com o header de autorização correto

## Notas Importantes

- O cron job só funciona em **produção** (não em preview deployments)
- O schedule `"0 3 * * 0"` executa **aos domingos às 3:00 UTC** (a cada 7 dias)
- Para ajustar o horário em outro fuso, calcule a diferença: 3h UTC = 00h Brasília (UTC-3), ou ajuste conforme necessário
- O `CRON_SECRET` deve ser mantido seguro e não compartilhado
- A categorização é feita de forma assíncrona via Inngest (já implementado em `syncUnifiedTransactionsForUsers`)
