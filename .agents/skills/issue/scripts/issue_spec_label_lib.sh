#!/usr/bin/env bash

load_existing_labels() {
  if [[ "${ISSUE_SPEC_LABELS_LOADED:-0}" == "1" ]]; then
    return 0
  fi

  ISSUE_EXISTING_LABELS=()
  while IFS= read -r label; do
    ISSUE_EXISTING_LABELS+=("$label")
  done < <(gh label list --json name | jq -r '.[].name')
  ISSUE_SPEC_LABELS_LOADED=1
}

label_exists() {
  local target="$1"
  load_existing_labels
  printf '%s\n' "${ISSUE_EXISTING_LABELS[@]}" | grep -Fxq "$target"
}

ensure_label_exists() {
  local target="$1"
  if ! label_exists "$target"; then
    echo "Label '$target' does not exist. Create it or replace it before continuing." >&2
    exit 1
  fi
}

append_label_once() {
  local target="$1"
  shift || true
  local label
  for label in "$@"; do
    [[ -z "$label" ]] && continue
    if [[ "$label" == "$target" ]]; then
      printf '%s\n' "$@"
      return 0
    fi
  done

  for label in "$@"; do
    [[ -n "$label" ]] && printf '%s\n' "$label"
  done
  printf '%s\n' "$target"
}

join_labels_csv() {
  local labels=()
  local label
  for label in "$@"; do
    [[ -n "$label" ]] && labels+=("$label")
  done

  local joined=""
  for label in "${labels[@]}"; do
    if [[ -n "$joined" ]]; then
      joined+=","
    fi
    joined+="$label"
  done

  printf '%s\n' "$joined"
}

body_looks_like_spec() {
  local body="$1"
  local normalized
  local non_empty_lines

  normalized="$(printf '%s' "$body" | tr -d '\r')"
  normalized="${normalized#"${normalized%%[![:space:]]*}"}"
  normalized="${normalized%"${normalized##*[![:space:]]}"}"

  if [[ -z "$normalized" || "$normalized" == "(auto)" ]]; then
    return 1
  fi

  non_empty_lines="$(printf '%s\n' "$normalized" | awk 'NF { count++ } END { print count + 0 }')"
  if (( non_empty_lines < 2 )); then
    return 1
  fi

  if printf '%s\n' "$normalized" | grep -Eq '^(#{1,6}[[:space:]]|[-*][[:space:]]|\d+\.[[:space:]]|[-*][[:space:]]\[[ xX]\][[:space:]]|>[[:space:]]|```)' ; then
    return 0
  fi

  return 1
}
