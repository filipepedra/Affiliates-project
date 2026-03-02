import type {
  InsightCandidate,
  NotificationRunInput,
  NotificationSnapshot,
} from "../contracts";

export type InsightGeneratorKind =
  | "weekly_summary"
  | "monthly_summary"
  | "progress_update"
  | "validation_alert"
  | "projection"
  | "pattern"
  | "quick_win"
  | "automation_reminder"
  | "comparison"
  | (string & {});

export type CandidateGeneratorParams = {
  input: NotificationRunInput;
  snapshot: NotificationSnapshot;
};

export type CandidateGeneratorResult =
  | InsightCandidate
  | InsightCandidate[]
  | null;

export type CandidateGenerator = {
  kind: InsightGeneratorKind;
  generate(
    params: CandidateGeneratorParams
  ): CandidateGeneratorResult | Promise<CandidateGeneratorResult>;
};

export type CandidateGeneratorRegistry = readonly CandidateGenerator[];
