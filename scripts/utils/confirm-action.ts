import { createInterface } from "readline";

interface ConfirmationOptions {
  assumeYes: boolean;
}

export async function requireConfirmation(
  description: string,
  { assumeYes }: ConfirmationOptions
): Promise<void> {
  if (process.env.NODE_ENV !== "production") {
    console.log("Non-production environment; skipping confirmation prompt.");
    return;
  }

  if (assumeYes) {
    console.log("ℹ️  --yes provided; skipping production confirmation prompt.");
    return;
  }

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error(
      "❌ Cannot prompt for confirmation because the terminal is not interactive."
    );
    console.error("💡 Re-run with --yes if you trust the action.");
    process.exit(1);
  }

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const question = (): Promise<string> =>
    new Promise(resolve => {
      rl.question(`${description} Type 'yes' to confirm: `, answer => {
        resolve(answer);
      });
    });

  const answer = await question();
  rl.close();

  if (answer.trim().toLowerCase() !== "yes") {
    console.log("⚠️  Confirmation not received. Aborting.");
    process.exit(0);
  }
}
