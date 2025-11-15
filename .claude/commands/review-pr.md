# Review PR

Por favor, realize uma revisão completa das mudanças antes de criar o Pull Request:

## 1. Análise de Código
- Verifique se há erros de TypeScript executando `npx tsc --noEmit`
- Execute os testes com `npm test` e garanta que todos passem
- Execute o linter com `npm run lint` e corrija problemas críticos
- Verifique a formatação com `npm run format:check`

## 2. Segurança
- Verifique se não há credenciais ou secrets hardcoded
- Confirme que variáveis sensíveis NÃO têm prefixo `NEXT_PUBLIC_`
- Revise imports do Open Finance: NUNCA devem ser usados em client components
- Verifique vulnerabilidades: SQL injection, XSS, command injection
- Valide inputs de usuário em API routes

## 3. Arquitetura & Padrões do Projeto
- **Data Flow:** Client → Hook → API Wrapper → Route Handler → Serializer
- **Open Finance:** Credenciais apenas server-side, acesso via `/api/*`
- **Transações:** Se modificou lógica, atualize unified-transactions E Inngest functions
- Serializers usados em todas as API routes antes de retornar ao client
- Imports `@/*` funcionando corretamente

## 4. Qualidade de Código
- Code smells ou duplicação
- Funções muito longas que precisam refatoração
- Tratamento adequado de erros
- Logging apropriado para debugging
- Comentários úteis em lógica complexa

## 5. Performance
- Queries do Prisma otimizadas (use `select` e `include` apropriadamente)
- Cache de React Query configurado corretamente nos hooks
- Evite N+1 queries
- Bundle size (execute `ANALYZE=true npm run build` se necessário)

## 6. Testes
- Cobertura adequada para novas features
- Testes existentes ainda passam
- Edge cases cobertos

## 7. Checklist Final
- [ ] TypeScript compila sem erros
- [ ] Testes passam
- [ ] Lint passa
- [ ] Sem credenciais expostas
- [ ] Padrões arquiteturais seguidos
- [ ] Performance aceitável
- [ ] Commits bem descritos

Após a revisão, forneça um resumo dos problemas encontrados e sugestões de melhorias.
