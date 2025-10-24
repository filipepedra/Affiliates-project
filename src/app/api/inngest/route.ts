import { serve } from "inngest/next";
import { inngest } from "@/inngest/client";
import { categorizeUncategorizedTransactions } from "@/inngest/functions";

// Configurar timeout de 1 minuto para funções Inngest (máximo permitido na Vercel)
export const maxDuration = 60;

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [categorizeUncategorizedTransactions],
});
