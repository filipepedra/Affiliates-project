import { captureServerAnalyticsEvent } from "@/lib/posthog";
import type { AffiliateNetwork } from "./types";

export const AFFILIATE_EVENT_NAMES = {
  blockShown: "affiliate_block_shown",
  linkClicked: "affiliate_link_clicked",
  conversion: "affiliate_conversion",
} as const;

export interface BlockShownPayload {
  linkId: string;
  conversationId: string;
  conversationTurnId: string;
  userId: string;
  queryUsed: string;
  networksShown: AffiliateNetwork[];
  providersFailed: AffiliateNetwork[];
}

export function captureAffiliateBlockShown(payload: BlockShownPayload): void {
  captureServerAnalyticsEvent({
    event: AFFILIATE_EVENT_NAMES.blockShown,
    distinctId: payload.userId,
    properties: {
      linkId: payload.linkId,
      conversationId: payload.conversationId,
      conversationTurnId: payload.conversationTurnId,
      queryUsed: payload.queryUsed,
      networksShown: payload.networksShown,
      providersFailed: payload.providersFailed,
    },
  });
}

export interface LinkClickedPayload {
  linkId: string;
  networkClicked: AffiliateNetwork;
  userId?: string;
}

export function captureAffiliateLinkClicked(payload: LinkClickedPayload): void {
  captureServerAnalyticsEvent({
    event: AFFILIATE_EVENT_NAMES.linkClicked,
    distinctId: payload.userId ?? `affiliate_anon:${payload.linkId}`,
    properties: {
      linkId: payload.linkId,
      networkClicked: payload.networkClicked,
    },
  });
}
