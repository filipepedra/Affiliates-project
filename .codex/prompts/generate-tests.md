---
description: Generate tests for all modified files in the branch
---

Generate production-ready tests for **all files modified in the current Git branch**, including both committed and uncommitted changes.

The command must:

1. Always use the remote branch `origin/main` as the base for comparison.
2. Collect all files that have been modified in this branch **relative to `origin/main`** by running a diff, for example:  
   `git diff --name-status origin/main...HEAD`.
3. Also detect files with **uncommitted changes** in the working tree by running `git status --porcelain` and include any paths that appear there.
4. Merge and deduplicate the list of file paths obtained from the branch diff and the working tree status.
5. Generate tests **only for the files where it makes sense to create tests**, based on their purpose and contents, using the correct test framework (Jest or Vitest).

## Test Requirements
- **Unit tests** for all functions, classes, and methods in each eligible file
- **Edge cases** and error scenarios
- **Integration tests** when applicable
- **Mock external dependencies** (APIs, databases, file systems)
- Use **Jest or Vitest** for all JavaScript/TypeScript tests

## Test Structure
- Follow the **AAA (Arrange, Act, Assert)** pattern
- Use descriptive test names
- Include setup/teardown blocks when necessary
- Group related tests with `describe`
- Test **behavior**, not implementation details

## Quality Standards
- **Minimum 80% coverage** for all functions and branches
- Include:
  - Positive tests
  - Negative tests
  - Edge cases
  - Boundary tests for numeric inputs
  - Input validation (null/undefined/empty)
  - Error message assertions
- Tests must target **meaningful, real-world behavior**

## Output Format
- Name each test file as: `module-name.test.ts[x]`
- Place the test file in the **same directory** as the module being tested
- Preserve all **import aliases** used by the module (e.g., `@/...`)
- Only create `__tests__` folders if the project already uses this convention; otherwise, keep test files next to the module
- **If a test file already exists for a module, update it by adding only missing tests. Do not duplicate or recreate tests that already exist.**
- Include comments for complex scenarios
- Provide mocks/stubs for external dependencies when required
- Include setup/config instructions if special configuration is needed

Generate the tests following all requirements above.
