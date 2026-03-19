import { hashNotificationUserRef } from "../observability";
import type {
  ResolveUserPhoneInput,
  ResolveUserPhoneOptionalDeps,
  ResolveUserPhoneOutput,
  ResolveUserPhoneRequiredDeps,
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
    userRef: hashNotificationUserRef(userId),
    status: result.status,
    source: result.source,
    reasonCodes: result.reasons,
    consentState: result.consentState,
  });
}

export async function resolveUserPhone(
  input: ResolveUserPhoneInput,
  deps: ResolveUserPhoneRequiredDeps & ResolveUserPhoneOptionalDeps
): Promise<ResolveUserPhoneOutput> {
  const normalizePhone = deps.normalizePhone ?? defaultNormalizePhone;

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

  const hasClerkCandidate = clerkResult.candidates.length > 0;
  const fallbackCandidate = input.fallbackUserPhone;

  let attemptedFallback = false;

  if (hasClerkCandidate) {
    reasons.push("CLERK_PHONE_PRESENT");

    for (const candidate of clerkResult.candidates) {
      const clerkNormalized = normalizePhone(candidate.rawPhone);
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
    }

    reasons.push("CLERK_PHONE_INVALID");
    attemptedFallback = true;
  } else {
    reasons.push("CLERK_PHONE_MISSING");
    attemptedFallback = true;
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
          hasClerkCandidate,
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
        hasClerkCandidate,
        hasFallbackCandidate: true,
        attemptedFallback,
      },
    };

    logResolution(output, input.userId);
    return output;
  }

  reasons.push("USER_PHONE_MISSING");

  const finalStatus = hasClerkCandidate ? "invalid" : "unresolved";

  const output: ResolveUserPhoneOutput = {
    phoneE164: null,
    source: "none",
    status: finalStatus,
    reasons: [...reasons, "PHONE_UNRESOLVED"],
    consentState,
    diagnostics: {
      clerkLookupStatus: clerkResult.status,
      hasClerkCandidate,
      hasFallbackCandidate: false,
      attemptedFallback,
    },
  };

  logResolution(output, input.userId);
  return output;
}
