#!/usr/bin/env python3
"""Generate data.js for the MTR Next Train web app from mtr_lines_and_stations.csv.

Source CSV: https://opendata.mtr.com.hk/data/mtr_lines_and_stations.csv
A local copy lives beside this script; re-run after refreshing the CSV:
    python3 build_data.py
"""
import csv
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
CSV_PATH = os.path.join(HERE, "mtr_lines_and_stations.csv")
OUT_PATH = os.path.join(HERE, "data.js")

# Lines covered by the Next Train API (Next_Train_API_Spec_v1.7)
API_LINES = ["AEL", "TCL", "TML", "TKL", "EAL", "SIL", "TWL", "ISL", "KTL", "DRL"]

LINE_META = {
    "AEL": ("機場快線", "Airport Express", "#00888A"),
    "TCL": ("東涌線", "Tung Chung Line", "#F7943E"),
    "TML": ("屯馬線", "Tuen Ma Line", "#923011"),
    "TKL": ("將軍澳線", "Tseung Kwan O Line", "#7D3F98"),
    "EAL": ("東鐵線", "East Rail Line", "#53B7E8"),
    "SIL": ("南港島線", "South Island Line", "#CBC092"),
    "TWL": ("荃灣線", "Tsuen Wan Line", "#ED1B24"),
    "ISL": ("港島線", "Island Line", "#007D80"),
    "KTL": ("觀塘線", "Kwun Tong Line", "#00A651"),
    "DRL": ("迪士尼線", "Disneyland Resort Line", "#F173AC"),
}

# Stations missing from MTR's own CSV but valid in the API (spec lists RAC; CSV omits it)
# code -> (tc, en, line, ut-seq)
EXTRA_STATIONS = {"RAC": ("馬場", "Racecourse", "EAL", 7.5)}

# Realistic station transfer walk times (minutes) for same-code interchanges.
# Cross-platform = 1m, short escalator/overbridge = 2m, concourse = 3m, deep walkway = 4m.
SAME_CODE_WALK_MIN = {
    "TIK": 1,
    "YAT": 1,
    "NOP": 1,
    "LAK": 1,
    "PRE": 1,
    "MOK": 1,
    "YMT": 1,
    "TSY": 2,
    "KOW": 2,
    "HOK": 2,
    "SUN": 2,
    "NAC": 2,
    "HUH": 2,
    "TAW": 2,
    "HOM": 2,
    "KOT": 3,
    "DIH": 3,
    "QUB": 4,
    "MEF": 4,
}

# ADM has cross-platform TWL<->ISL (1m) and deep concourse to EAL/SIL (3m).
PAIR_WALK_OVERRIDES = {
    ("TWL", "ADM", "ISL", "ADM"): 1,
    ("ISL", "ADM", "TWL", "ADM"): 1,
}

# Connected pedestrian-subway interchanges across distinct station codes.
CROSS_CODE_INTERCHANGES = [
    ("TWL", "CEN", "TCL", "HOK", 5),
    ("TWL", "CEN", "AEL", "HOK", 5),
    ("ISL", "CEN", "TCL", "HOK", 5),
    ("ISL", "CEN", "AEL", "HOK", 5),
    ("TCL", "HOK", "TWL", "CEN", 5),
    ("TCL", "HOK", "ISL", "CEN", 5),
    ("AEL", "HOK", "TWL", "CEN", 5),
    ("AEL", "HOK", "ISL", "CEN", 5),
    ("TWL", "TST", "TML", "ETS", 5),
    ("TML", "ETS", "TWL", "TST", 5),
]


def main():
    with open(CSV_PATH, encoding="utf-8-sig") as f:
        rows = [r for r in csv.DictReader(f) if r["Line Code"]]

    stations = {}       # LINE -> [{c,tc,en,seq}] in display order
    termini = {}        # LINE -> {UP:{c,tc,en}, DOWN:{c,tc,en}} (legacy primary termini)
    names = {}          # station code -> {tc,en} (global, for dest lookup)
    station_meta = {}   # "LINE-STA" -> {dirs:[...], termini:{UP:[{c,tc,en},...], DOWN:[...]}}

    for code, (tc, en, _line, _seq) in EXTRA_STATIONS.items():
        names[code] = {"tc": tc, "en": en}

    for r in rows:
        if r["Line Code"] in API_LINES:
            names[r["Station Code"]] = {"tc": r["Chinese Name"], "en": r["English Name"]}

    def st_ref(code):
        return {"c": code, "tc": names[code]["tc"], "en": names[code]["en"]}

    for line in API_LINES:
        lrows = [r for r in rows if r["Line Code"] == line]
        main_rows = [r for r in lrows if r["Direction"] in ("UT", "DT")]
        ut = {r["Station Code"]: float(r["Sequence"]) for r in main_rows if r["Direction"] == "UT"}
        dt = {r["Station Code"]: float(r["Sequence"]) for r in main_rows if r["Direction"] == "DT"}

        # Collect all UT-like and DT-like track variants (e.g. LMC-UT, TKS-UT)
        ut_tracks = {}
        dt_tracks = {}
        for r in lrows:
            d = r["Direction"]
            if d == "UT" or d.endswith("-UT"):
                ut_tracks.setdefault(d, {})[r["Station Code"]] = float(r["Sequence"])
            elif d == "DT" or d.endswith("-DT"):
                dt_tracks.setdefault(d, {})[r["Station Code"]] = float(r["Sequence"])

        # display order: main-line UT sequence; branch-only stations appended at the end
        branch = {}
        for r in lrows:
            c = r["Station Code"]
            if c not in ut and (r["Direction"].endswith("UT") or r["Direction"].endswith("DT")):
                branch.setdefault(c, float(r["Sequence"]))

        seen, ordered = set(), []
        for c in sorted(ut, key=lambda c: ut[c]):
            ordered.append(c)
            seen.add(c)
        for c in sorted(branch, key=lambda c: branch[c]):
            if c not in seen:
                ordered.append(c)
                seen.add(c)
        for code, (_tc, _en, xline, _xseq) in EXTRA_STATIONS.items():
            if xline == line and code not in seen:
                ordered.append(code)
                seen.add(code)

        st = {}
        max_main = max(ut.values()) if ut else 0.0
        for c in ordered:
            r = next((r for r in lrows if r["Station Code"] == c), None)
            if r is None:
                tc, en, _l, xseq = EXTRA_STATIONS[c]
                st[c] = {"c": c, "tc": tc, "en": en, "seq": xseq}
            else:
                if c in ut:
                    seq = ut[c]
                elif c in dt:
                    seq = dt[c]
                else:
                    seq = max_main + branch.get(c, 0.0)
                st[c] = {"c": c, "tc": r["Chinese Name"], "en": r["English Name"], "seq": seq}
        stations[line] = [st[c] for c in sorted(ordered, key=lambda c: st[c]["seq"])]

        def term(seq_map, pick):
            if not seq_map:
                return None
            c = pick(seq_map, key=lambda c: seq_map[c])
            return st_ref(c)

        primary_up = term(ut, max) or term(dt, min)
        primary_down = term(dt, max) or term(ut, min)
        termini[line] = {"UP": primary_up, "DOWN": primary_down}

        # Distinct UP and DOWN termini across all tracks of this line (preserving main track first)
        up_term_codes = []
        for tname in sorted(ut_tracks.keys(), key=lambda k: (0 if k == "UT" else 1, k)):
            tmap = ut_tracks[tname]
            tc_code = max(tmap, key=lambda c: tmap[c])
            if tc_code not in up_term_codes:
                up_term_codes.append(tc_code)

        down_term_codes = []
        for tname in sorted(dt_tracks.keys(), key=lambda k: (0 if k == "DT" else 1, k)):
            tmap = dt_tracks[tname]
            # Note: TKL TKS-DT is a shuttle track ending at TIK, whereas main DT ends at NOP.
            # Keep line-end DOWN termini only (stations that have no further DT continuation on main DT).
            tc_code = max(tmap, key=lambda c: tmap[c])
            if tname != "DT" and tc_code in dt and dt[tc_code] < max(dt.values()):
                continue
            if tc_code not in down_term_codes:
                down_term_codes.append(tc_code)

        # Per-station valid departing directions and reachable termini
        for s_item in stations[line]:
            c = s_item["c"]
            is_extra = c in EXTRA_STATIONS and EXTRA_STATIONS[c][2] == line

            # A station departs UP if it appears before the end of at least one UT track (or is an extra mid-line station).
            can_up = is_extra or any(c in tmap and tmap[c] < max(tmap.values()) for tmap in ut_tracks.values())
            # A station departs DOWN if it appears before the end of at least one DT track (or is an extra mid-line station).
            can_down = is_extra or any(c in tmap and tmap[c] < max(tmap.values()) for tmap in dt_tracks.values())

            dirs = []
            if can_up:
                dirs.append("UP")
            if can_down:
                dirs.append("DOWN")

            # Reachable UP termini from station c:
            if not can_up:
                reach_up = []
            elif line == "TKL":
                # On TKL, trunk stations NOP..TKO reach both POA and LHP; HAH is past the TKO junction towards POA only.
                tko_seq = ut.get("TKO", 5.0)
                if c in ut and ut[c] <= tko_seq:
                    reach_up = [st_ref("POA"), st_ref("LHP")]
                else:
                    reach_up = [st_ref("POA")]
            else:
                reach_up = [st_ref(code) for code in up_term_codes if code != c]

            if not can_down:
                reach_down = []
            else:
                reach_down = [st_ref(code) for code in down_term_codes if code != c]

            station_meta[f"{line}-{c}"] = {
                "dirs": dirs,
                "termini": {
                    "UP": reach_up,
                    "DOWN": reach_down,
                },
            }

    # Build interchange registry (same-code + cross-code pedestrian subways)
    lines_by_sta = {}
    for line in API_LINES:
        for s_item in stations[line]:
            lines_by_sta.setdefault(s_item["c"], []).append(line)

    interchanges = {}
    for line in API_LINES:
        for s_item in stations[line]:
            c = s_item["c"]
            key = f"{line}-{c}"
            xfers = []
            for other_line in lines_by_sta.get(c, []):
                if other_line == line:
                    continue
                walk = PAIR_WALK_OVERRIDES.get(
                    (line, c, other_line, c),
                    SAME_CODE_WALK_MIN.get(c, 3),
                )
                xfers.append({
                    "line": other_line,
                    "sta": c,
                    "walkMin": walk,
                    "crossStation": False,
                })
            for src_l, src_s, dst_l, dst_s, walk in CROSS_CODE_INTERCHANGES:
                if src_l == line and src_s == c:
                    xfers.append({
                        "line": dst_l,
                        "sta": dst_s,
                        "walkMin": walk,
                        "crossStation": True,
                    })
            if xfers:
                interchanges[key] = xfers

    lines_js = [
        {"code": c, "tc": LINE_META[c][0], "en": LINE_META[c][1], "color": LINE_META[c][2]}
        for c in API_LINES
    ]

    payload = (
        "// Generated by build_data.py — do not edit by hand.\n"
        "const MTR_LINES = " + json.dumps(lines_js, ensure_ascii=False, indent=2) + ";\n\n"
        "const MTR_STATIONS = " + json.dumps(stations, ensure_ascii=False, indent=1) + ";\n\n"
        "const MTR_TERMINI = " + json.dumps(termini, ensure_ascii=False, indent=1) + ";\n\n"
        "const MTR_NAMES = " + json.dumps(names, ensure_ascii=False, indent=1) + ";\n\n"
        "const MTR_STATION_META = " + json.dumps(station_meta, ensure_ascii=False, indent=1) + ";\n\n"
        "const MTR_INTERCHANGES = " + json.dumps(interchanges, ensure_ascii=False, indent=1) + ";\n\n"
        "if (typeof module !== \"undefined\" && module.exports) {\n"
        "  module.exports = {\n"
        "    MTR_LINES,\n"
        "    MTR_STATIONS,\n"
        "    MTR_TERMINI,\n"
        "    MTR_NAMES,\n"
        "    MTR_STATION_META,\n"
        "    MTR_INTERCHANGES,\n"
        "  };\n"
        "}\n"
    )
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        f.write(payload)

    total = sum(len(v) for v in stations.values())
    single_dir = sum(1 for m in station_meta.values() if len(m["dirs"]) == 1)
    print(
        f"wrote {OUT_PATH}: {len(API_LINES)} lines, {total} station rows, "
        f"{len(names)} unique station names, {single_dir} single-direction termini, "
        f"{len(interchanges)} interchange station-line entries"
    )
    for line in API_LINES:
        up, down = termini[line]["UP"], termini[line]["DOWN"]
        print(f"  {line}: {len(stations[line])} stations | UP 往 {up['tc']} | DOWN 往 {down['tc']}")


if __name__ == "__main__":
    main()
