import { ConsentStatus } from "@prisma/client";
import { hasAuthorizedConsentForBrand } from "./reconnect-gate";

describe("hasAuthorizedConsentForBrand", () => {
  it("returns false when consents are undefined", () => {
    expect(hasAuthorizedConsentForBrand(undefined, "bank-1")).toBe(false);
  });

  it("returns false when consents are null", () => {
    expect(hasAuthorizedConsentForBrand(null, "bank-1")).toBe(false);
  });

  it("returns true only when same brand has AUTHORISED status", () => {
    const consents = [
      { brandId: "bank-1", status: ConsentStatus.REJECTED },
      { brandId: "bank-1", status: ConsentStatus.AWAITING_AUTHORIZATION },
      { brandId: "bank-2", status: ConsentStatus.AUTHORISED },
      { brandId: "bank-1", status: ConsentStatus.AUTHORISED },
    ];

    expect(hasAuthorizedConsentForBrand(consents, "bank-1")).toBe(true);
    expect(hasAuthorizedConsentForBrand(consents, "bank-2")).toBe(true);
    expect(hasAuthorizedConsentForBrand(consents, "bank-3")).toBe(false);
  });

  it("ignores entries with null brandId", () => {
    const consents = [
      { brandId: null, status: ConsentStatus.AUTHORISED },
      { brandId: "bank-2", status: ConsentStatus.AUTHORISED },
    ];

    expect(hasAuthorizedConsentForBrand(consents, "bank-1")).toBe(false);
    expect(hasAuthorizedConsentForBrand(consents, "bank-2")).toBe(true);
  });
});
