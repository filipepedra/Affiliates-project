import { ConsentStatus, DocumentType } from "@prisma/client";
import { serializeConsent } from "@/lib/serializers/consent";

const baseConsentInput = {
  id: "db-id",
  consentId: "consent-id",
  consentIdUrn: "urn:consent-id",
  status: ConsentStatus.AUTHORISED,
  statusUpdateDateTime: new Date("2024-03-20T10:00:00Z"),
  permissions: ["ACCOUNTS_READ"],
  creationDateTime: new Date("2024-03-19T10:00:00Z"),
  loggedUserDocumentId: "12345678900",
  loggedUserRel: DocumentType.CPF,
  kind: "CONSENT",
  brandId: "brand-id",
  clientId: "client-id",
  organizationName: "Org",
  organizationLogo: "logo-url",
  consentTerm: 12,
  consentTermUnit: "MONTH",
};

describe("serializeConsent", () => {
  it("serializes expiration date when present", () => {
    const expiresAt = new Date("2025-03-20T10:00:00Z");

    const result = serializeConsent({
      ...baseConsentInput,
      expirationDateTime: expiresAt,
    });

    expect(result.expiresAt).toEqual(expiresAt);
  });

  it("serializes null when expirationDateTime is null", () => {
    const result = serializeConsent({
      ...baseConsentInput,
      expirationDateTime: null,
    });

    expect(result.expiresAt).toBeNull();
  });

  it("falls back to null when expirationDateTime is missing", () => {
    const result = serializeConsent(baseConsentInput);

    expect(result.expiresAt).toBeNull();
  });
});
