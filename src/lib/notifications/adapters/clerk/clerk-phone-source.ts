import * as Sentry from "@sentry/nextjs";
import { clerkClient } from "@clerk/nextjs/server";
import type {
  ClerkPhoneCandidatesResult,
  ClerkPhoneSourcePort,
} from "@/lib/notifications/ports";

type ClerkLikeUser = {
  primaryPhoneNumber?: { phoneNumber?: string | null } | null;
  phoneNumbers?: Array<{ phoneNumber?: string | null }> | null;
  publicMetadata?: Record<string, unknown> | null;
  unsafeMetadata?: Record<string, unknown> | null;
};

function asStringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function pushCandidate(
  candidates: ClerkPhoneCandidatesResult["candidates"],
  seenValues: Set<string>,
  rawPhone: string | null,
  source: ClerkPhoneCandidatesResult["candidates"][number]["source"]
) {
  if (!rawPhone || seenValues.has(rawPhone)) {
    return;
  }

  seenValues.add(rawPhone);
  candidates.push({ rawPhone, source });
}

export const clerkPhoneSource: ClerkPhoneSourcePort = {
  async getPhoneCandidates({
    clerkUserId,
  }: {
    clerkUserId: string | null;
  }): Promise<ClerkPhoneCandidatesResult> {
    if (!clerkUserId) {
      return { status: "success", candidates: [] };
    }

    try {
      const clerkUser = (await clerkClient.users.getUser(clerkUserId)) as
        | ClerkLikeUser
        | undefined;

      const candidates: ClerkPhoneCandidatesResult["candidates"] = [];
      const seenValues = new Set<string>();

      pushCandidate(
        candidates,
        seenValues,
        asStringOrNull(clerkUser?.publicMetadata?.whatsappPhone),
        "public_metadata_whatsapp_phone"
      );
      pushCandidate(
        candidates,
        seenValues,
        asStringOrNull(clerkUser?.publicMetadata?.phone),
        "public_metadata_phone"
      );
      pushCandidate(
        candidates,
        seenValues,
        asStringOrNull(clerkUser?.unsafeMetadata?.whatsappPhone),
        "unsafe_metadata_whatsapp_phone"
      );
      pushCandidate(
        candidates,
        seenValues,
        asStringOrNull(clerkUser?.unsafeMetadata?.phone),
        "unsafe_metadata_phone"
      );
      pushCandidate(
        candidates,
        seenValues,
        asStringOrNull(clerkUser?.primaryPhoneNumber?.phoneNumber),
        "primary_phone_number"
      );

      for (const phoneNumber of clerkUser?.phoneNumbers ?? []) {
        const parsed = asStringOrNull(phoneNumber.phoneNumber);
        if (parsed) {
          pushCandidate(candidates, seenValues, parsed, "phone_numbers");
          break;
        }
      }

      return { status: "success", candidates };
    } catch (error) {
      Sentry.captureException(error, {
        tags: {
          domain: "notifications",
          capability: "phone_resolver",
          adapter: "clerk_phone_source",
        },
        extra: {
          clerkUserId,
        },
      });

      console.warn("CLERK_READ_FAILED_FALLBACK_USED", {
        userId: clerkUserId,
      });

      return {
        status: "error",
        candidates: [],
      };
    }
  },
};
