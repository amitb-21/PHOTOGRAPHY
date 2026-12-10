#!/usr/bin/env bash
# The checks run after every build step, kept small enough for a laptop.
#   bash scripts/suite.sh                    everything
#   bash scripts/suite.sh checks             deps, map, lint, typecheck, unit tests
#   bash scripts/suite.sh site admin done    browser tests (any of the three)
#   bash scripts/suite.sh site:pixel-7       the site tests in one other browser or phone (a Playwright project)
# Needs Node 22 on the PATH. Logs: tmp/suite/ (git-ignored).
#
# Memory safety:
#  - however the run ends (pass, fail, Ctrl+C, error), the workerd / wrangler / vitest / playwright processes it
#    started are stopped, and counted. A run that was killed outright is cleaned up at the start of the next one.
#  - unit tests run one package at a time with at most 2 workers
#  - no browser tests start with less than 3 GB of memory free
set -u
cd "$(dirname "$0")/.." || exit 1
REPO_NAME=$(basename "$PWD")
LOGS=tmp/suite
MARK="$LOGS/running-since"
MIN_FREE_MB=3072
FAILED=0
mkdir -p "$LOGS"

ps_run() { powershell.exe -NoProfile -NonInteractive -Command "$1" 2>/dev/null | tr -d '\r'; }

# Stops what was started at or after $1 (an ISO time): project node/workerd/esbuild and Playwright's own browsers.
# Never the everyday Chrome, which lives elsewhere. Prints how many.
stop_since() {
  ps_run "\$since = [datetime]::Parse('$1')
    \$own = Get-CimInstance Win32_Process | Where-Object {
      \$_.CreationDate -ge \$since -and (
        (\$_.Name -match '^(node|workerd|esbuild)' -and ((\$_.CommandLine + \$_.ExecutablePath) -match '$REPO_NAME|workerd|wrangler|vitest|playwright')) -or
        \$_.ExecutablePath -like '*ms-playwright*') }
    \$n = 0
    foreach (\$p in \$own) { try { Stop-Process -Id \$p.ProcessId -Force -ErrorAction Stop; \$n++ } catch {} }
    \$n"
}

cleanup() {
  [ -f "$MARK" ] || return 0
  echo "suite: stopped $(stop_since "$(cat "$MARK")") leftover process(es)"
  rm -f "$MARK"
}

if [ -f "$MARK" ]; then
  echo "suite: the last run did not finish."
  cleanup
fi
ps_run "(Get-Date).ToString('o')" >"$MARK"
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

free_mb() { ps_run '[int]((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1024)'; }

checks() {
  pnpm deps:graph >"$LOGS/deps.log" 2>&1 || { echo "deps:graph failed"; FAILED=1; }
  if pnpm deps:check >"$LOGS/deps.log" 2>&1; then echo "deps: ok"; else echo "deps: FAILED"; tail -15 "$LOGS/deps.log"; FAILED=1; fi
  if pnpm map:check >"$LOGS/map.log" 2>&1; then echo "map: ok"; else echo "map: FAILED"; tail -15 "$LOGS/map.log"; FAILED=1; fi
  if pnpm lint >"$LOGS/lint.log" 2>&1; then echo "lint: ok"; else echo "lint: FAILED"; FAILED=1; fi
  grep -E 'problems| warning | error |\[warn\]' "$LOGS/lint.log" | head -8
  if pnpm -r --workspace-concurrency=1 --if-present typecheck >"$LOGS/typecheck.log" 2>&1; then
    echo "typecheck: ok"
  else
    echo "typecheck: FAILED"; grep -E 'error TS|- error' "$LOGS/typecheck.log" | head -8; FAILED=1
  fi
  if pnpm test >"$LOGS/unit.log" 2>&1; then echo "unit: ok"; else echo "unit: FAILED"; FAILED=1; fi
  grep -E 'Tests +[0-9]' "$LOGS/unit.log" | grep -oE '[0-9]+ passed' | awk '{s+=$1} END {print "unit passed: " s}'
  grep -E ' FAIL |timed out|[0-9]+ failed' "$LOGS/unit.log" | head -10
}

e2e() { # $1 = suite name, $2 = log name, the rest = Playwright arguments
  local suite=$1 name=$2 free
  shift 2
  free=$(free_mb)
  if [ "${free:-0}" -lt "$MIN_FREE_MB" ]; then
    echo "$name: NOT STARTED, only ${free:-?} MB of memory free (needs $MIN_FREE_MB)"
    exit 3
  fi
  if pnpm --filter web test:e2e "$suite" "$@" --workers=1 >"$LOGS/$name.log" 2>&1; then
    echo "$name: ok (${free} MB free at start)"
  else
    echo "$name: FAILED"; FAILED=1
  fi
  grep -E '^\s+[0-9]+ (passed|failed|flaky|skipped)' "$LOGS/$name.log"
  grep -E 'EBUSY' "$LOGS/$name.log" | head -1
  grep -E -A12 '^  [0-9]\) ' "$LOGS/$name.log" | grep -vE 'attachment|─|test-results|^\s*$' | head -30 | cut -c1-200
  echo "suite: stopped $(stop_since "$(cat "$MARK")") process(es) after $name"
}

[ $# -eq 0 ] && set -- checks site admin done
for part in "$@"; do
  case $part in
    checks) checks ;;
    site) e2e site site --project=desktop-chrome --project=reduced-motion --project=no-js ;;
    site:*) e2e site "site-${part#site:}" --project="${part#site:}" ;;
    admin) e2e admin admin --project=desktop-chrome ;;
    done) e2e done-when done-when --project=desktop-chrome ;;
    *) echo "unknown part: $part"; exit 2 ;;
  esac
done
exit $FAILED
