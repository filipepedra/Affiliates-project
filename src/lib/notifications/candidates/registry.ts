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
  const results = await Promise.allSettled(
    registry.map(generator => generator.generate({ input, snapshot }))
  );

  return results.flatMap((result, index) => {
    if (result.status === "fulfilled") {
      return toCandidateArray(result.value);
    }

    console.error(
      `[generateInsightCandidates] generator "${registry[index]?.kind ?? "unknown"}" failed`,
      result.reason
    );

    return [];
  });
}
