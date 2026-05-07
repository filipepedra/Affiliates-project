import { buildReloadViewState } from "../reload-state";

describe("buildReloadViewState", () => {
  it("increments reload counter and clears visual error/loading state", () => {
    expect(buildReloadViewState(2)).toEqual({
      nextReloadCount: 3,
      nextIsLoading: true,
      nextErrorMessage: null,
    });
  });
});
