/** @jest-environment node */

import { execFileSync, type ExecFileSyncOptions } from "node:child_process";
import path from "node:path";

const shouldRunStorageContract =
  process.env.RUN_DB_TESTS === "true" && Boolean(process.env.DATABASE_URL);

const describeStorageContract = shouldRunStorageContract
  ? describe
  : describe.skip;

describeStorageContract("Mastra Postgres storage contract", () => {
  jest.setTimeout(30_000);

  it("upserts duplicate deterministic message ids as a single persisted message", () => {
    const options: ExecFileSyncOptions = {
      env: process.env,
      stdio: "pipe",
    };

    try {
      execFileSync(
        process.execPath,
        [path.join(process.cwd(), "scripts/mastra-storage-contract.mjs")],
        options
      );
    } catch (error) {
      const output = error as {
        stdout?: Buffer | string;
        stderr?: Buffer | string;
      };
      const stdout = output.stdout?.toString().trim();
      const stderr = output.stderr?.toString().trim();

      throw new Error(
        [
          "Mastra storage contract script failed.",
          stdout ? `stdout:\n${stdout}` : null,
          stderr ? `stderr:\n${stderr}` : null,
        ]
          .filter(Boolean)
          .join("\n\n")
      );
    }
  });
});
