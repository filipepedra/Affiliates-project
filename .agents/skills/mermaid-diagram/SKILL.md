---
name: mermaid-diagram
description: Create valid Mermaid code from user requirements, open it in mermaid.live via cmux-browser, detect syntax or parse errors, and iterate until the diagram renders cleanly or a clear blocker is identified. Use when the user asks for a Mermaid diagram, wants a browser-based Mermaid preview, or provides Mermaid code that should be opened and checked in mermaid.live.
---

# Mermaid Diagram

## Overview

Use this skill to write Mermaid that is valid enough for `mermaid.live`, open it in the caller workspace with `cmux-browser`, and confirm that the page loaded without syntax or parse errors.

If the diagram context is ambiguous, ask one direct question before writing Mermaid.

## Workflow

### 1. Choose the right Mermaid shape

Map the request to the simplest diagram that communicates it clearly:

- Process, workflow, decision tree: `flowchart TD` or `flowchart LR`
- API or human/system interaction: `sequenceDiagram`
- State transitions: `stateDiagram-v2`
- Data model or schema: `erDiagram`
- Domain model or responsibilities: `classDiagram`

Prefer compact diagrams. Use `subgraph` only when it reduces clutter.

### 2. Write valid Mermaid first

Create the Mermaid source in a `.mmd` file before opening the browser.

Guardrails:

- Use clear node labels and deterministic IDs
- Prefer simple IDs like `A`, `B`, `C` with human-readable labels in brackets
- Prefer standard Mermaid syntax over experimental features
- Avoid HTML, inline CSS, and custom theme directives inside the diagram
- Keep edge labels short
- Keep the first version small enough to review quickly

Example:

```bash
DIAGRAM_FILE="diagram.mmd"

cat > "$DIAGRAM_FILE" <<'EOF'
flowchart TD
    start[User starts sync] --> validate{Consent valid?}
    validate -->|Yes| fetch[Fetch transactions]
    validate -->|No| reconnect[Reconnect consent]
    fetch --> categorize[Categorize transactions]
    categorize --> done[Show updated dashboard]
    reconnect --> done
EOF
```

### 3. Build the Mermaid Live URL

Use the bundled helper to encode the Mermaid source into a `mermaid.live` editor URL.

```bash
ROOT_DIR="$(git rev-parse --show-toplevel)"
MERMAID_LIVE_URL="$(
  ROOT_DIR="$ROOT_DIR" node \
    "$ROOT_DIR/.agents/skills/mermaid-diagram/scripts/build-mermaid-live-url.js" \
    "$DIAGRAM_FILE"
)"
printf '%s\n' "$MERMAID_LIVE_URL"
```

The helper accepts either a file path or Mermaid code through stdin.

### 4. Open the editable diagram with cmux-browser

Always capture the caller workspace first, then route the browser surface into that workspace.

```bash
IDENTIFY_JSON="$(cmux identify --json)"
WORKSPACE_REF="$(
  printf '%s' "$IDENTIFY_JSON" | python3 -c 'import json,sys; print(json.load(sys.stdin)["caller"]["workspace_ref"])'
)"

OPEN_JSON="$(cmux --json browser open "$MERMAID_LIVE_URL" --workspace "$WORKSPACE_REF")"
SURFACE_REF="$(
  printf '%s' "$OPEN_JSON" | python3 -c 'import json,sys; print(json.load(sys.stdin)["surface_ref"])'
)"

cmux browser "$SURFACE_REF" get url
cmux browser "$SURFACE_REF" wait --load-state complete --timeout-ms 15000
cmux browser "$SURFACE_REF" snapshot --interactive
TITLE="$(cmux browser "$SURFACE_REF" get title)"
CURRENT_URL="$(cmux browser "$SURFACE_REF" get url)"
BODY="$(cmux browser "$SURFACE_REF" get text body)"

CHECK_RESULT="$(
  printf '%s' "$BODY" | python3 \
    "$ROOT_DIR/.agents/skills/mermaid-diagram/scripts/check-mermaid-live-render.py" \
    --title "$TITLE" \
    --url "$CURRENT_URL"
)"
printf '%s\n' "$CHECK_RESULT"
```

If the page loads but interactive snapshotting is noisy, fall back to:

```bash
cmux browser "$SURFACE_REF" get text body
```

After the page loads, collect the validation inputs:

- The URL still points to `https://mermaid.live/edit#pako:...`
- The document title or snapshot identifies Mermaid Live
- The page body does not show known Mermaid Live failure markers:
  `syntax error`, `parse error`, `lexical error`, `error parsing diagram`,
  `loading url failed`, `decode json`, `did you copy the complete url`

Use the bundled checker:

```bash
printf '%s\n' "$CHECK_RESULT"
```

### 5. Retry until the diagram renders cleanly

If the checker fails, do not report success. Rewrite the Mermaid and try again.

Important retry rule: keep using the same browser surface for the same draft diagram. Do not call `browser open` again unless the surface becomes unusable.

Use:

```bash
cmux browser "$SURFACE_REF" goto "$MERMAID_LIVE_URL"
cmux browser "$SURFACE_REF" wait --load-state complete --timeout-ms 15000
```

Before rewriting Mermaid, classify the failure:

- If `error_markers` contains parser/syntax markers, rewrite/simplify Mermaid and retry.
- If the checker only indicates a title mismatch (`transient_title_only=true`), treat it as a transient load/read timing issue and re-check title/body on the same surface.
- Prefer up to 2 quick re-checks for transient title-only failures before any diagram rewrite.

Retry strategy:

1. Simplify the structure first:
   - remove nested `subgraph`
   - shorten labels
   - replace special characters like `/`, `(`, `)`, `:` inside node labels
   - switch to simple IDs like `A[User] --> B[API]` if descriptive IDs fail
   - reduce the number of nodes and edges
2. Keep the same diagram meaning, but prefer plain flowchart syntax over fancy layout
3. Rebuild the URL, navigate the same surface with `goto`, and rerun the checker
4. Stop only when:
   - the checker passes, or
   - you have a clear blocker that you can explain concretely

Prefer up to 5 iterations before concluding the input is blocked.

### 6. Report the result

Keep the final response focused on only these outputs:

1. Explain the diagram in as much detail as is useful for the user
2. If the render did not succeed, explain what failed and why

Do not dump the Mermaid code, `.mmd` path, or `mermaid.live` URL in the normal success response unless the user explicitly asks for them.

## Output template

Use this shape when the browser step succeeds:

```text
Diagram explanation:
- <explain the diagram with as much detail as is useful>
```

Use this shape when the browser step fails after retries:

```text
Could not render the diagram in Mermaid Live.

What happened:
- <plain-language explanation of the syntax or render failure>

What was tried:
- <brief summary of the retries or simplifications>

Blocker:
- <what still prevents a clean render>
```

## Script

- `scripts/build-mermaid-live-url.js`: Convert Mermaid source from stdin or file into a `mermaid.live` editor URL using zlib deflate and URL-safe base64. File-path input is restricted to `.mmd` files under the project root, and oversized diagrams are rejected.
- `scripts/check-mermaid-live-render.py`: Validate `mermaid.live` title, URL, and body text; exits non-zero when syntax or parse errors are detected.
