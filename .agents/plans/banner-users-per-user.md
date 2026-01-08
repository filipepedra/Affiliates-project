```md
# ExecPlan for grouping banner users per user

Administradores precisam ver um cartão por usuário que está com o banner ativo, e dentro desse cartão todo o histórico de consentimentos rejeitados que acionam o banner. A versão atual agrupa por instituição, então um usuário com múltiplos consentimentos distintos gera vários cartões, o que dificulta o diagnóstico. Esta ExecPlan descreve como mudar o backend e a UI para agrupar por usuário mantendo, dentro do cartão, a lista de instituições/consents responsáveis.

## Interfaces and Expected Behavior

- The backend route `/api/admin/banner-users` must return one record per user containing:
  - `userId`, `email`, `name`.
  - `lastRejectedAt`: the most recent rejection timestamp among all consents for that user.
  - `totalRejectedConsents`: number of rejected consent entries the user has.
  - `consentGroups`: an array where each entry corresponds to an institution key (the same logic used by `bannerConsents`) and includes:
    - `institutionLabel`: the human-readable label (formatted like the banner does).
    - `institutionNames`: raw names encountered for that key.
    - `accountTypes`: union of account types tied to the consents under that key.
    - `pendingConsents`: the list of consent ids or similar identifying info (optional but useful to show in the UI).
- `useAdminBannerUsers` should expose this new structure, and the page component should map `records` to a list of cards, each showing the user info and, within the card, the `consentGroups` list (with institution label, account types, and counts).
- The UI must still show loading skeletons, error state, and empty state, but the cards now reflect per-user grouping. Each card may include a subsection listing all `consentGroups` with their institution label and data.
- The admin routes list must keep the `/admin/banner-users` entry so navigation stays intact.

## Implementation Steps

1. Update `src/lib/admin/banner-users.ts` (or equivalent shared helper) to define the new interfaces for per-user records and consent groups.
2. Modify `/api/admin/banner-users/route.ts` to:
   - Fetch all rejected consents alongside `user` and `accounts`.
   - Group them by `userId` first, then inside each user group by the institution normalization key (using `normalizeInstitutionName`).
   - Build the payload with `lastRejectedAt`, `totalRejectedConsents`, and `consentGroups`.
   - Respect `limit` query param by capping the result length after sorting by `lastRejectedAt`.
3. Adjust `getAdminBannerUsers` in `src/lib/api.ts` so the response type matches the new structure. Keep limit parameter.
4. Update `src/hooks/use-admin-banner-users.ts` to reflect the new return type.
5. Update `src/app/admin/banner-users/page.tsx`:
   - For each record render the user header (email, name, last rejection).
   - Inside the card, iterate `consentGroups` and display institution-specific details (label, account types, number of consents).
   - Provide a list (or chips) of the raw `institutionNames` if helpful.
   - Preserve existing skeleton/error/empty UI patterns.

## Progress

- [ ] Backend response now groups by user and includes consent group metadata.
- [ ] Hook/api client updated to the new response shape.
- [ ] Admin page renders one card per user showing all problematic consent groups.

## Decisions Log

- Grouping per user is simpler for admins to scan since the user identity displays once per card. The institution grouping still exists inside the card but no longer drives the card boundaries.
  Note: added new ExecPlan to capture the new aggregation requirement before touching the files.
```
