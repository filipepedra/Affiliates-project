# Consent Health Check Script

## Overview

The `scripts/check-consents/check-consents-health.ts` script validates the health of all consent connections for a specific user. It tests whether each consent's token can be refreshed with the Open Finance API, and automatically revokes any unhealthy consents.

## Purpose

- Identify consents with invalid or expired tokens
- Automatically revoke unhealthy consents to prevent errors during data sync
- Provide detailed reporting on consent status

## Usage

### Option 1: Using npm script (Recommended)

```bash
npm run consents:health-check <email>
```

### Option 2: Direct execution

```bash
npx ts-node scripts/check-consents-health.ts <email>
```

### Examples

```bash
# Using npm script
npm run consents:health-check user@example.com

# Direct execution
npx ts-node scripts/check-consents-health.ts user@example.com
```

## What the Script Does

1. **Finds the user** by email address
2. **Lists all active consents** (AUTHORISED or AWAITING_AUTHORIZATION)
3. **Tests each consent** by attempting to refresh its access token
4. **Identifies unhealthy consents** that fail token refresh
5. **Automatically revokes** any unhealthy consents via Open Finance API
6. **Updates database** - marks revoked consents with status `REJECTED`
7. **Displays summary** with counts and details

## Output Format

The script provides detailed console output with:

- User information
- Individual consent test results
- Revocation attempts and outcomes
- Final summary report with counts

### Example Output

```
╔════════════════════════════════════════════════════════════════╗
║           CONSENT HEALTH CHECK SCRIPT                          ║
╚════════════════════════════════════════════════════════════════╝

🔍 Looking for user with email: user@example.com
✅ Found user: John Doe (user@example.com)
   Total consents to check: 3

🔬 Starting consent validation...

  🔄 Testing token refresh for consent: Banco do Brasil (consent-123)
    ✅ Token refresh successful - HEALTHY
  🔄 Testing token refresh for consent: Itaú (consent-456)
    ❌ Token refresh failed - UNHEALTHY
       Error: Failed to refresh OpenFinance token...

📋 Processing unhealthy consents...

  🔄 Attempting to revoke consent: Itaú (consent-456)
    📡 Revoke request sent to Open Finance
    ✅ Status updated to REJECTED in database

╔════════════════════════════════════════════════════════════════╗
║                       SUMMARY REPORT                          ║
╚════════════════════════════════════════════════════════════════╝

Total Consents Checked:     3
  ✅ Healthy:               2
  ❌ Unhealthy:             1
  🗑️  Successfully Revoked:  1
  ⚠️  Revocation Failed:     0

✨ Health check completed successfully!
```

## Error Handling

- **User not found**: Script exits with error message
- **No active consents**: Script exits gracefully with info message
- **Token refresh failure**: Consent marked as UNHEALTHY
- **Revocation failure**: Error logged but process continues

## Database Changes

When a consent is successfully revoked, the script updates:

- `status`: Changed to `REJECTED`
- `statusUpdateDateTime`: Updated to current timestamp

## Requirements

- User must exist in the database with the provided email
- Open Finance credentials must be configured in environment variables
- Database connection must be available

## Notes

- The script only processes consents with status `AUTHORISED` or `AWAITING_AUTHORIZATION`
- Already rejected consents are skipped
- Revocation is automatic for unhealthy consents
- All errors are logged to console for troubleshooting

## File Structure

```
scripts/
└── check-consents/
    ├── check-consents-health.ts    # Main script
    ├── README-check-consents-health.md  # This documentation
    └── USAGE-EXAMPLES.md           # Usage examples and scenarios
```
