import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import type { AffiliateLinkResult, AffiliateNetwork } from "./types";

export interface PersistLinkEventInput {
  userId: string;
  conversationId: string;
  conversationTurnId: string;
  query: string;
  links: AffiliateLinkResult[];
  failed: AffiliateNetwork[];
}

export async function persistAffiliateLinkEvent(
  input: PersistLinkEventInput
): Promise<{ linkId: string }> {
  const created = await prisma.affiliateLinkEvent.create({
    data: {
      conversationId: input.conversationId,
      conversationTurnId: input.conversationTurnId,
      userId: input.userId,
      queryUsed: input.query,
      networksShown: input.links.map(link => link.network),
      providersFailed: input.failed,
    },
    select: { id: true },
  });

  return { linkId: created.id };
}

export interface PersistAffiliateClickInput {
  linkId: string;
  network: AffiliateNetwork;
  ip?: string;
  userAgent?: string;
}

export async function persistAffiliateClick(
  input: PersistAffiliateClickInput
): Promise<void> {
  await prisma.affiliateClick.create({
    data: {
      linkId: input.linkId,
      networkClicked: input.network,
      ipHash: input.ip ? hashIp(input.ip) : null,
      userAgent: input.userAgent ?? null,
    },
  });
}

export interface LookupLinkEventResult {
  queryUsed: string;
  networksShown: string[];
  userId: string;
}

export async function lookupAffiliateLinkEvent(
  linkId: string
): Promise<LookupLinkEventResult | null> {
  const event = await prisma.affiliateLinkEvent.findUnique({
    where: { id: linkId },
    select: { queryUsed: true, networksShown: true, userId: true },
  });

  return event;
}

function hashIp(ip: string): string {
  const salt = process.env.APP_HMAC_SALT ?? "";

  return createHash("sha256").update(ip + salt).digest("hex");
}
