-- Adds the affiliate link models backing the suggest_purchase_link agent tool.

CREATE TABLE "affiliate_link_events" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "conversationTurnId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "queryUsed" TEXT NOT NULL,
    "networksShown" TEXT[],
    "providersFailed" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "affiliate_link_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "affiliate_link_events_userId_createdAt_idx" ON "affiliate_link_events"("userId", "createdAt");
CREATE INDEX "affiliate_link_events_conversationId_idx" ON "affiliate_link_events"("conversationId");

CREATE TABLE "affiliate_clicks" (
    "id" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "networkClicked" TEXT NOT NULL,
    "ipHash" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "affiliate_clicks_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "affiliate_clicks_linkId_createdAt_idx" ON "affiliate_clicks"("linkId", "createdAt");

CREATE TABLE "affiliate_conversions" (
    "id" TEXT NOT NULL,
    "linkId" TEXT,
    "network" TEXT NOT NULL,
    "networkOrderId" TEXT NOT NULL,
    "commissionAmount" DECIMAL(12,2) NOT NULL,
    "commissionCurrency" TEXT NOT NULL DEFAULT 'BRL',
    "reportReceivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rawReportId" TEXT,

    CONSTRAINT "affiliate_conversions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "affiliate_conversions_network_networkOrderId_key" ON "affiliate_conversions"("network", "networkOrderId");
CREATE INDEX "affiliate_conversions_linkId_idx" ON "affiliate_conversions"("linkId");

ALTER TABLE "affiliate_link_events"
  ADD CONSTRAINT "affiliate_link_events_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "affiliate_clicks"
  ADD CONSTRAINT "affiliate_clicks_linkId_fkey"
  FOREIGN KEY ("linkId") REFERENCES "affiliate_link_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "affiliate_conversions"
  ADD CONSTRAINT "affiliate_conversions_linkId_fkey"
  FOREIGN KEY ("linkId") REFERENCES "affiliate_link_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;
