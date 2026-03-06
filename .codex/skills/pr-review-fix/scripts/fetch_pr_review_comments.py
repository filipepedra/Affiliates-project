#!/usr/bin/env python3
"""Fetch PR review comments and group them by reviewer."""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from collections import defaultdict
from typing import Any


def run_gh_json(args: list[str]) -> Any:
    cmd = ["gh", *args]
    try:
        result = subprocess.run(
            cmd,
            check=True,
            capture_output=True,
            text=True,
        )
    except subprocess.CalledProcessError as exc:
        stderr = (exc.stderr or "").strip()
        raise RuntimeError(f"Failed command: {' '.join(cmd)}\n{stderr}") from exc
    try:
        return json.loads(result.stdout)
    except json.JSONDecodeError as exc:
        raise RuntimeError(
            f"Invalid JSON output from command: {' '.join(cmd)}"
        ) from exc


def get_current_branch() -> str:
    try:
        result = subprocess.run(
            ["git", "rev-parse", "--abbrev-ref", "HEAD"],
            check=True,
            capture_output=True,
            text=True,
        )
    except subprocess.CalledProcessError as exc:
        stderr = (exc.stderr or "").strip()
        raise RuntimeError(
            "Failed to determine current branch for PR inference.\n"
            f"{stderr}"
        ) from exc
    branch = (result.stdout or "").strip()
    if not branch or branch == "HEAD":
        raise RuntimeError(
            "Current branch is detached; pass --pr explicitly to select a PR."
        )
    return branch


def get_repo(repo_arg: str | None) -> str:
    if repo_arg:
        return repo_arg
    return run_gh_json(["repo", "view", "--json", "nameWithOwner"])["nameWithOwner"]


def get_pr_number(pr_arg: int | None, repo: str | None = None) -> int:
    if pr_arg is not None:
        return pr_arg
    if repo:
        branch = get_current_branch()
        prs = run_gh_json(
            [
                "pr",
                "list",
                "--repo",
                repo,
                "--head",
                branch,
                "--json",
                "number",
                "--limit",
                "1",
            ]
        )
        if isinstance(prs, list) and prs:
            return int(prs[0]["number"])
        raise RuntimeError(
            f"No PR found for branch '{branch}' in repository '{repo}'. "
            "Pass --pr explicitly."
        )
    return int(run_gh_json(["pr", "view", "--json", "number"])["number"])


def fetch_all_comments(repo: str, pr_number: int) -> list[dict[str, Any]]:
    comments = run_gh_json(
        [
            "api",
            "--paginate",
            f"repos/{repo}/pulls/{pr_number}/comments",
        ]
    )
    if not isinstance(comments, list):
        raise RuntimeError("GitHub API returned unexpected payload for PR comments.")
    return comments


def fetch_all_reviews(repo: str, pr_number: int) -> list[dict[str, Any]]:
    reviews = run_gh_json(
        [
            "api",
            "--paginate",
            f"repos/{repo}/pulls/{pr_number}/reviews",
        ]
    )
    if not isinstance(reviews, list):
        raise RuntimeError("GitHub API returned unexpected payload for PR reviews.")
    return reviews


CODE_REVIEW_HEADING_PATTERN = re.compile(
    r"^\s*(?:#{1,6}\s*)?code\s+review\b",
    flags=re.IGNORECASE,
)


def is_code_review_heading(body: str) -> bool:
    return bool(CODE_REVIEW_HEADING_PATTERN.match((body or "").strip()))


def build_grouped_payload(
    comments: list[dict[str, Any]],
    reviews: list[dict[str, Any]],
    reviewer_filter: set[str],
    exclude_bots: bool,
) -> list[dict[str, Any]]:
    grouped: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for comment in comments:
        user = comment.get("user") or {}
        login = user.get("login")
        if not login:
            continue
        if exclude_bots and login.endswith("[bot]"):
            continue
        if reviewer_filter and login not in reviewer_filter:
            continue
        grouped[login].append(
            {
                "id": comment.get("id"),
                "source": "review_comment",
                "url": comment.get("html_url"),
                "path": comment.get("path"),
                "line": comment.get("line"),
                "side": comment.get("side"),
                "commit_id": comment.get("commit_id"),
                "created_at": comment.get("created_at"),
                "body": (comment.get("body") or "").strip(),
                "in_reply_to_id": comment.get("in_reply_to_id"),
            }
        )

    for review in reviews:
        user = review.get("user") or {}
        login = user.get("login")
        if not login:
            continue
        if exclude_bots and login.endswith("[bot]"):
            continue
        if reviewer_filter and login not in reviewer_filter:
            continue
        body = (review.get("body") or "").strip()
        if not body:
            continue
        if not is_code_review_heading(body):
            continue
        grouped[login].append(
            {
                "id": review.get("id"),
                "source": "review",
                "url": review.get("html_url"),
                "path": None,
                "line": None,
                "side": None,
                "commit_id": review.get("commit_id"),
                "created_at": review.get("submitted_at"),
                "body": body,
                "in_reply_to_id": None,
                "review_state": review.get("state"),
            }
        )

    reviewers = []
    for reviewer in sorted(grouped.keys(), key=lambda k: k.lower()):
        reviewer_comments = sorted(grouped[reviewer], key=lambda item: item["id"] or 0)
        reviewers.append(
            {
                "reviewer": reviewer,
                "total_comments": len(reviewer_comments),
                "comments": reviewer_comments,
            }
        )
    return reviewers


def to_markdown(repo: str, pr_number: int, reviewers: list[dict[str, Any]]) -> str:
    lines: list[str] = []
    lines.append(f"# PR Review Comments ({repo}#{pr_number})")
    lines.append("")
    if not reviewers:
        lines.append("No review comments found.")
        return "\n".join(lines)

    for reviewer_data in reviewers:
        reviewer = reviewer_data["reviewer"]
        lines.append(f"## Reviewer: {reviewer}")
        lines.append("")
        for index, comment in enumerate(reviewer_data["comments"], start=1):
            path = comment.get("path") or "unknown-path"
            line = comment.get("line")
            line_text = f":{line}" if line is not None else ""
            lines.append(f"### {index}. [{path}{line_text}]")
            lines.append(f"- id: {comment.get('id')}")
            lines.append(f"- source: {comment.get('source')}")
            lines.append(f"- url: {comment.get('url')}")
            lines.append("")
            lines.append("Comment:")
            lines.append(comment.get("body", "").strip() or "(empty)")
            lines.append("")
        lines.append("---")
        lines.append("")
    return "\n".join(lines).rstrip() + "\n"


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Fetch PR review comments grouped by reviewer."
    )
    parser.add_argument("--repo", help="GitHub repo in owner/name format.")
    parser.add_argument("--pr", type=int, help="Pull request number.")
    parser.add_argument(
        "--reviewer",
        action="append",
        default=[],
        help="Filter by reviewer login (repeatable).",
    )
    parser.add_argument(
        "--exclude-bots",
        action="store_true",
        help="Exclude bot reviewers (default: false).",
    )
    parser.add_argument(
        "--format",
        choices=["json", "markdown"],
        default="json",
        help="Output format.",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    try:
        repo = get_repo(args.repo)
        pr_number = get_pr_number(args.pr, repo=repo)
        comments = fetch_all_comments(repo, pr_number)
        reviews = fetch_all_reviews(repo, pr_number)
        reviewers = build_grouped_payload(
            comments,
            reviews,
            reviewer_filter=set(args.reviewer),
            exclude_bots=args.exclude_bots,
        )

        if args.format == "markdown":
            print(to_markdown(repo, pr_number, reviewers))
            return 0

        output = {
            "repo": repo,
            "pr_number": pr_number,
            "total_comments": sum(item["total_comments"] for item in reviewers),
            "total_reviewers": len(reviewers),
            "reviewers": reviewers,
        }
        print(json.dumps(output, ensure_ascii=True, indent=2))
        return 0
    except RuntimeError as exc:
        print(str(exc), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
