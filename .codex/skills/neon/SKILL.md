---
name: neon
description: Instructions to use Neon CLI. Trigger when working with database tasks such as connections, commands, or environment descriptions for the Neon database.
metadata:
  short-description: (BRANCH, TASK) Control Neon database
---

# Neon

## Objective

Control Neon database using Neon CLI

## General guidelines

- project ID: bold-meadow-81105506
- project: teller-open-banking
- database name: teller
- production database/branch: main
- developer database/branch: developer-branch

## List branches

### Command

`neon branches list --project-id bold-meadow-81105506`

## Create child branch

### Expected input

- <CHILD_BRANCH>: new Neon database branch name.
- <PARENT_BRANCH>: parent database branch name.

### Command

`neon branches create \
--project-id bold-meadow-81105506 \
--name <CHILD_BRANCH> \
--parent <PARENT_BRANCH>`

## Delete branch

### Expected input

- <BRANCH>: name of the branch to be deleted.

### Instructions

- If <BRANCH> is `main`: you are not allowed to delete it.

### Command

`neon branches delete <BRANCH> --project-id bold-meadow-81105506`

## Query DB

### Expected input

- <TASK>: what to do in Neon database.
- <BRANCH>: Neon database branch name to execute the task (optional; default: developer-branch).


### Instructions

- Build `<QUERY>` from `<TASK>`.
- Read operations:
  - You may execute without asking for permission.
- Write operations:
  - If `<BRANCH>` is `main`: ask for permission before executing.
  - Otherwise: you may execute without asking for permission.
- Do not interpolate SQL directly in `psql -c "<QUERY>"`.
- Execute SQL via stdin (heredoc) to avoid shell escaping issues with quotes/special characters.

### Command

`CONNECTION_STRING="$(neon connection-string \
--project-id bold-meadow-81105506 \
--branch <BRANCH> \
--database-name teller \
--role neondb_owner)" && \
psql "$CONNECTION_STRING" -v ON_ERROR_STOP=1 <<'SQL'
<QUERY>
SQL`
