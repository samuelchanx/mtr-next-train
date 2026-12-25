#!/usr/bin/env bash
# Read-only health check for a local MTR Next Train verification server.
# Usage: .agents/skills/verify-mtr-next-train/scripts/doctor.sh --port 18765 [--pid-file /tmp/mtr-next-train-verify-18765.pid]
set -euo pipefail

PORT="18765"
PID_FILE=""

while [ "$#" -gt 0 ]; do
  case "$1" in
    --port)
      PORT="$2"
      shift 2
      ;;
    --pid-file)
      PID_FILE="$2"
      shift 2
      ;;
    *)
      printf 'Unknown argument: %s\n' "$1" >&2
      exit 2
      ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../../../.." && pwd)"

for req in index.html schedule.js data.js build_data.py mtr_lines_and_stations.csv; do
  if [ ! -s "$REPO_ROOT/$req" ]; then
    printf 'DOCTOR_FAIL: missing or empty %s\n' "$req" >&2
    exit 1
  fi
done

if command -v node >/dev/null 2>&1; then
  node --check "$REPO_ROOT/data.js"
  node --check "$REPO_ROOT/schedule.js"
fi

if [ -n "$PID_FILE" ]; then
  if [ ! -f "$PID_FILE" ]; then
    printf 'DOCTOR_FAIL: pid file %s not found\n' "$PID_FILE" >&2
    exit 1
  fi
  EXPECTED_PID="$(cat "$PID_FILE")"
  if ! kill -0 "$EXPECTED_PID" 2>/dev/null; then
    printf 'DOCTOR_FAIL: recorded pid %s is not running\n' "$EXPECTED_PID" >&2
    exit 1
  fi
  if command -v lsof >/dev/null 2>&1; then
    LISTEN_PIDS="$(lsof -nP -iTCP:"$PORT" -sTCP:LISTEN -t 2>/dev/null || true)"
    if [ -n "$LISTEN_PIDS" ] && ! printf '%s\n' "$LISTEN_PIDS" | grep -qx "$EXPECTED_PID"; then
      printf 'DOCTOR_FAIL: port %s owned by %s, expected %s\n' "$PORT" "$LISTEN_PIDS" "$EXPECTED_PID" >&2
      exit 1
    fi
  fi
fi

BASE_URL="http://127.0.0.1:${PORT}"

HTML_BODY="$(curl -fsS --max-time 5 "${BASE_URL}/index.html")"
if ! printf '%s' "$HTML_BODY" | grep -q 'MTR 下一班車'; then
  printf 'DOCTOR_FAIL: /index.html missing expected title marker\n' >&2
  exit 1
fi
if ! printf '%s' "$HTML_BODY" | grep -q 'schedule.js'; then
  printf 'DOCTOR_FAIL: /index.html does not load schedule.js\n' >&2
  exit 1
fi

SCHED_BODY="$(curl -fsS --max-time 5 "${BASE_URL}/schedule.js")"
if ! printf '%s' "$SCHED_BODY" | grep -q 'normalizeScheduleResponse'; then
  printf 'DOCTOR_FAIL: /schedule.js missing normalizeScheduleResponse\n' >&2
  exit 1
fi

DATA_BODY="$(curl -fsS --max-time 5 "${BASE_URL}/data.js")"
if ! printf '%s' "$DATA_BODY" | grep -q 'MTR_STATION_META'; then
  printf 'DOCTOR_FAIL: /data.js missing MTR_STATION_META\n' >&2
  exit 1
fi

printf 'DOCTOR_OK url=%s repo=%s\n' "$BASE_URL" "$(basename "$REPO_ROOT")"
