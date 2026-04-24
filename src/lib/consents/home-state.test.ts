import { ConsentStatus } from "@prisma/client";
import { serializeConsent, type SerializedConsent } from "@/lib/serializers";
import { resolveHomeConsentState } from "./home-state";

const buildConsent = (
  overrides: Partial<SerializedConsent> = {}
): SerializedConsent =>
  serializeConsent({
    id: overrides.id ?? "consent-1",
    consentId: overrides.id ?? "consent-1",
    consentIdUrn: `urn:${overrides.id ?? "consent-1"}`,
    status: overrides.status ?? ConsentStatus.AUTHORISED,
    statusUpdateDateTime: new Date("2026-04-23T12:00:00.000Z"),
    permissions: [],
    creationDateTime: new Date("2026-04-22T12:00:00.000Z"),
    expirationDateTime: null,
    loggedUserDocumentId: null,
    loggedUserRel: null,
    kind: null,
    brandId: overrides.brandId ?? "brand-1",
    clientId: overrides.clientId ?? "client-1",
    organizationName: overrides.organization?.name ?? "Banco Teste",
    organizationLogo: overrides.organization?.logo ?? null,
    consentTerm: null,
    consentTermUnit: null,
  });

describe("resolveHomeConsentState", () => {
  it("returns loading before consents settle", () => {
    expect(
      resolveHomeConsentState({
        consents: [],
        isLoadingConsents: true,
      })
    ).toEqual({
      state: "loading",
      secondaryBannerConsents: [],
    });
  });

  it("returns first_connection when there are zero consents", () => {
    expect(
      resolveHomeConsentState({
        consents: [],
        isLoadingConsents: false,
      })
    ).toEqual({
      state: "first_connection",
      secondaryBannerConsents: [],
    });
  });

  it("returns reconnect when consents exist but none is AUTHORISED", () => {
    const consents = [
      buildConsent({
        id: "consent-1",
        status: ConsentStatus.REJECTED,
        brandId: "brand-1",
      }),
      buildConsent({
        id: "consent-2",
        status: ConsentStatus.AWAITING_AUTHORIZATION,
        brandId: "brand-2",
      }),
    ];

    expect(
      resolveHomeConsentState({
        consents,
        isLoadingConsents: false,
      })
    ).toEqual({
      state: "reconnect",
      secondaryBannerConsents: [],
    });
  });

  it("returns ready and secondary banner consents when AUTHORISED and rejected consents coexist", () => {
    const authorizedConsent = buildConsent({
      id: "consent-authorized",
      status: ConsentStatus.AUTHORISED,
      brandId: "brand-1",
      organization: { name: "Banco A", logo: null },
    });
    const rejectedConsent = buildConsent({
      id: "consent-rejected",
      status: ConsentStatus.REJECTED,
      brandId: "brand-2",
      organization: { name: "Banco B", logo: null },
    });

    expect(
      resolveHomeConsentState({
        consents: [authorizedConsent, rejectedConsent],
        isLoadingConsents: false,
      })
    ).toEqual({
      state: "ready",
      secondaryBannerConsents: [rejectedConsent],
    });
  });

  it("includes rejected consents in the secondary banner even when their group has mixed statuses", () => {
    const authorizedConsent = buildConsent({
      id: "consent-authorized",
      status: ConsentStatus.AUTHORISED,
      brandId: "brand-1",
      organization: { name: "Banco A", logo: null },
    });
    const rejectedConsent = buildConsent({
      id: "consent-rejected",
      status: ConsentStatus.REJECTED,
      brandId: "brand-1",
      organization: { name: "Banco A", logo: null },
    });
    const awaitingConsent = buildConsent({
      id: "consent-awaiting",
      status: ConsentStatus.AWAITING_AUTHORIZATION,
      brandId: "brand-1",
      organization: { name: "Banco A", logo: null },
    });

    expect(
      resolveHomeConsentState({
        consents: [authorizedConsent, rejectedConsent, awaitingConsent],
        isLoadingConsents: false,
      })
    ).toEqual({
      state: "ready",
      secondaryBannerConsents: [rejectedConsent],
    });
  });
});
