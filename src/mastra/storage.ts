import "server-only";

import { PostgresStore } from "@mastra/pg";

const MASTRA_STORAGE_ID = "mastra-storage";

export const MISSING_DATABASE_URL_ERROR =
  "DATABASE_URL is required for Teller Agent Mastra storage.";

type GlobalThisWithMastraStorage = typeof globalThis & {
  mastraStorage: PostgresStore | undefined;
};

declare global {
  // eslint-disable-next-line no-var
  var mastraStorage: PostgresStore | undefined;
}

function getDatabaseUrl() {
  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    console.error("[mastra][storage] missing DATABASE_URL for PostgresStore");
    throw new Error(MISSING_DATABASE_URL_ERROR);
  }

  return databaseUrl;
}

function createMastraStorage() {
  try {
    console.info("[mastra][storage] initializing PostgresStore");

    return new PostgresStore({
      id: MASTRA_STORAGE_ID,
      connectionString: getDatabaseUrl(),
    });
  } catch (error) {
    console.error("[mastra][storage] failed to initialize PostgresStore", {
      error: error instanceof Error ? error.message : "unknown_error",
    });
    throw error;
  }
}

export function getMastraStorage() {
  if (process.env.NODE_ENV === "production") {
    return createMastraStorage();
  }

  const globalWithMastraStorage = globalThis as GlobalThisWithMastraStorage;

  if (!globalWithMastraStorage.mastraStorage) {
    globalWithMastraStorage.mastraStorage = createMastraStorage();
  }

  return globalWithMastraStorage.mastraStorage;
}
