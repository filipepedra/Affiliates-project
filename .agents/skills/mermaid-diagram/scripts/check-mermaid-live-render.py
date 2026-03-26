#!/usr/bin/env python3

import argparse
import json
import sys


ERROR_MARKERS = (
    "syntax error",
    "parse error",
    "lexical error",
    "error parsing diagram",
    "loading url failed",
    "decode json",
    "did you copy the complete url",
)

EDITOR_MARKERS = (
    "live editor",
    "sample diagrams",
    "flowchart",
    "sequence diagram",
    "state diagram",
    "er diagram",
)


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Validate Mermaid Live output from title/url/body text."
    )
    parser.add_argument("--title", required=True)
    parser.add_argument("--url", required=True)
    args = parser.parse_args()

    body = sys.stdin.read()
    title = args.title
    url = args.url

    body_lc = body.lower()
    title_ok = "mermaid live editor" in title.lower()
    url_ok = url.startswith("https://mermaid.live/edit#pako:")
    error_hits = [marker for marker in ERROR_MARKERS if marker in body_lc]
    body_editor_ok = any(marker in body_lc for marker in EDITOR_MARKERS)
    transient_title_only = url_ok and not error_hits and not title_ok and body_editor_ok

    result = {
        "ok": url_ok and not error_hits and (title_ok or body_editor_ok),
        "title_ok": title_ok,
        "url_ok": url_ok,
        "body_editor_ok": body_editor_ok,
        "transient_title_only": transient_title_only,
        "error_markers": error_hits,
    }

    print(json.dumps(result))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
