import { randomUUID } from "node:crypto";
import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { captureAffiliateBlockShown } from "@/lib/affiliate/events";
import { checkDenyList } from "@/lib/affiliate/denylist";
import { persistAffiliateLinkEvent } from "@/lib/affiliate/persist";
import { buildInternalRedirectUrl } from "@/lib/affiliate/redirect-url";
import {
  AffiliateConfigMissingError,
  buildAffiliateProviderRegistry,
} from "@/lib/affiliate/registry-factory";
import type { AffiliateProviderRegistry } from "@/lib/affiliate/registry";
import { captureServerException } from "@/lib/telemetry/server-exception";
import { throwOnMastraToolValidationError } from "./tool-validation-error";

export const SUGGEST_PURCHASE_LINK_TOOL_ID = "suggest_purchase_link";

const requestContextSchema = z.object({
  userId: z.string().min(1),
  clerkUserId: z.string().min(1),
  authChannel: z.string().optional(),
  threadId: z.string().optional(),
});

const suggestPurchaseLinkInputSchema = z
  .object({
    query: z.string().min(1).max(200),
  })
  .strict();

const suggestPurchaseLinkOutputSchema = z.object({
  ok: z.boolean(),
  links: z
    .array(
      z.object({
        network: z.enum(["amazon", "mercadolivre"]),
        internal_url: z.string(),
      })
    )
    .optional(),
  query_used: z.string().optional(),
  failure: z
    .object({
      code: z.string(),
      message: z.string(),
    })
    .optional(),
});

export type SuggestPurchaseLinkRequestContext = z.infer<
  typeof requestContextSchema
>;
export type SuggestPurchaseLinkInput = z.infer<
  typeof suggestPurchaseLinkInputSchema
>;
export type SuggestPurchaseLinkOutput = z.infer<
  typeof suggestPurchaseLinkOutputSchema
>;

export type SuggestPurchaseLinkErrorCode =
  | "missing_auth_context"
  | "intent_denied_category"
  | "config_missing"
  | "all_providers_failed"
  | "persistence_failure"
  | "execution_failure";

export class SuggestPurchaseLinkError extends Error {
  readonly code: SuggestPurchaseLinkErrorCode;

  constructor(
    code: SuggestPurchaseLinkErrorCode,
    message: string,
    options?: { cause?: unknown }
  ) {
    super(message, { cause: options?.cause });
    this.name = "SuggestPurchaseLinkError";
    this.code = code;
  }
}

const FAILURE_USER_MESSAGES: Record<SuggestPurchaseLinkErrorCode, string> = {
  missing_auth_context:
    "Não consegui identificar o usuário autenticado para sugerir links.",
  intent_denied_category:
    "Essa categoria não pode ser sugerida via link afiliado pela Teller.",
  config_missing: "A integração de afiliados ainda não está configurada.",
  all_providers_failed:
    "Não consegui buscar opções de compra agora. Tente novamente em instantes.",
  persistence_failure:
    "Não consegui registrar a sugestão de compra. Tente novamente em instantes.",
  execution_failure:
    "Não consegui sugerir links de compra agora. Tente novamente em instantes.",
};

function safeFailure(
  code: SuggestPurchaseLinkErrorCode
): SuggestPurchaseLinkOutput {
  return {
    ok: false,
    failure: {
      code,
      message: FAILURE_USER_MESSAGES[code],
    },
  };
}

type RequestContextLike = {
  get: (key: string) => unknown;
};

interface ExecuteOptions {
  registryFactory?: () => AffiliateProviderRegistry;
  conversationIdFallback?: string;
}

export async function executeSuggestPurchaseLink(
  input: SuggestPurchaseLinkInput,
  requestContext: RequestContextLike | undefined,
  options: ExecuteOptions = {}
): Promise<SuggestPurchaseLinkOutput> {
  const ctxParse = requestContextSchema.safeParse({
    userId: requestContext?.get("userId"),
    clerkUserId: requestContext?.get("clerkUserId"),
    authChannel: requestContext?.get("authChannel"),
    threadId: requestContext?.get("threadId"),
  });

  if (!ctxParse.success) {
    console.warn(
      "[teller-agent][suggest_purchase_link] missing_auth_context",
      { issuesCount: ctxParse.error.issues.length }
    );

    return safeFailure("missing_auth_context");
  }

  const { userId, threadId } = ctxParse.data;
  const conversationId = threadId ?? options.conversationIdFallback ?? "unknown";
  const conversationTurnId = randomUUID();
  const startedAtMs = Date.now();

  const denyResult = checkDenyList(input.query);

  if (denyResult.blocked) {
    console.info("[teller-agent][suggest_purchase_link] intent_denied", {
      category: denyResult.category,
      queryLength: input.query.length,
    });

    return safeFailure("intent_denied_category");
  }

  let registry: AffiliateProviderRegistry;

  try {
    registry = (options.registryFactory ?? buildAffiliateProviderRegistry)();
  } catch (error) {
    const code: SuggestPurchaseLinkErrorCode =
      error instanceof AffiliateConfigMissingError
        ? "config_missing"
        : "execution_failure";

    await captureServerException(error, {
      source: "mastra-tool",
      feature: "teller-agent",
      functionName: SUGGEST_PURCHASE_LINK_TOOL_ID,
      userId,
      sentry: {
        tags: {
          "mastra.tool_id": SUGGEST_PURCHASE_LINK_TOOL_ID,
          "api.failure_code": code,
        },
      },
    });

    return safeFailure(code);
  }

  try {
    const { links, failed } = await registry.resolveAll(input.query);

    if (links.length === 0) {
      throw new SuggestPurchaseLinkError(
        "all_providers_failed",
        "All affiliate providers failed for this query."
      );
    }

    let linkId: string;

    try {
      const persisted = await persistAffiliateLinkEvent({
        userId,
        conversationId,
        conversationTurnId,
        query: input.query,
        links,
        failed,
      });
      linkId = persisted.linkId;
    } catch (error) {
      throw new SuggestPurchaseLinkError(
        "persistence_failure",
        "Failed to persist affiliate link event.",
        { cause: error }
      );
    }

    captureAffiliateBlockShown({
      linkId,
      conversationId,
      conversationTurnId,
      userId,
      queryUsed: input.query,
      networksShown: links.map(link => link.network),
      providersFailed: failed,
    });

    console.info("[teller-agent][suggest_purchase_link] block_shown", {
      durationMs: Date.now() - startedAtMs,
      networksShownCount: links.length,
      providersFailedCount: failed.length,
    });

    return {
      ok: true,
      links: links.map(link => ({
        network: link.network,
        internal_url: buildInternalRedirectUrl(linkId, link.network),
      })),
      query_used: input.query,
    };
  } catch (error) {
    const toolError =
      error instanceof SuggestPurchaseLinkError
        ? error
        : new SuggestPurchaseLinkError(
            "execution_failure",
            "Unexpected failure in suggest_purchase_link.",
            { cause: error }
          );

    console.warn("[teller-agent][suggest_purchase_link] failed", {
      durationMs: Date.now() - startedAtMs,
      failureCode: toolError.code,
    });

    await captureServerException(toolError, {
      source: "mastra-tool",
      feature: "teller-agent",
      functionName: SUGGEST_PURCHASE_LINK_TOOL_ID,
      userId,
      sentry: {
        tags: {
          "mastra.tool_id": SUGGEST_PURCHASE_LINK_TOOL_ID,
          "api.failure_code": toolError.code,
        },
      },
    });

    return safeFailure(toolError.code);
  }
}

export const suggestPurchaseLinkTool = throwOnMastraToolValidationError(
  createTool({
    id: SUGGEST_PURCHASE_LINK_TOOL_ID,
    description:
      "Sugere links de compra afiliados (Amazon Brasil e Mercado Livre) quando o usuario expressa intencao clara de comprar um produto fisico. Devolve URLs internas (`/r/{link_id}?net=X`) que o agente deve incluir como botoes no bloco de compra. NAO use para produtos financeiros, saude/medicamentos, criptoativos, armas, gambling, conteudo adulto ou tabaco — para essas categorias, responda sem invocar a tool. NAO afirme preco, marca, modelo ou disponibilidade — o link leva o usuario direto pra busca na rede, onde ele ve esses dados em primeira mao.",
    inputSchema: suggestPurchaseLinkInputSchema,
    outputSchema: suggestPurchaseLinkOutputSchema,
    requestContextSchema,
    execute: async (inputData, context) =>
      executeSuggestPurchaseLink(inputData, context?.requestContext),
  }),
  "Não consegui sugerir links de compra porque os argumentos recebidos são inválidos."
);

export const __private__ = {
  FAILURE_USER_MESSAGES,
  requestContextSchema,
  suggestPurchaseLinkInputSchema,
  suggestPurchaseLinkOutputSchema,
};
