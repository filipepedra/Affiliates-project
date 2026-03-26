---
name: doc-create
description: Create Markdown documentation files under docs/ for this repository, based on a provided folder, filename, and context. Use when the user asks to create or update internal project docs (architecture notes, feature guides, runbooks).
metadata:
  short-description: (FOLDER?, FILENAME, CONTEXT) Create documentation in Markdown
---

# Create Documentation

## Expected Input

- <FOLDER> (optional): The target folder under `docs/` where the file should be created (e.g., `backend`, `frontend`, `backend/open-finance`). If omitted, the agent must select the appropriate location by consulting `docs/README.md` and the documentation map in `AGENTS.md`.
- <FILENAME>: The filename only (omit the `.md` extension).
- <CONTEXT>: What needs to be documented.

## Objective

- Generate clear Markdown documentation for **<CONTEXT>** and save as:
  - **docs/<FILENAME>.md** (when <FOLDER> is omitted)
  - **docs/<FOLDER>/<FILENAME>.md** (when <FOLDER> is provided)

## Instructions

- Document what is asked in <CONTEXT>
- Select an appropriate location under `docs/` (root-level when no folder is needed, or nested when the topic belongs to a specific area). Prefer existing folders listed in `docs/README.md` or the documentation map in `AGENTS.md`, and consult both before selecting a folder.
- Do not invent behavior, APIs, or features
- Use web-search if external standards, protocols, or public APIs are required
- If something is unclear or missing, state it explicitly
- Read the repository files necessary to document <CONTEXT>
- The documentation must be in english

## Input Validation Rules

- <FOLDER> is optional. When provided, it must be a relative subpath within `docs/` and must not contain `..`, start with `/`, or escape `docs/`.
- <FILENAME> must be a plain filename without `/`, `\\`, or `..`.
- Before writing, resolve the target path and ensure it remains inside `docs/`. If validation fails, stop and report the invalid input.

## Output Rules

- Write in a simple, didactic, and clear way
- Always include a top-level section `## Overview` near the beginning that summarizes the document in 2–6 sentences so an AI can quickly decide if the doc contains what it needs.
- Include a top-level section ## Diagram after ## Overview with a Mermaid diagram if helpful.
- Output only the documentation file content.
