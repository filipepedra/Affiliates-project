import { ConsentStatus } from "@prisma/client";
import type { SerializedConsent } from "@/lib/serializers";

type ConsentReconnectCandidate = Pick<SerializedConsent, "brandId" | "status">;

export function hasAuthorizedConsentForBrand(
  consents: ConsentReconnectCandidate[] | null | undefined,
  brandId: string
): boolean {
  return (
    consents?.some(
      consent =>
        consent.brandId === brandId &&
        consent.status === ConsentStatus.AUTHORISED
    ) ?? false
  );
}
