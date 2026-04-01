import { ConsentStatus } from "@prisma/client";
import type { SerializedConsent } from "@/lib/serializers";

export function hasAuthorizedConsentForBrand(
  consents: SerializedConsent[],
  brandId: string
): boolean {
  return consents.some(
    consent =>
      consent.brandId === brandId && consent.status === ConsentStatus.AUTHORISED
  );
}
