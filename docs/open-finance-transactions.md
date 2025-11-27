# Open Finance transaction endpoints

Este documento inventaria todos os endpoints de transações que usamos no código, contextualiza a janela de tempo em que cada um pode pedir dados e lembra os limites mensais definidos pela rede Open Finance Brasil (bucket por CPF/CNPJ + instituição + produto). O foco são os recursos de **contas** e **cartões**, que aparecem no `cron-sync`, no `sync:user` e nos endpoints públicos.

## Canais de consulta de transações
Os endpoints abaixo são os mesmos que a especificação do Open Finance (v2.3.x) define como oficiais. As regras de limite seguem a tabela oficial da rede brasileira, descrita até pelos provedores (Belvo publica os buckets de 4 chamadas/mês para histórico e 240 chamadas/mês para janela curta). Veja [Belvo limits](https://developers.belvo.com/products/aggregation_brazil/aggregation-brazil-data-retrieval-limits) e [documentação Open Finance Brasil](https://openfinancebrasil.atlassian.net/wiki/spaces/OF/pages/387514804). citeturn1search0

| Endpoint | Produto | Janela de datas | Limite mensal | Observações | 
| --- | --- | --- | --- | --- |
| `/accounts/v2/accounts/{accountId}/transactions` | Conta | Até 365 dias históricos | 4 chamadas/mês | Usado pelo `sync:user` e responde com `bookingDate`/`transactionDateTime`; consome o bucket histórico oficial de 4 chamadas/mês. citeturn1search0 |
| `/accounts/v2/accounts/{accountId}/transactions-current` | Conta | Últimos ~6 dias (janela curta) | 240 chamadas/mês | Recurso de alta frequência, usado pelo cron para dias recentes; retorna apenas as entradas “current” e usa o bucket de 240 chamadas/mês. citeturn1search0 |
| `/credit-cards-accounts/v2/accounts/{creditCardAccountId}/transactions` | Cartão | Até 365 dias históricos | 4 chamadas/mês | Usado pelo `sync:user` com `fromTransactionDate`/`toTransactionDate`; gasta 1 dos 4 slots históricos. citeturn1search0 |
| `/credit-cards-accounts/v2/accounts/{creditCardAccountId}/transactions-current` | Cartão | Últimos ~6 dias (janela curta) | 240 chamadas/mês | Primeiro recurso tentado pelo cron; faixa curta permite chamadas frequentes sem consumir o bucket histórico. citeturn1search0 |
| `/credit-cards-accounts/v2/accounts/{creditCardAccountId}/bills/{billId}/transactions` | Cartão (fatura) | Ciclo dessa fatura (~30–40 dias) | 4 chamadas/mês | Fallback do cron quando `transactions-current` vem vazio; usa o mesmo bucket de histórico limitado a 4 chamadas/mês. citeturn1search0 |

## Buckets de uso (Open Finance Brasil)
- **Janela curta** (geralmente até ~6 dias): considera o endpoint `transactions-current`. Esse bucket permite até **240 chamadas/mês** por CPF/CNPJ e é pensado para atualizações frequentes, como o cron que roda a cada poucos minutos. citeturn0search0
- **Histórico** (qualquer janela maior que ~6 dias, até 365 dias): aplica-se aos endpoints `/transactions` e `/bills/{billId}/transactions`. O limite operacional é de apenas **4 chamadas/mês**, por isso o `sync:user` os chama com parcimônia e evita reexecutar logo em seguida. citeturn0search0

## Como esses recursos são usados internamente
1. O `sync:user` usa somente os endpoints históricos (`/accounts/.../transactions` e `/credit-cards-accounts/.../transactions`) com ranges de até 12 meses e consome um dos 4 slots mensais por CPF/CNPJ. Depois de salvar as `creditCardTransaction`, o mesmo script transforma tudo em `UnifiedTransactions`; é nessa transformação que um `billPostDate` futuro pode deslocar a `transactionDate`. citeturn0search0
2. O cron tenta primeiro `/transactions-current` (bucket de 240/mês) para evitar gastar os 4 slots do histórico; se não vierem dados, ele roda `/bills/{billId}/transactions`, que também usa o bucket de histórico. Toda transação processada segue para `transformCreditCardTransaction`, que prioriza `billPostDate` para compras `A_PRAZO`. citeturn0search0
3. A rede operacional observa CPF/CNPJ + produto + instituição. Ao estourar o limite (por exemplo, as 4 chamadas históricas no mês), o PS bloqueia até o dia 1.º do mês seguinte. Reexecutar o `sync:user` no mesmo CPF antes disso consome outro slot, então rodamos com cautela para não prejudicar outros usuários.* citeturn0search0

## Notas rápidas
- O limite é contado por CPF/CNPJ + instituição + produto; ao atingir, o PS bloqueia até o dia 1.º do mês seguinte. citeturn0search0
- As janelas “recentes” (≤6 dias) caem no bucket de alta frequência (240/mês); qualquer faixa maior entra no bucket de baixa frequência (4/mês). citeturn0search0
- O `sync:user` usa só os endpoints históricos (`/transactions` e `/bills/{billId}/transactions`), consumindo 1 dos 4 slots. O cron tenta primeiro `/transactions-current` (240/mês) e só recorre à fatura se necessário, retornando ao bucket de 4/mês. citeturn0search0

## Recomendações rápidas
- Preserve `/transactions-current` para sincronizações frequentes (cron) e deixe `/transactions`/`bills/{billId}/transactions` apenas para ressincronizações completas ou quando o cron não conseguir dados recentes. Essa separação economiza limite mensal. citeturn0search0
- Documente para os times de dados que `billPostDate` pode apontar meses à frente; se quiserem ver sempre a data da compra, terão que mudar a transformação `getTransactionDate`. O limite segue sendo o mesmo, porque o dado já saiu da API — não precisamos refazer fetchs extras. citeturn0search0

*Links oficiais foram consultados em novembro de 2025 e podem evoluir; consulte a área do desenvolvedor do Open Finance Brasil para versões futuras dos recursos.
