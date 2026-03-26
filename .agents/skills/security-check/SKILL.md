---
name: security-check
description: Codebase security check
metadata:
  short-description: Codebase security check
---

# Security Check

## Objective

Perform a complete security audit on the current codebase, focusing on the most critical vulnerabilities for this project:

## Instructions

### 1. Credential Exposure

#### Environment Variables

- Ensure no hardcoded secrets exist in the codebase
- Confirm that sensitive variables do not use the `NEXT_PUBLIC_` prefix
- Validate that only the following may be public:
  - `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`
  - `NEXT_PUBLIC_SEGMENT_WRITE_KEY`
  - `NEXT_PUBLIC_POSTHOG_KEY`

#### Server-Only Imports

- `src/open-finance/*` is never imported in client components
- Open Finance credentials are accessed server-side only
- Token managers are used only inside API routes

### 2. OWASP Top 10 Vulnerabilities

#### SQL Injection

- All Prisma queries use proper parameterization
- No raw SQL with string concatenation
- Inputs are validated before any query execution

#### XSS (Cross-Site Scripting)

- User input is sanitized before rendering
- React’s automatic escaping is used correctly
- `dangerouslySetInnerHTML` is avoided or sanitized
- Security headers are properly configured

#### Command Injection

- No shell command execution with user input
- If `child_process` is used, all inputs are validated/escaped

#### Authentication & Authorization

- Clerk authentication is enforced in all sensitive API routes
- `auth()` from Clerk is used correctly
- Users can only access their own data (ownership validation)
- Open Finance tokens are isolated per user

#### Sensitive Data Exposure

- Logs do not contain sensitive data (tokens, passwords, CPF)
- Errors do not expose stack traces in production
- Serializers remove sensitive fields before returning data to clients

### 3. Project-Specific Security

#### Open Finance Integration

- Tokens are stored securely (in DB, not in global memory)
- Token refresh flow is implemented correctly
- Rate limiting is considered
- SSL/TLS certificate validation is enforced

#### API Routes

- CORS is properly configured
- Rate limiting is applied to public endpoints
- Input validation (Zod or similar) is used
- Responses do not leak internal information

#### Database (Prisma)

- Connection string is never exposed to the client
- Prisma Client is used correctly (singleton pattern)
- Migrations are applied safely
- Backups are configured

### 4. Dependencies & Supply Chain

- `npm audit` has been run and critical vulnerabilities fixed
- Dependencies are updated (no outdated or unmaintained versions)
- Lockfile (`package-lock.json`) is committed

### 5. Production Readiness

- `NODE_ENV=production` is respected
- Error handling does not leak details in production
- Sentry is configured for monitoring
- Security headers (CSP, HSTS, etc.) are reviewed in `next.config.mjs`

## Output

- Run `npm audit` now and analyze the codebase for the issues listed above
- List all detected risks in order of severity (Critical, High, Medium, Low)
- Provide actionable recommendations for fixing each one.
