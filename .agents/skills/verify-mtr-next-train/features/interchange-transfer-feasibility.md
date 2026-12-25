# Interchange switching and transfer feasibility

Interchange tools let a commuter at any multi-line station (or connected pedestrian subway `CEN↔HOK` and `TST↔ETS`) switch to a connecting line in one tap without losing their station context, or open `⏱ 轉乘對比` to check whether they can catch the connecting train right now or after arriving on their incoming train.

## Sub-features

- `xfer-1tap-same-code` switches lines at shared-code interchanges (e.g. `EAL-KOT` → `KTL-KOT`) while keeping `#result` open on that station.
- `xfer-1tap-cross-code` switches across connected pedestrian subways (`TWL/ISL CEN` ↔ `TCL/AEL HOK`, `TWL TST` ↔ `TML ETS`).
- `xfer-feasibility-now` evaluates live transfer feasibility (`可接駁`, `緊迫轉乘`, `趕唔切尾班接駁`, `已收車／無班次`) using realistic station walk buffers (`1–5` minutes).
- `xfer-feasibility-incoming` recalculates feasibility when the commuter selects an upcoming incoming arrival baseline (`N 分鐘後抵站`).

## How to get to it (user POV)

- Select any interchange station (such as `九龍塘`, `金鐘`, `調景嶺`, `中環`, or `尖沙咀`).
- Tap `↔ 轉乘 <線路>` in the station header to switch lines immediately, or tap `⏱ 轉乘對比` to compare connecting departures inline.

## Driving it with Playwright & verify helpers

Preconditions:

- `doctor.sh` reports `DOCTOR_OK` on `http://127.0.0.1:18765`.
- Mocked schedules for `EAL-KOT`, `KTL-KOT`, `TWL-CEN`, and `TCL-HOK` are active.

- **Open transfer feasibility panel.** Navigate to `/#line=EAL&sta=KOT` and click `#xferPeekBtn`. `#xferPanel` becomes visible (`hidden` removed) and `#xferPeekBtn` sets `aria-expanded="true"`.
- **Verify immediate walk verdicts.** Read `#xferPanel`. With `KTL-KOT` trains at `2m`/`8m` (`UP`) and `3m` (`DOWN`) and a `3m` concourse walk, `UP` skips the `2m` train and marks the `8m` train `可接駁`, while `DOWN` marks the `3m` train `緊迫轉乘`.
- **Switch arrival baseline.** Click `#xferPanel .xfer-base[data-arrival-min="2"]`. Total required time becomes `5m` (`2m + 3m`), flipping `KTL-DOWN` (`3m` last train) to `趕唔切尾班接駁`.
- **1-tap same-code switch.** Click `#xfer button[data-xfer-line="KTL"][data-xfer-sta="KOT"]`. URL updates to `#line=KTL&sta=KOT` and `#stnTitle` stays `九龍塘`.
- **1-tap cross-station subway switch.** Navigate to `/#line=TWL&sta=CEN` and click `#xfer button[data-xfer-line="TCL"][data-xfer-sta="HOK"]`. URL updates to `#line=TCL&sta=HOK` and `#stnTitle` updates to `香港`.

## Gotchas

- `#xferPanel` fetches connecting line schedules lazily only when `⏱ 轉乘對比` is expanded, preventing unnecessary background requests against `rt.data.gov.hk`.
- Moving to a non-interchange station automatically collapses `#xferPanel` and hides `#xferPeekBtn`.
