// Pulse Duo — SpareEat Radar v1.3.7 Timing Oracle Engine
// Idempotent normalization, Singleton Intl formatters, Empirical Bayes (alpha=1.2) per-DOW likelihood,
// human-language time windows (zero raw %), Smart-Start Watch calculation & Layer-A Instant Passive Status.

export const FL_FAST = 1;
export const FL_DUAL_FRI = 2;
export const FL_FRI_ANOM = 4;
export const FL_MULTI_WAVE = 8;
export const FL_ADV_DOMINANT = 16;
export const FL_NIGHT_OPEN = 32;

export const DOW_SHORT_HE = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
export const DOW_FULL_HE = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
export const DOW_PREV_EVE_HE = ['מוצ״ש', 'ראשון בערב', 'שני בערב', 'שלישי בערב', 'רביעי בערב', 'חמישי בערב', 'שישי'];

const EMPIRICAL_BAYES_ALPHA = 1.2;

// Singleton Intl formatters (eliminates ~200–400ms iOS Safari jank during list filtering/rendering)
let IL_DATE_FMT = null;
let IL_TIME_FMT = null;
let IL_PARTS_FMT = null;
try {
  IL_DATE_FMT = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit'
  });
  IL_TIME_FMT = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hour12: false
  });
  IL_PARTS_FMT = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false
  });
} catch {}

export function addDaysISO(iso = '', deltaDays = 0) {
  const p = String(iso || '').split('-').map(Number);
  if (p.length !== 3 || !p[0]) return iso;
  const d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + deltaDays));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

export function todayIsraelISO(offsetDays = 0, nowMs = Date.now()) {
  let baseIso = '';
  try {
    baseIso = IL_DATE_FMT ? IL_DATE_FMT.format(new Date(nowMs)) : new Date(nowMs).toISOString().slice(0, 10);
  } catch {
    baseIso = new Date(nowMs).toISOString().slice(0, 10);
  }
  return offsetDays ? addDaysISO(baseIso, offsetDays) : baseIso;
}

export function dowOfISO(dateIso = '') {
  const p = String(dateIso || '').split('-').map(Number);
  if (p.length !== 3 || !p[0]) return 0;
  return new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay();
}

export function nowIsraelMinutes(nowMs = Date.now()) {
  try {
    const raw = IL_TIME_FMT ? IL_TIME_FMT.format(new Date(nowMs)) : new Date(nowMs).toISOString().slice(11, 16);
    const fixed = raw.startsWith('24:') ? `00:${raw.slice(3)}` : raw;
    const [h, m] = fixed.split(':').map(Number);
    return (Number(h) || 0) * 60 + (Number(m) || 0);
  } catch {
    const d = new Date(nowMs);
    return d.getUTCHours() * 60 + d.getUTCMinutes();
  }
}

export function buildTodayContext(nowMs = Date.now()) {
  const todayIso = todayIsraelISO(0, nowMs);
  const tomorrowIso = addDaysISO(todayIso, 1);
  return {
    nowMs,
    todayIso,
    tomorrowIso,
    todayDow: dowOfISO(todayIso),
    tomorrowDow: dowOfISO(tomorrowIso),
    nowMin: nowIsraelMinutes(nowMs)
  };
}

export function israelLocalToUtcMs(dateIso = '', hhmm = '23:55') {
  const dp = String(dateIso || '').split('-').map(Number);
  const tp = String(hhmm || '23:55').split(':').map(Number);
  if (dp.length !== 3 || tp.length < 2 || !dp[0]) return 0;
  const [y, m, d] = dp;
  const [hh, mm] = tp;
  const targetAsUtc = Date.UTC(y, m - 1, d, hh, mm, 0);
  const getIlPartsAsUtc = (ms) => {
    const parts = IL_PARTS_FMT.formatToParts(new Date(ms));
    const map = {};
    for (const p of parts) map[p.type] = Number(p.value);
    const hr = map.hour === 24 ? 0 : map.hour;
    return Date.UTC(map.year, map.month - 1, map.day, hr, map.minute, 0);
  };
  try {
    if (!IL_PARTS_FMT) return targetAsUtc - 2 * 3600 * 1000;
    let guess = targetAsUtc;
    for (let i = 0; i < 2; i++) {
      const diff = getIlPartsAsUtc(guess) - targetAsUtc;
      if (diff === 0) break;
      guess -= diff;
    }
    return guess;
  } catch {
    return targetAsUtc - 2 * 3600 * 1000;
  }
}

export function roundMinTo5(minVal) {
  const n = Number(minVal);
  if (!Number.isFinite(n)) return -1;
  return Math.max(0, Math.min(1435, Math.round(n / 5) * 5));
}

export function formatMinHHMM(minVal, round5 = false) {
  const raw = Number(minVal);
  if (!Number.isFinite(raw) || raw < 0 || raw >= 1440) return '';
  const n = round5 ? roundMinTo5(raw) : Math.round(raw);
  const h = Math.floor(n / 60);
  const m = n % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function parseArrWindow(arr) {
  if (!Array.isArray(arr) || arr.length < 4) return null;
  const p25 = Number(arr[0]);
  const p50 = Number(arr[1]);
  const p75 = Number(arr[2]);
  const n = Math.max(0, Math.floor(Number(arr[3]) || 0));
  const so = arr.length >= 5 ? Math.max(0, Math.floor(Number(arr[4]) || 0)) : 0;
  if (!Number.isFinite(p50) || p50 < 0) return null;
  return {
    p25: Number.isFinite(p25) && p25 >= 0 ? p25 : p50,
    p50,
    p75: Number.isFinite(p75) && p75 >= 0 ? p75 : p50,
    n,
    so
  };
}

function legacyBucketToWindow(b) {
  if (!b || typeof b !== 'object' || !Number.isFinite(Number(b.p50))) return null;
  return {
    p25: Number(b.p25 ?? b.p50),
    p50: Number(b.p50),
    p75: Number(b.p75 ?? b.p50),
    n: Math.max(0, Math.floor(Number(b.n) || 0)),
    so: Math.max(0, Math.floor(Number(b.so) || 0))
  };
}

/**
 * Idempotent normalizer for cal_stats_v2, note-only overrides, and legacy cal_stats_v1.
 */
export function normalizeStoreStat(rawStat, daysMeta = {}) {
  if (!rawStat || typeof rawStat !== 'object') return null;
  if (rawStat._norm === true) return rawStat;

  const isLegacyV1 =
    !Array.isArray(rawStat.dow) &&
    !rawStat.s &&
    !rawStat.a &&
    rawStat.fl === undefined &&
    Boolean(rawStat.wd || rawStat.fri || rawStat.wdAdv || rawStat.friAdv);

  if (!isLegacyV1) {
    const hasDow = Array.isArray(rawStat.dow) && rawStat.dow.length === 7;
    const dow = hasDow
      ? rawStat.dow.map((v) => Math.max(0, Math.floor(Number(v) || 0)))
      : null;
    const fl = Number(rawStat.fl) || 0;
    const pwArr = Array.isArray(rawStat.pw) ? rawStat.pw : [];
    return {
      _norm: true,
      v: 2,
      dow,
      same: {
        wd: parseArrWindow(rawStat.s?.wd),
        fri: parseArrWindow(rawStat.s?.fri),
        sat: parseArrWindow(rawStat.s?.sat)
      },
      adv: {
        wd: parseArrWindow(rawStat.a?.wd),
        fri: parseArrWindow(rawStat.a?.fri),
        sat: parseArrWindow(rawStat.a?.sat),
        friSat: parseArrWindow(rawStat.a?.fri_sat)
      },
      w2: parseArrWindow(rawStat.w2),
      pw: {
        wd: String(pwArr[0] || '').trim(),
        fri: String(pwArr[1] || '').trim(),
        sat: String(pwArr[2] || '').trim()
      },
      flags: {
        fast: Boolean(fl & FL_FAST),
        dualFri: Boolean(fl & FL_DUAL_FRI),
        friAnom: Boolean(fl & FL_FRI_ANOM),
        multiWave: Boolean(fl & FL_MULTI_WAVE),
        advDominant: Boolean(fl & FL_ADV_DOMINANT),
        nightOpen: Boolean(fl & FL_NIGHT_OPEN)
      },
      override: Boolean(rawStat.override),
      note: String(rawStat.note || '').trim()
    };
  }

  // Legacy v1 compatibility fallback
  const wdOr = Number(rawStat.wd?.or) || 0;
  const friOr = Number(rawStat.fri?.or || rawStat.friAdv?.or) || 0;
  const wdN = Math.max(2, Math.floor((Number(daysMeta.wd) || 10) / 5));
  const friN = Math.max(2, Math.floor(Number(daysMeta.fri) || 2));
  const estWd = Math.round(wdOr * wdN);
  const estFri = Math.round(friOr * friN);
  return {
    _norm: true,
    v: 1,
    dow: [estWd, estWd, estWd, estWd, estWd, estFri, 0],
    same: {
      wd: legacyBucketToWindow(rawStat.wd),
      fri: legacyBucketToWindow(rawStat.fri),
      sat: null
    },
    adv: {
      wd: legacyBucketToWindow(rawStat.wdAdv),
      fri: legacyBucketToWindow(rawStat.friAdv),
      sat: null,
      friSat: null
    },
    w2: (Array.isArray(rawStat.wd?.pk) && rawStat.wd.pk.length === 2)
      ? { p25: rawStat.wd.pk[1][0], p50: Math.round((rawStat.wd.pk[1][0] + rawStat.wd.pk[1][1]) / 2), p75: rawStat.wd.pk[1][1], n: Math.max(2, Math.floor((rawStat.wd.n || 4) / 2)), so: 0 }
      : null,
    pw: { wd: String(rawStat.pw || '').trim(), fri: String(rawStat.friPw || '').trim(), sat: '' },
    flags: {
      fast: Boolean(rawStat.wd?.fast || rawStat.fri?.fast),
      dualFri: Boolean(rawStat.dualFri),
      friAnom: Boolean(rawStat.friAnom),
      multiWave: Boolean(Array.isArray(rawStat.wd?.pk) && rawStat.wd.pk.length === 2),
      advDominant: Boolean((rawStat.wdAdv?.n || 0) >= (rawStat.wd?.n || 0) && (rawStat.wdAdv?.n || 0) >= 2),
      nightOpen: false
    },
    override: Boolean(rawStat.override),
    note: String(rawStat.note || '').trim()
  };
}

/**
 * Formats a timing window into clean human Hebrew without noisy precision.
 */
export function formatOracleWindow(win, { compact = false } = {}) {
  if (!win || !Number.isFinite(win.p50) || win.p50 < 0) return '';
  const iqr = Math.max(0, (win.p75 ?? win.p50) - (win.p25 ?? win.p50));
  const midStr = formatMinHHMM(win.p50, true);
  const loStr = formatMinHHMM(win.p25, true);
  const hiStr = formatMinHHMM(win.p75, true);
  if (iqr <= 30 || loStr === hiStr) {
    return compact ? `~${midStr}` : `בסביבות ${midStr}`;
  }
  if (iqr <= 90) {
    return compact ? `${loStr}–${hiStr}` : `בין ${loStr} ל-${hiStr}`;
  }
  return compact ? `משתנה (${loStr}–${hiStr})` : `משתנה (לרוב ${loStr}–${hiStr})`;
}

/**
 * Empirical Bayes per-day-of-week likelihood (Zero raw percentages exposed to UI).
 */
export function evaluateDayLikelihood(rawStat, daysMeta = {}, targetDow = 0) {
  const norm = normalizeStoreStat(rawStat, daysMeta);
  if (!norm || !Array.isArray(norm.dow)) {
    return { tier: 'unknown', label: 'אין מספיק מידע', dot: '?', pHat: 0, opened: 0, observed: 0 };
  }

  const dowObsArr = Array.isArray(daysMeta?.dow) && daysMeta.dow.length === 7
    ? daysMeta.dow.map((v) => Math.max(0, Math.floor(Number(v) || 0)))
    : [
      Math.round((Number(daysMeta?.wd) || 0) / 5),
      Math.round((Number(daysMeta?.wd) || 0) / 5),
      Math.round((Number(daysMeta?.wd) || 0) / 5),
      Math.round((Number(daysMeta?.wd) || 0) / 5),
      Math.round((Number(daysMeta?.wd) || 0) / 5),
      Math.floor(Number(daysMeta?.fri) || 0),
      Math.floor(Number(daysMeta?.sat) || 0)
    ];

  const d = Math.max(0, Math.min(6, Math.floor(Number(targetDow) || 0)));
  const k = Math.max(0, norm.dow[d] || 0);
  const n = Math.max(dowObsArr[d] || 0, k);

  if (n < 2) {
    if (k >= 1) {
      return { tier: 'sometimes', label: 'נפתחה (מדגם חלקי)', dot: '◐', pHat: 0.5, opened: k, observed: n };
    }
    return { tier: 'unknown', label: 'אין מספיק מידע', dot: '?', pHat: 0, opened: k, observed: n };
  }

  let pHat = 0;
  if (d >= 0 && d <= 4) {
    let wdOpened = 0;
    let wdObs = 0;
    for (let i = 0; i <= 4; i++) {
      const ki = Math.max(0, norm.dow[i] || 0);
      const oi = Math.max(dowObsArr[i] || 0, ki);
      wdOpened += Math.min(ki, oi);
      wdObs += oi;
    }
    const pWd = wdObs > 0 ? (wdOpened / wdObs) : 0;
    pHat = (k + EMPIRICAL_BAYES_ALPHA * pWd) / (n + EMPIRICAL_BAYES_ALPHA);
    if (k === 0 && n >= 3) {
      pHat = Math.min(pHat, 0.14);
    }
  } else {
    // Friday (5) & Motzaei Shabbat (6): NEVER shrink against weekdays
    pHat = n > 0 ? (k / n) : 0;
  }

  let tier = 'none';
  let label = 'ללא פתיחות ביום זה';
  let dot = '○';
  if (pHat >= 0.78) {
    tier = 'always';
    label = 'כמעט תמיד';
    dot = '●';
  } else if (pHat >= 0.52) {
    tier = 'likely';
    label = 'לרוב יש סל';
    dot = '●';
  } else if (pHat >= 0.25) {
    tier = 'sometimes';
    label = 'לפעמים';
    dot = '◐';
  } else if (pHat >= 0.08 && k > 0) {
    tier = 'rare';
    label = 'נדיר ביום זה';
    dot = '○';
  } else {
    tier = 'none';
    label = 'ללא פתיחות ביום זה';
    dot = '○';
  }

  return { tier, label, dot, pHat, opened: k, observed: n };
}

/**
 * Returns the same-day & evening-before windows applicable to a specific pickup day of week.
 */
export function getWindowsForPickupDow(norm, pickupDow) {
  if (!norm) return { same: null, adv: null, w2: null, pw: '' };
  if (pickupDow === 5) {
    return {
      same: norm.same.fri,
      adv: norm.adv.fri,
      w2: null,
      pw: norm.pw.fri || norm.pw.wd || ''
    };
  }
  if (pickupDow === 6) {
    return {
      same: norm.same.sat,
      adv: norm.adv.friSat || null,
      w2: null,
      pw: norm.pw.sat || norm.pw.wd || ''
    };
  }
  if (pickupDow === 0) {
    return {
      same: norm.same.wd,
      adv: norm.adv.sat || null,
      w2: norm.w2,
      pw: norm.pw.wd || ''
    };
  }
  return {
    same: norm.same.wd,
    adv: norm.adv.wd,
    w2: norm.w2,
    pw: norm.pw.wd || ''
  };
}

/**
 * Computes Smart-Start UTC ms (45 min before p25) for a target pickup date.
 */
export function computeSmartStartForDate(rawStat, targetDateIso, { horizon = 'auto', leadMin = 45, nowMs = Date.now(), daysMeta = null } = {}) {
  const norm = normalizeStoreStat(rawStat, daysMeta || {});
  if (!norm || !/^\d{4}-\d{2}-\d{2}$/.test(targetDateIso)) {
    return { startAtMs: 0, label: '', compactBtnLabel: '', horizonUsed: 'none', isFuture: false };
  }
  const pickupDow = dowOfISO(targetDateIso);
  if (daysMeta) {
    const lk = evaluateDayLikelihood(norm, daysMeta, pickupDow);
    if (lk.tier === 'none') {
      return { startAtMs: 0, label: '', compactBtnLabel: '', horizonUsed: 'none', isFuture: false };
    }
  }
  const wins = getWindowsForPickupDow(norm, pickupDow);
  const prevDateIso = addDaysISO(targetDateIso, -1);
  const todayIso = todayIsraelISO(0, nowMs);
  const tomorrowIso = addDaysISO(todayIso, 1);

  const buildCandidate = (dateIso, win, kind) => {
    if (!win || !Number.isFinite(win.p25) || win.p25 < 0) return null;
    const rawStart = roundMinTo5(win.p25 - leadMin);
    const startMin = win.p25 >= 7 * 60 ? Math.max(7 * 60, rawStart) : Math.max(0, rawStart);
    const hhmm = formatMinHHMM(startMin, false);
    const utcMs = israelLocalToUtcMs(dateIso, hhmm);
    if (!utcMs) return null;
    const dayPrefix = dateIso === todayIso
      ? 'היום'
      : (dateIso === tomorrowIso ? 'מחר' : `יום ${DOW_FULL_HE[dowOfISO(dateIso)]}`);
    return {
      startAtMs: utcMs,
      hhmm,
      dateIso,
      targetDateIso,
      horizonUsed: kind,
      isFuture: utcMs > (nowMs + 5 * 60 * 1000),
      label: `${dayPrefix} ב-${hhmm}`,
      compactBtnLabel: dateIso === todayIso ? hhmm : `${DOW_SHORT_HE[dowOfISO(dateIso)]} ${hhmm}`
    };
  };

  const advCand = (wins.adv && wins.adv.n >= 2) ? buildCandidate(prevDateIso, wins.adv, 'adv') : null;
  const sameCand = (wins.same && wins.same.n >= 2) ? buildCandidate(targetDateIso, wins.same, 'same') : null;
  const w2Cand = (wins.w2 && wins.w2.n >= 2) ? buildCandidate(targetDateIso, wins.w2, 'w2') : null;

  let chosen = null;
  if (horizon === 'same') {
    chosen = (sameCand && sameCand.isFuture)
      ? sameCand
      : ((w2Cand && w2Cand.isFuture) ? w2Cand : (sameCand || w2Cand));
  } else if (horizon === 'adv') {
    chosen = advCand;
  } else if (horizon === 'w2') {
    chosen = w2Cand;
  } else {
    if (advCand && advCand.isFuture) chosen = advCand;
    else if (sameCand && sameCand.isFuture) chosen = sameCand;
    else if (w2Cand && w2Cand.isFuture) chosen = w2Cand;
    else chosen = sameCand || w2Cand || advCand;
  }

  if (!chosen) {
    return { startAtMs: 0, label: '', compactBtnLabel: '', horizonUsed: 'none', isFuture: false };
  }
  return chosen;
}

/**
 * Layer-A Instant Passive Status for TODAY (0ms, 0 network calls).
 * Accepts optional precomputed `ctx` from buildTodayContext() for O(1) batch performance.
 */
export function computeTodayStatus(rawStat, daysMeta = {}, activeWatch = null, nowMsOrCtx = Date.now()) {
  const ctx = (nowMsOrCtx && typeof nowMsOrCtx === 'object')
    ? nowMsOrCtx
    : buildTodayContext(Number(nowMsOrCtx) || Date.now());
  const { todayIso, tomorrowIso, todayDow, tomorrowDow, nowMin } = ctx;
  const norm = normalizeStoreStat(rawStat, daysMeta);

  // 1. Live ground truth from an active watch if checked today
  if (activeWatch && activeWatch.lastPickupDate === todayIso && activeWatch.lastCheckedAtMs) {
    const items = Number(activeWatch.lastItemsLeft) || 0;
    const watchEndMin = parsePickupEndMin(activeWatch.lastPickupWindow || '');
    const watchWindowExpired = watchEndMin > 0 && nowMin >= (watchEndMin - 10);
    if (items > 0 && !watchWindowExpired) {
      return {
        code: 'watch_open_today',
        tone: 'live',
        headline: `פתוח עכשיו · ${items === 1 ? 'סל אחד' : `${items} סלים`}`,
        subline: activeWatch.lastPickupWindow ? `איסוף ${activeWatch.lastPickupWindow}` : '',
        sortMin: -1,
        tonightSortMin: 9999,
        expectedToday: true,
        expectedTonightForTomorrow: false,
        fast: Boolean(norm?.flags.fast)
      };
    }
    if (items > 0 && watchWindowExpired) {
      // Stale open count after pickup window closed — fall through to calibrated oracle status
    } else {
    const todayWinsW = norm ? getWindowsForPickupDow(norm, todayDow) : null;
    const w2Upcoming = Boolean(todayWinsW?.w2 && nowMin <= (todayWinsW.w2.p75 + 15));
    return {
      code: 'watch_sold_out_today',
      tone: 'passed',
      headline: 'נפתח היום וכבר אזל',
      subline: w2Upcoming
        ? `צפוי גל שני היום ${formatOracleWindow(todayWinsW.w2, { compact: true })}`
        : 'עודכן ממעקב פעיל',
      sortMin: 9999,
      tonightSortMin: 9999,
      expectedToday: false,
      expectedTonightForTomorrow: false,
      fast: Boolean(norm?.flags.fast)
    };
    }
  }

  if (!norm) {
    return {
      code: 'no_data',
      tone: 'none',
      headline: '',
      subline: '',
      sortMin: 9999,
      tonightSortMin: 9999,
      expectedToday: false,
      expectedTonightForTomorrow: false,
      fast: false
    };
  }

  const todayLk = evaluateDayLikelihood(norm, daysMeta, todayDow);
  const tomorrowLk = evaluateDayLikelihood(norm, daysMeta, tomorrowDow);
  const todayWins = getWindowsForPickupDow(norm, todayDow);
  const tomorrowWins = getWindowsForPickupDow(norm, tomorrowDow);

  const tonightAdv = (
    tomorrowWins.adv &&
    tomorrowWins.adv.n >= 2 &&
    (tomorrowLk.tier === 'always' || tomorrowLk.tier === 'likely' || tomorrowLk.tier === 'sometimes')
  ) ? tomorrowWins.adv : null;
  const tonightAdvUpcoming = Boolean(tonightAdv && nowMin <= (tonightAdv.p75 + 25));
  const tonightSortMin = tonightAdvUpcoming ? tonightAdv.p50 : 9999;

  const findNextLikelyDay = () => {
    for (let off = 1; off <= 6; off++) {
      const nextIso = addDaysISO(todayIso, off);
      const nextDow = dowOfISO(nextIso);
      const lk = evaluateDayLikelihood(norm, daysMeta, nextDow);
      if (lk.tier === 'always' || lk.tier === 'likely') {
        const w = getWindowsForPickupDow(norm, nextDow);
        const tStr = w.same ? formatOracleWindow(w.same, { compact: true }) : (w.adv ? `ערב לפני ${formatOracleWindow(w.adv, { compact: true })}` : '');
        const dayWord = off === 1 ? `מחר (${DOW_SHORT_HE[nextDow]})` : `יום ${DOW_FULL_HE[nextDow]}`;
        return `${dayWord}${tStr ? ` ${tStr}` : ''}`;
      }
    }
    return '';
  };

  // Handle unknown (not enough observations yet on today's DOW) cleanly
  if (todayLk.tier === 'unknown') {
    if (tonightAdvUpcoming) {
      return {
        code: 'tonight_for_tomorrow',
        tone: 'evening',
        headline: `נפתח הערב למחר ${formatOracleWindow(tonightAdv, { compact: true })}`,
        subline: norm.note || '',
        sortMin: tonightAdv.p50,
        tonightSortMin,
        expectedToday: false,
        expectedTonightForTomorrow: true,
        fast: norm.flags.fast
      };
    }
    if (norm.override && norm.note) {
      return {
        code: 'override_note_only',
        tone: 'soon',
        headline: `${norm.note}`,
        subline: '',
        sortMin: 9999,
        tonightSortMin: 9999,
        expectedToday: false,
        expectedTonightForTomorrow: false,
        fast: norm.flags.fast
      };
    }
    return {
      code: 'insufficient',
      tone: 'none',
      headline: '',
      subline: '',
      sortMin: 9999,
      tonightSortMin: 9999,
      expectedToday: false,
      expectedTonightForTomorrow: false,
      fast: norm.flags.fast
    };
  }

  // If store rarely/never opens on today's day-of-week
  if (todayLk.tier === 'none' || todayLk.tier === 'rare') {
    if (tonightAdvUpcoming) {
      return {
        code: 'tonight_for_tomorrow',
        tone: 'evening',
        headline: `נפתח הערב למחר ${formatOracleWindow(tonightAdv, { compact: true })}`,
        subline: `לרוב ללא איסוף בימי ${DOW_SHORT_HE[todayDow]}`,
        sortMin: tonightAdv.p50,
        tonightSortMin,
        expectedToday: false,
        expectedTonightForTomorrow: true,
        fast: norm.flags.fast
      };
    }
    const nxt = findNextLikelyDay();
    return {
      code: 'off_today',
      tone: 'off',
      headline: `לרוב ללא סלים בימי ${DOW_SHORT_HE[todayDow]}`,
      subline: nxt ? `הבא הצפוי: ${nxt}` : '',
      sortMin: 9999,
      tonightSortMin: 9999,
      expectedToday: false,
      expectedTonightForTomorrow: false,
      fast: norm.flags.fast
    };
  }

  const fastTag = norm.flags.fast ? ' · נחטף מהר' : '';
  const sameWin = todayWins.same;
  const w2Win = todayWins.w2;
  const isStrongToday = todayLk.tier === 'always' || todayLk.tier === 'likely';

  if (sameWin) {
    const winTxt = formatOracleWindow(sameWin, { compact: true });
    if (nowMin < sameWin.p25) {
      const prefix = isStrongToday ? 'צפוי היום' : 'אולי היום';
      return {
        code: 'upcoming_today',
        tone: 'soon',
        headline: `${prefix} ${winTxt}${fastTag}`,
        subline: tonightAdvUpcoming
          ? `נפתח גם הערב למחר ${formatOracleWindow(tonightAdv, { compact: true })}`
          : (w2Win ? `גל נוסף לרוב ${formatOracleWindow(w2Win, { compact: true })}` : ''),
        sortMin: sameWin.p50,
        tonightSortMin,
        expectedToday: isStrongToday,
        expectedTonightForTomorrow: tonightAdvUpcoming,
        fast: norm.flags.fast
      };
    }
    if (nowMin <= sameWin.p75 + 20) {
      return {
        code: 'in_window_now',
        tone: 'now',
        headline: `חלון פתיחה עכשיו (${winTxt})${fastTag}`,
        subline: 'שווה לבדוק מצב חי או להפעיל מעקב',
        sortMin: nowMin,
        tonightSortMin,
        expectedToday: isStrongToday,
        expectedTonightForTomorrow: tonightAdvUpcoming,
        fast: norm.flags.fast
      };
    }
    if (w2Win && nowMin <= w2Win.p75 + 20) {
      const w2Txt = formatOracleWindow(w2Win, { compact: true });
      const inW2 = nowMin >= w2Win.p25;
      return {
        code: inW2 ? 'in_w2_now' : 'upcoming_w2',
        tone: inW2 ? 'now' : 'soon',
        headline: inW2 ? `גל שני עכשיו (${w2Txt})${fastTag}` : `צפוי גל שני היום ${w2Txt}${fastTag}`,
        subline: `גל ראשון (${winTxt}) כבר עבר`,
        sortMin: inW2 ? nowMin : w2Win.p50,
        tonightSortMin,
        expectedToday: isStrongToday,
        expectedTonightForTomorrow: tonightAdvUpcoming,
        fast: norm.flags.fast
      };
    }
    if (tonightAdvUpcoming) {
      return {
        code: 'passed_today_tonight_adv',
        tone: 'evening',
        headline: `נפתח הערב למחר ${formatOracleWindow(tonightAdv, { compact: true })}`,
        subline: `חלון היום (${winTxt}) כנראה עבר`,
        sortMin: tonightAdv.p50,
        tonightSortMin,
        expectedToday: false,
        expectedTonightForTomorrow: true,
        fast: norm.flags.fast
      };
    }
    const nxt = findNextLikelyDay();
    return {
      code: 'passed_today',
      tone: 'passed',
      headline: `חלון היום (${winTxt}) כנראה עבר`,
      subline: nxt ? `הבא הצפוי: ${nxt}` : '',
      sortMin: 9999,
      tonightSortMin: 9999,
      expectedToday: false,
      expectedTonightForTomorrow: false,
      fast: norm.flags.fast
    };
  }

  // Advance-only store (opens evening before, no same-day window)
  if (tonightAdvUpcoming) {
    return {
      code: 'tonight_for_tomorrow',
      tone: 'evening',
      headline: `נפתח הערב למחר ${formatOracleWindow(tonightAdv, { compact: true })}${fastTag}`,
      subline: 'חנות שפותחת סלים יום מראש',
      sortMin: tonightAdv.p50,
      tonightSortMin,
      expectedToday: false,
      expectedTonightForTomorrow: true,
      fast: norm.flags.fast
    };
  }
  if (todayWins.adv) {
    return {
      code: 'opened_yesterday_eve',
      tone: 'passed',
      headline: `סל היום נפתח לרוב אמש (${formatOracleWindow(todayWins.adv, { compact: true })})`,
      subline: norm.flags.fast ? 'לרוב נחטף כבר בערב שלפני' : '',
      sortMin: 9999,
      tonightSortMin: 9999,
      expectedToday: false,
      expectedTonightForTomorrow: false,
      fast: norm.flags.fast
    };
  }

  if (norm.flags.fast && isStrongToday) {
    return {
      code: 'fast_unknown_time',
      tone: 'soon',
      headline: `נפתח לרוב בימי ${DOW_SHORT_HE[todayDow]} · נחטף מהר`,
      subline: 'מומלץ מעקב חי',
      sortMin: 12 * 60,
      tonightSortMin,
      expectedToday: true,
      expectedTonightForTomorrow: tonightAdvUpcoming,
      fast: true
    };
  }

  return {
    code: 'insufficient',
    tone: 'none',
    headline: '',
    subline: '',
    sortMin: 9999,
    tonightSortMin: 9999,
    expectedToday: false,
    expectedTonightForTomorrow: false,
    fast: norm.flags.fast
  };
}

/**
 * Full 7-day plan model for the "מתי כדאי לצוד?" Bottom Sheet.
 * Suppresses misleading windows & Smart-Start when likelihood.tier === 'none' (closed on that day!).
 */
export function buildDayPlan(rawStat, daysMeta = {}, targetDateIso = '', nowMs = Date.now()) {
  const dateIso = /^\d{4}-\d{2}-\d{2}$/.test(targetDateIso) ? targetDateIso : todayIsraelISO(0, nowMs);
  const dow = dowOfISO(dateIso);
  const norm = normalizeStoreStat(rawStat, daysMeta);
  const likelihood = evaluateDayLikelihood(norm, daysMeta, dow);
  const rawWins = getWindowsForPickupDow(norm, dow);

  const isClosedDay = likelihood.tier === 'none';
  const emptySmart = { startAtMs: 0, label: '', compactBtnLabel: '', horizonUsed: 'none', isFuture: false };

  const advWindow = isClosedDay ? null : rawWins.adv;
  const sameWindow = isClosedDay ? null : rawWins.same;
  const w2Window = isClosedDay ? null : rawWins.w2;
  const smartAuto = isClosedDay ? emptySmart : computeSmartStartForDate(norm, dateIso, { horizon: 'auto', nowMs });
  const smartSame = isClosedDay ? emptySmart : computeSmartStartForDate(norm, dateIso, { horizon: 'same', nowMs });
  const hasDualHorizon = Boolean(advWindow && sameWindow && advWindow.n >= 2 && sameWindow.n >= 2);

  return {
    dateIso,
    dow,
    dayNameHe: DOW_FULL_HE[dow],
    prevEveHe: DOW_PREV_EVE_HE[dow],
    likelihood,
    advWindow,
    advWindowText: advWindow ? formatOracleWindow(advWindow) : '',
    sameWindow,
    sameWindowText: sameWindow ? formatOracleWindow(sameWindow) : '',
    w2Window,
    w2WindowText: w2Window ? formatOracleWindow(w2Window) : '',
    pickupWindow: isClosedDay ? '' : rawWins.pw,
    selloutMin: sameWindow?.so || 0,
    fast: Boolean(norm?.flags.fast),
    nightOpen: Boolean(!isClosedDay && norm?.flags.nightOpen),
    dualFri: Boolean(!isClosedDay && norm?.flags.dualFri && dow === 5),
    hasDualHorizon,
    smartAuto,
    smartSame,
    override: Boolean(norm?.override),
    note: norm?.note || ''
  };
}

/**
 * Builds the 7 upcoming dates starting from today (sorted Sun..Sat for the 7-day pill bar).
 */
export function buildWeekSelectorDays(nowMs = Date.now()) {
  const todayIso = todayIsraelISO(0, nowMs);
  const todayDow = dowOfISO(todayIso);
  const items = [];
  for (let targetDow = 0; targetDow < 7; targetDow++) {
    const delta = (targetDow - todayDow + 7) % 7;
    const dateIso = addDaysISO(todayIso, delta);
    items.push({
      dow: targetDow,
      shortHe: DOW_SHORT_HE[targetDow],
      fullHe: DOW_FULL_HE[targetDow],
      dateIso,
      isToday: delta === 0,
      isTomorrow: delta === 1
    });
  }
  return items;
}

/**
 * Clean natural-language schedule modal tip (Zero raw %).
 */
export function buildScheduleOracleTip(rawStat, daysMeta = {}, targetDateIso = '') {
  if (!rawStat || !/^\d{4}-\d{2}-\d{2}$/.test(targetDateIso)) return '';
  const plan = buildDayPlan(rawStat, daysMeta, targetDateIso);
  if (plan.likelihood.tier === 'unknown') return '';
  const parts = [];
  if (plan.advWindowText) parts.push(`בערב שלפני (${plan.prevEveHe}): ${plan.advWindowText}`);
  if (plan.sameWindowText) parts.push(`באותו היום: ${plan.sameWindowText}`);
  if (plan.w2WindowText) parts.push(`גל נוסף: ${plan.w2WindowText}`);
  const verdict = `יום ${plan.dayNameHe}: ${plan.likelihood.label}`;
  if (!parts.length) return `${verdict}${plan.fast && plan.likelihood.tier !== 'none' ? ' · נחטף מהר' : ''}`;
  return `${verdict} — ${parts.join(' · ')}${plan.fast ? ' · נחטף מהר' : ''}`;
}

/**
 * Returns formatted pickup window info ("מתי אוספים את הסל") for store cards.
 * Priority: 1) Live activeWatch.lastPickupWindow (today/tomorrow), 2) Calibrated stat.pw (weekday / Friday).
 */
export function getStorePickupWindowDisplay(rawStat, activeWatch = null, nowMsOrCtx = Date.now(), status = null) {
  const ctx = (nowMsOrCtx && typeof nowMsOrCtx === 'object')
    ? nowMsOrCtx
    : buildTodayContext(Number(nowMsOrCtx) || Date.now());
  const { todayIso, tomorrowIso, todayDow, tomorrowDow } = ctx;
  const fmtWin = (w = '') => String(w || '').trim().replace(/\s*[-–—]\s*/g, '–');

  // 1. Live active watch ground truth (only if matching watch targetDate, or watch has no future targetDate)
  const watchTargetDate = String(activeWatch?.targetDate || '').trim();
  const isFutureTargetedWatch = /^\d{4}-\d{2}-\d{2}$/.test(watchTargetDate) && watchTargetDate > todayIso;
  const liveMatchesTarget = !isFutureTargetedWatch || (activeWatch?.lastPickupDate === watchTargetDate);
  if (activeWatch && liveMatchesTarget && activeWatch.lastPickupWindow && (!activeWatch.lastPickupDate || activeWatch.lastPickupDate >= todayIso)) {
    const win = fmtWin(activeWatch.lastPickupWindow);
    if (win) {
      const dayTag = activeWatch.lastPickupDate === todayIso
        ? 'היום'
        : (activeWatch.lastPickupDate === tomorrowIso ? 'מחר' : '');
      return { primary: win, dayTag, friAlt: '', isLive: true };
    }
  }

  // 2. Calibrated historical pickup windows (pw: [wd, fri, sat])
  const norm = normalizeStoreStat(rawStat);
  if (!norm || !norm.pw) return null;
  const wd = fmtWin(norm.pw.wd);
  const fri = fmtWin(norm.pw.fri);
  const sat = fmtWin(norm.pw.sat);
  if (!wd && !fri && !sat) return null;

  if (isFutureTargetedWatch) {
    const tgtDow = dowOfISO(watchTargetDate);
    if (tgtDow === 5) {
      const p = fri || wd;
      if (p) return { primary: p, dayTag: 'שישי', friAlt: '', isLive: false };
    }
    if (tgtDow === 6) {
      const p = sat || wd;
      if (p) return { primary: p, dayTag: 'שבת', friAlt: '', isLive: false };
    }
    if (wd) return { primary: wd, dayTag: '', friAlt: '', isLive: false };
  }
  if (todayDow === 5) {
    const p = fri || wd;
    if (p) return { primary: p, dayTag: fri ? 'שישי' : '', friAlt: '', isLive: false };
  }
  if (tomorrowDow === 5 && status?.expectedTonightForTomorrow) {
    const p = fri || wd;
    if (p) return { primary: p, dayTag: 'מחר ו׳', friAlt: '', isLive: false };
  }
  if (todayDow === 6) {
    const p = sat || wd;
    if (p) return { primary: p, dayTag: sat ? 'שבת' : '', friAlt: '', isLive: false };
  }
  if (tomorrowDow === 6 && status?.expectedTonightForTomorrow) {
    const p = sat || wd;
    if (p) return { primary: p, dayTag: 'מחר ש׳', friAlt: '', isLive: false };
  }
  if (wd) {
    const friAlt = (fri && fri !== wd) ? fri : '';
    return { primary: wd, dayTag: '', friAlt, isLive: false };
  }
  if (fri) return { primary: fri, dayTag: 'שישי', friAlt: '', isLive: false };
  return { primary: sat, dayTag: 'שבת', friAlt: '', isLive: false };
}

/**
 * Concise 1-line expected drop forecast for an Active Watch card (respects targetDate if set, or today/tonight).
 */
export function buildWatchForecastSummary(rawStat, daysMeta = {}, watch = null, nowMsOrCtx = Date.now()) {
  if (!watch || !rawStat) return null;
  const ctx = (nowMsOrCtx && typeof nowMsOrCtx === 'object')
    ? nowMsOrCtx
    : buildTodayContext(Number(nowMsOrCtx) || Date.now());

  if (watch.targetDate && /^\d{4}-\d{2}-\d{2}$/.test(watch.targetDate) && watch.targetDate > ctx.todayIso) {
    const plan = buildDayPlan(rawStat, daysMeta, watch.targetDate, ctx.nowMs);
    if (plan.likelihood.tier === 'unknown') return null;
    const parts = [];
    if (plan.advWindow) {
      parts.push(`${plan.prevEveHe} ${formatOracleWindow(plan.advWindow, { compact: true })}`);
    }
    if (plan.sameWindow) {
      parts.push(`באותו יום ${formatOracleWindow(plan.sameWindow, { compact: true })}`);
    } else if (plan.w2Window) {
      parts.push(`גל נוסף ${formatOracleWindow(plan.w2Window, { compact: true })}`);
    }
    if (parts.length) {
      const fastTag = plan.fast ? ' · נחטף מהר' : '';
      return {
        tone: plan.advWindow && !plan.sameWindow ? 'evening' : 'soon',
        headline: `צפי פתיחה: ${parts.join(' · ')}${fastTag}`,
        subline: plan.likelihood.label && plan.likelihood.tier !== 'always' ? `יום ${plan.dayNameHe}: ${plan.likelihood.label}` : ''
      };
    }
    if (plan.likelihood.tier === 'none' || plan.likelihood.tier === 'rare') {
      return {
        tone: 'off',
        headline: `יום ${plan.dayNameHe}: ${plan.likelihood.label}`,
        subline: ''
      };
    }
    return null;
  }

  const st = computeTodayStatus(rawStat, daysMeta, watch, ctx);
  if (!st.headline) return null;
  return { tone: st.tone, headline: st.headline, subline: st.subline || '' };
}

function parsePickupEndMin(pwStr = '') {
  const m = String(pwStr || '').trim().match(/(\d{1,2}):(\d{2})\s*[-–—]\s*(\d{1,2}):(\d{2})/);
  if (!m) return -1;
  const h1 = Number(m[1]), m1 = Number(m[2]);
  const h2 = Number(m[3]), m2 = Number(m[4]);
  if (h1 > 23 || m1 > 59 || h2 > 23 || m2 > 59) return -1;
  const startMin = h1 * 60 + m1;
  let endMin = h2 * 60 + m2;
  if (endMin <= startMin) endMin += 1440; // overnight window (e.g. 23:30-00:30)
  return endMin;
}

/**
 * Computes the clear, intent-first 1-tap primary watch action for a store card:
 * - "עקוב להיום"    -> today is still expected / in window (smartStart if future, else immediate)
 * - "עקוב למחר"     -> tonight advance drop for tomorrow, OR today's pickup window physically ended / sold out / closed today
 * - "עקוב ליום X"   -> today over AND tomorrow is closed (e.g. Fri afternoon for kosher store -> Sun)
 * - "עקוב לסל הבא"  -> insufficient data OR statistical window passed while today's pickup is still open (zero missed late drops)
 */
export function computePrimaryWatchIntent(rawStat, daysMeta = {}, activeWatch = null, nowMsOrCtx = Date.now(), preStatus = null) {
  const ctx = (nowMsOrCtx && typeof nowMsOrCtx === 'object')
    ? nowMsOrCtx
    : buildTodayContext(Number(nowMsOrCtx) || Date.now());
  const { nowMs, todayIso, tomorrowIso, todayDow, tomorrowDow, nowMin } = ctx;
  const fallbackNext = {
    intent: 'next_any',
    baseLabel: 'עקוב לסל הבא',
    toastScope: 'לסל הבא',
    targetDate: '',
    startAtMs: 0,
    smartStartLabel: '',
    isFutureSmart: false
  };

  const norm = normalizeStoreStat(rawStat, daysMeta);
  if (!norm) return fallbackNext;

  const status = preStatus || computeTodayStatus(norm, daysMeta, activeWatch, ctx);
  const todayWins = getWindowsForPickupDow(norm, todayDow);
  const todayLk = evaluateDayLikelihood(norm, daysMeta, todayDow);
  const tomorrowLk = evaluateDayLikelihood(norm, daysMeta, tomorrowDow);

  // 1. Tonight opens in advance for tomorrow
  if (status.code === 'tonight_for_tomorrow' || status.code === 'passed_today_tonight_adv') {
    const advCand = computeSmartStartForDate(norm, tomorrowIso, { horizon: 'adv', nowMs, daysMeta });
    const isFutureSmart = Boolean(advCand && advCand.isFuture && advCand.startAtMs > 0);
    return {
      intent: 'tomorrow',
      baseLabel: 'עקוב למחר',
      toastScope: 'למחר',
      targetDate: tomorrowIso,
      startAtMs: isFutureSmart ? advCand.startAtMs : 0,
      smartStartLabel: isFutureSmart ? advCand.label : '',
      isFutureSmart
    };
  }

  const nearMidnightCutoff = nowMin >= (23 * 60 + 45);

  // 2. Still expected / open today (upcoming, in-window, wave-2, or fast-today; skip near 23:55 expiry)
  if (
    !nearMidnightCutoff && (
      status.code === 'upcoming_today' ||
      status.code === 'upcoming_w2' ||
      status.code === 'in_window_now' ||
      status.code === 'in_w2_now' ||
      status.code === 'fast_unknown_time' ||
      status.code === 'watch_open_today'
    )
  ) {
    const useSmart = status.code === 'upcoming_today' || status.code === 'upcoming_w2';
    const sameCand = useSmart
      ? computeSmartStartForDate(norm, todayIso, { horizon: 'same', nowMs, daysMeta })
      : null;
    const isFutureSmart = Boolean(sameCand && sameCand.isFuture && sameCand.startAtMs > 0);
    return {
      intent: 'today',
      baseLabel: 'עקוב להיום',
      toastScope: 'להיום',
      targetDate: todayIso,
      startAtMs: isFutureSmart ? sameCand.startAtMs : 0,
      smartStartLabel: isFutureSmart ? sameCand.label : '',
      isFutureSmart
    };
  }

  // 3. Check if today is physically / definitively over (never lock to tomorrow while late same-day drop is still possible!)
  const liveTodayPw = (activeWatch && activeWatch.lastPickupDate === todayIso && activeWatch.lastPickupWindow)
    ? activeWatch.lastPickupWindow
    : '';
  const todayPickupEndMin = parsePickupEndMin(liveTodayPw || todayWins.pw || '');
  const pickupEndedToday = todayPickupEndMin > 0 && nowMin >= (todayPickupEndMin - 10);
  const w2StillPossible = Boolean(todayWins.w2 && nowMin <= (todayWins.w2.p75 + 15));
  const todayDefinitelyOver = Boolean(
    nearMidnightCutoff ||
    pickupEndedToday ||
    todayLk.tier === 'none' ||
    (status.code === 'watch_sold_out_today' && !w2StillPossible)
  );

  if (todayDefinitelyOver) {
    // 3a. Tomorrow is viable (not strictly closed)
    if (tomorrowLk.tier === 'always' || tomorrowLk.tier === 'likely' || tomorrowLk.tier === 'sometimes') {
      const smartTmrw = computeSmartStartForDate(norm, tomorrowIso, { horizon: 'auto', nowMs, daysMeta });
      const isFutureSmart = Boolean(smartTmrw && smartTmrw.isFuture && smartTmrw.startAtMs > 0);
      return {
        intent: 'tomorrow',
        baseLabel: 'עקוב למחר',
        toastScope: 'למחר',
        targetDate: tomorrowIso,
        startAtMs: isFutureSmart ? smartTmrw.startAtMs : 0,
        smartStartLabel: isFutureSmart ? smartTmrw.label : '',
        isFutureSmart
      };
    }

    // 3b. Tomorrow is closed (e.g. Fri afternoon for a kosher store closed on Shabbat) -> jump to next likely day
    if (tomorrowLk.tier === 'none') {
      for (let off = 2; off <= 6; off++) {
        const nextIso = addDaysISO(todayIso, off);
        const nextDow = dowOfISO(nextIso);
        const lk = evaluateDayLikelihood(norm, daysMeta, nextDow);
        if (lk.tier === 'always' || lk.tier === 'likely') {
          const smartNxt = computeSmartStartForDate(norm, nextIso, { horizon: 'auto', nowMs, daysMeta });
          const isFutureSmart = Boolean(smartNxt && smartNxt.isFuture && smartNxt.startAtMs > 0);
          return {
            intent: 'next_day',
            baseLabel: `עקוב ליום ${DOW_SHORT_HE[nextDow]}`,
            toastScope: `ליום ${DOW_FULL_HE[nextDow]}`,
            targetDate: nextIso,
            startAtMs: isFutureSmart ? smartNxt.startAtMs : 0,
            smartStartLabel: isFutureSmart ? smartNxt.label : '',
            isFutureSmart
          };
        }
      }
    }
  }

  // 4. Default safe catch-all: "עקוב לסל הבא" (48h immediate — catches late drop today AND tomorrow)
  return fallbackNext;
}
