import { buildReloadViewState } from "../reload-state";

describe("buildReloadViewState", () => {
  it("increments reload counter and clears error state", () => {
    expect(buildReloadViewState(2)).toEqual({
      nextReloadCount: 3,
      nextErrorMessage: null,
    });
  });
});
