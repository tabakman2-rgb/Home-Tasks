// Pulse Duo v7.5.1 — Calendar 3.0 Turbo + iOS Viewport/White-Gap Eliminator & Smooth Scroll
import { CalendarEngine } from './calendar.js';

export const V74_VERSION = '7.5.1';

export const V74_FEATURES = {
  twinRailsAndDayCards: true,
  eveningAnchor20: true,
  liveNowTimeBadge: true,
  scheduleAwareVoiceAndText: true,
  quickShiftPresets: true,
  pasteAndScanSchedule: true,
  iosViewportRecovery: true,
  smoothScrollThrottle: true
};

if (typeof window !== 'undefined') window.V74_FEATURES = V74_FEATURES;

const HEB_DOW_MAP = {
  'ראשון': 0, 'א': 0, 'א׳': 0,
  'שני': 1, 'ב': 1, 'ב׳': 1,
  'שלישי': 2, 'ג': 2, 'ג׳': 2,
  'רביעי': 3, 'ד': 3, 'ד׳': 3,
  'חמישי': 4, 'ה': 4, 'ה׳': 4,
  'שישי': 5, 'ו': 5, 'ו׳': 5,
  'שבת': 6
};

const HEB_NUM_HOURS = {
  'אחת עשרה': 11, 'שתים עשרה': 12, 'שלוש עשרה': 13, 'ארבע עשרה': 14,
  'חמש עשרה': 15, 'שש עשרה': 16, 'שבע עשרה': 17, 'שמונה עשרה': 18,
  'תשע עשרה': 19, 'עשרים ואחת': 21, 'עשרים ושתיים': 22, 'עשרים': 20,
  'אחת': 1, 'אחד': 1, 'שתיים': 2, 'שניים': 2, 'שלוש': 3, 'שלושה': 3,
  'ארבע': 4, 'ארבעה': 4, 'חמש': 5, 'חמישה': 5, 'שש': 6, 'שישה': 6,
  'שבע': 7, 'שבעה': 7, 'שמונה': 8, 'תשע': 9, 'תשעה': 9, 'עשר': 10, 'עשרה': 10
};

// Strict alternation of exact Hebrew hour words (longest first) so "ביום" / "בבוקר" NEVER match as times!
const HEB_HOUR_WORDS_ALT = Object.keys(HEB_NUM_HOURS)
  .sort((a, b) => b.length - a.length)
  .map(w => w.replace(/\s+/g, '\\s+'))
  .join('|');

const STRICT_TIME_VALUE_PAT = `(?:\\d{1,2}(?::\\d{2})?(?:\\s*(?:וחצי|ורבע))?|(?:${HEB_HOUR_WORDS_ALT})(?:\\s*(?:וחצי|ורבע))?)`;
const END_TIME_RE = new RegExp(`(?:מסיים|מסיימת|חותך|חותכת|יוצא(?:ת)?|נשאר(?:ת)?|עובד(?:ת)?)(?:\\s+(?:מוקדם|מאוחר|היום|מחר|מהבית|בעבודה)){0,2}\\s*(?:ב-?|עד\\s*(?:שעה\\s*)?|לשעה\\s*)?(${STRICT_TIME_VALUE_PAT})|(?:עד\\s*(?:שעה\\s*)?|לשעה\\s+|בשעה\\s+|ב-?)(${STRICT_TIME_VALUE_PAT})`);
const START_TIME_RE = new RegExp(`(?:מתחיל|מתחילה|נכנס|נכנסת|מגיע|מגיעה)(?:\\s+(?:מוקדם|מאוחר|היום|מחר|לעבודה)){0,2}\\s*(?:ב-?|מ-?|בשעה\\s*)?(${STRICT_TIME_VALUE_PAT})|(?:בשעה\\s+|ב-?|מ-?)(${STRICT_TIME_VALUE_PAT})`);

const LS_CAL_BUFFER_MIN = 'ra_v74_cal_buffer_min';

function escHtml(s = '') {
  return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function pad2(n) { return String(Math.max(0, Math.floor(Number(n) || 0))).padStart(2, '0'); }

function toMin(hhmm = '') {
  const m = String(hhmm || '').match(/^(\d{1,2}):(\d{2})$/);
  return m ? (Number(m[1]) * 60 + Number(m[2])) : -1;
}

function fromMin(min) {
  const c = Math.max(0, Math.min(23 * 60 + 59, Math.round(Number(min) || 0)));
  return `${pad2(Math.floor(c / 60))}:${pad2(c % 60)}`;
}

function isoDateOffset(baseIso, offsetDays = 0) {
  const p = String(baseIso || '').split('-').map(Number);
  const d = (p.length === 3 && p[0]) ? new Date(p[0], p[1] - 1, p[2], 12, 0, 0) : new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function todayLocalISO(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function parseIsoDow(iso = '') {
  const p = String(iso || '').split('-').map(Number);
  if (p.length !== 3) return new Date().getDay();
  return new Date(p[0], p[1] - 1, p[2], 12, 0, 0).getDay();
}

function nextDowISO(targetDow, baseIso = todayLocalISO(0), forceNextWeek = false) {
  const cur = parseIsoDow(baseIso);
  let diff = (targetDow - cur + 7) % 7;
  if (forceNextWeek && diff === 0) diff = 7;
  return isoDateOffset(baseIso, diff);
}

export function parseHebTimeToken(raw = '', hintMin = -1, isEndHint = false) {
  const s = String(raw || '').trim().replace(/[\u200e\u200f\u202a-\u202e]/g, '');
  if (!s) return '';
  let h = -1, m = 0;
  const colon = s.match(/(\d{1,2}):(\d{2})/);
  if (colon) {
    h = Number(colon[1]);
    m = Number(colon[2]);
  } else {
    const num = s.match(/\b(\d{1,2})\b/);
    if (num) {
      h = Number(num[1]);
      if (/וחצי/.test(s)) m = 30;
      else if (/ורבע/.test(s)) m = 15;
    } else {
      for (const [word, val] of Object.entries(HEB_NUM_HOURS)) {
        if (s.includes(word)) {
          h = val;
          if (/וחצי/.test(s)) m = 30;
          else if (/ורבע/.test(s)) m = 15;
          break;
        }
      }
    }
  }
  if (h < 0 || h > 23 || m < 0 || m > 59) return '';
  if (h >= 1 && h <= 7) {
    if (/בערב|אחה״צ|אחה"צ|בצהריים|בלילה/.test(s)) {
      h += 12;
    } else if (isEndHint || (hintMin >= 0 && (h * 60 + m) <= hintMin)) {
      h += 12;
    }
  }
  return fromMin(h * 60 + m);
}

export function subtractShiftInterval(shifts = [], cutStartMin, cutEndMin) {
  if (!(cutEndMin > cutStartMin)) return shifts.slice();
  const out = [];
  for (const sh of shifts) {
    const s = toMin(sh.start), e = toMin(sh.end);
    if (s < 0 || e <= s) continue;
    if (e <= cutStartMin || s >= cutEndMin) {
      out.push({ ...sh });
    } else {
      if (s < cutStartMin) out.push({ ...sh, start: fromMin(s), end: fromMin(cutStartMin) });
      if (e > cutEndMin) out.push({ ...sh, start: fromMin(cutEndMin), end: fromMin(e) });
    }
  }
  return out;
}

export function detectSchedulePartner(text = '', currentUser = 'ronen') {
  const s = String(text || '');
  if (/(?:שנינו|ביחד|לשנינו)/.test(s)) return 'both';
  if (/(?:אהבה\s*שלי|יפה\s*שלי|אהובתי|נסיכה\s*שלי|\bעדי\b)/.test(s)) return 'adi';
  if (/(?:מאמי\s*שלי|אהובי|חתיך\s*שלי|\bרונן\b)/.test(s)) return 'ronen';
  return currentUser === 'adi' ? 'adi' : 'ronen';
}

export function detectScheduleDates(text = '', baseIso = todayLocalISO(0)) {
  const s = String(text || '');
  const rangeM = s.match(/מ(?:יום\s*)?(ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)\s*עד\s*(?:יום\s*)?(ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)/);
  if (rangeM) {
    const d1 = HEB_DOW_MAP[rangeM[1]], d2 = HEB_DOW_MAP[rangeM[2]];
    const startIso = nextDowISO(d1, baseIso, false);
    const len = ((d2 - d1 + 7) % 7) + 1;
    const out = [];
    for (let i = 0; i < Math.min(len, 7); i++) out.push(isoDateOffset(startIso, i));
    return out;
  }
  const pairM = s.match(/(?:ב?יום\s*)?(ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)\s+ו(?:יום\s*)?(ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)/);
  if (pairM) {
    return [nextDowISO(HEB_DOW_MAP[pairM[1]], baseIso), nextDowISO(HEB_DOW_MAP[pairM[2]], baseIso)];
  }
  if (/מחרתיים/.test(s)) return [isoDateOffset(baseIso, 2)];
  if (/מחר/.test(s)) return [isoDateOffset(baseIso, 1)];
  if (/היום|הערב|עכשיו/.test(s)) return [baseIso];
  const explicitDate = s.match(/\b(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2,4}))?\b/);
  if (explicitDate) {
    const d = Number(explicitDate[1]), m = Number(explicitDate[2]);
    let y = explicitDate[3] ? Number(explicitDate[3]) : new Date().getFullYear();
    if (y < 100) y += 2000;
    if (d >= 1 && d <= 31 && m >= 1 && m <= 12) return [`${y}-${pad2(m)}-${pad2(d)}`];
  }
  const dowM = s.match(/(?:ב?יום\s+)?(ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)(\s+הבא)?/);
  if (dowM) return [nextDowISO(HEB_DOW_MAP[dowM[1]], baseIso, Boolean(dowM[2]))];
  return [baseIso];
}

const NON_WORK_EVENT_NOUNS = /(?:הסרט|סרט|הופעה|משחק|הצגה|מסיבה|חתונה|אירוע|ארוחה|טיסה|רכבת|אוטובוס|שיעור|אימון|הרצאה|סדנה)/;

export function parseLocalScheduleMutation(rawText = '', ctx = {}) {
  const text = String(rawText || '').trim().replace(/[\u200e\u200f]/g, '');
  if (!text) return null;
  const baseIso = ctx.today || todayLocalISO(0);
  const activeUser = ctx.activeUser || 'ronen';
  const partner = detectSchedulePartner(text, activeUser);
  const dates = detectScheduleDates(text, baseIso);
  const primaryDate = dates[0];
  const getShiftsFor = (p, dt) => {
    const eff = ctx.getEffectiveShifts ? ctx.getEffectiveShifts(p, dt) : [];
    return Array.isArray(eff) ? eff : [];
  };

  if (/^(?:מתי|באיזו\s*שעה|כמה\s*זמן)/.test(text) || /\?$/.test(text)) {
    if (/פנוי(?:ים|יה)?|זמן\s*פנוי/.test(text)) {
      return { kind: 'query', queryType: 'free_slots', dates, partner: 'both', rawText: text };
    }
    if (/מסיים|מסיימת|עובד|עובדת|מתחיל|מתחילה|משמרת|לוז|לו״ז/.test(text)) {
      return { kind: 'query', queryType: 'partner_schedule', dates, partner, rawText: text };
    }
  }

  const cancelEv = text.match(/(?:ת?בטל|מחק|תמחק|הורד)\s+(?:את\s+)?(?:ה)?(.+?)(?:\s+(?:היום|מחר|ביום\s+\S+))?$/);
  if (cancelEv && !/(?:חריגה|שינוי|משמרת|עבודה)/.test(text)) {
    return { kind: 'event_mutate', op: 'cancel', matchTitle: cancelEv[1].trim(), date: primaryDate, rawText: text };
  }
  const moveEv = text.match(new RegExp(`(?:ת?דחה|הזז|תזיז|שנה)\\s+(?:את\\s+)?(?:ה)?(.+?)\\s+(?:ל-?|לשעה\\s+)(${STRICT_TIME_VALUE_PAT})`));
  if (moveEv && !/(?:משמרת|עבודה)/.test(text)) {
    const newStart = parseHebTimeToken(moveEv[2], -1, false);
    if (newStart) return { kind: 'event_mutate', op: 'move', matchTitle: moveEv[1].trim(), newStart, date: primaryDate, rawText: text };
  }

  if (NON_WORK_EVENT_NOUNS.test(text) && !/(?:עבודה|עובד|עובדת|משמרת|מהבית|בחופש)/.test(text)) {
    return null;
  }

  const compoundMatch = text.match(/^(.+?)\s+ו((?:לוקח|הולך|נוסע|נפגש|קובע|יש\s+לי|צריך|יוצא\s+ל).+)$/);
  let shiftPart = text;
  let extraEventPart = '';
  if (compoundMatch && /(?:מסיים|מסיימת|חותך|חותכת|יוצא\s*מוקדם|מתחיל|מתחילה|בחופש|מהבית|עובד\s*עד)/.test(compoundMatch[1])) {
    shiftPart = compoundMatch[1].trim();
    extraEventPart = compoundMatch[2].trim();
  }

  const actions = [];
  const sampleShifts = getShiftsFor(partner === 'both' ? activeUser : partner, primaryDate);
  const firstStartMin = sampleShifts.length ? toMin(sampleShifts[0].start) : 8 * 60;

  if (/(?:עובד(?:ת)?\s*רגיל|משמרת\s*רגילה|בטל\s*(?:את\s*)?(?:השינוי|החריגה)|חוזר\s*לשגרה)/.test(shiftPart)) {
    actions.push({ op: 'reset_routine', partner, dates });
  } else if (/(?:בחופש|יום\s*חופש|חופשה|יום\s*מחלה|לא\s*עובד(?:ת)?)/.test(shiftPart)) {
    actions.push({ op: 'set_off', partner, dates });
  } else if (/(?:בין|מ-?)\s*[\d:א-ת]+\s*(?:ל-?|עד)\s*[\d:א-ת]+/.test(shiftPart) && /(?:הפסקה|סידורים|יוצא\s*ל|רופא|שיניים|תור|פגישה|פיצול)/.test(shiftPart)) {
    const gapM = shiftPart.match(/(?:בין|מ-?)\s*(\d{1,2}(?::\d{2})?)\s*(?:ל-?|עד)\s*(\d{1,2}(?::\d{2})?)/);
    if (gapM) {
      const t1 = parseHebTimeToken(gapM[1], firstStartMin, false);
      const t2 = parseHebTimeToken(gapM[2], toMin(t1), true);
      if (t1 && t2 && toMin(t2) > toMin(t1)) {
        const labelM = shiftPart.match(/(?:יוצא\s*ל|תור\s*ל|הולך\s*ל)?(רופא\s*שיניים|רופא|סידורים|תור|פגישה|אימון|הפסקה)/);
        actions.push({ op: 'carve_gap', partner, dates, start: t1, end: t2, eventTitle: labelM ? labelM[1] : '' });
      }
    }
  } else if (/(?:עוד\s*(?:שעה|שעתיים|חצי\s*שעה|\d+\s*שעות)|(?:שעה|שעתיים|חצי\s*שעה)\s*(?:קודם|מוקדם\s*יותר|מאוחר\s*יותר)|מאריך\s*ב|מקצר\s*ב)/.test(shiftPart)) {
    let delta = 0;
    if (/חצי\s*שעה/.test(shiftPart)) delta = 30;
    else if (/שעתיים/.test(shiftPart)) delta = 120;
    else if (/שעה/.test(shiftPart)) delta = 60;
    else {
      const dm = shiftPart.match(/(\d+)\s*שעות/);
      if (dm) delta = Number(dm[1]) * 60;
    }
    if (delta > 0) {
      const neg = /(?:קודם|מוקדם|מקצר|פחות)/.test(shiftPart);
      actions.push({ op: 'adjust_end', partner, dates, deltaMin: neg ? -delta : delta });
    }
  } else if (/(?:מהבית|עבודה\s*מהבית|בבית|מילואים)/.test(shiftPart)) {
    const lbl = /מילואים/.test(shiftPart) ? 'מילואים' : 'מהבית';
    actions.push({ op: 'set_label', partner, dates, label: lbl });
    const endM = shiftPart.match(new RegExp(`(?:עד|מסיים\\s*ב-?|מסיימת\\s*ב-?)\\s*(${STRICT_TIME_VALUE_PAT})`));
    if (endM) {
      const t = parseHebTimeToken(endM[1], firstStartMin, true);
      if (t) actions.push({ op: 'set_end', partner, dates, time: t });
    }
  } else if (/(?:מסיים|מסיימת|חותך|חותכת|יוצא(?:ת)?\s*(?:מוקדם\s*)?ב-?|נשאר(?:ת)?\s*עד|עובד(?:ת)?\s*עד|עד\s*שעה|עד\s*\d)/.test(shiftPart)) {
    const em = shiftPart.match(END_TIME_RE);
    const tok = em ? (em[1] || em[2] || '') : '';
    if (tok) {
      const t = parseHebTimeToken(tok, firstStartMin, true);
      if (t) actions.push({ op: 'set_end', partner, dates, time: t });
    }
  } else if (/(?:מתחיל|מתחילה|נכנס|נכנסת|מגיע|מגיעה\s*לעבודה)/.test(shiftPart)) {
    const sm = shiftPart.match(START_TIME_RE);
    const tok = sm ? (sm[1] || sm[2] || '') : '';
    if (tok) {
      const t = parseHebTimeToken(tok, -1, false);
      if (t) actions.push({ op: 'set_start', partner, dates, time: t });
    }
  }

  if (!actions.length) return null;

  if (extraEventPart) {
    const evTimeM = extraEventPart.match(new RegExp(`(?:ב-?|בשעה\\s*)(${STRICT_TIME_VALUE_PAT})`));
    const evStart = evTimeM ? parseHebTimeToken(evTimeM[1], 12 * 60, false) : '';
    const cleanTitle = extraEventPart.replace(new RegExp(`(?:ב-?|בשעה\\s*)${STRICT_TIME_VALUE_PAT}`), '').trim();
    if (cleanTitle) {
      actions.push({
        op: 'create_event', partner, date: primaryDate, title: cleanTitle,
        start: evStart || '18:00', end: evStart ? fromMin(toMin(evStart) + 60) : '19:00'
      });
    }
  }
  return { kind: 'shift_mutation', actions, rawText: text };
}

export function parsePastedCalendarMessage(raw = '', baseIso = todayLocalISO(0)) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const dates = detectScheduleDates(s, baseIso);
  const timeM = s.match(/(?:בשעה|שעה|ב-?)\s*(\d{1,2}:\d{2})/) || s.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  const startTime = timeM ? (timeM[1].includes(':') ? timeM[1] : `${pad2(timeM[1])}:${timeM[2]}`) : '19:00';
  const endTime = fromMin(toMin(startTime) + 60);
  const locM = s.match(/(?:בכתובת|כתובת|מיקום|סניף|במסעדת|במרפאת)[:\s-]+([^\n.,]{3,45})/);
  const location = locM ? locM[1].trim() : '';
  const firstLine = s.split(/\n/)[0].trim().slice(0, 65);
  let title = firstLine;
  if (/תור|מרפאה|רופא|מכבי|כללית|מאוחדת|לאומית/.test(s)) title = `🩺 ${firstLine}`;
  else if (/הזמנתך|שולחן|מסעדה|tabit|ontopo/i.test(s)) title = `🍽️ ${firstLine}`;
  else if (/כרטיס|הופעה|סרט|סטנדאפ|פלאנט|מובילנד/.test(s)) title = `🎟️ ${firstLine}`;
  return { title: title.slice(0, 80), date: dates[0], startTime, endTime, location, notes: s.slice(0, 240) };
}

async function compressScheduleImageForEdge(app, file) {
  try {
    if (app?._v70LazyVouchersApi?.compressVoucherImage) {
      const res = await app._v70LazyVouchersApi.compressVoucherImage(file, { hdMode: false, batchMode: true, scanOnly: true });
      const dataUrl = res?.scanDataUrl || res?.dataUrl || '';
      if (dataUrl.startsWith('data:image/')) {
        const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
        if (m) return { mimeType: m[1] || 'image/jpeg', base64Data: m[2] };
      }
    }
  } catch {}
  const objUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.decoding = 'async';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('img_decode_error'));
      el.src = objUrl;
    });
    const maxDim = 1024;
    const natW = img.naturalWidth || img.width || 1;
    const natH = img.naturalHeight || img.height || 1;
    const sc = Math.min(1, maxDim / Math.max(natW, natH));
    const w = Math.max(1, Math.round(natW * sc));
    const h = Math.max(1, Math.round(natH * sc));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    try {
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
      const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
      return { mimeType: m?.[1] || 'image/jpeg', base64Data: m?.[2] || '' };
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    try { URL.revokeObjectURL(objUrl); } catch {}
  }
}

export function computeMutualFreeSummary(app, dateIso, bufferMin = 30) {
  try {
    const dow = parseIsoDow(dateIso);
    const getEff = (p) => CalendarEngine.getEffectiveDayShifts(app.workSchedules?.[p], dow, dateIso) || [];
    const busy = [];
    const addShifts = (arr) => {
      for (const sh of arr) {
        const s = toMin(sh.start), e = toMin(sh.end);
        if (s >= 0 && e > s) {
          const isWfh = /בית|wfh|home/i.test(String(sh.label || ''));
          const pad = isWfh ? 0 : Math.max(0, Number(bufferMin) || 0);
          busy.push([s, Math.min(23 * 60, e + pad)]);
        }
      }
    };
    addShifts(getEff('ronen'));
    addShifts(getEff('adi'));
    const evs = app.eventsList || Object.values(app.eventsMap || {});
    for (const ev of evs) {
      if (!ev || ev.allDay || !CalendarEngine.occursOnDate(ev, dateIso)) continue;
      const s = toMin(ev.startTime || '');
      const e = toMin(ev.endTime || '') || (s >= 0 ? s + 60 : -1);
      if (s >= 0 && e > s) busy.push([s, e]);
    }
    const WIN_S = 8 * 60, WIN_E = 22 * 60 + 30;
    busy.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const [s, e] of busy) {
      const cs = Math.max(WIN_S, s), ce = Math.min(WIN_E, e);
      if (ce <= cs) continue;
      if (!merged.length || cs > merged[merged.length - 1][1]) merged.push([cs, ce]);
      else merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], ce);
    }
    const free = [];
    let cur = WIN_S;
    for (const [s, e] of merged) {
      if (s - cur >= 45) free.push([cur, s]);
      cur = Math.max(cur, e);
    }
    if (WIN_E - cur >= 45) free.push([cur, WIN_E]);
    const totalMin = free.reduce((acc, [s, e]) => acc + (e - s), 0);
    const eveningSlot = free.find(([s, e]) => e >= 17 * 60 && (e - Math.max(s, 16 * 60)) >= 60) || free[free.length - 1] || null;
    return {
      totalMin,
      hoursLabel: totalMin >= 60 ? `${Math.round(totalMin / 30) / 2}ש׳` : '',
      firstFreeFrom: eveningSlot ? fromMin(eveningSlot[0]) : '',
      slots: free.map(([s, e]) => ({ start: fromMin(s), end: fromMin(e) }))
    };
  } catch {
    return { totalMin: 0, hoursLabel: '', firstFreeFrom: '', slots: [] };
  }
}

export function applyV74CalendarTurbo(app) {
  if (!app || app._v74Installed) return;
  app._v74Installed = true;
  const Proto = Object.getPrototypeOf(app);

  if (typeof document !== 'undefined' && V74_FEATURES.twinRailsAndDayCards) {
    document.documentElement.classList.add('v74-twin-rails');
  }

  // Single authoritative visualViewport + iOS White-Gap Eliminator (replaces legacy v68 listener cleanly)
  if (typeof window !== 'undefined' && V74_FEATURES.iosViewportRecovery && !window._v74IosFixBound) {
    window._v74IosFixBound = true;
    const root = document.documentElement;
    let recoverTimers = [];

    const isInputFocused = () => {
      const ae = document.activeElement;
      return Boolean(ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable));
    };

    const snapViewportBack = (forceUnlock = false) => {
      try {
        if (forceUnlock && !app.sheet && !app.peekActive && !document.getElementById('v72-batch-vouchers-modal') && !document.getElementById('v73-batch-receipts-modal')) {
          const savedY = app._v74OverlayScrollY ?? app._scrollLockY ?? 0;
          document.body.classList.remove('modal-open');
          document.body.style.top = '';
          app._isBodyLocked = false;
          app._v74OverlayScrollY = null;
          window.scrollTo(0, Math.max(0, savedY));
        }
        if (isInputFocused()) return;
        const vv = window.visualViewport;
        const kbdStillOpen = vv ? ((window.innerHeight - vv.height) > 120) : false;
        if (!kbdStillOpen) {
          root.classList.remove('is-kbd-open');
          root.style.removeProperty('--vv-height');
          root.style.removeProperty('--vv-top');
          root.style.removeProperty('--vv-kbd-offset');
          const offsetTop = vv ? Math.round(vv.offsetTop || 0) : 0;
          if (offsetTop > 0 || app._v74HadKbdOpen) {
            app._v74HadKbdOpen = false;
            const curY = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0);
            const nudgeY = curY > 0 ? curY - 1 : 1;
            window.scrollTo(0, nudgeY);
            requestAnimationFrame(() => window.scrollTo(0, curY));
          }
        }
      } catch {}
    };

    app.recoverIOSViewport = (forceUnlock = false) => {
      recoverTimers.forEach(t => clearTimeout(t));
      recoverTimers = [];
      snapViewportBack(forceUnlock);
      recoverTimers.push(setTimeout(() => snapViewportBack(forceUnlock), 80));
      recoverTimers.push(setTimeout(() => snapViewportBack(forceUnlock), 240));
      recoverTimers.push(setTimeout(() => snapViewportBack(forceUnlock), 440));
    };

    app.lockScrollForOverlay = () => {
      if (document.body.classList.contains('modal-open')) return;
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      app._v74OverlayScrollY = y;
      document.body.style.top = `-${y}px`;
      document.body.classList.add('modal-open');
    };

    const syncVVHardened = () => {
      try {
        const vv = window.visualViewport;
        if (!vv) return;
        const kbdOpen = (window.innerHeight - vv.height) > 120;
        if (kbdOpen) {
          app._v74HadKbdOpen = true;
          root.classList.add('is-kbd-open');
          const h = Math.round(vv.height);
          const t = Math.max(0, Math.round(vv.offsetTop || 0));
          const kbdOffset = Math.max(0, Math.round(window.innerHeight - h - t));
          root.style.setProperty('--vv-height', `${h}px`);
          root.style.setProperty('--vv-top', `${t}px`);
          root.style.setProperty('--vv-kbd-offset', `${kbdOffset}px`);
        } else {
          snapViewportBack(false);
        }
      } catch {}
    };

    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', syncVVHardened);
      window.visualViewport.addEventListener('scroll', syncVVHardened);
    }
    window.addEventListener('focusin', () => { setTimeout(syncVVHardened, 100); setTimeout(syncVVHardened, 280); });
    window.addEventListener('focusout', () => app.recoverIOSViewport(false));

    if (typeof Proto.syncBodyScrollLock === 'function') {
      const origLock = Proto.syncBodyScrollLock;
      Proto.syncBodyScrollLock = function (...args) {
        const wasLocked = Boolean(this._isBodyLocked);
        const res = origLock.apply(this, args);
        if (wasLocked && !this._isBodyLocked) {
          this.recoverIOSViewport(false);
        }
        return res;
      };
    }

    if (V74_FEATURES.smoothScrollThrottle) {
      let scrollTimer = null;
      window.addEventListener('scroll', () => {
        if (!root.classList.contains('is-scrolling')) root.classList.add('is-scrolling');
        clearTimeout(scrollTimer);
        scrollTimer = setTimeout(() => root.classList.remove('is-scrolling'), 160);
      }, { passive: true });
    }
  }

  const getEffShifts = (partnerId, dateIso) => {
    const sched = app.workSchedules?.[partnerId];
    const dow = parseIsoDow(dateIso);
    return CalendarEngine.getEffectiveDayShifts(sched, dow, dateIso) || [];
  };

  const getRoutineShifts = (partnerId, dateIso) => {
    const sched = app.workSchedules?.[partnerId] || {};
    const dow = parseIsoDow(dateIso);
    return CalendarEngine.getEffectiveDayShifts({ ...sched, overrides: {} }, dow, dateIso) || [];
  };

  app.buildV74ScheduleContext = () => {
    const today = todayLocalISO(0);
    const effectiveSchedule = {};
    const allEvs = app.eventsList || [];
    for (let i = 0; i < 7; i++) {
      const iso = isoDateOffset(today, i);
      effectiveSchedule[iso] = {
        ronenShifts: getEffShifts('ronen', iso).map(x => ({ start: x.start, end: x.end, label: x.label || '' })),
        adiShifts: getEffShifts('adi', iso).map(x => ({ start: x.start, end: x.end, label: x.label || '' })),
        events: allEvs.filter(e => e && CalendarEngine.occursOnDate(e, iso)).map(e => ({
          id: e.id, title: e.title, who: e.who || 'both', start: e.startTime || '', end: e.endTime || ''
        }))
      };
    }
    return {
      today,
      activeUser: app.user || 'ronen',
      nicknames: { ronen: ['מאמי שלי', 'אהובי'], adi: ['אהבה שלי', 'יפה שלי', 'אהובתי'] },
      effectiveSchedule
    };
  };

  app.executeV74ScheduleMutation = (parsed) => {
    if (!parsed) return false;
    const bufferMin = Number(localStorage.getItem(LS_CAL_BUFFER_MIN) ?? 30);
    const currentUser = app.user || 'ronen';

    if (parsed.kind === 'query') {
      if (parsed.queryType === 'free_slots') {
        const lines = [];
        const base = todayLocalISO(0);
        for (let i = 0; i < 7; i++) {
          const iso = isoDateOffset(base, i);
          const free = computeMutualFreeSummary(app, iso, bufferMin);
          if (free.totalMin >= 90) {
            const d = new Date(iso + 'T12:00:00');
            const dowName = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'][d.getDay()];
            lines.push(`יום ${dowName} (${d.getDate()}/${d.getMonth() + 1}): ${free.hoursLabel} מ-${free.firstFreeFrom}`);
          }
        }
        app.toast(lines.length ? `✨ פנויים ביחד: ${lines.slice(0, 4).join(' • ')}` : 'אין חלונות פנויים משותפים בשבוע הקרוב', 'indigo', null, 7500);
        return true;
      }
      if (parsed.queryType === 'partner_schedule') {
        const dt = parsed.dates?.[0] || todayLocalISO(0);
        const p = parsed.partner === 'both' ? (currentUser === 'ronen' ? 'adi' : 'ronen') : parsed.partner;
        const pName = p === 'adi' ? 'עדי' : 'רונן';
        const sh = getEffShifts(p, dt);
        const txt = sh.length
          ? `${p === 'adi' ? '🩷' : '🔵'} ${pName} (${dt.slice(5)}): ${sh.map(x => `${x.start}–${x.end}${x.label ? ` (${x.label})` : ''}`).join(', ')}`
          : `${p === 'adi' ? '🩷' : '🔵'} ${pName} בחופש בתאריך ${dt.slice(5)}`;
        app.toast(txt, 'indigo', null, 6000);
        return true;
      }
    }

    if (parsed.kind === 'event_mutate') {
      const needle = String(parsed.matchTitle || '').toLowerCase();
      const evList = app.eventsList || [];
      const target = evList.find(ev =>
        ev && (!parsed.date || ev.date === parsed.date) && String(ev.title || '').toLowerCase().includes(needle)
      ) || evList.find(ev => ev && String(ev.title || '').toLowerCase().includes(needle));
      if (!target) {
        app.toast(`לא נמצא אירוע תואם ל-"${parsed.matchTitle}"`, 'amber');
        return false;
      }
      const prev = { ...target };
      if (parsed.op === 'cancel') {
        if (typeof app.deleteEvent === 'function') app.deleteEvent(target.id);
        return true;
      }
      if (parsed.op === 'move' && parsed.newStart) {
        const dur = (toMin(target.endTime) > toMin(target.startTime)) ? (toMin(target.endTime) - toMin(target.startTime)) : 60;
        const updated = { ...target, startTime: parsed.newStart, endTime: fromMin(toMin(parsed.newStart) + dur) };
        if (typeof app.saveEvent === 'function') app.saveEvent(updated, 'הזיז/ה אירוע בקול');
        app.toast(`📅 "${target.title}" הוזז ל-${updated.startTime}–${updated.endTime}`, 'indigo', {
          label: '↩️ בטל',
          onClick: () => { if (typeof app.saveEvent === 'function') app.saveEvent(prev, 'ביטול הזזת אירוע'); }
        }, 7000);
        return true;
      }
    }

    if (parsed.kind === 'shift_mutation' && Array.isArray(parsed.actions)) {
      const undoStack = [];
      const summaryParts = [];
      let lastDate = todayLocalISO(0);

      for (const act of parsed.actions) {
        if (act.op === 'create_event') {
          const evId = `ev_v74_${Date.now().toString(36)}`;
          const newEv = {
            id: evId, title: act.title, date: act.date || lastDate, endDate: act.date || lastDate,
            allDay: false, startTime: act.start || '18:00', endTime: act.end || '19:00',
            who: act.partner || currentUser, category: 'other'
          };
          if (typeof app.saveEvent === 'function') app.saveEvent(newEv, 'הוסיף/ה אירוע (לוח חכם)');
          undoStack.push(() => { if (typeof app.deleteEvent === 'function') app.deleteEvent(evId); });
          summaryParts.push(`+ אירוע "${newEv.title}" (${newEv.startTime})`);
          continue;
        }

        const targets = act.partner === 'both' ? ['ronen', 'adi'] : [act.partner || currentUser];
        const dates = Array.isArray(act.dates) && act.dates.length ? act.dates : [todayLocalISO(0)];
        lastDate = dates[0];

        for (const p of targets) {
          const prevSched = JSON.parse(JSON.stringify(app.workSchedules?.[p] || { enabled: true, days: {}, overrides: {} }));
          const nextSched = JSON.parse(JSON.stringify(prevSched));
          if (!nextSched.overrides || typeof nextSched.overrides !== 'object') nextSched.overrides = {};
          let mutated = false;

          for (const dt of dates) {
            const cur = getEffShifts(p, dt).map(x => ({ ...x }));
            const beforeStr = cur.length ? cur.map(x => `${x.start}–${x.end}`).join(', ') : 'חופש';
            let next = cur;

            if (act.op === 'reset_routine') {
              delete nextSched.overrides[dt];
              mutated = true;
              const rt = getRoutineShifts(p, dt);
              summaryParts.push(`${p === 'adi' ? '🩷' : '🔵'} ${p === 'adi' ? 'עדי' : 'רונן'} (${dt.slice(5)}): חזר לשגרה (${rt.length ? rt.map(x => `${x.start}–${x.end}`).join(',') : 'חופש'})`);
              continue;
            } else if (act.op === 'set_off') {
              next = [];
            } else if (act.op === 'set_end') {
              const tMin = toMin(act.time);
              if (tMin >= 0) {
                if (!next.length) {
                  next = [{ start: '08:00', end: act.time, label: '' }];
                } else {
                  const idx = next.findIndex(x => toMin(x.start) < tMin);
                  if (idx === -1) {
                    next = [];
                  } else {
                    const keep = [];
                    for (const sh of next) {
                      const s = toMin(sh.start), e = toMin(sh.end);
                      if (s >= tMin) continue;
                      keep.push({ ...sh, end: e > tMin || sh === next[next.length - 1] ? act.time : sh.end });
                    }
                    if (keep.length) keep[keep.length - 1].end = act.time;
                    next = keep;
                  }
                }
              }
            } else if (act.op === 'set_start') {
              const tMin = toMin(act.time);
              if (tMin >= 0) {
                if (!next.length) {
                  next = [{ start: act.time, end: fromMin(Math.min(23 * 60, tMin + 8 * 60)), label: '' }];
                } else {
                  const e0 = toMin(next[0].end);
                  if (tMin >= e0) next.push({ start: act.time, end: fromMin(Math.min(23 * 60, tMin + 4 * 60)), label: '' });
                  else next[0].start = act.time;
                }
              }
            } else if (act.op === 'adjust_end') {
              if (!next.length) {
                app.toast('אין משמרת מוגדרת ביום זה לעדכון שעות', 'amber');
                continue;
              }
              const last = next[next.length - 1];
              const s = toMin(last.start), e = toMin(last.end);
              const newE = Math.max(s + 30, Math.min(23 * 60, e + (Number(act.deltaMin) || 0)));
              last.end = fromMin(newE);
            } else if (act.op === 'carve_gap') {
              const g1 = toMin(act.start), g2 = toMin(act.end);
              next = subtractShiftInterval(next, g1, g2);
              if (act.eventTitle && typeof app.saveEvent === 'function') {
                const evId = `ev_gap_${Date.now().toString(36)}`;
                app.saveEvent({
                  id: evId, title: act.eventTitle, date: dt, endDate: dt, allDay: false,
                  startTime: act.start, endTime: act.end, who: p, category: 'other'
                }, 'פיצול משמרת + אירוע');
                undoStack.push(() => { if (typeof app.deleteEvent === 'function') app.deleteEvent(evId); });
              }
            } else if (act.op === 'set_label') {
              if (!next.length) next = [{ start: '08:00', end: '17:00', label: act.label || 'מהבית' }];
              else next = next.map(x => ({ ...x, label: act.label || 'מהבית' }));
            }

            nextSched.overrides[dt] = next;
            mutated = true;
            const afterStr = next.length ? next.map(x => `${x.start}–${x.end}${x.label ? ` (${x.label})` : ''}`).join(', ') : 'חופש';
            summaryParts.push(`${p === 'adi' ? '🩷' : '🔵'} ${p === 'adi' ? 'עדי' : 'רונן'} (${dt.slice(5)}): ${beforeStr} ← ${afterStr}`);
          }

          if (mutated && typeof app.saveWorkSchedule === 'function') {
            app.saveWorkSchedule(p, nextSched);
            undoStack.push(() => { if (typeof app.saveWorkSchedule === 'function') app.saveWorkSchedule(p, prevSched); });
          }
        }
      }

      if (!summaryParts.length) return false;
      const free = computeMutualFreeSummary(app, lastDate, bufferMin);
      const freeHint = free.firstFreeFrom ? ` • ✨ פנויים מ-${free.firstFreeFrom}` : '';
      app.toast(`${summaryParts.join(' | ')}${freeHint}`, 'emerald', {
        label: '↩️ בטל',
        onClick: () => { undoStack.reverse().forEach(fn => { try { fn(); } catch {} }); app.toast('השינוי בוטל', 'dark'); }
      }, 7500);
      if (typeof app.renderMainPreservingFocus === 'function') app.renderMainPreservingFocus();
      return true;
    }
    return false;
  };

  app.handleV74CalendarInput = async (rawText = '') => {
    const text = String(rawText || '').trim();
    if (!text) return false;
    const localParsed = parseLocalScheduleMutation(text, {
      today: todayLocalISO(0),
      activeUser: app.user || 'ronen',
      getEffectiveShifts: getEffShifts
    });
    if (localParsed) return app.executeV74ScheduleMutation(localParsed);

    const edge = typeof app.getEdgeGateway === 'function' ? app.getEdgeGateway() : null;
    if (edge?.url && edge?.token) {
      try {
        const ctx = app.buildV74ScheduleContext();
        const sys = 'You are Pulse Duo Calendar 3.0 parser. Given 7-day effectiveSchedule and Hebrew user text, return strict JSON: {"kind":"shift_mutation"|"event_mutate"|"query"|"create_event","actions":[{"op":"set_end"|"set_start"|"adjust_end"|"carve_gap"|"set_off"|"set_label"|"reset_routine"|"create_event","partner":"ronen"|"adi"|"both","dates":["YYYY-MM-DD"],"time":"HH:MM","start":"HH:MM","end":"HH:MM","deltaMin":0,"label":"","title":"","eventTitle":""}]}';
        const res = await fetch(`${edge.url}/ai/parallel-text`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${edge.token}` },
          body: JSON.stringify({ systemPrompt: sys, userPrompt: JSON.stringify({ ctx, text }), raceFirst: true, maxTokens: 450 })
        });
        if (res.ok) {
          const data = await res.json();
          const parsed = data?.first?.parsed;
          if (parsed && (parsed.kind === 'shift_mutation' || parsed.kind === 'event_mutate' || parsed.kind === 'query')) {
            return app.executeV74ScheduleMutation(parsed);
          }
        }
      } catch {}
    }
    return false;
  };

  if (V74_FEATURES.scheduleAwareVoiceAndText && typeof Proto.handleTileVoiceResult === 'function') {
    const origHandleTileVoice = Proto.handleTileVoiceResult;
    Proto.handleTileVoiceResult = async function (mode, rawText, meta = {}) {
      if (mode === 'tile-cal') {
        const handled = await this.handleV74CalendarInput(rawText);
        if (handled) return;
      }
      return origHandleTileVoice.call(this, mode, rawText, meta);
    };
  }
  if (V74_FEATURES.scheduleAwareVoiceAndText && typeof Proto.submitOmniInput === 'function') {
    const origSubmitOmni = Proto.submitOmniInput;
    Proto.submitOmniInput = async function (text, mode = 'auto', ...rest) {
      if (mode === 'tile-cal' || mode === 'calendar' || this.tab === 'calendar') {
        const handled = await this.handleV74CalendarInput(text);
        if (handled) return;
      }
      return origSubmitOmni.apply(this, [text, mode, ...rest]);
    };
  }

  const enhanceCalendarGridHtml = (html) => {
    if (!html || typeof html !== 'string') return html;
    let out = html;
    if (V74_FEATURES.eveningAnchor20 && !out.includes('v74-anchor-20')) {
      out = out.replace(
        '<div class="cal-anchor-axis">',
        '<div class="cal-anchor-line v74-anchor-20" style="top:80%"></div><div class="cal-anchor-axis"><span class="cal-anchor-lbl mono v74-anchor-20-lbl" style="top:80%">20</span>'
      );
    }
    if (V74_FEATURES.liveNowTimeBadge && !out.includes('v74-now-badge')) {
      const now = new Date();
      const nowStr = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
      out = out.replace(
        /(<div class="cal-now-line"[^>]*>)/,
        `$1<span class="v74-now-badge mono">${nowStr}</span>`
      );
    }
    return out;
  };

  if (typeof Proto.buildHubCalendarTile === 'function') {
    const origHubCal = Proto.buildHubCalendarTile;
    Proto.buildHubCalendarTile = function (...args) {
      return enhanceCalendarGridHtml(origHubCal.apply(this, args));
    };
  }

  const wrapCalendarView = () => {
    if (typeof Proto.buildCalendarView !== 'function' || Proto.buildCalendarView._v74Wrapped) return;
    const origCalView = Proto.buildCalendarView;
    const wrapped = function (...args) {
      let html = enhanceCalendarGridHtml(origCalView.apply(this, args));
      const selDate = this.calSelectedDate || todayLocalISO(0);
      const quickBar = V74_FEATURES.scheduleAwareVoiceAndText ? `
        <div class="v74-quick-cal-bar">
          <input type="text" id="v74-cal-quick-input" class="v74-quick-input" placeholder="למשל: מסיים ב-13 היום / מחר מהבית / חופש..." autocomplete="off" enterkeyhint="send" />
          <button type="button" class="v74-quick-send" data-act="v74-cal-quick-send" title="עדכן לו״ז">⚡</button>
          ${V74_FEATURES.pasteAndScanSchedule ? `<button type="button" class="v74-quick-tool" data-act="v74-paste-msg" title="הדבק הודעת וואטסאפ/SMS">📋</button><button type="button" class="v74-quick-tool" data-act="v74-scan-sched" title="סרוק סידור עבודה / כרטיס מצילום">📷</button>` : ''}
        </div>` : '';
      const presetsBar = V74_FEATURES.quickShiftPresets ? `
        <div class="v74-presets-strip no-scroll" data-date="${escHtml(selDate)}">
          <button type="button" class="v74-preset-chip" data-act="v74-preset" data-op="wfh" data-date="${escHtml(selDate)}">🏠 מהבית</button>
          <button type="button" class="v74-preset-chip" data-act="v74-preset" data-op="early2" data-date="${escHtml(selDate)}">✂️ -2ש׳</button>
          <button type="button" class="v74-preset-chip" data-act="v74-preset" data-op="late1" data-date="${escHtml(selDate)}">⏰ +1ש׳</button>
          <button type="button" class="v74-preset-chip" data-act="v74-preset" data-op="off" data-date="${escHtml(selDate)}">🏖️ חופש</button>
          <button type="button" class="v74-preset-chip" data-act="v74-preset" data-op="routine" data-date="${escHtml(selDate)}">↺ שגרה</button>
        </div>` : '';
      return `${quickBar}${presetsBar}${html}`;
    };
    wrapped._v74Wrapped = true;
    Proto.buildCalendarView = wrapped;
  };
  wrapCalendarView();

  if (typeof app.ensureLazyDayStudioLoaded === 'function') {
    const origEnsureDay = app.ensureLazyDayStudioLoaded;
    app.ensureLazyDayStudioLoaded = async (...args) => {
      const ok = await origEnsureDay(...args);
      wrapCalendarView();
      return ok;
    };
  }

  document.addEventListener('click', async (e) => {
    const btn = e.target?.closest?.('[data-act^="v74-"]');
    if (!btn) return;
    const act = btn.getAttribute('data-act');

    if (act === 'v74-cal-quick-send') {
      const inp = document.getElementById('v74-cal-quick-input');
      const val = inp?.value?.trim() || '';
      if (!val) return;
      inp.value = '';
      try { inp.blur(); } catch {}
      app.recoverIOSViewport?.(false);
      const ok = await app.handleV74CalendarInput(val);
      if (!ok && typeof app.handleTileVoiceResult === 'function') {
        app.handleTileVoiceResult('tile-cal', val);
      }
      return;
    }

    if (act === 'v74-preset') {
      const op = btn.getAttribute('data-op');
      const dt = btn.getAttribute('data-date') || app.calSelectedDate || todayLocalISO(0);
      const p = app.user || 'ronen';
      const map = {
        wfh: { kind: 'shift_mutation', actions: [{ op: 'set_label', partner: p, dates: [dt], label: 'מהבית' }] },
        early2: { kind: 'shift_mutation', actions: [{ op: 'adjust_end', partner: p, dates: [dt], deltaMin: -120 }] },
        late1: { kind: 'shift_mutation', actions: [{ op: 'adjust_end', partner: p, dates: [dt], deltaMin: 60 }] },
        off: { kind: 'shift_mutation', actions: [{ op: 'set_off', partner: p, dates: [dt] }] },
        routine: { kind: 'shift_mutation', actions: [{ op: 'reset_routine', partner: p, dates: [dt] }] }
      };
      if (map[op]) app.executeV74ScheduleMutation(map[op]);
      return;
    }

    if (act === 'v74-paste-msg') {
      let pasted = '';
      try { pasted = await navigator.clipboard.readText(); } catch {}
      if (!pasted) pasted = window.prompt('הדבק כאן הודעת וואטסאפ / SMS של תור או הזמנה:') || '';
      if (!pasted.trim()) return;
      const ev = parsePastedCalendarMessage(pasted, todayLocalISO(0));
      if (ev && typeof app.saveEvent === 'function') {
        const id = `ev_paste_${Date.now().toString(36)}`;
        app.saveEvent({ id, ...ev, endDate: ev.date, allDay: false, who: 'both', category: 'other' }, 'ייבוא מהודעה ללוח');
        app.toast(`📋 נוסף ללוח: ${ev.title} (${ev.date.slice(5)} ${ev.startTime})`, 'emerald', {
          label: '↩️ בטל',
          onClick: () => { if (typeof app.deleteEvent === 'function') app.deleteEvent(id); }
        }, 7000);
      }
      return;
    }

    if (act === 'v74-scan-sched') {
      const edge = typeof app.getEdgeGateway === 'function' ? app.getEdgeGateway() : null;
      if (!edge?.url || !edge?.token) {
        app.toast('חבר תחילה את שער ה-Cloudflare Edge ב-⚙️ מתקדם כדי לסרוק סידור עבודה', 'amber');
        return;
      }
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return;
        app.toast('📷 דוחס וסורק סידור עבודה / הזמנה דרך ה-Edge...', 'indigo');
        try {
          const { mimeType, base64Data } = await compressScheduleImageForEdge(app, file);
          if (!base64Data) throw new Error('שגיאת דחיסת תמונה');
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 22000);
          let res;
          try {
            res = await fetch(`${edge.url}/ai/parallel-vision`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${edge.token}` },
              body: JSON.stringify({ mode: 'schedule_vision', mimeType, base64Data, budgetMs: 18000, maxTokens: 1200 }),
              signal: ctrl.signal
            });
          } finally {
            clearTimeout(timer);
          }
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = await res.json();
          const parsed = data?.schedule || data?.gemini?.parsed || data?.groq?.parsed;
          const shifts = Array.isArray(parsed?.shifts) ? parsed.shifts : [];
          const events = Array.isArray(parsed?.events) ? parsed.events : [];
          let count = 0;
          if (shifts.length) {
            const p = app.user || 'ronen';
            const nextSched = JSON.parse(JSON.stringify(app.workSchedules?.[p] || { enabled: true, days: {}, overrides: {} }));
            if (!nextSched.overrides) nextSched.overrides = {};
            for (const sh of shifts) {
              if (sh.date && sh.start && sh.end) {
                nextSched.overrides[sh.date] = [{ start: sh.start, end: sh.end, label: sh.label || '' }];
                count++;
              }
            }
            if (count && typeof app.saveWorkSchedule === 'function') app.saveWorkSchedule(p, nextSched);
          }
          for (const ev of events) {
            if (ev.title && ev.date && typeof app.saveEvent === 'function') {
              app.saveEvent({
                id: `ev_scan_${Date.now().toString(36)}_${count}`,
                title: ev.title, date: ev.date, endDate: ev.date, allDay: false,
                startTime: ev.startTime || '19:00', endTime: ev.endTime || '20:00',
                who: 'both', category: 'other', location: ev.location || ''
              }, 'סריקת לוז מצילום');
              count++;
            }
          }
          app.toast(count ? `✅ זוהו ונשמרו ${count} רשומות ללוח השנה` : 'לא זוהו משמרות או אירועים בתמונה', count ? 'emerald' : 'amber');
        } catch (err) {
          app.toast(`שגיאת סריקת לו״ז: ${err?.message || err}`, 'rose');
        }
      };
      input.click();
      return;
    }

    if (act === 'v74-copy-ical') {
      const edge = typeof app.getEdgeGateway === 'function' ? app.getEdgeGateway() : null;
      if (!edge?.url || !edge?.token) {
        app.toast('הגדר תחילה כתובת וטוקן Edge ב-⚙️ מתקדם', 'amber');
        return;
      }
      const icalUrl = `${edge.url}/calendar.ics?token=${encodeURIComponent(edge.token)}`;
      if (typeof app.copyText === 'function') app.copyText(icalUrl);
      else try { await navigator.clipboard.writeText(icalUrl); } catch {}
      app.toast('📅 קישור מנוי ליומן האייפון הועתק! (הגדרות ← לוח שנה ← חשבונות ← הוסף לוח שנה במנוי)', 'indigo', null, 6500);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target?.id === 'v74-cal-quick-input') {
      e.preventDefault();
      document.querySelector('[data-act="v74-cal-quick-send"]')?.click();
    }
  });

  app.runV74SmokeAudit = () => {
    const tests = [];
    const check = (name, cond) => tests.push({ name, pass: Boolean(cond) });
    const ctx = { today: '2026-12-06', activeUser: 'ronen', getEffectiveShifts: () => [{ start: '08:00', end: '17:00' }] };
    check('V74_FEATURES & twin-rails class', document.documentElement.classList.contains('v74-twin-rails'));
    check('Single visualViewport owner (no v68 duplicate)', Boolean(window._v68VVBound && window._v74IosFixBound));
    check('parseHebTimeToken 13:00', parseHebTimeToken('13:00', 480, true) === '13:00');
    check('parseHebTimeToken 1 -> 13:00', parseHebTimeToken('1', 480, true) === '13:00');
    check('parseHebTimeToken 2 וחצי -> 14:30', parseHebTimeToken('2 וחצי', 480, true) === '14:30');
    check('subtractShiftInterval carve gap', subtractShiftInterval([{ start: '08:00', end: '17:00' }], 660, 780).length === 2);
    check('detectSchedulePartner אהבה שלי -> adi', detectSchedulePartner('אהבה שלי מסיימת ב-14', 'ronen') === 'adi');
    check('detectSchedulePartner מאמי שלי -> ronen', detectSchedulePartner('מאמי שלי מסיים ב-13', 'adi') === 'ronen');
    const p1 = parseLocalScheduleMutation('אני מסיים ב-13:00 היום', ctx);
    check('parse: מסיים ב-13:00 היום', p1?.actions?.[0]?.op === 'set_end' && p1.actions[0].time === '13:00');
    const p1b = parseLocalScheduleMutation('ביום ראשון אני מסיים ב-13:00', ctx);
    check('parse: ביום ראשון אני מסיים ב-13:00', p1b?.actions?.[0]?.op === 'set_end' && p1b.actions[0].time === '13:00');
    const p1c = parseLocalScheduleMutation('מחר בבוקר אני מסיים ב-13', ctx);
    check('parse: מחר בבוקר אני מסיים ב-13', p1c?.actions?.[0]?.op === 'set_end' && p1c.actions[0].time === '13:00' && p1c.actions[0].dates[0] === '2026-12-07');
    const p1d = parseLocalScheduleMutation('ביום שלישי אני מתחיל ב-10:00', ctx);
    check('parse: ביום שלישי אני מתחיל ב-10:00', p1d?.actions?.[0]?.op === 'set_start' && p1d.actions[0].time === '10:00');
    const p2 = parseLocalScheduleMutation('הסרט נגמר ב-23:00', ctx);
    check('guard: הסרט נגמר ב-23:00 NOT shift_mutation', p2 === null);
    const p3 = parseLocalScheduleMutation('היום אני מסיים ב-13 ולוקח את האוטו למוסך ב-14', ctx);
    check('compound: shift + event', p3?.actions?.length === 2 && p3.actions[0].op === 'set_end' && p3.actions[1].op === 'create_event');
    const p4 = parseLocalScheduleMutation('משני עד רביעי אני מהבית', ctx);
    check('multi-day range: 3 days WFH', p4?.actions?.[0]?.op === 'set_label' && p4.actions[0].dates.length === 3);
    const p5 = parseLocalScheduleMutation('אני בחופש מחר', ctx);
    check('day off: set_off tomorrow', p5?.actions?.[0]?.op === 'set_off' && p5.actions[0].dates[0] === '2026-12-07');
    const p6 = parseLocalScheduleMutation('יוצא לרופא שיניים בין 11 ל-13', ctx);
    check('carve_gap + eventTitle', p6?.actions?.[0]?.op === 'carve_gap' && p6.actions[0].start === '11:00' && p6.actions[0].end === '13:00');
    const p7 = parseLocalScheduleMutation('מתי שנינו פנויים השבוע?', ctx);
    check('query: free_slots', p7?.kind === 'query' && p7.queryType === 'free_slots');
    const p8 = parsePastedCalendarMessage('תזכורת לתור לרופא עיניים ב-12/12 בשעה 10:30\nכתובת: הרצל 15 חיפה', '2026-12-06');
    check('paste SMS parser', p8?.startTime === '10:30' && p8.date === '2026-12-12');
    check('buildV74ScheduleContext 7 days', Object.keys(app.buildV74ScheduleContext().effectiveSchedule).length === 7);
    const passed = tests.filter(t => t.pass).length;
    console.table(tests);
    return { version: V74_VERSION, passed, total: tests.length, ok: passed === tests.length, tests };
  };
}
