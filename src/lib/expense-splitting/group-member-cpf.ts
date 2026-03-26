import { normalizeDocument } from "@/lib/transactions/unified-transactions/unified-transactions";

export function normalizeGroupMemberCpf(
  value: string | null | undefined
): string | null {
  const normalized = normalizeDocument(value ?? null);
  if (!normalized || normalized.length !== 11) {
    return null;
  }

  return normalized;
}
