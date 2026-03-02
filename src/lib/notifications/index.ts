export type {
  InsightCandidate,
  InsightEvidence,
  InsightScore,
  NotificationIdempotency,
  NotificationPayload,
  NotificationPayloadContent,
  NotificationPayloadMetadata,
  NotificationPeriod,
  NotificationRunInput,
  NotificationRunTrigger,
  NotificationSnapshot,
  NotificationSnapshotSection,
  NotificationWeekDefinition,
  SnapshotBreakdown,
  SnapshotMetric,
} from "./contracts";
export type {
  ClerkPhoneCandidate,
  ClerkPhoneCandidatesResult,
  ClerkPhoneCandidateSource,
  ClerkPhoneSourcePort,
  NotificationInsightGeneratorPort,
  NotificationPolicyHistoryPort,
  NotificationInsightSelectorPort,
  NotificationPayloadRendererPort,
  NotificationsEnginePort,
  NotificationsEngineRunResult,
  NotificationSnapshotBuilderPort,
} from "./ports";
export { normalizePhone, resolveUserPhone } from "./phone-resolver";
export { evaluateWhatsAppWeeklyDigestPolicy } from "./policies";
export {
  buildNotificationSettingsSnapshot,
  type NotificationSettingsSnapshot,
} from "./settings/build-notification-settings-snapshot";
export {
  validateNotificationSettingsUpdate,
  type ValidateNotificationSettingsUpdateResult,
} from "./settings/validate-notification-settings-update";
export type {
  NormalizePhoneResult,
  PhoneResolutionConsentState,
  PhoneResolutionDiagnostics,
  PhoneResolutionReasonCode,
  PhoneResolutionSource,
  PhoneResolutionStatus,
  ResolveUserPhoneDeps,
  ResolveUserPhoneInput,
  ResolveUserPhoneOptionalDeps,
  ResolveUserPhoneOutput,
  ResolveUserPhoneRequiredDeps,
} from "./phone-resolver";
export {
  defaultCandidateGeneratorRegistry,
  generateInsightCandidates,
  generateWeeklySummaryCandidate,
  weeklySummaryCandidateGenerator,
} from "./candidates";
export type {
  CandidateGenerator,
  CandidateGeneratorParams,
  CandidateGeneratorRegistry,
  CandidateGeneratorResult,
  InsightGeneratorKind,
} from "./candidates";
export type {
  PolicyBlockReasonCode,
  PolicyDecision,
} from "./policies";
