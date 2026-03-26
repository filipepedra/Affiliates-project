export type NotificationRunTrigger =
  | "scheduled"
  | "manual"
  | "preview"
  | "backfill"
  | "reprocess";

export type NotificationWeekDefinition =
  | "monday_to_sunday"
  | "sunday_to_saturday"
  | (string & {});

export type NotificationPeriod = {
  kind: "calendar_week" | (string & {});
  startAt: string;
  endAt: string;
  weekDefinition?: NotificationWeekDefinition;
  label?: string;
};

export type NotificationIdempotency = {
  runId: string;
  idempotencyKey: string;
  periodKey: string;
};

export type SnapshotMetricUnit =
  | "currency_cents"
  | "count"
  | "percent"
  | "ratio"
  | (string & {});

export type SnapshotMetric = {
  key: string;
  label: string;
  unit: SnapshotMetricUnit;
  value: number | null;
  previousValue?: number | null;
  delta?: number | null;
  deltaPercent?: number | null;
};

export type SnapshotBreakdownItem = {
  key: string;
  label: string;
  amount?: number | null;
  count?: number | null;
  share?: number | null;
  rank?: number | null;
  notes?: string[];
};

export type SnapshotBreakdown = {
  key: string;
  label: string;
  items: SnapshotBreakdownItem[];
};

export type NotificationSnapshotSectionStatus =
  | "available"
  | "unavailable"
  | "not_implemented"
  | (string & {});

export type NotificationSnapshotSection = {
  status: NotificationSnapshotSectionStatus;
  summaryMetrics: SnapshotMetric[];
  breakdowns?: SnapshotBreakdown[];
  notes?: string[];
};

export type InsightScore = {
  relevance: number;
  novelty?: number;
  confidence: number;
  priority: number;
  total: number;
};

export type InsightEvidence = {
  sectionKey: string;
  metricKey?: string;
  breakdownKey?: string;
  breakdownItemKey?: string;
  statement: string;
  comparisonBasis?: string;
};
