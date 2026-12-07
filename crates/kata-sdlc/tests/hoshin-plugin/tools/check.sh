#!/bin/sh
# Runs one of the hoshin checks with whatever this machine has: Node 22.18 or later, else Bun.
#   check.sh context|intent|spec|plan|build|review <arguments for that check>
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
kind=$1
shift
case "$kind" in context|intent|spec|plan|build|review) ;; *) echo "usage: check.sh context|intent|spec|plan|build|review <arguments>" >&2; exit 2 ;; esac
if command -v node >/dev/null 2>&1; then exec node "$here/check-$kind.ts" "$@"; fi
if command -v bun >/dev/null 2>&1; then exec bun "$here/check-$kind.ts" "$@"; fi
echo "hoshin check: needs Node 22.18 or later, or Bun; the check did not run" >&2
case "$1" in --hook) exit 0 ;; *) exit 2 ;; esac
