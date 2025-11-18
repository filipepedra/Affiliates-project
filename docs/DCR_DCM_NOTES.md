# DCR & DCM Notes

## O que são DCR e DCM
- **DCR (Dynamic Client Registration)** é o processo que registra dinamicamente o client (`dc-*`) do nosso consentimento junto ao emissor (ex: Itaú). Ele gera `client_id`, `client_secret` e mantém o cadastro do aplicativo que vai usar esses dados.
- **DCM (Dynamic Client Management)** é a etapa de manter aquele client: toda vez que pedimos um token (via Celcoin), eles fazem um `PUT /register/{dc-id}` para revalidar o client existente. Se o emissor revoga ou expira o `dc-*`, essa atualização falha com `ERRO_FLUXO_DCM`.
- **Observação**: o `dc-*` (client DCR) não é armazenado no nosso banco; ele vive dentro da Celcoin, que o associa a cada `consentId` no momento do onboarding.

## Fluxo entre Teller, Celcoin e o banco
- 1. `teller` chama `openFinanceTokenManager` (src/open-finance/api.ts) com o `consentId` e essa classe dispara `requestOpenFinanceToken` (src/open-finance/helper.ts). O payload é `client_id`, `client_secret` e `scope=consent:<consentId>` para `${NEXT_PUBLIC_CELCOIN_API_URL}/api/open-keys/token`.
- 2. Celcoin identifica o consentimento e o `dc-*` registrado para ele, executa o `PUT /register/{dc-id}` no emissor para revalidar o client e exige `scope=consent:<consentId>` para corresponder ao recurso.
- 3. Com o `dc-*` validado, Celcoin troca o client por um `access_token` e responde ao `teller`.
- 4. Teller usa esse token para chamar os endpoints expostos por Celcoin (`accounts`, `credit-cards-accounts`, etc.), e essas requisições são encaminhadas ao banco com o DCR atualizado.
- 5. O erro `ERRO_FLUXO_DCM` surge quando o banco rejeita o `PUT /register/{dc-id}` e, portanto, não permite que o token seja emitido; só recriando o DCR/consentimento é possível continuar.

## Relação com o fluxo de consentimentos
- Cada consentimento (`consentId`) vincula o usuário a permissões/recursos e ao client DCR que foi criado no momento do onboarding. O token é sempre solicitado como `scope=consent:<consentId>`, logo a Celcoin usa o DCR associado ao consentimento para emitir `access_token`.
- Se o DCR é revogado, mesmo que o token seja emitido o `GET /accounts` ou `.../credit-cards-accounts` vai falhar com `ERRO_FLUXO_DCM` porque o emissor rejeita o client.
- Criar um consentimento novo faz com que a Celcoin rode novamente todo o DCR e receba um `dc-*` válido de novo, eliminando o erro até o banco revogar novamente.

## Como evitar depender do usuário criar um novo consentimento
- **Nota**: esse workflow precisa rodar no lado da Celcoin, pois apenas eles controlam o `PUT /register/{dc-id}`/`POST /register` junto ao emissor; nós só recebemos o token resultante.
1. Detectar `ERRO_FLUXO_DCM` e automaticamente recriar o DCR: ao falhar o `PUT`, chamar o Celcoin para apagar o `dc-*` e executar um novo `POST /register`, atualizando o consentimento.
2. Manter monitoramento dos DCRs no backend da Celcoin, identificando quais consentimentos precisam de regeneração antes do usuário sincronizar.
3. Quando possível, implementar o fluxo direto com o Open Finance sem Celcoin — aí armazenamos o `dc-*` no nosso banco e controlamos o ciclo do DCR/consentId.

## Papel do nosso código
- `openFinanceTokenManager` (src/open-finance/openFinanceTokenManager.ts) organiza a emissão e atualização do token chamando `requestOpenFinanceToken` (src/open-finance/helper.ts). Essa chamada envia `client_id`, `client_secret` e `scope=consent:<consentId>` para o Celcoin.
- O backend não vê o `PUT /register/{dc-id}` porque ele ocorre no lado da Celcoin durante `requestOpenFinanceToken`.
- Para cada `consentId` usamos uma instância do token manager; o `consentScope` é o próprio `consentId`.

## Fallbacks e limitações atuais
- A modificação feita recentemente (fallback para `/transactions-current`) só atua depois que o token e o DCR estão válidos; ela não resolve o `ERRO_FLUXO_DCM` porque esse erro acontece antes de buscarmos contas/cartões.
- Até que o DCR seja recriado, a única recuperação garantida é revogar o consentimento e executar o fluxo de onboarding novamente.
