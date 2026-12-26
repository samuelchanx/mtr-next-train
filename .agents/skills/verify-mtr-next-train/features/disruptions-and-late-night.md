# Disruptions, clock skew, and late-night close

Disruption and late-night resilience ensures commuters see stacked delay (`isdelay="Y"`), special train arrangement (`status=0`), and feed-lag notices without XSS risks, distinguish post-midnight last-train closure from daytime data absence or gateway errors (`NT-204`), and keep viewing last-known train cards when a refresh fails inside a tunnel or under HTTP 429 rate limiting.

## Sub-features

- `stacked-alerts` displays both `[data-alert-code="DELAY"]` and `[data-alert-code="ARRANGEMENT"]` banners when `isdelay="Y"` and `status=0` arrive together.
- `alert-sanitization` escapes HTML in `message` and strips non-`http(s):` `url` schemes.
- `late-night-close-and-hint` shows `僅餘 N 班列車資料，請留意尾班車` when 1–2 late-night trains remain and `尾班車已過` when post-midnight arrays are empty (`[]`), plus `非賽馬日或已收車` at `EAL-RAC`.
- `stale-skew-alert` emits `[data-alert-code="STALE"]` when `curr_time` lags `sys_time` by `>=2` minutes or wall clock by `>=3` minutes.
- `refresh-error-stale-retention` keeps existing `.dir-card` trains visible (`.dirs.is-stale`) and marks `#dataTime` with `顯示舊資料` when a refresh hits HTTP `429` or network failure.

## How to get to it (user POV)

- View any affected station during typhoons, service disruptions, late-night last-train hours (`23:45–05:30 HKT`), or tap `🔄 更新` during poor tunnel connectivity.

## Driving it with Playwright & verify helpers

Preconditions:

- `doctor.sh` reports `DOCTOR_OK` on `http://127.0.0.1:18765`.
- Playwright route interception controls `getSchedule.php` responses.

- **Post-midnight empty direction array.** Route `EAL-LOW` with `{"status":1,"curr_time":"2026-12-26 00:47:58","data":{"EAL-LOW":{"DOWN":[]}}}` and navigate to `/#line=EAL&sta=LOW`. Assert `1` `.dir-card` containing `此方向尾班車已過或暫無班次`.
- **Stacked `status=0` + `isdelay="Y"` + XSS payload.** Route `ISL-ADM` with `{"status":"0","isdelay":"Y","cur_time":"2026-12-26 00:49:00","message":"<img src=x onerror=window.__xss=1>八號信號","url":"https://www.mtr.com.hk/alert/special_notice.html"}` and navigate to `/#line=ISL&sta=ADM`. Assert `#banner .banner-item` count is `2`, `window.__xss` is `undefined`, `#banner` shows literal `<img`, and `詳情` links to `https://www.mtr.com.hk/alert/special_notice.html`.
- **HTTP 429 refresh retention.** Load `/#line=TKL&sta=TKO` with valid trains, switch the route mock to HTTP `429`, and click `#refreshBtn`. Assert `#error` is visible with `API 限流`, `#dirs .train` count remains `4`, and `#dataTime` includes `顯示舊資料`.

## Gotchas

- Official MTR Special Train Services Arrangement payloads spell `"cur_time"` (single `r`) instead of `"curr_time"`, while `NT-204` parameter errors return `status: 0` with `error.errorCode` and `"timestamp"` — the parser routes `NT-204` to `#error` rather than `#banner`.
- An invalid/suspended train (`valid: "N"`) with `ttnt: "0"` must remain dimmed (`.train.invalid`) and never pulse red `.ttnt.urgent`.
