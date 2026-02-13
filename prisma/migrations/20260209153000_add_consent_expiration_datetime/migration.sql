-- Add optional expiration datetime returned by Open Finance consent endpoints
ALTER TABLE "Consent"
ADD COLUMN "expirationDateTime" TIMESTAMP(3);
