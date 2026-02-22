ALTER TABLE "Account"
ALTER COLUMN "brandName" DROP NOT NULL,
ALTER COLUMN "companyCnpj" DROP NOT NULL;

ALTER TABLE "CreditCard"
ALTER COLUMN "brandName" DROP NOT NULL,
ALTER COLUMN "companyCnpj" DROP NOT NULL;

DROP INDEX IF EXISTS "Resource_resourceId_key";

CREATE UNIQUE INDEX "Resource_consentId_resourceId_key"
ON "Resource"("consentId", "resourceId");

CREATE INDEX "Resource_consentId_type_status_idx"
ON "Resource"("consentId", "type", "status");
