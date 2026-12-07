// Pulse Duo v7.7.1 — Calendar 4.0: Voice-First, Schedule-Native, Minimalist Hub & Action Receipt
import {
  HEB_DOW_FULL, HEB_DOW_SHORT,
  todayISO, addDaysISO, parseLocalDate, timeToMin, formatShortHebDate, esc
} from './constants.js';
import { CalendarEngine } from './calendar.js';
import { FeedbackEngine } from './engines.js';
import { NLPEngine } from './nlp-ai.js';
import { safeNormCalendarEvent } from './v65-hardening.js?v=7.5.1';
import {
  extractRelativeEventTime,
  extractUrgentCalReminder,
  stripUrgentFillerFromTitle
} from './v76-voice-whisper.js?v=7.7.1';

export const V77_VERSION = '7.7.1';


const LS_OFF_TAGS = 'ra_v77_off_tags';

function loadOffTagsMap() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_OFF_TAGS) || 'null');
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  } catch {}
  return {};
}

function getStoredOffTag(partnerId, dateIso) {
  const map = loadOffTagsMap();
  return String(map[`${partnerId}_${dateIso}`] || '');
}

function setStoredOffTag(partnerId, dateIso, label = '') {
  const map = loadOffTagsMap();
  const key = `${partnerId}_${dateIso}`;
  if (label) map[key] = String(label).slice(0, 32);
  else delete map[key];
  // Auto-prune entries older than 30 days
  const cutoff = addDaysISO(todayISO(0), -30);
  for (const k of Object.keys(map)) {
    const dt = k.split('_')[1] || '';
    if (dt && dt < cutoff) delete map[k];
  }
  try { localStorage.setItem(LS_OFF_TAGS, JSON.stringify(map)); } catch {}
}

export const SHIFT_TAG_LABELS = {
  wfh: '🏠 מהבית',
  sick: '🤒 מחלה',
  miluim: '🪖 מילואים',
  half_day: '✂️ חצי יום'
};

const PARTNER_META = {
  ronen: { name: 'רונן', icon: '🔵', defStart: '08:30', defEnd: '17:00' },
  adi: { name: 'עדי', icon: '🩷', defStart: '09:00', defEnd: '17:30' }
};

const HEB_DOW_MAP = {
  'ראשון': 0, 'א': 0,
  'שני': 1, 'ב': 1,
  'שלישי': 2, 'ג': 2,
  'רביעי': 3, 'ד': 3,
  'חמישי': 4, 'ה': 4,
  'שישי': 5, 'ו': 5,
  'שבת': 6
};

const HEB_HOUR_WORDS = {
  'אחת עשרה': 11, 'אחד עשרה': 11,
  'שתים עשרה': 12, 'שתיים עשרה': 12,
  'חצות': 0, 'צהריים': 12,
  'אחת': 1, 'אחד': 1,
  'שתיים': 2, 'שניים': 2, 'שתים': 2,
  'שלוש': 3, 'שלושה': 3,
  'ארבע': 4, 'ארבעה': 4,
  'חמש': 5, 'חמישה': 5,
  'שש': 6, 'שישה': 6,
  'שבע': 7, 'שבעה': 7,
  'שמונה': 8,
  'תשע': 9, 'תשעה': 9,
  'עשר': 10, 'עשרה': 10
};

function pad2(n) { return String(Math.max(0, Math.floor(Number(n) || 0))).padStart(2, '0'); }

export function minToHHMM(totalMin) {
  const m = Math.max(0, Math.min(23 * 60 + 59, Math.round(Number(totalMin) || 0)));
  return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
}

function addMinutesHHMM(hhmm = '09:00', deltaMin = 60) {
  const base = timeToMin(hhmm);
  if (base === null) return '10:00';
  return minToHHMM(base + deltaMin);
}

function dateDow(iso = '') {
  const d = parseLocalDate(iso);
  return d ? d.getDay() : 0;
}

function formatDayShortLabel(iso = '', today = todayISO(0)) {
  if (!iso) return '';
  const tom = addDaysISO(today, 1);
  const dow = HEB_DOW_SHORT[dateDow(iso)] || '';
  const dmy = formatShortHebDate ? formatShortHebDate(iso) : iso.slice(5).split('-').reverse().join('/');
  if (iso === today) return `היום (${dow}׳ ${dmy})`;
  if (iso === tom) return `מחר (${dow}׳ ${dmy})`;
  return `יום ${HEB_DOW_FULL[dateDow(iso)] || dow} (${dmy})`;
}

// =========================================================================
// 1. Effective Shift Reader + Compact Live calState Builder (<600B)
// =========================================================================
export function getEffectiveShiftForDate(app, partnerId, dateIso) {
  const ws = app?.workSchedules?.[partnerId];
  const ov = ws?.overrides?.[dateIso];
  if (ov !== undefined && ov !== null) {
    if (ov.__off === true || (Array.isArray(ov) && ov.length === 0)) {
      const storedLbl = getStoredOffTag(partnerId, dateIso);
      return { blocks: [], isOverride: true, isOff: true, label: String(ov.label || storedLbl || '') };
    }
    if (Array.isArray(ov)) {
      const clean = ov
        .filter(b => b && timeToMin(b.start) !== null && timeToMin(b.end) !== null && timeToMin(b.end) > timeToMin(b.start))
        .map(b => ({ start: b.start, end: b.end, ...(b.label ? { label: String(b.label).slice(0, 40) } : {}) }));
      return { blocks: clean, isOverride: true, isOff: clean.length === 0, label: clean[0]?.label || '' };
    }
  }
  if (!ws || ws.enabled === false) {
    return { blocks: [], isOverride: false, isOff: true, label: '' };
  }
  const dow = dateDow(dateIso);
  if (dow === 5) {
    if (ws.fridayMode === 'off') {
      return { blocks: [], isOverride: false, isOff: true, label: '' };
    }
    if (ws.fridayMode === 'alternate') {
      const anchor = ws.fridayAnchor || '2026-01-02';
      const d1 = parseLocalDate(dateIso);
      const d0 = parseLocalDate(anchor);
      if (d1 && d0) {
        const utc1 = Date.UTC(d1.getFullYear(), d1.getMonth(), d1.getDate());
        const utc0 = Date.UTC(d0.getFullYear(), d0.getMonth(), d0.getDate());
        const weeks = Math.round((utc1 - utc0) / (7 * 86400000));
        if (Math.abs(weeks) % 2 !== 0) {
          return { blocks: [], isOverride: false, isOff: true, label: '' };
        }
      }
    }
  }
  const raw = Array.isArray(ws.days?.[dow]) ? ws.days[dow] : [];
  const blocks = raw
    .filter(b => b && timeToMin(b.start) !== null && timeToMin(b.end) !== null && timeToMin(b.end) > timeToMin(b.start))
    .map(b => ({ start: b.start, end: b.end, ...(b.label ? { label: String(b.label).slice(0, 40) } : {}) }));
  return { blocks, isOverride: false, isOff: blocks.length === 0, label: blocks[0]?.label || '' };
}

export function getTypicalWeekdayShift(app, partnerId) {
  const ws = app?.workSchedules?.[partnerId];
  if (ws?.days) {
    for (let dow = 0; dow <= 4; dow++) {
      const arr = ws.days[dow];
      if (Array.isArray(arr) && arr.length) {
        const b = arr[0];
        if (timeToMin(b?.start) !== null && timeToMin(b?.end) !== null && timeToMin(b.end) > timeToMin(b.start)) {
          return { start: b.start, end: b.end };
        }
      }
    }
  }
  const def = PARTNER_META[partnerId] || PARTNER_META.ronen;
  return { start: def.defStart, end: def.defEnd };
}

function formatShiftSummaryStr(eff) {
  if (!eff || eff.isOff || !eff.blocks?.length) {
    return eff?.label ? `חופש (${eff.label})` : 'חופש';
  }
  const span = eff.blocks.map(b => `${b.start}–${b.end}`).join(' / ');
  const lbl = eff.blocks.find(b => b.label)?.label || '';
  return lbl ? `${span} (${lbl})` : span;
}

export function buildCalStateSnapshot(app, today = todayISO(0)) {
  const next10Days = [];
  for (let i = 0; i < 10; i++) {
    const iso = addDaysISO(today, i);
    const dow = HEB_DOW_SHORT[dateDow(iso)] || '';
    const rEff = getEffectiveShiftForDate(app, 'ronen', iso);
    const aEff = getEffectiveShiftForDate(app, 'adi', iso);
    const fmtCompact = (eff) => {
      if (!eff.blocks.length) return 'off';
      const base = eff.blocks.map(b => `${b.start}-${b.end}`).join(',');
      const lbl = eff.blocks[0]?.label || '';
      return lbl ? `${base}(${lbl.replace(/[^\u0590-\u05FFa-zA-Z0-9]/g, '').slice(0, 8)})` : base;
    };
    next10Days.push({ d: iso, dow, r: fmtCompact(rEff), a: fmtCompact(aEff) });
  }

  const fromIso = addDaysISO(today, -1);
  const toIso = addDaysISO(today, 30);
  const events = Object.values(app?.eventsMap || {})
    .filter(ev => ev && ev.date && ev.title && (ev.endDate || ev.date) >= fromIso && ev.date <= toIso)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.startTime || '').localeCompare(String(b.startTime || '')))
    .slice(0, 25)
    .map(ev => ({
      id: String(ev.id || '').slice(0, 48),
      d: ev.date,
      t: ev.allDay ? 'allDay' : `${ev.startTime || '09:00'}-${ev.endTime || addMinutesHHMM(ev.startTime || '09:00', 60)}`,
      w: ['ronen', 'adi', 'both'].includes(ev.who) ? ev.who : 'both',
      title: String(ev.title || '').slice(0, 40)
    }));

  return { next10Days, events };
}

// =========================================================================
// 2. Deterministic Hebrew Clock, Date, Subject & Clause Parser (0ms Local)
// =========================================================================
function replaceSpokenHourWords(str = '') {
  let s = String(str || '');
  // Replace multi-word numbers first, then single-word numbers ONLY in clock-like contexts
  const keys = Object.keys(HEB_HOUR_WORDS).sort((a, b) => b.length - a.length);
  const wordPat = keys.join('|');
  // 1) "רבע ל<word>", "עשרה ל<word>", "עשרים ל<word>", "חמישה ל<word>"
  s = s.replace(new RegExp(`(רבע|עשרה|עשרים|חמישה)\\s+ל-?(${wordPat})(?=$|[\\s,.:;!?-])`, 'g'), (_, frac, w) => `${frac} ל-${HEB_HOUR_WORDS[w]}`);
  // 2) "ב<word>", "ב-<word>", "בשעה <word>", "עד <word>", "מ-<word>", "מ<word>", "ל<word>"
  s = s.replace(new RegExp(`(בשעה\\s+|ב-?|עד\\s+|מ-?|ל-?)(${wordPat})(?=\\s*(?:וחצי|ורבע|בבוקר|בצהריים|אחה|בערב|בלילה|$|[\\s,.:;!?-]))`, 'g'), (_, pre, w) => `${pre}${HEB_HOUR_WORDS[w]}`);
  // 3) "<word> וחצי" / "<word> ורבע"
  s = s.replace(new RegExp(`(^|[\\s-])(${wordPat})\\s+(וחצי|ורבע)(?=$|[\\s,.:;!?-])`, 'g'), (_, pre, w, frac) => `${pre}${HEB_HOUR_WORDS[w]} ${frac}`);
  return s;
}

export function resolveHebrewClockTime(rawChunk = '', intent = 'set_end') {
  const s = replaceSpokenHourWords(String(rawChunk || '').trim());
  const explicitMorning = /(?:בבוקר|לפנות\s*בוקר)/.test(s);
  const explicitNight = /(?:בלילה|לפנות\s*בוקר|חצות)/.test(s);
  const explicitAfternoon = /(?:בצהריים|אחה״צ|אחה"צ|אחר\s*הצהריים|בערב)/.test(s);

  let hh = null;
  let mm = 0;

  // Pattern A: "רבע ל-4", "עשרה ל-5", "עשרים ל-6", "חמישה ל-4"
  const mBefore = s.match(/(רבע|עשרה|עשרים|חמישה)\s+ל-?(\d{1,2})\b/);
  if (mBefore) {
    const subMap = { 'רבע': 15, 'עשרה': 10, 'עשרים': 20, 'חמישה': 5 };
    const targetH = Number(mBefore[2]);
    if (targetH >= 0 && targetH <= 23) {
      hh = targetH === 0 ? 23 : targetH - 1;
      mm = 60 - subMap[mBefore[1]];
    }
  }

  // Pattern B: "4 וחצי" / "3 ורבע" / "15 וחצי"
  if (hh === null) {
    const mFrac = s.match(/(?:^|[\sבמל-])(\d{1,2})\s+(וחצי|ורבע)(?=$|[\s,.:;!?-])/);
    if (mFrac) {
      hh = Number(mFrac[1]);
      mm = mFrac[2] === 'וחצי' ? 30 : 15;
    }
  }

  // Pattern C: explicit "HH:MM"
  if (hh === null) {
    const mColon = s.match(/\b(\d{1,2}):(\d{2})\b/);
    if (mColon) {
      hh = Number(mColon[1]);
      mm = Number(mColon[2]);
    }
  }

  // Pattern D: bare hour after preposition "ב-4", "ב 4", "בשעה 4", "עד 4", "ל-4", "מ-9"
  if (hh === null) {
    const mBare = s.match(/(?:בשעה\s+|ב-?\s*|עד\s+|מ-?\s*|ל-?\s*)(\d{1,2})(?=$|[\s,.:;!?-])(?!\s*(?:דקות|שעות|ימים|שבועות|חודשים|\/|\.|לחודש))/);
    if (mBare) {
      hh = Number(mBare[1]);
      mm = 0;
    }
  }

  if (hh === null || hh < 0 || hh > 23 || mm < 0 || mm > 59) return '';

  // Intent-aware 12h -> 24h normalization
  if (hh >= 1 && hh <= 11) {
    if (explicitAfternoon) {
      hh += 12;
    } else if (intent === 'set_end') {
      if (!explicitNight && !explicitMorning) hh += 12;
    } else if (intent === 'set_start') {
      if (!explicitMorning && hh <= 4) hh += 12;
    } else if (intent === 'event') {
      if (!explicitMorning && hh <= 7) hh += 12;
    }
  }

  return `${pad2(hh)}:${pad2(mm)}`;
}

export function extractHebrewTimeRange(clause = '') {
  const s = replaceSpokenHourWords(String(clause || ''));
  const m = s.match(/(?:מ-?\s*|משעה\s+)(\d{1,2}(?::\d{2}|\s+(?:וחצי|ורבע))?)\s*(?:עד\s*(?:שעה\s*)?|[-–])\s*((?:(?:רבע|עשרה|עשרים|חמישה)\s+ל-?)?\d{1,2}(?::\d{2}|\s+(?:וחצי|ורבע))?)/);
  if (!m) return null;
  let start = resolveHebrewClockTime(`מ-${m[1]}`, 'set_start');
  let end = resolveHebrewClockTime(`עד ${m[2]}`, 'set_end');
  if (!start || !end) return null;
  const sMin = timeToMin(start), eMin = timeToMin(end);
  if (sMin !== null && eMin !== null && eMin <= sMin) {
    const eh = Number(end.slice(0, 2));
    if (eh >= 1 && eh <= 11) end = `${pad2(eh + 12)}:${end.slice(3, 5)}`;
  }
  return (timeToMin(end) > timeToMin(start)) ? { start, end } : null;
}

export function parseHebrewDurationMin(clause = '') {
  const s = String(clause || '');
  if (/(?:שעה\s+וחצי|1\.5\s*שעות)/.test(s)) return 90;
  if (/(?:חצי\s*שעה|30\s*דקות)/.test(s)) return 30;
  if (/(?:רבע\s*שעה|15\s*דקות)/.test(s)) return 15;
  if (/שעתיים/.test(s)) return 120;
  const mHr = s.match(/(\d{1,2})\s*שעות/);
  if (mHr) return Number(mHr[1]) * 60;
  if (/(?:^|[\s-])שעה(?:\s|$|[,.!?])/.test(s)) return 60;
  const mMin = s.match(/(\d{1,3})\s*דקות/);
  if (mMin) return Number(mMin[1]);
  return 0;
}

function nextWeekdayISO(targetDow, baseIso, forceNextWeek = false) {
  const curDow = dateDow(baseIso);
  let diff = (targetDow - curDow + 7) % 7;
  if (forceNextWeek) {
    // "שלישי הבא" -> target weekday in the NEXT calendar week (starting upcoming Sunday)
    const weekStart = CalendarEngine.getWeekStartISO(baseIso);
    return addDaysISO(weekStart, 7 + targetDow);
  }
  if (diff === 0) diff = 0; // same day if spoken as "יום שני" on Monday
  return addDaysISO(baseIso, diff);
}

export function extractHebrewDateSpan(clause = '', fallbackDate = '', today = todayISO(0)) {
  const s = String(clause || '').trim();
  const def = fallbackDate || today;

  // 1) "מחר ומחרתיים"
  if (/מחר\s+ומחרתיים/.test(s)) {
    return { date: addDaysISO(today, 1), endDate: addDaysISO(today, 2), explicit: true };
  }

  // 2) "כל השבוע הבא" / "כל השבוע"
  if (/כל\s+השבוע\s+הבא/.test(s)) {
    const nextSun = addDaysISO(CalendarEngine.getWeekStartISO(today), 7);
    return { date: nextSun, endDate: addDaysISO(nextSun, 4), explicit: true };
  }
  if (/כל\s+השבוע(?!\s+הבא)/.test(s)) {
    const curSun = CalendarEngine.getWeekStartISO(today);
    const thu = addDaysISO(curSun, 4);
    return { date: today <= thu ? today : curSun, endDate: thu, explicit: true };
  }

  // 3) Weekday range: "ראשון עד שלישי", "מיום ראשון עד חמישי", OR separated "שלישי הבא אני במילואים עד חמישי"
  const dowPat = 'ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת';
  const mSpan = s.match(new RegExp(`(?:מיום\\s+|ביום\\s+|יום\\s+|מ-?)?(${dowPat})(?:\\s+(הבא|הקרוב))?(?:\\s+[^,.!?]{0,28}?)?\\s+עד\\s+(?:יום\\s+)?(${dowPat})`));
  if (mSpan) {
    const d1 = HEB_DOW_MAP[mSpan[1]];
    const d2 = HEB_DOW_MAP[mSpan[3]];
    if (d1 !== undefined && d2 !== undefined) {
      const startIso = nextWeekdayISO(d1, today, mSpan[2] === 'הבא');
      let delta = (d2 - d1 + 7) % 7;
      if (delta === 0) delta = 7;
      return { date: startIso, endDate: addDaysISO(startIso, delta), explicit: true };
    }
  }

  // 4) Numeric date DD/MM(/YYYY)
  const mNum = s.match(/\b(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?\b/);
  if (mNum) {
    const d = Number(mNum[1]), m = Number(mNum[2]);
    let y = mNum[3] ? Number(mNum[3]) : Number(today.slice(0, 4));
    if (y < 100) y += 2000;
    if (d >= 1 && d <= 31 && m >= 1 && m <= 12) {
      const iso = `${y}-${pad2(m)}-${pad2(d)}`;
      return { date: iso, endDate: iso, explicit: true };
    }
  }

  // 5) Relative days
  if (/מחרתיים/.test(s)) {
    const iso = addDaysISO(today, 2);
    return { date: iso, endDate: iso, explicit: true };
  }
  if (/מחר(?=$|[\s,.:;!?-])/.test(s)) {
    const iso = addDaysISO(today, 1);
    return { date: iso, endDate: iso, explicit: true };
  }
  if (/(?:היום|הערב|הלילה)/.test(s)) {
    return { date: today, endDate: today, explicit: true };
  }

  // 6) Single weekday
  const mDow = s.match(new RegExp(`(?:ביום\\s+|יום\\s+|ב)?(${dowPat})(?:\\s+(הבא|הקרוב))?(?=$|[\\s,.:;!?-])`));
  if (mDow) {
    const dIdx = HEB_DOW_MAP[mDow[1]];
    if (dIdx !== undefined) {
      const iso = nextWeekdayISO(dIdx, today, mDow[2] === 'הבא' || /שבוע\s+הבא/.test(s));
      return { date: iso, endDate: iso, explicit: true };
    }
  }

  return { date: def, endDate: def, explicit: false };
}

export function resolveHebrewSubject(clause = '', activeUser = 'ronen', fallbackWho = null) {
  const s = String(clause || '').trim();
  const otherUser = activeUser === 'adi' ? 'ronen' : 'adi';

  // 1) Explicit plural ("שנינו", "אנחנו", "רונן ועדי", "אני ועדי", "אני ואהבה שלי")
  if (/(?:שנינו|שניינו|שתינו|אנחנו|כולנו|ביחד|לשנינו|שניכם|רונן\s+ועדי|עדי\s+ורונן|אני\s+ועדי|עדי\s+ואני|אני\s+ורונן|רונן\s+ואני|אני\s+ו(?:אהבה|מאמי|יפה)\s*שלי)/.test(s)) {
    return { who: 'both', explicit: true };
  }

  // 2) Explicit names & gendered pet names
  if (/(?:^|[\s,.:;!?-])(?:עדי|יפה\s*שלי|אהובתי|נסיכה\s*שלי|מהממת\s*שלי)(?=$|[\s,.:;!?-])/.test(s)) {
    return { who: 'adi', explicit: true };
  }
  if (/(?:^|[\s,.:;!?-])(?:רונן|אהובי|חתיך\s*שלי|נסיך\s*שלי)(?=$|[\s,.:;!?-])/.test(s)) {
    return { who: 'ronen', explicit: true };
  }

  // 3) Neutral pet names -> otherUser
  if (/(?:^|[\s,.:;!?-])(?:מאמי(?:\s*שלי)?|אהבה\s*שלי|חיים\s*שלי|נשמה\s*שלי)(?=$|[\s,.:;!?-])/.test(s)) {
    return { who: otherUser, explicit: true };
  }

  // 4) Explicit first-person ("אני", "שלי")
  if (/(?:^|[\s,.:;!?-])(?:אני|אצלי)(?=$|[\s,.:;!?-])/.test(s)) {
    return { who: activeUser, explicit: true };
  }

  // 5) Implicit Hebrew verb conjugation (plural / feminine / masculine)
  if (/(?:מסיימים|מסיימות|מתחילים|מתחילות|עובדים|עובדות|חותכים|חותכות|נשארים|נשארות|חוזרים|חוזרות|יוצאים|יוצאות|פנויים|פנויות)/.test(s)) {
    return { who: 'both', explicit: true };
  }
  if (/(?:מסיימת|מתחילה|עובדת|חותכת|נשארת|חוזרת|יוצאת|מאריכה|מקצרת|נכנסת)/.test(s)) {
    return { who: 'adi', explicit: true };
  }
  if (/(?:מסיים|מתחיל|עובד|חותך|נשאר|חוזר|יוצא|מאריך|מקצר|נכנס)/.test(s)) {
    return { who: 'ronen', explicit: true };
  }

  return { who: fallbackWho || activeUser, explicit: false };
}

export function splitCompoundCalendarClauses(rawText = '') {
  let s = String(rawText || '').trim();
  if (!s) return [];

  // Protect natural Hebrew "ו" collocations so they are NEVER split
  const protectedPairs = [
    'רונן ועדי', 'עדי ורונן', 'אני ועדי', 'עדי ואני', 'אני ורונן', 'רונן ואני',
    'אני ואהבה שלי', 'אני ומאמי שלי', 'אני ויפה שלי',
    'מחר ומחרתיים', 'שישי ושבת', 'אמא ואבא', 'אבא ואמא',
    'וחצי', 'ורבע', 'ושלושת רבעי'
  ];
  const tokens = [];
  for (let i = 0; i < protectedPairs.length; i++) {
    const p = protectedPairs[i];
    const re = new RegExp(p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
    s = s.replace(re, () => {
      const ph = `__PDPROT${tokens.length}__`;
      tokens.push(p);
      return ph;
    });
  }

  // First split by punctuation (, ; \n), keeping pure reminder modifiers attached to the preceding clause
  const rawParts = s.split(/[,،;\n]+/).map(x => x.trim()).filter(Boolean);
  const mergedPunct = [];
  for (const part of rawParts) {
    const isPureReminderModifier = /^(?:ו?(?:לא\s*)?דחו(?:ף|פה)|ו?חשוב\s*מאוד|ו?סופר\s*חשוב|ו?קריטי(?:ת)?|ו?(?:בלי|ללא)\s*(?:תזכורת|התראה)|ו?תזכיר(?:י)?(?:\s*(?:לי|לנו))?|ו?(?:עם\s*)?(?:תזכורת|התראה)|בזמן\s*האירוע|שעה\s*לפני|חצי\s*שעה\s*לפני|רבע\s*שעה\s*לפני|אל\s*תשכח)/.test(part)
      && !/(?:מסיים|מסיימת|מסיימים|מתחיל|מתחילה|עובד|חופש|מהבית)/.test(part);
    if (isPureReminderModifier && mergedPunct.length) {
      mergedPunct[mergedPunct.length - 1] = `${mergedPunct[mergedPunct.length - 1]}, ${part}`;
    } else {
      mergedPunct.push(part);
    }
  }

  // Next split each segment on Hebrew "ו" ONLY when followed by a new subject / clock / shift-verb / event-mutation
  const splitTriggerRe = /\s+ו(?=(?:אני|רונן|עדי|שנינו|שניינו|אנחנו|אהבה\s+שלי|מאמי|יפה\s+שלי|אהובי|ב-?\d|בשעה\s+\d|ב?(?:היום|מחר|מחרתיים|יום\s)|מסיים|מסיימת|מסיימים|מתחיל|מתחילה|מתחילים|עובד|עובדת|עובדים|חותך|חותכת|חותכים|נשאר|נשארת|נשארים|חופש|בחופש|מהבית|תבטל|תזיז|דחוף))/g;

  const finalClauses = [];
  for (const seg of mergedPunct) {
    const sub = seg.split(splitTriggerRe).map(x => x.trim()).filter(Boolean);
    for (const c of sub) {
      const restored = c.replace(/__PDPROT(\d+)__/g, (_, idx) => tokens[Number(idx)] || '');
      if (restored) finalClauses.push(restored);
    }
  }
  return finalClauses;
}

function detectShiftTag(clause = '') {
  if (/(?:מהבית|עבודה\s*מהבית|wfh)/i.test(clause)) return 'wfh';
  if (/(?:מחלה|חולה)/.test(clause)) return 'sick';
  if (/מילואים/.test(clause)) return 'miluim';
  if (/חצי\s*יום/.test(clause)) return 'half_day';
  return '';
}

function matchExistingEvent(app, matchTitle = '', matchDate = '') {
  const all = Object.values(app?.eventsMap || {}).filter(e => e && e.id && e.title);
  if (!all.length) return null;
  const norm = (str) => String(str || '').toLowerCase().replace(/[^\u0590-\u05FFa-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const stopWords = new Set(['את', 'של', 'עם', 'אל', 'על', 'יום', 'מחר', 'היום', 'הבא', 'ל', 'ב']);
  const qWords = norm(matchTitle).split(' ').filter(w => w.length >= 2 && !stopWords.has(w));
  const today = todayISO(0);

  let best = null;
  let bestScore = 0;
  for (const ev of all) {
    let sc = 0;
    const evT = norm(ev.title);
    if (matchDate && ev.date === matchDate) sc += 40;
    else if (!matchDate && ev.date >= today) sc += 8;
    for (const w of qWords) {
      if (evT.includes(w)) sc += 30;
      else if (w.length >= 3 && evT.includes(w.slice(1))) sc += 18; // handles Hebrew prefix ה/ב/ל
    }
    if (sc > bestScore && (qWords.length === 0 ? Boolean(matchDate && ev.date === matchDate) : sc >= 25)) {
      bestScore = sc;
      best = ev;
    }
  }
  return best;
}

function mergeAdjacentShiftUpdates(updates = []) {
  const out = [];
  for (const su of updates) {
    const prev = out.find(x => x.who === su.who && x.date === su.date && x.endDate === su.endDate);
    if (prev) {
      // Merge e.g. "עובדת מהבית" (op:'wfh', tag:'wfh') + "מסיימת ברבע ל-4" (op:'set_end', end:'15:45')
      if (prev.op === 'wfh' && su.op !== 'wfh') {
        prev.op = su.op;
        if (su.start) prev.start = su.start;
        if (su.end) prev.end = su.end;
        if (su.deltaMin) prev.deltaMin = su.deltaMin;
        prev.tag = su.tag || prev.tag || 'wfh';
      } else if (su.op === 'wfh' && prev.op !== 'wfh') {
        prev.tag = prev.tag || 'wfh';
      } else if (prev.op === 'set_start' && su.op === 'set_end') {
        prev.op = 'set_range';
        prev.end = su.end;
        if (su.tag) prev.tag = su.tag;
      } else if (prev.op === 'set_end' && su.op === 'set_start') {
        prev.op = 'set_range';
        prev.start = su.start;
        if (su.tag) prev.tag = su.tag;
      } else {
        out.push(su);
      }
    } else {
      out.push(su);
    }
  }
  return out;
}

export function parseCalendarCommandLocal(rawText = '', app = null) {
  const text = String(rawText || '').trim();
  const today = todayISO(0);
  const activeUser = app?.user === 'adi' ? 'adi' : 'ronen';

  const plan = {
    kind: 'calendar_plan',
    shiftUpdates: [],
    calendarEvents: [],
    eventMutations: [],
    query: { type: 'none', dateFrom: today, dateTo: addDaysISO(today, 6), afterTime: '', minDurationMin: 60 }
  };
  if (!text) return plan;

  // 1) Schedule Query ("מתי שנינו פנויים...", "זמן פנוי...", "מה יש מחר?")
  if (/(?:מתי\s+(?:שנינו|אנחנו|יש\s+לנו|אפשר)\s*פנוי|זמן\s*פנוי|חלון\s*פנוי|מתי\s+פנויים)/.test(text)) {
    const span = extractHebrewDateSpan(text, today, today);
    const isWeek = /השבוע/.test(text);
    const afterM = text.match(/אחרי\s+((?:(?:רבע|חצי)\s*)?(?:\d{1,2}(?::\d{2})?|אחת|שתיים|שלוש|ארבע|חמש|שש|שבע|שמונה|תשע|עשר))/);
    const afterTime = afterM ? resolveHebrewClockTime(`ב-${afterM[1]}`, 'set_end') : '';
    plan.query = {
      type: 'free_slots',
      dateFrom: span.explicit ? span.date : today,
      dateTo: isWeek ? addDaysISO(today, 6) : (span.explicit ? span.endDate : addDaysISO(today, 6)),
      afterTime,
      minDurationMin: parseHebrewDurationMin(text) || 60
    };
    return plan;
  }
  if (/^(?:מה\s+(?:יש|הלוז|הלו״ז|קורה)\s*(?:לנו\s*)?(?:היום|מחר|מחרתיים|ביום|בשבוע))/.test(text)) {
    const span = extractHebrewDateSpan(text, today, today);
    plan.query = { type: 'day_summary', dateFrom: span.date, dateTo: span.endDate, afterTime: '', minDurationMin: 60 };
    return plan;
  }

  // 2) Split into logical clauses and propagate inherited date & subject
  const clauses = splitCompoundCalendarClauses(text);
  let lastDateSpan = { date: today, endDate: today, explicit: false };
  let lastWho = activeUser;

  for (const clause of clauses) {
    const dateSpan = extractHebrewDateSpan(clause, lastDateSpan.date, today);
    if (dateSpan.explicit) lastDateSpan = dateSpan;
    const effDate = dateSpan.explicit ? dateSpan.date : lastDateSpan.date;
    const effEndDate = dateSpan.explicit ? dateSpan.endDate : lastDateSpan.endDate;

    const subj = resolveHebrewSubject(clause, activeUser, lastWho);
    if (subj.explicit) lastWho = subj.who;
    const effWho = subj.explicit ? subj.who : lastWho;

    // 2A) Event Mutations: Cancel / Delete
    if (/^(?:ת?בטל|ת?מחק|הורד|תוריד|לבטל|למחוק)\s+/.test(clause)) {
      const targetTxt = clause.replace(/^(?:ת?בטל|ת?מחק|הורד|תוריד|לבטל|למחוק)\s+(?:את\s+)?/, '').trim();
      const matched = matchExistingEvent(app, targetTxt, dateSpan.explicit ? effDate : '');
      plan.eventMutations.push({
        op: 'cancel',
        eventId: matched?.id || '',
        matchTitle: matched?.title || targetTxt,
        matchDate: matched?.date || (dateSpan.explicit ? effDate : ''),
        newDate: '', newStartTime: '', newEndTime: '', newTitle: ''
      });
      continue;
    }

    // 2B) Event Mutations: Move / Reschedule
    if (/^(?:ת?זיז|הזז|ת?דחה|דחה|ת?עביר|העבר|להזיז|לדחות)\s+/.test(clause)) {
      const mTo = clause.match(/^(?:ת?זיז|הזז|ת?דחה|דחה|ת?עביר|העבר|להזיז|לדחות)\s+(?:את\s+)?(.+?)\s+ל-?\s*(.+)$/);
      const leftPart = mTo ? mTo[1] : clause;
      const rightPart = mTo ? mTo[2] : '';
      const srcSpan = extractHebrewDateSpan(leftPart, '', today);
      const dstSpan = extractHebrewDateSpan(rightPart, '', today);
      const newStart = resolveHebrewClockTime(`ב-${rightPart}`, 'event');
      const matched = matchExistingEvent(app, leftPart, srcSpan.explicit ? srcSpan.date : '');
      plan.eventMutations.push({
        op: 'move',
        eventId: matched?.id || '',
        matchTitle: matched?.title || leftPart.trim(),
        matchDate: matched?.date || (srcSpan.explicit ? srcSpan.date : ''),
        newDate: dstSpan.explicit ? dstSpan.date : (matched?.date || effDate),
        newStartTime: newStart,
        newEndTime: '',
        newTitle: ''
      });
      continue;
    }

    // 2C) Work Shift Mutations (Schedule-Native)
    const tag = detectShiftTag(clause);
    const isReset = /(?:תחזיר|החזר|חוזר(?:ת|ים)?|לחזור)\s*(?:את\s*[^\s]+\s*)?ל(?:שגרה|רגיל)|(?:עבודה\s+רגילה|משמרת\s+רגילה|בטל\s+שינוי\s+משמרת)/.test(clause);
    const isDayOff = /(?:בחופש|יום\s*חופש|חופשה|לא\s*עובד(?:ת|ים|ות)?|יום\s*מחלה|במילואים|מילואים)/.test(clause) && !/(?:מסיימ|מתחיל|עד\s+\d)/.test(clause);
    const rangeObj = extractHebrewTimeRange(clause);
    const hasEndVerb = /(?:מסיים|מסיימת|מסיימים|מסיימות|חותך|חותכת|חותכים|יוצא(?:ת|ים)?\s*(?:מהעבודה|מהמשרד|מוקדם|שעה|שעתיים|\d+\s*(?:דקות|שעות))|נשאר(?:ת|ים)?\s*(?:עד|שעה|שעתיים|\d)|עובד(?:ת|ים|ות)?\s*עד|מאריך|מקצר)/.test(clause);
    const hasStartVerb = /(?:מתחיל|מתחילה|מתחילים|מתחילות|נכנס(?:ת|ים)?\s*(?:לעבודה|ב-?|בשעה)|מגיע(?:ה|ים)?\s*לעבודה)/.test(clause);
    const isEarlyRel = /(?:מוקדם(?:\s+יותר)?|פחות)/.test(clause) && parseHebrewDurationMin(clause) > 0;
    const isLateRel = /(?:מאוחר(?:\s+יותר)?|נוספת|נוספות|יותר|אקסטרה)/.test(clause) && parseHebrewDurationMin(clause) > 0;

    if (isReset) {
      plan.shiftUpdates.push({ who: effWho, date: effDate, endDate: effEndDate, op: 'reset_default', start: '', end: '', deltaMin: 0, tag: '' });
      continue;
    }
    if (isDayOff) {
      plan.shiftUpdates.push({ who: effWho, date: effDate, endDate: effEndDate, op: 'day_off', start: '', end: '', deltaMin: 0, tag });
      continue;
    }
    if (rangeObj && (hasEndVerb || hasStartVerb || /משמרת|עובד|עבודה|מהבית/.test(clause) || /^(?:היום|מחר|מחרתיים|יום\s|אני|רונן|עדי|שנינו|שניינו|מ-?\d)/.test(clause))) {
      plan.shiftUpdates.push({ who: effWho, date: effDate, endDate: effEndDate, op: 'set_range', start: rangeObj.start, end: rangeObj.end, deltaMin: 0, tag });
      continue;
    }
    if ((hasEndVerb || isEarlyRel || isLateRel) && (isEarlyRel || isLateRel)) {
      const dur = parseHebrewDurationMin(clause);
      const isStartShift = hasStartVerb && !hasEndVerb;
      const delta = isStartShift ? (isEarlyRel ? -dur : dur) : (isEarlyRel ? -dur : dur);
      plan.shiftUpdates.push({
        who: effWho, date: effDate, endDate: effEndDate,
        op: isStartShift ? 'shift_start_by' : 'shift_end_by',
        start: '', end: '', deltaMin: delta, tag
      });
      continue;
    }
    if (hasEndVerb) {
      const endT = resolveHebrewClockTime(clause, 'set_end');
      if (endT) {
        plan.shiftUpdates.push({ who: effWho, date: effDate, endDate: effEndDate, op: 'set_end', start: '', end: endT, deltaMin: 0, tag });
        continue;
      }
    }
    if (hasStartVerb) {
      const startT = resolveHebrewClockTime(clause, 'set_start');
      if (startT) {
        plan.shiftUpdates.push({ who: effWho, date: effDate, endDate: effEndDate, op: 'set_start', start: startT, end: '', deltaMin: 0, tag });
        continue;
      }
    }
    if (tag === 'wfh' || tag === 'half_day') {
      plan.shiftUpdates.push({
        who: effWho, date: effDate, endDate: effEndDate,
        op: tag === 'half_day' ? 'set_end' : 'wfh',
        start: '', end: tag === 'half_day' ? '13:00' : '', deltaMin: 0, tag
      });
      continue;
    }

    // 2D) Regular Calendar Event (falls back to NLPEngine with v7.6.2 relative-time + opt-in push!)
    const parsedEv = NLPEngine.parseCalendarSpeech(clause, activeUser, effDate);
    if (parsedEv && parsedEv.title) {
      const evStart = parsedEv.startTime || resolveHebrewClockTime(clause, 'event');
      const allDay = !evStart && Boolean(parsedEv.allDay);
      const normEv = safeNormCalendarEvent({
        ...parsedEv,
        date: parsedEv.date || effDate,
        endDate: parsedEv.endDate || effEndDate,
        allDay,
        startTime: allDay ? '' : (evStart || '09:00'),
        endTime: allDay ? '' : (parsedEv.endTime && parsedEv.endTime > (evStart || '09:00') ? parsedEv.endTime : addMinutesHHMM(evStart || '09:00', 60)),
        who: subj.explicit ? effWho : (parsedEv.who || lastWho || activeUser)
      }, activeUser);
      plan.calendarEvents.push({
        ...normEv,
        pushRemind: Boolean(parsedEv.pushRemind),
        pushLeadMin: Number.isFinite(Number(parsedEv.pushLeadMin)) ? Number(parsedEv.pushLeadMin) : 60,
        pushAtTime: String(parsedEv.pushAtTime || '')
      });
    }
  }

  plan.shiftUpdates = mergeAdjacentShiftUpdates(plan.shiftUpdates);
  return plan;
}

// =========================================================================
// 3. Guardrail & Reconciliation Layer (Server Plan + Local Deterministic Guard)
// =========================================================================
const FAKE_SHIFT_EVENT_TITLE_RE = /^(?:(?:שנינו|שניינו|אנחנו|רונן|עדי|אני)\s+)?(?:מסיימ|מתחיל|עובד|עבודה|חופש|בחופש|יום\s*חופש|מהבית|משמרת|שגרה|מילואים|מחלה|חצי\s*יום)/;

export function reconcileCalendarPlan(serverPlan, rawText = '', app = null) {
  const localPlan = parseCalendarCommandLocal(rawText, app);
  const activeUser = app?.user === 'adi' ? 'adi' : 'ronen';
  const today = todayISO(0);

  if (!serverPlan || typeof serverPlan !== 'object') return localPlan;

  // Convert legacy `kind: 'calendar'` response gracefully into `calendar_plan`
  const sp = {
    kind: 'calendar_plan',
    shiftUpdates: Array.isArray(serverPlan.shiftUpdates) ? serverPlan.shiftUpdates.map(x => ({ ...x })) : [],
    calendarEvents: Array.isArray(serverPlan.calendarEvents) ? serverPlan.calendarEvents.map(x => ({ ...x })) : [],
    eventMutations: Array.isArray(serverPlan.eventMutations) ? serverPlan.eventMutations.map(x => ({ ...x })) : [],
    query: (serverPlan.query && typeof serverPlan.query === 'object') ? { ...serverPlan.query } : { type: 'none' }
  };

  // Guard 1 (Anti-Fake-Event): If LLM dropped shift into calendarEvents[] while local parser caught genuine shiftUpdates
  if (sp.shiftUpdates.length === 0 && localPlan.shiftUpdates.length > 0) {
    const allEventsLookLikeFakeShifts = sp.calendarEvents.length > 0 && sp.calendarEvents.every(ev => FAKE_SHIFT_EVENT_TITLE_RE.test(String(ev.title || '').trim()));
    if (allEventsLookLikeFakeShifts || sp.calendarEvents.length === 0) {
      sp.shiftUpdates = localPlan.shiftUpdates;
      sp.calendarEvents = localPlan.calendarEvents;
    }
  }

  // Guard 2 (Plural Subject): Standalone plural sentence where LLM only updated 1 partner
  const hasStandalonePlural = /(?:^|[\s,])(?:שנינו|שניינו|שתינו|אנחנו)(?=$|[\s,])/.test(rawText) && splitCompoundCalendarClauses(rawText).length === 1;
  if (hasStandalonePlural && sp.shiftUpdates.length === 1 && sp.shiftUpdates[0].who !== 'both') {
    sp.shiftUpdates[0].who = 'both';
  }

  // Guard 3 (12h AM/PM & Shift Sanity)
  const explicitNight = /(?:בלילה|לפנות\s*בוקר|חצות)/.test(rawText);
  sp.shiftUpdates = mergeAdjacentShiftUpdates(sp.shiftUpdates.map(su => {
    const out = { ...su };
    if (out.op === 'set_end' && out.end && !explicitNight) {
      const eh = Number(out.end.slice(0, 2));
      if (eh >= 1 && eh <= 11) out.end = `${pad2(eh + 12)}:${out.end.slice(3, 5)}`;
    }
    if (out.op === 'set_range' && out.start && out.end && out.end <= out.start && !explicitNight) {
      const eh = Number(out.end.slice(0, 2));
      if (eh >= 1 && eh <= 11) out.end = `${pad2(eh + 12)}:${out.end.slice(3, 5)}`;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(out.date || '')) out.date = today;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(out.endDate || '') || out.endDate < out.date) out.endDate = out.date;
    return out;
  }));

  // Guard 4 (Normalize calendarEvents + enforce Opt-In Urgent Push & Negation & Relative Time)
  const relTime = extractRelativeEventTime(rawText, new Date());
  const negatedUrgent = /(?:^|[\s,.:;!?-])(?:לא\s*דחו(?:ף|פה)|בלי\s*(?:תזכורת|התראה)|ללא\s*(?:תזכורת|התראה)|אל\s*תזכיר(?:י)?)(?=$|[\s,.:;!?-])/i.test(rawText);
  sp.calendarEvents = sp.calendarEvents.map(rawC => {
    const effDate = relTime ? relTime.date : rawC?.date;
    const effEndDate = relTime ? relTime.endDate : rawC?.endDate;
    const effStart = relTime ? relTime.startTime : rawC?.startTime;
    const effEnd = relTime ? relTime.endTime : rawC?.endTime;
    const localRem = extractUrgentCalReminder(rawText, effStart || '');
    const pushRemind = negatedUrgent ? false : Boolean(rawC?.pushRemind === true || localRem.pushRemind);
    const aiLead = Number(rawC?.pushLeadMin);
    const pushLeadMin = Number.isFinite(aiLead) && aiLead >= 0 ? Math.round(aiLead) : localRem.pushLeadMin;
    const aiAt = /^\d{1,2}:\d{2}$/.test(String(rawC?.pushAtTime || '')) ? String(rawC.pushAtTime).padStart(5, '0') : '';
    const pushAtTime = (aiAt && aiAt !== String(effStart || '').padStart(5, '0')) ? aiAt : (localRem.pushAtTime || '');
    const cleanTitle = stripUrgentFillerFromTitle(
      NLPEngine.stripPetNameResidual(String(rawC?.title || '').trim()) || String(rawC?.title || '').trim()
    );
    const base = safeNormCalendarEvent({
      title: cleanTitle,
      date: effDate,
      endDate: effEndDate,
      allDay: relTime ? false : rawC?.allDay,
      startTime: effStart,
      endTime: effEnd,
      who: rawC?.who,
      category: rawC?.category,
      location: rawC?.location
    }, activeUser);
    return { ...base, pushRemind, pushLeadMin, pushAtTime };
  }).filter(e => e.title);

  // Guard 5 (Preserve local free_slots / day_summary query if server missed it)
  if ((!sp.query || sp.query.type === 'none') && localPlan.query?.type !== 'none') {
    sp.query = localPlan.query;
  }

  // Guard 6 (Preserve local mutations if server returned empty plan)
  const spEmpty = !sp.shiftUpdates.length && !sp.calendarEvents.length && !sp.eventMutations.length && (!sp.query || sp.query.type === 'none');
  if (spEmpty) return localPlan;

  return sp;
}

// =========================================================================
// 4. Shared Free-Slots Calculator (Respects Overrides, Alternating Fridays, Events & Trips)
// =========================================================================
export function computeSharedFreeSlots(app, query = {}) {
  const today = todayISO(0);
  const dateFrom = /^\d{4}-\d{2}-\d{2}$/.test(query.dateFrom || '') ? query.dateFrom : today;
  const dateTo = /^\d{4}-\d{2}-\d{2}$/.test(query.dateTo || '') && query.dateTo >= dateFrom ? query.dateTo : addDaysISO(dateFrom, 6);
  const afterMin = timeToMin(query.afterTime) ?? 8 * 60;
  const dayEndMin = 22 * 60;
  const minDur = Math.max(30, Number(query.minDurationMin) || 60);
  const allEvents = Object.values(app?.eventsMap || {}).filter(Boolean);
  const allTrips = Object.values(app?.tripsMap || {}).filter(Boolean);

  const slots = [];
  let cur = dateFrom;
  for (let guard = 0; guard < 14 && cur <= dateTo; guard++, cur = addDaysISO(cur, 1)) {
    // Skip days when couple is on a trip
    if (CalendarEngine.tripsOnDate(allTrips, cur).length) continue;

    const busy = [];
    for (const p of ['ronen', 'adi']) {
      const eff = getEffectiveShiftForDate(app, p, cur);
      for (const b of eff.blocks) {
        const bs = timeToMin(b.start), be = timeToMin(b.end);
        if (bs !== null && be !== null && be > bs) busy.push([bs, be]);
      }
    }
    let blockedAllDay = false;
    for (const ev of allEvents) {
      if (!CalendarEngine.occursOnDate(ev, cur)) continue;
      if (ev.allDay) { blockedAllDay = true; break; }
      const es = timeToMin(ev.startTime);
      if (es === null) continue;
      const ee = Math.max(es + 30, timeToMin(ev.endTime) ?? (es + 60));
      busy.push([es, ee]);
    }
    if (blockedAllDay) continue;

    busy.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const [s, e] of busy) {
      if (!merged.length || s > merged[merged.length - 1][1]) merged.push([s, e]);
      else merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], e);
    }

    let cursor = Math.max(afterMin, cur === today ? (new Date().getHours() * 60 + new Date().getMinutes() + 15) : afterMin);
    for (const [bs, be] of merged) {
      if (be <= cursor) continue;
      if (bs - cursor >= minDur) {
        slots.push({ date: cur, label: formatDayShortLabel(cur, today), start: minToHHMM(cursor), end: minToHHMM(bs), durationMin: bs - cursor });
      }
      cursor = Math.max(cursor, be);
    }
    if (dayEndMin - cursor >= minDur) {
      slots.push({ date: cur, label: formatDayShortLabel(cur, today), start: minToHHMM(cursor), end: minToHHMM(dayEndMin), durationMin: dayEndMin - cursor });
    }
  }
  return slots.slice(0, 8);
}

// =========================================================================
// 5. Atomic Plan Executor + Conflict Detector + Rollback Undo + Convert-to-Event
// =========================================================================
function persistPartnerSchedule(app, partnerId, ws) {
  if (typeof app.saveWorkSchedule === 'function') {
    app.saveWorkSchedule(partnerId, ws);
  } else {
    app.workSchedules = app.workSchedules || {};
    app.workSchedules[partnerId] = ws;
    app.saveLocal?.('work_schedule');
    app.cloud?.atomicWrite?.('work_schedule', partnerId, ws);
  }
}

export async function executeCalendarPlan(app, plan, rawText = '', meta = {}) {
  const today = todayISO(0);
  const touchedPartners = new Set();
  const prevOverrides = { ronen: {}, adi: {} };
  const prevOffTags = { ronen: {}, adi: {} };
  const createdEventIds = [];
  const prevEvents = new Map();
  const prevReminders = new Map();

  const lines = [];
  const conflicts = [];
  let focusDate = '';
  const allEventsSnapshot = Object.values(app.eventsMap || {}).filter(Boolean);

  const capturePartnerDate = (partnerId, dateIso) => {
    if (Object.prototype.hasOwnProperty.call(prevOverrides[partnerId], dateIso)) return;
    const ws = app.workSchedules?.[partnerId];
    const curOv = ws?.overrides?.[dateIso];
    prevOverrides[partnerId][dateIso] = curOv === undefined ? undefined : JSON.parse(JSON.stringify(curOv));
    prevOffTags[partnerId][dateIso] = getStoredOffTag(partnerId, dateIso);
  };

  // --- A. Execute shiftUpdates[] ---
  for (const su of (plan.shiftUpdates || [])) {
    const partners = su.who === 'both' ? ['ronen', 'adi'] : [su.who === 'adi' ? 'adi' : 'ronen'];
    const endDate = su.endDate && su.endDate >= su.date ? su.endDate : su.date;
    let curIso = su.date;

    for (let guard = 0; guard < 14 && curIso <= endDate; guard++, curIso = addDaysISO(curIso, 1)) {
      if (!focusDate) focusDate = curIso;
      for (const p of partners) {
        const beforeEff = getEffectiveShiftForDate(app, p, curIso);
        const beforeStr = formatShiftSummaryStr(beforeEff);
        capturePartnerDate(p, curIso);

        const ws = JSON.parse(JSON.stringify(app.workSchedules?.[p] || { enabled: true, days: {}, overrides: {} }));
        ws.overrides = ws.overrides || {};
        const tagLabel = SHIFT_TAG_LABELS[su.tag] || '';

        if (su.op === 'reset_default') {
          delete ws.overrides[curIso];
          setStoredOffTag(p, curIso, '');
        } else if (su.op === 'day_off') {
          // P0-3: Store `[]` in memory (100% compatible with v65-hardening wire encoding) & persist reason tag separately
          ws.overrides[curIso] = [];
          setStoredOffTag(p, curIso, tagLabel);
        } else {
          setStoredOffTag(p, curIso, '');
          let blocks = beforeEff.blocks.length
            ? beforeEff.blocks.map(b => ({ ...b }))
            : [getTypicalWeekdayShift(app, p)];

          if (su.op === 'set_range' && su.start && su.end) {
            blocks = [{ start: su.start, end: su.end, ...(tagLabel ? { label: tagLabel } : {}) }];
          } else if (su.op === 'set_end' && su.end) {
            const last = blocks[blocks.length - 1];
            const newEndMin = timeToMin(su.end);
            const curStartMin = timeToMin(last.start) ?? (8 * 60 + 30);
            if (newEndMin !== null) {
              if (newEndMin <= curStartMin) last.start = minToHHMM(Math.max(5 * 60, newEndMin - 180));
              last.end = su.end;
            }
            if (tagLabel) last.label = tagLabel;
          } else if (su.op === 'set_start' && su.start) {
            const first = blocks[0];
            const newStartMin = timeToMin(su.start);
            const curEndMin = timeToMin(first.end) ?? (17 * 60);
            if (newStartMin !== null) {
              first.start = su.start;
              if (curEndMin <= newStartMin) first.end = minToHHMM(Math.min(23 * 60, newStartMin + 240));
            }
            if (tagLabel) first.label = tagLabel;
          } else if (su.op === 'shift_end_by' && su.deltaMin) {
            const last = blocks[blocks.length - 1];
            const curEndMin = timeToMin(last.end) ?? (17 * 60);
            const curStartMin = timeToMin(last.start) ?? (8 * 60 + 30);
            const nextEnd = Math.max(curStartMin + 60, Math.min(23 * 60 + 45, curEndMin + su.deltaMin));
            last.end = minToHHMM(nextEnd);
            if (tagLabel) last.label = tagLabel;
          } else if (su.op === 'shift_start_by' && su.deltaMin) {
            const first = blocks[0];
            const curStartMin = timeToMin(first.start) ?? (8 * 60 + 30);
            const curEndMin = timeToMin(first.end) ?? (17 * 60);
            const nextStart = Math.max(5 * 60, Math.min(curEndMin - 60, curStartMin + su.deltaMin));
            first.start = minToHHMM(nextStart);
            if (tagLabel) first.label = tagLabel;
          } else if (su.op === 'wfh') {
            blocks[0].label = SHIFT_TAG_LABELS.wfh;
          }

          ws.overrides[curIso] = blocks;
        }

        persistPartnerSchedule(app, p, ws);
        touchedPartners.add(p);

        const afterEff = getEffectiveShiftForDate(app, p, curIso);
        const afterStr = formatShiftSummaryStr(afterEff);
        const pm = PARTNER_META[p];
        lines.push({
          kind: 'shift',
          icon: pm.icon,
          date: curIso,
          partner: p,
          text: `${pm.name} • ${formatDayShortLabel(curIso, today)}: ${beforeStr} ← ${afterStr}`
        });

        // Check if extended/new shift now collides with any existing event on curIso
        for (const b of afterEff.blocks) {
          const bs = timeToMin(b.start), be = timeToMin(b.end);
          for (const ev of allEventsSnapshot) {
            if (!CalendarEngine.occursOnDate(ev, curIso) || ev.allDay) continue;
            if (!CalendarEngine.participantsOverlap(p, ev.who)) continue;
            const es = timeToMin(ev.startTime);
            const ee = es !== null ? Math.max(es + 30, timeToMin(ev.endTime) ?? (es + 60)) : null;
            if (bs !== null && be !== null && es !== null && bs < ee && es < be) {
              conflicts.push(`⚠️ המשמרת של ${pm.name} (${b.start}–${b.end}) חופפת ל"${ev.title}" (${ev.startTime})`);
            }
          }
        }
      }
    }
  }

  // --- B. Execute eventMutations[] (move / cancel / rename / toggle_push) ---
  for (const mut of (plan.eventMutations || [])) {
    const target = (mut.eventId && app.eventsMap?.[mut.eventId])
      || matchExistingEvent(app, mut.matchTitle, mut.matchDate);
    if (!target) {
      lines.push({ kind: 'mutation', icon: '⚠️', date: mut.matchDate || today, text: `לא נמצא אירוע תואם ל"${mut.matchTitle || 'הבקשה'}"` });
      continue;
    }
    if (!focusDate) focusDate = mut.newDate || target.date;
    prevEvents.set(target.id, JSON.parse(JSON.stringify(target)));
    if (app._v761RemindersMap?.[target.id]) {
      prevReminders.set(target.id, JSON.parse(JSON.stringify(app._v761RemindersMap[target.id])));
    }

    if (mut.op === 'cancel') {
      app.deleteEvent?.(target.id);
      lines.push({
        kind: 'mutation',
        icon: '🗑️',
        date: target.date,
        text: `בוטל: "${target.title}" (${formatDayShortLabel(target.date, today)}${target.startTime ? ' ' + target.startTime : ''})`
      });
    } else if (mut.op === 'move' || mut.op === 'rename' || mut.op === 'toggle_push') {
      const durMin = (!target.allDay && timeToMin(target.startTime) !== null && timeToMin(target.endTime) !== null)
        ? Math.max(30, timeToMin(target.endTime) - timeToMin(target.startTime))
        : 60;
      const nextStart = mut.newStartTime || target.startTime;
      const nextEnd = mut.newEndTime || (nextStart ? addMinutesHHMM(nextStart, durMin) : target.endTime);
      const updated = {
        ...target,
        title: mut.newTitle || target.title,
        date: mut.newDate || target.date,
        endDate: mut.newDate || target.endDate || target.date,
        startTime: nextStart,
        endTime: nextEnd,
        ...(typeof mut.pushRemind === 'boolean' ? { pushRemind: mut.pushRemind, pushLeadMin: mut.pushLeadMin ?? 60 } : {}),
        _suppressRemToast: true
      };
      app.saveEvent?.(updated, 'עדכן/ה אירוע (Calendar 4.0)');
      lines.push({
        kind: 'mutation',
        icon: '🔄',
        date: updated.date,
        text: `עודכן "${updated.title}": ${formatDayShortLabel(updated.date, today)}${updated.startTime ? ` ${updated.startTime}` : ''}`
      });
    }
  }

  // --- C. Execute calendarEvents[] ---
  for (const evDraft of (plan.calendarEvents || [])) {
    if (!focusDate) focusDate = evDraft.date || today;
    const saved = app.saveEvent?.({ ...evDraft, _suppressRemToast: true }, 'הוסיף/ה אירוע (Calendar 4.0)');
    if (saved?.id) {
      createdEventIds.push(saved.id);
      const whoIcon = saved.who === 'ronen' ? '🔵' : saved.who === 'adi' ? '🩷' : '🟣';
      const pushTag = evDraft.pushRemind ? ` • 🔔 Push (${evDraft.pushAtTime || (evDraft.pushLeadMin === 0 ? 'בזמן האירוע' : `${evDraft.pushLeadMin} דק׳ לפני`)})` : '';
      lines.push({
        kind: 'event',
        icon: whoIcon,
        date: saved.date,
        text: `אירוע: "${saved.title}" • ${formatDayShortLabel(saved.date, today)}${saved.startTime ? ' ' + saved.startTime : ' (כל היום)'}${pushTag}`
      });
      const conf = CalendarEngine.findConflicts(saved, Object.values(app.eventsMap || {}), {});
      for (const ec of (conf.eventConflicts || []).slice(0, 2)) {
        conflicts.push(`⚠️ חפיפה עם "${ec.title}" (${ec.startTime || 'כל היום'})`);
      }
      // P0-4: Compute shift conflicts against EFFECTIVE shifts (respects overrides & alternating Fridays!)
      if (!saved.allDay && timeToMin(saved.startTime) !== null) {
        const es = timeToMin(saved.startTime);
        const ee = Math.max(es + 30, timeToMin(saved.endTime) ?? (es + 60));
        for (const p of ['ronen', 'adi']) {
          if (!CalendarEngine.participantsOverlap(p, saved.who)) continue;
          const eff = getEffectiveShiftForDate(app, p, saved.date);
          for (const b of eff.blocks) {
            const bs = timeToMin(b.start), be = timeToMin(b.end);
            if (bs !== null && be !== null && bs < ee && es < be) {
              conflicts.push(`⚠️ חופף למשמרת של ${PARTNER_META[p].name} (${b.start}–${b.end})`);
            }
          }
        }
      }
    }
  }

  // --- D. Execute Queries (free_slots / day_summary) ---
  let freeSlots = [];
  if (plan.query?.type === 'free_slots') {
    freeSlots = computeSharedFreeSlots(app, plan.query);
    if (!focusDate) focusDate = freeSlots[0]?.date || plan.query.dateFrom || today;
    lines.push({
      kind: 'query',
      icon: '🔎',
      date: focusDate,
      text: freeSlots.length
        ? `נמצאו ${freeSlots.length} חלונות זמן פנויים לשניכם:`
        : 'לא נמצאו חלונות פנויים ארוכים מספיק בטווח שביקשת'
    });
  } else if (plan.query?.type === 'day_summary') {
    const targetDate = plan.query.dateFrom || today;
    focusDate = targetDate;
    const rEff = getEffectiveShiftForDate(app, 'ronen', targetDate);
    const aEff = getEffectiveShiftForDate(app, 'adi', targetDate);
    const dayEvs = Object.values(app.eventsMap || {}).filter(e => CalendarEngine.occursOnDate(e, targetDate));
    lines.push({ kind: 'query', icon: '🔵', date: targetDate, text: `רונן: ${formatShiftSummaryStr(rEff)}` });
    lines.push({ kind: 'query', icon: '🩷', date: targetDate, text: `עדי: ${formatShiftSummaryStr(aEff)}` });
    if (dayEvs.length) {
      lines.push({ kind: 'query', icon: '📅', date: targetDate, text: `אירועים (${dayEvs.length}): ${dayEvs.map(e => `${e.startTime || ''} ${e.title}`).join(' • ')}` });
    } else {
      lines.push({ kind: 'query', icon: '✨', date: targetDate, text: 'אין אירועים חריגים — יום פנוי!' });
    }
  }

  // Navigate calendar anchor if user is on calendar tab and focusDate is set
  if (focusDate && app.tab === 'calendar') {
    app.calAnchorDate = focusDate;
    app.calSelectedDate = focusDate;
  }

  const undo = () => {
    for (const p of touchedPartners) {
      const ws = JSON.parse(JSON.stringify(app.workSchedules?.[p] || { enabled: true, days: {}, overrides: {} }));
      ws.overrides = ws.overrides || {};
      for (const [dt, oldVal] of Object.entries(prevOverrides[p])) {
        if (oldVal === undefined) delete ws.overrides[dt];
        else ws.overrides[dt] = oldVal;
        setStoredOffTag(p, dt, prevOffTags[p]?.[dt] || '');
      }
      persistPartnerSchedule(app, p, ws);
    }
    for (const cid of createdEventIds) {
      app.deleteEvent?.(cid);
    }
    for (const [eid, oldEv] of prevEvents.entries()) {
      const rem = prevReminders.get(eid);
      app.saveEvent?.({
        ...oldEv,
        ...(rem ? { pushRemind: true, pushLeadMin: rem.leadMin ?? 60, pushAtTime: rem.pushAtTime || '' } : {}),
        _suppressRemToast: true
      }, 'שחזר/ה אירוע (Undo)');
    }
    app._v77LastReceipt = null;
    app.renderMainPreservingFocus?.();
    app.toast?.('↩️ כל השינויים בוטלו ושוחזרו!', 'amber');
  };

  const hasShiftsOnly = (plan.shiftUpdates?.length > 0) && !(plan.calendarEvents?.length) && !(plan.eventMutations?.length);

  const convertShiftsToEvent = () => {
    undo();
    const fallbackEv = NLPEngine.parseCalendarSpeech(rawText, app.user || 'ronen', focusDate || today);
    app.openCalEventSheet?.({
      ...fallbackEv,
      title: fallbackEv?.title || rawText,
      date: fallbackEv?.date || focusDate || today
    });
  };

  const receipt = {
    id: `rcpt_${Date.now().toString(36)}`,
    ts: Date.now(),
    rawText,
    meta,
    lines,
    conflicts: [...new Set(conflicts)],
    freeSlots,
    hasShiftsOnly,
    focusDate: focusDate || today,
    undo,
    convertShiftsToEvent
  };

  app._v77LastReceipt = receipt;
  if (lines.length) FeedbackEngine.play('pop', app.settings?.soundEnabled);
  app.renderMainPreservingFocus?.();
  return receipt;
}



// =========================================================================
// 6. Part 3 — Calendar 4.0 UI Layer (v7.7.1)
// =========================================================================
function injectV77Styles() {
  if (typeof document === 'undefined' || document.getElementById('v77-cal4-css')) return;
  const st = document.createElement('style');
  st.id = 'v77-cal4-css';
  st.textContent = `
    /* Minimalist Hub Calendar Tile: move actions to top row, drop redundant bottom bar */
    .v77-hub-cal-min > .hub-cta-row { display: none !important; }
    .v77-hub-top-mic {
      display: inline-flex; align-items: center; gap: 3px;
      height: 28px; padding: 0 9px; border-radius: 999px;
      background: linear-gradient(135deg, #4f46e5, #7c3aed);
      color: #ffffff !important; border: none;
      font-size: 11px; font-weight: 900; cursor: pointer;
      box-shadow: 0 2px 8px rgba(79, 70, 229, 0.30);
      white-space: nowrap; flex-shrink: 0;
    }
    .v77-hub-top-mic.is-listening {
      background: linear-gradient(135deg, #e11d48, #f43f5e);
      animation: v77Pulse 1.1s infinite;
    }
    .v77-hub-top-plus {
      width: 28px; height: 28px; border-radius: 999px;
      display: inline-flex; align-items: center; justify-content: center;
      background: rgba(79, 70, 229, 0.14); color: var(--indigo);
      border: 1px solid rgba(99, 102, 241, 0.32);
      font-size: 15px; font-weight: 900; cursor: pointer; flex-shrink: 0;
    }
    .v77-hub-top-mic:active, .v77-hub-top-plus:active { transform: scale(0.94); }

    /* Calendar View: hide redundant topbar mic & any legacy v74 command bar (P1-3) */
    .v77-cal-has-bar .cal-topbar [data-act="tile-voice"],
    .v77-cal-has-bar [id^="v74-cal-cmd"],
    .v77-cal-has-bar .v74-cmd-bar,
    .v77-cal-has-bar .v74-cal-input-row { display: none !important; }

    /* Permanent Text + Mic Command Bar at top of Calendar view */
    .v77-cmd-bar {
      display: flex; align-items: center; gap: 6px;
      padding: 6px 7px; border-radius: 15px;
      background: var(--bg-card);
      border: 1.5px solid rgba(99, 102, 241, 0.34);
      box-shadow: 0 4px 14px rgba(79, 70, 229, 0.10);
      margin: 2px 0 6px;
    }
    .v77-cmd-mic {
      width: 40px; height: 40px; border-radius: 12px; flex-shrink: 0;
      display: inline-flex; align-items: center; justify-content: center;
      background: linear-gradient(135deg, #4f46e5, #7c3aed);
      color: #ffffff; border: none; font-size: 18px; cursor: pointer;
      box-shadow: 0 3px 10px rgba(79, 70, 229, 0.28);
    }
    .v77-cmd-mic.is-listening {
      background: linear-gradient(135deg, #e11d48, #f43f5e);
      animation: v77Pulse 1.1s infinite;
    }
    .v77-cmd-input {
      flex: 1; min-width: 0; height: 38px;
      border: none; background: transparent; color: var(--text-1);
      font-size: 16px !important; font-weight: 700;
      padding: 0 6px; outline: none;
    }
    .v77-cmd-input::placeholder { color: var(--text-3); font-size: 13px; font-weight: 600; }
    .v77-cmd-send {
      height: 36px; padding: 0 12px; border-radius: 10px; flex-shrink: 0;
      background: rgba(79, 70, 229, 0.13); color: var(--indigo);
      border: 1px solid rgba(99, 102, 241, 0.28);
      font-size: 12.5px; font-weight: 900; cursor: pointer;
    }
    .v77-cmd-send:disabled { opacity: 0.5; pointer-events: none; }
    .v77-cmd-send:active, .v77-cmd-mic:active { transform: scale(0.95); }

    /* Floating Sticky Voice Dock (always visible at top of viewport) */
    body.v77-dock-open #tile-voice-banner { display: none !important; }
    .v77-voice-dock {
      position: fixed;
      top: calc(58px + env(safe-area-inset-top, 0px));
      left: 50%; transform: translateX(-50%);
      width: min(calc(100vw - 20px), 520px);
      z-index: 98;
      padding: 10px 12px; border-radius: 16px;
      background: rgba(15, 23, 42, 0.96);
      border: 1.5px solid rgba(244, 63, 94, 0.65);
      color: #ffffff;
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.42);
      display: flex; flex-direction: column; gap: 6px;
      backdrop-filter: blur(10px);
    }
    .v77-voice-dock.is-thinking { border-color: rgba(129, 140, 248, 0.78); }
    .v77-voice-dock.hidden { display: none; }
    .v77-dock-row { display: flex; align-items: center; gap: 8px; }
    .v77-dock-dot {
      width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0;
      background: #f43f5e; box-shadow: 0 0 0 0 rgba(244, 63, 94, 0.7);
      animation: v77Pulse 1.1s infinite;
    }
    .v77-voice-dock.is-thinking .v77-dock-dot { background: #818cf8; }
    .v77-dock-txt { flex: 1; min-width: 0; font-size: 12.5px; font-weight: 800; color: #f8fafc; }
    .v77-dock-send {
      padding: 6px 11px; border-radius: 10px; border: none; flex-shrink: 0;
      background: #f43f5e; color: #ffffff; font-size: 12px; font-weight: 900; cursor: pointer;
    }
    .v77-dock-cancel {
      width: 28px; height: 28px; border-radius: 9px; flex-shrink: 0;
      background: rgba(255, 255, 255, 0.14); color: #e2e8f0;
      border: none; font-size: 13px; font-weight: 900; cursor: pointer;
    }
    .v77-dock-vu-track {
      width: 100%; height: 5px; border-radius: 999px;
      background: rgba(255, 255, 255, 0.16); overflow: hidden;
    }
    .v77-dock-vu-fill {
      height: 100%; width: 10%; border-radius: 999px;
      background: linear-gradient(90deg, #10b981, #6366f1, #f43f5e);
      transition: width 70ms linear;
    }

    /* Action Receipt Card (Before -> After + Conflicts + Free Slots + Undo) */
    .v77-receipt {
      padding: 10px 12px; border-radius: 14px;
      background: linear-gradient(145deg, rgba(79, 70, 229, 0.10), rgba(16, 185, 129, 0.08));
      border: 1.5px solid rgba(99, 102, 241, 0.36);
      display: flex; flex-direction: column; gap: 7px;
      margin: 4px 0 8px;
    }
    .v77-rcpt-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
    .v77-rcpt-quote { font-size: 12px; font-weight: 900; color: var(--text-1); line-height: 1.3; }
    .v77-rcpt-meta { font-size: 10px; font-weight: 800; color: var(--indigo); margin-top: 2px; }
    .v77-rcpt-close {
      width: 24px; height: 24px; border-radius: 8px; flex-shrink: 0;
      background: var(--bg-elev); border: 1px solid var(--border);
      color: var(--text-3); font-size: 11px; font-weight: 900; cursor: pointer;
    }
    .v77-rcpt-lines { display: flex; flex-direction: column; gap: 4px; }
    .v77-rcpt-line {
      font-size: 12px; font-weight: 800; color: var(--text-1);
      padding: 5px 8px; border-radius: 9px;
      background: var(--bg-card); border: 1px solid var(--border);
      display: flex; align-items: center; gap: 6px; line-height: 1.3;
    }
    .v77-rcpt-conf {
      font-size: 11.5px; font-weight: 800; color: #be123c;
      background: rgba(244, 63, 94, 0.12); border: 1px solid rgba(244, 63, 94, 0.34);
      padding: 5px 8px; border-radius: 9px;
    }
    .v77-rcpt-slots { display: flex; flex-wrap: wrap; gap: 5px; }
    .v77-slot-btn {
      padding: 5px 9px; border-radius: 999px;
      background: var(--bg-card); border: 1.5px solid rgba(16, 185, 129, 0.45);
      color: var(--emerald); font-size: 11px; font-weight: 900; cursor: pointer;
    }
    .v77-rcpt-acts { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .v77-rcpt-btn {
      padding: 6px 10px; border-radius: 10px;
      background: var(--bg-card); border: 1px solid var(--border);
      color: var(--text-1); font-size: 11.5px; font-weight: 900; cursor: pointer;
    }
    .v77-rcpt-btn.is-undo { color: #b45309; border-color: rgba(245, 158, 11, 0.45); background: rgba(245, 158, 11, 0.10); }
    .v77-rcpt-btn.is-primary { color: var(--indigo); border-color: rgba(99, 102, 241, 0.40); background: rgba(99, 102, 241, 0.10); }
    .v77-rcpt-btn:active { transform: scale(0.96); }

    /* Subtle shift override badge inside week day header */
    .v77-ov-badge {
      font-size: 9px; line-height: 1; margin-top: 1px;
      display: inline-block; opacity: 0.92;
    }

    @keyframes v77Pulse {
      0%, 100% { box-shadow: 0 0 0 0 rgba(244, 63, 94, 0.55); }
      50% { box-shadow: 0 0 0 7px rgba(244, 63, 94, 0); }
    }
  `;
  document.head.appendChild(st);
}

function getOverrideBadgeForDate(app, dateIso) {
  const badges = [];
  for (const p of ['ronen', 'adi']) {
    const ov = app?.workSchedules?.[p]?.overrides?.[dateIso];
    if (ov === undefined || ov === null) continue;
    if (ov.__off === true || (Array.isArray(ov) && ov.length === 0)) {
      const lbl = String(ov.label || getStoredOffTag(p, dateIso) || '');
      if (lbl.includes('מחלה')) badges.push('🤒');
      else if (lbl.includes('מילואים')) badges.push('🪖');
      else badges.push('🌴');
    } else if (Array.isArray(ov) && ov.length) {
      const lbl = String(ov[0]?.label || '');
      if (lbl.includes('מהבית')) badges.push('🏠');
      else if (lbl.includes('חצי')) badges.push('✂️');
      else badges.push('✦');
    }
  }
  const uniq = [...new Set(badges)];
  return uniq.slice(0, 2).join('');
}

function buildActionReceiptHtml(receipt) {
  if (!receipt || !receipt.lines?.length) return '';
  const srcIcon = receipt.meta?.source === 'text' ? '⌨️' : '🎤';
  const prov = receipt.meta?.provider || '';
  const ms = receipt.meta?.totalMs ? `${receipt.meta.totalMs}ms` : '';
  const metaTxt = [prov, ms].filter(Boolean).join(' • ');

  const linesHtml = receipt.lines.map(l =>
    `<div class="v77-rcpt-line"><span>${l.icon || '⚡'}</span><span>${esc(l.text)}</span></div>`
  ).join('');

  const confHtml = (receipt.conflicts || []).map(c =>
    `<div class="v77-rcpt-conf">${esc(c)}</div>`
  ).join('');

  const slotsHtml = (receipt.freeSlots || []).length ? `
    <div class="v77-rcpt-slots">
      ${receipt.freeSlots.map(s => `
        <button type="button" class="v77-slot-btn" data-act="v77-slot-book" data-date="${esc(s.date)}" data-start="${esc(s.start)}" data-end="${esc(s.end)}">
          + ${esc(s.label)} ${esc(s.start)}–${esc(s.end)}
        </button>
      `).join('')}
    </div>
  ` : '';

  const hasMutations = receipt.lines.some(l => l.kind === 'shift' || l.kind === 'event' || l.kind === 'mutation');

  return `
    <div class="v77-receipt" id="v77-cal-receipt">
      <div class="v77-rcpt-head">
        <div style="min-width:0;flex:1">
          <div class="v77-rcpt-quote">${srcIcon} "${esc(receipt.rawText)}"</div>
          ${metaTxt ? `<div class="v77-rcpt-meta mono">${esc(metaTxt)}</div>` : ''}
        </div>
        <button type="button" class="v77-rcpt-close" data-act="v77-rcpt-close" aria-label="סגור אישור">✕</button>
      </div>
      <div class="v77-rcpt-lines">${linesHtml}</div>
      ${confHtml}
      ${slotsHtml}
      <div class="v77-rcpt-acts">
        ${hasMutations ? `<button type="button" class="v77-rcpt-btn is-undo" data-act="v77-rcpt-undo">↩️ בטל הכל</button>` : ''}
        ${receipt.focusDate ? `<button type="button" class="v77-rcpt-btn is-primary" data-act="v77-rcpt-open-day" data-date="${esc(receipt.focusDate)}">✏️ פתח יום</button>` : ''}
        ${receipt.hasShiftsOnly ? `<button type="button" class="v77-rcpt-btn" data-act="v77-rcpt-convert">🔄 הפוך לאירוע</button>` : ''}
      </div>
    </div>
  `;
}

function buildCalendarCommandBarHtml(avMode, busy = false) {
  const isL = avMode === 'tile-cal';
  return `
    <form id="v77-cal-cmd-form" class="v77-cmd-bar" autocomplete="off">
      <button type="button" data-act="tile-voice" data-vmode="tile-cal" class="v77-cmd-mic ${isL ? 'is-listening' : ''}" aria-label="דבר ללו״ז" title="דבר ללו״ז (משמרות, אירועים, שאלות)">${isL ? '⏹️' : '🎤'}</button>
      <input type="text" id="v77-cal-cmd-input" class="v77-cmd-input" enterkeyhint="send" placeholder='דבר או הקלד: "שנינו מסיימים מחר ב-4", "מתי פנויים?"' />
      <button type="submit" id="v77-cal-cmd-send" class="v77-cmd-send" ${busy ? 'disabled' : ''}>${busy ? '⏳' : '⚡ שלח'}</button>
    </form>
  `;
}

export function applyV77CalendarVoice(app) {
  if (!app || app._v77Installed) return;
  app._v77Installed = true;
  injectV77Styles();

  const Proto = Object.getPrototypeOf(app);
  app._v77LastReceipt = null;
  app._v77CmdBusy = false;

  // 1. Live calState builder for v76-voice-whisper.js & /ai/cal-command
  app.buildV77CalStateSnapshot = () => buildCalStateSnapshot(app, todayISO(0));

  // 2. Floating Sticky Voice Dock controller
  app.updateV77FloatingVoiceDock = (active, statusText = '', isThinking = false) => {
    if (typeof document === 'undefined') return;
    let dock = document.getElementById('v77-voice-dock');
    if (!active) {
      document.body.classList.remove('v77-dock-open');
      if (dock) dock.classList.add('hidden');
      return;
    }
    if (!dock) {
      dock = document.createElement('div');
      dock.id = 'v77-voice-dock';
      dock.className = 'v77-voice-dock';
      dock.innerHTML = `
        <div class="v77-dock-row">
          <span class="v77-dock-dot"></span>
          <span id="v77-dock-text" class="v77-dock-txt truncate"></span>
          <button type="button" id="v77-dock-send" class="v77-dock-send" data-act="v77-dock-send">⏹️ שלח</button>
          <button type="button" class="v77-dock-cancel" data-act="v77-dock-cancel" aria-label="ביטול">✕</button>
        </div>
        <div id="v77-dock-vu-track" class="v77-dock-vu-track">
          <div id="v77-dock-vu-fill" class="v77-dock-vu-fill"></div>
        </div>
      `;
      document.body.appendChild(dock);
    }
    document.body.classList.add('v77-dock-open');
    dock.classList.remove('hidden');
    dock.classList.toggle('is-thinking', Boolean(isThinking));
    const txtEl = document.getElementById('v77-dock-text');
    if (txtEl) txtEl.textContent = statusText || (isThinking ? '⏳ מתמלל ומפענח...' : '🎙️ מקליט...');
    const sendBtn = document.getElementById('v77-dock-send');
    if (sendBtn) sendBtn.style.display = isThinking ? 'none' : '';
    const vuTrack = document.getElementById('v77-dock-vu-track');
    if (vuTrack) vuTrack.style.display = isThinking ? 'none' : '';
  };

  // 3. Unified Calendar 4.0 Command Executor (Voice + Text + Safari Fallback)
  app.executeV77CalendarCommand = async (rawText = '', serverPlan = null, meta = {}) => {
    const clean = String(rawText || '').trim();
    if (!clean) return null;
    const plan = reconcileCalendarPlan(serverPlan, clean, app);
    const receipt = await executeCalendarPlan(app, plan, clean, meta);
    if (!receipt?.lines?.length) {
      app.toast?.(`לא זוהתה פעולת לו״ז ב"${clean}"`, 'amber');
    }
    return receipt;
  };

  // 4. Text Command Runner (calls POST /ai/cal-command on Edge, 0ms local fallback offline)
  app.runV77CalendarTextCommand = async (rawText = '') => {
    const text = String(rawText || '').trim();
    if (!text || app._v77CmdBusy) return null;
    app._v77CmdBusy = true;
    const sendBtn = document.getElementById('v77-cal-cmd-send');
    if (sendBtn) { sendBtn.disabled = true; sendBtn.textContent = '⏳'; }

    const t0 = Date.now();
    let serverAction = null;
    let provTag = '⚡ מקומי (0ms)';

    try {
      const edge = typeof app.getEdgeGateway === 'function' ? app.getEdgeGateway() : null;
      if (edge?.url && edge?.token && navigator.onLine !== false) {
        const now = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 6500);
        try {
          const res = await fetch(`${edge.url}/ai/cal-command`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${edge.token}` },
            body: JSON.stringify({
              text,
              context: {
                today: todayISO(0),
                tomorrow: addDaysISO(todayISO(0), 1),
                nowTime: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
                dayOfWeek: `יום ${HEB_DOW_FULL[now.getDay()]}`,
                activeUser: app.user || 'ronen',
                otherUser: app.user === 'adi' ? 'ronen' : 'adi',
                calState: buildCalStateSnapshot(app, todayISO(0))
              }
            }),
            signal: ctrl.signal
          });
          clearTimeout(timer);
          if (res.ok) {
            const data = await res.json().catch(() => ({}));
            if (data?.action) {
              serverAction = data.action;
              provTag = data.parseProvider === 'gemini' ? '✨ Gemini' : '⚡ Groq';
            }
          }
        } catch {
          clearTimeout(timer);
        }
      }

      const rcpt = await app.executeV77CalendarCommand(text, serverAction, {
        source: 'text',
        provider: provTag,
        totalMs: serverAction ? (Date.now() - t0) : 0
      });
      const inp = document.getElementById('v77-cal-cmd-input');
      if (inp) inp.value = '';
      return rcpt;
    } finally {
      app._v77CmdBusy = false;
      const btn = document.getElementById('v77-cal-cmd-send');
      if (btn) { btn.disabled = false; btn.textContent = '⚡ שלח'; }
    }
  };

  // 5. Wrap handleTileVoiceResult so Safari built-in voice on tile-cal ALSO runs Calendar 4.0!
  const origHandleTileVoice = Proto.handleTileVoiceResult;
  if (typeof origHandleTileVoice === 'function' && !origHandleTileVoice._v77Wrapped) {
    const wrappedTileVoice = async function (mode, transcript, meta = {}) {
      if (mode === 'tile-cal' && transcript) {
        return await this.runV77CalendarTextCommand(transcript);
      }
      return origHandleTileVoice.call(this, mode, transcript, meta);
    };
    wrappedTileVoice._v77Wrapped = true;
    Proto.handleTileVoiceResult = wrappedTileVoice;
  }

  // 6. Wrap buildHubCalendarTile -> Minimalist Hub Tile (🎤 + + moved to top header, bottom bar removed)
  const origBuildHubCal = Proto.buildHubCalendarTile;
  if (typeof origBuildHubCal === 'function' && !origBuildHubCal._v77Wrapped) {
    const wrappedHubCal = function (avMode, ...rest) {
      let html = origBuildHubCal.call(this, avMode, ...rest);
      if (!html) return html;

      html = html.replace('hub-cal-compact', 'hub-cal-compact v77-hub-cal-min');
      const mDate = html.match(/data-act="open-cal-event"\s+data-date="([^"]+)"/);
      const selDate = mDate ? mDate[1] : (this.calSelectedDate || todayISO(0));
      const isL = (avMode || this.activeVoice?.mode) === 'tile-cal';

      const topBtns = `
        <button type="button" data-act="tile-voice" data-vmode="tile-cal" class="v77-hub-top-mic ${isL ? 'is-listening' : ''}" aria-label="הקרא ללו״ז" title="הקרא ללו״ז">${isL ? '⏹️ שלח' : '🎤 לו״ז'}</button>
        <button type="button" data-act="open-cal-event" data-date="${esc(selDate)}" class="v77-hub-top-plus" aria-label="הוסף אירוע" title="הוסף אירוע">+</button>
      `;

      if (html.includes('data-act="open-work-schedule"')) {
        html = html.replace('<button type="button" data-act="open-work-schedule"', `${topBtns}<button type="button" data-act="open-work-schedule"`);
      } else if (html.includes('data-act="tab" data-tab="calendar" class="hub-cal-mini-btn')) {
        html = html.replace('<button type="button" data-act="tab" data-tab="calendar" class="hub-cal-mini-btn', `${topBtns}<button type="button" data-act="tab" data-tab="calendar" class="hub-cal-mini-btn`);
      }

      if (this._v77LastReceipt && (Date.now() - this._v77LastReceipt.ts) < 300000) {
        const rcptHtml = buildActionReceiptHtml(this._v77LastReceipt);
        if (rcptHtml && html.includes('<div id="cal-swipe-area"')) {
          html = html.replace('<div id="cal-swipe-area"', `${rcptHtml}<div id="cal-swipe-area"`);
        }
      }
      return html;
    };
    wrappedHubCal._v77Wrapped = true;
    Proto.buildHubCalendarTile = wrappedHubCal;
  }

  // 7. Wrap buildCalendarView -> Permanent Text + Mic Command Bar + Action Receipt at top of Calendar!
  const origBuildCalView = Proto.buildCalendarView;
  if (typeof origBuildCalView === 'function' && !origBuildCalView._v77Wrapped) {
    const wrappedCalView = function (...args) {
      let html = origBuildCalView.apply(this, args);
      if (!html) return html;
      const avMode = this.activeVoice?.mode || '';
      const cmdBarHtml = buildCalendarCommandBarHtml(avMode, this._v77CmdBusy);
      const rcptHtml = this._v77LastReceipt ? buildActionReceiptHtml(this._v77LastReceipt) : '';
      const injectBlock = `${cmdBarHtml}${rcptHtml}`;

      if (html.includes('</section>')) {
        html = html.replace('</section>', `</section>${injectBlock}`);
      } else {
        html = `${injectBlock}${html}`;
      }
      return `<div class="v77-cal-has-bar">${html}</div>`;
    };
    wrappedCalView._v77Wrapped = true;
    Proto.buildCalendarView = wrappedCalView;
  }

  // 8. Wrap buildCalendarWeekGrid -> Subtle shift override badges (🏠/🌴/🤒/🪖/✦) on day headers
  const origBuildWeekGrid = Proto.buildCalendarWeekGrid;
  if (typeof origBuildWeekGrid === 'function' && !origBuildWeekGrid._v77Wrapped) {
    const wrappedWeekGrid = function (...args) {
      let html = origBuildWeekGrid.apply(this, args);
      if (!html) return html;
      html = html.replace(
        /(<button[^>]*data-act="cal-select-day"[^>]*data-date="(\d{4}-\d{2}-\d{2})"[^>]*class="cal-day-hd[^"]*"[^>]*>[\s\S]*?)(<\/button>)/g,
        (full, inner, dateIso, closeTag) => {
          const badge = getOverrideBadgeForDate(this, dateIso);
          if (!badge) return full;
          return `${inner}<span class="v77-ov-badge" title="שינוי משמרת פעיל">${badge}</span>${closeTag}`;
        }
      );
      return html;
    };
    wrappedWeekGrid._v77Wrapped = true;
    Proto.buildCalendarWeekGrid = wrappedWeekGrid;
  }

  // 9. Event Delegation for Command Form & Action Receipt Buttons
  if (typeof document !== 'undefined' && !window._v77CalEventsBound) {
    window._v77CalEventsBound = true;

    document.addEventListener('submit', (e) => {
      if (e.target?.id !== 'v77-cal-cmd-form') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const inp = document.getElementById('v77-cal-cmd-input');
      const val = String(inp?.value || '').trim();
      if (!val) {
        app.toggleVoiceRecognition?.('tile-cal');
        return;
      }
      app.runV77CalendarTextCommand(val);
    }, true);

    document.addEventListener('click', (e) => {
      const btn = e.target?.closest?.('[data-act^="v77-"]');
      if (!btn) return;
      const act = btn.dataset.act;
      if (act === 'v77-dock-send' || act === 'v77-dock-cancel') return; // handled by v76

      e.preventDefault();
      e.stopImmediatePropagation();

      if (act === 'v77-rcpt-close') {
        app._v77LastReceipt = null;
        app.renderMainPreservingFocus?.();
      } else if (act === 'v77-rcpt-undo') {
        app._v77LastReceipt?.undo?.();
      } else if (act === 'v77-rcpt-convert') {
        app._v77LastReceipt?.convertShiftsToEvent?.();
      } else if (act === 'v77-rcpt-open-day') {
        const dt = btn.dataset.date || app._v77LastReceipt?.focusDate || todayISO(0);
        if (typeof app.openDayStudio === 'function') {
          app.openDayStudio(dt);
        } else {
          app.tab = 'calendar';
          app.calAnchorDate = dt;
          app.calSelectedDate = dt;
          app.renderAll?.();
        }
      } else if (act === 'v77-slot-book') {
        app.openCalEventSheet?.({
          date: btn.dataset.date || todayISO(0),
          endDate: btn.dataset.date || todayISO(0),
          allDay: false,
          startTime: btn.dataset.start || '18:00',
          endTime: btn.dataset.end || '19:00',
          who: 'both'
        });
      }
    }, true);
  }

  // 10. Built-in Runtime Smoke Audit (`window.app.runV77SmokeAudit()`)
  app.runV77SmokeAudit = () => {
    const tests = [];
    const check = (name, ok) => tests.push({ name, pass: Boolean(ok) });
    check('V77_VERSION === 7.7.1', V77_VERSION === '7.7.1');
    check('v77 CSS injected', Boolean(document.getElementById('v77-cal4-css')));
    check('calState snapshot has 10 days', (app.buildV77CalStateSnapshot?.()?.next10Days?.length || 0) === 10);
    const p1 = parseCalendarCommandLocal('שנינו מסיימים מחר ב-4', app);
    check('plural shift: שנינו מסיימים מחר ב-4 -> both, 16:00', p1.shiftUpdates[0]?.who === 'both' && p1.shiftUpdates[0]?.op === 'set_end' && p1.shiftUpdates[0]?.end === '16:00');
    const p2 = parseCalendarCommandLocal('מחר אני מתחיל ב-10 ועדי מסיימת ב-3 וחצי', app);
    check('compound 2-partner shift split -> 2 updates (10:00 & 15:30)', p2.shiftUpdates.length === 2 && p2.shiftUpdates[0].start === '10:00' && p2.shiftUpdates[1].end === '15:30');
    const p3 = parseCalendarCommandLocal('מחר אהבה שלי עובדת מהבית ומסיימת ברבע ל-4', app);
    check('wfh + spoken quarter-to -> end 15:45 + tag wfh', p3.shiftUpdates.length === 1 && p3.shiftUpdates[0].end === '15:45' && p3.shiftUpdates[0].tag === 'wfh');
    const p4 = parseCalendarCommandLocal('מחר שנינו מסיימים ב-4 וב-6 ארוחת ערב אצל אמא', app);
    check('multi-intent: shift + event in same sentence', p4.shiftUpdates.length === 1 && p4.calendarEvents.length === 1);
    const p5 = parseCalendarCommandLocal('מתי שנינו פנויים השבוע אחרי 5?', app);
    check('query: free_slots after 17:00', p5.query?.type === 'free_slots' && p5.query.afterTime === '17:00');
    // P1-2 regression checks
    const p6 = parseCalendarCommandLocal('מחר יוצאים ב-8 למסעדה', app);
    check('P1-2a: social outing "יוצאים ב-8 למסעדה" is event, NOT shift', p6.shiftUpdates.length === 0 && p6.calendarEvents.length === 1);
    const p7 = parseCalendarCommandLocal('מחר ב-4 תור לרופא, דחוף', app);
    check('P1-2b: trailing ", דחוף" stays 1 urgent event with pushRemind=true', p7.calendarEvents.length === 1 && p7.calendarEvents[0].pushRemind === true);
    const rec = reconcileCalendarPlan({ kind: 'calendar', calendarEvents: [{ title: 'שנינו מסיימים', date: todayISO(1), startTime: '04:00' }] }, 'שנינו מסיימים מחר ב-4', app);
    check('reconcile anti-fake-event guard rescues shift from fake event', rec.shiftUpdates.length === 1 && rec.shiftUpdates[0].who === 'both' && rec.shiftUpdates[0].end === '16:00' && rec.calendarEvents.length === 0);
    check('minimalist hub tile & command bar wrappers installed', Boolean(Proto.buildHubCalendarTile?._v77Wrapped) && Boolean(Proto.buildCalendarView?._v77Wrapped));
    const passed = tests.filter(t => t.pass).length;
    console.table(tests);
    return { version: V77_VERSION, passed, total: tests.length, ok: passed === tests.length, tests };
  };
}
