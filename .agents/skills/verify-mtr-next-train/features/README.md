# MTR Next Train verification map

This directory is the maintained source for verifying the user-facing commuter behavior of `mtr-next-train`. Read this index before driving the app, then follow the matching feature recipe.

## Baseline preconditions

- Run `python3 build_data.py` and `node --test tests/schedule.test.js` first.
- Launch an isolated HTTP server bound to `127.0.0.1` on `${MTR_VERIFY_PORT:-18765}` (never port `8000`).
- Record the server PID in `/tmp/mtr-next-train-verify-${MTR_VERIFY_PORT:-18765}.pid`.
- Run `.agents/skills/verify-mtr-next-train/scripts/doctor.sh` and require `DOCTOR_OK` before driving.
- Never drive a server instance that was not started by this verification run.

## Driving conventions

- Launch headless Chrome Playwright with `color_scheme="light"` so screenshots remain readable and deterministic.
- Prefer semantic selectors (`data-line`, `data-sta`, `data-pin`, `data-xfer-line`, `data-xfer-sta`, `data-dir`, `data-alert-code`, `aria-pressed`, `aria-expanded`, `#pinBtn`, `#xferPeekBtn`, `#refreshBtn`) over DOM index positions.
- Mock MTR responses exclusively at the browser network boundary (`page.route("https://rt.data.gov.hk/v1/transport/mtr/getSchedule.php*", ...)`).
- Same-origin `#line=...&sta=...` navigations fire `hashchange` asynchronously without reloading the document; wait on target DOM locators (e.g. `#dirs .dir-card[data-dir="..."]` or `#refreshBtn:not([disabled])`) rather than relying on `goto(..., wait_until="networkidle")`.
- Perform at most one unmocked read-only live probe per verification pass to stay polite to `rt.data.gov.hk`.
- Preserve all proof files in `/tmp/verify-mtr-next-train-evidence/` across server teardown.

## Proof and skip reporting

- Every feature proof requires zero `pageerror` exceptions and zero `console.error` logs.
- UI proof pairs rendered DOM text assertions with light-mode PNG screenshots in `/tmp/verify-mtr-next-train-evidence/`.
- Persistence proof requires a real `page.reload()` confirming `localStorage` state survives reload.
- Report any unreachable path with the exact command attempted and the unmet precondition.

## Feature entry contract

Each feature file starts with an H1 title and one summary paragraph, followed by four H2 sections in exact order:

1. `Sub-features`
2. `How to get to it (user POV)`
3. `Driving it with Playwright & verify helpers`
4. `Gotchas`

## Features

- [Live arrivals, branches, and termini](./live-arrivals-and-branches.md) covers 2-tap line/station lookup, HKT clock, `POA`/`LHP` and `LOW`/`LMC` branches, East Rail `經馬場` and `開出` labels, short-turns, and single-direction termini.
- [Disruptions, clock skew, and late-night close](./disruptions-and-late-night.md) covers stacked `status=0` + `isdelay="Y"` alerts, HTML/URL sanitization, post-midnight empty `UP`/`DOWN` states, feed-lag notices, and HTTP 429 stale-card retention.
- [Interchange switching and transfer feasibility](./interchange-transfer-feasibility.md) covers 1-tap same-code and cross-station subway switching (`CEN↔HOK`, `TST↔ETS`) plus `⏱ 轉乘對比` transfer verdicts (`可接駁`, `緊迫轉乘`, `趕唔切尾班接駁`).
- [Pinned commutes and deep links](./pinned-commutes-and-deeplinks.md) covers `★ 常用車站` pin/unpin persistence across reload, `#line=...&sta=...` URL routing, and `hashchange` crash protection.
