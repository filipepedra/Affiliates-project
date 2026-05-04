import { PostgresStore } from "@mastra/pg";

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required for the Mastra storage contract");
}

const uniqueSuffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const store = new PostgresStore({
  id: `storage-contract-${uniqueSuffix}`,
  connectionString: databaseUrl,
});
const threadId = `storage-contract-thread-${uniqueSuffix}`;
const resourceId = `storage-contract-resource-${uniqueSuffix}`;
const messageId = `bootstrap:${uniqueSuffix}`;

await store.init();

try {
  const memory = await store.getStore("memory");

  if (!memory) {
    throw new Error("Mastra memory store is not available");
  }

  const primaryKey = await store.db.oneOrNone(
    `
      SELECT kcu.column_name
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu
        ON tc.constraint_name = kcu.constraint_name
       AND tc.table_schema = kcu.table_schema
      WHERE tc.table_schema = current_schema()
        AND tc.table_name = 'mastra_messages'
        AND tc.constraint_type = 'PRIMARY KEY'
        AND kcu.column_name = 'id'
    `
  );

  if (primaryKey?.column_name !== "id") {
    throw new Error("mastra_messages.id is not the primary key");
  }

  const now = new Date();

  await memory.saveThread({
    thread: {
      id: threadId,
      resourceId,
      title: "Storage contract",
      metadata: {},
      createdAt: now,
      updatedAt: now,
    },
  });

  const firstMessage = {
    id: messageId,
    role: "assistant",
    threadId,
    resourceId,
    createdAt: now,
    type: "v2",
    content: {
      format: 2,
      content: "Primeira saudacao persistida.",
      parts: [{ type: "text", text: "Primeira saudacao persistida." }],
    },
  };
  const secondMessage = {
    ...firstMessage,
    content: {
      format: 2,
      content: "Segunda saudacao reconciliada.",
      parts: [{ type: "text", text: "Segunda saudacao reconciliada." }],
    },
  };

  await Promise.all([
    memory.saveMessages({ messages: [firstMessage] }),
    memory.saveMessages({ messages: [secondMessage] }),
  ]);

  const persisted = await memory.listMessages({
    threadId,
    resourceId,
    perPage: false,
  });

  if (persisted.messages.length !== 1) {
    throw new Error(
      `Expected one persisted message, got ${persisted.messages.length}`
    );
  }

  const [message] = persisted.messages;

  if (
    message.id !== messageId ||
    message.threadId !== threadId ||
    message.resourceId !== resourceId ||
    message.role !== "assistant"
  ) {
    throw new Error("Persisted message did not match the deterministic id");
  }
} finally {
  const memory = await store.getStore("memory").catch(() => null);
  await memory?.deleteThread({ threadId }).catch(() => undefined);
  await store.close();
}
