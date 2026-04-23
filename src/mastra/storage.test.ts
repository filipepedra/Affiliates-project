/** @jest-environment node */

const ORIGINAL_ENV = process.env;

type GlobalThisWithMastraStorage = typeof globalThis & {
  mastraStorage?: unknown;
};

describe("src/mastra/storage", () => {
  beforeEach(() => {
    jest.resetModules();
    jest.restoreAllMocks();

    process.env = { ...ORIGINAL_ENV };
    delete process.env.DATABASE_URL;
    process.env = { ...process.env, NODE_ENV: "test" };
    delete (globalThis as GlobalThisWithMastraStorage).mastraStorage;

    jest.doMock("server-only", () => ({}));
    jest.spyOn(console, "info").mockImplementation(() => undefined);
    jest.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterAll(() => {
    process.env = ORIGINAL_ENV;
    delete (globalThis as GlobalThisWithMastraStorage).mastraStorage;
  });

  it("throws a clear error when DATABASE_URL is missing", () => {
    const PostgresStore = jest.fn();

    jest.doMock("@mastra/pg", () => ({
      PostgresStore,
    }));

    const { getMastraStorage, MISSING_DATABASE_URL_ERROR } =
      require("./storage") as typeof import("./storage");

    expect(() => getMastraStorage()).toThrow(MISSING_DATABASE_URL_ERROR);
    expect(PostgresStore).not.toHaveBeenCalled();
  });

  it("creates PostgresStore with the existing DATABASE_URL", () => {
    process.env.DATABASE_URL =
      "postgresql://postgres:postgres@localhost:5432/teller";

    const mockedStore = { kind: "postgres-store" };
    const PostgresStore = jest.fn().mockImplementation(() => mockedStore);

    jest.doMock("@mastra/pg", () => ({
      PostgresStore,
    }));

    const { getMastraStorage } =
      require("./storage") as typeof import("./storage");
    const storage = getMastraStorage();

    expect(storage).toBe(mockedStore);
    expect(PostgresStore).toHaveBeenCalledWith({
      id: "mastra-storage",
      connectionString: process.env.DATABASE_URL,
    });
  });

  it("reuses the singleton store across reloads in every environment", () => {
    process.env = {
      ...process.env,
      DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/teller",
      NODE_ENV: "production",
    };

    const firstStore = { instance: "first" };
    const secondStore = { instance: "second" };
    const PostgresStore = jest
      .fn()
      .mockImplementationOnce(() => firstStore)
      .mockImplementationOnce(() => secondStore);

    jest.doMock("@mastra/pg", () => ({
      PostgresStore,
    }));

    let firstLoadedStore: unknown;
    jest.isolateModules(() => {
      const { getMastraStorage } =
        require("./storage") as typeof import("./storage");
      firstLoadedStore = getMastraStorage();
    });

    jest.resetModules();
    jest.doMock("@mastra/pg", () => ({
      PostgresStore,
    }));

    let secondLoadedStore: unknown;
    jest.isolateModules(() => {
      const { getMastraStorage } =
        require("./storage") as typeof import("./storage");
      secondLoadedStore = getMastraStorage();
    });

    expect(firstLoadedStore).toBe(firstStore);
    expect(secondLoadedStore).toBe(firstStore);
    expect(PostgresStore).toHaveBeenCalledTimes(1);
  });
});
