# Transaction Categorization with Cache

Sistema de categorização automática de transações com cache inteligente e suporte a modo verbose/silencioso.

## 🎯 Uso

### Script Manual (Modo Verbose)

Para scripts manuais onde você quer acompanhar o progresso detalhado:

```typescript
import { categorizeTransactionsBatch } from "./transaction-categorization-with-cache";

const result = await categorizeTransactionsBatch(transactions, {
  verbose: true, // Mostra logs detalhados
});

console.log("Categorias:", result.categoryMap);
console.log("Estatísticas:", result.stats);
```

**Saída:**

```
================================================================================
🏷️  INICIANDO CATEGORIZAÇÃO DE 5200 TRANSAÇÕES
================================================================================

📦 LOTE 1/520 (10 transações)
--------------------------------------------------------------------------------
⏭️  Pulado [investimento]: Aplicação Tesouro Direto
✅ Cache: Uber → Transporte
🤖 LLM #1: Categorizando "Netflix"...
   ✓ Categorizado como: Assinaturas
...
```

### Cron/Produção (Modo Silencioso)

Para uso em cron jobs onde logs verbosos poluem:

```typescript
import { categorizeTransactionsBatch } from "./transaction-categorization-with-cache";

// Modo silencioso (default)
const result = await categorizeTransactionsBatch(transactions);
// ou explicitamente
const result = await categorizeTransactionsBatch(transactions, {
  verbose: false,
});

// Usar estatísticas retornadas
console.log(
  `Categorização: ${result.stats.llmCalls} LLM calls em ${result.stats.duration}s`
);
```

**Saída compacta:**

```
🏷️ Categorizando 5200 transações...
✅ Categorização completa: 756 LLM calls, 2988 cache hits (80%), 358s
```

## 📊 Estrutura de Retorno

```typescript
interface CategorizationResult {
  categoryMap: Map<string, string | null>; // Mapa transactionId → categoria
  stats: {
    total: number; // Total de transações processadas
    processed: number; // Transações processadas
    skipped: number; // Transações puladas (investimento/sameHolder/billPayment)
    cacheHits: number; // Quantas vieram do cache
    llmCalls: number; // Quantas precisaram chamar LLM
    duration: number; // Tempo total em segundos
  };
}
```

## 🔧 Logs Detalhados

Todos os logs verbosos estão marcados com comentários especiais:

```typescript
// ========== VERBOSE LOG: Descrição ==========
if (verbose) {
  console.log("...");
}
// ============================================
```

Isso facilita:

- **Encontrar** todos os logs verbosos no código
- **Remover** logs específicos se necessário
- **Entender** o propósito de cada log

### Tipos de Logs Verbose

1. **Cabeçalho inicial** - Banner de início
2. **Cabeçalho do lote** - Início de cada lote de 10 transações
3. **Transação pulada** - Quando pula por ser investimento/sameHolder/billPayment
4. **Cache hit** - Quando encontra categoria no cache
5. **Chamada LLM** - Quando precisa categorizar via LLM
6. **Resultado** - Categoria atribuída
7. **Progresso do lote** - Estatísticas após cada lote
8. **Resumo final** - Estatísticas completas ao final

## 🚀 Cache Inteligente

O sistema usa a tabela `TransactionCategory` para cachear resultados:

- **Chave**: `transactionName` (nome da transação)
- **Valor**: `category` (categoria atribuída)
- **Persistente**: Cache sobrevive entre execuções
- **Automático**: Salva após cada categorização bem-sucedida

### Benefícios

- **Performance**: Transações com mesmo nome = 1 LLM call
- **Custo**: Reduz drasticamente chamadas à API de LLM
- **Consistência**: Mesmo nome sempre retorna mesma categoria

## 📝 Exemplo Completo (Cron)

```typescript
// src/lib/cron-sync.ts
import { categorizeTransactionsBatch } from "./transactions/categorization/transaction-categorization-with-cache";

export async function syncAndCategorizeNewTransactions() {
  // 1. Buscar novas transações
  const newTransactions = await getNewTransactions();

  // 2. Categorizar (modo silencioso)
  const { categoryMap, stats } = await categorizeTransactionsBatch(
    newTransactions,
    { verbose: false }
  );

  // 3. Salvar com categorias
  await saveTransactionsWithCategories(newTransactions, categoryMap);

  // 4. Log compacto para monitoramento
  console.log(
    `Sync completo: ${stats.total} transações, ${stats.llmCalls} novas categorizações`
  );
}
```

## ⚙️ Configuração

### Tamanho do Lote

Atualmente fixo em **10 transações paralelas**. Para alterar:

```typescript
// transaction-categorization-with-cache.ts, linha ~204
const BATCH_SIZE = 10; // Ajustar conforme necessário
```

### Modo Verbose Default

O default é **false** (silencioso). Para mudar o default:

```typescript
export interface CategorizationOptions {
  verbose?: boolean; // Mudar para true se quiser verbose por padrão
}
```
