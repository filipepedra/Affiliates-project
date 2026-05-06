import {
  getBashMutationReason,
  getProcessMutationReason,
  nestedToolUses,
} from "./safety";

const noAllowedRoots = new Set<string>();

function expectBlocked(command: string, expectedReason: string): void {
  expect(getBashMutationReason(command, noAllowedRoots)).toBe(expectedReason);
}

function expectAllowed(command: string): void {
  expect(getBashMutationReason(command, noAllowedRoots)).toBeNull();
}

describe("pi-modes command guardrails", () => {
  it("blocks mutating bash commands", () => {
    expectBlocked("\\rm -rf foo", "removes files");
    expectBlocked("\\mv foo bar", "moves or renames files");
    expectBlocked("find . -delete", "runs find with mutating actions");
    expectBlocked("find . -exec \\rm {} +", "runs find with mutating actions");
    expectBlocked(
      "find . -print | xargs \\rm",
      "runs xargs with a mutating command"
    );
    expectBlocked("gsed -i 's/a/b/' file", "edits files in place");
    expectBlocked("sed --in-place 's/a/b/' file", "edits files in place");
    expectBlocked("sed --inplace 's/a/b/' file", "edits files in place");
    expectBlocked(
      "node -e \"require('fs').writeFileSync('x', 'y')\"",
      "runs inline code that writes files"
    );
    expectBlocked("git branch -D stale", "changes git state");
    expectBlocked("echo ok > out.txt", "redirects output to a file");
    expectBlocked("echo ok >> out.txt", "appends output to a file");
  });

  it("allows read-only bash commands and quoted patterns", () => {
    expectAllowed("cat src/code/foo.ts");
    expectAllowed("rg --type code foo");
    expectAllowed("npm run code-gen");
    expectAllowed('git log --grep="x > y"');
    expectAllowed('echo "rm -rf foo"');
    expectAllowed('rg "node writeFileSync"');
  });

  it("guards process actions", () => {
    expect(getProcessMutationReason({ action: "list" })).toBeNull();
    expect(getProcessMutationReason({ action: "output" })).toBeNull();
    expect(getProcessMutationReason({ action: "logs" })).toBeNull();
    expect(getProcessMutationReason({ action: "kill" })).toBe(
      'uses mutating process action "kill"'
    );
    expect(getProcessMutationReason({})).toBe(
      "does not specify a read-only process action"
    );
  });

  it("extracts nested tool uses from supported shapes", () => {
    expect(
      nestedToolUses({
        tool_uses: [
          {
            recipient_name: "multi_tool_use.parallel",
            parameters: {
              tool_uses: [
                { recipient_name: "functions.edit", parameters: { path: "x" } },
              ],
            },
          },
        ],
      }).map(toolUse => toolUse.recipientName)
    ).toEqual(["multi_tool_use.parallel", "functions.edit"]);

    expect(
      nestedToolUses({
        tool_calls: [
          {
            function: {
              name: "functions.write",
              arguments: '{"path":"x","content":"y"}',
            },
          },
        ],
      }).map(toolUse => toolUse.recipientName)
    ).toEqual(["functions.write"]);

    expect(
      nestedToolUses({
        content: [
          {
            type: "tool_use",
            name: "functions.process",
            input: { action: "kill", id: "process:1" },
          },
        ],
      }).map(toolUse => toolUse.recipientName)
    ).toEqual(["functions.process"]);
  });
});
