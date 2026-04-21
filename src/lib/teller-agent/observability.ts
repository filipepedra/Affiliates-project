import { createHash } from "crypto";

export function hashTellerAgentUserRef(userId: string) {
  return createHash("sha256").update(userId).digest("hex").slice(0, 12);
}
