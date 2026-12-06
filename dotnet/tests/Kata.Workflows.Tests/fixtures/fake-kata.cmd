@echo off
setlocal EnableDelayedExpansion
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

if "%cmd%"=="preview" (
  if "%mode%"=="preview-error" (
    echo error: failed to parse run-spec JSON 1>&2
    exit /b 2
  )
  echo {"items":[{"id":"skill:triage","kind":"skill","name":"triage","source":"project","on":true}],"settings":{},"env":{},"missing":[],"problems":[]}
  exit /b 0
)

if "%cmd%"=="changes" (
  if "%mode%"=="changes-refused" (
    echo error: the change does not offer AcceptSpec where it stands now 1>&2
    exit /b 1
  )
  echo {"verb":"%~2"}
  exit /b 0
)

set "started={"type":"run.started","spec":"test","model":"sonnet","workdir":".","isolation":"none"}"
set "nobody={"type":"run.error","message":"nobody answered","exit_code":123,"cost_usd":null,"duration_ms":10}"
if "%mode%"=="ask" goto :mode_ask
if "%mode%"=="permission" goto :mode_permission
if "%mode%"=="say" goto :mode_say
if "%mode%"=="wait-for-cancel" goto :mode_wait_for_cancel
if "%mode%"=="ignore-cancel" goto :mode_ignore_cancel
if "%mode%"=="chatty" goto :mode_chatty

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

:mode_ask
echo !started!
echo {"type":"ask.requested","id":"q1","questions":[{"kind":"select","header":"Auth","question":"Which auth scheme?","options":[{"label":"JWT","description":"Stateless tokens"},{"label":"OAuth"}],"multi_select":false,"optional":false},{"kind":"text","header":"Notes","question":"Anything else?","optional":true,"placeholder":"optional"}]}
set "line="
set /p "line="
if not defined line (
  echo !nobody!
  exit /b 123
)
for /f "tokens=1,2,* delims= " %%a in ("!line!") do (
  set "verb=%%a"
  set "id=%%b"
  set "payload=%%c"
)
if not "!verb!"=="answer" (
  echo !nobody!
  exit /b 123
)
echo {"type":"ask.answered","id":"q1","answers":!payload!}
echo {"type":"run.completed","exit_code":0,"is_error":false,"num_turns":3,"cost_usd":0.02,"duration_ms":900,"result":"answered"}
exit /b 0

:mode_permission
echo !started!
echo {"type":"permission.requested","id":"p1","tool":"Bash","input_summary":"rm -rf build"}
set "line="
set /p "line="
if not defined line (
  echo !nobody!
  exit /b 123
)
set "reason="
for /f "tokens=1,2,3,* delims= " %%a in ("!line!") do (
  set "verb=%%a"
  set "decision=%%c"
  set "reason=%%d"
)
set "allow=false"
if "!decision!"=="allow" set "allow=true"
echo {"type":"permission.decided","id":"p1","tool":"Bash","input_summary":"rm -rf build","allow":!allow!,"decided_by":"operator","message":"!reason!"}
echo {"type":"run.completed","exit_code":0,"is_error":false,"num_turns":2,"cost_usd":0.01,"duration_ms":500,"result":"decided"}
exit /b 0

:mode_say
echo !started!
set "line="
set /p "line="
if not defined line (
  echo !nobody!
  exit /b 123
)
for /f "tokens=1,2,* delims= " %%a in ("!line!") do (
  set "id=%%b"
  set "payload=%%c"
)
echo {"type":"message.sent","id":"!id!","text":!payload!,"sent_at":1790000000000}
echo {"type":"run.completed","exit_code":0,"is_error":false,"num_turns":1,"cost_usd":0.01,"duration_ms":100,"result":"heard"}
exit /b 0

:mode_wait_for_cancel
echo !started!
:wait_loop
set "line="
set /p "line="
if not defined line exit /b 0
if "!line!"=="cancel" (
  echo {"type":"run.cancelled","exit_code":130,"cost_usd":null,"duration_ms":50}
  exit /b 130
)
goto :wait_loop

:mode_ignore_cancel
echo !started!
ping -n 61 127.0.0.1 >nul
exit /b 0

:mode_chatty
for /l %%i in (0,1,2999) do echo {"type":"assistant.text","text":"line %%i"}
echo {"type":"run.completed","exit_code":0,"is_error":false,"num_turns":1,"cost_usd":0.01,"duration_ms":100,"result":"chatty done"}
exit /b 0
