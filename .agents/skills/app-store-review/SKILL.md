---
name: app-store-review
description: >-
  Pre-submission Apple App Store Review audit for the Teller Expo iOS app.
  Use before "Submit for Review", after TestFlight builds, or when the user
  asks to check App Store rejection risk.
metadata:
  short-description: Audit iOS App Store rejection risk (Teller Expo)
---

# App Store Review Audit (Teller iOS)

## Objective

Audit the current app state and identify any concrete reason Apple may reject the submission. Be strict and adversarial. If evidence is missing, return `UNKNOWN`, never "probably fine".

## Reviewer Model

- Reviewer in the US.
- Slow or unstable network.
- Uses a demo account.
- Tries to break auth and navigation quickly.

## Project-Specific Scope (must inspect)

- `apps/mobile/app.json`
- `apps/mobile/eas.json`
- `apps/mobile/package.json`
- `apps/mobile/App.tsx`
- `apps/mobile/src/config/runtime-policy.ts`
- `apps/mobile/src/webview/web-app-container.tsx`
- `apps/mobile/src/**` and `src/app/**` for account deletion/disclosure/privacy-entry points
- Relevant docs under `docs/mobile/**` and `docs/backend/**` when they provide operational or compliance context
- `PrivacyInfo.xcprivacy` or build-generated privacy manifest evidence

## Mandatory Execution Flow

1. Confirm mobile app root:
   - Prefer `apps/mobile`.
   - Only use another path if explicit evidence shows `apps/mobile` is inactive.
2. Collect config evidence:
   - App identity/version/build (`name`, `version`, `ios.bundleIdentifier`, `ios.buildNumber`).
   - iOS review-related keys (`supportsTablet`, `ITSAppUsesNonExemptEncryption`, scheme/deeplink).
   - EAS production setup (`build.production`, `submit.production.ios.ascAppId`, production env keys).
3. Run static rejection-risk checks:
   - 2.1 Completeness
   - 2.3 Metadata accuracy (code-repo-verifiable subset)
   - 2.5 Software requirements
   - 3.1.1 Payments/IAP
   - 4.2 Minimum functionality
   - 4.8 Sign in with Apple
   - 5.1.1 Privacy and permissions
   - 5.1.1(v) Account deletion
   - 5.1.1(ix) Regulated fintech submission signals
   - Privacy manifest presence and required-reasons alignment
4. Validate URLs reachable (`curl`) when URLs are present in config/docs.
5. If runtime/device validation is not executed in this run, mark the corresponding items `UNKNOWN`.
6. Produce the structured report exactly as specified below.

## Teller-Specific High-Priority Checks

1. `5.1.1(v) Account deletion`: must be reachable in-product and delete server-side. If not evidenced, mark `FAIL` or `UNKNOWN` with exact missing proof.
2. `4.2 Minimum functionality`: app is WebView-centric; verify there is meaningful native value beyond a thin wrapper (native auth bridge, resilient session/recovery, deep-link callbacks).
3. `3.1.1 Payments/IAP`: detect any digital upsell path that bypasses StoreKit.
4. `5.1.1 Privacy`: ensure permission purpose strings and analytics/tracking posture are coherent with actual SDK usage.
5. `5.1.1(ix) Regulated fintech`: remind manual legal-entity/licensing evidence for App Review Notes.
6. Privacy manifest: verify `PrivacyInfo.xcprivacy` exists or the build pipeline generates an equivalent manifest for Expo SDK 54+.

## Evidence Rules

- Every `PASS` must include at least one concrete artifact:
  - file path + key/value, or
  - command output summary, or
  - runtime observation.
- Every `FAIL` must include:
  - exact Apple guideline section,
  - rejection mechanism (why reviewer can reject),
  - minimum fix.
- Absence of a required route, file, or entry point that can be directly observed in the tree is enough for `FAIL`; reserve `UNKNOWN` for cases where the evidence exists but behavior cannot be verified.
- If not verifiable from available evidence, return `UNKNOWN` plus what must be checked.

## Output Format (required)

Use this exact section order:

1. `Decision`
   - `READY_FOR_SUBMISSION` or `NOT_READY_FOR_SUBMISSION` or `INSUFFICIENT_EVIDENCE`
2. `FAIL (sorted by rejection likelihood)`
3. `PASS`
4. `UNKNOWN`
5. `Will be rejected (must-fix before submit)` - re-list the subset of `FAIL` items that are blocking or near-certain rejection risks.
6. `Might be rejected (reviewer-dependent)` - re-list the remaining `FAIL` items that depend on reviewer interpretation.
7. `Metadata & App Store Connect manual checklist`
8. `Draft App Review Notes`
9. `Release Gate (non-guideline blockers)` (example: no fresh build artifact, EAS quota blockers)

## Suggested Commands

Use fast, deterministic commands and summarize outputs:

- `cat apps/mobile/app.json`
- `cat apps/mobile/eas.json`
- `cat apps/mobile/package.json`
- `rg -n "Sign in with Apple|oauth_apple|oauth_google|WebView|delete account|excluir conta|privacy|terms|subscription|IAP|StoreKit|restore" apps/mobile docs -S`
- `rg -n "delete account|excluir conta|DELETE" src/app/api -S`
- `curl -I --connect-timeout 5 --max-time 10 --max-redirs 0 <privacy/support/marketing URL>`

## Strictness Policy

- Do not soften risks.
- Do not claim runtime pass without executing runtime validation.
- Do not claim App Store Connect metadata completeness from repo-only evidence.
- If `package.json` includes analytics or tracking SDKs, verify `NSUserTrackingUsageDescription` and ATT handling; do not assume compliance from the dependency list alone.
- A code-level `oauth_apple` reference is not enough to PASS 4.8; require entitlement or built-binary evidence for Apple sign-in.
- External WebView navigation must be constrained or intentionally justified; unbounded `onShouldStartLoadWithRequest` is a review risk.
