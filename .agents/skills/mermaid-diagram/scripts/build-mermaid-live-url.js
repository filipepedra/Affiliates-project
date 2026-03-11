#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const ALLOWED_EXTENSIONS = new Set([".mmd"]);
const MAX_DIAGRAM_BYTES = 64 * 1024;

function resolveAllowedPath(filePath) {
  const allowedBase = fs.realpathSync(
    path.resolve(process.env.ROOT_DIR || process.cwd())
  );
  const requestedPath = path.resolve(
    path.isAbsolute(filePath) ? filePath : path.join(allowedBase, filePath)
  );
  const resolvedPath = fs.realpathSync(requestedPath);
  const relativePath = path.relative(allowedBase, resolvedPath);

  if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
    throw new Error(`Path not allowed: ${filePath}`);
  }

  const extension = path.extname(resolvedPath).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(extension)) {
    throw new Error(
      `Unsupported diagram file extension: ${extension || "<none>"}. Allowed: .mmd`
    );
  }

  return resolvedPath;
}

function readDiagram(filePath = process.argv[2]) {
  if (filePath) {
    return fs.readFileSync(resolveAllowedPath(filePath), "utf8");
  }

  return fs.readFileSync(0, "utf8");
}

function toBase64Url(buffer) {
  return buffer.toString("base64").replace(/\+/g, "-").replace(/\//g, "_");
}

function buildUrl(diagram) {
  const code = diagram.trim();

  if (!code) {
    throw new Error(
      "Expected Mermaid code via stdin or as the first file-path argument."
    );
  }
  if (Buffer.byteLength(code, "utf8") > MAX_DIAGRAM_BYTES) {
    throw new Error(
      `Mermaid diagram exceeds maximum size of ${MAX_DIAGRAM_BYTES} bytes.`
    );
  }

  const state = {
    code,
    mermaid: {
      theme: "default",
    },
    updateDiagram: true,
    rough: false,
    panZoom: true,
  };

  const compressed = zlib.deflateRawSync(
    Buffer.from(JSON.stringify(state), "utf8")
  );
  return `https://mermaid.live/edit#pako:${toBase64Url(compressed)}`;
}

if (require.main === module) {
  try {
    const diagram = readDiagram();
    console.log(buildUrl(diagram));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

module.exports = {
  buildUrl,
  readDiagram,
  resolveAllowedPath,
  toBase64Url,
  MAX_DIAGRAM_BYTES,
};
