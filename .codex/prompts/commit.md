---
description: Commit changes
---

Generate a commit message summarizing and committing the current git changes.

The agent must automatically:

0. Determine which changes to consider:
   - If there are **staged files**, consider **only staged changes**
     Run: `git diff --staged`
   - If there are **no staged files**, consider **ALL types of changes**, including:
     - Modified (`M`)
     - Added (`A`)
     - Renamed (`R`)
     - Copied (`C`)
     - Untracked (`??`)
     Use: `git status --porcelain` to detect all file types, and `git diff` / `git diff --cached` as needed to read content.

1. Detect all relevant changes using the rules above.
   - Identify what files were modified and the nature of each change.

2. Create a commit message that follows the **Conventional Commits** specification:
     - Types: `feat`, `fix`, `refactor`, `perf`, `chore`, `docs`, `test`, `ci`,
       `build`, `style`
     - Optional scope: `(module-name)`
     - Format: `type(scope?): message`
     - Include an optional body only when necessary (explain *what* changed and *why*)
     - Use an optional footer for references (e.g., issue IDs)
     - Avoid:
       - Vague messages ("updates", "fix stuff")
       - Redundancy
       - Overly long or noisy wording

3. The agent must display the generated commit message to the user and ask:
   **"Do you want to modify the commit message?"**

4. If the user says **no**:
   - Stage all relevant changes (`git add .`)
   - Create the commit with the generated message
   - Push the commit to the remote of the current branch

5. If the user says **yes**:
   - Request that the user provide the updated commit message
   - Once the user provides it:
     - Stage all relevant changes (`git add .`)
     - Commit using the user-provided message
     - Push the commit to the remote of the current branch

**Output:**  
- First: Generate and show the commit message.  
- Then: Ask if the user wants to modify it.  
- Only proceed with commit/push after receiving the user's confirmation.
