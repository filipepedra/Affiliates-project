# Sistema de Categorização MCC

Este documento explica como usar o sistema de categorização de códigos MCC (Merchant Category Code) no Teller.

## 📋 Visão Geral

O sistema categoriza automaticamente códigos MCC em 17 categorias pré-definidas usando IA (Gemini) e permite revisão manual das categorizações.

### Categorias Disponíveis

- Moradia
- Serviços financeiros
- Restaurantes e bares
- Mercado
- Delivery de comida
- Compras
- Cuidados pessoais
- Presentes e doações
- Educação
- Lazer e cultura
- Pets
- Saúde
- Transporte
- Assinaturas
- Viagens
- Tributos
- Outros

## 🚀 Como Usar

### 1. Categorização Automática

Execute o script para categorizar todos os códigos MCC:

```bash
npm run mcc:categorize
```

Este comando:

- Carrega os códigos do arquivo `src/data/mcc_codes.json`
- Processa em lotes usando o Gemini
- Salva os resultados em `src/data/mcc-mappings.json`

### 2. Revisão Manual

Acesse a interface de revisão em:

```
http://localhost:3000/admin/mcc-categorization
```

A interface permite:

- ✅ Filtrar por status (todos, não verificados, baixa confiança)
- 🔍 Buscar por código, descrição ou categoria
- ✏️ Editar categorias manualmente
- ✓ Marcar categorizações como verificadas

### 3. Uso no Código

#### Hook para Categoria Única

```typescript
import { useMCCCategory } from '@/hooks/use-mcc-category';

function TransactionCard({ mccCode }: { mccCode: string }) {
  const { category, loading, error } = useMCCCategory(mccCode);

  if (loading) return <div>Carregando...</div>;
  if (error) return <div>Erro: {error}</div>;
  if (!category) return <div>Categoria não encontrada</div>;

  return <div>Categoria: {category.category}</div>;
}
```

#### Hook para Múltiplas Categorias

```typescript
import { useMCCCategories } from '@/hooks/use-mcc-category';

function TransactionsList({ mccCodes }: { mccCodes: string[] }) {
  const { categories, loading, error } = useMCCCategories(mccCodes);

  return (
    <div>
      {Object.entries(categories).map(([code, category]) => (
        <div key={code}>
          MCC {code}: {category.category}
        </div>
      ))}
    </div>
  );
}
```

#### Função Direta

```typescript
import { getCategoryByMCC } from "@/lib/mcc-mapping";

async function categorizeTransaction(mccCode: string) {
  const category = await getCategoryByMCC(mccCode);
  return category?.category || "Outros";
}
```

#### Componente Pronto

```typescript
import { MCCCategoryDisplay } from '@/components/mcc-category-display';

function Transaction({ mccCode }: { mccCode: string }) {
  return (
    <MCCCategoryDisplay
      mccCode={mccCode}
      showDescription
      showConfidence
      showReasoning
    />
  );
}
```

### 4. API Endpoints

#### Buscar Categoria Única

```
GET /api/mcc-category?code=5912
```

Resposta:

```json
{
  "success": true,
  "data": {
    "description": "Drug Stores and Pharmacies",
    "category": "Saúde",
    "confidence": 0.9,
    "reasoning": "Farmácias vendem medicamentos e itens relacionados à saúde",
    "verified": false
  }
}
```

#### Buscar Múltiplas Categorias

```
GET /api/mcc-category?codes=5912,5814,0742
```

#### Buscar Todos os Mapeamentos

```
GET /api/mcc-mappings
```

## 📊 Estatísticas

Após a categorização automática de 981 códigos MCC:

- ✅ **100% processados** - Todos os códigos foram categorizados
- ⚠️ **29 códigos** com baixa confiança (<70%) - Precisam revisão
- 🔍 **981 códigos** não verificados - Aguardam validação manual

### Distribuição por Categoria:

- Viagens: 532 códigos (54.2%)
- Transporte: 180 códigos (18.3%)
- Outros: 90 códigos (9.2%)
- Compras: 52 códigos (5.3%)
- Moradia: 32 códigos (3.3%)
- Lazer e cultura: 23 códigos (2.3%)
- Saúde: 18 códigos (1.8%)
- Demais categorias: 54 códigos (5.5%)

## 🔧 Estrutura de Arquivos

```
src/
├── data/
│   ├── mcc_codes.json          # Códigos MCC originais
│   └── mcc-mappings.json       # Mapeamento código → categoria
├── lib/
│   ├── constants/
│   │   └── expense-categories.ts   # ← Categorias centralizadas
│   └── mcc-mapping.ts          # Service principal
├── hooks/
│   └── use-mcc-category.ts     # Hooks React
├── components/
│   └── mcc-category-display.tsx # Componentes UI
├── app/
│   ├── api/
│   │   ├── mcc-category/route.ts    # API busca categoria
│   │   └── mcc-mappings/route.ts    # API todos mapeamentos
│   └── admin/
│       └── mcc-categorization/page.tsx # Interface revisão
└── scripts/
    └── categorize-mcc-codes.ts # Script categorização
```

## 🏗️ Constantes Centralizadas

O sistema usa um arquivo único para definir todas as categorias:

```typescript
// src/lib/constants/expense-categories.ts
export const EXPENSE_CATEGORIES = [
  "Moradia",
  "Serviços financeiros",
  "Restaurantes e bares",
  // ... todas as 17 categorias
] as const;

// Funções helper disponíveis:
export const getCategoryColor = (category: string) => { ... };
export const formatCategoriesForPrompt = () => { ... };
```

**Vantagens:**

- ✅ **Single Source of Truth** - Mudanças em 1 lugar afetam tudo
- ✅ **Type Safety** - TypeScript garante tipagem correta
- ✅ **Autocomplete** - IDE sugere categorias automaticamente
- ✅ **Cores consistentes** - Paleta centralizada

## ⚡ Performance

- **Cache em memória** - Acesso instantâneo após carregamento inicial
- **Busca O(1)** - Lookup direto por código MCC
- **Bundle otimizado** - JSON compacto (~400KB)
- **API cacheada** - Cache HTTP de 1 hora
- **Constantes compiladas** - Categorias em memória

## 🎯 Próximos Passos

1. **Revisar categorizações** - Foque nos códigos com baixa confiança
2. **Validar categorias** - Marque como verificadas as corretas
3. **Integrar nas transações** - Use o sistema na categorização automática
4. **Monitorar precisão** - Acompanhe feedback dos usuários

## 🐛 Troubleshooting

### Erro "Mapeamentos não encontrados"

- Verifique se o arquivo `src/data/mcc-mappings.json` existe
- Execute `npm run mcc:categorize` para gerar os mapeamentos

### Categorização com baixa qualidade

- Ajuste os prompts no script de categorização
- Revise manualmente na interface `/admin/mcc-categorization`

### Performance lenta

- Verifique se o cache está sendo usado
- Considere implementar cache Redis para múltiplas instâncias
