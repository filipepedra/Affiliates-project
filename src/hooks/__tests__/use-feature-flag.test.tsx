import { render } from "@testing-library/react";
import { usePostHog } from "posthog-js/react";
import { FEATURE_FLAGS } from "@/lib/posthog-feature-flags";
import { useFeatureFlag } from "@/hooks/use-feature-flag";

jest.mock("posthog-js/react", () => ({
  usePostHog: jest.fn(),
}));

const mockedUsePostHog = jest.mocked(usePostHog);

function FeatureFlagProbe({ onValue }: { onValue: (value: boolean) => void }) {
  const enabled = useFeatureFlag(FEATURE_FLAGS.POSTHOG_FEATURE_FLAG);
  onValue(enabled);

  return null;
}

describe("useFeatureFlag", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns false before PostHog initializes", () => {
    mockedUsePostHog.mockReturnValue(undefined as never);
    const onValue = jest.fn();

    render(<FeatureFlagProbe onValue={onValue} />);

    expect(onValue).toHaveBeenCalledWith(false);
  });

  it("returns true when PostHog reports the flag as enabled", () => {
    mockedUsePostHog.mockReturnValue({
      isFeatureEnabled: jest.fn().mockReturnValue(true),
    } as never);
    const onValue = jest.fn();

    render(<FeatureFlagProbe onValue={onValue} />);

    expect(onValue).toHaveBeenCalledWith(true);
  });

  it("returns false when PostHog reports the flag as disabled", () => {
    mockedUsePostHog.mockReturnValue({
      isFeatureEnabled: jest.fn().mockReturnValue(false),
    } as never);
    const onValue = jest.fn();

    render(<FeatureFlagProbe onValue={onValue} />);

    expect(onValue).toHaveBeenCalledWith(false);
  });
});
