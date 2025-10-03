/*
  Warnings:

  - You are about to drop the column `organizationName` on the `UnifiedTransactions` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "public"."UnifiedTransactions" DROP COLUMN "organizationName",
ADD COLUMN     "bankName" TEXT;
