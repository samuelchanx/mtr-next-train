#!/usr/bin/env python3
"""End-to-end Playwright browser verifier for MTR Next Train.

Exercises all four mapped commuter features against deterministic network-boundary
getSchedule.php fixtures plus one unmocked read-only live MTR schedule probe, saving
screenshots and verification-report.json to --evidence-dir.
"""
import argparse
import json
import os
import time
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import sync_playwright

MTR_ENDPOINT_GLOB = "https://rt.data.gov.hk/v1/transport/mtr/getSchedule.php*"


def build_fixtures():
    return {
        ("TKL", "TKO"): {
            "sys_time": "2026-12-26 00:37:47",
            "curr_time": "2026-12-26 00:37:44",
            "data": {
                "TKL-TKO": {
                    "curr_time": "2026-12-26 00:37:44",
                    "sys_time": "2026-12-26 00:37:47",
                    "UP": [
                        {"seq": "1", "dest": "POA", "plat": "1", "time": "2026-12-26 00:38:44", "ttnt": "1", "valid": "Y"},
                        {"seq": "2", "dest": "LHP", "plat": "1", "time": "2026-12-26 00:42:44", "ttnt": "5", "valid": "Y"},
                    ],
                    "DOWN": [
                        {"seq": "1", "dest": "NOP", "plat": "2", "time": "2026-12-26 00:39:44", "ttnt": "2", "valid": "Y"},
                        {"seq": "2", "dest": "TIK", "plat": "2", "time": "2026-12-26 00:44:44", "ttnt": "7", "valid": "Y"},
                    ],
                }
            },
            "isdelay": "N",
            "status": 1,
            "message": "successful",
        },
        ("EAL", "SHT"): {
            "sys_time": "2026-12-26 00:37:47",
            "curr_time": "2026-12-26 00:37:46",
            "data": {
                "EAL-SHT": {
                    "curr_time": "2026-12-26 00:37:46",
                    "sys_time": "2026-12-26 00:37:47",
                    "UP": [
                        {
                            "seq": "1",
                            "dest": "LOW",
                            "plat": "1",
                            "time": "2026-12-26 00:38:46",
                            "ttnt": "1",
                            "valid": "Y",
                            "route": "RAC",
                            "timeType": "D",
                        },
                        {
                            "seq": "2",
                            "dest": "LMC",
                            "plat": "2",
                            "time": "2026-12-26 00:44:46",
                            "ttnt": "7",
                            "valid": "Y",
                            "route": "",
                            "timeType": "A",
                        },
                    ],
                    "DOWN": [
                        {
                            "seq": "1",
                            "dest": "HUH",
                            "plat": "3",
                            "time": "2026-12-26 00:39:46",
                            "ttnt": "2",
                            "valid": "Y",
                            "route": "",
                            "timeType": "A",
                        }
                    ],
                }
            },
            "isdelay": "N",
            "status": 1,
            "message": "successful",
        },
        ("DRL", "DIS"): {
            "sys_time": "2026-12-26 00:38:03",
            "curr_time": "2026-12-26 00:38:01",
            "data": {
                "DRL-DIS": {
                    "curr_time": "2026-12-26 00:38:01",
                    "sys_time": "2026-12-26 00:38:03",
                    "UP": [
                        {"seq": "1", "dest": "SUN", "plat": "1", "time": "2026-12-26 00:40:01", "ttnt": "2", "valid": "Y"}
                    ],
                }
            },
            "isdelay": "N",
            "status": 1,
            "message": "successful",
        },
        ("EAL", "LOW"): {
            "sys_time": "2026-12-26 00:48:00",
            "curr_time": "2026-12-26 00:47:58",
            "data": {
                "EAL-LOW": {
                    "curr_time": "2026-12-26 00:47:58",
                    "sys_time": "2026-12-26 00:48:00",
                    "DOWN": [],
                }
            },
            "isdelay": "N",
            "status": 1,
            "message": "successful",
        },
        ("ISL", "ADM"): {
            "status": "0",
            "isdelay": "Y",
            "cur_time": "2026-12-26 00:49:00",
            "message": "<img src=x onerror=window.__xss=1>八號烈風或暴風信號生效，列車維持有限度服務。",
            "url": "https://www.mtr.com.hk/alert/special_notice.html",
        },
        ("EAL", "KOT"): {
            "sys_time": "2026-12-26 00:45:02",
            "curr_time": "2026-12-26 00:45:00",
            "data": {
                "EAL-KOT": {
                    "curr_time": "2026-12-26 00:45:00",
                    "sys_time": "2026-12-26 00:45:02",
                    "UP": [
                        {"seq": "1", "dest": "SHS", "plat": "1", "time": "2026-12-26 00:47:00", "ttnt": "2", "valid": "Y"}
                    ],
                    "DOWN": [
                        {"seq": "1", "dest": "HUH", "plat": "2", "time": "2026-12-26 00:49:00", "ttnt": "4", "valid": "Y"}
                    ],
                }
            },
            "isdelay": "N",
            "status": 1,
            "message": "successful",
        },
        ("KTL", "KOT"): {
            "sys_time": "2026-12-26 00:45:02",
            "curr_time": "2026-12-26 00:45:00",
            "data": {
                "KTL-KOT": {
                    "curr_time": "2026-12-26 00:45:00",
                    "sys_time": "2026-12-26 00:45:02",
                    "UP": [
                        {"seq": "1", "dest": "TIK", "plat": "1", "time": "2026-12-26 00:47:00", "ttnt": "2", "valid": "Y"},
                        {"seq": "2", "dest": "TIK", "plat": "1", "time": "2026-12-26 00:53:00", "ttnt": "8", "valid": "Y"},
                    ],
                    "DOWN": [
                        {"seq": "1", "dest": "WHA", "plat": "2", "time": "2026-12-26 00:48:00", "ttnt": "3", "valid": "Y"}
                    ],
                }
            },
            "isdelay": "N",
            "status": 1,
            "message": "successful",
        },
        ("TWL", "CEN"): {
            "sys_time": "2026-12-26 00:45:02",
            "curr_time": "2026-12-26 00:45:00",
            "data": {
                "TWL-CEN": {
                    "curr_time": "2026-12-26 00:45:00",
                    "UP": [
                        {"seq": "1", "dest": "TSW", "plat": "1", "time": "2026-12-26 00:48:00", "ttnt": "3", "valid": "Y"}
                    ],
                }
            },
            "isdelay": "N",
            "status": 1,
            "message": "successful",
        },
        ("TCL", "HOK"): {
            "sys_time": "2026-12-26 00:45:02",
            "curr_time": "2026-12-26 00:45:00",
            "data": {
                "TCL-HOK": {
                    "curr_time": "2026-12-26 00:45:00",
                    "UP": [
                        {"seq": "1", "dest": "TUC", "plat": "3", "time": "2026-12-26 00:52:00", "ttnt": "7", "valid": "Y"}
                    ],
                }
            },
            "isdelay": "N",
            "status": 1,
            "message": "successful",
        },
        ("TML", "TUM"): {
            "sys_time": "2026-12-26 00:45:02",
            "curr_time": "2026-12-26 00:45:00",
            "data": {
                "TML-TUM": {
                    "curr_time": "2026-12-26 00:45:00",
                    "DOWN": [
                        {"seq": "1", "dest": "WKS", "plat": "2", "time": "2026-12-26 00:49:00", "ttnt": "4", "valid": "Y"}
                    ],
                }
            },
            "isdelay": "N",
            "status": 1,
            "message": "successful",
        },
        ("TCL", "TSY"): {
            "sys_time": "2026-12-26 00:45:02",
            "curr_time": "2026-12-26 00:45:00",
            "data": {
                "TCL-TSY": {
                    "curr_time": "2026-12-26 00:45:00",
                    "UP": [
                        {"seq": "1", "dest": "TUC", "plat": "3", "time": "2026-12-26 00:50:00", "ttnt": "5", "valid": "Y"}
                    ],
                    "DOWN": [
                        {"seq": "1", "dest": "HOK", "plat": "4", "time": "2026-12-26 00:47:00", "ttnt": "2", "valid": "Y"},
                        {"seq": "2", "dest": "HOK", "plat": "4", "time": "2026-12-26 00:54:00", "ttnt": "9", "valid": "Y"},
                    ],
                }
            },
            "isdelay": "N",
            "status": 1,
            "message": "successful",
        },
        ("TML", "NAC"): {
            "sys_time": "2026-12-26 00:45:02",
            "curr_time": "2026-12-26 00:45:00",
            "data": {
                "TML-NAC": {
                    "curr_time": "2026-12-26 00:45:00",
                    "UP": [
                        {"seq": "1", "dest": "WKS", "plat": "1", "time": "2026-12-26 00:48:00", "ttnt": "3", "valid": "Y"}
                    ],
                    "DOWN": [
                        {"seq": "1", "dest": "TUM", "plat": "2", "time": "2026-12-26 00:51:00", "ttnt": "6", "valid": "Y"}
                    ],
                }
            },
            "isdelay": "N",
            "status": 1,
            "message": "successful",
        },
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", required=True)
    parser.add_argument("--evidence-dir", default="/tmp/verify-mtr-next-train-evidence")
    args = parser.parse_args()

    os.makedirs(args.evidence_dir, exist_ok=True)
    fixtures = build_fixtures()
    force_rate_limit = {"enabled": False}
    checks = []
    page_errors = []
    console_errors = []
    live_capture = {}

    def record(name, ok, detail=""):
        checks.append({"check": name, "passed": bool(ok), "detail": detail})
        if not ok:
            raise AssertionError(f"Check failed: {name} ({detail})")

    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", headless=True)
        context = browser.new_context(
            viewport={"width": 960, "height": 900},
            color_scheme="light",
        )
        page = context.new_page()
        page.on("pageerror", lambda err: page_errors.append(str(err)))
        def on_console(msg):
            if msg.type != "error":
                return
            if force_rate_limit["enabled"] and "429" in msg.text:
                return
            console_errors.append(msg.text)

        page.on("console", on_console)

        # Pin Date.now() to 2026-12-26 00:45:10 HKT during mocked fixture checks so fixtures stay deterministic across calendar dates
        page.add_init_script(
            """
            window.__realDateNow = Date.now.bind(Date);
            window.__mockNowMs = Date.parse('2026-12-25T16:45:10Z');
            Date.now = () => (window.__mockNowMs !== null ? window.__mockNowMs : window.__realDateNow());
            """
        )

        def mock_handler(route):
            if force_rate_limit["enabled"]:
                route.fulfill(
                    status=429,
                    content_type="application/json",
                    headers={"Access-Control-Allow-Origin": "*"},
                    body=json.dumps({"message": "Too Many Requests"}),
                )
                return
            qs = parse_qs(urlparse(route.request.url).query)
            line = (qs.get("line", [""])[0]).upper()
            sta = (qs.get("sta", [""])[0]).upper()
            body = fixtures.get((line, sta), {"status": 1, "curr_time": "-", "data": {}})
            route.fulfill(
                status=200,
                content_type="application/json",
                headers={"Access-Control-Allow-Origin": "*"},
                body=json.dumps(body, ensure_ascii=False),
            )

        page.route(MTR_ENDPOINT_GLOB, mock_handler)

        # Feature 1: Live arrivals, branches, Racecourse, short-turns, and single-direction termini
        page.goto(args.base_url + "/", wait_until="networkidle")
        clock_text = page.locator("#clock").inner_text()
        record("hkt-clock-rendered-immediately", clock_text.endswith("HKT"), clock_text)

        page.locator('#lineChips button[data-line="TKL"]').click()
        page.locator('#stationGrid button[data-sta="TKO"]').click()
        page.locator('#dirs .dir-card[data-dir="UP"]').wait_for()

        up_title = page.locator('#dirs .dir-card[data-dir="UP"] .dir-title').inner_text()
        down_text = page.locator('#dirs .dir-card[data-dir="DOWN"]').inner_text()
        record("tkl-tko-branch-header", "往 寶琳／康城" in up_title, up_title)
        record("tkl-tko-short-turn-badge", "短途" in down_text and "調景嶺" in down_text, down_text)
        record("tkl-tko-late-night-note", "僅餘 2 班" in page.locator("#dirs").inner_text())
        page.screenshot(path=os.path.join(args.evidence_dir, "01-branches-tkl-tko.png"))

        page.goto(args.base_url + "/#line=EAL&sta=SHT", wait_until="networkidle")
        page.locator('#dirs .dir-card[data-dir="UP"]').wait_for()
        eal_text = page.locator("#dirs").inner_text()
        record("eal-rac-route-badge", "經馬場" in eal_text and "開出" in eal_text, eal_text)
        record("eal-huh-short-turn", "紅磡" in eal_text and "短途" in eal_text)
        page.screenshot(path=os.path.join(args.evidence_dir, "02-eal-racecourse-shortturn.png"))

        page.locator('#lineChips button[data-line="DRL"]').click()
        page.locator('#stationGrid button[data-sta="DIS"]').click()
        page.locator('#dirs .dir-card[data-dir="UP"]').wait_for()
        drl_cards = page.locator("#dirs .dir-card").count()
        record("terminus-single-direction-card", drl_cards == 1, f"cards={drl_cards}")

        # Feature 2: Post-midnight empty arrays, stacked status=0 + isdelay=Y, XSS guard, and 429 stale retention
        page.goto(args.base_url + "/#line=EAL&sta=LOW")
        page.locator('#dirs .dir-card[data-dir="DOWN"]').wait_for()
        low_text = page.locator("#dirs").inner_text()
        record("post-midnight-empty-array-copy", "尾班車已過" in low_text and page.locator("#dirs .dir-card").count() == 1, low_text)
        page.screenshot(path=os.path.join(args.evidence_dir, "03-midnight-closed-eal-low.png"))

        page.goto(args.base_url + "/#line=ISL&sta=ADM")
        page.locator('#banner .banner-item[data-alert-code="ARRANGEMENT"]').wait_for()
        alert_count = page.locator("#banner .banner-item").count()
        xss_val = page.evaluate("() => window.__xss")
        banner_text = page.locator("#banner").inner_text()
        link_href = page.locator('#banner .banner-item[data-alert-code="ARRANGEMENT"] a').get_attribute("href")
        record("stacked-delay-and-status0-banners", alert_count == 2, f"alerts={alert_count}")
        record("banner-xss-escaped", xss_val is None and "<img" in banner_text, banner_text)
        record("banner-safe-link", link_href == "https://www.mtr.com.hk/alert/special_notice.html", str(link_href))
        page.screenshot(path=os.path.join(args.evidence_dir, "04-disruption-stacked-banners.png"))

        # Test HTTP 429 refresh keeps existing rendered trains visible and marks stale
        page.goto(args.base_url + "/#line=TKL&sta=TKO")
        page.locator('#dirs .dir-card[data-dir="UP"]').wait_for()
        force_rate_limit["enabled"] = True
        page.locator("#refreshBtn").click()
        page.locator("#error").wait_for(state="visible")
        err_text = page.locator("#error").inner_text()
        dt_text = page.locator("#dataTime").inner_text()
        still_has_trains = page.locator("#dirs .train").count() == 4
        force_rate_limit["enabled"] = False
        record("rate-limit-retains-stale-trains", "API 限流" in err_text and "顯示舊資料" in dt_text and still_has_trains, dt_text)

        # Feature 3: Interchange 1-tap switch, cross-code subway, and transfer feasibility panel
        page.goto(args.base_url + "/#line=EAL&sta=KOT")
        page.locator('#dirs .dir-card[data-dir="UP"]').wait_for()
        page.locator("#xferPeekBtn").click()
        page.locator('#xferPanel .xfer-row[data-xfer-dir="KTL-UP"]').wait_for()
        xfer_now_text = page.locator("#xferPanel").inner_text()
        record("xfer-feasibility-now", "可接駁" in xfer_now_text and "緊迫轉乘" in xfer_now_text, xfer_now_text)

        page.locator('#xferPanel .xfer-base[data-arrival-min="2"]').click()
        xfer_after_text = page.locator("#xferPanel").inner_text()
        record("xfer-feasibility-missed-last", "趕唔切尾班接駁" in xfer_after_text, xfer_after_text)
        page.screenshot(path=os.path.join(args.evidence_dir, "05-interchange-feasibility-kot.png"))

        page.locator('#xfer button[data-xfer-line="KTL"][data-xfer-sta="KOT"]').click()
        page.locator('#refreshBtn:not([disabled])').wait_for()
        page.locator('#dirs .dir-card[data-dir="UP"]').wait_for()
        record(
            "xfer-1tap-preserves-station",
            "#line=KTL&sta=KOT" in page.url and "九龍塘" in page.locator("#stnTitle").inner_text(),
            page.url,
        )

        page.goto(args.base_url + "/#line=TWL&sta=CEN")
        page.locator('#dirs .dir-card[data-dir="UP"]').wait_for()
        page.locator('#xfer button[data-xfer-line="TCL"][data-xfer-sta="HOK"]').click()
        page.locator('#refreshBtn:not([disabled])').wait_for()
        page.locator('#dirs .dir-card[data-dir="UP"]').wait_for()
        record(
            "xfer-cross-code-subway-cen-hok",
            "#line=TCL&sta=HOK" in page.url and "香港" in page.locator("#stnTitle").inner_text(),
            page.url,
        )

        # Feature 4: Pinned commute persistence across reload & hashchange crash safety
        page.locator("#pinBtn").click()
        record("pin-chip-created", page.locator('#pinChips button[data-pin="TCL-HOK"]').count() == 1)
        page.reload(wait_until="networkidle")
        page.locator('#dirs .dir-card[data-dir="UP"]').wait_for()
        record("pin-chip-persisted-after-reload", page.locator('#pinChips button[data-pin="TCL-HOK"]').count() == 1)

        page.goto(args.base_url + "/#line=TML&sta=TUM")
        page.locator('#dirs .dir-card[data-dir="DOWN"]').wait_for()
        page.evaluate("() => { location.hash = '#line=ISL'; }")
        page.wait_for_timeout(120)
        record("hashchange-partial-line-no-crash", page.locator("#result").is_hidden())
        page.evaluate("() => { location.hash = ''; }")
        page.wait_for_timeout(120)
        record("hashchange-clear-resets-cleanly", page.locator("#result").is_hidden())

        # Feature 4b: Last-used station + direction auto-restore, preferred-direction reordering, station+dir favorites, explicit hash precedence & mobile 390px layout
        page.locator('#lineChips button[data-line="TCL"]').click()
        page.locator('#stationGrid button[data-sta="TSY"]').click()
        page.locator('#dirs .dir-card[data-dir="DOWN"]').wait_for()
        page.locator('#dirBar button[data-dir-pref="DOWN"]').click()
        first_dir = page.locator("#dirs .dir-card").first.get_attribute("data-dir")
        second_dir = page.locator("#dirs .dir-card").nth(1).get_attribute("data-dir")
        record("preferred-dir-reordered-first-both-visible", first_dir == "DOWN" and second_dir == "UP", f"{first_dir},{second_dir}")
        record("preferred-dir-in-hash", "#line=TCL&sta=TSY&dir=DOWN" in page.url, page.url)

        page.locator("#pinBtn").click()
        record("dir-pin-chip-created", page.locator('#pinChips button[data-pin="TCL-TSY-DOWN"]').count() == 1)

        # Also star TML-NAC UP directly from card header
        page.locator('#lineChips button[data-line="TML"]').click()
        page.locator('#stationGrid button[data-sta="NAC"]').click()
        page.locator('#dirs .dir-card[data-dir="UP"]').wait_for()
        page.locator('#dirs .dir-card[data-dir="UP"] button.dir-pin-btn').click()
        record("card-dir-pin-chip-created", page.locator('#pinChips button[data-pin="TML-NAC-UP"]').count() == 1)

        # Jump back via TCL-TSY-DOWN favorite chip -> becomes last-used station+direction
        page.locator('#pinChips button[data-pin="TCL-TSY-DOWN"]').click()
        page.locator('#dirs .dir-card[data-dir="DOWN"][data-preferred="true"]').wait_for()
        page.screenshot(path=os.path.join(args.evidence_dir, "07-favorites-direction-desktop.png"))

        # Reopen bare root "/" (no hash) -> auto-restores TCL-TSY + DOWN first!
        page.goto(args.base_url + "/", wait_until="networkidle")
        page.locator('#dirs .dir-card[data-dir="DOWN"][data-preferred="true"]').wait_for()
        restored_first = page.locator("#dirs .dir-card").first.get_attribute("data-dir")
        record(
            "last-used-station-and-dir-restored-on-root",
            restored_first == "DOWN" and "青衣" in page.locator("#stnTitle").inner_text() and page.locator('#pinChips button[data-pin="TCL-TSY-DOWN"]').count() == 1,
            f"first={restored_first} title={page.locator('#stnTitle').inner_text()}",
        )

        # Explicit hash bookmark ALWAYS wins over saved last-used while keeping favorites accessible
        page.goto(args.base_url + "/#line=EAL&sta=SHT", wait_until="networkidle")
        page.locator('#dirs .dir-card[data-dir="UP"]').wait_for()
        explicit_first = page.locator("#dirs .dir-card").first.get_attribute("data-dir")
        record(
            "explicit-hash-overrides-last-used",
            "沙田" in page.locator("#stnTitle").inner_text() and explicit_first == "UP" and page.locator('#pinChips button[data-pin="TCL-TSY-DOWN"]').count() == 1,
            page.locator("#stnTitle").inner_text(),
        )

        # Verify mobile viewport (~390px): >=44px tap targets and zero horizontal overflow
        page.set_viewport_size({"width": 390, "height": 844})
        page.locator('#pinChips button[data-pin="TCL-TSY-DOWN"]').click()
        page.locator('#dirs .dir-card[data-dir="DOWN"][data-preferred="true"]').wait_for()
        mobile_metrics = page.evaluate(
            """
            () => {
              const overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth;
              const targets = [...document.querySelectorAll('#pinChips .pin-jump, #pinChips .pin-del, #pinBtn, #dirBar .dir-pref-btn, .dir-pin-btn')];
              const minHeight = Math.min(...targets.map(el => el.getBoundingClientRect().height));
              return { overflow, minHeight, count: targets.length };
            }
            """
        )
        record(
            "mobile-390-no-overflow-and-44px-targets",
            (not mobile_metrics["overflow"]) and mobile_metrics["minHeight"] >= 43.5 and mobile_metrics["count"] >= 5,
            json.dumps(mobile_metrics),
        )
        page.screenshot(path=os.path.join(args.evidence_dir, "08-favorites-direction-mobile.png"))

        # Unpin via remove button persists across reload
        page.locator('#pinChips button[data-unpin="TML-NAC-UP"]').click()
        record("unpin-button-removes-favorite", page.locator('#pinChips button[data-pin="TML-NAC-UP"]').count() == 0)
        page.set_viewport_size({"width": 960, "height": 900})

        # Single Read-Only Live MTR Probe (unmocked browser CORS request to rt.data.gov.hk)
        page.evaluate("() => { window.__mockNowMs = null; }")
        page.unroute(MTR_ENDPOINT_GLOB)

        def on_live_response(resp):
            if "getSchedule.php" in resp.url and "line=TKL" in resp.url and "sta=TKO" in resp.url:
                try:
                    live_capture["status_http"] = resp.status
                    live_capture["url"] = resp.url
                    live_capture["json"] = resp.json()
                except Exception as exc:
                    live_capture["parse_error"] = str(exc)

        with page.expect_response(lambda r: "getSchedule.php" in r.url and "line=TKL" in r.url and "sta=TKO" in r.url, timeout=15000) as resp_info:
            page.goto(args.base_url + "/#line=TKL&sta=TKO")
        resp = resp_info.value
        live_capture["status_http"] = resp.status
        live_capture["url"] = resp.url
        live_capture["json"] = resp.json()
        page.locator('#refreshBtn:not([disabled])').wait_for()
        page.wait_for_timeout(200)
        live_dt = page.locator("#dataTime").inner_text()
        live_dirs = page.locator("#dirs").inner_text()
        page.screenshot(path=os.path.join(args.evidence_dir, "06-live-mtr-probe-tkl-tko.png"))

        live_json_path = os.path.join(args.evidence_dir, "live-browser-probe-TKL-TKO.json")
        with open(live_json_path, "w", encoding="utf-8") as lf:
            json.dump(live_capture, lf, ensure_ascii=False, indent=2)

        record("live-mtr-probe-http-200", live_capture.get("status_http") == 200, str(live_capture.get("status_http")))
        record("live-mtr-probe-rendered", "資料時間" in live_dt and len(live_dirs.strip()) > 0, live_dt)
        record("zero-page-errors", len(page_errors) == 0, "; ".join(page_errors))
        record("zero-console-errors", len(console_errors) == 0, "; ".join(console_errors))

        browser.close()

    report = {
        "verified_at_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "base_url": args.base_url,
        "checks_total": len(checks),
        "checks_passed": sum(1 for c in checks if c["passed"]),
        "page_errors": page_errors,
        "console_errors": console_errors,
        "live_probe_summary": {
            "http_status": live_capture.get("status_http"),
            "api_status": (live_capture.get("json") or {}).get("status"),
            "curr_time": (live_capture.get("json") or {}).get("curr_time"),
            "up_count": len((((live_capture.get("json") or {}).get("data") or {}).get("TKL-TKO") or {}).get("UP") or []),
            "down_count": len((((live_capture.get("json") or {}).get("data") or {}).get("TKL-TKO") or {}).get("DOWN") or []),
        },
        "checks": checks,
    }
    report_path = os.path.join(args.evidence_dir, "verification-report.json")
    with open(report_path, "w", encoding="utf-8") as rf:
        json.dump(report, rf, ensure_ascii=False, indent=2)
    print(f"VERIFY_OK checks={report['checks_passed']}/{report['checks_total']} report={report_path}")


if __name__ == "__main__":
    main()
