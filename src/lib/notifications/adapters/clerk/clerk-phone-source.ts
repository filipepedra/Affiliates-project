import type { User } from "@clerk/backend";
import * as Sentry from "@sentry/nextjs";
import { clerkClient } from "@clerk/nextjs/server";
import type {
  ClerkPhoneCandidatesResult,
  ClerkPhoneSourcePort,
} from "@/lib/notifications/ports";
import { hashNotificationRef } from "@/lib/notifications/observability";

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

function readExternalAccountPublicMetadata(
  value: unknown
): Record<string, unknown> {
  if (!value || typeof value !== "object") {
    return {};
  }

  return value as Record<string, unknown>;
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
      const clerkUser: User = await clerkClient.users.getUser(clerkUserId);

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
        }
      }

      for (const externalAccount of clerkUser?.externalAccounts ?? []) {
        const externalAccountMetadata = readExternalAccountPublicMetadata(
          externalAccount?.publicMetadata
        );

        pushCandidate(
          candidates,
          seenValues,
          asStringOrNull(
            (externalAccount as unknown as { phoneNumber?: string })
              ?.phoneNumber
          ),
          "external_account_phone_number"
        );
        pushCandidate(
          candidates,
          seenValues,
          asStringOrNull(externalAccountMetadata?.whatsappPhone),
          "external_account_public_metadata_whatsapp_phone"
        );
        pushCandidate(
          candidates,
          seenValues,
          asStringOrNull(externalAccountMetadata?.phone),
          "external_account_public_metadata_phone"
        );
      }

      return { status: "success", candidates };
    } catch (error) {
      const clerkUserRef = hashNotificationRef(clerkUserId);

      Sentry.captureException(error, {
        tags: {
          domain: "notifications",
          capability: "phone_resolver",
          adapter: "clerk_phone_source",
        },
        extra: {
          clerkUserRef,
        },
      });

      console.warn("CLERK_READ_FAILED_FALLBACK_USED", {
        clerkUserRef,
      });

      return {
        status: "error",
        candidates: [],
      };
    }
  },
};
