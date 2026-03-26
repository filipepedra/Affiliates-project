import type { Prisma } from "@prisma/client";

export function toDate(value?: string): Date | undefined {
  return value ? new Date(value) : undefined;
}

export function toMetaRecord(
  value: Prisma.JsonValue | null | undefined
): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }

  return {};
}

export function toInputMeta(
  meta?: Record<string, unknown>
): Prisma.InputJsonObject {
  return (meta ?? {}) as Prisma.InputJsonObject;
}

export function mergeMeta(
  currentMeta: Prisma.JsonValue | null | undefined,
  nextMeta?: Record<string, unknown>
): Prisma.InputJsonObject {
  return {
    ...toMetaRecord(currentMeta),
    ...(nextMeta ?? {}),
  } as Prisma.InputJsonObject;
}
