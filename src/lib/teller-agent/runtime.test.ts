/** @jest-environment node */

import {
  buildLegacyThreadId,
  createUserThread,
  isNoPreviousMessagesError,
  isThreadExpired,
  migrateLegacyThreadMetadata,
  recallThreadMessages,
  resolveActiveThread,
  selectUserThread,
  updateThreadLastUserMessageAt,
} from "./runtime";

function makeThread(overrides: Record<string, unknown> = {}) {
  return {
    id: "thread-1",
    title: "Nova conversa",
    resourceId: "resource-1",
    createdAt: new Date("2026-04-24T10:00:00.000Z"),
    updatedAt: new Date("2026-04-24T10:00:00.000Z"),
    metadata: {},
    ...overrides,
  };
}

describe("teller-agent runtime helpers", () => {
  it.each([
    [Object.assign(new Error("anything"), { code: "NO_PREVIOUS_MESSAGES" })],
    [Object.assign(new Error("anything"), { status: 404 })],
    [new Error("No previous messages found for this thread")],
    [new Error("Thread abc not found")],
    [new Error("No thread found with id teller-agent:user_123")],
  ])("detects no-previous-messages conditions for %p", error => {
    expect(isNoPreviousMessagesError(error)).toBe(true);
  });

  it("returns false for unmatched errors", () => {
    expect(isNoPreviousMessagesError(new Error("database offline"))).toBe(
      false
    );
    expect(isNoPreviousMessagesError("no previous messages")).toBe(false);
  });

  it("returns an empty list when memory is unavailable", async () => {
    await expect(
      recallThreadMessages({
        memory: null,
        threadId: "thread-1",
        resourceId: "resource-1",
      })
    ).resolves.toEqual([]);
  });

  it("returns an empty list when recall raises a known no-history error", async () => {
    await expect(
      recallThreadMessages({
        memory: {
          recall: jest
            .fn()
            .mockRejectedValue(new Error("No previous messages found")),
        },
        threadId: "thread-1",
        resourceId: "resource-1",
      })
    ).resolves.toEqual([]);
  });

  it("rethrows unmatched recall errors", async () => {
    await expect(
      recallThreadMessages({
        memory: {
          recall: jest.fn().mockRejectedValue(new Error("connection lost")),
        },
        threadId: "thread-1",
        resourceId: "resource-1",
      })
    ).rejects.toThrow("connection lost");
  });

  it("reuses an active thread inside the 24h window", async () => {
    const activeThread = makeThread({
      metadata: {
        active: true,
        lastUserMessageAt: "2026-04-24T09:30:00.000Z",
      },
    });
    const memory = {
      getThreadById: jest.fn().mockResolvedValue(null),
      listThreads: jest.fn().mockResolvedValue({ threads: [activeThread] }),
      createThread: jest.fn(),
      updateThread: jest.fn(),
    };

    await expect(
      resolveActiveThread({
        memory,
        userId: "user-1",
        resourceId: "resource-1",
        entrypoint: "drawer",
        now: new Date("2026-04-24T12:00:00.000Z"),
      })
    ).resolves.toEqual({ thread: activeThread, created: false });
    expect(memory.createThread).not.toHaveBeenCalled();
  });

  it("creates a new active thread when no active thread exists", async () => {
    const createdThread = makeThread({ id: "thread-new" });
    const memory = {
      getThreadById: jest.fn().mockResolvedValue(null),
      listThreads: jest.fn().mockResolvedValue({ threads: [] }),
      createThread: jest.fn().mockResolvedValue(createdThread),
      updateThread: jest.fn(),
    };

    const result = await resolveActiveThread({
      memory,
      userId: "user-1",
      resourceId: "resource-1",
      entrypoint: "drawer",
      now: new Date("2026-04-24T12:00:00.000Z"),
    });

    expect(result).toEqual({ thread: createdThread, created: true });
    const createThreadArgs = memory.createThread.mock.calls[0]?.[0];
    expect(createThreadArgs).toEqual(
      expect.objectContaining({
        resourceId: "resource-1",
        metadata: expect.objectContaining({
          active: true,
          origin: "drawer",
        }),
      })
    );
    expect(createThreadArgs).not.toHaveProperty("title");
  });

  it("creates a new active thread when historical threads have no active marker", async () => {
    const historicalThread = makeThread({
      id: "thread-old",
      metadata: { selectedAt: "2026-04-24T09:00:00.000Z" },
    });
    const createdThread = makeThread({ id: "thread-new" });
    const memory = {
      getThreadById: jest.fn().mockResolvedValue(null),
      listThreads: jest.fn().mockResolvedValue({ threads: [historicalThread] }),
      createThread: jest.fn().mockResolvedValue(createdThread),
      updateThread: jest.fn(),
    };

    const result = await resolveActiveThread({
      memory,
      userId: "user-1",
      resourceId: "resource-1",
      entrypoint: "drawer",
      now: new Date("2026-04-24T12:00:00.000Z"),
    });

    expect(result).toEqual({ thread: createdThread, created: true });
    expect(memory.createThread).toHaveBeenCalled();
  });

  it("creates a new thread when the active thread is stale", async () => {
    const staleThread = makeThread({
      metadata: {
        active: true,
        lastUserMessageAt: "2026-04-22T09:00:00.000Z",
      },
    });
    const createdThread = makeThread({ id: "thread-new" });
    const memory = {
      getThreadById: jest.fn().mockResolvedValue(null),
      listThreads: jest
        .fn()
        .mockResolvedValueOnce({ threads: [staleThread] })
        .mockResolvedValueOnce({ threads: [staleThread] }),
      createThread: jest.fn().mockResolvedValue(createdThread),
      updateThread: jest.fn().mockResolvedValue(staleThread),
    };

    const result = await resolveActiveThread({
      memory,
      userId: "user-1",
      resourceId: "resource-1",
      entrypoint: "drawer",
      now: new Date("2026-04-24T12:00:00.000Z"),
    });

    expect(result).toEqual({ thread: createdThread, created: true });
    expect(memory.updateThread).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "thread-1",
        metadata: expect.objectContaining({ active: false }),
      })
    );
  });

  it("deactivates the previous active thread when creating a manual thread", async () => {
    const activeThread = makeThread({
      id: "thread-active",
      metadata: { active: true },
    });
    const inactiveThread = makeThread({
      id: "thread-inactive",
      metadata: { active: false },
    });
    const createdThread = makeThread({ id: "thread-new" });
    const memory = {
      listThreads: jest
        .fn()
        .mockResolvedValue({ threads: [activeThread, inactiveThread] }),
      createThread: jest.fn().mockResolvedValue(createdThread),
      updateThread: jest.fn().mockResolvedValue(activeThread),
    };

    await createUserThread({
      memory,
      userId: "user-1",
      resourceId: "resource-1",
      origin: "manual",
      now: new Date("2026-04-24T12:00:00.000Z"),
    });

    expect(memory.updateThread).toHaveBeenCalledTimes(1);
    expect(memory.updateThread).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "thread-active",
        metadata: expect.objectContaining({ active: false }),
      })
    );
  });

  it("selects one thread and deactivates the previous active thread", async () => {
    const selectedThread = makeThread({
      id: "thread-selected",
      metadata: { active: false },
    });
    const previousActiveThread = makeThread({
      id: "thread-previous",
      metadata: { active: true },
    });
    const unchangedThread = makeThread({
      id: "thread-unchanged",
      metadata: { active: false },
    });
    const updatedSelectedThread = {
      ...selectedThread,
      metadata: {
        active: true,
        selectedAt: "2026-04-24T12:00:00.000Z",
      },
    };
    const memory = {
      listThreads: jest.fn().mockResolvedValue({
        threads: [selectedThread, previousActiveThread, unchangedThread],
      }),
      updateThread: jest
        .fn()
        .mockImplementation(({ id, metadata }) =>
          Promise.resolve({ ...makeThread({ id }), metadata })
        ),
    };

    const result = await selectUserThread({
      memory,
      userId: "user-1",
      resourceId: "resource-1",
      thread: selectedThread,
      now: new Date("2026-04-24T12:00:00.000Z"),
    });

    expect(result).toEqual(updatedSelectedThread);
    expect(memory.updateThread).toHaveBeenCalledTimes(2);
    expect(memory.updateThread).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "thread-selected",
        metadata: expect.objectContaining({
          active: true,
          selectedAt: "2026-04-24T12:00:00.000Z",
        }),
      })
    );
    expect(memory.updateThread).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "thread-previous",
        metadata: expect.objectContaining({ active: false }),
      })
    );
  });

  it("expires threads exactly at the 24h boundary", () => {
    const thread = makeThread({
      metadata: { lastUserMessageAt: "2026-04-23T12:00:00.000Z" },
    });

    expect(isThreadExpired(thread, new Date("2026-04-24T11:59:59.999Z"))).toBe(
      false
    );
    expect(isThreadExpired(thread, new Date("2026-04-24T12:00:00.000Z"))).toBe(
      true
    );
  });

  it("does not update lastUserMessageAt unless the chat route records a user message", async () => {
    const thread = makeThread();
    const memory = {
      getThreadById: jest.fn().mockResolvedValue(thread),
      updateThread: jest.fn().mockResolvedValue(thread),
    };

    await updateThreadLastUserMessageAt({
      memory,
      threadId: "thread-1",
      resourceId: "resource-1",
      at: new Date("2026-04-24T12:00:00.000Z"),
    });

    expect(memory.updateThread).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({
          lastUserMessageAt: "2026-04-24T12:00:00.000Z",
        }),
      })
    );
  });

  it("keeps untitled threads untitled when only metadata changes", async () => {
    const thread = makeThread({ title: undefined });
    const memory = {
      getThreadById: jest.fn().mockResolvedValue(thread),
      updateThread: jest.fn().mockResolvedValue(thread),
    };

    await updateThreadLastUserMessageAt({
      memory,
      threadId: "thread-1",
      resourceId: "resource-1",
      at: new Date("2026-04-24T12:00:00.000Z"),
    });

    expect(memory.updateThread).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "",
        metadata: expect.objectContaining({
          lastUserMessageAt: "2026-04-24T12:00:00.000Z",
        }),
      })
    );
  });

  it("does not stamp lastUserMessageAt for a missing or foreign thread", async () => {
    const memory = {
      getThreadById: jest.fn().mockResolvedValue(null),
      updateThread: jest.fn(),
    };

    await expect(
      updateThreadLastUserMessageAt({
        memory,
        threadId: "foreign-thread",
        resourceId: "resource-1",
        at: new Date("2026-04-24T12:00:00.000Z"),
      })
    ).resolves.toBeNull();

    expect(memory.updateThread).not.toHaveBeenCalled();
  });

  it("migrates the fixed legacy thread into historical metadata", async () => {
    const legacyThread = makeThread({
      id: buildLegacyThreadId("user-1"),
      title: "Teller Agent",
    });
    const memory = {
      getThreadById: jest.fn().mockResolvedValue(legacyThread),
      updateThread: jest.fn().mockResolvedValue({
        ...legacyThread,
        metadata: { origin: "legacy", legacyMigrated: true },
      }),
    };

    await migrateLegacyThreadMetadata({
      memory,
      userId: "user-1",
      resourceId: "resource-1",
    });

    expect(memory.updateThread).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "teller-agent:user-1",
        title: "Teller Agent",
        metadata: expect.objectContaining({
          origin: "legacy",
          legacyMigrated: true,
        }),
      })
    );
  });
});
