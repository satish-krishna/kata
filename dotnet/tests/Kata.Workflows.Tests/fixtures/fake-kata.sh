#!/usr/bin/env sh
# Cross-platform fake kata CLI fixture for Kata.Workflows.Tests (POSIX sibling of fake-kata.cmd).
# Controlled via KATA_FAKE_MODE (default: "completed-with-verdict"):
#   - completed-with-verdict : emits run.diff + run.completed NDJSON, writes result.json, exits 0
#   - completed-no-verdict   : emits run.completed NDJSON without writing result.json, exits 0
#   - require-stdin-eof      : reads stdin until EOF (proving launcher closed stdin), exits 123
#   - validate-invalid       : for `validate`, prints errors to stderr and exits 1
#   - validate-error         : for `validate`, prints parse error to stderr and exits 2
#   - ask                    : emits ask.requested, waits for `answer q1 <json>`, echoes ask.answered
#   - permission             : emits permission.requested, waits for `decide p1 allow|deny [reason]`
#   - say                    : waits for `say <id> <json-string>`, emits message.sent
#   - wait-for-cancel        : emits run.started, waits for `cancel`, emits run.cancelled, exits 130
#   - ignore-cancel          : emits run.started and sleeps, ignoring stdin (forces a kill)
#   - chatty                 : emits 3000 assistant.text events, then run.completed
#   - preview-error          : for `preview`, prints a load error to stderr and exits 2
#   (`preview` in any other mode prints a preview object with one skill and exits 0)
#   - changes-refused        : for `changes`, prints a refusal to stderr and exits 1
#   (`changes` in any other mode prints {"verb":..., "args":[...]} echoing its arguments and exits 0)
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

if [ "$cmd" = "preview" ]; then
  if [ "$mode" = "preview-error" ]; then
    echo "error: failed to parse run-spec JSON" >&2
    exit 2
  fi
  echo '{"items":[{"id":"skill:triage","kind":"skill","name":"triage","source":"project","on":true}],"settings":{},"env":{},"missing":[],"problems":[]}'
  exit 0
fi

if [ "$cmd" = "changes" ]; then
  if [ "$mode" = "changes-refused" ]; then
    echo "error: the change does not offer AcceptSpec where it stands now" >&2
    exit 1
  fi
  shift
  verb="$1"
  args=""
  for a in "$@"; do
    a=$(printf '%s' "$a" | sed 's/\\/\\\\/g; s/"/\\"/g')
    if [ -n "$args" ]; then args="$args,"; fi
    args="$args\"$a\""
  done
  stdin=""
  if [ "$verb" = "ticket" ] && [ "$2" = "login" ]; then stdin=$(cat); fi
  printf '{"verb":"%s","args":[%s],"tickets":"%s","email":"%s","stdin":"%s"}\n' "$verb" "$args" "${KATA_TICKETS_ENABLED:-}" "${KATA_JIRA_EMAIL:-}" "$stdin"
  exit 0
fi

started='{"type":"run.started","spec":"test","model":"sonnet","workdir":".","isolation":"none"}'
nobody='{"type":"run.error","message":"nobody answered","exit_code":123,"cost_usd":null,"duration_ms":10}'

case "$mode" in
  ask)
    echo "$started"
    echo '{"type":"ask.requested","id":"q1","questions":[{"kind":"select","header":"Auth","question":"Which auth scheme?","options":[{"label":"JWT","description":"Stateless tokens"},{"label":"OAuth"}],"multi_select":false,"optional":false},{"kind":"text","header":"Notes","question":"Anything else?","optional":true,"placeholder":"optional"}]}'
    if ! IFS= read -r line; then echo "$nobody"; exit 123; fi
    verb=${line%% *}; rest=${line#* }; id=${rest%% *}; payload=${rest#* }
    if [ "$verb" != "answer" ] || [ "$id" != "q1" ]; then echo "$nobody"; exit 123; fi
    printf '%s\n' "{\"type\":\"ask.answered\",\"id\":\"q1\",\"answers\":$payload}"
    echo '{"type":"run.completed","exit_code":0,"is_error":false,"num_turns":3,"cost_usd":0.02,"duration_ms":900,"result":"answered"}'
    exit 0
    ;;
  permission)
    echo "$started"
    echo '{"type":"permission.requested","id":"p1","tool":"Bash","input_summary":"rm -rf build"}'
    if ! IFS= read -r line; then echo "$nobody"; exit 123; fi
    verb=${line%% *}; rest=${line#* }; id=${rest%% *}; rest=${rest#"$id"}; rest=${rest# }
    decision=${rest%% *}; reason=""
    case "$rest" in *" "*) reason=${rest#* } ;; esac
    if [ "$verb" != "decide" ] || [ "$id" != "p1" ]; then echo "$nobody"; exit 123; fi
    if [ "$decision" = "allow" ]; then allow=true; else allow=false; fi
    printf '%s\n' "{\"type\":\"permission.decided\",\"id\":\"p1\",\"tool\":\"Bash\",\"input_summary\":\"rm -rf build\",\"allow\":$allow,\"decided_by\":\"operator\",\"message\":\"$reason\"}"
    echo '{"type":"run.completed","exit_code":0,"is_error":false,"num_turns":2,"cost_usd":0.01,"duration_ms":500,"result":"decided"}'
    exit 0
    ;;
  say)
    echo "$started"
    if ! IFS= read -r line; then echo "$nobody"; exit 123; fi
    verb=${line%% *}; rest=${line#* }; id=${rest%% *}; payload=${rest#* }
    printf '%s\n' "{\"type\":\"message.sent\",\"id\":\"$id\",\"text\":$payload,\"sent_at\":1790000000000}"
    echo '{"type":"run.completed","exit_code":0,"is_error":false,"num_turns":1,"cost_usd":0.01,"duration_ms":100,"result":"heard"}'
    exit 0
    ;;
  wait-for-cancel)
    echo "$started"
    while IFS= read -r line; do
      if [ "$line" = "cancel" ]; then
        echo '{"type":"run.cancelled","exit_code":130,"cost_usd":null,"duration_ms":50}'
        exit 130
      fi
    done
    exit 0
    ;;
  ignore-cancel)
    echo "$started"
    exec sleep 60
    ;;
  chatty)
    i=0
    while [ $i -lt 3000 ]; do
      echo "{\"type\":\"assistant.text\",\"text\":\"line $i\"}"
      i=$((i + 1))
    done
    echo '{"type":"run.completed","exit_code":0,"is_error":false,"num_turns":1,"cost_usd":0.01,"duration_ms":100,"result":"chatty done"}'
    exit 0
    ;;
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
