CREATE UNIQUE INDEX "Account_userId_accountId_key" ON "Account"("userId", "accountId");
CREATE INDEX "Account_userId_idx" ON "Account"("userId");

CREATE UNIQUE INDEX "CreditCard_userId_creditCardAccountId_key" ON "CreditCard"("userId", "creditCardAccountId");
CREATE INDEX "CreditCard_userId_idx" ON "CreditCard"("userId");
