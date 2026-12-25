// Pure MTR Next Train schedule boundary parser & interchange transfer evaluator.
// Zero dependencies. Runs identically in browsers (<script src="schedule.js">) and Node (require("./schedule.js")).
(function (root, factory) {
  if (typeof module !== "undefined" && module.exports) {
    let defaultData = null;
    try {
      defaultData = require("./data.js");
    } catch (_e) {
      defaultData = null;
    }
    module.exports = factory(defaultData);
  } else {
    const browserData = {
      MTR_LINES: typeof MTR_LINES !== "undefined" ? MTR_LINES : [],
      MTR_STATIONS: typeof MTR_STATIONS !== "undefined" ? MTR_STATIONS : {},
      MTR_TERMINI: typeof MTR_TERMINI !== "undefined" ? MTR_TERMINI : {},
      MTR_NAMES: typeof MTR_NAMES !== "undefined" ? MTR_NAMES : {},
      MTR_STATION_META: typeof MTR_STATION_META !== "undefined" ? MTR_STATION_META : {},
      MTR_INTERCHANGES: typeof MTR_INTERCHANGES !== "undefined" ? MTR_INTERCHANGES : {},
    };
    root.MTRSchedule = factory(browserData);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (defaultData) {
  "use strict";

  const HKT_OFFSET_MS = 8 * 60 * 60 * 1000;
  const STALE_SYS_LAG_SEC = 120;
  const STALE_WALL_LAG_SEC = 180;

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  // Parse MTR "YYYY-MM-DD HH:MM:SS" timestamps explicitly in HKT (UTC+8),
  // regardless of the client runtime's local TZ setting.
  function parseHktTimestamp(raw) {
    if (typeof raw !== "string") return null;
    const s = raw.trim();
    if (!s || s === "-") return null;
    const m = /^(\d{4})-(\d{1,2})-(\d{1,2})[T ](\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
    if (!m) return null;
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const hour = Number(m[4]);
    const minute = Number(m[5]);
    const second = m[6] !== undefined ? Number(m[6]) : 0;
    if (
      month < 1 || month > 12 ||
      day < 1 || day > 31 ||
      hour < 0 || hour > 23 ||
      minute < 0 || minute > 59 ||
      second < 0 || second > 59
    ) {
      return null;
    }
    const utcCheck = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
    if (
      utcCheck.getUTCFullYear() !== year ||
      utcCheck.getUTCMonth() !== month - 1 ||
      utcCheck.getUTCDate() !== day
    ) {
      return null;
    }
    const epochMs = utcCheck.getTime() - HKT_OFFSET_MS;
    const hhmm = `${pad2(hour)}:${pad2(minute)}`;
    const isoHkt = `${year}-${pad2(month)}-${pad2(day)} ${hhmm}:${pad2(second)}`;
    return { epochMs, hhmm, isoHkt, hourHkt: hour, minuteHkt: minute, secondHkt: second };
  }

  function hktPartsFromEpoch(epochMs) {
    if (!Number.isFinite(epochMs)) return null;
    const shifted = new Date(epochMs + HKT_OFFSET_MS);
    return {
      hourHkt: shifted.getUTCHours(),
      minuteHkt: shifted.getUTCMinutes(),
      secondHkt: shifted.getUTCSeconds(),
    };
  }

  function formatHktClock(dateOrMs) {
    const ms = dateOrMs instanceof Date ? dateOrMs.getTime() : Number(dateOrMs);
    const p = hktPartsFromEpoch(ms);
    if (!p) return "";
    return `${pad2(p.hourHkt)}:${pad2(p.minuteHkt)}:${pad2(p.secondHkt)}`;
  }

  function isLateNightWindow(hourHkt, minuteHkt) {
    if (!Number.isFinite(hourHkt) || !Number.isFinite(minuteHkt)) return false;
    if (hourHkt >= 0 && hourHkt <= 4) return true;
    if (hourHkt === 5 && minuteHkt < 30) return true;
    if (hourHkt === 23 && minuteHkt >= 45) return true;
    return false;
  }

  function sanitizeAlertUrl(rawUrl) {
    if (typeof rawUrl !== "string") return null;
    const trimmed = rawUrl.trim();
    if (!trimmed) return null;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed.href;
      }
      return null;
    } catch (_e) {
      return null;
    }
  }

  function cleanText(val) {
    if (typeof val !== "string") return "";
    const s = val.trim();
    return s === "-" ? "" : s;
  }

  function isTruthyDelay(val) {
    if (val === true || val === 1) return true;
    if (typeof val === "string") {
      const u = val.trim().toUpperCase();
      return u === "Y" || u === "TRUE" || u === "1";
    }
    return false;
  }

  function isGatewayParameterError(payload, msg) {
    if (payload && typeof payload.error === "object" && payload.error !== null) {
      if (payload.error.errorCode || payload.error.errorMsg) return true;
    }
    if (payload && payload.resultCode === 0 && !payload.url && !payload.data) {
      return true;
    }
    const lower = msg.toLowerCase();
    return (
      lower === "invalid contents" ||
      lower === "the contents are empty!" ||
      lower.startsWith("invalid parameter")
    );
  }

  function normalizeTrain(rawTrain, ctx) {
    if (!rawTrain || typeof rawTrain !== "object" || Array.isArray(rawTrain)) return null;
    const { line, names, terminiCodes, refTime } = ctx;

    const rawDest = typeof rawTrain.dest === "string" || typeof rawTrain.dest === "number"
      ? String(rawTrain.dest).trim().toUpperCase()
      : "";
    const destCode = rawDest === "-" ? "" : rawDest;
    const nameEntry = destCode && names ? names[destCode] : null;
    const destTc = nameEntry ? nameEntry.tc : (destCode || "終點未明");
    const destEn = nameEntry ? nameEntry.en : "";
    const knownDest = Boolean(nameEntry);

    const isBranchTerminus = Boolean(destCode && terminiCodes.length > 1 && terminiCodes.includes(destCode));
    const isShortTurn = Boolean(destCode && terminiCodes.length > 0 && !terminiCodes.includes(destCode));

    const routeCode = typeof rawTrain.route === "string" ? rawTrain.route.trim().toUpperCase() : "";
    const viaRacecourse = line === "EAL" && routeCode === "RAC" && destCode !== "RAC";

    const rawTimeType = rawTrain.timeType ?? rawTrain.timetype ?? "A";
    const timeType = String(rawTimeType).trim().toUpperCase() === "D" ? "D" : "A";
    const timeLabel = timeType === "D" ? "開出" : "到站";

    const parsedTime = parseHktTimestamp(rawTrain.time);
    const hhmm = parsedTime ? parsedTime.hhmm : "";

    const rawValid = rawTrain.valid === undefined || rawTrain.valid === null
      ? "Y"
      : String(rawTrain.valid).trim().toUpperCase();
    const valid = rawValid !== "N" && rawValid !== "0" && rawValid !== "FALSE";

    let ttntMin = null;
    const rawTtnt = rawTrain.ttnt === undefined || rawTrain.ttnt === null
      ? ""
      : String(rawTrain.ttnt).trim();
    if (/^-?\d+$/.test(rawTtnt)) {
      ttntMin = Math.max(0, parseInt(rawTtnt, 10));
    } else if (parsedTime && refTime) {
      ttntMin = Math.max(0, Math.round((parsedTime.epochMs - refTime.epochMs) / 60000));
    }

    const rawPlat = rawTrain.plat === undefined || rawTrain.plat === null
      ? ""
      : String(rawTrain.plat).trim();
    const plat = rawPlat && rawPlat !== "-" ? rawPlat : null;

    const rawSeq = rawTrain.seq === undefined || rawTrain.seq === null
      ? ""
      : String(rawTrain.seq).trim();
    const seqNum = /^\d+$/.test(rawSeq) ? parseInt(rawSeq, 10) : 999;

    return {
      destCode,
      destTc,
      destEn,
      knownDest,
      isBranchTerminus,
      isShortTurn,
      viaRacecourse,
      timeType,
      timeLabel,
      hhmm,
      timeEpochMs: parsedTime ? parsedTime.epochMs : null,
      ttntMin,
      valid,
      urgent: Boolean(valid && ttntMin === 0),
      plat,
      seqNum,
      isFirstValid: false,
    };
  }

  function trainTier(t) {
    if (t.ttntMin !== null) return 0;
    if (t.timeEpochMs !== null) return 1;
    return 2;
  }

  function sortTrains(trains) {
    return trains.slice().sort((a, b) => {
      const ta = trainTier(a);
      const tb = trainTier(b);
      if (ta !== tb) return ta - tb;
      if (ta === 0) {
        if (a.ttntMin !== b.ttntMin) return a.ttntMin - b.ttntMin;
        const ea = a.timeEpochMs !== null ? a.timeEpochMs : Infinity;
        const eb = b.timeEpochMs !== null ? b.timeEpochMs : Infinity;
        if (ea !== eb) return ea - eb;
      } else if (ta === 1) {
        if (a.timeEpochMs !== b.timeEpochMs) return a.timeEpochMs - b.timeEpochMs;
      }
      return a.seqNum - b.seqNum;
    });
  }

  function normalizeScheduleResponse(payload, opts) {
    const options = opts || {};
    const data = options.data || defaultData || {};
    const names = data.MTR_NAMES || {};
    const terminiMap = data.MTR_TERMINI || {};
    const stationMetaMap = data.MTR_STATION_META || {};

    const line = String(options.line || "").trim().toUpperCase();
    const sta = String(options.sta || "").trim().toUpperCase();
    const key = `${line}-${sta}`;
    const nowMs = Number.isFinite(options.nowMs) ? Number(options.nowMs) : null;

    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return {
        kind: "malformed",
        line,
        sta,
        errorMessage: "班次資料格式異常，請稍候再試。",
        alerts: [],
        directions: [],
        dataTime: null,
        isStale: false,
        staleMinutes: 0,
        isLateNight: false,
      };
    }

    const dataObj = payload.data && typeof payload.data === "object" && !Array.isArray(payload.data)
      ? payload.data
      : null;
    const node = dataObj && typeof dataObj[key] === "object" && !Array.isArray(dataObj[key])
      ? dataObj[key]
      : null;

    const nodeCurr = parseHktTimestamp(node && node.curr_time);
    const rootCurr = parseHktTimestamp(payload.curr_time ?? payload.cur_time ?? payload.timestamp);
    const sysTime = parseHktTimestamp((node && node.sys_time) ?? payload.sys_time);
    const effectiveTime = nodeCurr || rootCurr || sysTime;
    const dataTime = effectiveTime ? effectiveTime.isoHkt : null;

    let clockParts = effectiveTime
      ? { hourHkt: effectiveTime.hourHkt, minuteHkt: effectiveTime.minuteHkt }
      : hktPartsFromEpoch(nowMs);
    const isLateNight = clockParts
      ? isLateNightWindow(clockParts.hourHkt, clockParts.minuteHkt)
      : false;

    const rawMsg = cleanText(payload.message);
    const safeUrl = sanitizeAlertUrl(payload.url);
    const statusVal = payload.status === undefined || payload.status === null || payload.status === ""
      ? 1
      : Number(payload.status);

    // Detect parameter / gateway error vs legitimate status=0 special service arrangement
    if (statusVal === 0 && isGatewayParameterError(payload, rawMsg)) {
      const errDetail = cleanText(payload.error && payload.error.errorMsg) || rawMsg || "無效查詢";
      const errCode = cleanText(payload.error && payload.error.errorCode);
      return {
        kind: "api_error",
        line,
        sta,
        errorCode: errCode || null,
        errorMessage: `車站班次查詢異常（${errCode ? errCode + ": " : ""}${errDetail}）`,
        alerts: [],
        directions: [],
        dataTime,
        isStale: false,
        staleMinutes: 0,
        isLateNight,
      };
    }

    const alerts = [];
    const delayed = isTruthyDelay(payload.isdelay) ||
      isTruthyDelay(payload.Isdelay) ||
      isTruthyDelay(node && node.isdelay) ||
      isTruthyDelay(node && node.Isdelay);

    if (delayed) {
      alerts.push({
        level: "warn",
        code: "DELAY",
        text: "此線服務受阻，班次或受影響。",
        url: null,
      });
    }

    if (statusVal === 0) {
      alerts.push({
        level: "warn",
        code: "ARRANGEMENT",
        text: rawMsg || "特別列車服務安排中。",
        url: safeUrl,
      });
    } else if ((rawMsg && rawMsg.toLowerCase() !== "successful") || safeUrl) {
      alerts.push({
        level: "info",
        code: "NOTICE",
        text: rawMsg || "港鐵特別服務提示",
        url: safeUrl,
      });
    }

    // Staleness / clock skew detection (only when we have an actual feed timestamp)
    let isStale = false;
    let staleMinutes = 0;
    const feedTime = nodeCurr || rootCurr;
    if (feedTime && statusVal !== 0) {
      const sysLagSec = sysTime ? Math.round((sysTime.epochMs - feedTime.epochMs) / 1000) : 0;
      const wallLagSec = nowMs !== null ? Math.round((nowMs - feedTime.epochMs) / 1000) : 0;
      const triggeredLag = Math.max(
        sysLagSec >= STALE_SYS_LAG_SEC ? sysLagSec : 0,
        wallLagSec >= STALE_WALL_LAG_SEC ? wallLagSec : 0
      );
      if (triggeredLag > 0) {
        isStale = true;
        staleMinutes = Math.max(2, Math.floor(triggeredLag / 60));
        alerts.push({
          level: "warn",
          code: "STALE",
          text: `班次資料可能滯後（約 ${staleMinutes} 分鐘前更新）`,
          url: null,
        });
      }
    }

    const rawUp = node && Array.isArray(node.UP) ? node.UP : null;
    const rawDown = node && Array.isArray(node.DOWN) ? node.DOWN : null;
    const hasAnyTrainEntry = Boolean((rawUp && rawUp.length > 0) || (rawDown && rawDown.length > 0));

    if (statusVal === 0 && !hasAnyTrainEntry) {
      return {
        kind: "suspended",
        line,
        sta,
        emptyText: "特別列車服務安排中，暫無實時班次",
        alerts,
        directions: [],
        dataTime,
        isStale,
        staleMinutes,
        isLateNight,
      };
    }

    const explicitDataAbsence = !node ||
      ((node.curr_time === "-" || payload.curr_time === "-") && !hasAnyTrainEntry) ||
      (rawUp === null && rawDown === null);

    if (explicitDataAbsence) {
      return {
        kind: "no_data",
        line,
        sta,
        emptyText: line === "EAL" && sta === "RAC"
          ? "暫無班次（非賽馬日或已收車）"
          : (isLateNight ? "尾班車已過或暫無實時班次" : "暫無實時班次資料"),
        alerts,
        directions: [],
        dataTime,
        isStale,
        staleMinutes,
        isLateNight,
      };
    }

    const stMeta = stationMetaMap[key];
    const fallbackLineTerm = terminiMap[line] || {};
    const expectedDirs = stMeta && Array.isArray(stMeta.dirs) && stMeta.dirs.length > 0
      ? stMeta.dirs.slice()
      : ["UP", "DOWN"];

    for (const extraDir of ["UP", "DOWN"]) {
      const arr = extraDir === "UP" ? rawUp : rawDown;
      if (arr && arr.length > 0 && !expectedDirs.includes(extraDir)) {
        expectedDirs.push(extraDir);
      }
    }

    const directions = [];
    for (const dirKey of expectedDirs) {
      const arrow = dirKey === "UP" ? "▲" : "▼";
      let dirTermini = stMeta && stMeta.termini && Array.isArray(stMeta.termini[dirKey])
        ? stMeta.termini[dirKey]
        : (fallbackLineTerm[dirKey] ? [fallbackLineTerm[dirKey]] : []);
      const terminiCodes = dirTermini.map(x => x.c);

      const rawList = dirKey === "UP" ? (rawUp || []) : (rawDown || []);
      const parsedTrains = [];
      for (const item of rawList) {
        const norm = normalizeTrain(item, {
          line,
          names,
          terminiCodes,
          refTime: effectiveTime,
        });
        if (norm) parsedTrains.push(norm);
      }
      const trains = sortTrains(parsedTrains);
      const firstValid = trains.find(t => t.valid);
      if (firstValid) firstValid.isFirstValid = true;

      const titleTc = dirTermini.length > 0
        ? `往 ${dirTermini.map(x => x.tc).join("／")}`
        : `往 ${dirKey}`;

      const activeDests = [];
      const shortTurnDests = [];
      for (const t of trains) {
        if (t.destTc && !activeDests.includes(t.destTc)) activeDests.push(t.destTc);
        if (t.isShortTurn && t.destTc && !shortTurnDests.includes(t.destTc)) {
          shortTurnDests.push(t.destTc);
        }
      }

      let subtitleTc = "";
      if (trains.length > 0) {
        const singleMatchesOnlyTerminus = dirTermini.length === 1 &&
          activeDests.length === 1 &&
          trains[0].destCode === dirTermini[0].c;
        if (!singleMatchesOnlyTerminus) {
          if (shortTurnDests.length > 0) {
            subtitleTc = `本時段終點：${activeDests.join("／")}（含短途班次）`;
          } else if (dirTermini.length > 1) {
            subtitleTc = `支線終點：${activeDests.join("／")}`;
          } else {
            subtitleTc = `本時段終點：${activeDests.join("／")}`;
          }
        }
      }

      const validCount = trains.filter(t => t.valid).length;
      let lastTrainNotice = "";
      if (isLateNight && validCount > 0 && validCount <= 2) {
        lastTrainNotice = `深夜時段 · 僅餘 ${validCount} 班列車資料，請留意尾班車`;
      }

      let emptyText = "";
      if (trains.length === 0) {
        if (line === "EAL" && sta === "RAC") {
          emptyText = "暫無班次（非賽馬日或已收車）";
        } else if (isLateNight) {
          emptyText = "此方向尾班車已過或暫無班次";
        } else {
          emptyText = "此方向暫無實時班次";
        }
      }

      directions.push({
        key: dirKey,
        arrow,
        titleTc,
        subtitleTc,
        termini: dirTermini,
        trains,
        emptyText,
        lastTrainNotice,
      });
    }

    return {
      kind: "ok",
      line,
      sta,
      alerts,
      directions,
      dataTime,
      isStale,
      staleMinutes,
      isLateNight,
    };
  }

  // Evaluate interchange transfer feasibility given a target connecting line's normalized schedule,
  // station transfer walk buffer (minutes), and incoming arrival offset (0 = walking right now).
  function evaluateTransferFeasibility(targetNorm, opts) {
    const options = opts || {};
    const walkMin = Math.max(0, Number.isFinite(options.walkMin) ? Math.round(options.walkMin) : 2);
    const arrivalMin = Math.max(0, Number.isFinite(options.arrivalMin) ? Math.round(options.arrivalMin) : 0);
    const neededMin = arrivalMin + walkMin;

    if (!targetNorm || typeof targetNorm !== "object") {
      return {
        walkMin,
        arrivalMin,
        neededMin,
        state: "unavailable",
        alertText: "轉乘線班次暫時無法讀取",
        directions: [],
      };
    }

    if (targetNorm.kind === "suspended") {
      const msg = (targetNorm.alerts && targetNorm.alerts.find(a => a.code === "ARRANGEMENT")?.text) ||
        targetNorm.emptyText ||
        "特別列車服務安排中";
      return {
        walkMin,
        arrivalMin,
        neededMin,
        state: "suspended",
        alertText: msg,
        directions: [],
      };
    }

    if (targetNorm.kind !== "ok") {
      return {
        walkMin,
        arrivalMin,
        neededMin,
        state: "no_data",
        alertText: targetNorm.errorMessage || targetNorm.emptyText || "暫無轉乘班次資料",
        directions: [],
      };
    }

    const hasDelay = Boolean(targetNorm.alerts && targetNorm.alerts.some(a => a.code === "DELAY"));
    const dirResults = [];

    for (const dir of targetNorm.directions || []) {
      const validTimed = (dir.trains || []).filter(t => t.valid && t.ttntMin !== null);
      if (validTimed.length === 0) {
        dirResults.push({
          key: dir.key,
          arrow: dir.arrow,
          titleTc: dir.titleTc,
          status: "closed",
          verdictTc: targetNorm.isLateNight ? "已收車／無班次" : "暫無班次",
          detailTc: dir.emptyText || "此方向暫無可接駁列車",
          recommendedTrain: null,
          marginMin: null,
          missedCount: 0,
          isLastCatchable: false,
        });
        continue;
      }

      const catchIdx = validTimed.findIndex(t => t.ttntMin >= neededMin);
      if (catchIdx === -1) {
        const earliest = validTimed[0];
        const latest = validTimed[validTimed.length - 1];
        dirResults.push({
          key: dir.key,
          arrow: dir.arrow,
          titleTc: dir.titleTc,
          status: "missed_last",
          verdictTc: targetNorm.isLateNight ? "趕唔切尾班接駁" : "現有班次趕唔切",
          detailTc: `最近班次 ${latest.ttntMin} 分鐘後往${latest.destTc}（轉乘需約 ${neededMin} 分鐘），後續暫無班次`,
          recommendedTrain: null,
          marginMin: latest.ttntMin - neededMin,
          missedCount: validTimed.length,
          isLastCatchable: false,
          earliestTrain: earliest,
        });
        continue;
      }

      const recommended = validTimed[catchIdx];
      const marginMin = recommended.ttntMin - neededMin;
      const status = marginMin === 0 ? "tight" : "catchable";
      const isLastCatchable = Boolean(targetNorm.isLateNight && catchIdx === validTimed.length - 1);
      const verdictTc = marginMin === 0 ? "緊迫轉乘" : "可接駁";

      let detailTc = `${recommended.ttntMin} 分鐘後往${recommended.destTc}`;
      if (recommended.viaRacecourse) detailTc += "（經馬場）";
      if (recommended.plat) detailTc += ` · 月台 ${recommended.plat}`;
      if (catchIdx > 0) {
        detailTc = `首班（${validTimed[0].ttntMin}分）趕唔切 → 改搭 ${detailTc}`;
      } else if (marginMin > 0) {
        detailTc += `（預留 +${marginMin} 分鐘）`;
      } else {
        detailTc += "（剛好趕及，請快步）";
      }

      dirResults.push({
        key: dir.key,
        arrow: dir.arrow,
        titleTc: dir.titleTc,
        status,
        verdictTc,
        detailTc,
        recommendedTrain: recommended,
        marginMin,
        missedCount: catchIdx,
        isLastCatchable,
      });
    }

    return {
      walkMin,
      arrivalMin,
      neededMin,
      state: "ok",
      hasDelay,
      alertText: hasDelay ? "轉乘線服務受阻，預留更多轉車時間" : "",
      directions: dirResults,
    };
  }

  return {
    HKT_OFFSET_MS,
    parseHktTimestamp,
    formatHktClock,
    sanitizeAlertUrl,
    normalizeScheduleResponse,
    evaluateTransferFeasibility,
  };
});
