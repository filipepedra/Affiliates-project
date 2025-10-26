"use client";

import { withAuth } from "@/hoc/withAuth";
import { Layout } from "@/components/layout";
import { FinancesView } from "@/components/finances/FinancesView";

function ExpensesPage() {
  return (
    <Layout>
      <FinancesView />
    </Layout>
  );
}

export default withAuth(ExpensesPage);
