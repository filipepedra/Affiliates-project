---
name: commit
description:  Create a git commit using Conventional Commits after reviewing staged changes and confirming the message with the user. Use when the user asks to commit.
metadata:
  short-description: Commit changes
---

# Commit

## Objective
Generate a commit message summarizing and committing the current git changes.


## Instructions

The agent must automatically:

0. Prepare staging before commit:
   - If the user **already has staged files**, do nothing.
   - If there are **no staged files**, stage all changes automatically:  
     Run: `git add -A`

1. Detect all relevant changes:
   - Use `git diff --staged` to read all staged changes and determine what changed and the nature of each modification.

2. Create a commit message:
   - Types: `feat`, `fix`, `refactor`, `perf`, `chore`, `docs`, `test`, `ci`, `build`, `style`, `agents`
   - Use `agents` when changes affect agent/automation/skill behavior or prompts
   - Optional scope: `(module-name)`
   - Format: `type(scope?): message`
   - Use a body only when needed (explain *what* and *why*)
   - Avoid vague or redundant wording.

3. Confirm the commit message with the user:
   Present the generated commit message and ask:  
     **"Do you want to modify the commit message?"**

   **If the user says _no_:**  
     - Commit using the generated message

   **If the user says _yes_:**  
     - Ask the user for the updated commit message  
     - Commit using the user-provided message

4. After the commit is created, ask explicitly:  
   **"Do you want to push this commit now?"**  
   - Push **only if the user explicitly agrees** (`git push`)

## Output Rules 
- First: Prepare staging (stage all changes if none are staged).  
- Then: Generate and show the commit message.  
- Then: Ask if the user wants to modify it.  
- Commit only after confirmation.  
- Push only after explicit approval.
