# Pinned commutes and deep links

Pinned commutes and deep links let daily riders save up to 6 frequent line-station pairs (`★ 常用車站`) for 1-tap launch, bookmark `#line=<LINE>&sta=<STA>` URLs, and edit or clear URL hashes without triggering runtime crashes or stale in-flight fetches.

## Sub-features

- `pin-toggle` pins and unpins the active station via `#pinBtn` (`☆ 收藏` ↔ `★ 已收藏`) and updates `#pinSection`.
- `pin-persist` persists pinned stations in `localStorage["mtr-next-pins"]` across full browser reloads.
- `pin-jump` jumps directly to any pinned `LINE-STA` pair in one tap from `#pinChips`.
- `deeplink-hashchange` handles direct loads, lowercase hash edits (`#line=tml&sta=tum`), partial line hashes (`#line=ISL`), and empty hash clears (`#`) without uncaught exceptions.
- `abort-race-guard` aborts in-flight station fetches when the user rapidly switches stations so older responses never paint under the newer station header.

## How to get to it (user POV)

- Select any station and tap `☆ 收藏` beside the station title, then tap any pill under `★ 常用車站` at the top of the page.
- Open or edit `#line=<LINE>&sta=<STA>` in the browser address bar.

## Driving it with Playwright & verify helpers

Preconditions:

- `doctor.sh` reports `DOCTOR_OK` on `http://127.0.0.1:18765`.

- **Pin a station.** Navigate to `/#line=TCL&sta=HOK` and click `#pinBtn`. Assert `#pinBtn` has `aria-pressed="true"` and text `★ 已收藏`, and `#pinChips button[data-pin="TCL-HOK"]` is visible.
- **Verify reload persistence.** Run `page.reload()` and confirm `#pinChips button[data-pin="TCL-HOK"]` remains visible after reload.
- **Verify `hashchange` safety.** Navigate to `/#line=TML&sta=TUM`, then execute `location.hash = '#line=ISL'` followed by `location.hash = ''`. Assert `#result` hides cleanly and `pageerror` count remains `0`.

## Gotchas

- On initial page load with an empty URL hash (`/`), the app restores the last viewed station from `localStorage["mtr-next-last"]`; on an explicit in-session `hashchange` to `""` or `#`, it clears the selection to Step 1 instead of snapping back to `localStorage`.
- `verify_e2e.py` covering all four feature files runs via `/opt/homebrew/bin/python3 .agents/skills/verify-mtr-next-train/scripts/verify_e2e.py --base-url http://127.0.0.1:18765 --evidence-dir /tmp/verify-mtr-next-train-evidence`.
