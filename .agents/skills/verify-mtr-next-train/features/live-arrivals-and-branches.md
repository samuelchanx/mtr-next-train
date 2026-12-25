# Live arrivals, branches, and termini

Live arrivals let a commuter pick any of the 10 MTR heavy-rail lines and 98 stations to view upcoming trains, platforms, arrival or departure times in HKT (`UTC+8`), branch destinations (`寶琳／康城`, `羅湖／落馬洲`), East Rail `經馬場` diversions, short-turn badges, and single-direction terminus cards without bogus "service ended" cards.

## Sub-features

- `clock-hkt` renders the HKT (`UTC+8`) header clock immediately on load regardless of client OS timezone.
- `branch-headers` shows co-termini headers (`往 寶琳／康城` on `TKL` trunk, `往 羅湖／落馬洲` on `EAL` trunk) and branch badges.
- `eal-racecourse-timetype` badges `route: "RAC"` trains with `經馬場` and renders `開出` when `timeType` is `"D"`.
- `short-turn-badge` marks intermediate terminations (such as `調景嶺` on `TKL` or `紅磡` / `上水` on `EAL`) with `短途`.
- `terminus-single-card` renders only the valid departing direction at all 22 single-direction termini (`DRL-DIS`, `TWL-CEN`, `EAL-LOW`, `TKL-LHP`, etc.).
- `live-cors-probe` loads a real unmocked response from `rt.data.gov.hk` in the browser.

## How to get to it (user POV)

- Tap a line pill under `1 · 揀線路`, then tap a station card under `2 · 揀車站`.
- Open a bookmarkable URL hash such as `/#line=TKL&sta=TKO` or `/#line=EAL&sta=SHT`.

## Driving it with Playwright & verify helpers

Preconditions:

- `doctor.sh` reports `DOCTOR_OK` on `http://127.0.0.1:18765`.
- Network route mock is active for deterministic branch/Racecourse assertions, then removed for the single live probe.

- **Check HKT clock.** Navigate to `http://127.0.0.1:18765/`. Read `#clock`. It immediately displays `HH:MM:SS HKT`.
- **Inspect TKL branches & short-turn.** Click `#lineChips button[data-line="TKL"]`, then `#stationGrid button[data-sta="TKO"]`. `#dirs .dir-card[data-dir="UP"] .dir-title` contains `往 寶琳／康城`, and `#dirs .dir-card[data-dir="DOWN"]` badges `調景嶺` with `.tag-short` (`短途`).
- **Inspect EAL Racecourse & departure label.** Navigate to `http://127.0.0.1:18765/#line=EAL&sta=SHT`. `#dirs` displays `.tag-rac` (`經馬場`) on `route="RAC"` trains and `開出` on `timeType="D"` rows.
- **Inspect single-direction terminus.** Click `#lineChips button[data-line="DRL"]` and `#stationGrid button[data-sta="DIS"]`. `#dirs .dir-card` count equals `1` (`往 欣澳`, `.full-span`) with no bogus `DOWN` card.
- **Run live MTR probe.** Unroute `getSchedule.php` and navigate to `http://127.0.0.1:18765/#line=TKL&sta=TKO`. Confirm HTTP `200` from `rt.data.gov.hk`, updated `#dataTime`, and screenshot `/tmp/verify-mtr-next-train-evidence/06-live-mtr-probe-tkl-tko.png`.

## Gotchas

- `TKL-HAH` is past the Tseung Kwan O branch junction, so its `UP` header legitimately shows only `往 寶琳` (not `康城`).
- East Rail wire payloads emit camelCase `timeType` while MTR's PDF Data Dictionary spells lowercase `timetype`; both map to `開出` / `到站`.
- Live `rt.data.gov.hk` calls return empty `UP`/`DOWN` arrays between roughly `01:15` and `05:30 HKT` after overnight close; assert HTTP `200` and valid `#dataTime` or empty-state rendering rather than assuming trains run 24 hours.
