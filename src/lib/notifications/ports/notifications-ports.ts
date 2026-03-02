import type {
  InsightCandidate,
  NotificationPayload,
  NotificationRunInput,
  NotificationSnapshot,
} from "../contracts";

type MaybePromise<T> = T | Promise<T>;

export type NotificationsEngineRunResult = {
  snapshot: NotificationSnapshot;
  candidates: InsightCandidate[];
  selectedCandidates: InsightCandidate[];
  payloads: NotificationPayload[];
  status: "success" | "skipped";
  skipReasons?: string[];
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

export interface NotificationsEnginePort {
  run(input: NotificationRunInput): MaybePromise<NotificationsEngineRunResult>;
}

export type ClerkPhoneCandidateSource =
  | "public_metadata_whatsapp_phone"
  | "public_metadata_phone"
  | "primary_phone_number"
  | "phone_numbers";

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
  exactPeriodRunId: string | null;
  recentEquivalentDeliveryExists: boolean;
  recentEquivalentDeliveryId: string | null;
};

export interface NotificationPolicyHistoryPort {
  findWeeklyDigestWhatsAppHistory(
    params: FindWeeklyDigestWhatsAppHistoryParams
  ): MaybePromise<WeeklyDigestWhatsAppHistory>;
}
