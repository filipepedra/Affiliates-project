import { execFileSync } from "node:child_process";
import path from "node:path";

const scriptPath = path.join(
  process.cwd(),
  ".agents/skills/mermaid-diagram/scripts/check-mermaid-live-render.py"
);

function runCheck(args: { body: string; title?: string; url?: string }) {
  const title = args.title ?? "Mermaid Live Editor";
  const url = args.url ?? "https://mermaid.live/edit#pako:demo";

  try {
    const stdout = execFileSync(
      "python3",
      [scriptPath, "--title", title, "--url", url],
      {
        cwd: process.cwd(),
        encoding: "utf8",
        input: args.body,
      }
    );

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
      result: stdout ? JSON.parse(stdout) : null,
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
      body_editor_ok: false,
      transient_title_only: false,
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
      body_editor_ok: false,
      transient_title_only: false,
      error_markers: ["error parsing diagram"],
    });
  });

  it.each([
    ["Syntax error near node", "syntax error"],
    ["Parse error at line 2", "parse error"],
    ["Lexical error in token stream", "lexical error"],
    ["Loading URL failed in editor", "loading url failed"],
    ["Decode JSON failed after loading", "decode json"],
    ["Did you copy the complete URL?", "did you copy the complete url"],
  ])("flags marker %s", (body, marker) => {
    const execution = runCheck({ body });

    expect(execution.exitCode).toBe(1);
    expect(execution.result).toEqual({
      ok: false,
      title_ok: true,
      url_ok: true,
      body_editor_ok: false,
      transient_title_only: false,
      error_markers: [marker],
    });
  });

  it("reports title mismatch as a failed check", () => {
    const execution = runCheck({
      body: "Diagram preview rendered successfully",
      title: "Not Mermaid",
    });

    expect(execution.exitCode).toBe(1);
    expect(execution.result).toEqual({
      ok: false,
      title_ok: false,
      url_ok: true,
      body_editor_ok: false,
      transient_title_only: false,
      error_markers: [],
    });
  });

  it("reports URL mismatch as a failed check", () => {
    const execution = runCheck({
      body: "Diagram preview rendered successfully",
      url: "https://example.com/not-mermaid",
    });

    expect(execution.exitCode).toBe(1);
    expect(execution.result).toEqual({
      ok: false,
      title_ok: true,
      url_ok: false,
      body_editor_ok: false,
      transient_title_only: false,
      error_markers: [],
    });
  });

  it("accepts transient title mismatch when editor markers are present in body", () => {
    const execution = runCheck({
      body: "Mermaid live editor loaded with sample diagrams",
      title: "Please wait while loading",
    });

    expect(execution.exitCode).toBe(0);
    expect(execution.result).toEqual({
      ok: true,
      title_ok: false,
      url_ok: true,
      body_editor_ok: true,
      transient_title_only: true,
      error_markers: [],
    });
  });

  it("fails when neither title nor body indicates mermaid editor", () => {
    const execution = runCheck({
      body: "Plain web page without editor markers",
      title: "Loading complete",
    });

    expect(execution.exitCode).toBe(1);
    expect(execution.result).toEqual({
      ok: false,
      title_ok: false,
      url_ok: true,
      body_editor_ok: false,
      transient_title_only: false,
      error_markers: [],
    });
  });
});
