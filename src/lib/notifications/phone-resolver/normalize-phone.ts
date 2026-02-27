import { parsePhoneNumberFromString } from "libphonenumber-js/min";
import type { NormalizePhoneResult } from "./types";

export function normalizePhone(raw: string | null): NormalizePhoneResult {
  if (!raw || raw.trim().length === 0) {
    return { status: "empty" };
  }

  const trimmed = raw.trim();

  try {
    const parsed = trimmed.startsWith("+")
      ? parsePhoneNumberFromString(trimmed)
      : parsePhoneNumberFromString(trimmed, "BR");

    if (!parsed || !parsed.isValid()) {
      return { status: "invalid" };
    }

    return {
      status: "normalized",
      phoneE164: parsed.number,
    };
  } catch {
    return { status: "invalid" };
  }
}
