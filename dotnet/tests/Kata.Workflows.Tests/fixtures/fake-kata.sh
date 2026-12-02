#!/usr/bin/env sh
# Cross-platform fake kata CLI fixture for Kata.Workflows.Tests (POSIX sibling of fake-kata.cmd).
# Controlled via KATA_FAKE_MODE (default: "completed-with-verdict"):
#   - completed-with-verdict : emits run.diff + run.completed NDJSON, writes result.json, exits 0
#   - completed-no-verdict   : emits run.completed NDJSON without writing result.json, exits 0
#   - require-stdin-eof      : reads stdin until EOF (proving launcher closed stdin), exits 123
#   - validate-invalid       : for `validate`, prints errors to stderr and exits 1
#   - validate-error         : for `validate`, prints parse error to stderr and exits 2
cmd="$1"
mode="${KATA_FAKE_MODE:-completed-with-verdict}"

if [ "$cmd" = "validate" ]; then
  case "$mode" in
    validate-invalid)
      echo "error: task must not be empty" >&2
      echo "error: leash.max_turns must be >= 1" >&2
      exit 1
      ;;
    validate-error)
      echo "error: failed to parse run-spec JSON" >&2
      exit 2
      ;;
    *)
      echo "ok: $2 valid"
      exit 0
      ;;
  esac
fi

case "$mode" in
  completed-no-verdict)
    echo '{"type":"run.started","spec":"test","model":"sonnet","workdir":".","isolation":"none"}'
    echo '{"type":"run.completed","exit_code":0,"is_error":false,"num_turns":2,"cost_usd":0.04,"duration_ms":1250,"result":"all checks green"}'
    exit 0
    ;;
  require-stdin-eof)
    # Blocks forever if stdin was NOT closed; returns immediately when launcher closes stdin.
    cat >/dev/null
    echo '{"type":"run.error","message":"nobody answered ask.requested","exit_code":123,"cost_usd":0.01,"duration_ms":300}'
    exit 123
    ;;
  *)
    cat > result.json <<'EOF'
{"severity":"high","recommendedAction":"escalate"}
EOF
    echo '{"type":"run.diff","worktree":"/tmp/wt","branch":"kata/test-1","files":[{"status":"M","path":"src/lib.rs"}],"insertions":10,"deletions":3,"by_type":[{"file_type":"rs","files":1,"insertions":10,"deletions":3}]}'
    echo '{"type":"run.completed","exit_code":0,"is_error":false,"num_turns":4,"cost_usd":0.12,"duration_ms":3400,"result":"triage complete"}'
    exit 0
    ;;
esac
