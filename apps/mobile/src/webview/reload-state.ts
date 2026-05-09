export type ReloadViewState = {
  nextReloadCount: number;
  nextErrorMessage: string | null;
};

export function buildReloadViewState(
  currentReloadCount: number
): ReloadViewState {
  return {
    nextReloadCount: currentReloadCount + 1,
    nextErrorMessage: null,
  };
}
