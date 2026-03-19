import { resolveUserPhone } from "./resolve-user-phone";
import { hashNotificationRef } from "../observability";
import type {
  NormalizePhoneResult,
  ResolveUserPhoneDeps,
  ResolveUserPhoneInput,
} from "./types";

function createInput(
  overrides?: Partial<ResolveUserPhoneInput>
): ResolveUserPhoneInput {
  return {
    userId: "user_123",
    clerkUserId: "clerk_123",
    fallbackUserPhone: null,
    whatsappOptIn: null,
    ...overrides,
  };
}

function createDeps(params?: {
  clerkResult?: Awaited<
    ReturnType<ResolveUserPhoneDeps["clerkPhoneSource"]["getPhoneCandidates"]>
  >;
  normalize?: (raw: string | null) => NormalizePhoneResult;
}): ResolveUserPhoneDeps {
  return {
    clerkPhoneSource: {
      getPhoneCandidates: jest
        .fn()
        .mockResolvedValue(
          params?.clerkResult ?? { status: "success", candidates: [] }
        ),
    },
    normalizePhone:
      params?.normalize ??
      (raw => {
        if (!raw) {
          return { status: "empty" };
        }

        if (raw === "clerk-valid") {
          return { status: "normalized", phoneE164: "+5511999999999" };
        }

        if (raw === "fallback-valid") {
          return { status: "normalized", phoneE164: "+5511888888888" };
        }

        return { status: "invalid" };
      }),
  };
}

describe("resolve-user-phone", () => {
  let infoSpy: jest.SpyInstance;

  beforeEach(() => {
    infoSpy = jest.spyOn(console, "info").mockImplementation(() => undefined);
  });

  afterEach(() => {
    infoSpy.mockRestore();
  });

  it("resolves from Clerk when candidate is valid", async () => {
    const result = await resolveUserPhone(
      createInput({ fallbackUserPhone: "fallback-valid", whatsappOptIn: true }),
      createDeps({
        clerkResult: {
          status: "success",
          candidates: [
            {
              rawPhone: "clerk-valid",
              source: "public_metadata_whatsapp_phone",
            },
          ],
        },
      })
    );

    expect(result.status).toBe("resolved");
    expect(result.source).toBe("clerk");
    expect(result.phoneE164).toBe("+5511999999999");
    expect(result.reasons).toContain("PHONE_RESOLVED_FROM_CLERK");
    expect(result.reasons).toContain("CLERK_PHONE_PRESENT");
    expect(result.reasons).toContain("WHATSAPP_OPT_IN_PRESENT");
  });

  it("resolves with user_input when Clerk is invalid and fallback is valid", async () => {
    const result = await resolveUserPhone(
      createInput({ fallbackUserPhone: "fallback-valid" }),
      createDeps({
        clerkResult: {
          status: "success",
          candidates: [
            { rawPhone: "clerk-invalid", source: "public_metadata_phone" },
          ],
        },
      })
    );

    expect(result.status).toBe("resolved");
    expect(result.source).toBe("user_input");
    expect(result.phoneE164).toBe("+5511888888888");
    expect(result.reasons).toContain("CLERK_PHONE_INVALID");
    expect(result.reasons).toContain("PHONE_RESOLVED_FROM_USER_INPUT");
  });

  it("resolves from Clerk when first candidate is invalid but a later candidate is valid", async () => {
    const result = await resolveUserPhone(
      createInput({ fallbackUserPhone: "fallback-valid" }),
      createDeps({
        clerkResult: {
          status: "success",
          candidates: [
            { rawPhone: "clerk-invalid", source: "public_metadata_phone" },
            { rawPhone: "clerk-valid", source: "phone_numbers" },
          ],
        },
      })
    );

    expect(result.status).toBe("resolved");
    expect(result.source).toBe("clerk");
    expect(result.phoneE164).toBe("+5511999999999");
    expect(result.reasons).toContain("PHONE_RESOLVED_FROM_CLERK");
    expect(result.reasons).not.toContain("CLERK_PHONE_INVALID");
  });

  it("resolves with fallback when Clerk has no candidate", async () => {
    const result = await resolveUserPhone(
      createInput({ fallbackUserPhone: "fallback-valid" }),
      createDeps({
        clerkResult: { status: "success", candidates: [] },
      })
    );

    expect(result.status).toBe("resolved");
    expect(result.source).toBe("user_input");
    expect(result.reasons).toContain("CLERK_PHONE_MISSING");
    expect(result.reasons).toContain("USER_PHONE_PRESENT");
  });

  it("returns invalid when Clerk and fallback are both invalid", async () => {
    const result = await resolveUserPhone(
      createInput({ fallbackUserPhone: "fallback-invalid" }),
      createDeps({
        clerkResult: {
          status: "success",
          candidates: [
            {
              rawPhone: "clerk-invalid",
              source: "public_metadata_whatsapp_phone",
            },
          ],
        },
      })
    );

    expect(result.status).toBe("invalid");
    expect(result.source).toBe("none");
    expect(result.phoneE164).toBeNull();
    expect(result.reasons).toContain("CLERK_PHONE_INVALID");
    expect(result.reasons).toContain("USER_PHONE_INVALID");
    expect(result.reasons).toContain("PHONE_UNRESOLVED");
  });

  it("returns unresolved when no Clerk and no fallback candidates exist", async () => {
    const result = await resolveUserPhone(
      createInput({ clerkUserId: null, fallbackUserPhone: null }),
      createDeps({
        clerkResult: {
          status: "success",
          candidates: [],
        },
      })
    );

    expect(result.status).toBe("unresolved");
    expect(result.source).toBe("none");
    expect(result.phoneE164).toBeNull();
    expect(result.reasons).toContain("CLERK_PHONE_MISSING");
    expect(result.reasons).toContain("USER_PHONE_MISSING");
  });

  it("keeps resolved status and marks opted_out when opt-in is false", async () => {
    const result = await resolveUserPhone(
      createInput({
        fallbackUserPhone: "fallback-valid",
        whatsappOptIn: false,
      }),
      createDeps({ clerkResult: { status: "success", candidates: [] } })
    );

    expect(result.status).toBe("resolved");
    expect(result.consentState).toBe("opted_out");
    expect(result.reasons).toContain("WHATSAPP_OPT_IN_MISSING");
  });

  it("adds opted-in signal when opt-in is true", async () => {
    const result = await resolveUserPhone(
      createInput({ fallbackUserPhone: "fallback-valid", whatsappOptIn: true }),
      createDeps({ clerkResult: { status: "success", candidates: [] } })
    );

    expect(result.status).toBe("resolved");
    expect(result.consentState).toBe("opted_in");
    expect(result.reasons).toContain("WHATSAPP_OPT_IN_PRESENT");
  });

  it("uses fallback after Clerk adapter failure and becomes unresolved when no fallback exists", async () => {
    const withFallback = await resolveUserPhone(
      createInput({ fallbackUserPhone: "fallback-valid" }),
      createDeps({ clerkResult: { status: "error", candidates: [] } })
    );

    expect(withFallback.status).toBe("resolved");
    expect(withFallback.source).toBe("user_input");

    const withoutFallback = await resolveUserPhone(
      createInput({ fallbackUserPhone: null }),
      createDeps({ clerkResult: { status: "error", candidates: [] } })
    );

    expect(withoutFallback.status).toBe("unresolved");
    expect(withoutFallback.source).toBe("none");
    expect(withoutFallback.reasons).toContain("PHONE_UNRESOLVED");
  });

  it("logs only userRef in telemetry context", async () => {
    await resolveUserPhone(
      createInput({ fallbackUserPhone: "fallback-valid" }),
      createDeps({ clerkResult: { status: "success", candidates: [] } })
    );

    expect(infoSpy).toHaveBeenCalledWith(
      "PHONE_RESOLUTION_RESULT",
      expect.objectContaining({
        userRef: hashNotificationRef("user_123"),
      })
    );

    const lastLogContext = infoSpy.mock.calls.at(-1)?.[1] as
      | Record<string, unknown>
      | undefined;
    expect(lastLogContext).toBeDefined();
    expect(lastLogContext).not.toHaveProperty("userId");
  });
});
