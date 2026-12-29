# Pinned commutes and deep links

Pinned commutes and deep links let daily riders save up to 8 frequent stations or station + direction pairs (`★ 常用 · Favorites`) for 1-tap launch, highlight and reorder a preferred direction without hiding the opposite direction, auto-restore the last-used station and direction on load, bookmark `#line=<LINE>&sta=<STA>` (with optional `&dir=UP|DOWN`) URLs, and edit or clear URL hashes without triggering runtime crashes or stale in-flight fetches.

## Sub-features

- `direction-preference` lets commuters pick `雙向 Both`, `UP`, or `DOWN` via `#dirBar`; moves the preferred direction card first with highlight (`data-preferred="true"`) while keeping the opposite direction visible, and saves `{ line, sta, dir }` to `localStorage["mtr-next-last"]`.
- `pin-toggle` pins and unpins the active station or station+direction via `#pinBtn` (`☆ 收藏` / `☆ 收藏此方向` ↔ `★ 已收藏` / `★ 已收藏此方向`), or pins a specific direction directly from a direction card's `.dir-pin-btn`, updating `#pinSection`.
- `pin-persist` persists pinned stations and station+direction pairs in `localStorage["mtr-next-pins"]` across full browser reloads, migrating legacy `{ line, sta }` entries seamlessly.
- `pin-jump` jumps directly to any pinned `LINE-STA` or `LINE-STA-DIR` entry in one tap from `#pinChips`, and unpins via `.pin-del[data-unpin]`.
- `deeplink-hashchange` handles direct loads (explicit hash always wins over saved last-used), optional `&dir=UP|DOWN`, lowercase hash edits (`#line=tml&sta=tum`), partial line hashes (`#line=ISL`), and empty hash clears (`#`) without uncaught exceptions.
- `abort-race-guard` aborts in-flight station fetches when the user rapidly switches stations so older responses never paint under the newer station header.

## How to get to it (user POV)

- Select any station, optionally pick a preferred direction in `#dirBar` (e.g. `▼ 往 香港`), and tap `☆ 收藏` / `☆ 收藏此方向` beside the station title (or `☆` on a direction card header), then tap any pill under `★ 常用 · Favorites` at the top of the page.
- Reopen `/` with no hash to restore your last-used station and direction; open `#line=<LINE>&sta=<STA>` (or `&dir=UP|DOWN`) to override with an explicit bookmark.

## Driving it with Playwright & verify helpers

Preconditions:

- `doctor.sh` reports `DOCTOR_OK` on `http://127.0.0.1:18765`.

- **Pin a station.** Navigate to `/#line=TCL&sta=HOK` and click `#pinBtn`. Assert `#pinBtn` has `aria-pressed="true"` and text `★ 已收藏`, and `#pinChips button[data-pin="TCL-HOK"]` is visible.
- **Pin station + direction & reorder.** Select `TCL` → `TSY`, click `#dirBar button[data-dir-pref="DOWN"]`, verify `DOWN` card renders first and `UP` remains second, click `#pinBtn`, and confirm `#pinChips button[data-pin="TCL-TSY-DOWN"]` persists across reload.
- **Verify last-used restore & hash precedence.** Visit `/` and assert `TCL-TSY` (`DOWN` preferred) restores automatically; then visit `/#line=EAL&sta=SHT` and assert the explicit hash wins while Favorites stay accessible.
- **Verify mobile 390px layout & `hashchange` safety.** Check `scrollWidth <= clientWidth` and `>=44px` tap targets at `390x844`, and execute `location.hash = '#line=ISL'` followed by `location.hash = ''` asserting `#result` hides cleanly with `0` `pageerror`s.

## Gotchas

- On initial page load with an empty URL hash (`/`), the app restores the last viewed station and direction from `localStorage["mtr-next-last"]`; on an explicit in-session `hashchange` to `""` or `#`, it clears the selection to Step 1 instead of snapping back to `localStorage`.
- `verify_e2e.py` covering all four feature files runs via `/opt/homebrew/bin/python3 .agents/skills/verify-mtr-next-train/scripts/verify_e2e.py --base-url http://127.0.0.1:18765 --evidence-dir /tmp/verify-mtr-next-train-evidence`.
