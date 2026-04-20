import type {
  InsightCandidate,
  NotificationPayload,
  NotificationRunInput,
  NotificationSnapshot,
} from "../contracts";

type MaybePromise<T> = T | Promise<T>;
type NotificationMeta = Record<string, unknown>;
type NotificationChannelValue = "WHATSAPP";
type NotificationRunStatusValue =
  | "PENDING"
  | "PROCESSING"
  | "COMPLETED"
  | "FAILED"
  | "CANCELED";
type NotificationDeliveryStatusValue =
  | "PENDING"
  | "QUEUED"
  | "SENT"
  | "FAILED"
  | "SKIPPED";

type CreateProcessingRunParams = {
  userId: string;
  triggerSource: string;
  notificationType: string;
  periodKey: string;
  dedupeKey: string;
  meta?: NotificationMeta;
  error?: string | null;
  startedAt?: string;
};

type CompleteRunParams = {
  id: string;
  meta?: NotificationMeta;
  error?: string | null;
  finishedAt?: string;
};

type FailRunParams = {
  id: string;
  error: string;
  meta?: NotificationMeta;
  finishedAt?: string;
};

type CreatePendingDeliveryParams = {
  notificationRunId: string;
  userId: string;
  channel: NotificationChannelValue;
  dedupeKey: string;
  periodKey: string;
  destination: string | null;
  meta?: NotificationMeta;
};

type QueueDeliveryParams = {
  id: string;
  providerMessageId?: string | null;
  meta?: NotificationMeta;
  queuedAt?: string;
};

type SendDeliveryParams = {
  id: string;
  providerMessageId?: string | null;
  meta?: NotificationMeta;
  sentAt?: string;
};

type SkipDeliveryParams = {
  id: string;
  skipReasonCodes: string[];
  meta?: NotificationMeta;
};

type FailDeliveryParams = {
  id: string;
  error: string;
  meta?: NotificationMeta;
  failedAt?: string;
  incrementAttemptCount?: boolean;
};

export type PersistedNotificationRun = {
  id: string;
  userId: string;
  status: NotificationRunStatusValue;
  triggerSource: string;
  notificationType: string;
  periodKey: string;
  dedupeKey: string;
  meta: NotificationMeta;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type PersistedNotificationDelivery = {
  id: string;
  notificationRunId: string;
  userId: string;
  channel: NotificationChannelValue;
  status: NotificationDeliveryStatusValue;
  dedupeKey: string;
  periodKey: string;
  destination: string | null;
  attemptCount: number;
  providerMessageId: string | null;
  error: string | null;
  meta: NotificationMeta;
  queuedAt: string | null;
  sentAt: string | null;
  failedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type NotificationRuntimeOutcome =
  | "queued"
  | "sent"
  | "skipped"
  | "failed";

export type NotificationDeliveryFailureClass = "retryable" | "terminal";

export type NormalizedNotificationDeliveryError = {
  provider: string;
  failureClass: NotificationDeliveryFailureClass;
  reasonCode: string;
  httpStatus?: number;
  providerCode?: string;
  providerSubcode?: string;
  providerTraceId?: string;
  retryAfterSeconds?: number;
};

export class NotificationDeliverySendError extends Error {
  readonly normalizedError: NormalizedNotificationDeliveryError;
  readonly providerMessageId?: string | null;

  constructor(params: {
    message: string;
    normalizedError: NormalizedNotificationDeliveryError;
    providerMessageId?: string | null;
  }) {
    super(params.message);
    this.name = "NotificationDeliverySendError";
    this.normalizedError = params.normalizedError;
    this.providerMessageId = params.providerMessageId;
  }
}

export type NotificationsEngineRunResult = {
  notificationKind: "weekly_digest";
  outcome: NotificationRuntimeOutcome;
  run: PersistedNotificationRun;
  delivery: PersistedNotificationDelivery | null;
  snapshot: NotificationSnapshot | null;
  candidates: InsightCandidate[];
  selectedCandidates: InsightCandidate[];
  payloads: NotificationPayload[];
  skipReasonCodes: string[];
};

export interface NotificationSnapshotBuilderPort {
  buildSnapshot(
    input: NotificationRunInput
  ): MaybePromise<NotificationSnapshot>;
}

export interface NotificationInsightGeneratorPort {
  generateCandidates(params: {
    input: NotificationRunInput;
    snapshot: NotificationSnapshot;
  }): MaybePromise<InsightCandidate[]>;
}

export interface NotificationInsightSelectorPort {
  selectCandidates(params: {
    input: NotificationRunInput;
    snapshot: NotificationSnapshot;
    candidates: InsightCandidate[];
  }): MaybePromise<InsightCandidate[]>;
}

export interface NotificationPayloadRendererPort {
  renderPayloads(params: {
    input: NotificationRunInput;
    snapshot: NotificationSnapshot;
    selectedCandidates: InsightCandidate[];
  }): MaybePromise<NotificationPayload[]>;
}

export interface NotificationRunRepositoryPort {
  createProcessingRun(
    params: CreateProcessingRunParams
  ): MaybePromise<PersistedNotificationRun>;
  markCompleted(
    params: CompleteRunParams
  ): MaybePromise<PersistedNotificationRun>;
  markFailed(params: FailRunParams): MaybePromise<PersistedNotificationRun>;
}

export interface NotificationDeliveryRepositoryPort {
  createPendingDelivery(
    params: CreatePendingDeliveryParams
  ): MaybePromise<PersistedNotificationDelivery>;
  markQueued(
    params: QueueDeliveryParams
  ): MaybePromise<PersistedNotificationDelivery>;
  markSent(
    params: SendDeliveryParams
  ): MaybePromise<PersistedNotificationDelivery>;
  markSkipped(
    params: SkipDeliveryParams
  ): MaybePromise<PersistedNotificationDelivery>;
  markFailed(
    params: FailDeliveryParams
  ): MaybePromise<PersistedNotificationDelivery>;
}

export interface NotificationDeliverySenderPort {
  send(params: {
    run: PersistedNotificationRun;
    delivery: PersistedNotificationDelivery;
    payloads: NotificationPayload[];
  }): MaybePromise<{
    status: "queued" | "sent";
    providerMessageId?: string | null;
    meta?: NotificationMeta;
  }>;
}

export interface NotificationTextDeliverySenderPort {
  sendText(params: { destination: string; body: string }): MaybePromise<{
    providerMessageId?: string | null;
    meta?: NotificationMeta;
  }>;
}

export interface NotificationsEnginePort {
  run(input: NotificationRunInput): MaybePromise<NotificationsEngineRunResult>;
}

export type ClerkPhoneCandidateSource =
  | "public_metadata_whatsapp_phone"
  | "public_metadata_phone"
  | "unsafe_metadata_whatsapp_phone"
  | "unsafe_metadata_phone"
  | "primary_phone_number"
  | "phone_numbers"
  | "external_account_phone_number"
  | "external_account_public_metadata_whatsapp_phone"
  | "external_account_public_metadata_phone";

export type ClerkPhoneCandidate = {
  rawPhone: string;
  source: ClerkPhoneCandidateSource;
};

export type ClerkPhoneCandidatesResult = {
  status: "success" | "error";
  candidates: ClerkPhoneCandidate[];
};

export interface ClerkPhoneSourcePort {
  getPhoneCandidates(input: {
    clerkUserId: string | null;
  }): MaybePromise<ClerkPhoneCandidatesResult>;
}

export type FindWeeklyDigestWhatsAppHistoryParams = {
  userId: string;
  periodKey: string;
  periodStartAt: string;
  periodEndAt: string;
};

export type WeeklyDigestWhatsAppHistory = {
  exactPeriodDeliveryExists: boolean;
  exactPeriodDeliveryId: string | null;
  recentEquivalentDeliveryExists: boolean;
  recentEquivalentDeliveryId: string | null;
};

export interface NotificationPolicyHistoryPort {
  findWeeklyDigestWhatsAppHistory(
    params: FindWeeklyDigestWhatsAppHistoryParams
  ): MaybePromise<WeeklyDigestWhatsAppHistory>;
}
