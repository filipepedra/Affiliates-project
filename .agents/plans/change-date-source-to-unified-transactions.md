# Alterar fonte das datas para UnifiedTransactions

Este ExecPlan é um documento vivo, regido por `.agents/PLANS.md`. Mantenha todas as seções atualizadas ao longo da implementação.

## Purpose / Big Picture

Hoje as telas Assistente e Chat exibem datas de transações de cartão lendo `transactionDateTime` direto de `CreditCardTransaction` e usando um fallback não tipado para `transactionDate`. Queremos alinhar a fonte de dados com `UnifiedTransactions`, que já expõe `transactionDate`, para remover o cast inseguro e usar a data normalizada. Depois da mudança, as mesmas telas continuam mostrando as transações, mas passam a usar `transactionDate` vindo do modelo unificado sem gambiarras de tipo.

## Progress

- [x] (2025-12-07 14:50Z) Mapeados campos de `UnifiedTransactions` usados (transactionDate, transactionDateTime, amount, currency, payeeMcc, bankName, creditDebitType, transactionType, paymentType, feeType, otherCreditsType, chargeNumber, chargeIdentificator).
- [x] (2025-12-07 15:05Z) Endpoint `/api/llm-data` agora lê `prisma.unifiedTransactions` filtrando por usuário, sourceType credit_card e intervalo do último mês; payload mantém shape anterior com `transactionDate` adicionado.
- [x] (2025-12-07 15:15Z) `useLLMData` e as telas (`assistente/page.tsx`, `chat-interface.tsx`) usam `transactionDate` sem `as any`, com tipos alinhados ao novo payload.
- [x] (2025-12-07 15:25Z) Teste unitário adicionado para `/api/llm-data` cobrindo transações unificadas, `transactionDate`, totais e topMCC.
- [ ] (parcial) Teste direcionado do endpoint adicionado (passou). `npm run lint` executado mas falhou por avisos/erros pré-existentes fora do escopo desta alteração.

## Surprises & Discoveries

- Lint global aponta numerosos avisos/erros pré-existentes fora do escopo (unused vars, prettier) em módulos administrativos e APIs não tocadas; não foram ajustados nesta mudança.

## Decision Log

- Decision: Manter payload do endpoint com o mesmo shape anterior (incluindo `organization` e `amount` como objeto) e apenas trocar fonte para unified, preenchendo logo como `null` porque UnifiedTransactions não armazena logo. Rationale: minimizar impacto na UI e evitar alterações amplas de tipos. Date/Author: 2025-12-07 / Codex.

## Outcomes & Retrospective

- (preenchido durante ou após a execução)

## Context and Orientation

Frontend: `src/app/assistente/page.tsx` e `src/components/chat-interface.tsx` usam `useLLMData` para listar “Transações Detalhadas”. O hook `src/hooks/use-llm-data.ts` faz fetch de `/api/llm-data`. O endpoint `src/app/api/llm-data/route.ts` hoje lê `prisma.creditCardTransaction` (modelo `CreditCardTransaction` em `prisma/schema.prisma`) e serializa via `src/lib/serializers/credit-card-transaction.ts`, que só fornece `transactionDateTime`. O modelo unificado fica em `UnifiedTransactions` (mesma base Prisma) e a função `transformCreditCardTransaction` em `src/lib/transactions/unified-transactions/unified-transactions.ts` mostra os campos disponíveis (`transactionDate`, `transactionDateTime`, `amount`, `payeeMcc`, etc.). O objetivo é mudar o endpoint e o consumo para usar `transactionDate` do modelo unificado, mantendo o resto do payload inalterado para não quebrar UI existente.

## Plan of Work

1. Analisar `UnifiedTransactions` e a transformação usada para unificação para confirmar quais campos correspondem aos já consumidos pela UI (nome, amount, currency, MCC, organização, tipo crédito/débito, id). Registrar equivalências e se algum campo precisa ser derivado.
2. Refatorar o endpoint `/api/llm-data` para consultar `prisma.unifiedTransactions` filtrando por usuário, `sourceType = "credit_card"` e intervalo de datas já usado. Mapear o resultado para o mesmo shape atual do payload (incluindo `amount: { amount, currency }`, `payeeMCC`, `organization`). Usar `transactionDate` como data primária e manter `transactionDateTime` se já fornecido pelo unificado. Garantir ordenação descendente pela data.
3. Adaptar `useLLMData` se necessário para refletir o tipo ainda compatível, removendo dependência de `transactionDate` inexistente. Atualizar as duas telas para usar diretamente `transactionDate` (sem `as any`), com fallback para `transactionDateTime` apenas se ausente no unificado.
4. Adicionar testes unitários para `/api/llm-data` cobrindo: retorno com transações do unified, cálculo de `totalSpent`, `totalCredits`, `topMCCs`, e presença de `transactionDate`. Teste deve falhar antes da mudança por ausência desse campo e passar depois. Basear-se em Jest já configurado (ver `npm run test`).
5. Rodar `npm run lint` e `npm run test`, capturar saídas relevantes. Atualizar `Progress`, `Decision Log`, `Surprises & Discoveries` conforme avançar. Validar manualmente a UI se possível: iniciar dev server (`npm run dev`) e verificar em `/assistente` ou no componente de chat que datas renderizam sem fallback.

## Concrete Steps

- Trabalhar a partir da raiz do repositório. Quando consultar dados, usar `rg`/`sed` conforme necessário.
- Refatoração do endpoint: editar `src/app/api/llm-data/route.ts` para trocar a query e o mapeamento; manter o filtro de último mês inalterado.
- Ajustes de UI: remover `as any` e usar `tx.transactionDate ?? tx.transactionDateTime` em `src/app/assistente/page.tsx` e `src/components/chat-interface.tsx`, garantindo que os tipos em `useLLMData` cubram `transactionDate`.
- Tipagem: se `SerializedCreditCardTransaction` não for mais adequado, definir tipo local para o payload retornado pelo endpoint mantendo mesmo shape; alinhar o hook a ele.
- Testes: criar caso em Jest para `/api/llm-data` (provável pasta `src/app/api/llm-data/__tests__/route.test.ts` ou semelhante), mockando Prisma unified e validando o payload.
- Comandos esperados: `npm run lint` deve passar; `npm run test` deve incluir o novo teste e passar.

## Validation and Acceptance

Aceitação: após `npm run dev`, acessar `/api/llm-data` autenticado deve retornar transações com campo `transactionDate` presente e valores de agregados corretos. As telas Assistente e Chat devem exibir datas sem warnings de tipo ou fallback “—”. Testes unitários incluídos para o endpoint devem passar (`npm run test`).

## Idempotence and Recovery

As consultas e serializações são puramente de leitura e mapeamento; reaplicar a refatoração é seguro. Se algo falhar, reverter localmente o arquivo `src/app/api/llm-data/route.ts` e as duas telas de UI, garantindo que os testes de endpoint indiquem a regressão. Não alterar filtros de data evita efeitos colaterais em dados.

## Artifacts and Notes

Registrar outputs curtos de `npm run test` e `npm run lint` após as mudanças. Incluir na `Decision Log` qualquer ajuste de shape necessário para manter compatibilidade do payload.

## Interfaces and Dependencies

Esperado ao final: endpoint `/api/llm-data` retorna lista de objetos com campos: `transactionId`, `transactionName`, `amount: { amount: number, currency: string }`, `creditDebitType`, `transactionType`, `transactionDate` (Date/ISO), `transactionDateTime` (opcional), `payeeMCC`, `organization: { name, logo }`, `paymentType`, `feeType`, `otherCreditsType`, `chargeNumber`, `chargeIdentificator`. UI consome `transactionDate` para exibição. Nenhuma mudança no filtro de datas ou no formato dos agregados (`totalSpent`, `totalCredits`, `topMCCs`). Tests usam Jest via `npm run test`.
