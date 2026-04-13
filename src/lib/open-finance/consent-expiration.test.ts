import { getConsentExpirationDateTime } from "./consent-expiration";

describe("getConsentExpirationDateTime", () => {
  it('returns undefined for "indeterminado"', () => {
    expect(
      getConsentExpirationDateTime(
        "indeterminado",
        new Date("2026-03-16T12:00:00.123Z")
      )
    ).toBeUndefined();
  });

  it('returns one-year-ahead ISO string without milliseconds for "12-meses"', () => {
    expect(
      getConsentExpirationDateTime(
        "12-meses",
        new Date("2026-03-16T12:00:00.123Z")
      )
    ).toBe("2027-03-16T12:00:00Z");
  });
});
