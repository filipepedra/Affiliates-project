import type { NotificationPeriod, NotificationSnapshot } from "../contracts";

export type WeeklySnapshotPeriod = Omit<
  NotificationPeriod,
  "kind" | "startAt" | "endAt" | "weekDefinition"
> & {
  kind: "calendar_week";
  startAt: string;
  endAt: string;
  weekDefinition: "sunday_to_saturday";
  timezone: "America/Sao_Paulo";
  weekRef: string;
};

export type WeeklySnapshot = Omit<NotificationSnapshot, "period"> & {
  period: WeeklySnapshotPeriod;
};
