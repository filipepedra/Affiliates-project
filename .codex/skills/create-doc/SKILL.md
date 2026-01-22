---
name: create-doc
description: Create Markdown documentation files under docs/ for this repository, based on a provided relative filename and context. Use when the user asks to create or update internal project docs (architecture notes, feature guides, runbooks).
metadata:
  short-description: (FILENAME, CONTEXT) Create documentation in Markdown
---

# Create Documentation

## Expected Input
- <FILENAME>: The relative path and filename to document under `docs/` (omit the `.md` extension).
- <CONTEXT>: What needs to be documented.

## Objective
- Generate clear Markdown documentation for **<CONTEXT>** and save as **docs/<FILENAME>.md**.

## Instructions
- Document what is asked in <CONTEXT>
- Do not invent behavior, APIs, or features
- Use web-search if external standards, protocols, or public APIs are required
- If something is unclear or missing, state it explicitly
- Read the repository files necessary to document <CONTEXT>
- The documentation must be in english

## Output Rules
- Write in a simple, didactic, and clear way
- Always include a top-level section `## Overview` near the beginning that summarizes the document in 2–6 sentences so an AI can quickly decide if the doc contains what it needs.
- Include a top-level section ## Diagram after ## Overview with a Mermaid diagram if helpful. Use $mermaid-diagram to create the diagram.
- Output only the documentation file content.
