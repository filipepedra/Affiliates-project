# Revoke Unhealthy Consents Script

## Overview

`scripts/check-consents/revoke-unhealthy-consents.ts` first synchronizes the user’s consent list with the Open Finance HOLDER (same as `sync:consents`) and then validates each active consent’s token. Any consent whose token can’t refresh is automatically revoked.

## Purpose

- Identify consents with invalid or expired tokens
- Automatically revoke unhealthy consents to prevent errors during data sync
- Provide detailed reporting on consent status

## Usage

### Option 1: Using npm script (Recommended)

```bash
npm run consents:revoke-unhealthy <email>
```

### Option 2: Direct execution

```bash
npx tsx scripts/check-consents/revoke-unhealthy-consents.ts <email>
```

### Examples

```bash
# Using npm script
npm run consents:revoke-unhealthy user@example.com

# Direct execution
npx tsx scripts/check-consents/revoke-unhealthy-consents.ts user@example.com
```

## What the Script Does

1. **Syncs consents** for the user’s CPF (matches `sync:consents`) to ensure the local consent records are up to date  
2. **Finds the user** by email address  
3. **Lists all active consents** with status `AUTHORISED` only  
4. **Tests each consent** by attempting to refresh its access token  
5. **Identifies unhealthy consents** that fail token refresh  
6. **Automatically revokes** any unhealthy consents via Open Finance API  
7. **Updates database** - marks revoked consents with status `REJECTED`  
8. **Displays summary** with counts and details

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

- The script only processes consents with status `AUTHORISED`
- Already rejected consents are skipped
- Revocation is automatic for unhealthy consents
- All errors are logged to console for troubleshooting

## File Structure

```
scripts/
└── check-consents/
    ├── revoke-unhealthy-consents.ts    # Main script
    ├── README-revoke-unhealthy-consents.md  # This documentation
    └── USAGE-EXAMPLES.md           # Usage examples and scenarios
```
