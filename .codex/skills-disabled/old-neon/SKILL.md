---
name: neon
description: Instructions to use Neon MCP. Trigger when working on Neon MCP tasks such as connections, commands, or environment descriptions for the Neon database.
metadata:
  short-description: (BRANCH, TASK) Control Neon database
---

# Neon MCP

## Expected input

- <BRANCH>: Neon database branch to execute the task
- <TASK>: what to do in Neon database

## Objective

Control Neon database using Neon MCP

## Instructions

### Default database details

- project ID: bold-meadow-81105506
- project: teller-open-banking
- database name: teller
- production database/branch: main

### Operating Rules

#### Read

- You may execute without asking for permission.

#### Write (database)

- If the branch is main: ask for permission before executing.
- If the branch is any other branch: you may execute without asking for permission.

#### Infrastructure operations

- Always ask for permission before executing.


### Write Operations guidance

- For any write (INSERT/UPDATE/DELETE/DDL) on non-main branches:
  1. Prefer run_sql_transaction.
  2. Always prepend the transaction with: SET LOCAL transaction_read_only = off;
  3. If it fails due to read-only, retry once with the same transaction wrapper.
  4. If it is still read-only, run SHOW transaction_read_only; and list_branch_computes to confirm a read_write compute is active.


