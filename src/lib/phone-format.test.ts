import {
  formatBrPhoneInput,
  formatPhoneE164ForDisplay,
  normalizePhoneInputToE164,
} from "./phone-format";

describe("phone-format", () => {
  it("returns an empty string for empty input", () => {
    expect(formatBrPhoneInput("")).toBe("");
  });

  it("formats BR landlines with a four-digit local middle block", () => {
    expect(formatPhoneE164ForDisplay("+551133334444")).toBe(
      "+55 (11) 3333-4444"
    );
  });

  it("normalizes a formatted BR phone string back to E.164", () => {
    expect(normalizePhoneInputToE164("+55 (11) 98888-7777")).toBe(
      "+5511988887777"
    );
  });

  it("does not strip a DDD 55 prefix when the input is a local number", () => {
    expect(formatBrPhoneInput("55912345678")).toBe("+55 (55) 91234-5678");
  });

  it("strips a country code only when the input is longer than a national number", () => {
    expect(formatBrPhoneInput("5511912345678")).toBe("+55 (11) 91234-5678");
  });

  it("returns null for invalid display formatting", () => {
    expect(formatPhoneE164ForDisplay("not-a-phone")).toBeNull();
  });
});
