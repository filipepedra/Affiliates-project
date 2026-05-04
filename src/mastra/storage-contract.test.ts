/** @jest-environment node */

import { execFileSync } from "node:child_process";
import path from "node:path";

const shouldRunStorageContract =
  process.env.RUN_DB_TESTS === "true" && Boolean(process.env.DATABASE_URL);

const describeStorageContract = shouldRunStorageContract
  ? describe
  : describe.skip;

describeStorageContract("Mastra Postgres storage contract", () => {
  jest.setTimeout(30_000);

  it("upserts duplicate deterministic message ids as a single persisted message", () => {
    execFileSync(
      process.execPath,
      [path.join(process.cwd(), "scripts/mastra-storage-contract.mjs")],
      {
        env: process.env,
        stdio: "pipe",
      }
    );
  });
});
