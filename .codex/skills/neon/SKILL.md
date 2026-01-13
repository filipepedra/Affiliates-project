---
name: neon
description: Instructions to use Neon MCP. Trigger when working on Neon MCP tasks such as connections, commands, or environment descriptions for the Neon database.
metadata:
  short-description: (TASK) Control Neon database
---

# Neon MCP

## Expected input

- <TASK>: what to do in Neon database

# Objective

Control Neon database using Neon MCP

## Instructions

- Use these values for Neon-related connections, commands, and environment descriptions when working with the Neon MCP:
  - project ID: bold-meadow-81105506
  - project: teller-open-banking
  - production database/branch: main
- If the user explicitly provides different values use the ones user-provided.
- If the operation targets the `main` branch (production) and is not a read-only task, always ask for an extra confirmation before proceeding.
