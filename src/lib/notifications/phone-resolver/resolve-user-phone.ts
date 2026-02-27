import type {
  ResolveUserPhoneDeps,
  ResolveUserPhoneInput,
  ResolveUserPhoneOutput,
} from "./types";
import { normalizePhone as defaultNormalizePhone } from "./normalize-phone";

function getConsentState(
  whatsappOptIn: boolean | null
): ResolveUserPhoneOutput["consentState"] {
  if (whatsappOptIn === true) {
    return "opted_in";
  }

  if (whatsappOptIn === false) {
    return "opted_out";
  }

  return "unknown";
}

function logResolution(result: ResolveUserPhoneOutput, userId: string) {
  console.info("PHONE_RESOLUTION_RESULT", {
    userId,
    status: result.status,
    source: result.source,
    reasonCodes: result.reasons,
    consentState: result.consentState,
  });
}

export async function resolveUserPhone(
  input: ResolveUserPhoneInput,
  deps: Partial<ResolveUserPhoneDeps>
): Promise<ResolveUserPhoneOutput> {
  const normalizePhone = deps.normalizePhone ?? defaultNormalizePhone;

  if (!deps.clerkPhoneSource) {
    throw new Error("resolveUserPhone requires clerkPhoneSource");
  }

  const reasons: ResolveUserPhoneOutput["reasons"] = [];
  const consentState = getConsentState(input.whatsappOptIn);

  if (input.whatsappOptIn === true) {
    reasons.push("WHATSAPP_OPT_IN_PRESENT");
  } else {
    reasons.push("WHATSAPP_OPT_IN_MISSING");
  }

  const clerkResult = await deps.clerkPhoneSource.getPhoneCandidates({
    clerkUserId: input.clerkUserId,
  });

  const clerkCandidate = clerkResult.candidates[0]?.rawPhone ?? null;
  const fallbackCandidate = input.fallbackUserPhone;

  let attemptedFallback = false;

  if (clerkCandidate) {
    reasons.push("CLERK_PHONE_PRESENT");

    const clerkNormalized = normalizePhone(clerkCandidate);
    if (clerkNormalized.status === "normalized") {
      reasons.push("PHONE_RESOLVED_FROM_CLERK");

      const output: ResolveUserPhoneOutput = {
        phoneE164: clerkNormalized.phoneE164,
        source: "clerk",
        status: "resolved",
        reasons,
        consentState,
        diagnostics: {
          clerkLookupStatus: clerkResult.status,
          hasClerkCandidate: true,
          hasFallbackCandidate: Boolean(fallbackCandidate),
          attemptedFallback,
        },
      };

      logResolution(output, input.userId);
      return output;
    }

    reasons.push("CLERK_PHONE_INVALID");
    attemptedFallback = true;
  } else {
    reasons.push("CLERK_PHONE_MISSING");
    attemptedFallback = true;
  }

  if (clerkResult.status === "error") {
    console.warn("CLERK_READ_FAILED_FALLBACK_USED", {
      userId: input.userId,
    });
  }

  if (fallbackCandidate) {
    reasons.push("USER_PHONE_PRESENT");

    const fallbackNormalized = normalizePhone(fallbackCandidate);
    if (fallbackNormalized.status === "normalized") {
      reasons.push("PHONE_RESOLVED_FROM_USER_INPUT");

      const output: ResolveUserPhoneOutput = {
        phoneE164: fallbackNormalized.phoneE164,
        source: "user_input",
        status: "resolved",
        reasons,
        consentState,
        diagnostics: {
          clerkLookupStatus: clerkResult.status,
          hasClerkCandidate: Boolean(clerkCandidate),
          hasFallbackCandidate: true,
          attemptedFallback,
        },
      };

      logResolution(output, input.userId);
      return output;
    }

    reasons.push("USER_PHONE_INVALID");

    const output: ResolveUserPhoneOutput = {
      phoneE164: null,
      source: "none",
      status: "invalid",
      reasons: [...reasons, "PHONE_UNRESOLVED"],
      consentState,
      diagnostics: {
        clerkLookupStatus: clerkResult.status,
        hasClerkCandidate: Boolean(clerkCandidate),
        hasFallbackCandidate: true,
        attemptedFallback,
      },
    };

    logResolution(output, input.userId);
    return output;
  }

  reasons.push("USER_PHONE_MISSING");

  const finalStatus = clerkCandidate ? "invalid" : "unresolved";

  const output: ResolveUserPhoneOutput = {
    phoneE164: null,
    source: "none",
    status: finalStatus,
    reasons: [...reasons, "PHONE_UNRESOLVED"],
    consentState,
    diagnostics: {
      clerkLookupStatus: clerkResult.status,
      hasClerkCandidate: Boolean(clerkCandidate),
      hasFallbackCandidate: false,
      attemptedFallback,
    },
  };

  logResolution(output, input.userId);
  return output;
}
