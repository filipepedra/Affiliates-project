export type ConsentConnectionDuration = "indeterminado" | "12-meses";

export function getConsentExpirationDateTime(
  connectionDuration: string,
  now: Date = new Date()
): string | undefined {
  if (connectionDuration !== "12-meses") {
    return undefined;
  }

  const expirationDate = new Date(now);
  expirationDate.setFullYear(expirationDate.getFullYear() + 1);
  expirationDate.setMilliseconds(0);

  return expirationDate.toISOString().replace(/\.\d{3}Z$/, "Z");
}
