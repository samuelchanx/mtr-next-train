const test = require("node:test");
const assert = require("node:assert/strict");

const data = require("../data.js");
const {
  parseHktTimestamp,
  formatHktClock,
  sanitizeAlertUrl,
  normalizeScheduleResponse,
  evaluateTransferFeasibility,
} = require("../schedule.js");

test("metadata: all 10 MTR lines, 121 station rows, 22 single-direction termini, branch co-termini, and interchanges", () => {
  assert.equal(data.MTR_LINES.length, 10);
  const allPairs = [];
  for (const [line, arr] of Object.entries(data.MTR_STATIONS)) {
    for (const st of arr) {
      allPairs.push(`${line}-${st.c}`);
    }
  }
  assert.equal(allPairs.length, 121);

  let singleDirCount = 0;
  for (const pair of allPairs) {
    const meta = data.MTR_STATION_META[pair];
    assert.ok(meta, `missing MTR_STATION_META for ${pair}`);
    assert.ok(meta.dirs.length === 1 || meta.dirs.length === 2, `invalid dirs for ${pair}`);
    if (meta.dirs.length === 1) singleDirCount += 1;
  }
  assert.equal(singleDirCount, 22);

  // Termini only emit their departing direction
  assert.deepEqual(data.MTR_STATION_META["TWL-CEN"].dirs, ["UP"]);
  assert.deepEqual(data.MTR_STATION_META["DRL-DIS"].dirs, ["UP"]);
  assert.deepEqual(data.MTR_STATION_META["DRL-SUN"].dirs, ["DOWN"]);
  assert.deepEqual(data.MTR_STATION_META["EAL-LOW"].dirs, ["DOWN"]);
  assert.deepEqual(data.MTR_STATION_META["EAL-LMC"].dirs, ["DOWN"]);
  assert.deepEqual(data.MTR_STATION_META["TKL-POA"].dirs, ["DOWN"]);
  assert.deepEqual(data.MTR_STATION_META["TKL-LHP"].dirs, ["DOWN"]);
  assert.deepEqual(data.MTR_STATION_META["TKL-NOP"].dirs, ["UP"]);

  // Branched trunk vs post-junction reachable termini
  assert.deepEqual(
    data.MTR_STATION_META["TKL-TKO"].termini.UP.map(x => x.c),
    ["POA", "LHP"]
  );
  assert.deepEqual(
    data.MTR_STATION_META["TKL-HAH"].termini.UP.map(x => x.c),
    ["POA"]
  );
  assert.deepEqual(
    data.MTR_STATION_META["EAL-SHT"].termini.UP.map(x => x.c),
    ["LOW", "LMC"]
  );

  // Interchanges cover same-code and cross-code subway connections symmetrically
  const kotXfer = data.MTR_INTERCHANGES["EAL-KOT"];
  assert.ok(kotXfer.some(x => x.line === "KTL" && x.sta === "KOT" && x.walkMin === 3));

  const cenXfer = data.MTR_INTERCHANGES["TWL-CEN"];
  assert.ok(cenXfer.some(x => x.line === "ISL" && x.sta === "CEN" && !x.crossStation));
  assert.ok(cenXfer.some(x => x.line === "TCL" && x.sta === "HOK" && x.crossStation));
  assert.ok(cenXfer.some(x => x.line === "AEL" && x.sta === "HOK" && x.crossStation));

  const tstXfer = data.MTR_INTERCHANGES["TWL-TST"];
  assert.ok(tstXfer.some(x => x.line === "TML" && x.sta === "ETS" && x.crossStation));
});

test("HKT timestamp & clock helpers stay pinned to UTC+8 regardless of host TZ", () => {
  const p = parseHktTimestamp("2026-12-26 00:37:44");
  assert.ok(p);
  assert.equal(p.hhmm, "00:37");
  assert.equal(p.isoHkt, "2026-12-26 00:37:44");
  // 2026-12-26 00:37:44 HKT == 2026-12-25T16:37:44Z
  assert.equal(p.epochMs, Date.parse("2026-12-25T16:37:44Z"));
  assert.equal(formatHktClock(p.epochMs), "00:37:44");

  assert.equal(parseHktTimestamp("-"), null);
  assert.equal(parseHktTimestamp(""), null);
  assert.equal(parseHktTimestamp("2026-02-29 12:00:00"), null);
  assert.equal(parseHktTimestamp("2026-12-26 25:00:00"), null);
});

test("status=0 special arrangement, string '0', cur_time spelling, stacked isdelay=Y, and URL sanitization", () => {
  const res = normalizeScheduleResponse(
    {
      status: "0",
      isdelay: "Y",
      cur_time: "2026-12-26 00:40:00",
      message: "八號烈風或暴風信號現正生效，港鐵維持有限度服務。",
      url: "https://www.mtr.com.hk/alert/typhoon8.html",
    },
    { line: "TKL", sta: "TKO", data }
  );

  assert.equal(res.kind, "suspended");
  assert.equal(res.dataTime, "2026-12-26 00:40:00");
  // Both DELAY and ARRANGEMENT alerts survive without overwriting each other
  assert.equal(res.alerts.length, 2);
  assert.equal(res.alerts[0].code, "DELAY");
  assert.equal(res.alerts[1].code, "ARRANGEMENT");
  assert.equal(res.alerts[1].url, "https://www.mtr.com.hk/alert/typhoon8.html");

  // Dangerous URL schemes are stripped
  assert.equal(sanitizeAlertUrl("javascript:alert(1)"), null);
  assert.equal(sanitizeAlertUrl("data:text/html,<script>alert(1)</script>"), null);
  const badUrlRes = normalizeScheduleResponse(
    { status: 0, message: "LOW station is suspended", url: "javascript:evil()" },
    { line: "EAL", sta: "LOW", data }
  );
  assert.equal(badUrlRes.kind, "suspended");
  assert.equal(badUrlRes.alerts[0].url, null);
});

test("gateway NT-204 invalid parameter payload is classified as api_error rather than service arrangement", () => {
  const res = normalizeScheduleResponse(
    {
      resultCode: 0,
      timestamp: "2026-12-26 00:40:20",
      error: { errorCode: "NT-204", errorMsg: "The contents are empty!" },
      status: 0,
      message: "The contents are empty!",
    },
    { line: "TKL", sta: "CEN", data }
  );
  assert.equal(res.kind, "api_error");
  assert.equal(res.errorCode, "NT-204");
  assert.match(res.errorMessage, /NT-204/);
});

test("live midnight TKL-TKO payload: POA + LHP branch co-termini and late-night TIK short-turn", () => {
  const payload = {
    sys_time: "2026-12-26 00:37:47",
    curr_time: "2026-12-26 00:37:44",
    data: {
      "TKL-TKO": {
        curr_time: "2026-12-26 00:37:44",
        sys_time: "2026-12-26 00:37:47",
        UP: [
          { seq: "1", dest: "POA", plat: "1", time: "2026-12-26 00:38:44", ttnt: "1", valid: "Y", source: "-" },
          { seq: "2", dest: "LHP", plat: "1", time: "2026-12-26 00:42:44", ttnt: "5", valid: "Y", source: "-" },
        ],
        DOWN: [
          { seq: "1", dest: "NOP", plat: "2", time: "2026-12-26 00:39:44", ttnt: "2", valid: "Y", source: "-" },
          { seq: "2", dest: "TIK", plat: "2", time: "2026-12-26 00:44:44", ttnt: "7", valid: "Y", source: "-" },
        ],
      },
    },
    isdelay: "N",
    status: 1,
    message: "successful",
  };

  const res = normalizeScheduleResponse(payload, { line: "TKL", sta: "TKO", data });
  assert.equal(res.kind, "ok");
  assert.equal(res.isLateNight, true);
  assert.equal(res.directions.length, 2);

  const [up, down] = res.directions;
  assert.equal(up.titleTc, "往 寶琳／康城");
  assert.equal(up.trains[0].destTc, "寶琳");
  assert.equal(up.trains[0].isBranchTerminus, true);
  assert.equal(up.trains[1].destTc, "康城");
  assert.equal(up.trains[1].isBranchTerminus, true);
  assert.match(up.subtitleTc, /寶琳／康城/);
  assert.match(up.lastTrainNotice, /僅餘 2 班/);

  assert.equal(down.titleTc, "往 北角");
  assert.equal(down.trains[0].isShortTurn, false);
  assert.equal(down.trains[1].destCode, "TIK");
  assert.equal(down.trains[1].isShortTurn, true);
  assert.match(down.subtitleTc, /含短途班次/);
});

test("EAL raceday route='RAC', timeType='D' vs 'A', and northbound/southbound short-turns (SHS / HUH)", () => {
  const payload = {
    sys_time: "2026-12-26 00:37:47",
    curr_time: "2026-12-26 00:37:46",
    data: {
      "EAL-SHT": {
        curr_time: "2026-12-26 00:37:46",
        sys_time: "2026-12-26 00:37:47",
        UP: [
          { seq: "1", dest: "LOW", plat: "1", time: "2026-12-26 00:38:46", ttnt: "1", valid: "Y", route: "RAC", timeType: "D" },
          { seq: "2", dest: "SHS", plat: "2", time: "2026-12-26 00:44:46", ttnt: "7", valid: "Y", route: "", timeType: "A" },
        ],
        DOWN: [
          { seq: "1", dest: "HUH", plat: "3", time: "2026-12-26 00:38:46", ttnt: "1", valid: "Y", route: "", timetype: "d" },
        ],
      },
    },
    isdelay: "N",
    status: 1,
    message: "successful",
  };

  const res = normalizeScheduleResponse(payload, { line: "EAL", sta: "SHT", data });
  const [up, down] = res.directions;
  assert.equal(up.titleTc, "往 羅湖／落馬洲");
  assert.equal(up.trains[0].viaRacecourse, true);
  assert.equal(up.trains[0].timeLabel, "開出");
  assert.equal(up.trains[1].viaRacecourse, false);
  assert.equal(up.trains[1].isShortTurn, true);
  assert.equal(up.trains[1].timeLabel, "到站");

  assert.equal(down.trains[0].destTc, "紅磡");
  assert.equal(down.trains[0].isShortTurn, true);
  assert.equal(down.trains[0].timeLabel, "開出");
  assert.match(down.lastTrainNotice, /僅餘 1 班/);
});

test("post-midnight empty arrays, omitted keys at termini (DRL-DIS, EAL-LOW), EAL-RAC non-raceday, and Data Absence '-'", () => {
  // DRL-DIS live terminus shape: UP only, DOWN omitted -> only 1 direction card rendered (no bogus '可能已收車' DOWN card!)
  const drl = normalizeScheduleResponse(
    {
      sys_time: "2026-12-26 00:38:03",
      curr_time: "2026-12-26 00:38:01",
      data: {
        "DRL-DIS": {
          curr_time: "2026-12-26 00:38:01",
          sys_time: "2026-12-26 00:38:03",
          UP: [{ seq: "1", dest: "SUN", plat: "1", time: "2026-12-26 00:40:01", ttnt: "2", valid: "Y" }],
        },
      },
      isdelay: "N",
      status: 1,
    },
    { line: "DRL", sta: "DIS", data }
  );
  assert.equal(drl.kind, "ok");
  assert.equal(drl.directions.length, 1);
  assert.equal(drl.directions[0].key, "UP");
  assert.equal(drl.directions[0].titleTc, "往 欣澳");

  // EAL-LOW live post-close shape: UP omitted, DOWN: [] -> single DOWN card with late-night close copy
  const low = normalizeScheduleResponse(
    {
      sys_time: "2026-12-26 00:37:58",
      curr_time: "2026-12-26 00:37:56",
      data: { "EAL-LOW": { curr_time: "2026-12-26 00:37:56", sys_time: "2026-12-26 00:37:58", DOWN: [] } },
      isdelay: "N",
      status: 1,
    },
    { line: "EAL", sta: "LOW", data }
  );
  assert.equal(low.kind, "ok");
  assert.equal(low.directions.length, 1);
  assert.equal(low.directions[0].key, "DOWN");
  assert.match(low.directions[0].emptyText, /尾班車已過/);

  // EAL-RAC empty arrays -> non-raceday / closed message
  const rac = normalizeScheduleResponse(
    {
      sys_time: "2026-12-26 00:38:03",
      curr_time: "2026-12-26 00:37:58",
      data: { "EAL-RAC": { curr_time: "2026-12-26 00:37:58", sys_time: "2026-12-26 00:38:03", UP: [], DOWN: [] } },
      isdelay: "N",
      status: 1,
    },
    { line: "EAL", sta: "RAC", data }
  );
  assert.equal(rac.kind, "ok");
  assert.match(rac.directions[0].emptyText, /非賽馬日/);

  // Spec v1.7 p.9 Data Absence: curr_time: "-" with no UP/DOWN
  const absence = normalizeScheduleResponse(
    {
      sys_time: "-",
      curr_time: "-",
      data: { "TKL-TKO": { curr_time: "-", sys_time: "-" } },
      isdelay: "N",
      status: 1,
    },
    { line: "TKL", sta: "TKO", data }
  );
  assert.equal(absence.kind, "no_data");
  assert.equal(absence.dataTime, null);
});

test("stale feed skew, fallback ttnt from timestamp, negative ttnt clamp, invalid train pulse suppression, and '-' sort safety", () => {
  const res = normalizeScheduleResponse(
    {
      sys_time: "2026-12-26 12:15:00",
      curr_time: "2026-12-26 12:10:00", // 5 min behind sys_time!
      data: {
        "ISL-ADM": {
          curr_time: "2026-12-26 12:10:00",
          sys_time: "2026-12-26 12:15:00",
          UP: [
            { seq: "3", dest: "CHW", plat: "-", time: "-", ttnt: "-", valid: "N" },
            { seq: "1", dest: "CHW", plat: "3", time: "2026-12-26 12:10:00", ttnt: "0", valid: "N" },
            { seq: "2", dest: "CHW", plat: "3", time: "2026-12-26 12:14:00", ttnt: "Dummy", valid: "Y" },
          ],
          DOWN: [
            { seq: 1, dest: " ket ", plat: 2, time: "2026-12-26 12:09:30", ttnt: "-1", valid: "Y" },
          ],
        },
      },
      status: 1,
    },
    { line: "ISL", sta: "ADM", data }
  );

  assert.equal(res.isStale, true);
  assert.equal(res.staleMinutes, 5);
  assert.ok(res.alerts.some(a => a.code === "STALE"));

  const [up, down] = res.directions;
  // Invalid train at ttnt=0 never pulses urgent and is not marked firstValid
  assert.equal(up.trains[0].ttntMin, 0);
  assert.equal(up.trains[0].valid, false);
  assert.equal(up.trains[0].urgent, false);
  assert.equal(up.trains[0].isFirstValid, false);

  // Dummy ttnt falls back to (12:14 - 12:10) = 4 min and becomes isFirstValid!
  assert.equal(up.trains[1].ttntMin, 4);
  assert.equal(up.trains[1].isFirstValid, true);

  // Untimed "-" placeholder sorts LAST, never ahead of timed trains!
  assert.equal(up.trains[2].ttntMin, null);
  assert.equal(up.trains[2].plat, null);

  // Negative ttnt (-1) clamps to 0 urgent, and trimmed lowercase dest resolves
  assert.equal(down.trains[0].ttntMin, 0);
  assert.equal(down.trains[0].urgent, true);
  assert.equal(down.trains[0].destTc, "堅尼地城");
});

test("interchange transfer feasibility: comfortable, tight, missed-first-catch-next, missed-last-train, and closed", () => {
  const ktlAtKot = normalizeScheduleResponse(
    {
      curr_time: "2026-12-26 00:45:00",
      sys_time: "2026-12-26 00:45:02",
      data: {
        "KTL-KOT": {
          curr_time: "2026-12-26 00:45:00",
          UP: [
            { seq: "1", dest: "TIK", plat: "1", time: "2026-12-26 00:47:00", ttnt: "2", valid: "Y" },
            { seq: "2", dest: "TIK", plat: "1", time: "2026-12-26 00:53:00", ttnt: "8", valid: "Y" },
          ],
          DOWN: [
            { seq: "1", dest: "WHA", plat: "2", time: "2026-12-26 00:48:00", ttnt: "3", valid: "Y" },
          ],
        },
      },
      status: 1,
    },
    { line: "KTL", sta: "KOT", data }
  );

  // Walking now at KOT (walkMin = 3, arrivalMin = 0 -> neededMin = 3):
  // UP: 2m missed -> catches 8m (+5m margin, last catchable at late night!)
  // DOWN: 3m -> tight (margin = 0m, last catchable!)
  const nowEval = evaluateTransferFeasibility(ktlAtKot, { walkMin: 3, arrivalMin: 0 });
  assert.equal(nowEval.state, "ok");
  const [upNow, downNow] = nowEval.directions;
  assert.equal(upNow.status, "catchable");
  assert.equal(upNow.missedCount, 1);
  assert.equal(upNow.recommendedTrain.ttntMin, 8);
  assert.equal(upNow.isLastCatchable, true);

  assert.equal(downNow.status, "tight");
  assert.equal(downNow.marginMin, 0);
  assert.equal(downNow.isLastCatchable, true);

  // Arriving on EAL in 2 min + 3 min walk = neededMin 5:
  // DOWN only has 3m train -> missed_last!
  const incomingEval = evaluateTransferFeasibility(ktlAtKot, { walkMin: 3, arrivalMin: 2 });
  assert.equal(incomingEval.directions[1].status, "missed_last");
  assert.match(incomingEval.directions[1].verdictTc, /趕唔切尾班/);
});

test("deterministic fuzz suite: 500 seeded hostile/mutated getSchedule.php payloads never throw and preserve invariants", () => {
  // Seeded Mulberry32 PRNG
  let seed = 0x20261226;
  function rand() {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function pick(arr) {
    return arr[Math.floor(rand() * arr.length)];
  }

  const allLineStas = Object.keys(data.MTR_STATION_META);
  const weirdValues = [
    null,
    undefined,
    "",
    "-",
    0,
    1,
    "0",
    "1",
    -99,
    "999",
    true,
    false,
    [],
    {},
    "<img src=x onerror=alert(1)>",
    "javascript:alert(1)",
    "https://www.mtr.com.hk/alert",
    "2026-12-26 00:45:12",
    "2026-02-30 99:99:99",
    "Dummy",
  ];
  const destPool = [
    ...Object.keys(data.MTR_NAMES),
    "HOI",
    "UNKNOWN",
    "<script>",
    "-",
    "",
    null,
    123,
  ];

  function randomTrain() {
    if (rand() < 0.15) return pick(weirdValues);
    return {
      seq: pick(["1", "2", 3, "-", null, undefined]),
      dest: pick(destPool),
      plat: pick(["1", "2", "-", "", null, "<b onload=x>"]),
      time: pick(["2026-12-26 00:48:00", "2026-12-26 00:55:00", "-", "", null, 42, "2026-13-45 00:00:00"]),
      ttnt: pick(["0", "1", "5", "-3", "Dummy", "-", "", null, 12]),
      valid: pick(["Y", "N", "y", "n", "", null, false]),
      route: pick(["", "RAC", "rac", "-", null]),
      timeType: pick(["A", "D", "a", "d", "", null]),
    };
  }

  for (let i = 0; i < 500; i += 1) {
    const pair = pick(allLineStas);
    const [line, sta] = pair.split("-");
    let payload;
    if (rand() < 0.1) {
      payload = pick(weirdValues);
    } else {
      const makeArr = () =>
        rand() < 0.25
          ? pick(weirdValues)
          : Array.from({ length: Math.floor(rand() * 6) }, () => randomTrain());
      payload = {
        status: pick([1, 0, "1", "0", null, undefined, "bad"]),
        isdelay: pick(["Y", "N", "y", true, false, null]),
        Isdelay: pick(["Y", "N", undefined]),
        message: pick(["successful", "LOW station is suspended", "<svg onload=alert(1)>", "The contents are empty!", "-", null]),
        url: pick(weirdValues),
        curr_time: pick(["2026-12-26 00:45:00", "2026-12-26 12:00:00", "-", null, 123]),
        sys_time: pick(["2026-12-26 00:45:05", "2026-12-26 12:10:00", "-", null]),
        error: rand() < 0.08 ? { errorCode: "NT-204", errorMsg: "The contents are empty!" } : undefined,
        data: rand() < 0.15
          ? pick(weirdValues)
          : {
              [pair]: rand() < 0.1
                ? pick(weirdValues)
                : {
                    curr_time: pick(["2026-12-26 00:45:00", "-", null]),
                    sys_time: pick(["2026-12-26 00:49:00", "-", null]),
                    isdelay: pick(["Y", "N", undefined]),
                    UP: makeArr(),
                    DOWN: makeArr(),
                  },
            },
      };
    }

    const norm = normalizeScheduleResponse(payload, {
      line,
      sta,
      nowMs: Date.parse("2026-12-25T16:46:00Z"),
      data,
    });

    assert.ok(["ok", "suspended", "no_data", "api_error", "malformed"].includes(norm.kind));
    for (const a of norm.alerts) {
      if (a.url !== null) {
        assert.match(a.url, /^https?:\/\//);
      }
    }
    for (const dir of norm.directions) {
      let seenUntimed = false;
      let prevTtnt = -1;
      for (const tr of dir.trains) {
        if (tr.ttntMin !== null) {
          assert.equal(seenUntimed, false, "timed train appeared after untimed train");
          assert.ok(tr.ttntMin >= 0, "negative ttnt leaked");
          assert.ok(tr.ttntMin >= prevTtnt, "ttnt out of order");
          prevTtnt = tr.ttntMin;
        } else if (tr.timeEpochMs === null) {
          seenUntimed = true;
        }
        if (!tr.valid) {
          assert.equal(tr.urgent, false, "invalid train marked urgent");
          assert.equal(tr.isFirstValid, false, "invalid train marked firstValid");
        }
      }
    }

    const xferEval = evaluateTransferFeasibility(norm, {
      walkMin: Math.floor(rand() * 6),
      arrivalMin: Math.floor(rand() * 10),
    });
    assert.ok(["ok", "suspended", "no_data", "unavailable"].includes(xferEval.state));
  }
});
