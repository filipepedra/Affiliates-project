import type { NotificationPeriod, NotificationSnapshotSection } from "./shared";

export type NotificationSnapshot = {
  userId: string;
  period: NotificationPeriod;
  generatedAt: string;
  schemaVersion: string;
  income: NotificationSnapshotSection;
  expenses: NotificationSnapshotSection;
  investments?: NotificationSnapshotSection;
  financialProducts?: NotificationSnapshotSection;
};
