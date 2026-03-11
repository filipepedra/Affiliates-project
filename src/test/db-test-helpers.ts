export const RUN_DB_TESTS = process.env.RUN_DB_TESTS === "true";

export const describeIfDb = RUN_DB_TESTS ? describe : describe.skip;
