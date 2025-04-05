-- AlterTable
ALTER TABLE "Transaction" ALTER COLUMN "partieCnpjCpf" DROP NOT NULL,
ALTER COLUMN "partiePersonType" DROP NOT NULL,
ALTER COLUMN "partieCompeCode" DROP NOT NULL,
ALTER COLUMN "partieBranchCode" DROP NOT NULL,
ALTER COLUMN "partieNumber" DROP NOT NULL,
ALTER COLUMN "partieCheckDigit" DROP NOT NULL;
