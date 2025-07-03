-- CreateEnum
CREATE TYPE "ResourceType" AS ENUM ('ACCOUNT', 'CREDIT_CARD_ACCOUNT', 'CREDIT_FIXED_INCOME', 'BANK_FIXED_INCOME', 'VARIABLE_INCOME');

-- CreateEnum
CREATE TYPE "ResourceStatus" AS ENUM ('AVAILABLE', 'UNAVAILABLE');

-- CreateEnum
CREATE TYPE "CreditCardTransactionCreditDebitType" AS ENUM ('CREDITO', 'DEBITO');

-- CreateTable
CREATE TABLE "PaymentMethod" (
    "id" TEXT NOT NULL,
    "identificationNumber" TEXT NOT NULL,
    "isMultipleCreditCard" BOOLEAN NOT NULL,
    "creditCardId" TEXT NOT NULL,

    CONSTRAINT "PaymentMethod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreditCard" (
    "id" TEXT NOT NULL,
    "creditCardAccountId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "brandName" TEXT NOT NULL,
    "companyCnpj" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "productType" TEXT NOT NULL,
    "productAdditionalInfo" TEXT NOT NULL,
    "creditCardNetwork" TEXT NOT NULL,
    "networkAdditionalInfo" TEXT,
    "userId" TEXT NOT NULL,
    "consentId" TEXT NOT NULL,

    CONSTRAINT "CreditCard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreditCardBill" (
    "id" TEXT NOT NULL,
    "billId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "billTotalAmount" DOUBLE PRECISION NOT NULL,
    "billTotalAmountCurrency" TEXT NOT NULL DEFAULT 'BRL',
    "billMinimumAmount" DOUBLE PRECISION NOT NULL,
    "billMinimumAmountCurrency" TEXT NOT NULL DEFAULT 'BRL',
    "isInstalment" BOOLEAN NOT NULL,
    "creditCardAccountId" TEXT NOT NULL,

    CONSTRAINT "CreditCardBill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreditCardBillFinanceCharge" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "additionalInfo" TEXT,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'BRL',
    "billId" TEXT NOT NULL,

    CONSTRAINT "CreditCardBillFinanceCharge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreditCardBillPayment" (
    "id" TEXT NOT NULL,
    "valueType" TEXT NOT NULL,
    "paymentDate" TIMESTAMP(3) NOT NULL,
    "paymentMode" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'BRL',
    "billId" TEXT NOT NULL,

    CONSTRAINT "CreditCardBillPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreditCardTransaction" (
    "id" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "identificationNumber" TEXT NOT NULL,
    "transactionName" TEXT NOT NULL,
    "billId" TEXT,
    "creditDebitType" "CreditCardTransactionCreditDebitType" NOT NULL,
    "transactionType" TEXT NOT NULL,
    "transactionalAdditionalInfo" TEXT,
    "paymentType" TEXT NOT NULL,
    "feeType" TEXT NOT NULL,
    "feeTypeAdditionalInfo" TEXT,
    "otherCreditsType" TEXT NOT NULL,
    "otherCreditsAdditionalInfo" TEXT,
    "chargeIdentificator" INTEGER NOT NULL,
    "chargeNumber" INTEGER NOT NULL,
    "brazilianAmount" DOUBLE PRECISION NOT NULL,
    "brazilianAmountCurrency" TEXT NOT NULL DEFAULT 'BRL',
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'BRL',
    "transactionDateTime" TIMESTAMP(3) NOT NULL,
    "billPostDate" TIMESTAMP(3),
    "payeeMCC" INTEGER NOT NULL,
    "creditCardAccountId" TEXT NOT NULL,

    CONSTRAINT "CreditCardTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreditCardLimits" (
    "id" TEXT NOT NULL,
    "identificationNumber" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "creditLineLimitType" TEXT NOT NULL,
    "consolidationType" TEXT NOT NULL,
    "lineName" TEXT NOT NULL,
    "lineNameAdditionalInfo" TEXT,
    "isLimitFlexible" BOOLEAN NOT NULL,
    "limitAmount" DOUBLE PRECISION NOT NULL,
    "limitAmountCurrency" TEXT NOT NULL DEFAULT 'BRL',
    "limitAmountReason" TEXT,
    "usedAmount" DOUBLE PRECISION NOT NULL,
    "usedAmountCurrency" TEXT NOT NULL DEFAULT 'BRL',
    "availableAmount" DOUBLE PRECISION NOT NULL,
    "availableAmountCurrency" TEXT NOT NULL DEFAULT 'BRL',
    "customizedLimitAmount" DOUBLE PRECISION,
    "customizedLimitAmountCurrency" TEXT NOT NULL DEFAULT 'BRL',
    "creditCardAccountId" TEXT NOT NULL,

    CONSTRAINT "CreditCardLimits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Resource" (
    "id" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "type" "ResourceType" NOT NULL,
    "status" "ResourceStatus" NOT NULL,
    "consentId" TEXT NOT NULL,

    CONSTRAINT "Resource_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CreditCard_creditCardAccountId_key" ON "CreditCard"("creditCardAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "CreditCardBill_billId_key" ON "CreditCardBill"("billId");

-- CreateIndex
CREATE UNIQUE INDEX "CreditCardTransaction_transactionId_key" ON "CreditCardTransaction"("transactionId");

-- CreateIndex
CREATE UNIQUE INDEX "CreditCardLimits_identificationNumber_key" ON "CreditCardLimits"("identificationNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Resource_resourceId_key" ON "Resource"("resourceId");

-- AddForeignKey
ALTER TABLE "PaymentMethod" ADD CONSTRAINT "PaymentMethod_creditCardId_fkey" FOREIGN KEY ("creditCardId") REFERENCES "CreditCard"("creditCardAccountId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditCard" ADD CONSTRAINT "CreditCard_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditCard" ADD CONSTRAINT "CreditCard_consentId_fkey" FOREIGN KEY ("consentId") REFERENCES "Consent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditCardBill" ADD CONSTRAINT "CreditCardBill_creditCardAccountId_fkey" FOREIGN KEY ("creditCardAccountId") REFERENCES "CreditCard"("creditCardAccountId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditCardBillFinanceCharge" ADD CONSTRAINT "CreditCardBillFinanceCharge_billId_fkey" FOREIGN KEY ("billId") REFERENCES "CreditCardBill"("billId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditCardBillPayment" ADD CONSTRAINT "CreditCardBillPayment_billId_fkey" FOREIGN KEY ("billId") REFERENCES "CreditCardBill"("billId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditCardTransaction" ADD CONSTRAINT "CreditCardTransaction_creditCardAccountId_fkey" FOREIGN KEY ("creditCardAccountId") REFERENCES "CreditCard"("creditCardAccountId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditCardTransaction" ADD CONSTRAINT "CreditCardTransaction_billId_fkey" FOREIGN KEY ("billId") REFERENCES "CreditCardBill"("billId") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditCardLimits" ADD CONSTRAINT "CreditCardLimits_creditCardAccountId_fkey" FOREIGN KEY ("creditCardAccountId") REFERENCES "CreditCard"("creditCardAccountId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Resource" ADD CONSTRAINT "Resource_consentId_fkey" FOREIGN KEY ("consentId") REFERENCES "Consent"("consentId") ON DELETE RESTRICT ON UPDATE CASCADE;
