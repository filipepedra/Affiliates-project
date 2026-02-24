import type { NotificationPeriod } from "./shared";

export type NotificationPayloadHighlight = {
  id?: string;
  text: string;
};

export type NotificationPayloadCta = {
  label: string;
  actionKey: string;
};

export type NotificationPayloadContent = {
  title: string;
  summary: string;
  highlights: NotificationPayloadHighlight[];
  cta?: NotificationPayloadCta;
  locale: string;
};

export type NotificationPayloadMetadata = {
  priority: number;
  candidateId: string;
  dedupeKey: string;
  idempotencyKey: string;
  tags?: string[];
};

export type NotificationPayload = {
  id: string;
  notificationKind: string;
  period: NotificationPeriod;
  content: NotificationPayloadContent;
  metadata: NotificationPayloadMetadata;
};
