<!-- d0ca3198-be1e-4ef6-869c-f4c88cecdb2b f15da522-a725-4626-9f2b-3ff08c1550dd -->

# Categorização de Transações em Background com Inngest

## Estratégia

Abordagem simplificada e consistente:

1. **Inserir transações SEM categoria** (1-3s, super rápido)
2. **Categorizar SEMPRE em background** com Inngest (independente da quantidade)
3. **Polling para atualizar UI** quando categorização concluir
4. **Feedback claro** via toast + indicador de progresso

Por que sempre background?

- UX consistente (usuário sempre vê o mesmo comportamento)
- Código mais simples e fácil de manter
- Resolve timeout em todos os casos
- Usuário vê transações imediatamente, categorias aparecem depois

## 1. Instalar Inngest

```bash
npm install inngest
```

Adicionar ao `.env.local`:

```
INNGEST_EVENT_KEY=your-event-key
INNGEST_SIGNING_KEY=your-signing-key
```

## 2. Estrutura Inngest

### `src/inngest/client.ts`

```typescript
import { Inngest } from "inngest";

export const inngest = new Inngest({
  id: "open-bank-v0",
  name: "Open Bank",
});
```

### `src/inngest/functions/categorize-transactions.ts`

```typescript
import { inngest } from "../client";
import { prisma } from "@/lib/prisma";
import { categorizeTransactionsBatch } from "@/lib/transactions/categorization/transaction-categorization-with-cache";

export const categorizeUncategorizedTransactions = inngest.createFunction(
  {
    id: "categorize-uncategorized-transactions",
    name: "Categorize Uncategorized Transactions",
    retries: 3,
  },
  { event: "transaction/categorize.requested" },
  async ({ event, step }) => {
    const { userId } = event.data;

    const result = await step.run("categorize-transactions", async () => {
      // Buscar transações sem categoria
      const uncategorized = await prisma.unifiedTransactions.findMany({
        where: {
          userId,
          category: null,
          // Pular transações que não precisam categorização
          isInvestment: false,
          sameHolder: false,
          isBillPayment: false,
        },
      });

      if (uncategorized.length === 0) {
        return { categorized: 0 };
      }

      console.log(
        `🏷️ Categorizando ${uncategorized.length} transações para usuário ${userId}...`
      );

      // Categorizar em batch
      const categorizationResult = await categorizeTransactionsBatch(
        uncategorized,
        { verbose: true }
      );

      // Atualizar em batch (usar transaction para performance)
      const updates = uncategorized.map(tx => ({
        transactionId: tx.transactionId,
        category:
          categorizationResult.categoryMap.get(tx.transactionId) || null,
      }));

      // Atualizar usando updateMany com loop (Prisma não tem bulk update direto)
      let updated = 0;
      for (const update of updates) {
        if (update.category) {
          await prisma.unifiedTransactions.updateMany({
            where: {
              userId,
              transactionId: update.transactionId,
            },
            data: {
              category: update.category,
            },
          });
          updated++;
        }
      }

      console.log(
        `✅ ${updated} transações categorizadas para usuário ${userId}`
      );

      return { categorized: updated };
    });

    return result;
  }
);
```

### `src/inngest/functions/index.ts`

```typescript
export { categorizeUncategorizedTransactions } from "./categorize-transactions";
```

### `src/app/api/inngest/route.ts`

```typescript
import { serve } from "inngest/next";
import { inngest } from "@/inngest/client";
import { categorizeUncategorizedTransactions } from "@/inngest/functions";

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [categorizeUncategorizedTransactions],
});
```

## 3. Modificar Lógica de Sincronização

### Atualizar `src/lib/sync-new-unified-transactions.ts`

Separar em 2 funções:

```typescript
// Nova função sem categorização
export async function syncNewUnifiedTransactionsWithoutCategories(
  userId: string
) {
  console.log(
    `🔄 Iniciando sincronização (sem categorização) para usuário ${userId}...`
  );

  try {
    // Passos 1-3: Buscar e transformar (igual ao original, linhas 18-123)
    const existingTransactionIds = await prisma.unifiedTransactions.findMany({
      where: { userId },
      select: { transactionId: true, sourceType: true },
    });

    const existingAccountTxIds = new Set(
      existingTransactionIds
        .filter(tx => tx.sourceType === "account")
        .map(tx => tx.transactionId)
    );

    const existingCreditCardTxIds = new Set(
      existingTransactionIds
        .filter(tx => tx.sourceType === "credit_card")
        .map(tx => tx.transactionId)
    );

    const newAccountTransactions = await prisma.transaction.findMany({
      where: {
        userId,
        transactionId: { notIn: Array.from(existingAccountTxIds) },
      },
      include: {
        account: {
          include: {
            consent: { select: { organizationName: true } },
          },
        },
        User: { select: { cpf: true, name: true } },
      },
    });

    const newCreditCardTransactions =
      await prisma.creditCardTransaction.findMany({
        where: {
          userId,
          transactionId: { notIn: Array.from(existingCreditCardTxIds) },
        },
        include: {
          creditCard: {
            include: {
              consent: { select: { organizationName: true } },
            },
          },
          user: { select: { cpf: true } },
        },
      });

    console.log(
      `📊 ${newAccountTransactions.length} de conta, ${newCreditCardTransactions.length} de cartão`
    );

    if (
      newAccountTransactions.length === 0 &&
      newCreditCardTransactions.length === 0
    ) {
      return { totalProcessed: 0, needsCategorization: false };
    }

    // Transformar e processar (bill payments, investments)
    const newUnifiedTransactions = [
      ...newAccountTransactions.map(transformAccountTransaction),
      ...newCreditCardTransactions.map(transformCreditCardTransaction),
    ].filter(tx => tx.userId !== null && tx.userId !== undefined);

    const transactionsWithBillPayments = processBillPayments(
      newUnifiedTransactions as BillPaymentTransaction[]
    );

    const processedTransactions = processInvestments(
      transactionsWithBillPayments
    );

    // PULAR categorização - inserir com category = null
    const transactionsToInsert = processedTransactions.map(tx => ({
      ...tx,
      category: null, // Será categorizado em background
    }));

    // Inserir
    const result = await prisma.unifiedTransactions.createMany({
      data: transactionsToInsert,
      skipDuplicates: true,
    });

    console.log(
      `✅ ${result.count} transações inseridas (sem categoria) para usuário ${userId}`
    );

    // Contar quantas precisam de categorização
    const needsCategorization = processedTransactions.filter(
      tx => !tx.isInvestment && !tx.sameHolder && !tx.isBillPayment
    ).length;

    return {
      totalProcessed: result.count,
      needsCategorization: needsCategorization > 0,
      uncategorizedCount: needsCategorization,
    };
  } catch (error) {
    console.error(`❌ Erro na sincronização:`, error);
    throw error;
  }
}

// Manter função original para compatibilidade/scripts
export async function syncNewUnifiedTransactionsForUser(userId: string) {
  // ... código original com categorização
}
```

## 4. Atualizar API de Sincronização

### Modificar `src/app/api/unified-transactions/sync/route.ts`

```typescript
import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { syncNewUnifiedTransactionsWithoutCategories } from "@/lib/sync-new-unified-transactions";
import { prisma } from "@/lib/prisma";
import { inngest } from "@/inngest/client";

export async function POST() {
  try {
    const { userId: clerkUserId } = await auth();

    if (!clerkUserId) {
      return NextResponse.json(
        { success: false, error: "Usuário não autenticado" },
        { status: 401 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { clerkId: clerkUserId },
      select: { id: true },
    });

    if (!user) {
      return NextResponse.json(
        { success: false, error: "Usuário não encontrado" },
        { status: 404 }
      );
    }

    console.log(`🔄 Sincronizando transações para ${user.id}...`);

    // Processar transações SEM categorização (rápido)
    const result = await syncNewUnifiedTransactionsWithoutCategories(user.id);

    // Se há transações para categorizar, enfileirar job
    if (result.needsCategorization) {
      await inngest.send({
        name: "transaction/categorize.requested",
        data: { userId: user.id },
      });

      console.log(
        `📤 Job de categorização enfileirado para ${result.uncategorizedCount} transações`
      );
    }

    return NextResponse.json({
      success: true,
      data: {
        totalProcessed: result.totalProcessed,
        categorizationInProgress: result.needsCategorization,
        uncategorizedCount: result.uncategorizedCount || 0,
      },
    });
  } catch (error) {
    console.error("❌ Erro:", error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Erro desconhecido",
      },
      { status: 500 }
    );
  }
}
```

## 5. Endpoint de Status

### Criar `src/app/api/unified-transactions/categorization-status/route.ts`

```typescript
import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  try {
    const { userId: clerkUserId } = await auth();

    if (!clerkUserId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { clerkId: clerkUserId },
      select: { id: true },
    });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    // Contar transações sem categoria que precisam de categorização
    const uncategorizedCount = await prisma.unifiedTransactions.count({
      where: {
        userId: user.id,
        category: null,
        isInvestment: false,
        sameHolder: false,
        isBillPayment: false,
      },
    });

    return NextResponse.json({
      isProcessing: uncategorizedCount > 0,
      uncategorizedCount,
    });
  } catch (error) {
    console.error("Erro ao verificar status:", error);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}
```

## 6. Hook de Polling

### Criar `src/hooks/use-categorization-status.ts`

```typescript
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

interface CategorizationStatus {
  isProcessing: boolean;
  uncategorizedCount: number;
}

export function useCategorizationStatus(enabled: boolean) {
  const [status, setStatus] = useState<CategorizationStatus | null>(null);
  const [isPolling, setIsPolling] = useState(false);

  useEffect(() => {
    if (!enabled) return;

    let intervalId: NodeJS.Timeout;

    const pollStatus = async () => {
      try {
        const response = await api.get<CategorizationStatus>(
          "/unified-transactions/categorization-status"
        );
        setStatus(response.data);

        // Parar polling quando não houver mais transações
        if (!response.data.isProcessing) {
          clearInterval(intervalId);
          setIsPolling(false);
        }
      } catch (error) {
        console.error("Erro ao verificar status de categorização:", error);
      }
    };

    setIsPolling(true);
    pollStatus(); // Primeira chamada imediata
    intervalId = setInterval(pollStatus, 10000); // Poll a cada 10s

    return () => clearInterval(intervalId);
  }, [enabled]);

  return { status, isPolling };
}
```

## 7. Atualizar Home Page

### Modificar `src/app/page.tsx`

Adicionar estado (após linha ~49):

```typescript
const [isCategorizationInProgress, setIsCategorizationInProgress] =
  useState(false);
const { status: categorizationStatus } = useCategorizationStatus(
  isCategorizationInProgress
);
```

Modificar useEffect de syncUnified (linha ~336):

```typescript
useEffect(() => {
  const syncUnified = async () => {
    const userHasCreditCards = creditCards && creditCards.length > 0;
    const canSync =
      user?.id &&
      !hasSyncedUnifiedTransactions.current &&
      hasSyncedAccountTransactions.current &&
      (!userHasCreditCards || hasSyncedCreditCardTransactions.current);

    if (canSync) {
      hasSyncedUnifiedTransactions.current = true;
      try {
        console.log("🔄 Sincronizando transações unificadas...");
        const result = await syncUnifiedTransactions();

        if (result.success && result.data) {
          const {
            totalProcessed,
            categorizationInProgress,
            uncategorizedCount,
          } = result.data;

          console.log(`✅ ${totalProcessed} transações processadas`);

          if (categorizationInProgress) {
            setIsCategorizationInProgress(true);
            toast({
              title: "Transações sincronizadas!",
              description: `${totalProcessed} transações adicionadas. Categorizando ${uncategorizedCount} em background...`,
            });
          } else {
            toast({
              title: "Sucesso!",
              description: `${totalProcessed} transações sincronizadas.`,
              variant: "success",
            });
          }
        }
      } catch (error) {
        console.error("❌ Erro:", error);
        setSyncError({
          stage: "Sincronizando transações",
          message: error instanceof Error ? error.message : "Erro desconhecido",
          timestamp: Date.now(),
        });
      }
    }
  };

  syncUnified();
}, [
  user?.id,
  hasSyncedAccountTransactions,
  hasSyncedCreditCardTransactions,
  creditCards,
]);
```

Adicionar useEffect para monitorar conclusão (após useEffect acima):

```typescript
useEffect(() => {
  if (
    categorizationStatus &&
    !categorizationStatus.isProcessing &&
    isCategorizationInProgress
  ) {
    setIsCategorizationInProgress(false);
    toast({
      title: "Categorização concluída!",
      description: "Todas as transações foram categorizadas.",
      variant: "success",
    });
  }
}, [categorizationStatus, isCategorizationInProgress]);
```

## 8. Atualizar Types

### Modificar `src/lib/api.ts` (linha ~369)

```typescript
export interface SyncUnifiedTransactionsResponse {
  success: boolean;
  data?: {
    totalProcessed: number;
    categorizationInProgress?: boolean;
    uncategorizedCount?: number;
  };
  error?: string;
}
```

## 9. Setup Inngest (Pós-Deploy)

1. Criar conta em https://app.inngest.com
2. Criar projeto "open-bank-v0"
3. Copiar Event Key e Signing Key
4. Adicionar ao Vercel:
   - `INNGEST_EVENT_KEY`
   - `INNGEST_SIGNING_KEY`

5. Sincronizar endpoint: `https://seu-dominio.vercel.app/api/inngest`

## Vantagens desta Abordagem

- Usuário vê transações em ~3-5s (sem esperar categorização)
- Apenas categorização roda em background (parte mais pesada)
- Sem timeout da Vercel
- Transações aparecem rápido, categoria atualiza depois
- Muito mais simples que processar tudo em background

### To-dos

- [ ] Instalar Inngest e adicionar variáveis de ambiente
- [ ] Criar estrutura Inngest (client, functions/categorize, API route)
- [ ] Criar syncNewUnifiedTransactionsWithoutCategories em sync-new-unified-transactions.ts
- [ ] Criar função Inngest categorizeUncategorizedTransactions
- [ ] Modificar /api/unified-transactions/sync para usar nova função e enfileirar job
- [ ] Criar /api/unified-transactions/categorization-status
- [ ] Criar hook useCategorizationStatus
- [ ] Atualizar page.tsx com estado de categorização e polling
- [ ] Atualizar interface SyncUnifiedTransactionsResponse
