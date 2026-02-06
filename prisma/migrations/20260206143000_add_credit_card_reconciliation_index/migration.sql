CREATE INDEX "CreditCardTransaction_creditCardAccountId_userId_billId_billIdPlaceholder_idx"
ON "CreditCardTransaction"("creditCardAccountId", "userId", "billId", "billIdPlaceholder");
