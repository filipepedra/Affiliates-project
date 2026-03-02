import type { WeeklyDigestWhatsAppHistory } from "../ports";
import type {
  EvaluateWhatsAppWeeklyDigestPolicyDeps,
  EvaluateWhatsAppWeeklyDigestPolicyInput,
  PolicyBlockReasonCode,
  PolicyDecision,
} from "./types";

function buildMatchedHistory(history: WeeklyDigestWhatsAppHistory) {
  return {
    exactPeriodDeliveryId: history.exactPeriodDeliveryId,
    recentEquivalentDeliveryId: history.recentEquivalentDeliveryId,
  };
}

export async function evaluateWhatsAppWeeklyDigestPolicy(
  input: EvaluateWhatsAppWeeklyDigestPolicyInput,
  deps: EvaluateWhatsAppWeeklyDigestPolicyDeps
): Promise<PolicyDecision> {
  const reasons: PolicyBlockReasonCode[] = [];
  const { phoneResolution, runInput, snapshot } = input;

  if (phoneResolution.status === "unresolved") {
    reasons.push("PHONE_UNRESOLVED");
  }

  if (phoneResolution.status === "invalid") {
    reasons.push("PHONE_INVALID");
  }

  if (phoneResolution.consentState !== "opted_in") {
    reasons.push("WHATSAPP_OPT_IN_REQUIRED");
  }

  const snapshotSufficient =
    snapshot.income.status === "available" &&
    snapshot.expenses.status === "available";

  if (!snapshotSufficient) {
    reasons.push("SNAPSHOT_DATA_INSUFFICIENT");
  }

  const decisionBase = {
    notificationKind: "weekly_digest" as const,
    channel: "WHATSAPP" as const,
    facts: {
      phoneStatus: phoneResolution.status,
      phoneSource: phoneResolution.source,
      consentState: phoneResolution.consentState,
      snapshotSufficient,
      periodKey: runInput.idempotency.periodKey,
    },
  };

  if (reasons.length > 0) {
    return {
      ...decisionBase,
      allowed: false,
      reasons,
    };
  }

  const history = await deps.history.findWeeklyDigestWhatsAppHistory({
    userId: runInput.userId,
    periodKey: runInput.idempotency.periodKey,
    periodStartAt: runInput.period.startAt,
    periodEndAt: runInput.period.endAt,
  });

  if (history.exactPeriodDeliveryExists) {
    reasons.push("DELIVERY_ALREADY_EXISTS_FOR_PERIOD");
  }

  if (history.recentEquivalentDeliveryExists) {
    reasons.push("EQUIVALENT_DELIVERY_ALREADY_SENT_IN_WINDOW");
  }

  return {
    ...decisionBase,
    allowed: reasons.length === 0,
    reasons,
    matchedHistory: buildMatchedHistory(history),
  };
}
