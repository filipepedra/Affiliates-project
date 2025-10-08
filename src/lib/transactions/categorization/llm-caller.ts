/**
 * Universal LLM caller that works in both browser and server contexts
 *
 * - In browser: Uses fetch to call /api/categorize-transaction endpoint
 * - In server (Node.js): Calls langchainModel directly
 *
 * This allows categorization functions to work seamlessly in:
 * - Client components (admin pages, UI)
 * - API routes
 * - Cron jobs
 * - Scripts
 */
export async function callLLM(prompt: string): Promise<string> {
  try {
    // Detect if we're in a browser environment
    if (typeof window !== "undefined") {
      // Client-side: use fetch to call API endpoint
      console.log("🌐 LLM Caller: Usando fetch (client-side)");

      const res = await fetch("/api/categorize-transaction", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
      });

      if (!res.ok) {
        throw new Error(
          `API call failed with status ${res.status}: ${res.statusText}`
        );
      }

      const data = await res.json();

      if (!data.success) {
        throw new Error(data.error || "API returned success: false");
      }

      return data.response;
    } else {
      // Server-side: call langchainModel directly
      console.log("🖥️ LLM Caller: Usando langchainModel direto (server-side)");

      // Dynamic import to avoid client-side execution
      const { langchainModel } = await import("@/lib/ai/langchain-gemini");

      const response = await langchainModel.invoke(prompt);

      if (!response || !response.content) {
        throw new Error("LangChain model returned empty response");
      }

      return response.content as string;
    }
  } catch (error) {
    console.error("❌ LLM Caller: Erro ao chamar LLM:", error);
    throw error;
  }
}
