import { serve } from "inngest/next";
import { inngest } from "@/inngest/client";
import { categorizeUncategorizedTransactions } from "@/inngest/functions";

// Configurar timeout de 5 minutos para funções Inngest
export const maxDuration = 300;

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [categorizeUncategorizedTransactions],
});
