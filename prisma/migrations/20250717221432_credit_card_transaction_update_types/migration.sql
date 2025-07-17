/*
  Warnings:

  - The `paymentType` column on the `CreditCardTransaction` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The `feeType` column on the `CreditCardTransaction` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - The `otherCreditsType` column on the `CreditCardTransaction` table would be dropped and recreated. This will lead to data loss if there is data in the column.
  - Changed the type of `transactionType` on the `CreditCardTransaction` table. No cast exists, the column would be dropped and recreated, which cannot be done if there is data, since the column is required.

*/
-- CreateEnum
CREATE TYPE "CreditCardTransactionTransactionType" AS ENUM ('PAGAMENTO', 'TARIFA', 'OPERACOES_CREDITO_CONTRATADAS_CARTAO', 'ESTORNO', 'CASHBACK', 'OUTROS');

-- CreateEnum
CREATE TYPE "CreditCardTransactionPaymentType" AS ENUM ('A_VISTA', 'A_PRAZO');

-- CreateEnum
CREATE TYPE "CreditCardTransactionFeeType" AS ENUM ('ANUIDADE', 'SAQUE_CARTAO_BRASIL', 'SAQUE_CARTAO_EXTERIOR', 'AVALIACAO_EMERGENCIAL_CREDITO', 'EMISSAO_SEGUNDA_VIA', 'TARIFA_PAGAMENTO_CONTAS', 'SMS', 'OUTRA');

-- CreateEnum
CREATE TYPE "CreditCardTransactionOtherCreditsType" AS ENUM ('CREDITO_ROTATIVO', 'PARCELAMENTO_FATURA', 'EMPRESTIMO', 'OUTROS');

-- AlterTable
ALTER TABLE "CreditCardTransaction" DROP COLUMN "transactionType",
ADD COLUMN     "transactionType" "CreditCardTransactionTransactionType" NOT NULL,
DROP COLUMN "paymentType",
ADD COLUMN     "paymentType" "CreditCardTransactionPaymentType",
DROP COLUMN "feeType",
ADD COLUMN     "feeType" "CreditCardTransactionFeeType",
DROP COLUMN "otherCreditsType",
ADD COLUMN     "otherCreditsType" "CreditCardTransactionOtherCreditsType";

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "userId" TEXT;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
