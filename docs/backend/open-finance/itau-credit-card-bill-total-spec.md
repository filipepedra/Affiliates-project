# Spec: Itaú credit-card bill total leaking into UnifiedTransactions

## Context

Users with Itaú credit cards are seeing the **total bill amount** as if it were a normal transaction in the app.  
This bill total should not be shown in transaction lists or analytics; only individual purchases should appear.

## Product objective

Prevent credit-card bill-total entries from appearing as expenses, income, or uncategorized transactions for Itaú users, without changing behavior for other banks.

## User-visible bug

- Bill total appears as an extra expense (usually ending in category `Outros`).
- Bill total also appears as positive balance/income (`CREDITO`).
- Net result is a distorted monthly view.

## Evidence collected in code

- Unified pipeline marks bill payments via `processBillPayments` in [`src/lib/sync-new-unified-transactions.ts`](/Users/alexaandrepaiva/worktrees/billing-itau/src/lib/sync-new-unified-transactions.ts) and [`src/lib/sync-unified-transactions.ts`](/Users/alexaandrepaiva/worktrees/billing-itau/src/lib/sync-unified-transactions.ts).
- Current credit-card bill-payment rule is strict: `sourceType=credit_card AND transactionType=PAGAMENTO AND creditDebitType=CREDITO` in [`src/lib/bill-payment-identifier.ts`](/Users/alexaandrepaiva/worktrees/billing-itau/src/lib/bill-payment-identifier.ts).
- Account-side bill-payment detection depends on name regex only in the same file.
- Unclassified `CREDITO` card transactions can fall back to `Outros` in [`src/lib/transactions/categorization/credit-card-transaction-categorization.ts`](/Users/alexaandrepaiva/worktrees/billing-itau/src/lib/transactions/categorization/credit-card-transaction-categorization.ts), and non-bill-payment credits are counted as income in [`src/lib/home-financial-summary.ts`](/Users/alexaandrepaiva/worktrees/billing-itau/src/lib/home-financial-summary.ts).

## Root-cause hypothesis

### RC-1 (most likely)

Itaú returns some bill-total records with non-standard markers (for example, missing or different `transactionType`), so they bypass the strict card-side rule and are treated as normal `CREDITO` transactions.

### RC-2 (possible concurrent effect)

Account-side payment records with Itaú-specific names may fail the regex match and stay as normal `DEBITO` transactions, becoming `Outros` expense entries.

Together, RC-1 + RC-2 explains the simultaneous "expense in Outros" and "income credit" symptoms.

## Scope

- In scope:
  - Detection and exclusion of bill-total/payment artifacts for Itaú only.
  - Preserve individual card purchases and refunds.
  - Backfill existing leaked records safely.
- Out of scope:
  - Reclassification redesign for all banks.
  - Changes to installment purchase display rules.

## Non-regression constraints

- No behavior changes for non-Itaú institutions.
- No changes to unrelated domains (split groups, notifications, auth, mobile).
- No hidden filtering based only on category label.

## Proposed solution

### 1) Provider-scoped normalization before bill-payment identification

Add Itaú-only normalization in the unified preparation path:

- New helper (server-side): `normalizeItauBillPaymentCandidate(...)`.
- Trigger only when provider is Itaú (`isItauProvider`-style check).
- Normalize candidate records when one of these is true:
  - explicit provider metadata flags bill/payment;
  - transaction name matches Itaú bill-payment lexical patterns;
  - cross-link with same bill cycle amount signal (optional second-phase hardening).

Output contract:
- Set `isBillPayment=true` for normalized candidates.
- Preserve raw fields (`transactionType`, `transactionName`) for audit/debug.
- Never mutate records from non-Itaú providers.

### 2) Strengthen account-side Itaú payment-name matcher

Extend regex patterns with known Itaú wording variants for bill payments.  
Keep matcher guarded by provider scope when pattern is Itaú-specific.

### 3) Keep analytics exclusion centralized

Do not add ad-hoc filters in each endpoint.  
Continue relying on `isBillPayment=false` query contracts already used by summary/routes.

### 4) Safe backfill for existing production rows

Create a dry-run/apply script:
- Dry-run: list affected rows grouped by user/month/provider/type.
- Apply:
  - mark confirmed leaked rows as `isBillPayment=true`;
  - optional recategorization cleanup only if needed;
  - trigger monthly financial snapshot rebuild for impacted periods.

## Implementation plan for AI execution

1. Add provider-aware detector in `src/lib/bill-payment-identifier.ts` (or dedicated helper in `src/open-finance/` + adapter call site).
2. Wire provider context into unified transformation path where required.
3. Add/adjust tests:
   - Itaú card bill-total with non-`PAGAMENTO` marker must become `isBillPayment=true`.
   - Itaú account payment aliases must become `isBillPayment=true`.
   - Non-Itaú equivalent samples must remain unchanged.
4. Add backfill script in `scripts/` with `--dry-run` default and explicit `--apply --yes`.
5. Document operational runbook update in `docs/backend/sync-open-finance-data.md` (repair section).

## Logs and observability

- Sentry:
  - Capture unexpected detector errors with tags:
    - `domain=bill_payment_detection`
    - `provider_scope=itau|other`
    - `stage=normalize|identify|backfill`
  - Do not send raw transaction names with PII fragments.
- Internal logs:
  - Count-only metrics per run:
    - `itau_candidates_seen`
    - `itau_candidates_marked_bill_payment`
    - `non_itau_candidates_marked_bill_payment` (must stay ~0)
    - `backfill_rows_updated`

## Validation and acceptance

### Automated

- Run `npm run test` and expect all tests passing.
- New tests must fail before fix and pass after:
  - `bill-payment-identifier.itau-card-bill-total.test.ts` (new)
  - `bill-payment-identifier.itau-account-payment-alias.test.ts` (new)

### Manual/API

For a known affected Itaú user:

1. Run sync (`npm run sync:user <user-id-or-email>`).
2. Call:
   - `/api/unified-transactions?view=summary&type=DEBITO`
   - `/api/unified-transactions?view=summary&type=CREDITO`
   - `/api/unified-transactions?view=transactions&statementMode=1&creditCardAccountIds[]=...`
3. Verify:
   - bill-total entries are absent from summary totals;
   - individual purchases remain visible in statement mode;
   - no new false positives in non-Itaú accounts.

### Production evidence query checklist

After deploy, run read-only checks:

- Count Itaú `credit_card` rows with bill-payment lexical signatures where `isBillPayment=false` (should trend to zero).
- Count non-Itaú rows newly marked by the new detector (should be zero or explicitly justified).
- Compare pre/post monthly income+expense deltas for affected users; expected change equals removed leaked bill totals.

## Rollout

1. Ship detector + tests.
2. Monitor logs/Sentry for 24h.
3. Execute backfill in dry-run.
4. Review output and run apply.
5. Rebuild affected monthly snapshots.
6. Confirm user-facing metrics.

## Risks and mitigations

- Risk: false-positive hiding of valid credit events.
  - Mitigation: Itaú-only guard + explicit allowlist tests for cashback/estorno.
- Risk: partial backfill.
  - Mitigation: idempotent script + dry-run JSON report + rerunnable apply.

## Current investigation limitation

Direct production DB verification from this workspace is currently blocked by connectivity to the production Neon endpoint.  
The implementation plan above is therefore based on code-level evidence and should include the production SQL verification step immediately when network access is available.
