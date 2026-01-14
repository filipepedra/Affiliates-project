import { serve } from "inngest/next";
import { inngest } from "@/inngest/client";
import { categorizeUncategorizedTransactions, syncUser } from "@/inngest/functions";

// Configurar timeout de 1 minuto para funções Inngest (máximo permitido na Vercel)
export const maxDuration = 60;

const handlers = serve({
  client: inngest,
  functions: [categorizeUncategorizedTransactions, syncUser],
});

export const GET = handlers.GET;
export const POST = handlers.POST;

// Inngest CLI issues a PUT for signing/health; guard empty bodies to avoid JSON parse errors.
export const PUT = async (req: Request, ctx: any) => {
  try {
    const contentLength = req.headers.get("content-length");
    const hasBody = contentLength !== null && contentLength !== "0";
    const bodyText = hasBody ? await req.clone().text() : "";

    if (!bodyText) {
      return new Response("ok", { status: 200 });
    }

    return await handlers.PUT?.(req as any, ctx);
  } catch (error) {
    return new Response("ok", { status: 200 });
  }
};
