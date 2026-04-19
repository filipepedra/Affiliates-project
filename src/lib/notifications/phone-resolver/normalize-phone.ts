import {
  parsePhoneNumberFromString,
  type MetadataJson,
} from "libphonenumber-js/core";
import metadataMin from "libphonenumber-js/metadata.min.json";
import type { NormalizePhoneResult } from "./types";

const LIBPHONE_METADATA = ((metadataMin as { default?: MetadataJson })
  .default ?? metadataMin) as MetadataJson;

export function normalizePhone(raw: string | null): NormalizePhoneResult {
  if (!raw || raw.trim().length === 0) {
    return { status: "empty" };
  }

  const trimmed = raw.trim();

  try {
    const parsed = trimmed.startsWith("+")
      ? parsePhoneNumberFromString(trimmed, LIBPHONE_METADATA)
      : parsePhoneNumberFromString(trimmed, "BR", LIBPHONE_METADATA);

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
