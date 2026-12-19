#!/usr/bin/env bash
# From repo root. No real Docker invocation. Run each check separately.
set -eu
case "$1" in
  commands)
    # Disable writes from shell redirections, including to an existing -f.
    for line in 11 17; do
      cmd=$(sed -n "${line}p" projects/yaarian/README.md)
      printf '%s\n' "$cmd"
      if [[ "$cmd" == *'<task>'* ]]; then
        printf '%s\n' 'Bash parses <task> -f as input from task and output to -f' >&2
        bad=1
      fi
    done
    exit "${bad:-0}"
    ;;
  urls)
    for key in DATABASE_URL REDIS_URL LIVEKIT_URL; do
      git grep -n -w "$key" -- projects/yaarian/services/backend/src || { echo "Missing $key reader" >&2; bad=1; }
    done
    exit "${bad:-0}"
    ;;
esac
