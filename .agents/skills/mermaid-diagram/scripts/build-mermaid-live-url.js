#!/usr/bin/env node

const fs = require("fs");
const zlib = require("zlib");

function readDiagram() {
  const filePath = process.argv[2];

  if (filePath) {
    return fs.readFileSync(filePath, "utf8");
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
    mermaid: JSON.stringify({
      theme: "default",
    }),
    updateDiagram: true,
    rough: false,
    panZoom: true,
  };

  const compressed = zlib.deflateSync(Buffer.from(JSON.stringify(state), "utf8"));
  return `https://mermaid.live/edit#pako:${toBase64Url(compressed)}`;
}

try {
  const diagram = readDiagram();
  console.log(buildUrl(diagram));
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
