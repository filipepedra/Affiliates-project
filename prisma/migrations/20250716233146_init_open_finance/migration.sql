-- CreateEnum
CREATE TYPE "TransactionCreditDebitType" AS ENUM ('CREDITO', 'DEBITO');

-- CreateEnum
CREATE TYPE "TransactionPersonType" AS ENUM ('PESSOA_NATURAL', 'PESSOA_JURIDICA');

-- CreateEnum
CREATE TYPE "ConsentStatus" AS ENUM ('AWAITING_AUTHORIZATION', 'AUTHORISED', 'REJECTED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "DocumentType" AS ENUM ('CPF', 'CNPJ');

-- CreateEnum
CREATE TYPE "ResourceType" AS ENUM ('ACCOUNT', 'CREDIT_CARD_ACCOUNT', 'CREDIT_FIXED_INCOME', 'BANK_FIXED_INCOME', 'VARIABLE_INCOME');

-- CreateEnum
CREATE TYPE "ResourceStatus" AS ENUM ('AVAILABLE', 'UNAVAILABLE');

-- CreateEnum
CREATE TYPE "CreditCardTransactionCreditDebitType" AS ENUM ('CREDITO', 'DEBITO');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "clerkId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "cpf" TEXT NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Account" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "brandName" TEXT NOT NULL,
    "companyCnpj" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "compeCode" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "checkDigit" TEXT NOT NULL,
    "branchCode" TEXT NOT NULL,
    "subtype" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'BRL',
    "availableAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "availableAmountCurrency" TEXT NOT NULL DEFAULT 'BRL',
    "blockedAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "blockedAmountCurrency" TEXT NOT NULL DEFAULT 'BRL',
    "automaticallyInvestedAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "automaticallyInvestedAmountCurrency" TEXT NOT NULL DEFAULT 'BRL',
    "balanceUpdateDateTime" TIMESTAMP(3),
    "userId" TEXT NOT NULL,
    "consentId" TEXT NOT NULL,
    "lastTransactionUpdate" TIMESTAMP(3),

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Transaction" (
    "id" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAuthorisedPaymentType" TEXT NOT NULL,
    "creditDebitType" "TransactionCreditDebitType" NOT NULL,
    "transactionName" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'BRL',
    "transactionDateTime" TIMESTAMP(3) NOT NULL,
    "partieCnpjCpf" TEXT,
    "partiePersonType" "TransactionPersonType",
    "partieCompeCode" TEXT,
    "partieBranchCode" TEXT,
    "partieNumber" TEXT,
    "partieCheckDigit" TEXT,
    "accountId" TEXT NOT NULL,

    CONSTRAINT "Transaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Consent" (
    "id" TEXT NOT NULL,
    "consentId" TEXT NOT NULL,
    "consentIdUrn" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "status" "ConsentStatus",
    "statusUpdateDateTime" TIMESTAMP(3),
    "userId" TEXT NOT NULL,
    "permissions" TEXT[],
    "creationDateTime" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "loggedUserDocumentId" TEXT,
    "loggedUserRel" "DocumentType",
    "kind" TEXT,
    "brandId" TEXT,
    "clientId" TEXT,
    "organizationName" TEXT,
    "organizationLogo" TEXT,
    "consentTerm" INTEGER,
    "consentTermUnit" TEXT,

    CONSTRAINT "Consent_pkey" PRIMARY KEY ("id")
);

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
    "productAdditionalInfo" TEXT,
    "creditCardNetwork" TEXT NOT NULL,
    "networkAdditionalInfo" TEXT,
    "lastTransactionUpdate" TIMESTAMP(3),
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
    "creditDebitType" "CreditCardTransactionCreditDebitType" NOT NULL,
    "transactionType" TEXT NOT NULL,
    "transactionalAdditionalInfo" TEXT,
    "paymentType" TEXT,
    "feeType" TEXT,
    "feeTypeAdditionalInfo" TEXT,
    "otherCreditsType" TEXT,
    "otherCreditsAdditionalInfo" TEXT,
    "chargeIdentificator" INTEGER,
    "chargeNumber" INTEGER,
    "brazilianAmount" DOUBLE PRECISION NOT NULL,
    "brazilianAmountCurrency" TEXT NOT NULL DEFAULT 'BRL',
    "amount" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'BRL',
    "transactionDateTime" TIMESTAMP(3) NOT NULL,
    "billPostDate" TIMESTAMP(3),
    "payeeMCC" INTEGER,
    "creditCardAccountId" TEXT NOT NULL,
    "billId" TEXT,
    "userId" TEXT NOT NULL,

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
CREATE UNIQUE INDEX "User_clerkId_key" ON "User"("clerkId");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_cpf_key" ON "User"("cpf");

-- CreateIndex
CREATE UNIQUE INDEX "Account_accountId_key" ON "Account"("accountId");

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_transactionId_key" ON "Transaction"("transactionId");

-- CreateIndex
CREATE UNIQUE INDEX "Consent_consentId_key" ON "Consent"("consentId");

-- CreateIndex
CREATE UNIQUE INDEX "Consent_consentIdUrn_key" ON "Consent"("consentIdUrn");

-- CreateIndex
CREATE UNIQUE INDEX "Consent_userId_consentId_key" ON "Consent"("userId", "consentId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentMethod_identificationNumber_key" ON "PaymentMethod"("identificationNumber");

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
ALTER TABLE "Account" ADD CONSTRAINT "Account_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_consentId_fkey" FOREIGN KEY ("consentId") REFERENCES "Consent"("consentId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("accountId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Consent" ADD CONSTRAINT "Consent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentMethod" ADD CONSTRAINT "PaymentMethod_creditCardId_fkey" FOREIGN KEY ("creditCardId") REFERENCES "CreditCard"("creditCardAccountId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditCard" ADD CONSTRAINT "CreditCard_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditCard" ADD CONSTRAINT "CreditCard_consentId_fkey" FOREIGN KEY ("consentId") REFERENCES "Consent"("consentId") ON DELETE RESTRICT ON UPDATE CASCADE;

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
ALTER TABLE "CreditCardTransaction" ADD CONSTRAINT "CreditCardTransaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditCardLimits" ADD CONSTRAINT "CreditCardLimits_creditCardAccountId_fkey" FOREIGN KEY ("creditCardAccountId") REFERENCES "CreditCard"("creditCardAccountId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Resource" ADD CONSTRAINT "Resource_consentId_fkey" FOREIGN KEY ("consentId") REFERENCES "Consent"("consentId") ON DELETE RESTRICT ON UPDATE CASCADE;
