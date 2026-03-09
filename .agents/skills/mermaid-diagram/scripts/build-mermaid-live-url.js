#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

function resolveAllowedPath(filePath) {
  const allowedBase = path.resolve(process.env.ROOT_DIR || process.cwd());
  const resolvedPath = path.resolve(
    path.isAbsolute(filePath) ? filePath : path.join(allowedBase, filePath),
  );
  const relativePath = path.relative(allowedBase, resolvedPath);

  if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
    throw new Error(`Path not allowed: ${filePath}`);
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
    throw new Error("Expected Mermaid code via stdin or as the first file-path argument.");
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

  const compressed = zlib.deflateSync(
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
};
