# Sync User Consents Script

> **Location**: `scripts/sync-consents/`

## Overview

The `scripts/sync-consents/sync-user-consents.ts` script synchronizes consent statuses from the Open Finance HOLDER (bank) to your local database for a specific user. This ensures your database always has the latest consent information.
It reuses the same consent synchronization logic used by the runtime Open Finance pipeline (`syncConsentsForUser`), so manual and background sync behavior stay aligned.

## Purpose

- Update consent statuses from Open Finance backend
- Ensure new authorizations are reflected in the database
- Prepare data for transaction synchronization
- Useful after user authorizes a new bank connection

## Usage

### Option 1: Using npm script (Recommended)

```bash
npm run sync:consents <email>
```

### Option 2: Direct execution

```bash
npx tsx scripts/sync-consents/sync-user-consents.ts <email>
```

### Examples

```bash
# Using npm script
npm run sync:consents user@example.com

# Direct execution
npx tsx scripts/sync-consents/sync-user-consents.ts user@example.com
```

## What the Script Does

1. **Finds the user** by email address
2. **Retrieves user CPFs** from the database
3. **For each CPF**, calls Open Finance to get latest consent statuses
4. **Updates database** with the latest status information
5. **Reports results** including count of synced consents

## Output Format

The script provides detailed console output:

```
╔════════════════════════════════════════════════════════════════╗
║           USER CONSENT SYNCHRONIZATION SCRIPT                  ║
╚════════════════════════════════════════════════════════════════╝

🔍 Looking for user with email: user@example.com
✅ Found user: John Doe (user@example.com)

📱 CPFs to sync: 1
  1. 12345678900

🔄 Starting consent synchronization...

  📡 Syncing consents for CPF: 12345678900
    ✅ Successfully synced 3 consent(s)

╔════════════════════════════════════════════════════════════════╗
║                       SUMMARY REPORT                          ║
╚════════════════════════════════════════════════════════════════╝

Total CPFs processed:   1
  ✅ Successful:         1
  ❌ Failed:             0
  📊 Total consents:     3

✨ Consent synchronization completed!
```

## When to Use

Use this script when:

1. **User just authorized a new bank connection** - to update status from AWAITING_AUTHORIZATION to AUTHORISED
2. **Before running transaction sync** - to ensure consent statuses are current
3. **Troubleshooting consent issues** - to manually refresh consent data
4. **Testing the authorization flow** - to verify status updates work

## Error Handling

- **User not found**: Script exits with error message
- **No CPFs registered**: Script warns and exits gracefully
- **Sync failure**: Script logs error but continues with other CPFs

## Integration with Other Scripts

### Recommended Workflow

```bash
# 1. Sync consents first
npm run sync:consents user@example.com

# 2. Then check health
npm run consents:revoke-unhealthy user@example.com

# 3. If all healthy, transactions will sync on next cron run
# Or manually trigger with dashboard
```

## Database Changes

The script updates:

- `status`: Updated to reflect HOLDER status (AUTHORISED, AWAITING_AUTHORIZATION, REJECTED)
- `statusUpdateDateTime`: Updated using the timestamp provided by the HOLDER API

## Requirements

- User must exist in database with provided email
- User must have at least one CPF registered
- Network access to Open Finance API
- Proper environment variables configured

## Troubleshooting

### Script won't run

Make sure dependencies are installed:

```bash
npm install
```

### User not found

Verify the email exists:

```bash
npm run db:studio  # Use Prisma Studio to check users
```

### No CPFs registered

User needs to have CPF numbers saved. Check in Prisma Studio or database directly.

### Open Finance API errors

Verify environment variables are set:

- `NEXT_PUBLIC_CELCOIN_API_URL`
- `NEXT_PUBLIC_CELCOIN_RP_CLIENT_ID`
- `NEXT_PUBLIC_CELCOIN_RP_CLIENT_SECRET`

## File Structure

```
scripts/
└── sync-consents/
    ├── sync-user-consents.ts    # Main script
    └── SYNC-CONSENTS-README.md  # This documentation
```

## Related Scripts

- `npm run consents:revoke-unhealthy` - Validate consent health and revoke unhealthy ones
- `npm run sync:consents` - This script - sync consent statuses
- `npm run db:delete-user-data` - Delete all user data (including consents)
