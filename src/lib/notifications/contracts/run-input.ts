import type {
  NotificationIdempotency,
  NotificationPeriod,
  NotificationRunTrigger,
} from "./shared";

export type NotificationRunInput = {
  userId: string;
  trigger: NotificationRunTrigger;
  dryRun: boolean;
  maxNotifications: number;
  period: NotificationPeriod;
  idempotency: NotificationIdempotency;
};
