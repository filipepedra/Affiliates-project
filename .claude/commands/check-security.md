# Security Check

Execute uma auditoria de segurança completa no código atual, focando nas vulnerabilidades mais críticas para este projeto:

## 1. Exposição de Credenciais

### Variáveis de Ambiente

- [ ] Verifique se NÃO há secrets hardcoded no código
- [ ] Confirme que variáveis sensíveis NÃO têm prefixo `NEXT_PUBLIC_`
- [ ] Valide que apenas estas podem ser públicas:
  - `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`
  - `NEXT_PUBLIC_SEGMENT_WRITE_KEY`
  - `NEXT_PUBLIC_POSTHOG_KEY`

### Server-Only Imports

- [ ] `src/open-finance/*` NUNCA importado em client components
- [ ] Credenciais Open Finance acessadas apenas server-side
- [ ] Token managers usados apenas em API routes

## 2. OWASP Top 10 Vulnerabilities

### SQL Injection

- [ ] Todas queries Prisma usam parametrização adequada
- [ ] Nenhum raw SQL com concatenação de strings
- [ ] Validação de inputs antes de queries

### XSS (Cross-Site Scripting)

- [ ] Dados de usuário sanitizados antes de renderizar
- [ ] Uso correto de React (escaping automático)
- [ ] `dangerouslySetInnerHTML` evitado ou sanitizado
- [ ] Headers de segurança configurados

### Command Injection

- [ ] Nenhuma execução de comandos shell com input de usuário
- [ ] Se usa `child_process`, inputs são validados/escapados

### Authentication & Authorization

- [ ] Clerk auth verificado em todas API routes sensíveis
- [ ] `auth()` do Clerk usado corretamente
- [ ] Usuários só acessam seus próprios dados (validação de ownership)
- [ ] Tokens Open Finance isolados por usuário

### Sensitive Data Exposure

- [ ] Logs não contêm dados sensíveis (tokens, senhas, CPF)
- [ ] Erros não expõem stack traces em produção
- [ ] Serializers removem campos sensíveis antes de retornar ao client

## 3. Segurança Específica do Projeto

### Open Finance Integration

- [ ] Tokens armazenados de forma segura (DB, não em memória global)
- [ ] Token refresh implementado corretamente
- [ ] Rate limiting considerado
- [ ] Validação de certificados SSL/TLS

### API Routes

- [ ] CORS configurado adequadamente
- [ ] Rate limiting em endpoints públicos
- [ ] Validação de input com schemas (Zod, etc)
- [ ] Responses não vazam informações internas

### Database (Prisma)

- [ ] Connection string não exposta ao client
- [ ] Prisma Client usado corretamente (singleton)
- [ ] Migrations aplicadas de forma segura
- [ ] Backups configurados

## 4. Dependencies & Supply Chain

- [ ] `npm audit` executado e vulnerabilidades críticas resolvidas
- [ ] Dependências atualizadas (sem versões muito antigas)
- [ ] Lockfile (`package-lock.json`) commitado

## 5. Production Readiness

- [ ] `NODE_ENV=production` respeitado
- [ ] Error handling não vaza detalhes em prod
- [ ] Sentry configurado para monitoramento
- [ ] Headers de segurança (CSP, HSTS, etc) - verificar em `next.config.mjs`

Execute `npm audit` agora e analise o código buscando os problemas acima. Liste todos os riscos encontrados por ordem de criticidade (Critical, High, Medium, Low) e forneça recomendações de correção.
