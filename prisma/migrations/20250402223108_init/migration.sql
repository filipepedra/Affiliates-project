-- CreateEnum
CREATE TYPE "TransactionCreditDebitType" AS ENUM ('CREDITO', 'DEBITO');

-- CreateEnum
CREATE TYPE "TransactionPersonType" AS ENUM ('PESSOA_NATURAL', 'PESSOA_JURIDICA');

-- CreateEnum
CREATE TYPE "ConsentStatus" AS ENUM ('AWAITING_AUTHORIZATION', 'AUTHORISED', 'REJECTED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "DocumentType" AS ENUM ('CPF', 'CNPJ');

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
    "partieCnpjCpf" TEXT NOT NULL,
    "partiePersonType" "TransactionPersonType" NOT NULL,
    "partieCompeCode" TEXT NOT NULL,
    "partieBranchCode" TEXT NOT NULL,
    "partieNumber" TEXT NOT NULL,
    "partieCheckDigit" TEXT NOT NULL,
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

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_consentId_fkey" FOREIGN KEY ("consentId") REFERENCES "Consent"("consentId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Consent" ADD CONSTRAINT "Consent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
