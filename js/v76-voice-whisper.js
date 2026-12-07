// Pulse Duo v7.7.1 — Server-Side Voice Engine (Groq Whisper + Gemini Audio + iOS VAD)
//                  + Opt-In Urgent Calendar Push Reminders + Permanent Web Push Stability Hardening
import {
  CATEGORIES, PRIORITIES, TRIP_CATEGORIES, TRIP_CURRENCIES, USERS, HEB_DOW_FULL,
  todayISO, getTripDefaultCurrency, classifyMerchantCategory, normTask
} from './constants.js';
import { FeedbackEngine } from './engines.js';
import { NLPEngine } from './nlp-ai.js';
import { safeNormCalendarEvent } from './v65-hardening.js?v=7.5.1';

export const V76_VERSION = '7.7.1';

const LS_VOICE_ENGINE = 'ra_v76_voice_engine'; // 'groq' | 'gemini' | 'safari'
const LS_VOICE_STATS = 'ra_v76_voice_stats';
const LS_CAL_REMINDERS = 'ra_v761_push_reminders';
const LS_PUSH_ACTIVE = 'ra_v75_push_active';
const LS_PUSH_DESIRED = 'ra_v75_push_desired';
const LS_PUSH_LAST_SYNC = 'ra_v77_push_last_sync';

const VAD_WAIT_SPEECH_MS = 5500;
const VAD_SILENCE_STOP_MS = 1350;
const VAD_MAX_RECORD_MS = 15000;
const VAD_POLL_MS = 60;
const UPLOAD_TIMEOUT_MS = 14000;

const DEFAULT_PRIORITY = PRIORITIES?.medium ? 'medium' : (PRIORITIES?.normal ? 'normal' : 'medium');
const STANDARD_LEADS = new Set([0, 15, 30, 60, 120, 1440]);

// Fallback shift hint (used ONLY if v77 module is somehow not loaded yet)
const SHIFT_OR_MUTATION_HINT_RE = /(?:מסיים|מסיימת|מסיימים|מסיימות|חותך|חותכת|חותכים|מתחיל|מתחילה|מתחילים|מתחילות|נכנס(?:ת|ים)?\s*לעבודה|בחופש|יום\s*חופש|חופשה|יום\s*מחלה|לא\s*עובד(?:ת|ים)?|מהבית|עבודה\s*מהבית|מילואים|משמרת|שגרה|עובד(?:ת|ים|ות)?\s*(?:עד|רגיל)|נשאר(?:ת|ים)?\s*עד|מאריך|מקצר|פיצול|ת?בטל|מחק|תמחק|הורד|ת?דחה|הזז|תזיז|שנה\s+את|מתי\s+(?:שנינו\s+)?פנוי|זמן\s*פנוי|\?$)/;

// =========================================================================
// Opt-In Urgent Calendar Reminder Parser (STRICTLY Opt-In — Negation & 12h Safe)
// =========================================================================
const URGENT_NEGATION_RE = /(?:^|[\s,.:;!?-])(?:לא\s*דחו(?:ף|פה)|אינו\s*דחוף|בלי\s*(?:תזכורת|התראה)|ללא\s*(?:תזכורת|התראה)|אל\s*תזכיר(?:י)?|בלי\s*להזכיר)(?=$|[\s,.:;!?-])/i;
const URGENT_REMIND_TRIGGER_RE = /(?:^|[\s,.:;!?-])(דחו(?:ף|פה)|חשוב\s*מאוד|סופר\s*חשוב|קריטי(?:ת)?|תזכיר(?:י)?(?:\s*(?:לי|לנו))?|להזכיר(?:\s*(?:לי|לנו))?|תזכורת|עם\s*תזכורת|עם\s*התראה|תקפיץ(?:\s*(?:לי|לנו))?(?:\s*התראה)?|הקפץ\s*התראה|אל\s*תשכח(?:י)?|שלא\s*(?:אשכח|נשכח))(?=$|[\s,.:;!?-])/i;

function pad2(n) { return String(Math.max(0, Math.floor(Number(n) || 0))).padStart(2, '0'); }

function localNowHHMM(baseDate = new Date()) {
  return `${pad2(baseDate.getHours())}:${pad2(baseDate.getMinutes())}`;
}

function localISOFromDate(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function urlBase64ToUint8Array(base64String = '') {
  const clean = String(base64String || '').trim().replace(/-/g, '+').replace(/_/g, '/');
  const pad = '='.repeat((4 - (clean.length % 4)) % 4);
  const raw = atob(clean + pad);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function extractRelativeEventTime(rawText = '', nowDate = new Date()) {
  const s = String(rawText || '');
  let deltaMin = 0;
  const mMin = s.match(/בעוד\s+(\d{1,3})\s*דקות/);
  const mHr = s.match(/בעוד\s+(\d{1,2})\s*שעות/);
  if (mMin) deltaMin = Number(mMin[1]);
  else if (/בעוד\s+רבע\s*שעה/.test(s)) deltaMin = 15;
  else if (/בעוד\s+חצי\s*שעה/.test(s)) deltaMin = 30;
  else if (/בעוד\s+שעה\s+וחצי/.test(s)) deltaMin = 90;
  else if (/בעוד\s+שעתיים/.test(s)) deltaMin = 120;
  else if (/בעוד\s+שעה(?:\s|$|[,.!?])/.test(s)) deltaMin = 60;
  else if (mHr) deltaMin = Number(mHr[1]) * 60;

  if (!(deltaMin > 0 && deltaMin <= 1440)) return null;
  const startDt = new Date(nowDate.getTime() + deltaMin * 60000);
  const endDt = new Date(startDt.getTime() + 60 * 60000);
  return {
    date: localISOFromDate(startDt),
    endDate: localISOFromDate(endDt),
    startTime: localNowHHMM(startDt),
    endTime: localNowHHMM(endDt)
  };
}

export function extractUrgentCalReminder(rawText = '', eventStartTime = '') {
  const s = String(rawText || '').trim();
  if (!s || URGENT_NEGATION_RE.test(s) || !URGENT_REMIND_TRIGGER_RE.test(s)) {
    return { pushRemind: false, pushLeadMin: 60, pushAtTime: '' };
  }

  let pushLeadMin = 60; // User default: 1 hour before
  let pushAtTime = '';

  if (/(?:בזמן\s*האירוע|בדיוק\s*בזמן|באותה\s*שעה)/.test(s)) {
    pushLeadMin = 0;
  } else if (/(?:רבע\s*שעה\s*לפני|15\s*דקות\s*לפני)/.test(s)) {
    pushLeadMin = 15;
  } else if (/(?:חצי\s*שעה\s*לפני|30\s*דקות\s*לפני)/.test(s)) {
    pushLeadMin = 30;
  } else if (/(?:שעה\s*לפני|60\s*דקות\s*לפני)/.test(s)) {
    pushLeadMin = 60;
  } else if (/(?:שעתיים\s*לפני|120\s*דקות\s*לפני)/.test(s)) {
    pushLeadMin = 120;
  } else if (/(?:יום\s*לפני|24\s*שעות\s*לפני)/.test(s)) {
    pushLeadMin = 1440;
  } else {
    const mMin = s.match(/(\d{1,3})\s*דקות\s*לפני/);
    const mHr = s.match(/(\d{1,2})\s*שעות\s*לפני/);
    if (mMin) pushLeadMin = Math.max(0, Math.min(1440, Number(mMin[1])));
    else if (mHr) pushLeadMin = Math.max(0, Math.min(4320, Number(mHr[1]) * 60));
  }

  // Only treat "תזכיר לי ב-HH(:MM)" as a SEPARATE exact clock reminder when >=2 distinct time tokens exist
  const exactM = s.match(/(?:תזכיר(?:י)?(?:\s*(?:לי|לנו))?|תזכורת|התראה)\s*(?:ב-?|בשעה\s*)(\d{1,2})(?::(\d{2}))?(?:\s*(בבוקר|בצהריים|אחה״צ|אחה"צ|בערב|בלילה))?/);
  if (exactM) {
    const allTimeTokens = s.match(/(?:\b\d{1,2}:\d{2}\b|(?:ב-?|בשעה\s*)\d{1,2}(?!\s*(?:דקות|שעות|ימים|\/|\.)))/g) || [];
    const normEvStart = /^\d{1,2}:\d{2}$/.test(String(eventStartTime || '')) ? String(eventStartTime).padStart(5, '0') : '';
    if (allTimeTokens.length >= 2 && normEvStart) {
      let hh = Number(exactM[1]);
      const mm = exactM[2] !== undefined ? Number(exactM[2]) : 0;
      const period = exactM[3] || '';
      const evH = Number(normEvStart.slice(0, 2));
      if (hh >= 1 && hh <= 7) {
        if (/בצהריים|אחה״צ|אחה"צ|בערב|בלילה/.test(period)) hh += 12;
        else if (!/בבוקר/.test(period) && evH >= 13 && (hh + 12) <= evH) hh += 12;
      }
      if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
        const candidate = `${pad2(hh)}:${pad2(mm)}`;
        if (candidate !== normEvStart) {
          pushAtTime = candidate;
        }
      }
    }
  }

  return { pushRemind: true, pushLeadMin, pushAtTime };
}

export function stripUrgentFillerFromTitle(rawTitle = '') {
  let s = String(rawTitle || '').trim();
  if (!s) return s;
  const cleaned = s
    .replace(/(?:תזכיר(?:י)?(?:\s*(?:לי|לנו))?|תזכורת|התראה)\s*(?:ב-?|בשעה\s*)\d{1,2}(?::\d{2})?(?:\s*(?:בבוקר|בצהריים|אחה״צ|אחה"צ|בערב|בלילה))?/gi, ' ')
    .replace(/(?:(?:רבע|חצי)\s*שעה|שעה|שעתיים|יום|\d{1,3}\s*(?:דקות|שעות))\s*לפני/g, ' ')
    .replace(/(?:בזמן\s*האירוע|בדיוק\s*בזמן|באותה\s*שעה)/g, ' ')
    .replace(/בעוד\s+(?:(?:\d{1,3}\s*(?:דקות|שעות))|(?:רבע|חצי)\s*שעה|שעה\s+וחצי|שעתיים|שעה)/g, ' ')
    .replace(/(?:^|[\s,.:;!?-])(?:דחו(?:ף|פה)|חשוב\s*מאוד|סופר\s*חשוב|קריטי(?:ת)?|תזכיר(?:י)?(?:\s*(?:לי|לנו))?|להזכיר(?:\s*(?:לי|לנו))?|עם\s*תזכורת|תזכורת|עם\s*התראה|תקפיץ(?:\s*(?:לי|לנו))?(?:\s*התראה)?|הקפץ\s*התראה|אל\s*תשכח(?:י)?|שלא\s*(?:אשכח|נשכח))(?=$|[\s,.:;!?-])/gi, ' ')
    .replace(/^[\s,.:;!?-]+|[\s,.:;!?-]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return cleaned.length >= 2 ? cleaned : s;
}

export function computeReminderFireAtMs(dateIso = '', startTime = '', allDay = false, leadMin = 60, pushAtTime = '') {
  const dp = String(dateIso || '').split('-').map(Number);
  if (dp.length !== 3 || !dp[0]) return 0;
  const [y, m, d] = dp;
  const parseHHMM = (t, fbH, fbM) => {
    const p = String(t || '').match(/^(\d{1,2}):(\d{2})$/);
    return p ? [Number(p[1]), Number(p[2])] : [fbH, fbM];
  };
  if (pushAtTime && /^\d{1,2}:\d{2}$/.test(pushAtTime)) {
    const [hh, mm] = parseHHMM(pushAtTime, 8, 30);
    return new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
  }
  if (allDay || !startTime) {
    return new Date(y, m - 1, d, 8, 30, 0, 0).getTime();
  }
  const [hh, mm] = parseHHMM(startTime, 9, 0);
  const evMs = new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
  return evMs - (Math.max(0, Number(leadMin) || 0) * 60000);
}

function formatClockLocal(ms) {
  if (!ms || !Number.isFinite(ms)) return '';
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function whoRecipientBadge(who = 'both') {
  if (who === 'ronen') return '🔵 יקפוץ לרונן בלבד';
  if (who === 'adi') return '🩷 יקפוץ לעדי בלבד';
  return '🟣 יקפוץ לשניכם';
}

function whoShortName(who = 'both') {
  if (who === 'ronen') return 'רונן';
  if (who === 'adi') return 'עדי';
  return 'שניכם';
}

export function pickBestAudioMime() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return '';
  const candidates = [
    'audio/mp4',
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/aac'
  ];
  for (const m of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(m)) return m;
    } catch {}
  }
  return '';
}

export function cleanAudioMime(raw = '') {
  const base = String(raw || '').split(';')[0].trim().toLowerCase();
  if (!base || base === 'application/octet-stream') return 'audio/mp4';
  if (base === 'audio/x-m4a' || base === 'audio/m4a' || base === 'video/mp4') return 'audio/mp4';
  if (base === 'video/webm') return 'audio/webm';
  return base;
}

export function extForAudioMime(mime = 'audio/mp4') {
  const m = cleanAudioMime(mime);
  if (m.includes('webm')) return 'webm';
  if (m.includes('ogg')) return 'ogg';
  if (m.includes('wav')) return 'wav';
  return 'm4a';
}

export function getSavedVoiceEngine() {
  try {
    const v = String(localStorage.getItem(LS_VOICE_ENGINE) || '').toLowerCase();
    if (v === 'groq' || v === 'gemini' || v === 'safari') return v;
  } catch {}
  return 'groq';
}

function saveVoiceEngine(engine) {
  const v = (engine === 'gemini' || engine === 'safari') ? engine : 'groq';
  try { localStorage.setItem(LS_VOICE_ENGINE, v); } catch {}
  return v;
}

function loadVoiceStats() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_VOICE_STATS) || 'null');
    if (raw && typeof raw === 'object') return raw;
  } catch {}
  return { lastProvider: '', lastTotalMs: 0, lastSttMs: 0, lastBytes: 0, lastTranscript: '', count: 0 };
}

function recordVoiceStats(data = {}) {
  const prev = loadVoiceStats();
  const next = {
    lastProvider: String(data.sttProvider || prev.lastProvider || ''),
    lastTotalMs: Math.round(Number(data.totalMs) || 0),
    lastSttMs: Math.round(Number(data.sttMs) || 0),
    lastBytes: Math.round(Number(data.bytes) || 0),
    lastTranscript: String(data.transcript || '').slice(0, 80),
    count: (prev.count || 0) + 1
  };
  try { localStorage.setItem(LS_VOICE_STATS, JSON.stringify(next)); } catch {}
  return next;
}

function loadLocalRemindersMap() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_CAL_REMINDERS) || 'null');
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  } catch {}
  return {};
}

function saveLocalRemindersMap(map) {
  try { localStorage.setItem(LS_CAL_REMINDERS, JSON.stringify(map || {})); } catch {}
}

export function normalizeServerVoiceAction(parsed, rawText, tileMode, activeUser, defCurr, isTripTile) {
  if (!parsed || typeof parsed !== 'object') return null;
  const kind = ['expense', 'task', 'shopping', 'calendar', 'calendar_plan'].includes(parsed.kind) ? parsed.kind : null;
  if (!kind) return null;
  const validExpCats = isTripTile ? TRIP_CATEGORIES : CATEGORIES;

  const normOneExp = (rawE = {}) => {
    const rawAmt = Number(rawE.amount);
    const amount = Number.isFinite(rawAmt) && rawAmt > 0 ? Math.round((rawAmt + Number.EPSILON) * 100) / 100 : 0;
    const rawCurr = String(rawE.currency || '').toUpperCase();
    const curr = TRIP_CURRENCIES[rawCurr] ? rawCurr : defCurr;
    const paidBy = rawE.paidBy === 'adi' ? 'adi' : rawE.paidBy === 'ronen' ? 'ronen' : activeUser;
    const pmRaw = String(rawE.paymentMethod || 'personal');
    const paymentMethod = ['personal', 'joint_card', 'shared_pool', 'personal_cash'].includes(pmRaw) ? pmRaw : 'personal';
    const spRaw = String(rawE.splitType || 'equal');
    const splitType = ['equal', 'for_other', 'for_self', 'settlement', 'to_joint', 'joint_transfer'].includes(spRaw) ? spRaw : 'equal';
    const expCat = validExpCats[rawE.category] ? rawE.category : (classifyMerchantCategory(rawE.title || rawText, isTripTile ? 'trip' : 'home') || 'other');
    const cleanT = NLPEngine.stripPetNameResidual(String(rawE.title || '').trim());
    return {
      amount,
      currency: curr,
      title: cleanT || (splitType === 'settlement' ? 'העברת התחשבנות' : splitType === 'to_joint' ? 'כסף להעברה למשותף' : splitType === 'joint_transfer' ? 'הועבר לחשבון המשותף' : (validExpCats[expCat]?.label || 'הוצאה')),
      paidBy,
      paymentMethod: (splitType === 'to_joint' || splitType === 'joint_transfer') ? 'personal' : paymentMethod,
      splitType,
      isSettlement: splitType === 'settlement',
      isPoolHint: paymentMethod === 'shared_pool',
      isCashHint: paymentMethod === 'personal_cash',
      category: expCat
    };
  };

  const rawExpList = Array.isArray(parsed.expenses) && parsed.expenses.length ? parsed.expenses : (parsed.expense ? [parsed.expense] : []);
  const expenses = rawExpList.map(normOneExp).filter(e => e.amount > 0);

  const normOneTask = (rawT = {}) => ({
    title: NLPEngine.stripPetNameResidual(String(rawT.title || '').trim()) || String(rawT.title || '').trim(),
    dueDate: /^\d{4}-\d{2}-\d{2}$/.test(String(rawT.dueDate || '')) ? String(rawT.dueDate) : '',
    dueTime: /^\d{2}:\d{2}$/.test(String(rawT.dueTime || '')) ? String(rawT.dueTime) : '',
    assignee: USERS[rawT.assignee] ? rawT.assignee : 'both',
    category: isTripTile ? 'trip' : (CATEGORIES[rawT.category] ? rawT.category : 'home'),
    priority: PRIORITIES[rawT.priority] ? rawT.priority : DEFAULT_PRIORITY,
    estimatedBudget: Math.max(0, Math.round(Number(rawT.estimatedBudget) || 0))
  });
  const rawTaskList = Array.isArray(parsed.tasks) && parsed.tasks.length ? parsed.tasks : (parsed.task ? [parsed.task] : []);
  const tasks = rawTaskList.map(normOneTask).filter(t => t.title);

  const rawCalList = Array.isArray(parsed.calendarEvents) && parsed.calendarEvents.length ? parsed.calendarEvents : (parsed.calendarEvent ? [parsed.calendarEvent] : []);
  const relTime = extractRelativeEventTime(rawText, new Date());
  const negatedUrgent = URGENT_NEGATION_RE.test(String(rawText || ''));

  const calendarEvents = rawCalList
    .map(rawC => {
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
    })
    .filter(c => c.title);

  const shoppingItems = Array.isArray(parsed.shoppingItems)
    ? parsed.shoppingItems.map(x => String(x || '').trim()).filter(Boolean)
    : [];

  return { kind, expenses, tasks, calendarEvents, shoppingItems };
}

function injectV76Styles() {
  if (typeof document === 'undefined' || document.getElementById('v76-voice-css')) return;
  const st = document.createElement('style');
  st.id = 'v76-voice-css';
  st.textContent = `
    .v76-voice-card {
      padding: 11px 12px; border-radius: 15px;
      border: 1.5px solid rgba(139, 92, 246, 0.34);
      background: linear-gradient(145deg, rgba(124, 58, 237, 0.08), rgba(14, 165, 233, 0.06));
      display: flex; flex-direction: column; gap: 8px; margin-bottom: 8px;
    }
    .v76-voice-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
    .v76-voice-title { font-size: 12.5px; font-weight: 900; color: var(--text-1); }
    .v76-voice-sub { font-size: 10.5px; color: var(--text-2); margin-top: 2px; line-height: 1.3; }
    .v76-voice-stat {
      flex-shrink: 0; font-size: 10px; font-weight: 900; padding: 2px 7px;
      border-radius: 999px; background: var(--bg-elev); border: 1px solid var(--border);
      color: var(--indigo); direction: ltr;
    }
    .v76-voice-seg { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px; }
    .v76-voice-opt {
      min-height: 36px; padding: 6px 4px; border-radius: 10px;
      border: 1.5px solid var(--border); background: var(--bg-card); color: var(--text-2);
      font-size: 11px; font-weight: 900; display: flex; flex-direction: column;
      align-items: center; justify-content: center; gap: 1px; line-height: 1.15;
    }
    .v76-voice-opt span { font-size: 9.5px; font-weight: 700; opacity: 0.78; }
    .v76-voice-opt.is-active {
      background: linear-gradient(135deg, #4f46e5, #7c3aed); border-color: transparent;
      color: #ffffff; box-shadow: 0 3px 10px rgba(79, 70, 229, 0.28);
    }
    .v76-voice-opt:active { transform: scale(0.96); }
    .v76-vu-track {
      width: 100%; height: 5px; border-radius: 999px;
      background: rgba(148, 163, 184, 0.26); overflow: hidden; margin-top: 5px;
    }
    .v76-vu-fill {
      height: 100%; width: 8%; border-radius: 999px;
      background: linear-gradient(90deg, #10b981, #6366f1, #f43f5e);
      transition: width 70ms linear;
    }
    .v76-pill {
      position: fixed; top: calc(64px + env(safe-area-inset-top, 0px)); left: 50%;
      transform: translateX(-50%); z-index: 97; max-width: min(92vw, 420px);
      padding: 7px 12px; border-radius: 999px; background: rgba(15, 23, 42, 0.94);
      border: 1.5px solid rgba(129, 140, 248, 0.72); color: #ffffff;
      font-size: 11.5px; font-weight: 800; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.36);
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .v761-rem-box {
      padding: 9px 11px; border-radius: 12px;
      background: rgba(244, 63, 94, 0.08); border: 1.5px solid rgba(244, 63, 94, 0.30);
      display: flex; flex-direction: column; gap: 7px;
    }
    .v761-rem-box.is-hidden { display: none; }
    .v761-rem-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; cursor: pointer; }
    .v761-rem-lbl { display: inline-flex; align-items: center; gap: 7px; font-size: 12px; font-weight: 900; color: var(--text-1); }
    .v761-rem-lbl input[type="checkbox"] { width: 17px; height: 17px; accent-color: #e11d48; margin: 0; }
    .v761-rem-who {
      font-size: 10.5px; font-weight: 800; padding: 2px 7px; border-radius: 999px;
      background: var(--bg-card); border: 1px solid var(--border); color: var(--text-2); white-space: nowrap;
    }
    .v761-rem-opts { display: flex; align-items: center; gap: 6px; }
    .v761-rem-opts.hidden { display: none; }
    .v761-rem-opts select { flex: 1; min-width: 0; font-size: 15px !important; font-weight: 800; }
    @media (max-width: 767px), (hover: none) and (pointer: coarse) {
      .v761-rem-opts select { font-size: 16px !important; }
    }
  `;
  document.head.appendChild(st);
}

let _v76PillTimer = null;
function showTranscriptPill(text = '', ttlMs = 3400) {
  if (typeof document === 'undefined' || !text) return;
  if (_v76PillTimer) clearTimeout(_v76PillTimer);
  document.getElementById('v76-transcript-pill')?.remove();
  const el = document.createElement('div');
  el.id = 'v76-transcript-pill';
  el.className = 'v76-pill';
  el.textContent = text;
  el.addEventListener('click', () => el.remove());
  document.body.appendChild(el);
  _v76PillTimer = setTimeout(() => el.remove(), ttlMs);
}

export function applyV76VoiceWhisper(app) {
  if (!app || app._v76Installed) return;
  app._v76Installed = true;
  injectV76Styles();

  const Proto = Object.getPrototypeOf(app);
  const origToggleVoice = Proto.toggleVoiceRecognition;
  const origStopVoice = Proto.stopVoiceRecognition;
  let _voiceStarting = false;
  let _activeUploadCtrl = null;

  const getEdge = () => (typeof app.getEdgeGateway === 'function' ? app.getEdgeGateway() : null);

  // =========================================================================
  // Part 0 (v7.7.0): Permanent Web Push Stability Hardening
  //   1) Intercepts [data-act="hard-reset-cache"] on window capture phase so
  //      v65-hardening NEVER calls r.unregister() (which killed Apple APNs sub!)
  //   2) Tracks push desire & silently Auto-Resubscribes / Re-syncs on boot
  // =========================================================================
  if (typeof window !== 'undefined' && !window._v77PushStabilityBound) {
    window._v77PushStabilityBound = true;

    // Preserve explicit enable/disable intent across SW updates
    if (typeof app.enableWebPushOnDevice === 'function' && !app.enableWebPushOnDevice._v77Wrapped) {
      const origEn = app.enableWebPushOnDevice.bind(app);
      const wrappedEn = async (...args) => {
        const res = await origEn(...args);
        try {
          if (localStorage.getItem(LS_PUSH_ACTIVE) === '1') {
            localStorage.setItem(LS_PUSH_DESIRED, '1');
            localStorage.setItem(LS_PUSH_LAST_SYNC, String(Date.now()));
          }
        } catch {}
        return res;
      };
      wrappedEn._v77Wrapped = true;
      app.enableWebPushOnDevice = wrappedEn;
    }
    if (typeof app.disableWebPushOnDevice === 'function' && !app.disableWebPushOnDevice._v77Wrapped) {
      const origDis = app.disableWebPushOnDevice.bind(app);
      const wrappedDis = async (...args) => {
        try { localStorage.setItem(LS_PUSH_DESIRED, '0'); } catch {}
        return await origDis(...args);
      };
      wrappedDis._v77Wrapped = true;
      app.disableWebPushOnDevice = wrappedDis;
    }

    // Safe cache reset WITHOUT unregistering Service Worker (keeps Apple APNs endpoint alive!)
    window.addEventListener('click', (e) => {
      const resetBtn = e.target?.closest?.('[data-act="hard-reset-cache"]');
      if (!resetBtn) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      app.toast?.('🧹 מנקה מטמון ומעדכן גרסה (שומר התראות Push)...', 'indigo', null, 4000);
      (async () => {
        try {
          if ('caches' in window) {
            const keys = await caches.keys();
            await Promise.all(keys.filter(k => !k.startsWith('pulse-duo-media')).map(k => caches.delete(k)));
          }
          if ('serviceWorker' in navigator) {
            const regs = await navigator.serviceWorker.getRegistrations();
            for (const reg of regs) {
              try { await reg.update(); } catch {}
              try {
                if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
              } catch {}
            }
          }
        } catch {}
        const u = new URL(window.location.href);
        u.searchParams.set('r', String(Date.now()));
        window.location.replace(u.toString());
      })();
    }, true);

    // Silent Auto-Resubscribe & 24h drift-protection sync on boot
    app.autoHealWebPushSubscription = async () => {
      try {
        if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return { healed: false, reason: 'no_permission' };
        if (typeof navigator === 'undefined' || navigator.onLine === false || !('serviceWorker' in navigator)) return { healed: false, reason: 'offline_or_no_sw' };
        const desired = localStorage.getItem(LS_PUSH_DESIRED) || localStorage.getItem(LS_PUSH_ACTIVE);
        if (desired !== '1') return { healed: false, reason: 'not_desired' };
        const edge = getEdge();
        if (!edge?.url || !edge?.token) return { healed: false, reason: 'no_edge' };

        const reg = await navigator.serviceWorker.ready;
        if (!reg?.pushManager) return { healed: false, reason: 'no_push_manager' };

        let sub = await reg.pushManager.getSubscription();
        let wasRecreated = false;
        if (!sub) {
          const pkRes = await fetch(`${edge.url}/push/public-key`, {
            headers: { Authorization: `Bearer ${edge.token}` }
          });
          if (!pkRes.ok) return { healed: false, reason: `pk_http_${pkRes.status}` };
          const pkData = await pkRes.json().catch(() => ({}));
          if (!pkData?.publicKey) return { healed: false, reason: 'missing_vapid_pk' };
          sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(pkData.publicKey)
          });
          wasRecreated = true;
        }

        const lastSync = Number(localStorage.getItem(LS_PUSH_LAST_SYNC) || 0);
        const needsSync = wasRecreated || (Date.now() - lastSync) > 24 * 3600 * 1000;
        if (sub && needsSync) {
          const subJson = typeof sub.toJSON === 'function' ? sub.toJSON() : sub;
          const res = await fetch(`${edge.url}/push/subscribe`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${edge.token}` },
            body: JSON.stringify({
              user: app.user || 'ronen',
              deviceLabel: `${app.user || 'ronen'} (${/iPhone|iPad/i.test(navigator.userAgent) ? 'iPhone' : 'Web'})`,
              origin: window.location.origin,
              subscription: subJson
            })
          });
          if (res.ok) {
            localStorage.setItem(LS_PUSH_ACTIVE, '1');
            localStorage.setItem(LS_PUSH_DESIRED, '1');
            localStorage.setItem(LS_PUSH_LAST_SYNC, String(Date.now()));
            return { healed: true, recreated: wasRecreated };
          }
          return { healed: false, reason: `sub_http_${res.status}` };
        }
        return { healed: false, reason: 'already_fresh' };
      } catch (err) {
        return { healed: false, reason: String(err?.message || err).slice(0, 80) };
      }
    };
    setTimeout(() => { app.autoHealWebPushSubscription?.().catch(() => {}); }, 3200);
  }

  // =========================================================================
  // Part A (v7.6.2 -> v7.7.0): Opt-In Urgent Calendar Push Reminders (Real Server Ack!)
  // =========================================================================
  app._v761RemindersMap = loadLocalRemindersMap();
  const _deletedRemindersCache = new Map();
  app._v761PendingFormRem = null;

  const hydrateRemindersFromEdge = async () => {
    const edge = getEdge();
    if (!edge?.url || !edge?.token || navigator.onLine === false) return;
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 5000);
      const res = await fetch(`${edge.url}/push/reminders`, {
        headers: { Authorization: `Bearer ${edge.token}` },
        signal: ctrl.signal
      });
      clearTimeout(t);
      if (res.ok) {
        const data = await res.json();
        if (data?.reminders && typeof data.reminders === 'object') {
          app._v761RemindersMap = data.reminders;
          saveLocalRemindersMap(app._v761RemindersMap);
        }
      }
    } catch {}
  };
  setTimeout(() => { hydrateRemindersFromEdge().catch(() => {}); }, 2200);

  app.syncCalendarReminderToEdge = async (ev, opts = {}) => {
    if (!ev || !ev.id) return { ok: false, error: 'missing_event_id' };
    const enabled = Boolean(opts.enabled);
    const edge = getEdge();

    if (!enabled) {
      if (app._v761RemindersMap[ev.id]) {
        _deletedRemindersCache.set(ev.id, app._v761RemindersMap[ev.id]);
        delete app._v761RemindersMap[ev.id];
        saveLocalRemindersMap(app._v761RemindersMap);
      }
      if (!edge?.url || !edge?.token) return { ok: true, enabled: false, localOnly: true };
      try {
        const res = await fetch(`${edge.url}/push/reminders/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${edge.token}` },
          body: JSON.stringify({ eventId: ev.id, enabled: false })
        });
        return { ok: res.ok, status: res.status, enabled: false };
      } catch (err) {
        return { ok: false, enabled: false, error: String(err?.message || 'network_error') };
      }
    }

    const leadMin = Number.isFinite(Number(opts.leadMin)) ? Number(opts.leadMin) : 60;
    const pushAtTime = String(opts.pushAtTime || '').trim();
    const fireAtMs = computeReminderFireAtMs(ev.date, ev.startTime, Boolean(ev.allDay), leadMin, pushAtTime);
    const rec = {
      id: ev.id,
      title: ev.title,
      date: ev.date,
      allDay: Boolean(ev.allDay),
      startTime: ev.allDay ? '' : (ev.startTime || '09:00'),
      who: ['ronen', 'adi', 'both'].includes(ev.who) ? ev.who : 'both',
      location: ev.location || '',
      leadMin,
      pushAtTime,
      fireAtMs,
      fireAtIso: fireAtMs ? new Date(fireAtMs).toISOString() : ''
    };
    app._v761RemindersMap[ev.id] = rec;
    saveLocalRemindersMap(app._v761RemindersMap);

    if (!edge?.url || !edge?.token) {
      return { ok: false, localOnly: true, status: 0, error: 'Edge לא מחובר', reminder: rec };
    }
    try {
      const res = await fetch(`${edge.url}/push/reminders/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${edge.token}` },
        body: JSON.stringify({
          eventId: ev.id,
          enabled: true,
          title: rec.title,
          date: rec.date,
          allDay: rec.allDay,
          startTime: rec.startTime,
          who: rec.who,
          location: rec.location,
          leadMin: rec.leadMin,
          pushAtTime: rec.pushAtTime,
          fireAtMs: rec.fireAtMs
        })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || body?.ok === false) {
        return { ok: false, status: res.status, error: body?.error || `HTTP ${res.status}`, reminder: rec };
      }
      const firedImmediately = Boolean(body?.firedImmediately);
      const retryQueued = Boolean(body?.retryQueued);
      // P1-1: If Worker already fired & deleted the reminder immediately, clear local map so future edits don't duplicate push!
      if (firedImmediately && !retryQueued && app._v761RemindersMap?.[ev.id]) {
        delete app._v761RemindersMap[ev.id];
        saveLocalRemindersMap(app._v761RemindersMap);
      }
      return {
        ok: true,
        status: res.status,
        firedImmediately,
        pushSent: Number(body?.pushSent) || 0,
        pushTotal: Number(body?.pushTotal) || 0,
        apnsMs: Number(body?.apnsMs) || 0,
        retryQueued,
        reminder: body?.reminder || rec
      };
    } catch (err) {
      return { ok: false, status: 0, error: String(err?.message || 'שגיאת רשת'), reminder: rec };
    }
  };

  // Wrap NLPEngine.parseCalendarSpeech (relative "בעוד X דקות" + opt-in urgent reminders)
  if (!NLPEngine.parseCalendarSpeech._v761Wrapped) {
    const origParseCal = NLPEngine.parseCalendarSpeech.bind(NLPEngine);
    const wrappedParseCal = function (rawText = '', activeUser = 'ronen', fallbackDate = todayISO(0)) {
      const res = origParseCal(rawText, activeUser, fallbackDate);
      const rel = extractRelativeEventTime(rawText, new Date());
      if (rel) {
        res.date = rel.date;
        res.endDate = rel.endDate;
        res.startTime = rel.startTime;
        res.endTime = rel.endTime;
        res.allDay = false;
      }
      const rem = extractUrgentCalReminder(rawText, res?.startTime || '');
      if (rem.pushRemind) {
        res.pushRemind = true;
        res.pushLeadMin = rem.pushLeadMin;
        res.pushAtTime = rem.pushAtTime;
        res.title = stripUrgentFillerFromTitle(res.title || rawText);
      } else {
        res.pushRemind = false;
        res.pushLeadMin = 60;
        res.pushAtTime = '';
      }
      return res;
    };
    wrappedParseCal._v761Wrapped = true;
    NLPEngine.parseCalendarSpeech = wrappedParseCal;
  }

  // Wrap saveEvent & deleteEvent — synchronous return preserved, server ack awaited for honest feedback!
  const origSaveEvent = Proto.saveEvent;
  if (typeof origSaveEvent === 'function' && !origSaveEvent._v761Wrapped) {
    const wrappedSave = function (ev, verb = 'עדכן/ה אירוע') {
      const formRem = this._v761PendingFormRem;
      this._v761PendingFormRem = null;
      const suppressToast = Boolean(ev?._suppressRemToast);

      let explicitRemind = formRem ? formRem.pushRemind : (typeof ev?.pushRemind === 'boolean' ? ev.pushRemind : null);
      let leadMin = formRem ? formRem.pushLeadMin : (Number.isFinite(Number(ev?.pushLeadMin)) ? Number(ev.pushLeadMin) : null);
      let pushAtTime = formRem ? (formRem.pushAtTime || '') : String(ev?.pushAtTime || '');

      const saved = origSaveEvent.call(this, ev, verb);
      if (saved?.id) {
        const existingRem = this._v761RemindersMap?.[saved.id] || _deletedRemindersCache.get(saved.id);
        if (explicitRemind === true) {
          _deletedRemindersCache.delete(saved.id);
          const effLead = leadMin !== null ? leadMin : (existingRem?.leadMin ?? 60);
          const fireMs = computeReminderFireAtMs(saved.date, saved.startTime, Boolean(saved.allDay), effLead, pushAtTime);
          Promise.resolve(this.syncCalendarReminderToEdge(saved, { enabled: true, leadMin: effLead, pushAtTime }))
            .then((syncRes) => {
              if (!syncRes?.ok) {
                this.toast?.(`⚠️ התזכורת לא נשמרה בשרת (${syncRes?.error || 'שגיאת חיבור'})`, 'rose', null, 5500);
                return;
              }
              if (syncRes.firedImmediately) {
                if (syncRes.pushSent > 0) {
                  if (!suppressToast) {
                    this.toast?.(`🔔 התראת Push נשלחה מיד (${whoShortName(saved.who)})`, 'emerald', null, 4500);
                  }
                } else if (syncRes.pushTotal === 0) {
                  // ALWAYS warn even when called from Calendar 4.0 receipt — user must know recipient has 0 devices!
                  this.toast?.(`⚠️ לא נשלחה התראה — אין מכשיר Push רשום ל${whoShortName(saved.who)} (הפעל ב-⚙️)`, 'amber', null, 6000);
                } else if (syncRes.retryQueued) {
                  this.toast?.(`⏳ שרת Apple התעכב — ננסה שוב אוטומטית בדקה הקרובה (${whoShortName(saved.who)})`, 'amber', null, 5000);
                } else {
                  this.toast?.(`⚠️ מנוי ה-Push של ${whoShortName(saved.who)} פג תוקף — הפעל מחדש ב-⚙️`, 'rose', null, 6000);
                }
                return;
              }
              if (suppressToast) return;
              const nowMs = Date.now();
              if (fireMs > nowMs - 60000) {
                const clk = formatClockLocal(fireMs);
                this.toast?.(`🔔 התראת Push אושרה בשרת ל-${clk} (${whoShortName(saved.who)})`, 'emerald', null, 4500);
              } else if ((nowMs - fireMs) < 6 * 3600 * 1000) {
                this.toast?.(`🔔 אושר בשרת — התראה תקפוץ בדקה הקרובה (${whoShortName(saved.who)})`, 'emerald', null, 4500);
              }
            });
        } else if (explicitRemind === false) {
          this.syncCalendarReminderToEdge(saved, { enabled: false });
        } else if (existingRem) {
          _deletedRemindersCache.delete(saved.id);
          this.syncCalendarReminderToEdge(saved, {
            enabled: true,
            leadMin: existingRem.leadMin ?? 60,
            pushAtTime: existingRem.pushAtTime || ''
          });
        }
      }
      return saved;
    };
    wrappedSave._v761Wrapped = true;
    Proto.saveEvent = wrappedSave;
  }

  const origDeleteEvent = Proto.deleteEvent;
  if (typeof origDeleteEvent === 'function' && !origDeleteEvent._v761Wrapped) {
    const wrappedDel = function (id) {
      const ev = this.eventsMap?.[id];
      const out = origDeleteEvent.call(this, id);
      if (id && this._v761RemindersMap?.[id]) {
        this.syncCalendarReminderToEdge(ev || { id }, { enabled: false });
      }
      return out;
    };
    wrappedDel._v761Wrapped = true;
    Proto.deleteEvent = wrappedDel;
  }

  const origOpenCalEv = Proto.openCalEventSheet;
  if (typeof origOpenCalEv === 'function' && !origOpenCalEv._v761Wrapped) {
    const wrappedOpen = function (over = {}) {
      const out = origOpenCalEv.call(this, over);
      if (this.calEventDraft) {
        const existingRem = this.editingEventId ? this._v761RemindersMap?.[this.editingEventId] : null;
        if (existingRem) {
          this.calEventDraft.pushRemind = true;
          this.calEventDraft.pushLeadMin = existingRem.leadMin ?? 60;
          this.calEventDraft.pushAtTime = existingRem.pushAtTime || '';
          this.renderSheet?.();
        } else {
          this.calEventDraft.pushRemind = Boolean(over.pushRemind);
          this.calEventDraft.pushLeadMin = Number.isFinite(Number(over.pushLeadMin)) ? Number(over.pushLeadMin) : 60;
        }
      }
      return out;
    };
    wrappedOpen._v761Wrapped = true;
    Proto.openCalEventSheet = wrappedOpen;
  }

  const wrapBuildCalEventSheet = () => {
    if (typeof Proto.buildCalEventSheet !== 'function' || Proto.buildCalEventSheet._v761Wrapped) return;
    const origBuildCalEv = Proto.buildCalEventSheet;
    const wrapped = function (...args) {
      let html = origBuildCalEv.apply(this, args);
      if (!html || html.includes('v761-rem-box') || !this.calEventDraft) return html;
      const d = this.calEventDraft;
      const existingRem = this.editingEventId ? this._v761RemindersMap?.[this.editingEventId] : null;
      const on = Boolean(d.pushRemind ?? Boolean(existingRem));
      const lead = Number.isFinite(Number(d.pushLeadMin)) ? Number(d.pushLeadMin) : (existingRem?.leadMin ?? 60);
      const customOpt = !STANDARD_LEADS.has(lead)
        ? `<option value="${lead}" selected>⏱️ ${lead} דקות לפני (מותאם)</option>`
        : '';
      const remHtml = `
        <div class="v761-rem-box ${d.makeSharedRecurring ? 'is-hidden' : ''}" id="v761-rem-box">
          <label class="v761-rem-row">
            <span class="v761-rem-lbl">
              <input type="checkbox" id="ce-push-remind" ${on ? 'checked' : ''} />
              <span>🔔 התראת Push דחופה לאייפון</span>
            </span>
            <span class="v761-rem-who" id="v761-rem-who">${whoRecipientBadge(d.who)}</span>
          </label>
          <div class="v761-rem-opts ${on ? '' : 'hidden'}" id="v761-rem-opts">
            <select id="ce-push-lead" class="field field-sm">
              ${customOpt}
              <option value="60" ${lead === 60 ? 'selected' : ''}>⏰ שעה לפני (ברירת מחדל)</option>
              <option value="30" ${lead === 30 ? 'selected' : ''}>⏱️ 30 דקות לפני</option>
              <option value="15" ${lead === 15 ? 'selected' : ''}>⏱️ 15 דקות לפני</option>
              <option value="0" ${lead === 0 ? 'selected' : ''}>🚨 בזמן האירוע</option>
              <option value="120" ${lead === 120 ? 'selected' : ''}>⏰ שעתיים לפני</option>
              <option value="1440" ${lead === 1440 ? 'selected' : ''}>📅 יום לפני</option>
            </select>
          </div>
        </div>
      `;
      if (html.includes('<details class="acc-box v68-ce-more"')) {
        html = html.replace('<details class="acc-box v68-ce-more"', `${remHtml}<details class="acc-box v68-ce-more"`);
      } else if (html.includes('v710-ce-sticky-footer')) {
        html = html.replace('<div class="v710-ce-sticky-footer"', `${remHtml}<div class="v710-ce-sticky-footer"`);
      }
      return html;
    };
    wrapped._v761Wrapped = true;
    Proto.buildCalEventSheet = wrapped;
  };
  wrapBuildCalEventSheet();

  if (typeof Proto._installV64SheetWrappers === 'function' && !Proto._installV64SheetWrappers._v761Wrapped) {
    const origInst = Proto._installV64SheetWrappers;
    const wrappedInst = function (...args) {
      const out = origInst.apply(this, args);
      wrapBuildCalEventSheet();
      return out;
    };
    wrappedInst._v761Wrapped = true;
    Proto._installV64SheetWrappers = wrappedInst;
  }

  const navigateToCalendarFromPush = (dateIso = '') => {
    try {
      if (app.shopMode) {
        app.shopMode = false;
        document.body.classList.remove('is-shop-mode');
        try { localStorage.removeItem('ra_v5_shop_mode'); } catch {}
      }
      if (app.sheet) { app.sheet = null; app.renderSheet?.(); }
      if (app.peekActive && typeof app.closePeek === 'function') app.closePeek();
      app.recoverIOSViewport?.(true);
      app.userNavigated = true;
      app.tab = 'calendar';
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) {
        app.calAnchorDate = dateIso;
        app.calSelectedDate = dateIso;
      }
      app.renderHeader?.();
      app.renderMain?.();
      app.renderNav?.();
      window.scrollTo(0, 0);
    } catch {}
  };

  if (typeof window !== 'undefined' && (window.__v762RequestedCalTab || window.__v762RequestedCalDate)) {
    const reqDate = window.__v762RequestedCalDate || '';
    window.__v762RequestedCalTab = false;
    window.__v762RequestedCalDate = '';
    navigateToCalendarFromPush(reqDate);
  } else {
    try {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get('tab') === 'calendar' && /^\d{4}-\d{2}-\d{2}$/.test(sp.get('date') || '')) {
        navigateToCalendarFromPush(sp.get('date'));
      }
    } catch {}
  }

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && !window._v761CalPushNavBound) {
    window._v761CalPushNavBound = true;
    navigator.serviceWorker.addEventListener('message', (ev) => {
      const msg = ev?.data;
      if (!msg || msg.type !== 'PD_PUSH_NAV') return;
      try {
        const u = new URL(msg.url || './', window.location.href);
        if (u.searchParams.get('tab') === 'calendar') {
          navigateToCalendarFromPush(u.searchParams.get('date') || todayISO(0));
        }
      } catch {}
    });
  }

  if (typeof document !== 'undefined' && !window._v761FormListenersBound) {
    window._v761FormListenersBound = true;
    document.addEventListener('change', (e) => {
      if (e.target?.id === 'ce-push-remind' && app.calEventDraft) {
        const on = Boolean(e.target.checked);
        app.calEventDraft.pushRemind = on;
        app.calEventDraft._pushUserTouched = true;
        document.getElementById('v761-rem-opts')?.classList.toggle('hidden', !on);
      } else if (e.target?.id === 'ce-push-lead' && app.calEventDraft) {
        app.calEventDraft.pushLeadMin = Number(e.target.value);
      } else if (e.target?.id === 'ce-shared-recurring') {
        const isRec = Boolean(e.target.checked);
        document.getElementById('v761-rem-box')?.classList.toggle('is-hidden', isRec);
      }
    });
    document.addEventListener('input', (e) => {
      if (e.target?.id === 'ce-title' && app.calEventDraft && !app.calEventDraft._pushUserTouched) {
        const rem = extractUrgentCalReminder(e.target.value, app.calEventDraft.startTime || '');
        if (rem.pushRemind && !app.calEventDraft.pushRemind) {
          app.calEventDraft.pushRemind = true;
          app.calEventDraft.pushLeadMin = rem.pushLeadMin;
          const chk = document.getElementById('ce-push-remind');
          const sel = document.getElementById('ce-push-lead');
          if (chk) chk.checked = true;
          if (sel) {
            if (!STANDARD_LEADS.has(rem.pushLeadMin) && !sel.querySelector(`option[value="${rem.pushLeadMin}"]`)) {
              const opt = document.createElement('option');
              opt.value = String(rem.pushLeadMin);
              opt.textContent = `⏱️ ${rem.pushLeadMin} דקות לפני (מותאם)`;
              sel.insertBefore(opt, sel.firstChild);
            }
            sel.value = String(rem.pushLeadMin);
          }
          document.getElementById('v761-rem-opts')?.classList.remove('hidden');
        }
      }
    });
    document.addEventListener('click', (e) => {
      const whoBtn = e.target?.closest?.('[data-act="ce-who"], [data-act="v673-ce-expand-couple"]');
      if (whoBtn) {
        setTimeout(() => {
          const badge = document.getElementById('v761-rem-who');
          if (badge && app.calEventDraft) badge.textContent = whoRecipientBadge(app.calEventDraft.who);
        }, 0);
      }
    });
    document.addEventListener('submit', (e) => {
      if (e.target?.id === 'cal-event-form' && app.calEventDraft) {
        const isSharedRec = Boolean(document.getElementById('ce-shared-recurring')?.checked);
        if (isSharedRec) {
          app._v761PendingFormRem = null;
          return;
        }
        const chk = document.getElementById('ce-push-remind');
        const sel = document.getElementById('ce-push-lead');
        if (chk) {
          app._v761PendingFormRem = {
            pushRemind: Boolean(chk.checked),
            pushLeadMin: sel ? Number(sel.value) : (app.calEventDraft.pushLeadMin ?? 60),
            pushAtTime: app.calEventDraft.pushAtTime || ''
          };
          setTimeout(() => { app._v761PendingFormRem = null; }, 0);
        }
      }
    }, true);
  }

  // =========================================================================
  // Part B (v7.7.0): Server-Side Voice Engine (Groq Whisper + Gemini Audio)
  // =========================================================================
  const canUseServerVoice = () => {
    const engine = getSavedVoiceEngine();
    if (engine === 'safari') return false;
    if (typeof navigator === 'undefined' || navigator.onLine === false) return false;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return false;
    const edge = getEdge();
    return Boolean(edge?.url && edge?.token);
  };

  const ensureVuBarInBanner = (show) => {
    const banner = document.getElementById('tile-voice-banner');
    if (!banner) return null;
    let track = document.getElementById('v76-vu-track');
    if (!show) {
      if (track) track.remove();
      return null;
    }
    if (!track) {
      track = document.createElement('div');
      track.id = 'v76-vu-track';
      track.className = 'v76-vu-track';
      track.innerHTML = '<div id="v76-vu-fill" class="v76-vu-fill"></div>';
      const txtEl = document.getElementById('tile-voice-text');
      if (txtEl && txtEl.parentNode) txtEl.parentNode.appendChild(track);
      else banner.appendChild(track);
    }
    return document.getElementById('v76-vu-fill');
  };

  const cleanupHardware = (session) => {
    if (!session) return;
    clearInterval(session.vadTimer);
    clearTimeout(session.waitSpeechTimer);
    clearTimeout(session.maxTimer);
    session.vadTimer = null;
    session.waitSpeechTimer = null;
    session.maxTimer = null;
    if (session.stream) {
      try { session.stream.getTracks().forEach(t => { try { t.stop(); } catch {} }); } catch {}
      session.stream = null;
    }
    if (session.audioCtx) {
      try { session.audioCtx.close().catch(() => {}); } catch {}
      session.audioCtx = null;
    }
    ensureVuBarInBanner(false);
    if (typeof app.updateV77FloatingVoiceDock === 'function') {
      app.updateV77FloatingVoiceDock(false);
    }
  };

  const dispatchServerVoiceResult = async (mode, meta, data) => {
    const transcript = String(data?.transcript || '').trim();
    if (!transcript) {
      app.toast?.('לא נקלט דיבור — נסה שוב 🎤', 'amber');
      return;
    }

    const st = recordVoiceStats(data);
    const provTag = data.sttProvider === 'gemini' ? '✨ Gemini' : (data.sttProvider === 'workers-ai' ? '☁️ CF AI' : '⚡ Groq');
    const msTag = st.lastTotalMs ? `${st.lastTotalMs}ms` : '';

    // v7.7.0 Calendar 4.0: Unified Single-Path Handoff (handles shifts, multi-intent, mutations, queries, events + Receipt UI)
    if (mode === 'tile-cal' && typeof app.executeV77CalendarCommand === 'function') {
      await app.executeV77CalendarCommand(transcript, data.action || null, {
        source: 'voice',
        provider: provTag,
        totalMs: st.lastTotalMs,
        sttProvider: data.sttProvider
      });
      return;
    }

    showTranscriptPill(`🎤 "${transcript}" • ${provTag}${msTag ? ' ' + msTag : ''}`, 3800);

    const isTileMode = String(mode || '').startsWith('tile-');
    if (!isTileMode) {
      if (mode === 'shopping') {
        const cnt = app.addShoppingFromText?.(transcript) || 0;
        if (cnt > 0) app.toast?.(`נוספו ${cnt} פריטים לקניות 🛒`, 'emerald');
        else {
          const inp = document.getElementById('shop-add-input');
          if (inp) { inp.value = transcript; inp.focus(); }
        }
      } else if (mode === 'cal-sheet') {
        const inp = document.getElementById('ce-title');
        if (inp) {
          inp.value = transcript;
          inp.dispatchEvent(new Event('input', { bubbles: true }));
        }
      } else {
        const inp = document.getElementById('qa-task-input');
        if (inp) {
          inp.value = transcript;
          app.updateQuickTaskNLP?.(transcript);
          inp.focus();
        }
      }
      return;
    }

    const isTripTile = ['tile-trip-expense', 'tile-trip-pool', 'tile-trip-pcash', 'tile-trip-task'].includes(mode);
    const activeTrip = app.tripsMap?.[meta?.tripId] || app.selectedTrip || null;
    const defCurr = isTripTile && activeTrip
      ? (mode === 'tile-trip-pool' ? (activeTrip.currency || 'EUR') : getTripDefaultCurrency(activeTrip))
      : 'ILS';

    const norm = data.action
      ? normalizeServerVoiceAction(data.action, transcript, mode, app.user || 'ronen', defCurr, isTripTile)
      : null;

    if (mode === 'tile-cal' && typeof app.handleV74CalendarInput === 'function') {
      const looksLikeShiftOrQuery = SHIFT_OR_MUTATION_HINT_RE.test(transcript);
      const hasServerCalEvent = Boolean(norm?.calendarEvents?.length);
      if (looksLikeShiftOrQuery || !hasServerCalEvent) {
        const handledShift = await app.handleV74CalendarInput(transcript);
        if (handledShift) return;
      }
    }

    if (norm) {
      if (mode === 'tile-cal' && norm.calendarEvents?.length) {
        app.saveVoiceCalendarEvents?.(norm.calendarEvents, true);
        return;
      }
      if (mode === 'tile-shopping' && norm.shoppingItems?.length) {
        const beforeIds = new Set(Object.keys(app.shoppingMap || {}));
        const cnt = app.addShoppingFromText?.(norm.shoppingItems.join(', ')) || 0;
        const createdIds = Object.keys(app.shoppingMap || {}).filter(id => !beforeIds.has(id));
        app.renderMainPreservingFocus?.();
        if (cnt > 0) {
          app.toast?.(`🛒✨ נוספו ${cnt} פריטים`, 'emerald', {
            label: '↩️ בטל',
            onClick: () => {
              for (const cid of createdIds) {
                delete app.shoppingMap[cid];
                app.cloud?.atomicWrite?.('shopping', cid, null);
              }
              app.saveLocal?.('shopping');
              app.renderMainPreservingFocus?.();
            }
          }, 6500);
          return;
        }
      }
      if ((mode === 'tile-task' || mode === 'tile-trip-task') && norm.tasks?.length) {
        const isTrip = mode === 'tile-trip-task';
        const createdTasks = [];
        for (const tData of norm.tasks) {
          const task = normTask({
            ...tData,
            category: isTrip ? 'trip' : (tData.category || 'home'),
            remindLead: app.settings?.alertLeadDays,
            tripId: isTrip ? (meta?.tripId || app.selectedTrip?.id || '') : ''
          }, app.user);
          app.saveTask?.(task, 'הוסיף/ה משימה (AI קולי)');
          createdTasks.push(task);
        }
        FeedbackEngine.play('pop', app.settings?.soundEnabled);
        app.toast?.(
          createdTasks.length === 1 ? `⚡✨ נוספה משימה: "${createdTasks[0].title}"` : `⚡✨ פוצל ל-${createdTasks.length} משימות`,
          'indigo',
          {
            label: '↩️ בטל',
            onClick: () => {
              for (const t of createdTasks) {
                delete app.tasksMap[t.id];
                app.cloud?.atomicWrite?.('tasks', t.id, null);
              }
              app.saveLocal?.('tasks');
              app.renderMainPreservingFocus?.();
            }
          },
          7000
        );
        return;
      }
      if (mode === 'tile-expense' && norm.expenses?.length) {
        app.saveVoiceHomeExpenses?.(norm.expenses, true);
        return;
      }
      if ((mode === 'tile-trip-expense' || mode === 'tile-trip-pool' || mode === 'tile-trip-pcash') && norm.expenses?.length && activeTrip) {
        app.saveVoiceTripExpenses?.(activeTrip, mode, norm.expenses, true);
        return;
      }
    }

    await app.handleTileVoiceResult?.(mode, transcript, { ...meta, skipAI: true });
  };

  const uploadAndExecuteSession = async (session, chunks, actualMime) => {
    const cleanMime = cleanAudioMime(actualMime || session.pickedMime || 'audio/mp4');
    const blob = new Blob(chunks, { type: cleanMime });
    if (blob.size < 1200) {
      app.toast?.('ההקלטה קצרה מדי — נסה שוב 🎤', 'amber');
      return;
    }

    const edge = getEdge();
    if (!edge?.url || !edge?.token) {
      app.toast?.('שער Edge לא מחובר', 'amber');
      return;
    }

    const engine = getSavedVoiceEngine();
    const isTileMode = String(session.mode || '').startsWith('tile-');
    const isTripTile = ['tile-trip-expense', 'tile-trip-pool', 'tile-trip-pcash', 'tile-trip-task'].includes(session.mode);
    const activeTrip = app.tripsMap?.[session.meta?.tripId] || app.selectedTrip || null;
    const defCurr = isTripTile && activeTrip
      ? (session.mode === 'tile-trip-pool' ? (activeTrip.currency || 'EUR') : getTripDefaultCurrency(activeTrip))
      : 'ILS';

    const now = new Date();
    const calState = (session.mode === 'tile-cal' && typeof app.buildV77CalStateSnapshot === 'function')
      ? app.buildV77CalStateSnapshot()
      : undefined;

    const ctxObj = {
      today: todayISO(0),
      tomorrow: todayISO(1),
      nowTime: localNowHHMM(now),
      dayOfWeek: `יום ${HEB_DOW_FULL[now.getDay()]}`,
      activeUser: app.user || 'ronen',
      otherUser: app.user === 'adi' ? 'ronen' : 'adi',
      tileMode: session.mode,
      defaultCurrency: defCurr,
      activeTrip: activeTrip ? { name: activeTrip.name, currency: defCurr, cashMode: activeTrip.cashMode } : null,
      ...(calState ? { calState } : {})
    };

    const fd = new FormData();
    fd.append('audio', blob, `voice.${extForAudioMime(cleanMime)}`);
    fd.append('mimeType', cleanMime);
    fd.append('engine', engine === 'gemini' ? 'gemini' : 'groq');
    fd.append('mode', session.mode);
    fd.append('parseAction', isTileMode ? '1' : '0');
    fd.append('context', JSON.stringify(ctxObj));

    const engineLabel = engine === 'gemini' ? 'Gemini Audio' : 'Groq Whisper';
    app.setAIThinkingBanner?.(`⏳ מתמלל ומפענח ב-${engineLabel}...`);
    if (typeof app.updateV77FloatingVoiceDock === 'function') {
      app.updateV77FloatingVoiceDock(true, `⏳ מתמלל ומפענח ב-${engineLabel}...`, true);
    }

    if (_activeUploadCtrl) { try { _activeUploadCtrl.abort(); } catch {} }
    const ctrl = new AbortController();
    _activeUploadCtrl = ctrl;
    const timer = setTimeout(() => ctrl.abort(), UPLOAD_TIMEOUT_MS);

    try {
      const res = await fetch(`${edge.url}/ai/voice-command`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${edge.token}` },
        body: fd,
        signal: ctrl.signal
      });
      const data = await res.json().catch(() => ({}));
      app.setAIThinkingBanner?.('');
      if (typeof app.updateV77FloatingVoiceDock === 'function') {
        app.updateV77FloatingVoiceDock(false);
      }
      if (!res.ok) {
        const msg = data?.error === 'not_found'
          ? 'עדכן את ה-Cloudflare Worker ל-v7.7.1 כדי להפעיל תמלול שרת'
          : (data?.error || `HTTP ${res.status}`);
        app.toast?.(`⚠️ שגיאת תמלול שרת: ${msg}`, 'rose', null, 6500);
        return;
      }
      if (data.empty || !data.transcript) {
        app.toast?.('לא נקלט דיבור — המיקרופון נסגר 🎤', 'amber');
        return;
      }
      await dispatchServerVoiceResult(session.mode, session.meta, data);
    } catch (err) {
      app.setAIThinkingBanner?.('');
      if (typeof app.updateV77FloatingVoiceDock === 'function') {
        app.updateV77FloatingVoiceDock(false);
      }
      if (err?.name === 'AbortError') {
        app.toast?.('⏱️ התמלול בשרת התעכב — נסה שוב או החלף מנוע ב-⚙️', 'amber');
      } else {
        app.toast?.(`⚠️ שגיאת רשת בתמלול: ${err?.message || err}`, 'rose');
      }
    } finally {
      clearTimeout(timer);
      if (_activeUploadCtrl === ctrl) _activeUploadCtrl = null;
    }
  };

  const finishAndSendServerVoice = (session) => {
    if (!session || session.stopped) return;
    session.stopped = true;
    session.shouldUpload = true;
    if (app.activeVoice === session) app.activeVoice = null;
    app.setVoiceButtonUI?.(session.mode, false);
    const rec = session.recorder;
    clearInterval(session.vadTimer);
    clearTimeout(session.waitSpeechTimer);
    clearTimeout(session.maxTimer);
    ensureVuBarInBanner(false);
    try {
      if (rec && rec.state !== 'inactive') {
        try { rec.requestData?.(); } catch {}
        rec.stop();
        return;
      }
    } catch {}
    cleanupHardware(session);
  };

  Proto.stopVoiceRecognition = function (silent = true, reasonMsg = '') {
    const av = this.activeVoice;
    if (av && av.isServerVoice) {
      av.stopped = true;
      av.shouldUpload = false;
      this.activeVoice = null;
      this.setVoiceButtonUI?.(av.mode, false);
      try {
        if (av.recorder && av.recorder.state !== 'inactive') av.recorder.stop();
      } catch {}
      cleanupHardware(av);
      if (!silent && reasonMsg) this.toast?.(reasonMsg, 'amber');
      return;
    }
    return origStopVoice.call(this, silent, reasonMsg);
  };

  Proto.toggleVoiceRecognition = async function (mode = 'task', meta = {}) {
    if (this.activeVoice?.isServerVoice) {
      const prev = this.activeVoice;
      if (prev.mode === mode) {
        finishAndSendServerVoice(prev);
        return;
      }
      this.stopVoiceRecognition(true);
    }

    if (!canUseServerVoice()) {
      return origToggleVoice.call(this, mode, meta);
    }

    if (this.activeVoice) {
      this.stopVoiceRecognition(true);
    }
    if (_voiceStarting) return;
    _voiceStarting = true;

    const isTileMode = String(mode || '').startsWith('tile-');
    const engine = getSavedVoiceEngine();
    const engineTag = engine === 'gemini' ? '✨ Gemini Audio' : '⚡ Groq Whisper';

    let audioCtx = null;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
      if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    } catch { audioCtx = null; }

    let stream = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
    } catch (err) {
      if (audioCtx) try { audioCtx.close().catch(() => {}); } catch {}
      _voiceStarting = false;
      const nm = err?.name || '';
      if (nm === 'NotAllowedError' || nm === 'PermissionDeniedError') {
        this.toast?.('אין הרשאת מיקרופון — אשר גישה בהגדרות Safari/אייפון', 'rose', null, 6000);
      } else {
        return origToggleVoice.call(this, mode, meta);
      }
      return;
    }

    const pickedMime = pickBestAudioMime();
    let recorder = null;
    try {
      recorder = new MediaRecorder(stream, pickedMime ? { mimeType: pickedMime, audioBitsPerSecond: 24000 } : { audioBitsPerSecond: 24000 });
    } catch {
      try {
        recorder = new MediaRecorder(stream, pickedMime ? { mimeType: pickedMime } : undefined);
      } catch {
        try {
          recorder = new MediaRecorder(stream);
        } catch {
          stream.getTracks().forEach(t => { try { t.stop(); } catch {} });
          if (audioCtx) try { audioCtx.close().catch(() => {}); } catch {}
          _voiceStarting = false;
          return origToggleVoice.call(this, mode, meta);
        }
      }
    }

    const chunks = [];
    const session = {
      isServerVoice: true,
      mode,
      meta: meta || {},
      stream,
      audioCtx,
      recorder,
      pickedMime,
      stopped: false,
      shouldUpload: false,
      heardSpeech: false,
      speechFrames: 0,
      lastVoiceTs: Date.now(),
      vadTimer: null,
      waitSpeechTimer: null,
      maxTimer: null
    };

    this.activeVoice = session;
    _voiceStarting = false;

    const readyPrompt = `דבר עכשיו (${engineTag}) • נעצר לבד בשקט`;
    this.setVoiceButtonUI?.(mode, true, readyPrompt);
    const vuFill = isTileMode ? ensureVuBarInBanner(true) : null;
    if (typeof app.updateV77FloatingVoiceDock === 'function') {
      app.updateV77FloatingVoiceDock(true, readyPrompt, false);
    }
    if (navigator.vibrate) try { navigator.vibrate(10); } catch {}
    if (!isTileMode) this.toast?.(`🎤 מקליט (${engineTag}) — דבר עכשיו...`, 'indigo', null, 2400);

    recorder.ondataavailable = (ev) => {
      if (ev?.data && ev.data.size > 0) chunks.push(ev.data);
    };

    recorder.onerror = () => {
      if (!session.stopped) {
        session.stopped = true;
        session.shouldUpload = false;
        if (this.activeVoice === session) this.activeVoice = null;
        this.setVoiceButtonUI?.(mode, false);
        cleanupHardware(session);
        this.toast?.('שגיאת הקלטה — נסה שוב 🎤', 'amber');
      }
    };

    recorder.onstop = () => {
      const actualMime = recorder.mimeType || session.pickedMime || 'audio/mp4';
      cleanupHardware(session);
      if (session.shouldUpload && chunks.length) {
        uploadAndExecuteSession(session, chunks, actualMime);
      }
    };

    try {
      recorder.start(250);
    } catch {
      try { recorder.start(); } catch {
        this.stopVoiceRecognition(false, 'לא ניתן להפעיל הקלטה כרגע');
        return;
      }
    }

    if (audioCtx) {
      try {
        const src = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 512;
        src.connect(analyser);
        const buf = new Uint8Array(analyser.fftSize);
        let calibSum = 0;
        let calibCnt = 0;
        let noiseFloor = 0.012;

        session.vadTimer = setInterval(() => {
          if (session.stopped || this.activeVoice !== session) {
            clearInterval(session.vadTimer);
            return;
          }
          analyser.getByteTimeDomainData(buf);
          let sumSq = 0;
          for (let i = 0; i < buf.length; i++) {
            const v = (buf[i] - 128) / 128;
            sumSq += v * v;
          }
          const rms = Math.sqrt(sumSq / buf.length);

          if (calibCnt < 4) {
            calibSum += rms;
            calibCnt++;
            noiseFloor = Math.min(0.032, calibSum / calibCnt);
          }

          const pct = Math.max(7, Math.min(100, Math.round(rms * 520)));
          if (vuFill) vuFill.style.width = `${pct}%`;
          const dockVu = document.getElementById('v77-dock-vu-fill');
          if (dockVu) dockVu.style.width = `${pct}%`;

          const threshold = Math.max(0.018, noiseFloor * 2.2);
          const nowTs = Date.now();
          if (rms >= threshold) {
            session.speechFrames++;
            session.lastVoiceTs = nowTs;
            if (!session.heardSpeech && session.speechFrames >= 3) {
              session.heardSpeech = true;
              clearTimeout(session.waitSpeechTimer);
              const speakingMsg = `🎙️ קולט דיבור (${engineTag}) • שחרר לשתיקה לסיום`;
              if (isTileMode) {
                const txtEl = document.getElementById('tile-voice-text');
                if (txtEl) txtEl.textContent = speakingMsg;
              }
              const dockTxt = document.getElementById('v77-dock-text');
              if (dockTxt) dockTxt.textContent = speakingMsg;
            }
          } else if (session.heardSpeech && (nowTs - session.lastVoiceTs) >= VAD_SILENCE_STOP_MS) {
            finishAndSendServerVoice(session);
          }
        }, VAD_POLL_MS);
      } catch {}
    }

    session.waitSpeechTimer = setTimeout(() => {
      if (this.activeVoice === session && !session.heardSpeech) {
        this.stopVoiceRecognition(false, 'לא נקלט דיבור — המיקרופון נסגר 🎤');
      }
    }, VAD_WAIT_SPEECH_MS);

    session.maxTimer = setTimeout(() => {
      if (this.activeVoice === session) {
        if (session.heardSpeech || chunks.length > 2) finishAndSendServerVoice(session);
        else this.stopVoiceRecognition(false, 'לא נקלט דיבור — המיקרופון נסגר 🎤');
      }
    }, VAD_MAX_RECORD_MS);
  };

  if (typeof document !== 'undefined' && !window._v76VoiceClickBound) {
    window._v76VoiceClickBound = true;
    document.addEventListener('click', (e) => {
      const stopBtn = e.target?.closest?.('[data-act="stop-tile-voice"], [data-act="v77-dock-send"]');
      if (stopBtn && app.activeVoice?.isServerVoice) {
        e.preventDefault();
        e.stopImmediatePropagation();
        finishAndSendServerVoice(app.activeVoice);
        return;
      }
      const cancelBtn = e.target?.closest?.('[data-act="v77-dock-cancel"]');
      if (cancelBtn) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (_activeUploadCtrl) { try { _activeUploadCtrl.abort(); } catch {} }
        app.stopVoiceRecognition?.(true);
        if (typeof app.updateV77FloatingVoiceDock === 'function') app.updateV77FloatingVoiceDock(false);
        return;
      }
      const engBtn = e.target?.closest?.('[data-act="v76-voice-engine"]');
      if (engBtn) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const nextEng = saveVoiceEngine(engBtn.dataset.val);
        const names = {
          groq: '⚡ Groq Whisper Turbo (הכי מהיר + גיבוי Gemini)',
          gemini: '✨ Gemini Native Audio (הכי מדויק בעברית + גיבוי Groq)',
          safari: '📱 מנוע Safari מובנה (ללא שרת)'
        };
        app.renderSheet?.();
        app.toast?.(`🎤 מנוע הקול הוגדר: ${names[nextEng]}`, 'indigo', null, 4500);
      }
    }, true);
  }

  // Inject Voice Engine Switcher Card into ⚙️ כללי + unify v7.7.0 labels
  const prevBuildToolsV76 = Proto.buildToolsSheet;
  if (typeof prevBuildToolsV76 === 'function') {
    Proto.buildToolsSheet = function (...args) {
      let html = prevBuildToolsV76.apply(this, args).replace(/v7\.(?:5\.1|6\.0|6\.1|6\.2|7\.0)/g, `v${V76_VERSION}`);
      if (this.toolsTab !== 'advanced' && !html.includes('v76-voice-card')) {
        const curEng = getSavedVoiceEngine();
        const st = loadVoiceStats();
        const edge = getEdge();
        const activeRemCount = Object.keys(this._v761RemindersMap || {}).length;
        const statTxt = st.lastTotalMs > 0
          ? `${st.lastProvider === 'gemini' ? '✨' : '⚡'} ${st.lastTotalMs}ms`
          : (edge?.url ? 'Edge מחובר' : 'Safari בלבד');
        const voiceCard = `
          <div class="v76-voice-card" id="v76-voice-card">
            <div class="v76-voice-head">
              <div>
                <div class="v76-voice-title">🎤 מנוע הקראה קולית + תזכורות לו״ז דחופות</div>
                <div class="v76-voice-sub">Calendar 4.0: משמרות, אירועים, שינויים ו-Push דחוף (שעה לפני לפי שיוך)${activeRemCount ? ` • 🔔 ${activeRemCount} פעילות` : ''}</div>
              </div>
              <span class="v76-voice-stat mono">${statTxt}</span>
            </div>
            <div class="v76-voice-seg">
              <button type="button" class="v76-voice-opt ${curEng === 'groq' ? 'is-active' : ''}" data-act="v76-voice-engine" data-val="groq">⚡ Groq<span>הכי מהיר</span></button>
              <button type="button" class="v76-voice-opt ${curEng === 'gemini' ? 'is-active' : ''}" data-act="v76-voice-engine" data-val="gemini">✨ Gemini<span>עברית שיא</span></button>
              <button type="button" class="v76-voice-opt ${curEng === 'safari' ? 'is-active' : ''}" data-act="v76-voice-engine" data-val="safari">📱 Safari<span>מובנה</span></button>
            </div>
          </div>
        `;
        if (html.includes('v75-push-card')) {
          html = html.replace('<div class="v75-push-card"', `${voiceCard}<div class="v75-push-card"`);
        } else if (html.includes('v70-open-weekly-summary')) {
          html = html.replace('<button type="button" data-act="v70-open-weekly-summary"', `${voiceCard}<button type="button" data-act="v70-open-weekly-summary"`);
        }
      }
      return html;
    };
  }

  app.runV76SmokeAudit = () => {
    const tests = [];
    const check = (name, ok) => tests.push({ name, pass: Boolean(ok) });
    check('V76_VERSION === 7.7.1', V76_VERSION === '7.7.1');
    check('cleanAudioMime & extForAudioMime', cleanAudioMime('audio/webm;codecs=opus') === 'audio/webm' && extForAudioMime('audio/mp4') === 'm4a');
    check('opt-in guard: normal event', extractUrgentCalReminder('יום שלישי ב-19:00 אימון', '19:00').pushRemind === false);
    check('negation guard: לא דחוף', extractUrgentCalReminder('לא דחוף מחר ב-18:00 כדורגל', '18:00').pushRemind === false);
    check('negation guard: בלי תזכורת', extractUrgentCalReminder('בלי תזכורת מחר ב-19:00 סרט', '19:00').pushRemind === false);
    const r1 = extractUrgentCalReminder('דחוף מחר ב-16:00 תור לרופא', '16:00');
    check('urgent default lead: 60 min', r1.pushRemind === true && r1.pushLeadMin === 60 && r1.pushAtTime === '');
    const r3 = extractUrgentCalReminder('תור לרופא ב-16:00 תזכיר לי ב-2', '16:00');
    check('12h reminder before 16:00 -> 14:00', r3.pushRemind === true && r3.pushAtTime === '14:00');
    const rel = extractRelativeEventTime('דחוף היום בעוד 10 דקות בדיקה', new Date(2026, 11, 7, 10, 0, 0));
    check('relative time +10 min -> 10:10', rel?.startTime === '10:10' && rel.endTime === '11:10');
    check('syncCalendarReminderToEdge wired', typeof app.syncCalendarReminderToEdge === 'function');
    check('autoHealWebPushSubscription wired', typeof app.autoHealWebPushSubscription === 'function');
    const passed = tests.filter(t => t.pass).length;
    console.table(tests);
    return { version: V76_VERSION, passed, total: tests.length, ok: passed === tests.length, tests };
  };
}
