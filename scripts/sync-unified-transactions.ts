#!/usr/bin/env tsx

import { config } from "dotenv";
import { syncUnifiedTransactions } from "../src/lib/sync-unified-transactions";

// Carregar variáveis de ambiente
config();

// Executar se chamado diretamente
if (require.main === module) {
  syncUnifiedTransactions()
    .then(() => {
      console.log("🎉 Sync completed successfully!");
      process.exit(0);
    })
    .catch(error => {
      console.error("💥 Fatal error:", error);
      process.exit(1);
    });
}

export { syncUnifiedTransactions };
