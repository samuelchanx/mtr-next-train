---
name: verify-mtr-next-train
description: "Drive and verify the MTR Next Train static web app (index.html, schedule.js, data.js) via an isolated localhost HTTP server and headless Chrome Playwright against mocked getSchedule.php edge-case fixtures and a single read-only live MTR probe. Use when changing index.html, schedule.js, build_data.py, or mtr_lines_and_stations.csv."
---

# Verify MTR Next Train

`mtr-next-train` is a zero-build static web app (`index.html` + `schedule.js` + generated `data.js`) that calls `https://rt.data.gov.hk/v1/transport/mtr/getSchedule.php` directly over CORS. Verification runs two layers:

1. Fast Node contract + 500-seed fuzz suite (`node --test tests/schedule.test.js`).
2. Real browser UI verification in headless Chrome Playwright against an isolated localhost static server, exercising mocked MTR edge-case fixtures at the network boundary plus one read-only live MTR schedule request.

Read [`features/README.md`](./features/README.md) before driving individual journeys.

## Launch

Always bind `127.0.0.1` on a dedicated verification port (default `18765`, never `8000` which may be occupied by another host static server) and record the server PID in `/tmp`:

```bash
PORT="${MTR_VERIFY_PORT:-18765}"
PID_FILE="/tmp/mtr-next-train-verify-${PORT}.pid"
LOG_FILE="/tmp/mtr-next-train-verify-${PORT}.log"

python3 build_data.py
node --test tests/schedule.test.js

python3 -m http.server "$PORT" --bind 127.0.0.1 >"$LOG_FILE" 2>&1 &
echo $! >"$PID_FILE"

.agents/skills/verify-mtr-next-train/scripts/doctor.sh --port "$PORT" --pid-file "$PID_FILE"
```

The instance is ready only when `doctor.sh` prints `DOCTOR_OK` and exits `0`.

## Doctor

Run this read-only health check before the first drive and after any surprising failure:

```bash
.agents/skills/verify-mtr-next-train/scripts/doctor.sh --port "${MTR_VERIFY_PORT:-18765}" --pid-file "/tmp/mtr-next-train-verify-${MTR_VERIFY_PORT:-18765}.pid"
```

`doctor.sh` verifies:
- `index.html`, `schedule.js`, `data.js`, `build_data.py`, and `mtr_lines_and_stations.csv` exist and pass `node --check`.
- The recorded PID is alive and owns `127.0.0.1:$PORT`.
- `GET /index.html`, `GET /schedule.js`, and `GET /data.js` return HTTP `200` with expected app markers (`MTR 下一班車`, `normalizeScheduleResponse`, `MTR_STATION_META`).

## Drive

Prefer stable semantic attributes and IDs over positional selectors:

- **Pinned bar:** `#pinSection`, `#pinChips button.chip[data-pin="<LINE>-<STA>"]`, `#pinBtn[aria-pressed]`
- **Line picker:** `#lineChips button.chip[data-line="<LINE>"]`
- **Station picker:** `#stationGrid button.stn[data-sta="<STA>"]`
- **Result header:** `#result`, `#lineBadge`, `#stnTitle`, `#clock`, `#dataTime`, `#refreshBtn`
- **Interchange controls:** `#xfer button.xfer-chip[data-xfer-line="<LINE>"][data-xfer-sta="<STA>"]`, `#xferPeekBtn[aria-expanded]`, `#xferPanel`, `#xferPanel .xfer-base[data-arrival-min]`, `#xferPanel .xfer-row[data-xfer-dir]`
- **Alerts & errors:** `#banner .banner-item[data-alert-code="DELAY"|"ARRANGEMENT"|"NOTICE"|"STALE"]`, `#error[role="alert"]`
- **Directions & trains:** `#dirs .dir-card[data-dir="UP"|"DOWN"]`, `.dir-title`, `.dir-dests`, `.last-train-note`, `.train`, `.tag-rac`, `.tag-short`, `.tag-branch`

To run the full automated browser verification pass (all four mapped features against deterministic network-boundary fixtures plus one read-only live MTR probe):

```bash
/opt/homebrew/bin/python3 .agents/skills/verify-mtr-next-train/scripts/verify_e2e.py \
  --base-url "http://127.0.0.1:${MTR_VERIFY_PORT:-18765}" \
  --evidence-dir "/tmp/verify-mtr-next-train-evidence"
```

If `/opt/homebrew/bin/python3` is absent on another host, invoke `python3` from an environment with `playwright` installed and Google Chrome available (`channel="chrome"`).

## Evidence

All proof artifacts are written to `/tmp/verify-mtr-next-train-evidence/` and must survive cleanup:

- `verification-report.json` — machine-readable pass/fail assertions, console/pageerror counts (must be `0`), DOM state checks, and the live MTR wire response metadata.
- `live-browser-probe-TKL-TKO.json` — raw JSON body captured from the real browser CORS request to `rt.data.gov.hk`.
- `01-branches-tkl-tko.png` — `TKL-TKO` multi-terminal branches (`寶琳／康城`), short-turn (`調景嶺`), and late-night notice.
- `02-eal-racecourse-shortturn.png` — `EAL-SHT` `經馬場` (`route="RAC"`), `開出` (`timeType="D"`), and short-turn `紅磡`.
- `03-midnight-closed-eal-low.png` — single-direction terminus post-midnight empty array (`尾班車已過`).
- `04-disruption-stacked-banners.png` — stacked `isdelay="Y"` + `status=0` special arrangement banner with escaped text and validated link.
- `05-interchange-feasibility-kot.png` — `⏱ 轉乘對比` panel at `EAL-KOT` showing transfer verdicts.
- `06-live-mtr-probe-tkl-tko.png` — real unmocked live MTR schedule render.

Proof standards:
- Mock only at the browser network boundary (`page.route("https://rt.data.gov.hk/v1/transport/mtr/getSchedule.php*", ...)`), never by mutating internal JS state or adding test-only query backdoors.
- Always run at least one unmocked read-only live request against `rt.data.gov.hk` (do not loop or load-test; respect MTR's HTTP 429 rate limit).
- Assert zero `pageerror` events and zero `console.error` messages.

## Cleanup

Kill only the HTTP server PID started by this verification run and verify that evidence files remain on disk:

```bash
PORT="${MTR_VERIFY_PORT:-18765}"
PID_FILE="/tmp/mtr-next-train-verify-${PORT}.pid"
if [ -f "$PID_FILE" ]; then
  PID="$(cat "$PID_FILE")"
  if kill -0 "$PID" 2>/dev/null; then
    kill "$PID" 2>/dev/null || true
    wait "$PID" 2>/dev/null || true
  fi
  rm -f "$PID_FILE"
fi
ls -la /tmp/verify-mtr-next-train-evidence/verification-report.json
```

Never run `pkill -f http.server`, because other local preview servers may share `python3 -m http.server` on other ports.

## Helpers

- `.agents/skills/verify-mtr-next-train/scripts/doctor.sh --port <PORT> [--pid-file <PATH>]` — executable read-only health check.
- `.agents/skills/verify-mtr-next-train/scripts/verify_e2e.py --base-url <URL> --evidence-dir <DIR>` — executable Playwright Chrome runner covering all mapped features + 1 live MTR probe.
