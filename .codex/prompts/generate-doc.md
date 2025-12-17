---
description: Generate documentation in Markdown
argument-hint: FILENAME=<path/filename> CONTEXT=<what-to-document>
---

You are generating documentation that will be saved as **docs/$FILENAME.md**.

Generate clear Markdown documentation for **$CONTEXT**.

## Rules:
- Document only what is explicitly asked in CONTEXT
- Do not invent behavior, APIs, or features
- If something is unclear or missing, state it explicitly
- Read only the repository files strictly necessary to document $CONTEXT
- Write in a simple, didactic, and clear way
- Use web-search only if external standards, protocols, or public APIs are required
- Always include a top-level section `## Overview` near the beginning that summarizes the document in 2–6 sentences so an AI can quickly decide if the doc contains what it needs.

Output only the documentation file content.
