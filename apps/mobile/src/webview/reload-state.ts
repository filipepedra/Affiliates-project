export type ReloadViewState = {
  nextReloadCount: number;
  nextIsLoading: boolean;
  nextErrorMessage: string | null;
};

export function buildReloadViewState(
  currentReloadCount: number
): ReloadViewState {
  return {
    nextReloadCount: currentReloadCount + 1,
    nextIsLoading: true,
    nextErrorMessage: null,
  };
}
