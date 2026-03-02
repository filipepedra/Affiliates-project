export {
  defaultCandidateGeneratorRegistry,
  generateInsightCandidates,
} from "./registry";
export {
  generateWeeklySummaryCandidate,
  weeklySummaryCandidateGenerator,
} from "./weekly-summary-generator";
export type {
  CandidateGenerator,
  CandidateGeneratorParams,
  CandidateGeneratorRegistry,
  CandidateGeneratorResult,
  InsightGeneratorKind,
} from "./types";
