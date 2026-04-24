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
  NormalizedNotificationDeliveryError,
  NotificationDeliveryFailureClass,
  NotificationDeliveryRepositoryPort,
  NotificationDeliverySenderPort,
  NotificationInsightGeneratorPort,
  NotificationPolicyHistoryPort,
  NotificationRunRepositoryPort,
  NotificationInsightSelectorPort,
  NotificationPayloadRendererPort,
  NotificationRuntimeOutcome,
  NotificationsEnginePort,
  NotificationsEngineRunResult,
  NotificationSnapshotBuilderPort,
  PersistedNotificationDelivery,
  PersistedNotificationRun,
} from "./ports";
export { NotificationDeliverySendError } from "./ports";
export { normalizePhone, resolveUserPhone } from "./phone-resolver";
export { evaluateWhatsAppWeeklyDigestPolicy } from "./policies";
export {
  evaluateWeeklyDigestFreshness,
  WEEKLY_DIGEST_FRESHNESS_DAYS,
  type WeeklyDigestFreshnessEvaluation,
  type WeeklyDigestFreshnessInput,
  type WeeklyDigestSyncRecord,
} from "./freshness";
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
  generateWeeklyDigestCandidate,
  weeklyDigestCandidateGenerator,
} from "./candidates";
export {
  buildComposerFacts,
  buildFallbackContent,
  composeNotificationPayloads,
  composeSingleNotificationPayload,
  createNotificationPayloadRenderer,
  defaultNotificationPayloadRenderer,
} from "./composer";
export { runWeeklyDigestForUser } from "./orchestrators";
export type {
  CandidateGenerator,
  CandidateGeneratorParams,
  CandidateGeneratorRegistry,
  CandidateGeneratorResult,
  InsightGeneratorKind,
} from "./candidates";
export type {
  ComposeSingleNotificationPayloadResult,
  ComposerFacts,
  ComposerFallbackReason,
  NotificationComposerCaptureException,
  NotificationComposerDeps,
  NotificationComposerLogger,
  NotificationComposerModelInvoker,
  NotificationComposerStyleProfile,
} from "./composer";
export type { PolicyBlockReasonCode, PolicyDecision } from "./policies";
