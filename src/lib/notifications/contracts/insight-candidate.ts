import type {
  InsightEvidence,
  InsightScore,
  NotificationPeriod,
} from "./shared";

export type InsightCandidateTheme =
  | "income"
  | "expenses"
  | "cashflow"
  | "cross_domain"
  | "financial_product"
  | (string & {});

export type InsightHighlightDraft = {
  id?: string;
  text: string;
};

export type InsightCtaIntent = {
  label: string;
  actionKey: string;
};

export type InsightContentBrief = {
  headlineAngle: string;
  keyFacts: string[];
  suggestedHighlights: InsightHighlightDraft[];
  ctaIntent?: InsightCtaIntent;
};

export type InsightCandidate = {
  id: string;
  notificationKind: string;
  tags: string[];
  theme: InsightCandidateTheme;
  period: NotificationPeriod;
  score: InsightScore;
  priority: number;
  confidence: number;
  reasoningSummary: string;
  evidence: InsightEvidence[];
  eligible: boolean;
  suppressionReasons?: string[];
  contentBrief: InsightContentBrief;
};
