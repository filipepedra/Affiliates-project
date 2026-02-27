import type {
  InsightCandidate,
  NotificationRunInput,
  NotificationSnapshot,
} from "../contracts";
import type {
  CandidateGeneratorRegistry,
  CandidateGeneratorResult,
} from "./types";
import { weeklySummaryCandidateGenerator } from "./weekly-summary-generator";

export const defaultCandidateGeneratorRegistry: CandidateGeneratorRegistry = [
  weeklySummaryCandidateGenerator,
];

type GenerateInsightCandidatesInput = {
  input: NotificationRunInput;
  snapshot: NotificationSnapshot;
  registry?: CandidateGeneratorRegistry;
};

function toCandidateArray(
  result: CandidateGeneratorResult
): InsightCandidate[] {
  if (!result) {
    return [];
  }

  return Array.isArray(result) ? result : [result];
}

export async function generateInsightCandidates({
  input,
  snapshot,
  registry = defaultCandidateGeneratorRegistry,
}: GenerateInsightCandidatesInput): Promise<InsightCandidate[]> {
  const candidates: InsightCandidate[] = [];

  for (const generator of registry) {
    const output = await generator.generate({ input, snapshot });
    const normalized = toCandidateArray(output);

    for (const candidate of normalized) {
      candidates.push(candidate);
    }
  }

  return candidates;
}
