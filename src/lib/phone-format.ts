import { parsePhoneNumberFromString } from "libphonenumber-js";

function formatBrNationalNumber(nationalNumber: string): string {
  const areaCode = nationalNumber.slice(0, 2);
  const localNumber = nationalNumber.slice(2);

  if (!areaCode) {
    return "+55";
  }

  if (!localNumber) {
    return `+55 (${areaCode}`;
  }

  const middleLength = localNumber.length > 8 ? 5 : 4;
  const firstPart = localNumber.slice(0, middleLength);
  const secondPart = localNumber.slice(middleLength);

  if (!secondPart) {
    return `+55 (${areaCode}) ${firstPart}`;
  }

  return `+55 (${areaCode}) ${firstPart}-${secondPart}`;
}

export function formatPhoneE164ForDisplay(phoneE164: string | null): string | null {
  if (!phoneE164) {
    return null;
  }

  const parsed = parsePhoneNumberFromString(phoneE164);

  if (!parsed || !parsed.isValid()) {
    return phoneE164;
  }

  if (parsed.country === "BR") {
    return formatBrNationalNumber(parsed.nationalNumber);
  }

  return parsed.formatInternational();
}

export function formatBrPhoneInput(value: string): string {
  const digits = value.replace(/\D/g, "");

  if (digits.length === 0) {
    return "";
  }

  const withoutCountryCode = digits.startsWith("55")
    ? digits.slice(2)
    : digits;
  const nationalNumber = withoutCountryCode.slice(0, 11);

  return formatBrNationalNumber(nationalNumber);
}

export function normalizePhoneInputToE164(value: string): string | null {
  const trimmed = value.trim();

  if (trimmed.length === 0) {
    return null;
  }

  const parsed = parsePhoneNumberFromString(trimmed, "BR");

  if (!parsed || !parsed.isValid()) {
    return null;
  }

  return parsed.number;
}
