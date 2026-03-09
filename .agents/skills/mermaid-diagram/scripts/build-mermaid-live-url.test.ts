import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

const {
  buildUrl,
  readDiagram,
  resolveAllowedPath,
} = require("./build-mermaid-live-url.js") as {
  buildUrl: (diagram: string) => string;
  readDiagram: (filePath?: string) => string;
  resolveAllowedPath: (filePath: string) => string;
};

function decodeState(url: string) {
  const encoded = url.replace("https://mermaid.live/edit#pako:", "");
  const normalized = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4 || 4)) % 4);
  const compressed = Buffer.from(padded, "base64");
  return JSON.parse(zlib.inflateRawSync(compressed).toString("utf8"));
}

describe("build-mermaid-live-url", () => {
  it("builds a Mermaid Live URL with raw-deflate encoded editor state", () => {
    const url = buildUrl("flowchart TD\nA-->B");

    expect(url.startsWith("https://mermaid.live/edit#pako:")).toBe(true);
    expect(decodeState(url)).toEqual({
      code: "flowchart TD\nA-->B",
      mermaid: { theme: "default" },
      updateDiagram: true,
      rough: false,
      panZoom: true,
    });
  });

  it("rejects empty Mermaid input", () => {
    expect(() => buildUrl("   \n")).toThrow(
      "Expected Mermaid code via stdin or as the first file-path argument.",
    );
  });

  it("rejects file paths outside the allowed root", () => {
    const allowedRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mermaid-root-"));
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), "mermaid-outside-"));
    const outsideFile = path.join(outsideDir, "secret.mmd");
    fs.writeFileSync(outsideFile, "flowchart TD\nA-->B", "utf8");
    process.env.ROOT_DIR = allowedRoot;

    expect(() => resolveAllowedPath(outsideFile)).toThrow(`Path not allowed: ${outsideFile}`);
    expect(() => readDiagram(outsideFile)).toThrow(`Path not allowed: ${outsideFile}`);

    delete process.env.ROOT_DIR;
  });
});
