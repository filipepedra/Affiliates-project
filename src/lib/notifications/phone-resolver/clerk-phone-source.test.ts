import { clerkPhoneSource } from "@/lib/notifications/adapters/clerk/clerk-phone-source";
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
  beforeEach(() => {
    jest.clearAllMocks();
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

  it("returns controlled error result and captures Sentry on Clerk SDK failure", async () => {
    (clerkClient.users.getUser as jest.Mock).mockRejectedValue(
      new Error("Clerk timeout")
    );

    const result = await clerkPhoneSource.getPhoneCandidates({
      clerkUserId: "clerk_4",
    });

    expect(result).toEqual({ status: "error", candidates: [] });
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });
});
