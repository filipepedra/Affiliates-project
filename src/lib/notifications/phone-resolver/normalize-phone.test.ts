import { normalizePhone } from "./normalize-phone";

describe("normalize-phone", () => {
  it("returns empty when input is null", () => {
    expect(normalizePhone(null)).toEqual({ status: "empty" });
  });

  it("returns empty when input is blank", () => {
    expect(normalizePhone("   ")).toEqual({ status: "empty" });
  });

  it("normalizes an E.164 phone", () => {
    expect(normalizePhone("+5511999999999")).toEqual({
      status: "normalized",
      phoneE164: "+5511999999999",
    });
  });

  it("normalizes without country code using BR default", () => {
    expect(normalizePhone("11999999999")).toEqual({
      status: "normalized",
      phoneE164: "+5511999999999",
    });
  });

  it("returns invalid for malformed phone values", () => {
    expect(normalizePhone("not-a-phone")).toEqual({ status: "invalid" });
  });
});
