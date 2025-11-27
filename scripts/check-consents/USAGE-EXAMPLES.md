# Usage Examples - Revoke Unhealthy Consents

> This script now runs the same synchronization logic as `npm run sync:consents` for the user’s CPF before validating token health, so the checks use the latest consent state.

> **Location**: `scripts/check-consents/`

## Basic Usage

### Check a single user

```bash
# Using npm script (recommended)
npm run consents:revoke-unhealthy user@example.com

# Or direct execution
npx ts-node scripts/check-consents/revoke-unhealthy-consents.ts user@example.com
```

This will:

1. Find the user with email `user@example.com`
2. Validate all their consents
3. Automatically revoke any unhealthy consents
4. Display a summary report

### Multiple users (sequential)

```bash
npm run consents:revoke-unhealthy user1@example.com
npm run consents:revoke-unhealthy user2@example.com
npm run consents:revoke-unhealthy user3@example.com
```

## Typical Scenarios

### Scenario 1: All consents are healthy

```
✅ Found user: John Doe (john@example.com)
   Total consents to check: 2

🔬 Starting consent validation...

  🔄 Testing token refresh for consent: Banco do Brasil (...)
    ✅ Token refresh successful - HEALTHY
  🔄 Testing token refresh for consent: Itaú (...)
    ✅ Token refresh successful - HEALTHY

📋 Processing unhealthy consents...

Total Consents Checked:     2
  ✅ Healthy:               2
  ❌ Unhealthy:             0
  🗑️  Successfully Revoked:  0
  ⚠️  Revocation Failed:     0

✨ Health check completed successfully!
```

### Scenario 2: One unhealthy consent found and revoked

```
✅ Found user: Jane Smith (jane@example.com)
   Total consents to check: 3

🔬 Starting consent validation...

  🔄 Testing token refresh for consent: Banco do Brasil (...)
    ✅ Token refresh successful - HEALTHY
  🔄 Testing token refresh for consent: Itaú (...)
    ❌ Token refresh failed - UNHEALTHY
       Error: Failed to refresh OpenFinance token after 3 attempts: FALHA_FLUXO_REFRESH_TOKEN
  🔄 Testing token refresh for consent: Nubank (...)
    ✅ Token refresh successful - HEALTHY

📋 Processing unhealthy consents...

  🔄 Attempting to revoke consent: Itaú (...)
    📡 Revoke request sent to Open Finance
    ✅ Status updated to REJECTED in database

Total Consents Checked:     3
  ✅ Healthy:               2
  ❌ Unhealthy:             1
  🗑️  Successfully Revoked:  1
  ⚠️  Revocation Failed:     0

Unhealthy Consents:
  • Itaú
    Error: Failed to refresh OpenFinance token after 3 attempts: FALHA_FLUXO_REFRESH_TOKEN
    Revoke: ✅ Revoked

✨ Health check completed successfully!
```

### Scenario 3: User not found

```bash
$ npx ts-node scripts/check-consents/revoke-unhealthy-consents.ts nonexistent@example.com

╔════════════════════════════════════════════════════════════════╗
║           CONSENT HEALTH CHECK SCRIPT                          ║
╚════════════════════════════════════════════════════════════════╝

🔍 Looking for user with email: nonexistent@example.com
❌ User not found with email: nonexistent@example.com
```

### Scenario 4: User with no active consents

```
✅ Found user: Bob Johnson (bob@example.com)
   Total consents to check: 0

ℹ️  No active consents found for this user.
```

## Integration into CI/CD

### Running as a scheduled check

In your CI/CD pipeline, you could run this periodically:

```bash
#!/bin/bash
# check_all_users_health.sh

# Get all unique user emails from the database
EMAILS=$(npm run db:query "SELECT DISTINCT email FROM User WHERE email IS NOT NULL")

for email in $EMAILS; do
  echo "Checking consent health for: $email"
  npm run consents:revoke-unhealthy "$email"
  echo "---"
done
```

### GitHub Actions Example

```yaml
name: Check Consent Health

on:
  schedule:
    - cron: "0 2 * * *" # Run daily at 2 AM UTC

jobs:
  check-consent-health:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - uses: actions/setup-node@v3
        with:
          node-version: "18"
      - run: npm install
      - name: Check consent health for users
        env:
          DATABASE_URL: ${{ secrets.DATABASE_URL }}
          NEXT_PUBLIC_CELCOIN_API_URL: ${{ secrets.NEXT_PUBLIC_CELCOIN_API_URL }}
        run: |
          npm run consents:revoke-unhealthy "user1@example.com"
          npm run consents:revoke-unhealthy "user2@example.com"
```

## Troubleshooting

### Script won't run

Make sure you have all dependencies installed:

```bash
npm install
```

### Database connection errors

Check your `.env` file has the correct `DATABASE_URL`:

```bash
echo $DATABASE_URL
```

### Open Finance credentials missing

Verify these environment variables are set:

- `NEXT_PUBLIC_CELCOIN_API_URL`
- `NEXT_PUBLIC_CELCOIN_RP_CLIENT_ID`
- `NEXT_PUBLIC_CELCOIN_RP_CLIENT_SECRET`

### User email not found

Double-check the email exists in your database:

```bash
# Example query (adjust for your DB)
SELECT email FROM User WHERE email = 'user@example.com';
```
