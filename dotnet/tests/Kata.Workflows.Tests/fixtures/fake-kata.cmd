@echo off
setlocal
set "cmd=%~1"
set "mode=%KATA_FAKE_MODE%"
if "%mode%"=="" set "mode=completed-with-verdict"

if "%cmd%"=="validate" (
  if "%mode%"=="validate-invalid" (
    echo error: task must not be empty 1>&2
    echo error: leash.max_turns must be ^>= 1 1>&2
    exit /b 1
  )
  if "%mode%"=="validate-error" (
    echo error: failed to parse run-spec JSON 1>&2
    exit /b 2
  )
  echo ok: %~2 valid
  exit /b 0
)

if "%mode%"=="completed-no-verdict" (
  echo {"type":"run.started","spec":"test","model":"sonnet","workdir":".","isolation":"none"}
  echo {"type":"run.completed","exit_code":0,"is_error":false,"num_turns":2,"cost_usd":0.04,"duration_ms":1250,"result":"all checks green"}
  exit /b 0
)

if "%mode%"=="require-stdin-eof" (
  findstr "^" >nul 2>nul
  echo {"type":"run.error","message":"nobody answered ask.requested","exit_code":123,"cost_usd":0.01,"duration_ms":300}
  exit /b 123
)

> result.json (
  echo {"severity":"high","recommendedAction":"escalate"}
)
echo {"type":"run.diff","worktree":"/tmp/wt","branch":"kata/test-1","files":[{"status":"M","path":"src/lib.rs"}],"insertions":10,"deletions":3,"by_type":[{"file_type":"rs","files":1,"insertions":10,"deletions":3}]}
echo {"type":"run.completed","exit_code":0,"is_error":false,"num_turns":4,"cost_usd":0.12,"duration_ms":3400,"result":"triage complete"}
exit /b 0
