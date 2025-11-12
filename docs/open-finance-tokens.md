# Open Finance – Tokens (guia rápido)

O projeto usa dois tipos de tokens. O mais importante é saber QUANDO usar cada um.

## Dois tokens, dois propósitos

1) Token de Sistema (tokenManager)
- Para gerenciar consentimentos: criar, listar, revogar.
- Obtido automaticamente pelas funções de consents (você quase nunca chama .getToken()).

2) Token por Consentimento (openFinanceTokenManager)
- Para acessar dados do usuário: contas, saldos, transações, cartões.
- Um token por consentId, gerenciado automaticamente.

## Quando usar cada um

- Criar/Listar/Revogar consentimentos → Token de Sistema
- Acessar dados (accounts, transactions, credit-cards…) → Token por Consentimento
- Em geral, você NÃO precisa chamar .getToken(): as APIs internas já resolvem o token certo.

## Fluxos do dia a dia

### 1) Novo usuário (criar consentimento)
```ts
// Usa Token de Sistema internamente
const { authorizationUrl, id: consentId } = await createConsentDirectly(
  cpf,
  brandId,
  permissions
);

// Redirecione o usuário para autorizar no banco
redirect(authorizationUrl);

// Depois de autorizado (callback do banco), use o consentId para acessar dados
const accounts = await accountsApi.getAllAccounts(consentId);
```

### 2) Usuário já autorizado (consentimento ativo)
```ts
const accounts = await accountsApi.getAllAccounts(consentId);
const transactions = await accountsApi.getTransactions(consentId, accountId);
```

### 3) Vários bancos (múltiplos consentimentos)
```ts
const userConsents = ['consentA', 'consentB'];

const allAccounts = await Promise.all(
  userConsents.map(consentId => accountsApi.getAllAccounts(consentId))
);
```

Nota importante
- Cada consentimento exige uma chamada separada à API do Open Finance.
- Ex.: se o usuário tem 3 consentimentos (3 bancos), para buscar transações de cartão faremos 3 chamadas — uma por consentId.
```ts
const creditCardsByConsent = await Promise.all(
  consentIds.map(id => creditCardsApi.getTransactions(id, accountId, params))
);
```

## Como funciona por baixo dos panos (só o essencial)

- Cache em memória: tokens não são salvos no banco, só no processo Node.js.
- Auto-refresh: renovam antes de expirar (com folga) e também sob demanda.
- Retry: até 3 tentativas com backoff quando a renovação falha.
- Concurrency: evita corridas; se um refresh já está em andamento, outras chamadas esperam.
- Um token por consentId: o openFinanceTokenManager cria/reaproveita uma instância por consentId.
- Cleanup opcional: você pode limpar uma instância quando for uso pontual (openFinanceTokenManager.cleanup(consentId)).

## Onde fica no código

- Token de Sistema: `src/open-finance/tokenManager.ts`
- Token por Consentimento: `src/open-finance/openFinanceTokenManager.ts`
- APIs que usam os tokens: `src/open-finance/api.ts` (consents, resources, etc.)

## Dicas rápidas

- Esqueceu de passar o consentId certo? Você pode tomar 401/403 ou buscar dados do consentimento errado.
- Em alto volume (muitos consentIds), cada instância renova seu token de forma independente.
- Você raramente precisa lidar com tokens diretamente—prefira as funções de API do projeto.

## TL;DR
- Consents → Token de Sistema (automático)
- Dados do usuário → Token por Consentimento (automático, um por consentId)
- Múltiplos bancos → vários consentIds, cada um com seu token
- Tokens em memória, auto-refresh e retry com backoff
- **Importante:** cada consentimento exige uma chamada separada à API — não há forma de buscar dados de múltiplos bancos em uma única requisição
