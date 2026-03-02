import type { NotificationRunInput, NotificationSnapshot } from "../contracts";
import type { ResolveUserPhoneOutput } from "../phone-resolver";
import type { NotificationPolicyHistoryPort } from "../ports";

export const POLICY_BLOCK_REASON_CODES = [
  "PHONE_UNRESOLVED",
  "PHONE_INVALID",
  "WHATSAPP_OPT_IN_REQUIRED",
  "SNAPSHOT_DATA_INSUFFICIENT",
  "DELIVERY_ALREADY_EXISTS_FOR_PERIOD",
  "EQUIVALENT_DELIVERY_ALREADY_SENT_IN_WINDOW",
] as const;

export type PolicyBlockReasonCode = (typeof POLICY_BLOCK_REASON_CODES)[number];

export type EvaluateWhatsAppWeeklyDigestPolicyInput = {
  notificationKind: "weekly_digest";
  runInput: NotificationRunInput;
  snapshot: NotificationSnapshot;
  phoneResolution: ResolveUserPhoneOutput;
};

export type EvaluateWhatsAppWeeklyDigestPolicyDeps = {
  history: NotificationPolicyHistoryPort;
};

export type PolicyDecision = {
  allowed: boolean;
  notificationKind: "weekly_digest";
  channel: "WHATSAPP";
  reasons: PolicyBlockReasonCode[];
  facts: {
    phoneStatus: ResolveUserPhoneOutput["status"];
    phoneSource: ResolveUserPhoneOutput["source"];
    consentState: ResolveUserPhoneOutput["consentState"];
    snapshotSufficient: boolean;
    periodKey: string;
  };
  matchedHistory?: {
    exactPeriodDeliveryId: string | null;
    recentEquivalentDeliveryId: string | null;
  };
};
