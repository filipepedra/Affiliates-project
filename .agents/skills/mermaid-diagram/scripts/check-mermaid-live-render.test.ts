import { execFileSync } from "node:child_process";
import path from "node:path";

const scriptPath = path.join(
  process.cwd(),
  ".agents/skills/mermaid-diagram/scripts/check-mermaid-live-render.py",
);

function runCheck(args: { body: string; title?: string; url?: string }) {
  const title = args.title ?? "Mermaid Live Editor";
  const url = args.url ?? "https://mermaid.live/edit#pako:demo";

  try {
    const stdout = execFileSync("python3", [scriptPath, "--title", title, "--url", url], {
      cwd: process.cwd(),
      encoding: "utf8",
      input: args.body,
    });

    return {
      exitCode: 0,
      result: JSON.parse(stdout),
    };
  } catch (error) {
    const executionError = error as {
      status?: number;
      stdout?: string | Buffer;
    };
    const stdout = executionError.stdout?.toString() ?? "";

    return {
      exitCode: executionError.status ?? 1,
      result: JSON.parse(stdout),
    };
  }
}

describe("check-mermaid-live-render", () => {
  it("does not flag generic diagram content containing error colon text", () => {
    const execution = runCheck({
      body: "Graph preview with a node label Log error: retry later",
    });

    expect(execution.exitCode).toBe(0);
    expect(execution.result).toEqual({
      ok: true,
      title_ok: true,
      url_ok: true,
      error_markers: [],
    });
  });

  it("flags Mermaid Live parse banner text as an error", () => {
    const execution = runCheck({
      body: "Mermaid Live reported Error parsing diagram near line 4",
    });

    expect(execution.exitCode).toBe(1);
    expect(execution.result).toEqual({
      ok: false,
      title_ok: true,
      url_ok: true,
      error_markers: ["error parsing diagram"],
    });
  });
});
