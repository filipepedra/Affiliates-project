import { clerkPhoneSource } from "@/lib/notifications/adapters/clerk/clerk-phone-source";
import { hashNotificationRef } from "@/lib/notifications/observability";
import { clerkClient } from "@clerk/nextjs/server";
import * as Sentry from "@sentry/nextjs";

jest.mock("@clerk/nextjs/server", () => ({
  clerkClient: {
    users: {
      getUser: jest.fn(),
    },
  },
}));

jest.mock("@sentry/nextjs", () => ({
  captureException: jest.fn(),
}));

describe("clerk-phone-source", () => {
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it("returns empty candidates without calling Clerk when clerkUserId is null", async () => {
    const result = await clerkPhoneSource.getPhoneCandidates({
      clerkUserId: null,
    });

    expect(result).toEqual({ status: "success", candidates: [] });
    expect(clerkClient.users.getUser).not.toHaveBeenCalled();
  });

  it("reads publicMetadata.whatsappPhone first", async () => {
    (clerkClient.users.getUser as jest.Mock).mockResolvedValue({
      publicMetadata: {
        whatsappPhone: "+5511911111111",
        phone: "+5511922222222",
      },
      primaryPhoneNumber: { phoneNumber: "+5511933333333" },
    });

    const result = await clerkPhoneSource.getPhoneCandidates({
      clerkUserId: "clerk_1",
    });

    expect(result.status).toBe("success");
    expect(result.candidates[0]).toEqual({
      rawPhone: "+5511911111111",
      source: "public_metadata_whatsapp_phone",
    });
  });

  it("falls back to primaryPhoneNumber when metadata is empty", async () => {
    (clerkClient.users.getUser as jest.Mock).mockResolvedValue({
      publicMetadata: {},
      unsafeMetadata: {},
      primaryPhoneNumber: { phoneNumber: "+5511933333333" },
      phoneNumbers: [{ phoneNumber: "+5511944444444" }],
    });

    const result = await clerkPhoneSource.getPhoneCandidates({
      clerkUserId: "clerk_2",
    });

    expect(result.status).toBe("success");
    expect(result.candidates[0]).toEqual({
      rawPhone: "+5511933333333",
      source: "primary_phone_number",
    });
  });

  it("ignores unsafeMetadata phones when public metadata is empty", async () => {
    (clerkClient.users.getUser as jest.Mock).mockResolvedValue({
      publicMetadata: {},
      unsafeMetadata: {
        whatsappPhone: "+5511977776666",
        phone: "+5511966665555",
      },
      primaryPhoneNumber: null,
      phoneNumbers: [],
      externalAccounts: [],
    });

    const result = await clerkPhoneSource.getPhoneCandidates({
      clerkUserId: "clerk_unsafe",
    });

    expect(result.status).toBe("success");
    expect(result.candidates).toEqual([]);
  });

  it("returns an empty list when user has no phone data", async () => {
    (clerkClient.users.getUser as jest.Mock).mockResolvedValue({
      publicMetadata: {},
      unsafeMetadata: {},
      primaryPhoneNumber: null,
      phoneNumbers: [],
    });

    const result = await clerkPhoneSource.getPhoneCandidates({
      clerkUserId: "clerk_3",
    });

    expect(result).toEqual({ status: "success", candidates: [] });
  });

  it("includes all non-empty phoneNumbers candidates", async () => {
    (clerkClient.users.getUser as jest.Mock).mockResolvedValue({
      publicMetadata: {},
      unsafeMetadata: {},
      primaryPhoneNumber: null,
      phoneNumbers: [
        { phoneNumber: "+5511911111111" },
        { phoneNumber: "" },
        { phoneNumber: "+5511922222222" },
      ],
    });

    const result = await clerkPhoneSource.getPhoneCandidates({
      clerkUserId: "clerk_5",
    });

    expect(result).toEqual({
      status: "success",
      candidates: [
        { rawPhone: "+5511911111111", source: "phone_numbers" },
        { rawPhone: "+5511922222222", source: "phone_numbers" },
      ],
    });
  });

  it("includes phone candidates from external accounts", async () => {
    (clerkClient.users.getUser as jest.Mock).mockResolvedValue({
      publicMetadata: {},
      unsafeMetadata: {},
      primaryPhoneNumber: null,
      phoneNumbers: [],
      externalAccounts: [
        {
          phoneNumber: "+5511955554444",
          publicMetadata: {
            whatsappPhone: "+5511944443333",
            phone: "+5511933332222",
          },
        },
      ],
    });

    const result = await clerkPhoneSource.getPhoneCandidates({
      clerkUserId: "clerk_external",
    });

    expect(result.status).toBe("success");
    expect(result.candidates).toEqual([
      {
        rawPhone: "+5511955554444",
        source: "external_account_phone_number",
      },
      {
        rawPhone: "+5511944443333",
        source: "external_account_public_metadata_whatsapp_phone",
      },
      {
        rawPhone: "+5511933332222",
        source: "external_account_public_metadata_phone",
      },
    ]);
  });

  it("ignores external account publicMetadata when it is an array", async () => {
    (clerkClient.users.getUser as jest.Mock).mockResolvedValue({
      publicMetadata: {},
      unsafeMetadata: {},
      primaryPhoneNumber: null,
      phoneNumbers: [],
      externalAccounts: [
        {
          phoneNumber: "+5511955554444",
          publicMetadata: ["+5511944443333", "+5511933332222"],
        },
      ],
    });

    const result = await clerkPhoneSource.getPhoneCandidates({
      clerkUserId: "clerk_external_array",
    });

    expect(result.status).toBe("success");
    expect(result.candidates).toEqual([
      {
        rawPhone: "+5511955554444",
        source: "external_account_phone_number",
      },
    ]);
  });

  it("returns controlled error result and captures Sentry on Clerk SDK failure", async () => {
    (clerkClient.users.getUser as jest.Mock).mockRejectedValue(
      new Error("Clerk timeout")
    );

    const result = await clerkPhoneSource.getPhoneCandidates({
      clerkUserId: "clerk_4",
    });

    expect(result).toEqual({ status: "error", candidates: [] });
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    expect(Sentry.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        extra: expect.objectContaining({
          clerkUserRef: expect.any(String),
        }),
      })
    );
    expect(
      (Sentry.captureException as jest.Mock).mock.calls[0][1]?.extra
        ?.clerkUserRef
    ).toBe(hashNotificationRef("clerk_4"));
    expect(warnSpy).toHaveBeenCalledWith("CLERK_READ_FAILED_FALLBACK_USED", {
      clerkUserRef: hashNotificationRef("clerk_4"),
    });
    expect(
      (warnSpy.mock.calls[0]?.[1] as Record<string, unknown>) ?? {}
    ).not.toHaveProperty("userId");
    expect(
      (warnSpy.mock.calls[0]?.[1] as Record<string, unknown>) ?? {}
    ).not.toHaveProperty("clerkUserId");
  });
});
