# Setup do Inngest - Background Processing

## ✅ Implementação Concluída

A categorização de transações agora roda em background usando Inngest para evitar timeout da Vercel.

## 📋 O que foi implementado

### 1. **Estrutura Inngest**

- ✅ `src/inngest/client.ts` - Cliente Inngest
- ✅ `src/inngest/functions/categorize-transactions.ts` - Função de categorização
- ✅ `src/app/api/inngest/route.ts` - API route para Inngest

### 2. **Lógica de Sincronização**

- ✅ Nova função `syncNewUnifiedTransactionsWithoutCategories()` que insere transações SEM categoria (rápido)
- ✅ Função original `syncNewUnifiedTransactionsForUser()` mantida para compatibilidade com scripts

### 3. **API Endpoints**

- ✅ `/api/unified-transactions/sync` - Modificado para usar nova lógica e enfileirar job
- ✅ `/api/unified-transactions/categorization-status` - Novo endpoint para polling

### 4. **Frontend**

- ✅ Hook `useCategorizationStatus` para polling de status
- ✅ Home page atualizada com feedback de categorização em background
- ✅ Toasts informativos sobre progresso

## 🚀 Setup Pós-Deploy

### 1. Criar conta no Inngest

1. Acesse https://app.inngest.com
2. Crie uma conta (gratuita)
3. Crie um novo projeto chamado "open-bank-v0"

### 2. Obter credenciais

No dashboard do Inngest:

- Copie o **Event Key**
- Copie o **Signing Key**

### 3. Adicionar variáveis de ambiente na Vercel

No painel da Vercel:

```
INNGEST_EVENT_KEY=seu-event-key-aqui
INNGEST_SIGNING_KEY=seu-signing-key-aqui
```

### 4. Sincronizar endpoint do Inngest

No dashboard do Inngest:

1. Vá em "Settings" > "Sync"
2. Cole a URL: `https://seu-dominio.vercel.app/api/inngest`
3. Clique em "Sync"

### 5. Para desenvolvimento local

Adicione ao seu `.env.local`:

```bash
INNGEST_EVENT_KEY=seu-event-key-aqui
INNGEST_SIGNING_KEY=seu-signing-key-aqui
```

Para testar localmente, instale o Inngest Dev Server:

```bash
npx inngest-cli@latest dev
```

Isso criará um servidor local em `http://localhost:8288` onde você pode ver os jobs rodando.

## 🎯 Como funciona

### Fluxo de sincronização

1. **Usuário carrega a home**
   - Sincroniza contas e transações do Open Finance
2. **Processamento rápido (1-3s)**
   - Transforma dados
   - Identifica bill payments e investimentos
   - Insere em `UnifiedTransactions` com `category = null`
3. **Background job (Inngest)**
   - Enfileira job de categorização
   - Busca transações sem categoria
   - Categoriza usando cache + LLM
   - Atualiza `category` em `UnifiedTransactions`
4. **Frontend polling**
   - Hook faz polling a cada 10s
   - Quando não há mais transações pendentes, mostra toast de sucesso

### Vantagens

- ✅ Sem timeout (categorização roda em background)
- ✅ UX rápida (usuário vê transações em 1-3s)
- ✅ Cache funciona normalmente
- ✅ Retry automático (3 tentativas)
- ✅ Dashboard para monitorar jobs
- ✅ Código simples e consistente

## 🔍 Monitoramento

Acesse o dashboard do Inngest para:

- Ver jobs rodando
- Histórico de execuções
- Logs detalhados
- Métricas de performance
- Retry de jobs falhados

## 🐛 Troubleshooting

### Job não está sendo enfileirado

Verifique:

1. Variáveis de ambiente estão configuradas na Vercel
2. Endpoint está sincronizado no Inngest
3. Logs da API `/api/unified-transactions/sync`

### Categorização não está completando

1. Acesse dashboard do Inngest
2. Verifique logs da função `categorize-uncategorized-transactions`
3. Veja se há erros de conexão com banco ou LLM

### Polling não para

Se o polling não para, pode haver transações que não estão sendo categorizadas. Verifique:

- Query no endpoint `/categorization-status`
- Logs da função de categorização

## 📊 Free Tier do Inngest

- ✅ 25,000 function runs/mês (mais que suficiente)
- ✅ Sem limite de eventos
- ✅ Retry automático
- ✅ Dashboard completo

