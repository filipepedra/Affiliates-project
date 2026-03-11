/** @jest-environment node */

import { GET } from "./route";
import { prisma } from "@/lib/prisma";
import { auth, clerkClient } from "@clerk/nextjs/server";
import { describeIfDb } from "@/test/db-test-helpers";

jest.mock("@clerk/nextjs/server", () => ({
  auth: jest.fn(),
  clerkClient: {
    users: {
      getUser: jest.fn(),
    },
  },
}));

const DAY_MS = 24 * 60 * 60 * 1000;
const IMAGE_URL_SYNC_TTL_DAYS = 7;
const SYNC_TTL_MS = IMAGE_URL_SYNC_TTL_DAYS * DAY_MS;
const FRESH_SYNC_OFFSET_MS = 2 * DAY_MS; // Within 7-day TTL.
const STALE_SYNC_OFFSET_MS = SYNC_TTL_MS + 3 * DAY_MS; // Beyond 7-day TTL.
const FIXED_NOW = new Date("2026-02-05T12:00:00Z");
const TEST_WORKER_ID = process.env.JEST_WORKER_ID ?? "0";

const createdUserIds: string[] = [];

async function createUser(overrides?: {
  imageUrl?: string | null;
  imageUrlSyncedAt?: Date | null;
}) {
  const sequence = createdUserIds.length + 1;
  const suffix = `${TEST_WORKER_ID}_${sequence}`;
  const cpfSuffix = sequence.toString().padStart(2, "0");

  const user = await prisma.user.create({
    data: {
      clerkId: `clerk_test_${suffix}`,
      email: `user-test-${suffix}@example.com`,
      cpf: `000.000.000-${cpfSuffix}`,
      name: "Test User",
      imageUrl: overrides?.imageUrl ?? null,
      imageUrlSyncedAt: overrides?.imageUrlSyncedAt ?? null,
    },
  });

  createdUserIds.push(user.id);
  return user;
}

describeIfDb("GET /api/users imageUrl sync", () => {
  let nowSpy: jest.SpyInstance<number, []>;

  beforeEach(() => {
    nowSpy = jest.spyOn(Date, "now").mockReturnValue(FIXED_NOW.getTime());
  });

  afterEach(async () => {
    nowSpy.mockRestore();
    jest.clearAllMocks();

    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
      createdUserIds.length = 0;
    }
  });

  it("returns user without syncing when imageUrl is fresh", async () => {
    const user = await createUser({
      imageUrl: "https://example.com/avatar.png",
      imageUrlSyncedAt: new Date(FIXED_NOW.getTime() - FRESH_SYNC_OFFSET_MS),
    });

    (auth as jest.Mock).mockResolvedValue({ userId: user.clerkId });

    const response = await GET();
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.imageUrl).toBe("https://example.com/avatar.png");
    expect(clerkClient.users.getUser).not.toHaveBeenCalled();
  });

  it("syncs when imageUrl is null", async () => {
    const user = await createUser();

    (auth as jest.Mock).mockResolvedValue({ userId: user.clerkId });
    (clerkClient.users.getUser as jest.Mock).mockResolvedValue({
      imageUrl: "https://example.com/new.png",
    });

    const response = await GET();
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.imageUrl).toBe("https://example.com/new.png");
    expect(clerkClient.users.getUser).toHaveBeenCalledTimes(1);

    const updatedUser = await prisma.user.findUnique({
      where: { id: user.id },
    });
    expect(updatedUser?.imageUrl).toBe("https://example.com/new.png");
    expect(updatedUser?.imageUrlSyncedAt).toBeInstanceOf(Date);
  });

  it("syncs when imageUrl is stale", async () => {
    const user = await createUser({
      imageUrl: "https://example.com/old.png",
      imageUrlSyncedAt: new Date(FIXED_NOW.getTime() - STALE_SYNC_OFFSET_MS),
    });

    (auth as jest.Mock).mockResolvedValue({ userId: user.clerkId });
    (clerkClient.users.getUser as jest.Mock).mockResolvedValue({
      imageUrl: "https://example.com/new.png",
    });

    const response = await GET();
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.imageUrl).toBe("https://example.com/new.png");

    const updatedUser = await prisma.user.findUnique({
      where: { id: user.id },
    });
    expect(updatedUser?.imageUrl).toBe("https://example.com/new.png");
    expect(updatedUser?.imageUrlSyncedAt).toBeInstanceOf(Date);
  });

  it("does not sync when imageUrl is null but sync timestamp is fresh", async () => {
    const user = await createUser({
      imageUrl: null,
      imageUrlSyncedAt: new Date(FIXED_NOW.getTime() - FRESH_SYNC_OFFSET_MS),
    });

    (auth as jest.Mock).mockResolvedValue({ userId: user.clerkId });

    const response = await GET();
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.imageUrl).toBeNull();
    expect(clerkClient.users.getUser).not.toHaveBeenCalled();
  });

  it("stores null when Clerk returns non-https imageUrl", async () => {
    const user = await createUser();

    (auth as jest.Mock).mockResolvedValue({ userId: user.clerkId });
    (clerkClient.users.getUser as jest.Mock).mockResolvedValue({
      imageUrl: "http://example.com/avatar.png",
    });

    const response = await GET();
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.imageUrl).toBeNull();

    const updatedUser = await prisma.user.findUnique({
      where: { id: user.id },
    });
    expect(updatedUser?.imageUrl).toBeNull();
    expect(updatedUser?.imageUrlSyncedAt).toBeInstanceOf(Date);
  });

  it("fails open when Clerk throws", async () => {
    const user = await createUser({
      imageUrl: "https://example.com/current.png",
      imageUrlSyncedAt: null,
    });

    (auth as jest.Mock).mockResolvedValue({ userId: user.clerkId });
    (clerkClient.users.getUser as jest.Mock).mockRejectedValue(
      new Error("Clerk error")
    );

    const response = await GET();
    if (!response) throw new Error("No response from GET");
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.imageUrl).toBe("https://example.com/current.png");

    const updatedUser = await prisma.user.findUnique({
      where: { id: user.id },
    });
    expect(updatedUser?.imageUrl).toBe("https://example.com/current.png");
    expect(updatedUser?.imageUrlSyncedAt).toBeNull();
  });
});
