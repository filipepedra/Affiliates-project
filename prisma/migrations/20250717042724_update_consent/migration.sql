/*
  Warnings:

  - The values [EXPIRED] on the enum `ConsentStatus` will be removed. If these variants are still used in the database, this will fail.
  - Made the column `statusUpdateDateTime` on table `Consent` required. This step will fail if there are existing NULL values in that column.

*/
-- AlterEnum
BEGIN;
CREATE TYPE "ConsentStatus_new" AS ENUM ('AWAITING_AUTHORIZATION', 'AUTHORISED', 'REJECTED');
ALTER TABLE "Consent" ALTER COLUMN "status" TYPE "ConsentStatus_new" USING ("status"::text::"ConsentStatus_new");
ALTER TYPE "ConsentStatus" RENAME TO "ConsentStatus_old";
ALTER TYPE "ConsentStatus_new" RENAME TO "ConsentStatus";
DROP TYPE "ConsentStatus_old";
COMMIT;

-- AlterTable
ALTER TABLE "Consent" ALTER COLUMN "statusUpdateDateTime" SET NOT NULL;
