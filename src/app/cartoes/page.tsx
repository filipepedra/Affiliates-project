"use client";

import { withAuth } from "@/hoc/withAuth";
import { DashboardShell } from "@/components/dashboard-shell";
import { CreditCardsOverview } from "@/components/credit-cards-overview";
import { CreditCardDetails } from "@/components/credit-card-details";
import { CreditCardInvoice } from "@/components/credit-card-invoice";

function CardsPage() {
  return (
    <DashboardShell>
      <div className="space-y-6">
        <h1 className="text-3xl font-bold">Cartões de Crédito</h1>
        <p className="text-muted-foreground">
          Gerencie seus cartões de crédito conectados via Open Finance
        </p>

        <CreditCardsOverview />
        <div className="grid gap-6 grid-cols-1 md:grid-cols-2">
          <CreditCardDetails />
          <CreditCardInvoice />
        </div>
      </div>
    </DashboardShell>
  );
}

export default withAuth(CardsPage);
