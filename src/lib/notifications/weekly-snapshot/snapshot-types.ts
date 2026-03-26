import type { NotificationPeriod, NotificationSnapshot } from "../contracts";

export type WeeklySnapshotPeriod = Omit<
  NotificationPeriod,
  "kind" | "weekDefinition"
> & {
  kind: "calendar_week";
  weekDefinition: "monday_to_sunday";
  timezone: "America/Sao_Paulo";
  weekRef: string;
};

export type WeeklySnapshot = Omit<NotificationSnapshot, "period"> & {
  period: WeeklySnapshotPeriod;
};
