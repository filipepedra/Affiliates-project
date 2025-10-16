#!/usr/bin/env tsx

import { config } from "dotenv";
import { syncUnifiedTransactions } from "../src/lib/sync-unified-transactions";

// Carregar variáveis de ambiente
config();

// Executar se chamado diretamente
if (require.main === module) {
  syncUnifiedTransactions()
    .then(() => {
      console.log("🎉 Sincronização finalizada com sucesso!");
      process.exit(0);
    })
    .catch(error => {
      console.error("💥 Erro fatal:", error);
      process.exit(1);
    });
}

export { syncUnifiedTransactions };
