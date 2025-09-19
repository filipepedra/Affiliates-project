# 🛠️ Admin Routes - Regras Importantes

## ⚠️ REGRA CRÍTICA: Adicionar Rotas Admin

Quando criar uma nova rota em `/src/app/admin/`, **SEMPRE** adicionar ela na lista estática em:
`/src/app/api/admin/routes/route.ts`

### 📋 Processo para Nova Rota Admin:

1. **Criar a página:**

   ```
   /src/app/admin/minha-nova-rota/page.tsx
   ```

2. **Adicionar na lista estática:**
   ```typescript
   // Em /src/app/api/admin/routes/route.ts
   const ADMIN_ROUTES: AdminRoute[] = [
     // ... rotas existentes
     {
       path: "/admin/minha-nova-rota",
       title: "Minha Nova Ferramenta",
       description: "Descrição da nova ferramenta",
       icon: "🔧",
     },
   ];
   ```

### 🚨 Por que é necessário?

- ❌ **Não funciona detecção automática em produção** (Vercel/Netlify)
- ✅ **Lista estática funciona em dev e prod**
- ✅ **Mais rápido e confiável**

### ✅ Resultado:

- A nova rota aparecerá automaticamente no painel `/admin`
- Estará protegida pelo layout admin
- Funcionará tanto em desenvolvimento quanto produção

---

**Lembrete:** Sem adicionar na lista, a rota não aparecerá no painel admin!
