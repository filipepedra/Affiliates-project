import { DashboardShell } from "@/components/dashboard-shell"
import { WelcomeBanner } from "@/components/welcome-banner"
import { BankAccountsOverview } from "@/components/bank-accounts-overview"
import { CreditCardsOverview } from "@/components/credit-cards-overview"
import { RecentTransactions } from "@/components/recent-transactions"
import { SpendingCategories } from "@/components/spending-categories"

export default async function DashboardPage() {
  // In a real app, you would check if the user is authenticated
  // const session = await auth()
  // if (!session) redirect("/login")

  return (
    <DashboardShell>
      <WelcomeBanner />
      <div className="grid gap-6 grid-cols-1 md:grid-cols-2 lg:grid-cols-3">
        <BankAccountsOverview />
        <CreditCardsOverview />
        <SpendingCategories />
      </div>
      <RecentTransactions />
    </DashboardShell>
  )
}

