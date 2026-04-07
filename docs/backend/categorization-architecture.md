# Transaction Categorization Architecture

## Overview

This document describes the architecture of the transaction categorization system, which was refactored from a monolithic admin page into reusable, modular backend functions.

## Architecture Diagram

```
┌─────────────────────────────────────────────────────────────┐
│                    CLIENT (Browser)                        │
├─────────────────────────────────────────────────────────────┤
│  Admin UI  │  Components  │  Other Pages                   │
│     │      │      │       │      │                         │
│     └──────┼──────┼───────┼──────┘                         │
│            │      │       │                                │
│            └──────┼───────┘                                │
│                   │                                        │
│            ┌──────▼──────┐                                 │
│            │ llm-caller  │                                 │
│            │   (fetch)   │                                 │
│            └──────┬──────┘                                 │
└───────────────────┼────────────────────────────────────────┘
                    │ HTTP POST
                    │ /api/categorize-transaction
                    │
┌───────────────────┼────────────────────────────────────────┐
│                   │              SERVER (Node.js)         │
│            ┌──────▼──────┐                                 │
│            │ API Route   │                                 │
│            │   /api/     │                                 │
│            │categorize-  │                                 │
│            │transaction  │                                 │
│            └──────┬──────┘                                 │
│                   │                                        │
│            ┌──────▼──────┐                                 │
│            │ langchain   │                                 │
│            │    Model    │                                 │
│            └─────────────┘                                 │
│                                                             │
├─────────────────────────────────────────────────────────────┤
│  Cron Jobs  │  Scripts   │  Other Server Code              │
│      │      │     │      │       │                         │
│      └──────┼─────┼──────┼───────┘                         │
│             │     │      │                                 │
│             └─────┼──────┘                                 │
│                   │                                        │
│            ┌──────▼──────┐                                 │
│            │ llm-caller  │                                 │
│            │(langchain)  │                                 │
│            └──────┬──────┘                                 │
└───────────────────┼────────────────────────────────────────┘
                    │
┌───────────────────▼────────────────────────────────────────┐
│           CATEGORIZATION MODULES                           │
├─────────────────────────────────────────────────────────────┤
│  Credit Card Categorization                                 │
│  ├── creditCardDebitIdentifier()                           │
│  ├── creditCardDebitClassifierGeneric()                    │
│  ├── creditCardDebitClassifierIfood()                      │
│  ├── creditCardDebitClassifierApple()                      │
│  ├── creditCardCreditClassifier()                          │
│  └── creditCardTransactionCategorization()                 │
│                                                             │
│  Account Categorization                                     │
│  ├── accountDebitIdentifierGeneric()                       │
│  ├── accountDebitIdentifierPJ()                            │
│  ├── accountCreditIdentifierGeneric()                      │
│  ├── accountCreditIdentifierPJ()                           │
│  ├── accountIdentifier()                                   │
│  ├── accountDebitClassifier()                              │
│  ├── accountCreditClassifier()                             │
│  └── accountClassifier()                                   │
│                                                             │
│  Shared Utilities                                           │
│  ├── createMccMap()                                        │
│  ├── normalize()                                           │
│  ├── classifyByTransactionName()                           │
│  └── formatCreditCategoriesForPrompt()                     │
└─────────────────────────────────────────────────────────────┘
```

## File Structure

```
src/
├── lib/
│   └── transactions/
│       ├── types.ts                              # Type definitions
│       └── categorization/
│           ├── llm-caller.ts                     # Universal LLM caller
│           ├── utils.ts                          # Shared utilities
│           ├── credit-card-transaction-categorization.ts
│           └── account-transaction-categorization.ts
├── app/
│   ├── api/
│   │   └── categorize-transaction/
│   │       └── route.ts                          # LLM API endpoint
│   └── admin/
│       └── teste-categorizador/
│           └── page.tsx                          # Admin UI (refactored)
└── data/
    ├── mcc_codes.json
    ├── credit_card_debit_categories_examples.json
    ├── account_debit_categories_examples.json
    └── account_credit_categories_examples.json
```

## Core Components

### 1. LLM Caller (`llm-caller.ts`)

**Purpose**: Universal interface for calling LLM in any context

**Key Features**:

- Auto-detects browser vs server environment
- Client-side: Uses `fetch()` to call API endpoint
- Server-side: Uses `langchainModel` directly via dynamic import
- Handles errors and response parsing

### 2. Credit Card Categorization

**Purpose**: Categorize credit card transactions

**Flow**:

1. `creditCardDebitIdentifier()` - Analyze transaction (merchant, MCC, amount, time)
2. Choose appropriate classifier based on merchant name:
   - `creditCardDebitClassifierGeneric()` - Default classifier
   - `creditCardDebitClassifierIfood()` - iFood-specific rules
   - `creditCardDebitClassifierApple()` - Apple-specific rules
3. `creditCardCreditClassifier()` - Handle refunds/cashback
4. `creditCardTransactionCategorization()` - Main orchestrator

### 3. Account Categorization

**Purpose**: Categorize bank account transactions

**Flow**:

1. `accountIdentifier()` - Route to appropriate identifier based on transaction type
2. For debit transactions:
   - `accountDebitIdentifierGeneric()` - Generic analysis
   - `accountDebitIdentifierPJ()` - With company data (CNPJ lookup)
3. For credit transactions:
   - `accountCreditIdentifierGeneric()` - Generic analysis
   - `accountCreditIdentifierPJ()` - With company data (CNPJ lookup)
4. Brasil API routing guard (shared by debit/credit wrappers):
   - Use Brasil API lookup only when `partiePersonType === "PESSOA_JURIDICA"` and `validarCNPJ(partieCnpjCpf) === true`
   - Skip lookup for `PESSOA_NATURAL` (`skip_natural_person`), any unknown/missing person type (`skip_unknown_person_type`), and invalid PJ CNPJ (`skip_invalid_cnpj`)
   - If lookup fails unexpectedly, keep fallback to generic identifier flow
5. `accountClassifier()` - Route to appropriate classifier
6. `accountDebitClassifier()` / `accountCreditClassifier()` - Final categorization

### 4. Shared Utilities

**Purpose**: Common functions used across categorization modules

- `createMccMap()` - Build MCC code lookup table
- `normalize()` - Text normalization for comparison
- `classifyByTransactionName()` - Keyword-based classification
- `formatCreditCategoriesForPrompt()` - Format categories for LLM prompts

## Data Flow

### Client-Side (Browser)

```
Admin UI → llm-caller.ts → fetch() → /api/categorize-transaction → Gemini API
```

### Server-Side (Node.js)

```
Cron/Script → llm-caller.ts → langchainModel → Gemini API
```

## Category Canonicalization Contract

### Internal vs Display Uncategorized

- Canonical persistence for categorizable uncategorized transactions is `"Outros"`.
- Legacy sentinel `__UNCATEGORIZED__` is read-compatibility only and must not be written by new flows.
- User-facing APIs/UI must always expose display-safe canonical labels.
- Storage normalization rules:
  - `normalizeCategoryForStorage` always maps `null`, `undefined`, `""`, `__UNCATEGORIZED__`, `"Sem categoria"` and `"Serviços"` to `"Outros"`.
  - Flow eligibility is enforced by callers (for example Inngest chunk queries), not by `normalizeCategoryForStorage`.
  - `category = null` may still exist in DB as a transient pending/retry state before categorization succeeds.
- Display normalization rules:
  - `__UNCATEGORIZED__`, `"Sem categoria"`, `"Serviços"` and `null` => `"Outros"`.
- Query compatibility:
  - Filtering by `"Outros"` must include canonical `"Outros"` and `null` rows while async categorization is pending.

### Shared Taxonomy Additions

- Canonical expense categories now include `"Transferências"` and `"Saques"`.
- Canonical income categories now include `"Transferências"`.
- Categorization flows and category validation should rely on shared constants so prompt/category lists remain aligned.

## Type System

### Core Interfaces

- `CreditCardDebitIdentifier` - Credit card analysis result
- `AccountDebitIdentifierGeneric` - Generic account debit analysis
- `AccountDebitIdentifierPJ` - Account debit with company data
- `AccountCreditIdentifierGeneric` - Generic account credit analysis
- `AccountCreditIdentifierPJ` - Account credit with company data
- `ClassificationResult` - Final categorization result
- `EmpresaData` - Company information from CNPJ lookup

## Error Handling

All functions include comprehensive error handling:

- Try-catch blocks around LLM calls
- JSON parsing error handling
- API response validation
- Graceful fallbacks for missing data
- Detailed console logging for debugging

## Performance Considerations

1. **Dynamic Imports**: LLM model only loaded when needed (server-side)
2. **Client-Side Optimization**: Uses fetch API instead of bundling server code
3. **Caching**: MCC map created once at module level
4. **Rate Limiting**: 1-second delay between API calls in admin UI

## Security

1. **Environment Isolation**: API keys only accessible server-side
2. **Input Validation**: All prompts validated before sending to LLM
3. **Error Sanitization**: Sensitive information not exposed in error messages

## Future Enhancements

1. **Caching**: Cache LLM responses for identical transactions
2. **Batch Processing**: Process multiple transactions in single LLM call
3. **Model Selection**: Support for different LLM models
4. **Analytics**: Track categorization accuracy and performance
5. **A/B Testing**: Compare different categorization strategies
