# Spec: Ajuste de despesas em moeda estrangeira na tela de Finanças

## Problema
- Quando uma compra em moeda estrangeira entra pelo Open Finance, a tela de Finanças mostra o `amount` original mas com símbolo de real, dando a entender que o valor já foi convertido.
- Todos os cards e gráficos que consomem `UnifiedTransactions` repetem o erro, inflando ou subestimando o total mensal em BRL dependendo da cotação real.

## Causa raiz
- A tabela `CreditCardTransaction` salva tanto o valor original (`amount`, `currency`) quanto o valor convertido fornecido pela instituição (`brazilianAmount`, `brazilianAmountCurrency`).
- Durante a unificação (`UnifiedTransactions`), só copiamos `amount` e `currency`; não existe coluna para o par brasileiro.
- Os serializers (`src/lib/unified-transactions.ts`) e os tipos utilizados no front refletem essa ausência, portanto a camada de apresentação não tem como acessar o valor em reais.

## Solução proposta
1. **Persistir os campos convertidos na tabela unificada**
   - Adicionar `brazilianAmount` e `brazilianAmountCurrency` em `prisma/schema.prisma` > `model UnifiedTransactions`, mais a respectiva migração.
   - Atualizar os pipelines de sincronização (`src/lib/cron-sync.ts`, `src/lib/credit-card-transactions.ts`, `src/lib/unified-transactions.ts`) para popular essas colunas usando os dados de `CreditCardTransaction`.
2. **Propagar o valor convertido para o front**
   - **`src/lib/serializers/transaction.ts`**: ampliar o schema `SerializedTransaction` para carregar dois campos numéricos (`amountOriginal` + `currencyOriginal`) e o par convertido (`brazilianAmount`, `brazilianAmountCurrency`). O serializer deve aplicar fallback para `amount` apenas quando o valor convertido não estiver presente, garantindo que toda a cadeia de consumo enxergue os dois contextos.
   - **`src/lib/unified-transactions.ts`**: ajustar `mapUnifiedTransactionToSerialized` para preencher as novas propriedades vindas de `UnifiedTransactions` e manter a separação “valor usado nas contas do dashboard = `brazilianAmount`”.
   - **`src/lib/serializers/credit-card-transaction.ts`**: já recebe `brazilianAmount` do Open Finance; precisamos alinhar a saída transformada para que os consumidores downstream possam reutilizar o mesmo contrato (`SerializedTransaction`) sempre que exibirem detalhes de cartão/fatura.
   - Atualizar as funções de análise/agrupamento e componentes (`ExpenseAnalysis`, `LastXDaysExpenses`, `MonthlyAnalysis`) para usar o valor em reais ao calcular totais e médias.
3. **Mostrar o valor original apenas como referência**
   - Em detalhes ou tooltips, exibir `amount` + `currency` para contextualizar compras em USD/EUR, mas manter `brazilianAmount` como fonte da verdade para os números do dashboard.

## Critérios de aceite
- Uma transação em USD cujo `amount = 100` e `brazilianAmount = 512.30` precisa aparecer como `R$ 512,30` em todas as agregações de Finanças.
- Quando `brazilianAmount` não existir (ex.: contas que só retornam BRL), o sistema deve continuar exibindo o valor original sem regressões.
- Testes cobrindo a serialização de `UnifiedTransactions` e os cálculos de análise devem garantir que o campo brasileiro é o utilizado para somatórios.

## Observações
- Não estamos introduzindo um conversor próprio; apenas propagando o dado que já veio convertido via Open Finance.
- Para históricos antigos, um comando de backfill deve copiar `brazilianAmount` da tabela de origem para a unificada; sem isso, o dashboard seguirá inconsistente para transações pré-migração.
