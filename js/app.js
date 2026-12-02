// Pulse Duo v6.4.0 — Sync Hardening, Smart Free Slots, Recurring Tasks, Wallet Search & Secret Cloud
import {
  BG_THEMES, CAL_CATEGORIES, CAL_END_MIN, CAL_START_MIN, CATEGORIES, DEFAULT_HUB_TILES, DEFAULT_SETTINGS, DEFAULT_VISUALS,
  HEB_DOW_FULL, HEB_MONTHS,
  EXPENSE_PRESETS, FIREBASE_RECOMMENDED_RULES, KEYS, PRIORITIES, SHOPPING_CATALOG,
  SHOPPING_STAPLES, TRIP_CATEGORIES, TRIP_CHECKLIST_TEMPLATES, TRIP_CURRENCIES,
  TRIP_EXPENSE_PRESETS, USERS, addDaysISO, applyCalcAction,
  calcTripChecklistDueDate, classifyMerchantCategory, esc, evalMathExpr, formatCalcNum,
  formatForeign, formatILS, formatRateDisplay, formatShortHebDate, getCurrSym,
  getShoppingSuggestions, getTripDefaultCurrency, guessShoppingIcon, highlightMatchHTML,
  isStandaloneMode, isoFromDate, makeShopStatId, minToTime, normCalendarEvent,
  normExpense, normShopStat, normShoppingItem, normTask, normTrip, normTripExpense,
  normWorkSchedule, parseAutoExpenseAmount, parseCardHint, parseLocalDate, rankSmartRegulars,
  stripLeadingShoppingQty, timeToMin, todayISO, uid
} from './constants.js';
import {
  CalendarEngine
} from './calendar.js';
import {
  AlertEngine, CloudSyncEngine, FeedbackEngine, FinanceEngine, FxEngine, TravelFinanceEngine,
  computeTripFinishProjection
} from './engines.js';
import {
  AI_PROVIDERS, FastAIEngine, NLPEngine
} from './nlp-ai.js';
import { viewsMethods } from './views.js';

const APP_VERSION = '6.4.0';

// =========================================================================
// 7. בקר האפליקציה (PulseDuoApp v6.4.0 — הקשחת סנכרון, לוח חכם, משימות חוזרות, ארנק ואבטחה)
// =========================================================================
const CLOUD_SECRET_KEY = 'ra_v6_cloud_secret';
const RECURRENCE_LABELS = { weekly: 'כל שבוע', monthly: 'כל חודש', yearly: 'כל שנה' };

function sanitizeCloudSecret(raw = '') {
  return String(raw || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
}

function buildFirebaseRulesForSecret(secret = '') {
  const clean = sanitizeCloudSecret(secret);
  const pathKey = clean ? `ronen_adi_v4_${clean}` : 'ronen_adi_v4';
  return JSON.stringify({
    rules: {
      '.read': false,
      '.write': false,
      [pathKey]: { '.read': true, '.write': true }
    }
  }, null, 2);
}

function generateRandomSecretToken() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  try {
    const arr = new Uint8Array(12);
    crypto.getRandomValues(arr);
    for (let i = 0; i < arr.length; i++) out += chars[arr[i] % chars.length];
  } catch {
    for (let i = 0; i < 12; i++) out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function normTaskWithMeta(raw = {}, actor = 'ronen') {
  const base = normTask(raw, actor);
  const rec = ['weekly', 'monthly', 'yearly'].includes(raw?.recurrence) ? raw.recurrence : '';
  return rec ? { ...base, recurrence: rec } : { ...base, recurrence: '' };
}

function normWorkScheduleWithOverrides(raw = {}, partnerId = 'ronen') {
  const base = normWorkSchedule(raw, partnerId);
  const overrides = {};
  if (raw && raw.overrides && typeof raw.overrides === 'object') {
    for (const [dt, arr] of Object.entries(raw.overrides)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) continue;
      if (Array.isArray(arr)) {
        overrides[dt] = arr
          .map(b => ({
            start: /^\d{2}:\d{2}$/.test(String(b?.start || '')) ? String(b.start) : '',
            end: /^\d{2}:\d{2}$/.test(String(b?.end || '')) ? String(b.end) : ''
          }))
          .filter(b => {
            const sm = timeToMin(b.start), em = timeToMin(b.end);
            return sm !== null && em !== null && em > sm;
          })
          .slice(0, 3);
      }
    }
  }
  return { ...base, overrides };
}

function computeNextRecurrenceDate(isoDate, recurrence) {
  const baseIso = /^\d{4}-\d{2}-\d{2}$/.test(String(isoDate || '')) ? String(isoDate) : todayISO(0);
  if (recurrence === 'weekly') return addDaysISO(baseIso, 7);
  const d = parseLocalDate(baseIso) || new Date();
  if (recurrence === 'monthly') {
    const y = d.getFullYear(), m = d.getMonth() + 1, day = d.getDate();
    const targetY = y + Math.floor(m / 12), targetM = m % 12;
    const maxDay = new Date(targetY, targetM + 1, 0).getDate();
    return isoFromDate(new Date(targetY, targetM, Math.min(day, maxDay), 12, 0, 0, 0));
  }
  if (recurrence === 'yearly') {
    const targetY = d.getFullYear() + 1, targetM = d.getMonth(), day = d.getDate();
    const maxDay = new Date(targetY, targetM + 1, 0).getDate();
    return isoFromDate(new Date(targetY, targetM, Math.min(day, maxDay), 12, 0, 0, 0));
  }
  return addDaysISO(baseIso, 7);
}

function adjustShoppingItemQty(title = '', delta = 1) {
  const clean = String(title || '').trim();
  if (!clean) return clean;
  // Leading number + measurement unit (e.g. "2 קילו עוף", "1.5 ליטר חלב") -> adjust number, keep unit
  const mUnit = clean.match(/^(\d+(?:\.\d+)?)\s+((?:קילו|ק"ג|ק״ג|קג|גרם|ליטר|מ"ל|מ״ל|מל)\b.*)$/);
  if (mUnit) {
    const cur = parseFloat(mUnit[1]);
    const step = Number.isInteger(cur) ? delta : delta * 0.5;
    const next = Math.max(0.5, +(cur + step).toFixed(2));
    return `${next} ${mUnit[2].trim()}`;
  }
  // Leading plain integer count (e.g. "2 חלב") -> increment/decrement, drop "1"
  const m = clean.match(/^(\d+)\s+(.+)$/);
  if (m && !/^(?:%|אחוז)/.test(m[2])) {
    const cur = parseInt(m[1], 10);
    const rest = m[2].trim();
    const next = cur + delta;
    return next <= 1 ? rest : `${next} ${rest}`;
  }
  if (delta > 0) return `${1 + delta} ${clean}`;
  return clean;
}

function csvCell(val) {
  const s = String(val ?? '').replace(/\r?\n/g, ' ');
  return /[",;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

async function shareOrDownloadTextFile(content, filename, mimeType = 'application/json;charset=utf-8', shareTitle = 'Pulse Duo') {
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isIOS && typeof File !== 'undefined' && navigator.share && navigator.canShare) {
    try {
      const file = new File([content], filename, { type: mimeType });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: shareTitle });
        return { ok: true, mode: 'share' };
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return { ok: true, mode: 'cancelled' };
    }
  }
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 5000);
  return { ok: true, mode: 'download' };
}

export class PulseDuoApp {
  constructor() {
    const safeObj = (key, fb = {}) => {
      try {
        const v = JSON.parse(localStorage.getItem(key) || 'null');
        return v && typeof v === 'object' && !Array.isArray(v) ? v : fb;
      } catch {
        return fb;
      }
    };
    const safeArr = (key, fb = []) => {
      try {
        const v = JSON.parse(localStorage.getItem(key) || 'null');
        return Array.isArray(v) ? v : fb;
      } catch {
        return fb;
      }
    };

    this.user = localStorage.getItem(KEYS.USER) || 'ronen';
    this.cloudUrl = (localStorage.getItem(KEYS.CLOUD) || '').replace(/\/$/, '');
    this.cloudSecret = sanitizeCloudSecret(localStorage.getItem(CLOUD_SECRET_KEY) || '');
    this._dirtyKeys = new Set();
    this.darkMode = localStorage.getItem(KEYS.THEME) === 'dark';
    this.cloudStatus = this.cloudUrl ? 'connecting' : 'offline';
    this.cloudAuthAlerted = false;
    this.lastSwUpdateCheck = 0;

    this.settings = { ...DEFAULT_SETTINGS, ...safeObj(KEYS.SETTINGS, {}) };
    if (!this.settings.rates) this.settings.rates = { ...DEFAULT_SETTINGS.rates };

    this.visuals = { ...DEFAULT_VISUALS, ...safeObj(KEYS.VISUALS, {}) };

    const savedStart = localStorage.getItem(KEYS.START_TAB);
    this.startTab = ['hub', 'home', 'shopping', 'wallet', 'calendar', 'travel'].includes(savedStart) ? savedStart : 'hub';
    this.hubTiles = { ...DEFAULT_HUB_TILES, ...safeObj(KEYS.HUB_TILES, {}) };

    const savedCalOpts = safeObj(KEYS.CAL_OPTS, {});
    this.calOpts = { showTasks: Boolean(savedCalOpts.showTasks), who: ['all', 'ronen', 'adi', 'both'].includes(savedCalOpts.who) ? savedCalOpts.who : 'all' };

    this.tab = this.startTab;
    this.setupMode = false;
    this.pendingDeepLink = null;
    this._isBodyLocked = false;
    this._scrollLockY = 0;

    this.expandedTaskId = null;
    this.showDoneSection = false;
    this.showSearchBar = false;
    this.showSettledHistory = false;
    this.showToolsAudit = false;
    this.showExpMore = false;
    this.showTaskMore = false;
    this.shopIconPickerId = null;
    this.shopSuggestIdx = -1;
    this.shopHistory = safeArr(KEYS.SHOP_HISTORY, []);
    this.shopStatsMap = {};
    this.editShopRegulars = false;
    this.shopMode = localStorage.getItem(KEYS.SHOP_MODE) === '1';
    this.shopGroupByAisle = localStorage.getItem(KEYS.SHOP_GROUP_BY_AISLE) !== '0';
    this.shopModeShowCart = false;
    this.shopModeShowForgot = false;
    this.shopModeAddOpen = false;
    this.wakeLockSentinel = null;
    this.wakeLockActive = false;

    this.peekActive = false;
    this.peekKey = null;
    this.peekOpenedAt = 0;
    this._peekPointerDown = false;
    this._peekHoldReleaseTimer = null;
    this._sheetOpenedAt = 0;
    this._suppressClickTimer = null;
    this._sheetsLoaded = false;
    this._sheetsPromise = null;
    this._origRenderSheet = null;
    this._swReg = null;
    this._swUpdateNotified = false;
    this.toolsTab = 'general';
    this.settleDraft = null;
    this.activeVoice = null;

    this.aiKeys = (() => {
      const m = safeObj(KEYS.AI_KEYS, {});
      const legacyGem = (localStorage.getItem(KEYS.GEMINI_KEY) || '').trim();
      if (legacyGem && !m.gemini) m.gemini = legacyGem;
      return { groq: String(m.groq || '').trim(), gemini: String(m.gemini || '').trim(), openrouter: String(m.openrouter || '').trim() };
    })();
    const savedProv = localStorage.getItem(KEYS.AI_PROVIDER);
    this.aiProvider = AI_PROVIDERS[savedProv] ? savedProv : (this.aiKeys.groq ? 'groq' : this.aiKeys.gemini ? 'gemini' : this.aiKeys.openrouter ? 'openrouter' : 'groq');
    this.aiThinkingText = '';
    this.geminiKey = this.aiKeys.gemini;
    this.geminiModels = FastAIEngine.getStoredModelsFor(this.aiProvider);
    this.aiBusy = false;
    this.aiBrief = null;
    this.aiBriefLoading = false;
    this.aiBriefError = '';
    this.aiTestDiag = null;
    this.suppressNextClick = false;

    this.fxCache = FxEngine.loadCache();
    this.fxRefreshing = false;
    this.tripsMap = {};
    this.tripExpensesMap = {};
    this.currentTripId = '';
    this.travelView = 'hub';
    this.showTripDoneTasks = false;
    this.explicitTabFromUrl = false;
    this.userNavigated = false;
    this.showTripExpMore = false;
    this.tripExpenseDraft = null;
    this.editingTripExpense = null;
    this.editingTrip = null;
    this.confirmDelTripId = null;
    this.confirmDelTripTimer = null;
    this.lastCalcTouchTs = 0;
    this.fxConv = { currency: 'EUR', foreignStr: '', ilsStr: '', lastSide: 'foreign', usePoolRate: false };
    this.tripChecklistDraft = null;
    this.tripFinishDraft = null;

    this.taskFilters = { q: '', who: 'all', category: 'all', radarOnly: false };
    this.walletTab = 'open';
    this.walletMonth = todayISO(0).slice(0, 7);
    this.walletSearch = '';
    this.showWalletSearch = false;
    this.freeSlotsFilter = 'all';
    this.editingShopId = null;
    this.dayShiftOverrideDate = '';
    this.dayShiftOverrideDraft = null;

    // Calendar state (v6.0 / v6.2)
    this.eventsMap = {};
    this.workSchedules = {
      ronen: normWorkScheduleWithOverrides({}, 'ronen'),
      adi: normWorkScheduleWithOverrides({}, 'adi')
    };
    this.calViewMode = 'week';
    this.calAnchorDate = todayISO(0);
    this.calSelectedDate = todayISO(0);
    this.calEventDraft = null;
    this.editingEventId = null;
    this.workScheduleDraft = null;
    this.workScheduleTab = 'adi';

    this.sheet = null;
    this.quickMode = 'task';
    this.quickTaskDraft = this.freshTaskDraft();
    this.quickExpenseDraft = this.freshExpenseDraft();
    this.editingTask = null;
    this.editingExpense = null;
    this.waRawInput = '';
    this.waDrafts = [];
    this.waShareMode = 'adi_focus';

    this.tasksMap = {};
    this.expensesMap = {};
    this.shoppingMap = {};
    this.auditMap = {};
    this.saveTimer = null;

    this.loadLocalState();
    this.applyTheme();
    this.checkUrlParams();

    if (!this.explicitTabFromUrl && !this.pendingDeepLink && this.shopMode) {
      this.tab = 'shopping';
      document.body.classList.add('is-shop-mode');
    } else {
      if (this.explicitTabFromUrl && this.tab !== 'shopping') {
        this.shopMode = false;
        localStorage.removeItem(KEYS.SHOP_MODE);
      }
      if (!this.explicitTabFromUrl && this.activeTrip) {
        this.tab = 'travel';
        this.travelView = 'hub';
        this.currentTripId = this.activeTrip.id;
      }
    }

    this.cloud = new CloudSyncEngine(this);
    this.bindEvents();
    this.renderAll();
    document.getElementById('boot-inline-css')?.remove();

    if (this.shopMode && this.tab === 'shopping') this.acquireWakeLock();
    if (this.pendingDeepLink) this.executeDeepLink(this.pendingDeepLink);

    // Defer network/SW/lazy-module work until right after first paint for instant launch feel
    const postPaint = () => {
      if (this.cloudUrl) this.cloud.connect();
      this.registerServiceWorker();
      this.refreshFxRates(false);
      this.preloadSheets();
      setTimeout(() => AlertEngine.checkBrowserNotifications(this.tasksList, this.settings), 1600);
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => setTimeout(postPaint, 0));
    } else {
      setTimeout(postPaint, 0);
    }

    // Single consolidated visibility & 1-minute heartbeat (replaces 3 duplicate listeners + 2 intervals)
    document.addEventListener('visibilitychange', () => {
      document.documentElement.classList.toggle('amb-paused', document.hidden);
      if (document.hidden && (this.saveTimer || this._dirtyKeys.size)) {
        this.saveLocalImmediate(true);
      }
      if (document.visibilityState === 'visible') {
        if (this.visuals.autoDayNight) this.applyTheme();
        this.syncLiveSkyAndClock();
        AlertEngine.checkBrowserNotifications(this.tasksList, this.settings);
        if (this.tab === 'shopping' && this.shopMode) this.acquireWakeLock();
        if (this._swReg && Date.now() - this.lastSwUpdateCheck > 900000) {
          this.lastSwUpdateCheck = Date.now();
          this._swReg.update().catch(() => {});
        }
      }
    });
    setInterval(() => {
      if (document.hidden) return;
      if (this.visuals.autoDayNight) this.applyTheme();
      this.syncLiveSkyAndClock();
      AlertEngine.checkBrowserNotifications(this.tasksList, this.settings);
    }, 60000);
  }

  preloadSheets() {
    if (this._sheetsLoaded || this._sheetsPromise) return this._sheetsPromise;
    const load = () => this.ensureSheetsLoaded().catch(() => {});
    if (typeof requestIdleCallback === 'function') requestIdleCallback(load, { timeout: 1200 });
    else setTimeout(load, 140);
  }

  ensureSheetsLoaded() {
    if (this._sheetsLoaded) return Promise.resolve(true);
    if (this._sheetsPromise) return this._sheetsPromise;
    this._sheetsPromise = import(`./sheets.js?v=${APP_VERSION}`).then(mod => {
      if (mod && mod.sheetsMethods) {
        const {
          renderSheet: origRenderSheet,
          buildToolsSheet: _legacyTools,
          getEffectiveTripExpenseRate: _legacyRate,
          ...rest
        } = mod.sheetsMethods;
        Object.assign(PulseDuoApp.prototype, rest);
        this._origRenderSheet = origRenderSheet;
        this._installV64SheetWrappers();
      }
      this._sheetsLoaded = true;
      return true;
    }).catch(err => {
      this._sheetsPromise = null;
      throw err;
    });
    return this._sheetsPromise;
  }

  getEffectiveTripExpenseRate(trip, td) {
    if (!td || td.currency === 'ILS') return { rate: 1, date: todayISO(0), label: 'שקל' };
    const manual = parseFloat(td.customRateStr);
    if (manual > 0) return { rate: manual, date: td.date || todayISO(0), label: 'שער ידני' };
    if (trip && td.paymentMethod === 'shared_pool' && td.currency === trip.currency) {
      const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
      if (sum.pool.depositedCents > 0 && sum.pool.weightedRate > 0) {
        return { rate: sum.pool.weightedRate, date: todayISO(0), label: 'שער קופה' };
      }
    }
    const fx = FxEngine.getRate(this.fxCache, td.currency);
    return { rate: fx.rate, date: fx.date || todayISO(0), label: fx.isFallback ? 'שער משוער' : `שער ${fx.date.slice(5).replace('-', '/')}` };
  }

  notifyUpdateReady() {
    if (this._swUpdateNotified) return;
    this._swUpdateNotified = true;
    this.toast('✨ גרסה חדשה ירדה ברקע', 'indigo', {
      label: '🔄 רענן עכשיו',
      onClick: () => {
        if ('serviceWorker' in navigator && this._swReg?.waiting) {
          let reloaded = false;
          navigator.serviceWorker.addEventListener('controllerchange', () => {
            if (!reloaded) { reloaded = true; location.reload(); }
          }, { once: true });
          this._swReg.waiting.postMessage({ type: 'SKIP_WAITING' });
          setTimeout(() => { if (!reloaded) { reloaded = true; location.reload(); } }, 650);
        } else {
          location.reload();
        }
      }
    }, 12000);
  }

  registerServiceWorker() {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.addEventListener('message', ev => {
        const d = ev && ev.data;
        if (d && d.type === 'PD_UPDATE_READY') this.notifyUpdateReady();
      });
      navigator.serviceWorker.register('./sw.js').then(reg => {
        this._swReg = reg;
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && navigator.serviceWorker.controller) {
              this.notifyUpdateReady();
            }
          });
        });
      }).catch(() => {});
    }
  }

  syncBodyScrollLock() {
    const shouldLock = Boolean(this.sheet || this.peekActive);
    if (shouldLock && !this._isBodyLocked) {
      this._scrollLockY = window.scrollY || document.documentElement.scrollTop || 0;
      document.body.style.top = `-${this._scrollLockY}px`;
      document.body.classList.add('modal-open');
      this._isBodyLocked = true;
    } else if (!shouldLock && this._isBodyLocked) {
      document.body.classList.remove('modal-open');
      document.body.style.top = '';
      this._isBodyLocked = false;
      window.scrollTo(0, this._scrollLockY);
    }
  }

  freshTaskDraft(over = {}) {
    return {
      rawInput: '', assignee: 'both', category: 'home', priority: 'medium',
      dueDate: '', dueTime: '', remindLead: this.settings.alertLeadDays,
      estimatedBudget: 0, tripId: '', recurrence: '',
      touched: { date: false, time: false, assignee: false, category: false, priority: false },
      ...over
    };
  }

  freshExpenseDraft(over = {}) {
    return {
      title: '', amountStr: '', currency: 'ILS', paymentMethod: 'personal',
      paidBy: this.user === 'adi' ? 'adi' : 'ronen', splitType: 'equal',
      customRonenStr: '', customAdiStr: '', category: 'shopping', date: todayISO(0), linkedTaskId: '',
      ...over
    };
  }

  freshCalEventDraft(over = {}) {
    return {
      id: '',
      title: '',
      who: 'both',
      date: this.calSelectedDate || todayISO(0),
      endDate: this.calSelectedDate || todayISO(0),
      allDay: false,
      startTime: '18:00',
      endTime: '19:00',
      category: 'other',
      location: '',
      notes: '',
      ...over
    };
  }

  loadLocalState() {
    const safeParse = (k, fb = null) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? fb; } catch { return fb; } };
    const st = safeParse(KEYS.TASKS);
    const se = safeParse(KEYS.EXPENSES);
    const ss = safeParse(KEYS.SHOPPING);
    const sst = safeParse(KEYS.SHOP_STATS);
    const str = safeParse(KEYS.TRIPS);
    const ste = safeParse(KEYS.TRIP_EXPENSES);
    const sev = safeParse(KEYS.EVENTS);
    const sws = safeParse(KEYS.WORK_SCHEDULE);
    const sa = safeParse(KEYS.AUDIT);

    if (st && typeof st === 'object') Object.values(st).forEach(t => { const nt = normTaskWithMeta(t, this.user); this.tasksMap[nt.id] = nt; });
    else if (!localStorage.getItem(KEYS.MIGRATED_LOCAL)) {
      const leg = safeParse(KEYS.LEGACY_TASKS);
      if (Array.isArray(leg) && leg.length) leg.forEach(t => { const nt = normTaskWithMeta(t, this.user); this.tasksMap[nt.id] = nt; });
      else this.seedTasks().forEach(t => { this.tasksMap[t.id] = t; });
      localStorage.setItem(KEYS.MIGRATED_LOCAL, '1');
    }
    if (se && typeof se === 'object') Object.values(se).forEach(e => { const ne = normExpense(e); this.expensesMap[ne.id] = ne; });
    if (ss && typeof ss === 'object') Object.values(ss).forEach(s => { const ns = normShoppingItem(s, this.user); this.shoppingMap[ns.id] = ns; });
    if (sst && typeof sst === 'object') Object.entries(sst).forEach(([k, v]) => { if (v) { const ns = normShopStat(v, k); this.shopStatsMap[ns.id] = ns; } });
    if (str && typeof str === 'object') Object.values(str).forEach(tr => { const nt = normTrip(tr, this.user); this.tripsMap[nt.id] = nt; });
    if (ste && typeof ste === 'object') Object.values(ste).forEach(te => { const nte = normTripExpense(te, this.user); this.tripExpensesMap[nte.id] = nte; });
    if (sev && typeof sev === 'object') Object.values(sev).forEach(ev => { if (ev) { const nev = normCalendarEvent(ev, this.user); this.eventsMap[nev.id] = nev; } });
    if (sws && typeof sws === 'object') {
      if (sws.ronen) this.workSchedules.ronen = normWorkScheduleWithOverrides(sws.ronen, 'ronen');
      if (sws.adi) this.workSchedules.adi = normWorkScheduleWithOverrides(sws.adi, 'adi');
    }
    if (sa && typeof sa === 'object') this.auditMap = sa;
    if (!st) this.saveLocal();
  }

  seedTasks() {
    return [
      normTask({ id: 'welcome_rabbi', title: 'חיפוש ותיאום רב לחתונה', category: 'wedding', assignee: 'both', priority: 'high', dueDate: todayISO(3), notes: 'בדיקת צהר / רב מוסמך' }),
      normTask({ id: 'welcome_tami4', title: 'תזכורת לביטול מנוי שנתי תמי 4', category: 'bills', assignee: 'ronen', priority: 'medium', dueDate: '2027-01-03', dueTime: '10:00', notes: 'המנוי השנתי מסתיים ב-8.1.2027' })
    ];
  }

  get tasksList() { return Object.values(this.tasksMap); }
  get expensesList() { return Object.values(this.expensesMap).sort((a, b) => (b.date + b.updatedAt).localeCompare(a.date + a.updatedAt)); }
  get shoppingList() {
    return Object.values(this.shoppingMap).sort((a, b) => {
      if (a.checked !== b.checked) return a.checked ? 1 : -1;
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    });
  }
  get eventsList() {
    return Object.values(this.eventsMap).sort((a, b) => (a.date + (a.allDay ? '00:00' : (a.startTime || '23:59'))).localeCompare(b.date + (b.allDay ? '00:00' : (b.startTime || '23:59'))));
  }
  get tripsList() {
    const order = { active: 0, planning: 1, archived: 2 };
    return Object.values(this.tripsMap).sort((a, b) => {
      const oa = order[a.status] ?? 9, ob = order[b.status] ?? 9;
      if (oa !== ob) return oa - ob;
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    });
  }
  get activeTrip() { return this.tripsList.find(t => t.status === 'active') || null; }
  get selectedTrip() {
    if (this.currentTripId && this.tripsMap[this.currentTripId]) return this.tripsMap[this.currentTripId];
    return this.activeTrip || this.tripsList[0] || null;
  }
  get tripExpensesList() { return Object.values(this.tripExpensesMap).sort((a, b) => (b.date + (b.createdAt || b.updatedAt)).localeCompare(a.date + (a.createdAt || a.updatedAt))); }
  get auditList() { return Object.values(this.auditMap).sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 60); }
  get activeAIKey() { return String(this.aiKeys?.[this.aiProvider] || '').trim(); }
  get hasAnyAIKey() { return Boolean(this.aiKeys?.groq || this.aiKeys?.gemini || this.aiKeys?.openrouter); }
  get aiConfig() { return { provider: this.aiProvider, keys: this.aiKeys, model: this.settings.aiModel || 'auto' }; }
  get calSurfaceClass() {
    const vis = this.resolveActiveVisuals();
    return (this.visuals.darkCalendar || vis.isDark) ? 'cal-surface-dark' : 'cal-surface-light';
  }

  saveLocal(...keys) {
    if (keys.length) {
      for (const k of keys) this._dirtyKeys.add(k);
    } else {
      this._dirtyKeys.add('__all__');
    }
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveLocalImmediate(true);
    }, 120);
  }

  saveLocalImmediate(onlyDirty = false) {
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    const writeAll = !onlyDirty || this._dirtyKeys.has('__all__') || this._dirtyKeys.size === 0;
    const should = (k) => writeAll || this._dirtyKeys.has(k);
    const writers = [
      ['tasks', () => localStorage.setItem(KEYS.TASKS, JSON.stringify(this.tasksMap))],
      ['expenses', () => localStorage.setItem(KEYS.EXPENSES, JSON.stringify(this.expensesMap))],
      ['shopping', () => localStorage.setItem(KEYS.SHOPPING, JSON.stringify(this.shoppingMap))],
      ['shop_history', () => localStorage.setItem(KEYS.SHOP_HISTORY, JSON.stringify(this.shopHistory.slice(0, 150)))],
      ['shop_stats', () => localStorage.setItem(KEYS.SHOP_STATS, JSON.stringify(this.shopStatsMap))],
      ['trips', () => localStorage.setItem(KEYS.TRIPS, JSON.stringify(this.tripsMap))],
      ['trip_expenses', () => localStorage.setItem(KEYS.TRIP_EXPENSES, JSON.stringify(this.tripExpensesMap))],
      ['events', () => localStorage.setItem(KEYS.EVENTS, JSON.stringify(this.eventsMap))],
      ['work_schedule', () => localStorage.setItem(KEYS.WORK_SCHEDULE, JSON.stringify(this.workSchedules))],
      ['cal_opts', () => localStorage.setItem(KEYS.CAL_OPTS, JSON.stringify(this.calOpts))],
      ['visuals', () => localStorage.setItem(KEYS.VISUALS, JSON.stringify(this.visuals))],
      ['audit', () => localStorage.setItem(KEYS.AUDIT, JSON.stringify(this.auditMap))],
      ['settings', () => localStorage.setItem(KEYS.SETTINGS, JSON.stringify(this.settings))],
      ['start_tab', () => localStorage.setItem(KEYS.START_TAB, this.startTab)],
      ['hub_tiles', () => localStorage.setItem(KEYS.HUB_TILES, JSON.stringify(this.hubTiles))]
    ];
    const runWrites = () => {
      for (const [k, fn] of writers) {
        if (should(k)) fn();
      }
    };
    try {
      runWrites();
      this._dirtyKeys.clear();
    } catch {
      // QuotaExceededError recovery: prune oldest audit entries & retry once
      try {
        const recent = Object.values(this.auditMap).sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 15);
        this.auditMap = {};
        for (const a of recent) this.auditMap[a.id] = a;
        runWrites();
        this._dirtyKeys.clear();
      } catch {}
    }
  }

  resolveActiveVisuals() {
    const v = this.visuals || DEFAULT_VISUALS;
    if (!v.autoDayNight) {
      const forceDark = v.bg === 'night';
      return { bg: v.bg || 'classic', isDark: forceDark ? true : this.darkMode };
    }
    const hr = new Date().getHours();
    if (hr >= 6 && hr < 9) return { bg: 'sunrise', isDark: false };
    if (hr >= 9 && hr < 17) return { bg: v.dayBg || 'beach', isDark: false };
    if (hr >= 17 && hr < 20) return { bg: 'sunset', isDark: false };
    return { bg: 'night', isDark: true };
  }

  applyTheme() {
    const { bg, isDark } = this.resolveActiveVisuals();
    const root = document.documentElement;
    root.classList.toggle('dark', isDark);
    root.dataset.bg = bg;
    root.classList.toggle('amb-anim', Boolean(this.visuals.animateBg));
    root.classList.toggle('amb-paused', Boolean(document.hidden));

    const metaColors = {
      classic: isDark ? '#0b1120' : '#f3f5fa',
      sunrise: isDark ? '#161426' : '#ffdfc2',
      beach: isDark ? '#061826' : '#bae6fd',
      forest: isDark ? '#061813' : '#d1fae5',
      sunset: isDark ? '#180d28' : '#f9a8d4',
      night: '#050918'
    };
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', metaColors[bg] || metaColors.classic);
    this.syncLiveSkyAndClock();
  }

  syncLiveSkyAndClock() {
    const now = new Date();
    const mins = now.getHours() * 60 + now.getMinutes();
    const root = document.documentElement;

    // 1. Subtle real-time celestial arc (Sun 06:00-19:30, Moon 19:30-06:00) via 2 CSS vars
    const isDayWindow = mins >= 360 && mins <= 1170;
    const progress = isDayWindow
      ? (mins - 360) / 810
      : (mins > 1170 ? (mins - 1170) / 630 : (mins + 270) / 630);
    const clamped = Math.max(0, Math.min(1, progress));
    const shiftX = Math.round((clamped - 0.5) * 44);
    const shiftY = Math.round(-Math.sin(clamped * Math.PI) * 18);
    root.style.setProperty('--cel-shift-x', `${shiftX}px`);
    root.style.setProperty('--cel-shift-y', `${shiftY}px`);

    // 2. Midnight date rollover -> refresh "today" highlight & calendar anchor
    const todayStr = todayISO(0);
    if (this._lastClockDay && this._lastClockDay !== todayStr) {
      if (this.calSelectedDate === this._lastClockDay) this.calSelectedDate = todayStr;
      if (this.calAnchorDate === this._lastClockDay) this.calAnchorDate = todayStr;
      this._lastClockDay = todayStr;
      this.renderMainPreservingFocus();
      return;
    }
    this._lastClockDay = todayStr;

    // 3. Live 1-minute calendar radar line update (mounts at 06:00, hides after 23:30)
    const inCalWindow = mins >= CAL_START_MIN && mins <= CAL_END_MIN;
    const radarEls = document.querySelectorAll('.cal-now-global, .cal-now-line');
    if (inCalWindow) {
      if (!radarEls.length && (this.tab === 'hub' || this.tab === 'calendar') && document.querySelector('.cal-day-col.is-today')) {
        this.renderMainPreservingFocus();
        return;
      }
      const pct = `${CalendarEngine.minToPct(mins)}%`;
      radarEls.forEach(el => {
        el.style.display = '';
        el.style.top = pct;
      });
    } else if (radarEls.length) {
      radarEls.forEach(el => {
        el.style.display = 'none';
      });
    }
  }

  getBaseAppUrl() { return `${window.location.origin}${window.location.pathname}`; }

  buildInstallLink(forUser) {
    const params = new URLSearchParams();
    params.set('setup', '1');
    if (this.cloudUrl) params.set('cloud', this.cloudUrl);
    if (this.cloudSecret) params.set('secret', this.cloudSecret);
    if (forUser === 'ronen' || forUser === 'adi') params.set('user', forUser);
    return `${this.getBaseAppUrl()}?${params.toString()}`;
  }

  checkUrlParams() {
    const sp = new URLSearchParams(window.location.search);
    const c = sp.get('cloud'), sec = sp.get('secret'), u = sp.get('user'), setup = sp.get('setup') === '1';
    const reqTab = sp.get('tab'), reqNew = sp.get('new'), reqShopMode = sp.get('shopmode') === '1', reqOmni = sp.get('omni');
    const reqTitle = sp.get('merchant') || sp.get('title') || sp.get('item') || '';
    const reqAmount = sp.get('amount') || '', reqCurr = sp.get('currency') || sp.get('curr') || '';
    const reqCard = sp.get('card') || '', reqTarget = sp.get('target') || 'auto';
    const standalone = isStandaloneMode();

    let cloudJustSaved = false;
    if (c) {
      const decoded = decodeURIComponent(c).replace(/\/$/, '');
      if (decoded && decoded !== this.cloudUrl) cloudJustSaved = true;
      this.cloudUrl = decoded;
      localStorage.setItem(KEYS.CLOUD, this.cloudUrl);
    }
    if (sec !== null) {
      const cleanSec = sanitizeCloudSecret(decodeURIComponent(sec));
      if (cleanSec !== this.cloudSecret) cloudJustSaved = true;
      this.cloudSecret = cleanSec;
      if (cleanSec) localStorage.setItem(CLOUD_SECRET_KEY, cleanSec);
      else localStorage.removeItem(CLOUD_SECRET_KEY);
    }
    if (u === 'ronen' || u === 'adi') {
      this.user = u;
      localStorage.setItem(KEYS.USER, this.user);
    }
    if (['hub', 'home', 'shopping', 'wallet', 'calendar', 'travel'].includes(reqTab)) {
      this.tab = reqTab;
      this.explicitTabFromUrl = true;
    }
    if (reqOmni !== null || reqNew === 'omni') {
      this.pendingDeepLink = { mode: 'omni', title: reqOmni || reqTitle };
      this.tab = 'hub'; this.explicitTabFromUrl = true;
    } else if (reqNew === 'shopmode' || (reqTab === 'shopping' && reqShopMode)) {
      this.pendingDeepLink = { mode: 'shopmode' };
      this.tab = 'shopping'; this.explicitTabFromUrl = true;
    } else if (['task', 'expense', 'shopping', 'trip-expense', 'auto-expense', 'event'].includes(reqNew)) {
      this.pendingDeepLink = { mode: reqNew, title: reqTitle, amount: reqAmount, currency: reqCurr, card: reqCard, target: reqTarget };
      this.explicitTabFromUrl = true;
    }
    if (setup && !standalone) this.setupMode = true;

    const keepPersistent = setup || standalone;
    const nextParams = new URLSearchParams();
    if (keepPersistent) {
      if (setup) nextParams.set('setup', '1');
      if (this.cloudUrl && sp.has('cloud')) nextParams.set('cloud', this.cloudUrl);
      if (this.cloudSecret && sp.has('secret')) nextParams.set('secret', this.cloudSecret);
      if (sp.has('user') && (u === 'ronen' || u === 'adi')) nextParams.set('user', u);
    }
    const nextSearch = nextParams.toString();
    const nextUrl = nextSearch ? `${window.location.pathname}?${nextSearch}` : window.location.pathname;
    if (window.location.search !== (nextSearch ? `?${nextSearch}` : '')) window.history.replaceState({}, '', nextUrl);
    if (cloudJustSaved && !this.setupMode) setTimeout(() => this.toast('חיבור הענן נשמר אוטומטית! ☁️', 'emerald'), 250);
  }

  executeDeepLink(dl) {
    this.pendingDeepLink = null;
    if (!dl) return;
    if (dl.mode === 'omni') {
      this.tab = 'hub'; this.renderHeader(); this.renderMain(); this.renderNav();
      if (dl.title && dl.title.trim()) this.submitOmniInput(dl.title.trim(), 'auto');
      else this.openQuickSheet('task');
      return;
    }
    if (dl.mode === 'event') {
      this.tab = 'calendar'; this.renderHeader(); this.renderMain(); this.renderNav();
      this.openCalEventSheet({ title: dl.title || '' });
      return;
    }
    if (dl.mode === 'task') {
      this.openQuickSheet('task');
      if (dl.title) this.ensureSheetsLoaded().then(() => setTimeout(() => { const inp = document.getElementById('qa-task-input'); if (inp) { inp.value = dl.title; this.updateQuickTaskNLP?.(dl.title); } }, 60)).catch(() => {});
    } else if (dl.mode === 'expense') {
      this.quickMode = 'expense'; this.showExpMore = false;
      this.quickExpenseDraft = this.freshExpenseDraft({ title: dl.title || '', amountStr: dl.amount || '' });
      this.sheet = 'quick-add'; this.renderSheet();
    } else if (dl.mode === 'trip-expense') {
      const trip = this.selectedTrip;
      if (trip) { this.currentTripId = trip.id; this.openTripExpenseSheet(trip.id, { title: dl.title || '', amountStr: dl.amount || '' }); }
      else { this.tab = 'travel'; this.renderHeader(); this.renderMain(); this.renderNav(); }
    } else if (dl.mode === 'auto-expense') {
      this.executeAutoExpense(dl);
    } else if (dl.mode === 'shopmode') {
      this.startShoppingMode();
    } else if (dl.mode === 'shopping') {
      this.tab = 'shopping'; this.renderHeader(); this.renderMain(); this.renderNav();
      setTimeout(() => { const inp = document.getElementById('shop-add-input'); if (inp) { if (dl.title) inp.value = dl.title; inp.focus(); } }, 50);
    }
  }

  executeAutoExpense(dl = {}) {
    const merchant = String(dl.title || dl.merchant || '').trim();
    const parsed = parseAutoExpenseAmount(dl.amount || '', dl.currency || '');
    const cardHint = parseCardHint(dl.card || '', this.user);
    const targetReq = String(dl.target || 'auto').toLowerCase();
    const useTrip = (targetReq === 'trip' && Boolean(this.selectedTrip)) || (targetReq !== 'home' && Boolean(this.activeTrip));

    if (useTrip) {
      const trip = targetReq === 'trip' ? this.selectedTrip : this.activeTrip;
      this.tab = 'travel'; this.travelView = 'hub'; this.currentTripId = trip.id;
      this.renderHeader(); this.renderMain(); this.renderNav();
      const curr = parsed.currency && TRIP_CURRENCIES[parsed.currency] ? parsed.currency : getTripDefaultCurrency(trip);
      const cat = classifyMerchantCategory(merchant, 'trip');
      const method = cardHint.isJoint ? 'joint_card' : cardHint.isCash ? (trip.cashMode === 'shared_pool' ? 'shared_pool' : 'personal_cash') : 'personal_card';
      this.openTripExpenseSheet(trip.id, { title: merchant, amountStr: parsed.amountStr, currency: curr, category: cat, paymentMethod: method, paidBy: cardHint.isJoint ? 'joint' : cardHint.paidBy });
      const catObj = TRIP_CATEGORIES[cat] || TRIP_CATEGORIES.other;
      const sumTag = parsed.amount > 0 ? `${getCurrSym(curr)}${parsed.amount}` : '';
      this.toast(`🍎 Apple Pay ← ${trip.name}${sumTag ? ' • ' + sumTag : ''}${merchant ? ' • ' + merchant : ''} (${catObj.icon})`, 'indigo');
      return;
    }
    const cat = classifyMerchantCategory(merchant, 'home');
    let curr = parsed.currency || 'ILS', amtStr = parsed.amountStr, fxNote = '';
    if (!['ILS', 'EUR', 'USD'].includes(curr)) {
      if (parsed.amount > 0) {
        const rate = FxEngine.getRate(this.fxCache, curr).rate;
        const ilsVal = Math.round((parsed.amount * rate + Number.EPSILON) * 100) / 100;
        fxNote = ` (${getCurrSym(curr)}${parsed.amount} → ₪${ilsVal})`;
        amtStr = String(ilsVal);
      }
      curr = 'ILS';
    }
    this.quickMode = 'expense'; this.showExpMore = false;
    this.quickExpenseDraft = this.freshExpenseDraft({ title: merchant, amountStr: amtStr, currency: curr, category: cat, paymentMethod: cardHint.isJoint ? 'joint_card' : 'personal', paidBy: cardHint.paidBy });
    this.sheet = 'quick-add'; this.renderSheet(); this.renderNav();
    const catObj = CATEGORIES[cat] || CATEGORIES.other;
    const sym = curr === 'ILS' ? '₪' : curr === 'EUR' ? '€' : '$';
    this.toast(`🍎 Apple Pay ← בית${amtStr ? ' • ' + sym + amtStr : ''}${merchant ? ' • ' + merchant : ''} (${catObj.icon})${fxNote}`, 'emerald');
  }

  notifyCloudAuthError() {
    if (this.cloudAuthAlerted) return;
    this.cloudAuthAlerted = true;
    this.toast('🔒 הרשאת Firebase פגה (401) — יש לעדכן Rules', 'rose', {
      label: '🔧 תקן עכשיו',
      onClick: () => { this.sheet = 'cloud'; this.renderSheet(); }
    }, 9000);
  }

  setCloudStatus(s) {
    const changed = this.cloudStatus !== s;
    this.cloudStatus = s;
    this.syncCloudQueueBadge();
    if (changed && this.sheet === 'cloud') this.renderSheet();
  }

  syncCloudQueueBadge() {
    const s = this.cloudStatus;
    const qLen = this.cloud?.queue?.length || 0;
    const btn = document.getElementById('hdr-cloud-btn');
    const dot = document.getElementById('hdr-cloud-dot');
    const txt = document.getElementById('hdr-cloud-txt');
    const label = s === 'online' ? 'ענן חי' : s === 'connecting' ? 'מתחבר...' : s === 'auth_error' ? '🔒 הרשאת ענן' : s === 'error' ? 'אופליין' : 'חבר ענן';
    const compact = (s === 'online' || s === 'connecting');
    if (btn) {
      btn.classList.toggle('is-compact', compact);
      btn.classList.toggle('has-queue', qLen > 0);
      btn.title = qLen > 0 ? `${label} • ${qLen} שינויים ממתינים לסנכרון` : `סטטוס ענן: ${label}`;
      let qBadge = document.getElementById('hdr-cloud-queue');
      if (qLen > 0) {
        if (!qBadge) {
          qBadge = document.createElement('span');
          qBadge.id = 'hdr-cloud-queue';
          qBadge.className = 'cloud-queue-badge mono';
          btn.appendChild(qBadge);
        }
        qBadge.textContent = `⏳${qLen}`;
      } else if (qBadge) {
        qBadge.remove();
      }
    }
    if (dot) dot.className = `dot dot-${s}`;
    if (txt) txt.textContent = label;
  }

  hydrateFromCloudRoot(root) {
    if (!root || typeof root !== 'object') return;
    const nextTasks = {}, nextExp = {}, nextShop = {}, nextShopStats = {}, nextTrips = {}, nextTripExp = {}, nextEvents = {};
    if (root.tasks && typeof root.tasks === 'object') Object.entries(root.tasks).forEach(([k, v]) => { if (v) { const t = normTaskWithMeta({ ...v, id: v.id || k }, this.user); nextTasks[t.id] = t; } });
    if (root.expenses && typeof root.expenses === 'object') Object.entries(root.expenses).forEach(([k, v]) => { if (v) { const e = normExpense({ ...v, id: v.id || k }); nextExp[e.id] = e; } });
    if (root.shopping && typeof root.shopping === 'object') Object.entries(root.shopping).forEach(([k, v]) => { if (v) { const s = normShoppingItem({ ...v, id: v.id || k }, this.user); nextShop[s.id] = s; } });
    if (root.shop_stats && typeof root.shop_stats === 'object') Object.entries(root.shop_stats).forEach(([k, v]) => { if (v) { const ns = normShopStat({ ...v, id: v.id || k }, k); nextShopStats[ns.id] = ns; } });
    if (root.trips && typeof root.trips === 'object') Object.entries(root.trips).forEach(([k, v]) => { if (v) { const tr = normTrip({ ...v, id: v.id || k }, this.user); nextTrips[tr.id] = tr; } });
    if (root.trip_expenses && typeof root.trip_expenses === 'object') Object.entries(root.trip_expenses).forEach(([k, v]) => { if (v) { const te = normTripExpense({ ...v, id: v.id || k }, this.user); nextTripExp[te.id] = te; } });
    if (root.events && typeof root.events === 'object') Object.entries(root.events).forEach(([k, v]) => { if (v) { const ev = normCalendarEvent({ ...v, id: v.id || k }, this.user); nextEvents[ev.id] = ev; } });
    if (root.work_schedule && typeof root.work_schedule === 'object') {
      if (root.work_schedule.ronen) this.workSchedules.ronen = normWorkScheduleWithOverrides(root.work_schedule.ronen, 'ronen');
      if (root.work_schedule.adi) this.workSchedules.adi = normWorkScheduleWithOverrides(root.work_schedule.adi, 'adi');
    }
    if (root.fx_cache && root.fx_cache.rates && (!this.fxCache.date || (root.fx_cache.date || '') > (this.fxCache.date || ''))) {
      this.fxCache = root.fx_cache; FxEngine.saveCache(this.fxCache);
    }
    this.tasksMap = nextTasks; this.expensesMap = nextExp; this.shoppingMap = nextShop;
    this.shopStatsMap = nextShopStats; this.tripsMap = nextTrips; this.tripExpensesMap = nextTripExp;
    this.eventsMap = nextEvents;
    if (root.audit && typeof root.audit === 'object') {
      const nextAudit = {};
      Object.entries(root.audit).forEach(([k, v]) => { if (v) nextAudit[k] = v; });
      this.auditMap = nextAudit;
    }
    if (!this.userNavigated && !this.explicitTabFromUrl && !this.shopMode && this.tab !== 'travel' && this.activeTrip) {
      this.tab = 'travel'; this.travelView = 'hub'; this.currentTripId = this.activeTrip.id;
      this.saveLocal(); this.renderHeader(); this.renderMain(); this.renderNav();
      return;
    }
    this.saveLocal(); this.renderHeader(); this.renderNav(); this.renderMainPreservingFocus(); this.refreshPeekIfOpen();
  }

  applyCloudStreamDelta(path, data, isPatch) {
    if (path === '/') {
      if (isPatch && data && typeof data === 'object') {
        ['tasks', 'expenses', 'shopping', 'shop_stats', 'trips', 'trip_expenses', 'events', 'work_schedule', 'audit'].forEach(col => {
          if (data[col] !== undefined) this.applyCloudStreamDelta('/' + col, data[col], false);
        });
      } else if (data) this.hydrateFromCloudRoot(data);
      return;
    }
    const parts = path.split('/').filter(Boolean);
    const col = parts[0], id = parts[1];
    if (parts.length === 2 && this.cloud.isEcho(col, id, data)) return;

    if (col === 'work_schedule') {
      if (parts.length === 1 && data && typeof data === 'object') {
        if (data.ronen) this.workSchedules.ronen = normWorkScheduleWithOverrides(data.ronen, 'ronen');
        if (data.adi) this.workSchedules.adi = normWorkScheduleWithOverrides(data.adi, 'adi');
      } else if (parts.length === 2 && (id === 'ronen' || id === 'adi') && data) {
        this.workSchedules[id] = normWorkScheduleWithOverrides(data, id);
      }
      this.saveLocal('work_schedule');
      if (this.tab === 'calendar' || this.tab === 'hub') this.renderMainPreservingFocus();
      return;
    }

    const map = col === 'tasks' ? this.tasksMap : col === 'expenses' ? this.expensesMap : col === 'shopping' ? this.shoppingMap
      : col === 'shop_stats' ? this.shopStatsMap : col === 'trips' ? this.tripsMap : col === 'trip_expenses' ? this.tripExpensesMap
      : col === 'events' ? this.eventsMap : col === 'audit' ? this.auditMap : null;
    if (!map) return;

    const normCol = (val, key) => col === 'tasks' ? normTaskWithMeta({ ...val, id: key }, this.user)
      : col === 'expenses' ? normExpense({ ...val, id: key })
      : col === 'shopping' ? normShoppingItem({ ...val, id: key }, this.user)
      : col === 'shop_stats' ? normShopStat({ ...val, id: key }, key)
      : col === 'trips' ? normTrip({ ...val, id: key }, this.user)
      : col === 'trip_expenses' ? normTripExpense({ ...val, id: key }, this.user)
      : col === 'events' ? normCalendarEvent({ ...val, id: key }, this.user)
      : val;

    if (parts.length === 1) {
      const obj = {};
      if (data && typeof data === 'object') Object.entries(data).forEach(([k, v]) => { if (v) obj[k] = normCol(v, k); });
      if (col === 'tasks') this.tasksMap = obj;
      else if (col === 'expenses') this.expensesMap = obj;
      else if (col === 'shopping') this.shoppingMap = obj;
      else if (col === 'shop_stats') this.shopStatsMap = obj;
      else if (col === 'trips') this.tripsMap = obj;
      else if (col === 'trip_expenses') this.tripExpensesMap = obj;
      else if (col === 'events') this.eventsMap = obj;
      else this.auditMap = obj;
    } else if (parts.length === 2) {
      if (data === null) delete map[id];
      else map[id] = normCol(isPatch && map[id] ? { ...map[id], ...data } : data, id);
    } else if (parts.length >= 3 && map[id]) {
      map[id] = normCol({ ...map[id], [parts[2]]: data }, id);
    }

    this.saveLocal(col);
    if (col === 'audit') return;
    if (col === 'trips') { this.renderHeader(); this.renderNav(); }
    this.renderMainPreservingFocus();
    this.refreshPeekIfOpen();
  }

  logAudit(action, detail = '') {
    const entry = { id: uid('log'), ts: Date.now(), actorId: this.user, actorName: USERS[this.user].name, actorAvatar: USERS[this.user].avatar, action, detail, time: new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }) };
    this.auditMap[entry.id] = entry;
    const sorted = Object.values(this.auditMap).sort((a, b) => (b.ts || 0) - (a.ts || 0));
    if (sorted.length > 65) sorted.slice(65).forEach(o => delete this.auditMap[o.id]);
    this.cloud.atomicWrite('audit', entry.id, entry);
  }

  saveTask(task, verb = 'עדכן/ה משימה') {
    const clean = normTaskWithMeta({ ...task, updatedAt: new Date().toISOString() }, this.user);
    this.tasksMap[clean.id] = clean;
    this.renderMainPreservingFocus();
    this.refreshPeekIfOpen();
    this.logAudit(verb, clean.title);
    this.saveLocal('tasks', 'audit');
    this.cloud.atomicWrite('tasks', clean.id, clean);
  }

  deleteTask(id) {
    const backup = this.tasksMap[id];
    if (!backup) return;
    delete this.tasksMap[id];
    if (this.expandedTaskId === id) this.expandedTaskId = null;
    this.renderMainPreservingFocus();
    this.refreshPeekIfOpen();
    this.logAudit('מחק/ה משימה', backup.title);
    this.saveLocal('tasks', 'audit');
    this.cloud.atomicWrite('tasks', id, null);
    this.toast(`המשימה "${backup.title}" נמחקה`, 'dark', {
      label: '↩️ בטל',
      onClick: () => this.saveTask(backup, 'שחזר/ה משימה')
    });
  }

  saveExpense(exp, verb = 'רשם/ה הוצאה') {
    const clean = normExpense({ ...exp, updatedAt: new Date().toISOString() });
    this.expensesMap[clean.id] = clean;
    this.renderMainPreservingFocus();
    this.refreshPeekIfOpen();
    this.logAudit(verb, `${clean.title} (${formatILS(clean.amountAgorot)})`);
    this.saveLocal('expenses', 'audit');
    this.cloud.atomicWrite('expenses', clean.id, clean);
  }

  deleteExpense(id) {
    const backup = this.expensesMap[id];
    if (!backup) return;
    delete this.expensesMap[id];
    this.renderMainPreservingFocus();
    this.refreshPeekIfOpen();
    this.logAudit('מחק/ה הוצאה', backup.title);
    this.saveLocal('expenses', 'audit');
    this.cloud.atomicWrite('expenses', id, null);
    this.toast(`ההוצאה "${backup.title}" נמחקה`, 'dark', {
      label: '↩️ בטל',
      onClick: () => this.saveExpense(backup, 'שחזר/ה הוצאה')
    });
  }

  saveEvent(ev, verb = 'עדכן/ה אירוע') {
    let rawEv = { ...ev, updatedAt: new Date().toISOString() };
    // Preserve past-midnight endTime (e.g. 21:00 -> 02:00 next day)
    const rawSMin = !rawEv.allDay ? timeToMin(rawEv.startTime) : null;
    const rawEMin = !rawEv.allDay ? timeToMin(rawEv.endTime) : null;
    const isPastMidnight = rawSMin !== null && rawEMin !== null && rawEMin <= rawSMin;
    if (isPastMidnight && (!rawEv.endDate || rawEv.endDate === rawEv.date)) {
      rawEv.endDate = addDaysISO(rawEv.date || todayISO(0), 1);
    }
    const clean = normCalendarEvent(rawEv, this.user);
    if (isPastMidnight && rawEv.endTime) {
      clean.endTime = rawEv.endTime;
      clean.endDate = rawEv.endDate;
    }
    this.eventsMap[clean.id] = clean;
    this.saveLocal('events', 'audit');
    this.renderMainPreservingFocus();
    this.refreshPeekIfOpen();
    if (verb) this.logAudit(verb, `${clean.title} (${formatShortHebDate(clean.date)})`);
    this.cloud.atomicWrite('events', clean.id, clean);
    return clean;
  }

  deleteEvent(id) {
    const backup = this.eventsMap[id];
    if (!backup) return;
    delete this.eventsMap[id];
    this.saveLocal();
    this.renderMainPreservingFocus();
    this.refreshPeekIfOpen();
    this.logAudit('מחק/ה אירוע', backup.title);
    this.saveLocal('events', 'audit');
    this.cloud.atomicWrite('events', id, null);
    this.toast(`האירוע "${backup.title}" נמחק`, 'dark', {
      label: '↩️ בטל',
      onClick: () => this.saveEvent(backup, 'שחזר/ה אירוע')
    });
  }

  saveWorkSchedule(partnerId, sched) {
    const clean = normWorkScheduleWithOverrides({ ...sched, updatedAt: new Date().toISOString() }, partnerId);
    this.workSchedules[partnerId] = clean;
    this._dirtyKeys.add('work_schedule');
    this.saveLocalImmediate(true);
    this.renderMainPreservingFocus();
    this.cloud.atomicWrite('work_schedule', partnerId, clean);
  }

  saveShoppingItem(item, verb = 'עדכן/ה קניות') {
    const clean = normShoppingItem({ ...item, updatedAt: new Date().toISOString() }, this.user);
    this.shoppingMap[clean.id] = clean;
    this.renderMainPreservingFocus();
    this.refreshPeekIfOpen();
    if (verb) this.logAudit(verb, clean.title);
    this.saveLocal('shopping', 'shop_stats', 'shop_history', 'audit');
    this.cloud.atomicWrite('shopping', clean.id, clean);
  }

  rememberShoppingTitle(title) {
    const clean = String(title || '').trim();
    if (!clean || clean.length < 2) return;
    const low = clean.toLowerCase();
    this.shopHistory = [clean, ...this.shopHistory.filter(x => String(x || '').toLowerCase() !== low)].slice(0, 150);
    try { localStorage.setItem(KEYS.SHOP_HISTORY, JSON.stringify(this.shopHistory)); } catch {}
  }

  addShoppingFromText(rawText) {
    const knownSet = new Set();
    SHOPPING_CATALOG.forEach(x => knownSet.add(x.toLowerCase()));
    SHOPPING_STAPLES.forEach(x => knownSet.add(x.toLowerCase()));
    (this.shopHistory || []).forEach(x => { if (x) knownSet.add(String(x).trim().toLowerCase()); });
    Object.values(this.shopStatsMap || {}).forEach(st => { if (st?.title) knownSet.add(st.title.trim().toLowerCase()); });
    const parts = NLPEngine.extractShoppingItems(rawText, knownSet);
    if (!parts.length) return 0;
    let added = 0, skippedDup = 0;
    for (const title of parts) {
      const low = title.toLowerCase();
      if (Object.values(this.shoppingMap).find(x => !x.checked && x.title.trim().toLowerCase() === low)) { skippedDup++; continue; }
      const existingChecked = Object.values(this.shoppingMap).find(x => x.checked && x.title.trim().toLowerCase() === low);
      if (existingChecked) this.saveShoppingItem({ ...existingChecked, checked: false }, 'החזיר/ה לקניות');
      else this.saveShoppingItem(normShoppingItem({ title, checked: false, addedBy: this.user }, this.user), parts.length === 1 ? 'הוסיף/ה לקניות' : '');
      this.rememberShoppingTitle(title);
      added++;
    }
    if (parts.length > 1 && added > 0) this.logAudit('הוסיף/ה לקניות', `${added} פריטים (${parts.slice(0, 3).join(', ')})`);
    if (added > 0) {
      FeedbackEngine.play('pop', this.settings.soundEnabled);
      if (this.settings.ntfyTopic && this.settings.ntfyOnShopping !== false) {
        const label = parts.length === 1 ? parts[0] : `${added} פריטים (${parts.slice(0, 3).join(', ')})`;
        AlertEngine.sendNtfyPush(this.settings.ntfyTopic, `🛒 ${USERS[this.user].name} הוסיף/ה לקניות: ${label}`);
      }
    } else if (skippedDup > 0 && parts.length === 1) this.toast(`"${parts[0]}" כבר נמצא ברשימה 🛒`, 'amber');
    return added;
  }

  updateShoppingSuggestions(rawVal = '') {
    const box = document.getElementById('shop-suggest-box');
    if (!box) return;
    const openSet = new Set(this.shoppingList.filter(s => !s.checked).map(s => s.title.trim().toLowerCase()));
    const learnedTitles = rankSmartRegulars(this.shopStatsMap, new Set()).map(x => x.title);
    const items = getShoppingSuggestions(rawVal, [...learnedTitles, ...this.shopHistory], openSet);
    this.shopSuggestIdx = -1;
    if (!items.length) { box.innerHTML = ''; box.classList.add('hidden'); return; }
    box.innerHTML = items.map((it, idx) => `
      <button type="button" data-act="shop-pick-suggest" data-val="${esc(it.title)}" data-sidx="${idx}" class="shop-suggest-item ${it.inList ? 'is-in-list' : ''}">
        <span class="shop-suggest-left">
          <span style="font-size:18px;flex-shrink:0">${esc(it.icon)}</span>
          <span class="truncate">${highlightMatchHTML(it.title, rawVal)}</span>
        </span>
        <span class="shop-suggest-pill ${it.inList ? 'in-list' : ''}">${it.inList ? '✓ ברשימה' : '+ הוסף'}</span>
      </button>
    `).join('');
    box.classList.remove('hidden');
  }

  hideShoppingSuggestions() {
    this.shopSuggestIdx = -1;
    const box = document.getElementById('shop-suggest-box');
    if (box) { box.innerHTML = ''; box.classList.add('hidden'); }
  }

  pickShoppingSuggestion(pickedTitle) {
    if (!pickedTitle) return;
    const inp = document.getElementById('shop-add-input');
    const current = inp ? inp.value : '';
    if (/[,،]/.test(current)) {
      const replaced = current.replace(/([^,،]*)$/, ` ${pickedTitle}, `).replace(/^\s+/, '');
      if (inp) { inp.value = replaced; inp.focus(); }
      this.hideShoppingSuggestions();
      return;
    }
    if (inp) inp.value = '';
    this.hideShoppingSuggestions();
    const cnt = this.addShoppingFromText(pickedTitle);
    if (cnt > 0) this.toast(`נוסף לקניות: ${guessShoppingIcon(pickedTitle)} ${pickedTitle}`, 'emerald');
    const afterInp = document.getElementById('shop-add-input');
    if (afterInp) { afterInp.value = ''; afterInp.focus(); }
  }

  async refreshFxRates(force = false) {
    if (this.fxRefreshing) return;
    this.fxRefreshing = true;
    try {
      const { cache, updated } = await FxEngine.refreshDailyRates(this.fxCache, force);
      this.fxCache = cache;
      if (updated) {
        if (this.cloudUrl) {
          fetch(`${this.cloud.base}/fx_cache.json`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cache) }).catch(() => {});
        }
        if (this.tab === 'travel' || this.tab === 'hub') this.renderMainPreservingFocus();
        if (this.sheet === 'trip-expense') this.syncTripExpenseSheetUI?.();
        else if (this.sheet === 'fx-converter') this.syncFxConverterUI?.();
        if (force) this.toast(`שערי מט״ח עודכנו (${cache.date}) 💱`, 'emerald');
      } else if (force) this.toast('משתמש בשערי המטמון האחרונים (אין חיבור לשרת השערים)', 'amber');
    } finally { this.fxRefreshing = false; }
  }

  saveTrip(trip, verb = 'עדכן/ה טיול') {
    const clean = normTrip({ ...trip, updatedAt: new Date().toISOString() }, this.user);
    if (clean.status === 'active') {
      Object.values(this.tripsMap).forEach(other => {
        if (other.id !== clean.id && other.status === 'active') {
          const demoted = normTrip({ ...other, status: 'planning', updatedAt: new Date().toISOString() }, this.user);
          this.tripsMap[demoted.id] = demoted;
          this.cloud.atomicWrite('trips', demoted.id, demoted);
        }
      });
      this.hubTiles.travel = true;
    }
    this.tripsMap[clean.id] = clean;
    this.currentTripId = clean.id;
    this.saveLocalImmediate(); this.renderHeader(); this.renderNav(); this.renderMainPreservingFocus();
    if (verb) this.logAudit(verb, clean.name);
    this.cloud.atomicWrite('trips', clean.id, clean);
  }

  deleteTrip(id) {
    const backup = this.tripsMap[id]; if (!backup) return;
    const related = this.tripExpensesList.filter(e => e.tripId === id).map(e => ({ ...e }));
    delete this.tripsMap[id]; this.cloud.atomicWrite('trips', id, null);
    for (const re of related) { delete this.tripExpensesMap[re.id]; this.cloud.atomicWrite('trip_expenses', re.id, null); }
    if (this.currentTripId === id) this.currentTripId = '';
    this.saveLocalImmediate(); this.logAudit('מחק/ה טיול', backup.name);
    this.renderHeader(); this.renderNav(); this.renderMain();
    this.toast(`הטיול "${backup.name}" נמחק`, 'dark', {
      label: '↩️ בטל',
      onClick: () => { this.saveTrip(backup, 'שחזר/ה טיול'); for (const re of related) this.saveTripExpense(re, ''); }
    });
  }

  saveTripExpense(entry, verb = 'רשם/ה הוצאת טיול') {
    const clean = normTripExpense({ ...entry, updatedAt: new Date().toISOString() }, this.user);
    this.tripExpensesMap[clean.id] = clean;
    const trip = this.tripsMap[clean.tripId];
    if (trip && clean.entryType === 'expense' && (clean.currency !== 'ILS' || trip.currency === 'ILS') && trip.lastCurrency !== clean.currency) {
      const updTrip = normTrip({ ...trip, lastCurrency: clean.currency, updatedAt: new Date().toISOString() }, this.user);
      this.tripsMap[updTrip.id] = updTrip;
      this.cloud.atomicWrite('trips', updTrip.id, updTrip);
    }
    this.saveLocal(); this.renderMainPreservingFocus(); this.refreshPeekIfOpen();
    if (verb) this.logAudit(verb, `${clean.title} (${formatILS(clean.amountAgorot)})`);
    this.cloud.atomicWrite('trip_expenses', clean.id, clean);
  }

  deleteTripExpense(id) {
    const backup = this.tripExpensesMap[id]; if (!backup) return;
    delete this.tripExpensesMap[id];
    this.saveLocal(); this.renderMainPreservingFocus(); this.refreshPeekIfOpen();
    this.logAudit('מחק/ה תנועת טיול', backup.title);
    this.cloud.atomicWrite('trip_expenses', id, null);
    this.toast(`"${backup.title}" נמחק מהטיול`, 'dark', {
      label: '↩️ בטל',
      onClick: () => this.saveTripExpense(backup, 'שחזר/ה תנועת טיול')
    });
  }

  freshTripExpenseDraft(trip, over = {}) {
    const curr = over.currency || getTripDefaultCurrency(trip);
    const fxInfo = FxEngine.getRate(this.fxCache, curr);
    return {
      tripId: trip.id, title: '', amountStr: '', currency: curr, customRateStr: '',
      rateDate: fxInfo.date || todayISO(0), paymentMethod: 'personal_card',
      paidBy: this.user === 'adi' ? 'adi' : 'ronen', splitType: 'equal',
      customRonenStr: '', customAdiStr: '', category: 'food', date: todayISO(0), notes: '', showCurrencyPicker: false,
      ...over
    };
  }

  openTripExpenseSheet(tripId, over = {}) {
    const trip = this.tripsMap[tripId] || this.selectedTrip;
    if (!trip) { this.sheet = 'trip-create'; this.renderSheet(); return; }
    this.currentTripId = trip.id; this.showTripExpMore = false;
    this.tripExpenseDraft = this.freshTripExpenseDraft(trip, over);
    this.sheet = 'trip-expense'; this.renderSheet(); this.renderNav();
  }

  openFxConverter(prefCurr = '') {
    const trip = this.selectedTrip;
    const candidate = prefCurr || (trip && trip.lastCurrency !== 'ILS' ? trip.lastCurrency : trip?.currency) || this.fxConv.currency || 'EUR';
    const curr = (TRIP_CURRENCIES[candidate] && candidate !== 'ILS') ? candidate : 'EUR';
    this.fxConv = { currency: curr, foreignStr: '', ilsStr: '', lastSide: 'foreign', usePoolRate: false };
    this.sheet = 'fx-converter'; this.renderSheet(); this.renderNav();
  }

  openTripChecklist(tripId = '') {
    const trip = this.tripsMap[tripId] || this.selectedTrip;
    if (!trip) { this.sheet = 'trip-create'; this.renderSheet(); return; }
    this.currentTripId = trip.id;
    const existingSet = new Set(this.tasksList.filter(t => t.category === 'trip' && (!t.tripId || t.tripId === trip.id)).map(t => t.title.trim().toLowerCase()));
    const selectedKeys = new Set();
    for (const it of TRIP_CHECKLIST_TEMPLATES[0].items) if (!existingSet.has(it.title.trim().toLowerCase())) selectedKeys.add(it.key);
    this.tripChecklistDraft = { tripId: trip.id, packId: 'preflight', selectedKeys };
    this.sheet = 'trip-checklist'; this.renderSheet(); this.renderNav();
  }

  openTripFinish(tripId = '') {
    const trip = this.tripsMap[tripId] || this.selectedTrip; if (!trip) return;
    this.currentTripId = trip.id;
    const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
    const hasPoolRem = trip.cashMode === 'shared_pool' && sum.pool.remainingCents > 0;
    this.tripFinishDraft = { tripId: trip.id, poolAction: hasPoolRem ? 'joint' : 'skip', settleNow: sum.balanceAgorot !== 0, closeTasks: false, archiveTrip: trip.status !== 'archived', sendWa: false };
    this.sheet = 'trip-finish'; this.renderSheet(); this.renderNav();
  }

  openCalEventSheet(over = {}) {
    this.stopVoiceRecognition(true);
    const existing = over.id ? this.eventsMap[over.id] : null;
    this.editingEventId = existing ? existing.id : null;
    this.calEventDraft = existing
      ? { ...existing }
      : this.freshCalEventDraft(over);
    this.sheet = 'cal-event';
    this.renderSheet();
    this.renderNav();
  }

  openWorkScheduleSheet(partner = null) {
    this.stopVoiceRecognition(true);
    if (partner === 'ronen' || partner === 'adi') this.workScheduleTab = partner;
    this.workScheduleDraft = {
      ronen: JSON.parse(JSON.stringify(this.workSchedules.ronen)),
      adi: JSON.parse(JSON.stringify(this.workSchedules.adi))
    };
    this.sheet = 'work-schedule';
    this.renderSheet();
    this.renderNav();
  }

  recordShoppingPurchase(item) {
    const rawTitle = String(item?.title || '').trim();
    const baseTitle = stripLeadingShoppingQty(rawTitle) || rawTitle;
    if (!baseTitle || baseTitle.length < 2) return;
    const statId = makeShopStatId(baseTitle), prev = this.shopStatsMap[statId], nowIso = new Date().toISOString();
    const next = normShopStat({ id: statId, title: prev?.title || baseTitle, icon: item.icon || prev?.icon || guessShoppingIcon(baseTitle), count: (prev?.count || 0) + 1, lastBoughtAt: nowIso, hidden: false, updatedAt: nowIso }, statId);
    this.shopStatsMap[statId] = next; this.rememberShoppingTitle(baseTitle);
    this.cloud.atomicWrite('shop_stats', statId, next);
  }

  hideShopRegular(statId) {
    const prev = this.shopStatsMap[statId]; if (!prev) return;
    const next = normShopStat({ ...prev, hidden: true, updatedAt: new Date().toISOString() }, statId);
    this.shopStatsMap[statId] = next; this.saveLocal(); this.cloud.atomicWrite('shop_stats', statId, next); this.renderMain();
    this.toast(`"${prev.title}" הוסר מהקבועים`, 'dark', {
      label: '↩️ בטל',
      onClick: () => {
        const restored = normShopStat({ ...prev, hidden: false, updatedAt: new Date().toISOString() }, statId);
        this.shopStatsMap[statId] = restored; this.saveLocal(); this.cloud.atomicWrite('shop_stats', statId, restored); this.renderMain();
      }
    });
  }

  restoreHiddenShopRegulars() {
    let count = 0; const nowIso = new Date().toISOString();
    for (const st of Object.values(this.shopStatsMap)) {
      if (st.hidden) {
        const restored = normShopStat({ ...st, hidden: false, updatedAt: nowIso }, st.id);
        this.shopStatsMap[st.id] = restored; this.cloud.atomicWrite('shop_stats', st.id, restored); count++;
      }
    }
    this.editShopRegulars = false; this.saveLocal(); this.renderMain();
    if (count > 0) this.toast(`שוחזרו ${count} פריטים קבועים 🔁`, 'emerald');
  }

  async acquireWakeLock() {
    if (!('wakeLock' in navigator) || !navigator.wakeLock?.request || this.wakeLockSentinel) return;
    try {
      const sent = await navigator.wakeLock.request('screen');
      this.wakeLockSentinel = sent; this.wakeLockActive = true;
      sent.addEventListener('release', () => {
        if (this.wakeLockSentinel === sent) {
          this.wakeLockSentinel = null; this.wakeLockActive = false;
          const pill = document.getElementById('sm-wakelock-pill'); if (pill) pill.classList.add('hidden');
        }
      });
      const pill = document.getElementById('sm-wakelock-pill'); if (pill) pill.classList.remove('hidden');
    } catch {}
  }

  releaseWakeLock() {
    const sent = this.wakeLockSentinel; this.wakeLockSentinel = null; this.wakeLockActive = false;
    if (sent) try { sent.release().catch(() => {}); } catch {}
  }

  startShoppingMode() {
    this.stopVoiceRecognition(true); this.userNavigated = true; this.tab = 'shopping'; this.shopMode = true;
    try { localStorage.setItem(KEYS.SHOP_MODE, '1'); } catch {}
    this.shopModeAddOpen = false; this.shopModeShowCart = false; this.shopModeShowForgot = false;
    this.shopIconPickerId = null; this.editShopRegulars = false;
    document.body.classList.add('is-shop-mode');
    this.renderHeader(); this.renderMain(); this.renderNav(); this.acquireWakeLock();
    window.scrollTo(0, 0); FeedbackEngine.play('pop', this.settings.soundEnabled);
  }

  exitShoppingMode() {
    if (!this.shopMode) return;
    this.stopVoiceRecognition(true); this.shopMode = false;
    try { localStorage.removeItem(KEYS.SHOP_MODE); } catch {}
    this.shopModeAddOpen = false; this.shopModeShowCart = false; this.shopModeShowForgot = false;
    document.body.classList.remove('is-shop-mode'); this.releaseWakeLock();
    this.renderHeader(); this.renderMain(); this.renderNav(); window.scrollTo(0, 0);
  }

  toggleShoppingItem(id, showUndoToast = false) {
    const it = this.shoppingMap[id]; if (!it) return;
    const next = !it.checked;
    let countedInStats = Boolean(it.countedInStats);
    if (next && !countedInStats) { this.recordShoppingPurchase(it); countedInStats = true; }
    this.saveShoppingItem({ ...it, checked: next, countedInStats }, '');
    FeedbackEngine.play(next ? 'complete' : 'pop', this.settings.soundEnabled);
    if (this.sheet === 'shop-checkout') this.renderSheet();
    if (showUndoToast) {
      this.toast(next ? `✓ "${it.title}" הועבר לעגלה` : `"${it.title}" הוחזר לרשימה`, 'emerald', {
        label: '↩️ בטל',
        onClick: () => { const cur = this.shoppingMap[id]; if (cur) this.saveShoppingItem({ ...cur, checked: !next }, ''); }
      });
    }
  }

  deleteShoppingItem(id) {
    const backup = this.shoppingMap[id]; if (!backup) return;
    delete this.shoppingMap[id];
    if (this.shopIconPickerId === id) this.shopIconPickerId = null;
    let removedFromHist = false;
    if (!backup.checked) {
      const low = backup.title.trim().toLowerCase();
      if (!SHOPPING_CATALOG.some(c => c.toLowerCase() === low) && this.shopHistory.some(h => String(h || '').toLowerCase() === low)) {
        this.shopHistory = this.shopHistory.filter(h => String(h || '').toLowerCase() !== low);
        removedFromHist = true;
      }
    }
    this.renderMainPreservingFocus(); this.refreshPeekIfOpen();
    this.saveLocal(); this.cloud.atomicWrite('shopping', id, null);
    this.toast(`"${backup.title}" הוסר מהקניות`, 'dark', {
      label: '↩️ בטל',
      onClick: () => { if (removedFromHist) this.rememberShoppingTitle(backup.title); this.saveShoppingItem(backup, 'שחזר/ה לקניות'); }
    });
  }

  clearCheckedShopping(openExpenseAfter = false) {
    const checkedItems = this.shoppingList.filter(s => s.checked);
    if (!checkedItems.length) return;
    const backups = checkedItems.map(x => ({ ...x }));
    const allButcher = checkedItems.every(x => x.icon === '🥩');
    for (const it of checkedItems) {
      if (!it.countedInStats) this.recordShoppingPurchase(it);
      delete this.shoppingMap[it.id]; this.cloud.atomicWrite('shopping', it.id, null);
    }
    const remainingCount = this.shoppingList.filter(s => !s.checked).length;
    const wasShopMode = this.shopMode;
    if (wasShopMode) {
      this.shopMode = false; try { localStorage.removeItem(KEYS.SHOP_MODE); } catch {}
      this.shopModeAddOpen = false; this.shopModeShowCart = false; this.shopModeShowForgot = false;
      document.body.classList.remove('is-shop-mode'); this.releaseWakeLock();
    }
    this.shopIconPickerId = null;
    this.logAudit('סיים/ה קניות', `${backups.length} נקנו${remainingCount ? ` • ${remainingCount} נשארו` : ''}`);
    this.saveLocal();
    if (wasShopMode) { this.renderHeader(); this.renderMain(); this.renderNav(); } else this.renderMainPreservingFocus();
    FeedbackEngine.play('complete', this.settings.soundEnabled);

    const remainMsg = remainingCount > 0 ? ` • ${remainingCount} נשארו ברשימה` : ' • הרשימה הושלמה ✨';
    const undoAct = { label: '↩️ בטל', onClick: () => { for (const b of backups) this.saveShoppingItem(b, ''); this.toast('הפריטים שוחזרו לרשימה', 'indigo'); } };

    if (openExpenseAfter) {
      this.quickMode = 'expense'; this.showExpMore = false;
      this.quickExpenseDraft = this.freshExpenseDraft({ title: allButcher ? 'בשר מהקצביה' : 'קניות בסופר', category: 'shopping' });
      this.sheet = 'quick-add'; this.renderSheet(); this.renderNav();
    }
    this.toast(`✅ ${backups.length} נקנו וירדו${remainMsg}`, 'emerald', undoAct);
  }

  toast(msg, tone = 'dark', action = null, durationMs = null) {
    const root = document.getElementById('toast-root'); if (!root) return;
    const actions = Array.isArray(action) ? action.filter(Boolean) : (action ? [action] : []);
    const el = document.createElement('div');
    el.className = `toast-item toast-${tone}`;
    el.setAttribute('role', 'status'); el.setAttribute('title', 'לחץ לסגירה');
    const btnsHtml = actions.length
      ? `<span class="toast-actions-wrap">${actions.map((a, idx) => `<button type="button" class="toast-action" data-tact-idx="${idx}">${esc(a.label)}</button>`).join('')}</span>`
      : '';
    el.innerHTML = `<span style="flex:1;min-width:0">${esc(msg)}</span>${btnsHtml}<span class="toast-dismiss-hint" aria-hidden="true">✕</span>`;

    let closed = false, autoTimer = null;
    const dismiss = () => {
      if (closed) return; closed = true;
      if (autoTimer) clearTimeout(autoTimer);
      el.classList.add('is-closing');
      setTimeout(() => el.remove(), 120);
    };
    if (actions.length) {
      el.querySelectorAll('button.toast-action').forEach(btn => {
        btn.addEventListener('click', ev => { ev.stopPropagation(); const idx = Number(btn.dataset.tactIdx); dismiss(); actions[idx]?.onClick?.(); });
      });
    }
    el.addEventListener('click', dismiss);
    root.appendChild(el);
    autoTimer = setTimeout(dismiss, durationMs || (actions.length ? 6500 : 2200));
  }

  // =======================================================================
  // 9. ניהול אירועים, גלילת <details>, מחוות Swipe (משימות + לוח שנה) וטפסים
  // =======================================================================
  bindEvents() {
    window.addEventListener('beforeunload', () => { if (this.saveTimer || this._dirtyKeys.size) this.saveLocalImmediate(true); });
    window.addEventListener('pagehide', () => { if (this.saveTimer || this._dirtyKeys.size) this.saveLocalImmediate(true); });

    // גלילה אוטומטית חלקה בעת פתיחת אקורדיון <details> בתוך חלונית (iOS Safari fix)
    document.addEventListener('toggle', e => {
      const el = e.target;
      if (!el || el.tagName !== 'DETAILS' || !el.open) return;
      const scroller = el.closest('.sheet-panel, .peek-card');
      if (!scroller) return;
      requestAnimationFrame(() => {
        const cRect = scroller.getBoundingClientRect();
        const dRect = el.getBoundingClientRect();
        const overflowBottom = dRect.bottom - cRect.bottom + 16;
        if (overflowBottom > 0) {
          const maxShift = Math.max(0, dRect.top - cRect.top - 12);
          const shift = Math.min(overflowBottom, maxShift);
          if (shift > 0) scroller.scrollBy({ top: shift, behavior: 'smooth' });
        }
      });
    }, true);

    document.addEventListener('keydown', e => {
      if (document.activeElement?.id === 'shop-add-input') {
        const box = document.getElementById('shop-suggest-box');
        const items = box && !box.classList.contains('hidden') ? box.querySelectorAll('.shop-suggest-item') : [];
        if (items.length) {
          if (e.key === 'ArrowDown') { e.preventDefault(); this.shopSuggestIdx = (this.shopSuggestIdx + 1) % items.length; items.forEach((el, i) => el.classList.toggle('is-active', i === this.shopSuggestIdx)); return; }
          if (e.key === 'ArrowUp') { e.preventDefault(); this.shopSuggestIdx = (this.shopSuggestIdx - 1 + items.length) % items.length; items.forEach((el, i) => el.classList.toggle('is-active', i === this.shopSuggestIdx)); return; }
          if (e.key === 'Enter' && this.shopSuggestIdx >= 0 && items[this.shopSuggestIdx]) { e.preventDefault(); this.pickShoppingSuggestion(items[this.shopSuggestIdx].dataset.val); return; }
          if (e.key === 'Escape') { this.hideShoppingSuggestions(); return; }
        }
      }
      if (e.key === 'Escape' && this.peekActive) { this.closePeek(); return; }
      if (e.key === 'Escape' && this.sheet) { this.stopVoiceRecognition(true); this.sheet = null; this.renderSheet(); this.renderNav(); return; }
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.key === 'n' || e.key === 'N' || e.key === 'מ') && !e.metaKey && !e.ctrlKey) { e.preventDefault(); this.openQuickSheet('task'); }
      else if ((e.key === 'e' || e.key === 'E') && !e.metaKey && !e.ctrlKey) { e.preventDefault(); this.openQuickSheet('expense'); }
    });

    // Swipe + לחיצה ארוכה (Peek על אריחים ולוח הבית + הוספת אירוע מהירה בלוח המלא — v6.3.1)
    let sx = 0, sy = 0, swEl = null, swId = null, swActive = false, calSwX = 0, calSwY = 0, calSwActive = false;
    let pkTimer = null, pkX = 0, pkY = 0;
    const clearDomSelection = () => { try { window.getSelection()?.removeAllRanges(); } catch {} };

    const resolveLongPressTarget = (target) => {
      if (!target || target.closest('input,textarea,select,a,label')) return null;
      // 1. Home/Travel Hub tiles (including anywhere inside the open compact calendar grid!)
      const tile = target.closest('.hub-tile[data-peek]');
      if (tile) {
        const btn = target.closest('button');
        // Allow long-press on calendar day header buttons too, but never on action/nav/event buttons
        if (btn && !btn.classList.contains('cal-day-hd')) return null;
        return { kind: 'peek', key: tile.dataset.peek };
      }
      // 2. Full Calendar screen: long-press a day column (week) or day cell (month) -> New Event on that date & hour!
      if (this.tab === 'calendar') {
        const calBtn = target.closest('button');
        if (calBtn && !calBtn.classList.contains('cal-day-hd') && !calBtn.classList.contains('cal-month-cell')) return null;
        const dayEl = target.closest('.cal-day-col[data-date], .cal-day-hd[data-date], .cal-month-cell[data-date], .cal-allday-cell[data-date]');
        if (dayEl && dayEl.dataset.date) {
          return { kind: 'cal-new-event', date: dayEl.dataset.date, colEl: dayEl.classList.contains('cal-day-col') ? dayEl : null };
        }
      }
      return null;
    };

    const startLongPressTimer = (spec, cx, cy) => {
      if (!spec || this.sheet || this.peekActive) return;
      clearTimeout(pkTimer);
      clearTimeout(this._peekHoldReleaseTimer);
      pkX = cx; pkY = cy;
      this._peekPointerDown = true;
      document.documentElement.classList.add('is-peeking-hold');
      const delay = spec.kind === 'cal-new-event' ? 380 : 350;
      pkTimer = setTimeout(() => {
        pkTimer = null;
        calSwActive = false; // Prevent accidental week/month swipe after hold triggers
        this.suppressNextClick = true;
        clearTimeout(this._suppressClickTimer);
        clearDomSelection();
        if (spec.kind === 'peek') {
          this.openPeek(spec.key);
        } else if (spec.kind === 'cal-new-event') {
          let startTime = '18:00', endTime = '19:00';
          if (spec.colEl) {
            const rect = spec.colEl.getBoundingClientRect();
            if (rect.height > 0) {
              const ratio = Math.max(0, Math.min(1, (pkY - rect.top) / rect.height));
              const rawMin = CAL_START_MIN + ratio * (CAL_END_MIN - CAL_START_MIN);
              const snapped = Math.max(CAL_START_MIN, Math.min(23 * 60, Math.round(rawMin / 30) * 30));
              startTime = minToTime(snapped);
              endTime = minToTime(Math.min(23 * 60 + 59, snapped + 60));
            }
          }
          if (navigator.vibrate) try { navigator.vibrate(14); } catch {}
          this._sheetOpenedAt = Date.now();
          this.calSelectedDate = spec.date;
          this.openCalEventSheet({ date: spec.date, endDate: spec.date, allDay: false, startTime, endTime });
          if (this._peekPointerDown) document.getElementById('sheet-backdrop')?.classList.add('is-finger-down');
        }
      }, delay);
    };

    const cancelPeekTimerOnly = () => {
      if (pkTimer) { clearTimeout(pkTimer); pkTimer = null; }
      if (!this.peekActive && !this.sheet) {
        this._peekPointerDown = false;
        document.documentElement.classList.remove('is-peeking-hold');
      }
    };

    const endPeekInteraction = () => {
      if (pkTimer) { clearTimeout(pkTimer); pkTimer = null; }
      const wasHolding = this._peekPointerDown;
      this._peekPointerDown = false;
      if (wasHolding && (this.peekActive || this.sheet)) clearDomSelection();
      clearTimeout(this._peekHoldReleaseTimer);
      this._peekHoldReleaseTimer = setTimeout(() => {
        document.documentElement.classList.remove('is-peeking-hold');
        document.getElementById('peek-backdrop')?.classList.remove('is-finger-down');
        document.getElementById('sheet-backdrop')?.classList.remove('is-finger-down');
        if (this.peekActive || this.sheet) clearDomSelection();
      }, 85);
      if (this.suppressNextClick) {
        clearTimeout(this._suppressClickTimer);
        this._suppressClickTimer = setTimeout(() => { this.suppressNextClick = false; }, 280);
      }
    };

    document.addEventListener('touchstart', e => {
      if (this.sheet || this.peekActive || e.touches.length !== 1) return;
      const spec = resolveLongPressTarget(e.target);
      if (spec) startLongPressTimer(spec, e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: true });
    document.addEventListener('touchmove', e => {
      if (!pkTimer) return;
      if (Math.abs(e.touches[0].clientX - pkX) > 10 || Math.abs(e.touches[0].clientY - pkY) > 10) cancelPeekTimerOnly();
    }, { passive: true });
    document.addEventListener('touchend', endPeekInteraction, { passive: true });
    document.addEventListener('touchcancel', endPeekInteraction, { passive: true });

    document.addEventListener('touchstart', e => {
      const calcBtn = e.target.closest('[data-calc-target]');
      if (calcBtn) { e.preventDefault(); this.lastCalcTouchTs = Date.now(); this.handleCalcTap(calcBtn); }
    }, { passive: false });

    document.addEventListener('mousedown', e => {
      const calcBtn = e.target.closest('[data-calc-target]');
      if (calcBtn) { e.preventDefault(); if (Date.now() - this.lastCalcTouchTs > 450) this.handleCalcTap(calcBtn); return; }
      if (e.target.closest('[data-act="shop-pick-suggest"]')) { e.preventDefault(); return; }
      if (this.sheet || this.peekActive || e.button !== 0) return;
      const spec = resolveLongPressTarget(e.target);
      if (spec) startLongPressTimer(spec, e.clientX, e.clientY);
    });
    document.addEventListener('mousemove', e => {
      if (!pkTimer) return;
      if (Math.abs(e.clientX - pkX) > 10 || Math.abs(e.clientY - pkY) > 10) cancelPeekTimerOnly();
    });
    document.addEventListener('mouseup', endPeekInteraction);
    document.addEventListener('contextmenu', e => {
      if (e.target.closest('.hub-tile[data-peek], #peek-root, .cal-shell, .hub-cal-embed')) e.preventDefault();
    });
    document.addEventListener('selectstart', e => {
      if (e.target?.tagName === 'INPUT' || e.target?.tagName === 'TEXTAREA') return;
      if (pkTimer || this._peekPointerDown || this.peekActive || e.target?.closest?.('.hub-tile[data-peek], #peek-root, .cal-shell, .hub-cal-embed')) {
        e.preventDefault();
      }
    });
    document.addEventListener('touchstart', e => {
      if (this.sheet || this.peekActive || e.touches.length !== 1) return;
      if (e.target.closest('#cal-swipe-area')) {
        calSwX = e.touches[0].clientX; calSwY = e.touches[0].clientY; calSwActive = true;
        return;
      }
      if (e.target.closest('button,input,textarea,select,a,label')) return;
      const card = e.target.closest('[data-swipe-id]');
      if (!card) return;
      sx = e.touches[0].clientX; sy = e.touches[0].clientY;
      swEl = card; swId = card.dataset.swipeId; swActive = false;
    }, { passive: true });

    document.addEventListener('touchmove', e => {
      if (calSwActive) {
        const dx = e.touches[0].clientX - calSwX, dy = e.touches[0].clientY - calSwY;
        if (Math.abs(dy) > 28 && Math.abs(dy) > Math.abs(dx)) calSwActive = false;
        return;
      }
      if (!swEl) return;
      const dx = e.touches[0].clientX - sx, dy = e.touches[0].clientY - sy;
      if (!swActive) {
        if (Math.abs(dy) > 14 && Math.abs(dy) >= Math.abs(dx)) { swEl = null; return; }
        if (Math.abs(dx) > 22 && Math.abs(dx) > Math.abs(dy) * 1.4) { swActive = true; swEl.classList.add('is-swiping'); }
      }
      if (swActive) {
        const clamped = Math.max(-96, Math.min(96, dx));
        swEl.style.transform = `translateX(${clamped}px)`;
        const wrap = swEl.closest('.swipe-wrap');
        if (wrap) { wrap.classList.toggle('sw-done', clamped > 16); wrap.classList.toggle('sw-snooze', clamped < -16); }
      }
    }, { passive: true });

    document.addEventListener('touchend', e => {
      if (calSwActive) {
        calSwActive = false;
        const dx = e.changedTouches[0].clientX - calSwX;
        const dy = Math.abs(e.changedTouches[0].clientY - calSwY);
        if (Math.abs(dx) > 62 && Math.abs(dx) > dy * 1.4) {
          // RTL: swipe right (dx > 0) = next week/month, swipe left (dx < 0) = prev week/month
          this.navigateCalendar(dx > 0 ? 1 : -1);
        }
        return;
      }
      if (!swEl) return;
      const dx = e.changedTouches[0].clientX - sx;
      swEl.classList.remove('is-swiping'); swEl.style.transform = '';
      const wrap = swEl.closest('.swipe-wrap'); if (wrap) wrap.classList.remove('sw-done', 'sw-snooze');
      const id = swId, was = swActive;
      swEl = null; swId = null; swActive = false;
      if (was && dx > 74) this.toggleTaskDone(id);
      else if (was && dx < -74) this.snoozeTaskToTomorrow(id);
    });

    document.addEventListener('focusin', e => {
      if (e.target.id === 'shop-add-input' && e.target.value.trim()) this.updateShoppingSuggestions(e.target.value);
      else if (e.target.id === 'fx-foreign') { this.fxConv.lastSide = 'foreign'; document.getElementById('fx-box-foreign')?.classList.add('is-active'); document.getElementById('fx-box-ils')?.classList.remove('is-active'); }
      else if (e.target.id === 'fx-ils') { this.fxConv.lastSide = 'ils'; document.getElementById('fx-box-ils')?.classList.add('is-active'); document.getElementById('fx-box-foreign')?.classList.remove('is-active'); }
    });

    document.addEventListener('compositionend', e => {
      if (e.target.id === 'qa-task-input') this.updateQuickTaskNLP(e.target.value);
      else if (e.target.id === 'shop-add-input') this.updateShoppingSuggestions(e.target.value);
    });

    // Input events
    document.addEventListener('input', e => {
      const id = e.target.id;
      if (id === 'ce-title' && this.calEventDraft) {
        this.calEventDraft.title = e.target.value;
        if (!this.editingEventId && e.target.value.length >= 4) {
          const p = NLPEngine.parseCalendarSpeech(e.target.value, this.user, this.calEventDraft.date);
          let dirty = false;
          if (p.date && p.date !== this.calEventDraft.date && /(?:מחר|היום|יום|הבא|\/|\.)/.test(e.target.value)) {
            this.calEventDraft.date = p.date; this.calEventDraft.endDate = p.endDate || p.date;
            const dIn = document.getElementById('ce-date'), edIn = document.getElementById('ce-endDate');
            if (dIn) dIn.value = this.calEventDraft.date; if (edIn) edIn.value = this.calEventDraft.endDate;
            dirty = true;
          }
          if (p.startTime && !p.allDay) {
            this.calEventDraft.allDay = false; this.calEventDraft.startTime = p.startTime; this.calEventDraft.endTime = p.endTime || this.calEventDraft.endTime;
            const sIn = document.getElementById('ce-startTime'), eIn = document.getElementById('ce-endTime'), adIn = document.getElementById('ce-allDay');
            if (sIn) sIn.value = this.calEventDraft.startTime; if (eIn) eIn.value = this.calEventDraft.endTime; if (adIn) adIn.checked = false;
            document.getElementById('ce-time-row')?.classList.remove('hidden');
            dirty = true;
          }
          if (dirty) this.updateCalEventConflictPreview();
        }
        return;
      }
      if (id === 'ce-location' && this.calEventDraft) { this.calEventDraft.location = e.target.value; return; }
      if (id === 'ce-notes' && this.calEventDraft) { this.calEventDraft.notes = e.target.value; return; }
      if (id === 'fx-foreign') { this.fxConv.foreignStr = e.target.value; this.updateFxConverterLive('foreign', false); return; }
      if (id === 'fx-ils') { this.fxConv.ilsStr = e.target.value; this.updateFxConverterLive('ils', false); return; }
      if (id === 'shop-add-input') { this.updateShoppingSuggestions(e.target.value); return; }
      if (id === 'te-amount' && this.tripExpenseDraft) { this.tripExpenseDraft.amountStr = e.target.value; this.updateTripExpenseLive(); return; }
      if (id === 'te-title' && this.tripExpenseDraft) { this.tripExpenseDraft.title = e.target.value; return; }
      if (id === 'te-custom-rate' && this.tripExpenseDraft) { this.tripExpenseDraft.customRateStr = e.target.value; this.updateTripExpenseLive(); return; }
      if (id === 'te-custom-ronen' && this.tripExpenseDraft) {
        const td = this.tripExpenseDraft, trip = this.tripsMap[td.tripId] || this.selectedTrip; td.customRonenStr = e.target.value;
        const totalILS = (evalMathExpr(td.amountStr).value || 0) * (trip ? this.getEffectiveTripExpenseRate(trip, td).rate : 1);
        const rVal = Math.min(totalILS, Math.max(0, parseFloat(e.target.value) || 0));
        td.customAdiStr = totalILS > 0 ? String(Math.max(0, +(totalILS - rVal).toFixed(2))) : '';
        const aIn = document.getElementById('te-custom-adi'); if (aIn) aIn.value = td.customAdiStr;
        this.updateTripExpenseLive(); return;
      }
      if (id === 'te-custom-adi' && this.tripExpenseDraft) {
        const td = this.tripExpenseDraft, trip = this.tripsMap[td.tripId] || this.selectedTrip; td.customAdiStr = e.target.value;
        const totalILS = (evalMathExpr(td.amountStr).value || 0) * (trip ? this.getEffectiveTripExpenseRate(trip, td).rate : 1);
        const aVal = Math.min(totalILS, Math.max(0, parseFloat(e.target.value) || 0));
        td.customRonenStr = totalILS > 0 ? String(Math.max(0, +(totalILS - aVal).toFixed(2))) : '';
        const rIn = document.getElementById('te-custom-ronen'); if (rIn) rIn.value = td.customRonenStr;
        this.updateTripExpenseLive(); return;
      }
      if (id === 'tr-actual') { this.updateTripReconcilePreview(); return; }
      if (id === 'wallet-search-input') { this.walletSearch = e.target.value; this.renderMainPreservingFocus(); return; }
      if (id === 'home-search-input') { this.taskFilters.q = e.target.value; this.renderMainPreservingFocus(); }
      else if (id === 'qa-task-input') this.updateQuickTaskNLP(e.target.value);
      else if (id === 'qa-exp-amount') { this.quickExpenseDraft.amountStr = e.target.value; this.updateExpenseImpactLive(); }
      else if (id === 'qa-exp-title') { this.quickExpenseDraft.title = e.target.value; }
      else if (id === 'qa-exp-custom-ronen') {
        const ed = this.quickExpenseDraft; ed.customRonenStr = e.target.value;
        const totalILS = (evalMathExpr(ed.amountStr).value || 0) * (ed.currency === 'ILS' ? 1 : FxEngine.getRate(this.fxCache, ed.currency).rate);
        const rVal = Math.min(totalILS, Math.max(0, parseFloat(e.target.value) || 0));
        ed.customAdiStr = totalILS > 0 ? String(Math.max(0, +(totalILS - rVal).toFixed(2))) : '';
        const adiIn = document.getElementById('qa-exp-custom-adi'); if (adiIn) adiIn.value = ed.customAdiStr;
        this.updateExpenseImpactLive();
      } else if (id === 'qa-exp-custom-adi') {
        const ed = this.quickExpenseDraft; ed.customAdiStr = e.target.value;
        const totalILS = (evalMathExpr(ed.amountStr).value || 0) * (ed.currency === 'ILS' ? 1 : FxEngine.getRate(this.fxCache, ed.currency).rate);
        const aVal = Math.min(totalILS, Math.max(0, parseFloat(e.target.value) || 0));
        ed.customRonenStr = totalILS > 0 ? String(Math.max(0, +(totalILS - aVal).toFixed(2))) : '';
        const ronIn = document.getElementById('qa-exp-custom-ronen'); if (ronIn) ronIn.value = ed.customRonenStr;
        this.updateExpenseImpactLive();
      } else if (id === 'wa-import-box') { this.waRawInput = e.target.value; }
    });

    // Change events
    document.addEventListener('change', e => {
      const el = e.target;
      if (el.dataset.wsDow !== undefined && this.workScheduleDraft) {
        const p = this.workScheduleTab === 'ronen' ? 'ronen' : 'adi';
        const dow = Number(el.dataset.wsDow), idx = Number(el.dataset.wsIdx), field = el.dataset.wsField;
        if (this.workScheduleDraft[p]?.days?.[dow]?.[idx]) this.workScheduleDraft[p].days[dow][idx][field] = el.value;
        return;
      }
      if (el.dataset.dsoPartner && this.dayShiftOverrideDraft) {
        const p = el.dataset.dsoPartner === 'ronen' ? 'ronen' : 'adi';
        const idx = Number(el.dataset.dsoIdx), field = el.dataset.dsoField;
        if (this.dayShiftOverrideDraft[p]?.shifts?.[idx]) {
          this.dayShiftOverrideDraft[p].shifts[idx][field] = el.value;
          this.dayShiftOverrideDraft[p].isCustom = true;
        }
        return;
      }
      if (el.id === 'qa-recurrence') { this.quickTaskDraft.recurrence = el.value || ''; return; }
      if (el.id === 'ce-date' && this.calEventDraft) {
        this.calEventDraft.date = el.value || todayISO(0);
        if (!this.calEventDraft.endDate || this.calEventDraft.endDate < this.calEventDraft.date) {
          this.calEventDraft.endDate = this.calEventDraft.date;
          const edIn = document.getElementById('ce-endDate'); if (edIn) edIn.value = this.calEventDraft.endDate;
        }
        this.updateCalEventConflictPreview(); return;
      }
      if (el.id === 'ce-endDate' && this.calEventDraft) { this.calEventDraft.endDate = el.value >= this.calEventDraft.date ? el.value : this.calEventDraft.date; this.updateCalEventConflictPreview(); return; }
      if (el.id === 'ce-allDay' && this.calEventDraft) { this.calEventDraft.allDay = el.checked; document.getElementById('ce-time-row')?.classList.toggle('hidden', el.checked); this.updateCalEventConflictPreview(); return; }
      if (el.id === 'ce-startTime' && this.calEventDraft) {
        this.calEventDraft.startTime = el.value;
        const sm = timeToMin(el.value), em = timeToMin(this.calEventDraft.endTime);
        if (sm !== null && (em === null || em <= sm)) {
          this.calEventDraft.endTime = minToTime(Math.min(23 * 60 + 59, sm + 60));
          const eIn = document.getElementById('ce-endTime'); if (eIn) eIn.value = this.calEventDraft.endTime;
        }
        this.updateCalEventConflictPreview(); return;
      }
      if (el.id === 'ce-endTime' && this.calEventDraft) { this.calEventDraft.endTime = el.value; this.updateCalEventConflictPreview(); return; }

      if (el.id === 'ai-model-select') { this.settings.aiModel = el.value || 'auto'; this.saveLocalImmediate(); this.toast(this.settings.aiModel === 'auto' ? 'המודל הוגדר לבחירה אוטומטית ✨' : `המודל הוגדר: ${this.settings.aiModel} ✨`, 'indigo'); return; }
      if (el.id === 'fx-curr-select') { this.fxConv.currency = el.value; this.fxConv.usePoolRate = false; this.syncFxConverterUI(); return; }
      if (el.dataset.clKey && this.tripChecklistDraft) { const k = el.dataset.clKey; if (el.checked) this.tripChecklistDraft.selectedKeys.add(k); else this.tripChecklistDraft.selectedKeys.delete(k); this.renderSheet(); return; }
      if (el.id === 'tf-pool-action' && this.tripFinishDraft) {
        const tr = this.tripsMap[this.tripFinishDraft.tripId] || this.selectedTrip;
        const sum = TravelFinanceEngine.computeTripSummary(tr, this.tripExpensesList, this.fxCache);
        const prevBal = computeTripFinishProjection(tr, sum, this.tripFinishDraft.poolAction, this.fxCache).projectedBalance;
        this.tripFinishDraft.poolAction = el.value;
        if (prevBal === 0 && computeTripFinishProjection(tr, sum, el.value, this.fxCache).projectedBalance !== 0) {
          this.tripFinishDraft.settleNow = true; const sChk = document.getElementById('tf-settle-now'); if (sChk) sChk.checked = true;
        }
        this.syncTripFinishUI(); return;
      }
      if (el.id === 'tf-settle-now' && this.tripFinishDraft) { this.tripFinishDraft.settleNow = el.checked; this.syncTripFinishUI(); return; }
      if (el.id === 'tf-close-tasks' && this.tripFinishDraft) { this.tripFinishDraft.closeTasks = el.checked; return; }
      if (el.id === 'tf-archive-trip' && this.tripFinishDraft) { this.tripFinishDraft.archiveTrip = el.checked; this.syncTripFinishUI(); return; }
      if (el.id === 'tf-send-wa' && this.tripFinishDraft) { this.tripFinishDraft.sendWa = el.checked; return; }
      if (el.id === 'trip-select-active') { this.currentTripId = el.value; this.renderHeader(); this.renderMain(); return; }
      if (el.id === 'tc-currency') {
        document.querySelectorAll('[data-act="tc-curr-chip"]').forEach(b => b.className = `payer-card ${b.dataset.val === el.value ? 'active-ronen' : ''}`);
        const rh = document.getElementById('tc-rate-hint'); if (rh) rh.textContent = `₪${formatRateDisplay(FxEngine.getRate(this.fxCache, el.value).rate)}`;
        return;
      }
      if (el.id === 'te-cat-sel' && this.tripExpenseDraft) { this.tripExpenseDraft.category = el.value; this.updateTripExpenseLive(); return; }
      if (el.id === 'te-date' && this.tripExpenseDraft) { this.tripExpenseDraft.date = el.value || todayISO(0); this.syncTripExpenseSheetUI(); return; }
      if (el.id === 'ete-split') { this.syncEditTripExpenseCustomVisibility(); return; }
      if (el.id === 'ete-curr') { const rIn = document.getElementById('ete-rate'); if (rIn) rIn.value = FxEngine.getRate(this.fxCache, el.value).rate; return; }
      if (el.id === 'qa-task-input') { this.updateQuickTaskNLP(el.value); return; }
      if (el.id === 'home-cat-select') { this.taskFilters.category = el.value; this.renderMain(); }
      else if (el.id === 'qa-date-manual') { this.quickTaskDraft.dueDate = el.value; this.quickTaskDraft.touched.date = true; this.syncQuickSheetUI(); }
      else if (el.id === 'qa-time-manual') { this.quickTaskDraft.dueTime = el.value; this.quickTaskDraft.touched.time = true; }
      else if (el.id === 'qa-remind-lead') { this.quickTaskDraft.remindLead = Number(el.value); }
      else if (el.id === 'qa-exp-cat-sel') { this.quickExpenseDraft.category = el.value; }
      else if (el.id === 'qa-exp-date') { this.quickExpenseDraft.date = el.value || todayISO(0); }
      else if (el.id === 'ed-dueDate') { this.syncEditTaskDateChips(); }
      else if (el.id === 'ee-split') { this.syncEditExpenseCustomVisibility(); }
      else if (el.id === 'import-json-file') {
        const f = el.files?.[0]; if (!f) return;
        const r = new FileReader(); r.onload = () => { this.mergeExternalJSON(r.result); el.value = ''; }; r.readAsText(f);
      } else if (el.dataset.waIdx !== undefined) {
        const item = this.waDrafts[Number(el.dataset.waIdx)]; if (!item) return;
        if (el.dataset.waField === 'title') item.title = el.value;
        else if (el.dataset.waField === 'mode') {
          if (el.value === 'NEW') item.targetType = 'new_task';
          else if (el.value === 'SHOPPING') item.targetType = 'shopping';
          else if (el.value === 'EXPENSE') item.targetType = 'expense';
          else { item.targetType = 'subtask'; item.parentTaskId = el.value; }
        }
      }
    });

    // Submit events
    document.addEventListener('submit', e => {
      const form = e.target;
      if (form.dataset.shopEditForm) {
        e.preventDefault();
        const sid = form.dataset.shopEditForm;
        const it = this.shoppingMap[sid];
        const nextTitle = (document.getElementById(`shop-edit-in-${sid}`)?.value || '').trim();
        this.editingShopId = null;
        if (it && nextTitle) {
          this.saveShoppingItem({ ...it, title: nextTitle, icon: guessShoppingIcon(nextTitle) }, 'עדכן/ה פריט קניות');
          this.rememberShoppingTitle(nextTitle);
        } else {
          this.renderMain();
        }
        return;
      }
      if (form.id === 'cal-event-form' && this.calEventDraft) {
        e.preventDefault();
        const d = this.calEventDraft;
        const title = (document.getElementById('ce-title')?.value || '').trim();
        if (!title) return;
        const date = document.getElementById('ce-date')?.value || todayISO(0);
        const rawEnd = document.getElementById('ce-endDate')?.value || date;
        const allDay = Boolean(document.getElementById('ce-allDay')?.checked);
        const startTime = allDay ? '' : (document.getElementById('ce-startTime')?.value || '18:00');
        const endTime = allDay ? '' : (document.getElementById('ce-endTime')?.value || '');
        const sM = !allDay ? timeToMin(startTime) : null, eM = !allDay ? timeToMin(endTime) : null;
        const endDate = (rawEnd > date) ? rawEnd : (sM !== null && eM !== null && eM <= sM ? addDaysISO(date, 1) : date);
        const location = (document.getElementById('ce-location')?.value || '').trim();
        const notes = (document.getElementById('ce-notes')?.value || '').trim();

        const saved = this.saveEvent({
          ...(this.editingEventId ? this.eventsMap[this.editingEventId] : {}),
          title, who: d.who, date, endDate, allDay, startTime, endTime,
          category: d.category, location, notes
        }, this.editingEventId ? 'ערך/ה אירוע' : 'הוסיף/ה אירוע');

        this.calAnchorDate = saved.date;
        this.calSelectedDate = saved.date;
        this.sheet = null; this.calEventDraft = null; this.editingEventId = null;
        this.renderSheet(); this.renderMain(); this.renderNav();
        FeedbackEngine.play('complete', this.settings.soundEnabled);
        this.toast(`🗓️ נשמר בלוח: "${saved.title}" (${formatShortHebDate(saved.date)})`, 'indigo', [
          { label: '📅 .ics', onClick: () => AlertEngine.exportEventICS(saved) },
          { label: '↩️ בטל', onClick: () => this.deleteEvent(saved.id) }
        ], 7000);
        return;
      }

      if (form.id === 'trip-checklist-form' && this.tripChecklistDraft) {
        e.preventDefault();
        const d = this.tripChecklistDraft, trip = this.tripsMap[d.tripId] || this.selectedTrip;
        if (!trip || !d.selectedKeys.size) { this.toast('בחר לפחות משימה אחת להוספה', 'amber'); return; }
        const existingSet = new Set(this.tasksList.filter(t => t.category === 'trip' && (!t.tripId || t.tripId === trip.id)).map(t => t.title.trim().toLowerCase()));
        let added = 0;
        for (const pk of TRIP_CHECKLIST_TEMPLATES) {
          for (const it of pk.items) {
            if (!d.selectedKeys.has(it.key) || existingSet.has(it.title.trim().toLowerCase())) continue;
            const nt = normTask({ title: it.title, category: 'trip', assignee: it.assignee || 'both', priority: it.priority || 'medium', dueDate: calcTripChecklistDueDate(trip, it.offsetDays), tripId: trip.id, remindLead: this.settings.alertLeadDays }, this.user);
            this.tasksMap[nt.id] = nt; this.cloud.atomicWrite('tasks', nt.id, nt); existingSet.add(it.title.trim().toLowerCase()); added++;
          }
        }
        this.sheet = null; this.tripChecklistDraft = null; this.saveLocalImmediate();
        if (added > 0) this.logAudit('הוסיף/ה צ׳ק-ליסט טיסה', `${added} משימות ל-${trip.name}`);
        this.renderAll();
        if (added > 0) { FeedbackEngine.play('complete', this.settings.soundEnabled); this.toast(`נוספו ${added} משימות צ׳ק-ליסט ל-${trip.name} 🧳`, 'emerald'); }
        return;
      }

      if (form.id === 'trip-finish-form' && this.tripFinishDraft) {
        e.preventDefault();
        const tf = this.tripFinishDraft, trip = this.tripsMap[tf.tripId] || this.selectedTrip; if (!trip) return;
        let sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache), didChange = false;
        if (trip.cashMode === 'shared_pool' && sum.pool.remainingCents > 0 && tf.poolAction !== 'skip') {
          const rem = Math.max(0, sum.pool.remainingCents), rate = sum.pool.weightedRate || FxEngine.getRate(this.fxCache, trip.currency).rate;
          const keeper = ['ronen', 'adi', 'joint'].includes(tf.poolAction) ? tf.poolAction : 'joint';
          this.saveTripExpense(normTripExpense({ tripId: trip.id, entryType: 'pool_refund', title: keeper === 'joint' ? 'סגירת עודף מזומן (חולק 50/50)' : `סגירת עודף מזומן (נשמר אצל ${USERS[keeper].name})`, currency: trip.currency, foreignCents: rem, rateUsed: rate, rateDate: todayISO(0), amountAgorot: Math.round(rem * rate), paymentMethod: 'shared_pool', paidBy: keeper, date: todayISO(0), createdBy: this.user }, this.user), 'סגר/ה עודף מזומן בסיום טיול');
          didChange = true; sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
        }
        if (tf.settleNow && sum.balanceAgorot !== 0) {
          const paidBy = sum.balanceAgorot > 0 ? 'adi' : 'ronen', absAg = Math.abs(sum.balanceAgorot);
          this.saveTripExpense(normTripExpense({ tripId: trip.id, entryType: 'settlement', title: `העברת סגירת טיול (${USERS[paidBy].name} ← ${paidBy === 'adi' ? 'רונן' : 'עדי'})`, currency: 'ILS', foreignCents: absAg, rateUsed: 1, amountAgorot: absAg, paymentMethod: 'personal_card', paidBy, splitType: 'settlement', date: todayISO(0), createdBy: this.user }, this.user), 'סגר/ה חשבון טיול');
          didChange = true;
        }
        if (tf.closeTasks) {
          const nowIso = new Date().toISOString();
          const openTripTasks = this.tasksList.filter(t => t.category === 'trip' && !t.done && (!t.tripId || t.tripId === trip.id));
          for (const t of openTripTasks) { const doneT = normTask({ ...t, done: true, completedAt: nowIso, completedBy: this.user, updatedAt: nowIso }, this.user); this.tasksMap[doneT.id] = doneT; this.cloud.atomicWrite('tasks', doneT.id, doneT); }
          if (openTripTasks.length) didChange = true;
        }
        let finalTrip = this.tripsMap[trip.id] || trip;
        if (tf.archiveTrip && finalTrip.status !== 'archived') {
          this.saveTrip({ ...finalTrip, status: 'archived' }, 'סיים/ה וארכב/ה טיול');
          this.hubTiles.travel = false; this.tab = this.startTab === 'travel' ? 'hub' : this.startTab; this.travelView = 'hub';
          finalTrip = this.tripsMap[trip.id] || { ...finalTrip, status: 'archived' }; didChange = true;
        }
        const shouldSendWa = Boolean(tf.sendWa);
        this.sheet = null; this.tripFinishDraft = null; this.saveLocalImmediate(); this.renderAll();
        if (didChange) { FeedbackEngine.play('complete', this.settings.soundEnabled); FeedbackEngine.confetti(); this.toast(`הטיול "${finalTrip.name}" סוכם ונסגר בהצלחה! 🏁✈️`, 'emerald'); }
        if (shouldSendWa) window.open(`https://wa.me/?text=${encodeURIComponent(this.composeTripSummaryText(finalTrip))}`, '_blank');
        return;
      }

      if (form.id === 'apay-sim-form') {
        e.preventDefault();
        this.executeAutoExpense({ amount: document.getElementById('apay-sim-amount')?.value.trim() || '', title: document.getElementById('apay-sim-merchant')?.value.trim() || '', card: document.getElementById('apay-sim-card')?.value.trim() || '', target: 'auto' });
        return;
      }
      if (form.id === 'shop-add-form') {
        e.preventDefault();
        const inp = document.getElementById('shop-add-input'), raw = inp?.value.trim(); if (!raw) return;
        if (inp) inp.value = ''; this.hideShoppingSuggestions();
        const cnt = this.addShoppingFromText(raw);
        const afterInp = document.getElementById('shop-add-input'); if (afterInp) { afterInp.value = ''; afterInp.focus(); }
        if (cnt > 1) this.toast(`נוספו ${cnt} פריטים לקניות 🛒`, 'emerald');
        return;
      }
      if (form.id === 'trip-create-form') {
        e.preventDefault();
        const name = document.getElementById('tc-name')?.value.trim(); if (!name) return;
        const currency = document.getElementById('tc-currency')?.value || 'EUR', cashMode = document.getElementById('tc-cashMode')?.value || 'shared_pool';
        const status = document.getElementById('tc-status-val')?.value || 'active', startDate = document.getElementById('tc-startDate')?.value || '', endDate = document.getElementById('tc-endDate')?.value || '', budgetILS = Number(document.getElementById('tc-budgetILS')?.value) || 0;
        const trip = normTrip({ name, currency, lastCurrency: currency, cashMode, status, startDate, endDate, budgetILS, createdBy: this.user }, this.user);
        this.sheet = null; this.tab = 'travel'; this.travelView = 'hub'; this.saveTrip(trip, 'פתח/ה טיול');
        if (cashMode === 'shared_pool') {
          const fx = FxEngine.getRate(this.fxCache, currency), depDate = startDate || todayISO(0);
          for (const d of [{ payer: 'ronen', val: parseFloat(document.getElementById('tc-pool-ronen')?.value || '0'), title: 'הפקדת מזומן פתיחה (רונן)' }, { payer: 'adi', val: parseFloat(document.getElementById('tc-pool-adi')?.value || '0'), title: 'הפקדת מזומן פתיחה (עדי)' }, { payer: 'joint', val: parseFloat(document.getElementById('tc-pool-joint')?.value || '0'), title: 'הפקדת מזומן פתיחה (משותף)' }]) {
            if (d.val > 0) { const fc = Math.round(d.val * 100); this.saveTripExpense(normTripExpense({ tripId: trip.id, entryType: 'pool_deposit', title: d.title, currency, foreignCents: fc, rateUsed: fx.rate, rateDate: fx.date || todayISO(0), amountAgorot: Math.round(fc * fx.rate), paymentMethod: d.payer === 'joint' ? 'joint_card' : 'personal_cash', paidBy: d.payer, date: depDate, createdBy: this.user }, this.user), ''); }
          }
        }
        this.renderAll(); FeedbackEngine.play('complete', this.settings.soundEnabled);
        this.toast(`הטיול "${trip.name}" נפתח! ✈️`, 'emerald', { label: '📋 צ׳ק-ליסט?', onClick: () => this.openTripChecklist(trip.id) });
        return;
      }
      if (form.id === 'trip-settings-form') {
        e.preventDefault();
        const id = document.getElementById('ts-id')?.value, prev = this.tripsMap[id]; if (!prev) return;
        const updated = normTrip({ ...prev, name: document.getElementById('ts-name')?.value.trim() || prev.name, currency: document.getElementById('ts-currency')?.value || prev.currency, cashMode: document.getElementById('ts-cashMode')?.value || prev.cashMode, startDate: document.getElementById('ts-startDate')?.value || '', endDate: document.getElementById('ts-endDate')?.value || '', budgetILS: Number(document.getElementById('ts-budgetILS')?.value) || 0, status: document.getElementById('ts-status')?.value || prev.status }, this.user);
        this.sheet = null; this.editingTrip = null; this.saveTrip(updated, 'עדכן/ה הגדרות טיול');
        if (updated.status === 'archived') { this.hubTiles.travel = false; this.saveLocalImmediate(); }
        this.renderAll(); this.toast(updated.status === 'archived' ? `הטיול "${updated.name}" הועבר לארכיון 📦` : 'הגדרות הטיול נשמרו! ✈️', 'emerald');
        return;
      }
      if (form.id === 'trip-expense-form' && this.tripExpenseDraft) {
        e.preventDefault();
        const td = this.tripExpenseDraft, trip = this.tripsMap[td.tripId] || this.selectedTrip; if (!trip) return;
        const ev = evalMathExpr(document.getElementById('te-amount')?.value || ''), amt = ev.valid ? ev.value : 0;
        if (!(amt > 0)) { this.toast(ev.error || 'הזן סכום תקין גדול מ-0', 'rose'); return; }
        const catId = document.getElementById('te-cat-sel')?.value || td.category;
        const title = document.getElementById('te-title')?.value.trim() || (TRIP_CATEGORIES[catId]?.label || 'הוצאת טיול');
        const rInfo = this.getEffectiveTripExpenseRate(trip, td), foreignCents = Math.round(amt * 100), agorot = Math.round(foreignCents * rInfo.rate);
        const exp = normTripExpense({ tripId: trip.id, entryType: 'expense', title, category: catId, currency: td.currency, foreignCents, rateUsed: rInfo.rate, rateDate: rInfo.date, amountAgorot: agorot, paymentMethod: td.paymentMethod, paidBy: td.paymentMethod === 'joint_card' ? 'joint' : td.paidBy, splitType: td.paymentMethod === 'joint_card' ? 'equal' : td.splitType, ronenShareAgorot: td.splitType === 'custom' ? Math.round((parseFloat(td.customRonenStr) || 0) * 100) : 0, date: document.getElementById('te-date')?.value || todayISO(0), createdBy: this.user }, this.user);
        this.sheet = null; this.tripExpenseDraft = null; this.renderSheet(); this.renderNav();
        this.saveTripExpense(exp, 'רשם/ה הוצאת טיול'); FeedbackEngine.play('coin', this.settings.soundEnabled);
        this.toast(`נשמר ב-${trip.name}: ${exp.title} (${formatILS(exp.amountAgorot)})`, 'emerald');
        return;
      }
      if (form.id === 'edit-trip-expense-form' && this.editingTripExpense) {
        e.preventDefault();
        const prev = this.editingTripExpense, orig = parseFloat(document.getElementById('ete-orig')?.value || '0'); if (!(orig > 0)) return;
        const curr = document.getElementById('ete-curr')?.value || prev.currency, rate = curr === 'ILS' ? 1 : (parseFloat(document.getElementById('ete-rate')?.value || '0') || prev.rateUsed);
        const fc = Math.round(orig * 100), split = document.getElementById('ete-split')?.value || prev.splitType;
        const updated = normTripExpense({ ...prev, title: document.getElementById('ete-title')?.value.trim() || prev.title, date: document.getElementById('ete-date')?.value || prev.date, currency: curr, foreignCents: fc, rateUsed: rate, amountAgorot: Math.round(fc * rate), paymentMethod: document.getElementById('ete-method')?.value || prev.paymentMethod, paidBy: document.getElementById('ete-payer')?.value || prev.paidBy, splitType: split, category: document.getElementById('ete-cat')?.value || prev.category, ronenShareAgorot: split === 'custom' ? Math.round((parseFloat(document.getElementById('ete-custom-ronen')?.value || '0')) * 100) : 0 }, this.user);
        this.sheet = null; this.editingTripExpense = null; this.renderSheet(); this.saveTripExpense(updated, 'ערך/ה תנועת טיול');
        this.toast('תנועת הטיול עודכנה! ✏️', 'emerald'); return;
      }
      if (form.id === 'trip-deposit-form') {
        e.preventDefault();
        const trip = this.selectedTrip; if (!trip) return;
        const amt = parseFloat(document.getElementById('td-amount')?.value || '0'); if (!(amt > 0)) return;
        const payer = document.getElementById('td-payer')?.value || this.user, manualILS = parseFloat(document.getElementById('td-ils')?.value || '0'), date = document.getElementById('td-date')?.value || todayISO(0);
        const fx = FxEngine.getRate(this.fxCache, trip.currency), fc = Math.round(amt * 100), agorot = manualILS > 0 ? Math.round(manualILS * 100) : Math.round(fc * fx.rate);
        this.sheet = null; this.renderSheet();
        this.saveTripExpense(normTripExpense({ tripId: trip.id, entryType: 'pool_deposit', title: `הוספת מזומן לקופה (${payer === 'joint' ? 'משותף' : USERS[payer].name})`, currency: trip.currency, foreignCents: fc, rateUsed: fc > 0 ? (agorot / fc) : fx.rate, rateDate: fx.date || todayISO(0), amountAgorot: agorot, paymentMethod: payer === 'joint' ? 'joint_card' : 'personal_cash', paidBy: payer, date, createdBy: this.user }, this.user), 'הוסיף/ה מזומן לקופת טיול');
        FeedbackEngine.play('coin', this.settings.soundEnabled); this.toast(`נוספו ${formatForeign(fc, trip.currency)} לקופת המזומן 💵`, 'emerald'); return;
      }
      if (form.id === 'trip-reconcile-form') {
        e.preventDefault();
        const trip = this.selectedTrip; if (!trip) return;
        const raw = document.getElementById('tr-actual')?.value; if (raw === '' || raw === undefined) return;
        const actualCents = Math.max(0, Math.round((parseFloat(raw) || 0) * 100));
        const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache), diffCents = sum.pool.remainingCents - actualCents;
        this.sheet = null; this.renderSheet();
        if (diffCents === 0) { this.toast('המעטפה כבר מאוזנת בול! ✨', 'emerald'); return; }
        const rate = sum.pool.weightedRate || FxEngine.getRate(this.fxCache, trip.currency).rate;
        if (diffCents > 0) this.saveTripExpense(normTripExpense({ tripId: trip.id, entryType: 'expense', title: 'הוצאות קטנות במזומן (יישור מעטפה)', category: 'other', currency: trip.currency, foreignCents: diffCents, rateUsed: rate, rateDate: todayISO(0), amountAgorot: Math.round(diffCents * rate), paymentMethod: 'shared_pool', paidBy: 'joint', splitType: 'equal', date: todayISO(0), createdBy: this.user }, this.user), 'יישר/ה קופת מזומן');
        else this.saveTripExpense(normTripExpense({ tripId: trip.id, entryType: 'pool_deposit', title: 'התאמת יתרת מעטפה (עודף)', currency: trip.currency, foreignCents: Math.abs(diffCents), rateUsed: rate, rateDate: todayISO(0), amountAgorot: Math.round(Math.abs(diffCents) * rate), paymentMethod: 'joint_card', paidBy: 'joint', date: todayISO(0), createdBy: this.user }, this.user), 'יישר/ה קופת מזומן');
        FeedbackEngine.play('complete', this.settings.soundEnabled); this.toast(`המעטפה יושרה ל-${formatForeign(actualCents, trip.currency)} ⚖️`, 'emerald'); return;
      }
      if (form.id === 'trip-closeout-form') {
        e.preventDefault();
        const trip = this.selectedTrip; if (!trip) return;
        const keeper = document.getElementById('tco-keeper')?.value || 'joint', sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache), rem = Math.max(0, sum.pool.remainingCents);
        this.sheet = null; this.renderSheet(); if (rem <= 0) return;
        const rate = sum.pool.weightedRate || FxEngine.getRate(this.fxCache, trip.currency).rate;
        this.saveTripExpense(normTripExpense({ tripId: trip.id, entryType: 'pool_refund', title: keeper === 'joint' ? 'סגירת עודף מזומן (חולק 50/50)' : `סגירת עודף מזומן (נשמר אצל ${USERS[keeper].name})`, currency: trip.currency, foreignCents: rem, rateUsed: rate, rateDate: todayISO(0), amountAgorot: Math.round(rem * rate), paymentMethod: 'shared_pool', paidBy: keeper, date: todayISO(0), createdBy: this.user }, this.user), 'סגר/ה עודף מזומן');
        FeedbackEngine.play('complete', this.settings.soundEnabled); this.toast('קופת המזומן נסגרה והמאזן התעדכן! 🏁', 'emerald'); return;
      }
      if (form.id === 'trip-settle-form') {
        e.preventDefault();
        const trip = this.selectedTrip; if (!trip) return;
        const amt = parseFloat(document.getElementById('tst-amount')?.value || '0'), paidBy = document.getElementById('tst-payer')?.value || 'adi', shouldArchive = document.getElementById('tst-archive')?.checked;
        if (!(amt > 0)) return;
        this.sheet = null; this.renderSheet();
        this.saveTripExpense(normTripExpense({ tripId: trip.id, entryType: 'settlement', title: `העברת סגירת טיול (${USERS[paidBy].name} ← ${paidBy === 'adi' ? 'רונן' : 'עדי'})`, currency: 'ILS', foreignCents: Math.round(amt * 100), rateUsed: 1, amountAgorot: Math.round(amt * 100), paymentMethod: 'personal_card', paidBy, splitType: 'settlement', date: todayISO(0), createdBy: this.user }, this.user), 'סגר/ה חשבון טיול');
        if (shouldArchive) { this.saveTrip({ ...trip, status: 'archived' }, 'ארכב/ה טיול'); this.hubTiles.travel = false; this.saveLocalImmediate(); }
        FeedbackEngine.play('complete', this.settings.soundEnabled); FeedbackEngine.confetti(); this.toast('חשבון הטיול נסגר בהצלחה! 🤝✈️', 'emerald'); return;
      }
      if (form.dataset.subForm) {
        e.preventDefault();
        const tid = form.dataset.subForm, title = document.getElementById(`sub-input-${tid}`)?.value.trim();
        if (!title || !this.tasksMap[tid]) return;
        const t = this.tasksMap[tid];
        this.saveTask({ ...t, subtasks: [...(t.subtasks || []), { id: uid('s'), title, done: false }] }, `הוסיף/ה שלב ("${title}")`);
        FeedbackEngine.play('pop', this.settings.soundEnabled); setTimeout(() => document.getElementById(`sub-input-${tid}`)?.focus(), 10); return;
      }
      if (form.id === 'quick-task-form') {
        e.preventDefault();
        const raw = document.getElementById('qa-task-input')?.value.trim(); if (!raw) return;
        const p = NLPEngine.parseQuickTaskInput(raw, this.user), td = this.quickTaskDraft;
        const dueTime = document.getElementById('qa-time-manual')?.value || td.dueTime || p.dueTime;
        let dueDate = document.getElementById('qa-date-manual')?.value || (td.touched.date ? td.dueDate : (td.dueDate || p.dueDate));
        if (dueTime && !dueDate) dueDate = todayISO(0);
        const recurrence = document.getElementById('qa-recurrence')?.value || td.recurrence || '';
        const task = normTaskWithMeta({ title: p.cleanTitle || raw, assignee: td.touched.assignee ? td.assignee : (p.assignee || td.assignee), category: td.touched.category ? td.category : (p.category || td.category), priority: td.touched.priority ? td.priority : (p.priority || td.priority), dueDate, dueTime, remindLead: Number(document.getElementById('qa-remind-lead')?.value ?? td.remindLead), estimatedBudget: p.estimatedBudget || td.estimatedBudget, tripId: (td.touched.category ? td.category : (p.category || td.category)) === 'trip' ? (td.tripId || '') : '', recurrence }, this.user);
        this.sheet = null; this.renderSheet(); this.renderNav();
        this.saveTask(task, 'הוסיף/ה משימה'); FeedbackEngine.play('pop', this.settings.soundEnabled);
        if (this.settings.ntfyTopic && this.settings.ntfyOnAssign && task.assignee !== this.user) AlertEngine.sendNtfyPush(this.settings.ntfyTopic, `⚡ ${USERS[this.user].name} הוסיף/ה: ${task.title}`);
        if (task.dueDate) this.toast(`נוספה משימה: "${task.title}"`, 'indigo', { label: '📅 ליומן', onClick: () => AlertEngine.exportICS([task], `task-${task.id}.ics`) }, 7000);
        else this.toast(`נוספה משימה: "${task.title}"`, 'indigo');
        if (this.hasAnyAIKey && this.settings.aiAutoRefine !== false && raw.length >= 6) this.runBackgroundTaskRefine(task.id, raw, { ...td.touched });
        return;
      }
      if (form.id === 'quick-expense-form') {
        e.preventDefault();
        const ed = this.quickExpenseDraft, ev = evalMathExpr(document.getElementById('qa-exp-amount')?.value || ''), amt = ev.valid ? ev.value : 0;
        if (!(amt > 0)) { this.toast(ev.error || 'הזן סכום תקין גדול מ-0', 'rose'); return; }
        const catId = document.getElementById('qa-exp-cat-sel')?.value || ed.category;
        const defTitle = ed.splitType === 'to_joint' ? 'התקבל להעברה למשותף' : ed.splitType === 'joint_transfer' ? 'הועבר לחשבון המשותף' : (CATEGORIES[catId]?.label || 'הוצאה');
        const title = document.getElementById('qa-exp-title')?.value.trim() || defTitle;
        const rate = ed.currency === 'ILS' ? 1 : FxEngine.getRate(this.fxCache, ed.currency).rate, agorot = Math.round(amt * rate * 100);
        const exp = normExpense({ ...ed, title, category: catId, date: document.getElementById('qa-exp-date')?.value || todayISO(0), amountAgorot: agorot, originalAmount: amt, rateUsed: rate, ronenShareAgorot: ed.splitType === 'custom' ? Math.round((parseFloat(ed.customRonenStr) || 0) * 100) : 0, createdBy: this.user });
        this.sheet = null; this.renderSheet(); this.renderNav();
        this.saveExpense(exp, ed.splitType === 'to_joint' ? 'רשם/ה כסף למשותף' : ed.splitType === 'joint_transfer' ? 'העביר/ה למשותף' : 'רשם/ה הוצאה');
        FeedbackEngine.play('coin', this.settings.soundEnabled);
        if (this.settings.ntfyTopic && this.settings.ntfyOnExpense && exp.paymentMethod === 'personal' && !FinanceEngine.isToJointType(exp)) {
          const fin = FinanceEngine.computeSummary(this.expensesList);
          AlertEngine.sendNtfyPush(this.settings.ntfyTopic, `💸 ${USERS[this.user].name} רשם/ה: ${exp.title} (${formatILS(exp.amountAgorot)}). מאזן: ${fin.direction.shortText}`);
        }
        this.toast(`${ed.splitType === 'to_joint' ? '🏦 נשמר למשותף' : ed.splitType === 'joint_transfer' ? '✅ הועבר למשותף' : 'נרשמה הוצאה'}: ${exp.title} (${formatILS(exp.amountAgorot)})`, 'emerald');
        return;
      }
      if (form.id === 'edit-task-form' && this.editingTask) {
        e.preventDefault();
        const dueTime = document.getElementById('ed-dueTime').value; let dueDate = document.getElementById('ed-dueDate').value;
        if (dueTime && !dueDate) dueDate = todayISO(0);
        const recurrence = document.getElementById('ed-recurrence')?.value ?? this.editingTask.recurrence ?? '';
        const updated = { ...this.editingTask, title: document.getElementById('ed-title').value.trim(), assignee: document.getElementById('ed-assignee').value, category: document.getElementById('ed-category').value, priority: document.getElementById('ed-priority').value, dueDate, dueTime, remindLead: Number(document.getElementById('ed-remindLead').value), estimatedBudget: Number(document.getElementById('ed-budget').value) || 0, link: document.getElementById('ed-link').value.trim(), notes: document.getElementById('ed-notes').value.trim(), recurrence, subtasks: this.readEditSubtasksFromDOM() };
        this.sheet = null; this.editingTask = null; this.renderSheet(); this.saveTask(updated, 'ערך/ה משימה'); this.toast('המשימה עודכנה! ✏️', 'emerald'); return;
      }
      if (form.id === 'edit-expense-form' && this.editingExpense) {
        e.preventDefault();
        const amt = parseFloat(document.getElementById('ee-amount').value || '0'); if (!(amt > 0)) return;
        const prev = this.editingExpense;
        const splitType = document.getElementById('ee-split').value;
        const newAgorot = Math.round(amt * 100);
        const keepFx = prev.currency && prev.currency !== 'ILS' && prev.rateUsed > 0;
        const origAmt = keepFx ? (newAgorot === prev.amountAgorot ? prev.originalAmount : +(amt / prev.rateUsed).toFixed(2)) : amt;
        const updated = { ...prev, title: document.getElementById('ee-title').value.trim(), amountAgorot: newAgorot, originalAmount: origAmt, currency: keepFx ? prev.currency : 'ILS', rateUsed: keepFx ? prev.rateUsed : 1, date: document.getElementById('ee-date').value || todayISO(0), paymentMethod: document.getElementById('ee-method').value, paidBy: document.getElementById('ee-payer').value, splitType, ronenShareAgorot: splitType === 'custom' ? Math.round((parseFloat(document.getElementById('ee-custom-ronen')?.value || '0')) * 100) : 0, category: document.getElementById('ee-cat').value };
        this.sheet = null; this.editingExpense = null; this.renderSheet(); this.saveExpense(updated, 'ערך/ה הוצאה'); this.toast('ההוצאה עודכנה!', 'emerald'); return;
      }
      if (form.id === 'settle-form') {
        e.preventDefault();
        const amt = parseFloat(document.getElementById('st-amount').value || '0'), paidBy = document.getElementById('st-payer').value, sendWa = document.getElementById('st-send-wa')?.checked;
        if (!(amt > 0)) return;
        const set = normExpense({ title: `העברת התחשבנות (${USERS[paidBy].name} ← ${paidBy === 'adi' ? 'רונן' : 'עדי'})`, amountAgorot: Math.round(amt * 100), paymentMethod: 'personal', paidBy, splitType: 'settlement', category: 'bills', date: todayISO(0), createdBy: this.user });
        this.sheet = null; this.settleDraft = null; this.renderSheet(); this.saveExpense(set, 'סגר/ה התחשבנות');
        FeedbackEngine.play('complete', this.settings.soundEnabled); FeedbackEngine.confetti(); this.toast('ההעברה נרשמה והמאזן עודכן! 🤝', 'emerald');
        if (sendWa) window.open(`https://wa.me/?text=${encodeURIComponent(`🤝 סגרנו התחשבנות! נרשמה העברה של ${formatILS(set.amountAgorot)} (${USERS[paidBy].name} ← ${paidBy === 'adi' ? 'רונן' : 'עדי'}). המאזן התעדכן באפליקציה ✨`)}`, '_blank');
      }
    });

    // Click delegation
    document.addEventListener('click', e => {
      if (this.suppressNextClick) { this.suppressNextClick = false; e.preventDefault(); e.stopPropagation(); return; }
      if (!e.target.closest('#shop-add-wrap')) this.hideShoppingSuggestions();
      if (e.target.id === 'peek-backdrop') { if (!this._peekPointerDown && Date.now() - this.peekOpenedAt > 360) this.closePeek(); return; }
      if (e.target.id === 'sheet-backdrop') { if (this._peekPointerDown || (this._sheetOpenedAt && Date.now() - this._sheetOpenedAt < 360)) return; this.stopVoiceRecognition(true); this.confirmDelTripId = null; this.settleDraft = null; this.sheet = null; this.renderSheet(); this.renderNav(); return; }
      const calcBtn = e.target.closest('[data-calc-target]');
      if (calcBtn) { if (e.detail === 0) this.handleCalcTap(calcBtn); return; }
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const act = btn.dataset.act;

      if (act === 'close-sheet') { this.stopVoiceRecognition(true); this.confirmDelTripId = null; this.settleDraft = null; this.sheet = null; this.renderSheet(); this.renderNav(); return; }
      if (act === 'close-peek') { this.closePeek(); return; }

      // Direct Actions inside Peek Pop-up (v6.0 — refresh in-place without closing!)
      if (act === 'peek-check-task') { this.toggleTaskDone(btn.dataset.id, true); return; }
      if (act === 'peek-del-task') { this.deleteTask(btn.dataset.id); return; }
      if (act === 'peek-check-shop') { this.toggleShoppingItem(btn.dataset.id, true); return; }
      if (act === 'peek-del-shop') { this.deleteShoppingItem(btn.dataset.id); return; }
      if (act === 'peek-del-expense') { this.deleteExpense(btn.dataset.id); return; }
      if (act === 'peek-edit-expense') {
        const ex = this.expensesMap[btn.dataset.id]; if (!ex) return;
        this.closePeek({ keepScrollLock: true }); this.editingExpense = JSON.parse(JSON.stringify(ex)); this.sheet = 'edit-expense'; this.renderSheet(); return;
      }
      if (act === 'peek-del-trip-exp') { this.deleteTripExpense(btn.dataset.id); return; }
      if (act === 'peek-del-event') { this.deleteEvent(btn.dataset.id); return; }
      if (act === 'peek-open-cal-day') {
        const dt = btn.dataset.date || todayISO(0);
        this.closePeek(); this.userNavigated = true; this.tab = 'calendar'; this.calViewMode = 'week';
        this.calAnchorDate = dt; this.calSelectedDate = dt;
        this.renderHeader(); this.renderMain(); this.renderNav(); window.scrollTo(0, 0); return;
      }
      if (act === 'peek-open-full') {
        this.stopVoiceRecognition(true);
        const pk = btn.dataset.peek; this.closePeek(); this.userNavigated = true;
        if (pk === 'tasks') { this.tab = 'home'; this.taskFilters.radarOnly = false; }
        else if (pk === 'shopping') this.tab = 'shopping';
        else if (pk === 'wallet') this.tab = 'wallet';
        else if (pk === 'calendar') this.tab = 'calendar';
        else if (pk === 'radar') { this.tab = 'home'; this.taskFilters.radarOnly = true; }
        else if (pk === 'travel' || pk === 'travel-expenses') { this.tab = 'travel'; this.travelView = pk === 'travel-expenses' ? 'expenses' : 'hub'; }
        else if (pk === 'travel-balance') { this.tab = 'travel'; this.travelView = 'balance'; }
        else if (pk === 'travel-pool') { this.tab = 'travel'; this.travelView = 'pool'; }
        else if (pk === 'travel-tasks') { this.tab = 'travel'; this.travelView = 'tasks'; }
        this.renderHeader(); this.renderMain(); this.renderNav(); window.scrollTo(0, 0); return;
      }

      // Ambient Backgrounds & Visual Themes (v6.0 / v6.2)
      if (act === 'set-bg-theme') {
        const val = btn.dataset.val;
        if (BG_THEMES.some(b => b.id === val)) {
          this.visuals.bg = val;
          this.visuals.autoDayNight = false;
          if (val !== 'night') this.visuals.dayBg = val;
          this.saveLocalImmediate(); this.applyTheme(); this.renderHeader(); this.renderMain(); this.renderSheet();
          this.toast(`רקע הוחלף ל-${BG_THEMES.find(b => b.id === val)?.label} 🎨`, 'indigo');
        }
        return;
      }
      if (act === 'toggle-vis-auto') {
        this.visuals.autoDayNight = !this.visuals.autoDayNight;
        this.saveLocalImmediate(); this.applyTheme(); this.renderHeader(); this.renderMain(); this.renderSheet();
        this.toast(this.visuals.autoDayNight ? 'מעבר אוטומטי יום/לילה הופעל 🌗' : 'מעבר אוטומטי כובה', 'indigo');
        return;
      }
      if (act === 'toggle-vis-anim') {
        this.visuals.animateBg = !this.visuals.animateBg;
        this.saveLocalImmediate(); this.applyTheme(); this.renderSheet();
        this.toast(this.visuals.animateBg ? 'הנפשת רקע קלה הופעלה ✨' : 'הנפשת רקע כובתה (מצב סטטי)', 'indigo');
        return;
      }
      if (act === 'toggle-vis-dark-cal') {
        this.visuals.darkCalendar = !this.visuals.darkCalendar;
        this.saveLocalImmediate(); this.renderMain(); this.renderSheet();
        this.toast(this.visuals.darkCalendar ? 'לוח שנה על רקע כהה הופעל 🗓️' : 'לוח שנה תואם למצב האפליקציה', 'indigo');
        return;
      }

      // "To Joint" 1-Tap Settlement (v6.0)
      if (act === 'confirm-joint-transfer') {
        const who = btn.dataset.who === 'adi' ? 'adi' : 'ronen';
        const agorot = Math.max(0, Math.round(Number(btn.dataset.agorot) || 0));
        if (!(agorot > 0)) return;
        const trExp = normExpense({
          title: `העברה לחשבון המשותף (${USERS[who].name})`,
          amountAgorot: agorot, originalAmount: +(agorot / 100).toFixed(2),
          currency: 'ILS', paymentMethod: 'personal', paidBy: who,
          splitType: 'joint_transfer', category: 'bills', date: todayISO(0), createdBy: this.user
        });
        this.sheet = null; this.renderSheet(); this.renderNav();
        this.saveExpense(trExp, 'העביר/ה למשותף');
        FeedbackEngine.play('complete', this.settings.soundEnabled);
        this.toast(`✅ נרשמה העברה למשותף: ${USERS[who].name} ${formatILS(agorot)}`, 'emerald', {
          label: '↩️ בטל',
          onClick: () => { delete this.expensesMap[trExp.id]; this.cloud.atomicWrite('expenses', trExp.id, null); this.saveLocal(); this.renderMainPreservingFocus(); this.toast('ההעברה למשותף בוטלה', 'dark'); }
        }, 7000);
        return;
      }

      // Calendar Controls & Work Schedule Editor (v6.0 / v6.2)
      if (act === 'cal-open-day') {
        const dt = btn.dataset.date || todayISO(0);
        this.stopVoiceRecognition(true); this.userNavigated = true; this.tab = 'calendar';
        this.calViewMode = 'week'; this.calAnchorDate = dt; this.calSelectedDate = dt;
        this.renderHeader(); this.renderMain(); this.renderNav(); window.scrollTo(0, 0); return;
      }
      if (act === 'cal-select-day') {
        const dt = btn.dataset.date; if (!dt) return;
        this.calSelectedDate = dt;
        if (this.tab === 'hub' && this.updateHubCalendarSelectedDay(dt)) return;
        this.renderMain(); return;
      }
      if (act === 'open-free-slots') {
        this.stopVoiceRecognition(true);
        this.sheet = 'cal-free-slots';
        this.renderSheet(); this.renderNav(); return;
      }
      if (act === 'free-slot-filter') {
        this.freeSlotsFilter = btn.dataset.val || 'all';
        this.renderSheet(); return;
      }
      if (act === 'pick-free-slot') {
        const dt = btn.dataset.date || todayISO(0);
        const st = btn.dataset.start || '18:00';
        const en = btn.dataset.end || '20:00';
        this.calSelectedDate = dt;
        this.calAnchorDate = dt;
        this.openCalEventSheet({ date: dt, endDate: dt, allDay: false, startTime: st, endTime: en, who: 'both' });
        return;
      }
      if (act === 'dup-event-next-week') {
        const src = this.eventsMap[btn.dataset.id];
        if (!src) return;
        const nextDate = addDaysISO(src.date, 7);
        const nextEnd = src.endDate && src.endDate > src.date ? addDaysISO(src.endDate, 7) : nextDate;
        const copy = this.saveEvent({ ...src, id: '', date: nextDate, endDate: nextEnd, createdAt: new Date().toISOString() }, 'שכפל/ה אירוע לשבוע הבא');
        this.calAnchorDate = copy.date;
        this.calSelectedDate = copy.date;
        this.sheet = null; this.calEventDraft = null; this.editingEventId = null;
        this.renderSheet(); this.renderMain(); this.renderNav();
        FeedbackEngine.play('complete', this.settings.soundEnabled);
        this.toast(`📋 שוכפל ל-${formatShortHebDate(copy.date)}: "${copy.title}"`, 'indigo', {
          label: '↩️ בטל',
          onClick: () => this.deleteEvent(copy.id)
        }, 6500);
        return;
      }
      if (act === 'open-day-shift-override') {
        this.openDayShiftOverrideSheet(btn.dataset.date || this.calSelectedDate || todayISO(0));
        return;
      }
      if (act === 'dso-set-off' && this.dayShiftOverrideDraft) {
        const p = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
        this.dayShiftOverrideDraft[p] = { isCustom: true, shifts: [] };
        this.renderSheet(); return;
      }
      if (act === 'dso-reset' && this.dayShiftOverrideDraft) {
        const p = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
        const dow = (parseLocalDate(this.dayShiftOverrideDate) || new Date()).getDay();
        const baseShifts = (this.workSchedules[p]?.days?.[dow] || []).map(b => ({ ...b }));
        this.dayShiftOverrideDraft[p] = { isCustom: false, shifts: baseShifts };
        this.renderSheet(); return;
      }
      if (act === 'dso-add-shift' && this.dayShiftOverrideDraft) {
        const p = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
        const cur = this.dayShiftOverrideDraft[p];
        if (cur.shifts.length < 3) {
          cur.shifts.push(cur.shifts.length === 0 ? { start: '08:00', end: '16:00' } : { start: '17:30', end: '20:30' });
          cur.isCustom = true;
          this.renderSheet();
        }
        return;
      }
      if (act === 'dso-del-shift' && this.dayShiftOverrideDraft) {
        const p = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
        const idx = Number(btn.dataset.idx);
        this.dayShiftOverrideDraft[p].shifts.splice(idx, 1);
        this.dayShiftOverrideDraft[p].isCustom = true;
        this.renderSheet(); return;
      }
      if (act === 'dso-save' && this.dayShiftOverrideDraft && this.dayShiftOverrideDate) {
        const dt = this.dayShiftOverrideDate;
        for (const p of ['ronen', 'adi']) {
          const sched = normWorkScheduleWithOverrides(this.workSchedules[p], p);
          const nextOvr = { ...(sched.overrides || {}) };
          if (this.dayShiftOverrideDraft[p].isCustom) {
            nextOvr[dt] = this.dayShiftOverrideDraft[p].shifts.filter(b => {
              const sm = timeToMin(b.start), em = timeToMin(b.end);
              return sm !== null && em !== null && em > sm;
            });
          } else {
            delete nextOvr[dt];
          }
          this.saveWorkSchedule(p, { ...sched, overrides: nextOvr });
        }
        this.sheet = null; this.dayShiftOverrideDraft = null; this.renderSheet(); this.renderNav();
        FeedbackEngine.play('complete', this.settings.soundEnabled);
        this.toast(`🕒 משמרת ${formatShortHebDate(dt)} עודכנה וסונכרנה!`, 'emerald');
        return;
      }
      if (act === 'shop-qty') {
        const it = this.shoppingMap[btn.dataset.id];
        const delta = Number(btn.dataset.delta) || 0;
        if (!it || !delta) return;
        const nextTitle = adjustShoppingItemQty(it.title, delta);
        if (nextTitle !== it.title) {
          this.saveShoppingItem({ ...it, title: nextTitle }, '');
          FeedbackEngine.play('pop', this.settings.soundEnabled);
        }
        return;
      }
      if (act === 'shop-start-edit') {
        const sid = btn.dataset.id;
        this.editingShopId = this.editingShopId === sid ? null : sid;
        this.renderMain();
        if (this.editingShopId) setTimeout(() => { const inp = document.getElementById(`shop-edit-in-${sid}`); if (inp) { inp.focus(); inp.select(); } }, 20);
        return;
      }
      if (act === 'wallet-toggle-search') {
        this.showWalletSearch = !this.showWalletSearch;
        if (!this.showWalletSearch) this.walletSearch = '';
        this.renderMain();
        if (this.showWalletSearch) setTimeout(() => document.getElementById('wallet-search-input')?.focus(), 20);
        return;
      }
      if (act === 'wallet-month-nav') {
        const dir = Number(btn.dataset.dir) || 0;
        if (dir === 0) {
          this.walletMonth = this.walletMonth === 'all' ? todayISO(0).slice(0, 7) : 'all';
        } else {
          const cur = (this.walletMonth && this.walletMonth !== 'all') ? this.walletMonth : todayISO(0).slice(0, 7);
          const [y, m] = cur.split('-').map(Number);
          const d = new Date(y, (m - 1) + dir, 1, 12, 0, 0, 0);
          this.walletMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        }
        this.renderMain(); return;
      }
      if (act === 'export-trip-csv') {
        const tr = this.tripsMap[btn.dataset.id] || this.selectedTrip;
        if (tr) this.exportTripCSV(tr);
        return;
      }
      if (act === 'gen-cloud-secret') {
        const tok = generateRandomSecretToken();
        const inp = document.getElementById('cloud-secret-in');
        if (inp) inp.value = tok;
        this.toast('נוצר מפתח סודי אקראי — לחץ שמור/העבר להפעלה 🔐', 'indigo');
        return;
      }
      if (act === 'save-cloud-secret') {
        const raw = document.getElementById('cloud-secret-in')?.value || '';
        const clean = sanitizeCloudSecret(raw);
        this.cloudSecret = clean;
        if (clean) localStorage.setItem(CLOUD_SECRET_KEY, clean);
        else localStorage.removeItem(CLOUD_SECRET_KEY);
        if (this.cloudUrl) this.cloud.connect({ force: true });
        this.renderSheet();
        this.toast(clean ? '🔐 נתיב ענן סודי הופעל — עדכן Rules וקישור אצל עדי' : 'הוחזר לנתיב ברירת המחדל', 'emerald');
        return;
      }
      if (act === 'migrate-cloud-secret') {
        const raw = document.getElementById('cloud-secret-in')?.value || '';
        const clean = sanitizeCloudSecret(raw);
        if (!clean) { this.toast('צור או הזן קודם מפתח סודי', 'amber'); return; }
        this.migrateCloudToSecret(clean);
        return;
      }
      if (act === 'copy-dynamic-firebase-rules') {
        const raw = document.getElementById('cloud-secret-in')?.value;
        const sec = raw !== undefined ? sanitizeCloudSecret(raw) : this.cloudSecret;
        this.copyText(buildFirebaseRulesForSecret(sec));
        return;
      }
      if (act === 'cal-toggle-mode') {
        this.calViewMode = this.calViewMode === 'week' ? 'month' : 'week';
        this.calAnchorDate = this.calSelectedDate || this.calAnchorDate;
        this.renderMain(); return;
      }
      if (act === 'cal-jump-week-of-selected') {
        this.calViewMode = 'week';
        this.calAnchorDate = this.calSelectedDate || todayISO(0);
        this.renderMain(); return;
      }
      if (act === 'cal-today') {
        this.calAnchorDate = todayISO(0); this.calSelectedDate = todayISO(0);
        this.renderMain(); return;
      }
      if (act === 'cal-nav') {
        this.navigateCalendar(Number(btn.dataset.dir) || 1);
        return;
      }
      if (act === 'cal-filter-who') {
        this.calOpts.who = btn.dataset.val || 'all';
        this.saveLocalImmediate(); this.renderMain(); return;
      }
      if (act === 'cal-toggle-tasks') {
        this.calOpts.showTasks = !this.calOpts.showTasks;
        this.saveLocalImmediate(); this.renderMain(); return;
      }
      if (act === 'open-cal-event') {
        this.openCalEventSheet({ id: btn.dataset.id || '', date: btn.dataset.date || this.calSelectedDate || todayISO(0), endDate: btn.dataset.date || this.calSelectedDate || todayISO(0) });
        return;
      }
      if (act === 'ce-who' && this.calEventDraft) {
        this.calEventDraft.who = btn.dataset.val || 'both';
        document.querySelectorAll('[data-act="ce-who"]').forEach(b => {
          const v = b.dataset.val;
          b.className = `payer-card ${v === this.calEventDraft.who ? (v === 'adi' ? 'active-adi' : 'active-ronen') : ''}`;
        });
        this.updateCalEventConflictPreview(); return;
      }
      if (act === 'ce-cat' && this.calEventDraft) {
        this.calEventDraft.category = btn.dataset.val || 'other';
        document.querySelectorAll('[data-act="ce-cat"]').forEach(b => b.className = `chip ${b.dataset.val === this.calEventDraft.category ? 'active-indigo' : ''}`);
        return;
      }
      if (act === 'cal-voice-input') { this.toggleVoiceRecognition('cal-sheet'); return; }
      if (act === 'del-event') { this.deleteEvent(btn.dataset.id); return; }
      if (act === 'del-event-from-sheet') {
        const id = btn.dataset.id; this.sheet = null; this.calEventDraft = null; this.editingEventId = null; this.renderSheet(); this.renderNav();
        this.deleteEvent(id); return;
      }
      if (act === 'ics-event') {
        const ev = this.eventsMap[btn.dataset.id];
        if (ev) AlertEngine.exportEventICS(ev).then(r => { if (r.ok && r.mode === 'download') this.toast('קובץ ליומן (.ics) ירד 📅', 'indigo'); });
        return;
      }
      if (act === 'gcal-event') {
        const ev = this.eventsMap[btn.dataset.id], url = ev ? AlertEngine.buildEventGoogleCalendarUrl(ev) : '';
        if (url) window.open(url, '_blank', 'noopener,noreferrer'); return;
      }
      if (act === 'open-work-schedule') { this.openWorkScheduleSheet(); return; }
      if (act === 'ws-tab' && this.workScheduleDraft) { this.workScheduleTab = btn.dataset.val === 'ronen' ? 'ronen' : 'adi'; this.renderSheet(); return; }
      if (act === 'ws-toggle-enabled' && this.workScheduleDraft) {
        const p = this.workScheduleTab === 'ronen' ? 'ronen' : 'adi';
        this.workScheduleDraft[p].enabled = !this.workScheduleDraft[p].enabled;
        this.renderSheet(); return;
      }
      if (act === 'ws-add-shift' && this.workScheduleDraft) {
        const p = this.workScheduleTab === 'ronen' ? 'ronen' : 'adi', dow = Number(btn.dataset.dow);
        const arr = this.workScheduleDraft[p].days[dow] || [];
        if (arr.length < 3) {
          arr.push(arr.length === 0 ? { start: '08:00', end: '16:00' } : { start: '17:30', end: '20:30' });
          this.workScheduleDraft[p].days[dow] = arr;
          this.renderSheet();
        }
        return;
      }
      if (act === 'ws-del-shift' && this.workScheduleDraft) {
        const p = this.workScheduleTab === 'ronen' ? 'ronen' : 'adi', dow = Number(btn.dataset.dow), idx = Number(btn.dataset.idx);
        (this.workScheduleDraft[p].days[dow] || []).splice(idx, 1);
        this.renderSheet(); return;
      }
      if (act === 'ws-copy-sun' && this.workScheduleDraft) {
        const p = this.workScheduleTab === 'ronen' ? 'ronen' : 'adi';
        const sunShifts = (this.workScheduleDraft[p].days[0] || []).map(b => ({ ...b }));
        for (let d = 1; d <= 4; d++) this.workScheduleDraft[p].days[d] = sunShifts.map(b => ({ ...b }));
        this.renderSheet(); this.toast('שעות יום א׳ הועתקו לימים ב׳–ה׳ 📋', 'indigo'); return;
      }
      if (act === 'ws-save' && this.workScheduleDraft) {
        this.saveWorkSchedule('ronen', this.workScheduleDraft.ronen);
        this.saveWorkSchedule('adi', this.workScheduleDraft.adi);
        this.sheet = null; this.workScheduleDraft = null; this.renderSheet(); this.renderNav();
        FeedbackEngine.play('complete', this.settings.soundEnabled);
        this.toast('שעות העבודה ופסי ה-LED נשמרו וסונכרנו! 🕒', 'emerald'); return;
      }

      // Quiet "Maybe you forgot?" in Supermarket Mode (v6.0)
      if (act === 'toggle-shop-mode-forgot') { this.shopModeShowForgot = !this.shopModeShowForgot; this.renderMain(); return; }
      if (act === 'shop-mode-add-forgot') {
        const val = btn.dataset.val || '';
        if (val) { this.addShoppingFromText(val); this.toast(`נוסף לרשימה: ${guessShoppingIcon(val)} ${val}`, 'emerald'); }
        return;
      }

      if (act === 'dismiss-setup') { this.setupMode = false; this.renderHeader(); return; }
      if (act === 'tab') {
        this.stopVoiceRecognition(true); this.userNavigated = true;
        if (this.shopMode && btn.dataset.tab !== 'shopping') {
          this.shopMode = false; try { localStorage.removeItem(KEYS.SHOP_MODE); } catch {}
          this.shopModeAddOpen = false; this.shopModeShowCart = false; this.shopModeShowForgot = false;
          this.releaseWakeLock(); document.body.classList.remove('is-shop-mode');
        }
        this.tab = btn.dataset.tab;
        if (this.tab === 'home') this.taskFilters.radarOnly = false;
        if (this.tab === 'travel') this.travelView = 'hub';
        this.renderHeader(); this.renderMain(); this.renderNav(); window.scrollTo(0, 0); return;
      }
      if (act === 'hub-open-radar') { this.stopVoiceRecognition(true); this.tab = 'home'; this.taskFilters.radarOnly = true; this.renderHeader(); this.renderMain(); this.renderNav(); window.scrollTo(0, 0); return; }
      if (act === 'tab-from-sheet') { this.sheet = null; this.tab = btn.dataset.tab || 'travel'; this.renderAll(); window.scrollTo(0, 0); return; }
      if (act === 'open-trip-view') { this.stopVoiceRecognition(true); this.userNavigated = true; if (btn.dataset.id) this.currentTripId = btn.dataset.id; this.tab = 'travel'; this.travelView = 'hub'; this.renderHeader(); this.renderMain(); this.renderNav(); window.scrollTo(0, 0); return; }
      if (act === 'travel-view') { this.stopVoiceRecognition(true); this.userNavigated = true; this.travelView = btn.dataset.view || 'hub'; this.renderMain(); this.renderNav(); window.scrollTo(0, 0); return; }
      if (act === 'toggle-trip-done-tasks') { this.showTripDoneTasks = !this.showTripDoneTasks; this.renderMain(); return; }
      if (act === 'open-trip-task') { this.stopVoiceRecognition(true); this.quickMode = 'task'; this.quickTaskDraft = this.freshTaskDraft({ category: 'trip', tripId: this.selectedTrip?.id || '', touched: { date: false, time: false, assignee: false, category: true, priority: false } }); this.sheet = 'quick-add'; this.renderSheet(); this.renderNav(); return; }
      if (act === 'open-trip-expense') { this.stopVoiceRecognition(true); this.openTripExpenseSheet(btn.dataset.id || this.selectedTrip?.id); return; }
      if (act === 'open-trip-expense-pool') { this.stopVoiceRecognition(true); const tr = this.tripsMap[btn.dataset.id] || this.selectedTrip; this.openTripExpenseSheet(tr?.id, { paymentMethod: 'shared_pool', currency: tr?.currency || 'EUR' }); return; }
      if (act === 'open-trip-expense-pcash') { this.stopVoiceRecognition(true); this.openTripExpenseSheet(btn.dataset.id || this.selectedTrip?.id, { paymentMethod: 'personal_cash' }); return; }
      if (act === 'open-trip-settings') { const tr = this.tripsMap[btn.dataset.id] || this.selectedTrip; if (!tr) return; this.editingTrip = JSON.parse(JSON.stringify(tr)); this.sheet = 'trip-settings'; this.renderSheet(); return; }
      if (act === 'del-trip') {
        const tid = btn.dataset.id;
        if (this.confirmDelTripId !== tid) {
          this.confirmDelTripId = tid; clearTimeout(this.confirmDelTripTimer);
          btn.classList.add('btn-danger-confirm'); btn.textContent = '⚠️ לחץ שוב למחיקה';
          this.confirmDelTripTimer = setTimeout(() => { if (this.confirmDelTripId === tid) { this.confirmDelTripId = null; const b = document.getElementById('ts-del-btn'); if (b) { b.classList.remove('btn-danger-confirm'); b.textContent = '🗑️ מחק טיול'; } } }, 4000);
          return;
        }
        clearTimeout(this.confirmDelTripTimer); this.confirmDelTripId = null; this.sheet = null; this.editingTrip = null; this.renderSheet(); this.deleteTrip(tid); return;
      }
      if (act === 'open-trip-deposit') { if (btn.dataset.id) this.currentTripId = btn.dataset.id; this.sheet = 'trip-deposit'; this.renderSheet(); return; }
      if (act === 'open-trip-reconcile') { if (btn.dataset.id) this.currentTripId = btn.dataset.id; this.sheet = 'trip-reconcile'; this.renderSheet(); return; }
      if (act === 'open-trip-closeout') { if (btn.dataset.id) this.currentTripId = btn.dataset.id; this.sheet = 'trip-closeout'; this.renderSheet(); return; }
      if (act === 'open-trip-settle') { if (btn.dataset.id) this.currentTripId = btn.dataset.id; this.sheet = 'trip-settle'; this.renderSheet(); return; }
      if (act === 'wa-share-trip') { if (btn.dataset.id) this.currentTripId = btn.dataset.id; this.waShareMode = 'trip'; this.sheet = 'wa-share'; this.renderSheet(); return; }
      if (act === 'open-fx-converter') { this.openFxConverter(btn.dataset.curr || ''); return; }
      if (act === 'fx-pick-curr') { this.fxConv.currency = btn.dataset.val || 'EUR'; this.fxConv.usePoolRate = false; this.syncFxConverterUI(); return; }
      if (act === 'fx-rate-mode') { this.fxConv.usePoolRate = btn.dataset.pool === '1'; this.syncFxConverterUI(); return; }
      if (act === 'fx-quick-amt') { this.fxConv.foreignStr = btn.dataset.val || ''; this.fxConv.lastSide = 'foreign'; this.updateFxConverterLive('foreign', true); return; }
      if (act === 'fx-apply-tip') {
        const pct = Number(btn.dataset.pct) || 0, ev = evalMathExpr(this.fxConv.foreignStr);
        if (ev.valid && pct > 0) { const bumped = formatCalcNum(ev.value * (1 + pct / 100)); this.fxConv.foreignStr = bumped; this.fxConv.lastSide = 'foreign'; this.updateFxConverterLive('foreign', true); this.toast(`נוסף טיפ ${pct}% ← ${getCurrSym(this.fxConv.currency)}${bumped}`, 'indigo'); }
        else this.toast('הזן קודם סכום להוספת טיפ', 'amber');
        return;
      }
      if (act === 'fx-clear') { this.fxConv.foreignStr = ''; this.fxConv.ilsStr = ''; this.updateFxConverterLive(this.fxConv.lastSide, true); document.getElementById(this.fxConv.lastSide === 'ils' ? 'fx-ils' : 'fx-foreign')?.focus(); return; }
      if (act === 'fx-to-trip-exp') { const trip = this.selectedTrip; if (!trip) return; const fEv = evalMathExpr(this.fxConv.foreignStr); this.openTripExpenseSheet(trip.id, { currency: this.fxConv.currency, amountStr: fEv.valid ? formatCalcNum(fEv.value) : '', paymentMethod: this.fxConv.usePoolRate ? 'shared_pool' : 'personal_card' }); return; }
      if (act === 'fx-to-home-exp') {
        const fEv = evalMathExpr(this.fxConv.foreignStr), iEv = evalMathExpr(this.fxConv.ilsStr), sup = ['ILS', 'EUR', 'USD'].includes(this.fxConv.currency);
        this.quickMode = 'expense'; this.showExpMore = false;
        this.quickExpenseDraft = this.freshExpenseDraft(sup && fEv.valid ? { currency: this.fxConv.currency, amountStr: formatCalcNum(fEv.value) } : { currency: 'ILS', amountStr: iEv.valid ? formatCalcNum(iEv.value) : '' });
        this.sheet = 'quick-add'; this.renderSheet(); this.renderNav(); return;
      }
      if (act === 'open-trip-checklist') { this.openTripChecklist(btn.dataset.id || this.selectedTrip?.id); return; }
      if (act === 'cl-pack' && this.tripChecklistDraft) { this.tripChecklistDraft.packId = btn.dataset.val || 'preflight'; this.renderSheet(); return; }
      if (act === 'cl-select-pack' && this.tripChecklistDraft) {
        const d = this.tripChecklistDraft, trip = this.tripsMap[d.tripId] || this.selectedTrip, pack = TRIP_CHECKLIST_TEMPLATES.find(p => p.id === d.packId);
        if (pack && trip) {
          const ex = new Set(this.tasksList.filter(t => t.category === 'trip' && (!t.tripId || t.tripId === trip.id)).map(t => t.title.trim().toLowerCase()));
          for (const it of pack.items) if (!ex.has(it.title.trim().toLowerCase())) d.selectedKeys.add(it.key);
          this.renderSheet();
        }
        return;
      }
      if (act === 'cl-clear-pack' && this.tripChecklistDraft) { const pack = TRIP_CHECKLIST_TEMPLATES.find(p => p.id === this.tripChecklistDraft.packId); if (pack) { for (const it of pack.items) this.tripChecklistDraft.selectedKeys.delete(it.key); this.renderSheet(); } return; }
      if (act === 'open-trip-finish') { this.openTripFinish(btn.dataset.id || this.selectedTrip?.id); return; }
      if (act === 'tf-copy-summary') { const trip = this.tripsMap[this.tripFinishDraft?.tripId] || this.selectedTrip; if (trip) this.copyText(this.composeTripSummaryText(trip)); return; }
      if (act === 'tf-wa-summary') { const trip = this.tripsMap[this.tripFinishDraft?.tripId] || this.selectedTrip; if (trip) window.open(`https://wa.me/?text=${encodeURIComponent(this.composeTripSummaryText(trip))}`, '_blank'); return; }
      if (act === 'refresh-fx') { this.toast('מרענן שערי מט״ח יומיים... 🔄', 'indigo'); this.refreshFxRates(true); return; }
      if (act === 'open-edit-trip-expense') { const te = this.tripExpensesMap[btn.dataset.id]; if (!te) return; this.editingTripExpense = JSON.parse(JSON.stringify(te)); this.sheet = 'edit-trip-expense'; this.renderSheet(); return; }
      if (act === 'del-trip-expense') { this.deleteTripExpense(btn.dataset.id); return; }
      if (act === 'tc-curr-chip') { const val = btn.dataset.val, sel = document.getElementById('tc-currency'); if (sel) sel.value = val; document.querySelectorAll('[data-act="tc-curr-chip"]').forEach(b => b.className = `payer-card ${b.dataset.val === val ? 'active-ronen' : ''}`); const rh = document.getElementById('tc-rate-hint'); if (rh) rh.textContent = `₪${formatRateDisplay(FxEngine.getRate(this.fxCache, val).rate)}`; return; }
      if (act === 'tc-cash-mode') { const val = btn.dataset.val, hid = document.getElementById('tc-cashMode'); if (hid) hid.value = val; document.getElementById('tc-mode-pool')?.classList.toggle('active', val === 'shared_pool'); document.getElementById('tc-mode-personal')?.classList.toggle('active', val === 'personal_cash'); document.getElementById('tc-pool-init-box')?.classList.toggle('hidden', val !== 'shared_pool'); return; }
      if (act === 'tc-status') { const val = btn.dataset.val, hid = document.getElementById('tc-status-val'); if (hid) hid.value = val; document.getElementById('tc-st-active')?.classList.toggle('active-indigo', val === 'active'); document.getElementById('tc-st-planning')?.classList.toggle('active-indigo', val === 'planning'); return; }
      if (act === 'te-toggle-curr' && this.tripExpenseDraft) { const td = this.tripExpenseDraft, trip = this.tripsMap[td.tripId] || this.selectedTrip; td.currency = td.currency === 'ILS' ? (trip?.currency || 'EUR') : 'ILS'; td.customRateStr = ''; const crIn = document.getElementById('te-custom-rate'); if (crIn) crIn.value = ''; this.syncTripExpenseSheetUI(); return; }
      if (act === 'te-pick-curr' && this.tripExpenseDraft) { this.tripExpenseDraft.currency = btn.dataset.val; this.tripExpenseDraft.customRateStr = ''; const crIn = document.getElementById('te-custom-rate'); if (crIn) crIn.value = ''; this.syncTripExpenseSheetUI(); return; }
      if (act === 'te-preset' && this.tripExpenseDraft) { const pr = TRIP_EXPENSE_PRESETS[Number(btn.dataset.idx)]; if (!pr) return; this.tripExpenseDraft.title = pr.title; this.tripExpenseDraft.category = pr.category; const inp = document.getElementById('te-title'); if (inp) inp.value = pr.title; this.syncTripExpenseSheetUI(); return; }
      if (act === 'te-apply-tip' && this.tripExpenseDraft) { const pct = Number(btn.dataset.pct) || 0, ev = evalMathExpr(this.tripExpenseDraft.amountStr); if (ev.valid && pct > 0) { const bumped = Math.round(((ev.value * (1 + pct / 100)) + Number.EPSILON) * 100) / 100; this.tripExpenseDraft.amountStr = String(bumped); const aIn = document.getElementById('te-amount'); if (aIn) aIn.value = String(bumped); this.updateTripExpenseLive(); this.toast(`נוסף טיפ ${pct}% ← ${bumped}`, 'indigo'); } return; }
      if (act === 'te-quick-pay' && this.tripExpenseDraft) {
        const mode = btn.dataset.mode, me = this.user === 'adi' ? 'adi' : 'ronen', other = me === 'ronen' ? 'adi' : 'ronen';
        if (mode === 'self') { this.tripExpenseDraft.paymentMethod = 'personal_card'; this.tripExpenseDraft.paidBy = me; }
        else if (mode === 'other') { this.tripExpenseDraft.paymentMethod = 'personal_card'; this.tripExpenseDraft.paidBy = other; }
        else if (mode === 'pool') { this.tripExpenseDraft.paymentMethod = 'shared_pool'; this.tripExpenseDraft.paidBy = me; const trip = this.tripsMap[this.tripExpenseDraft.tripId] || this.selectedTrip; if (trip && this.tripExpenseDraft.currency === 'ILS') this.tripExpenseDraft.currency = trip.currency; }
        else if (mode === 'pcash') { if (this.tripExpenseDraft.paymentMethod === 'personal_cash') this.tripExpenseDraft.paidBy = this.tripExpenseDraft.paidBy === me ? other : me; else { this.tripExpenseDraft.paymentMethod = 'personal_cash'; if (this.tripExpenseDraft.paidBy === 'joint') this.tripExpenseDraft.paidBy = me; } }
        this.syncTripExpenseSheetUI(); return;
      }
      if (act === 'te-method-opt' && this.tripExpenseDraft) {
        const val = btn.dataset.val, me = this.user === 'adi' ? 'adi' : 'ronen'; this.tripExpenseDraft.paymentMethod = val;
        if (val === 'joint_card') this.tripExpenseDraft.paidBy = 'joint';
        else if (val === 'shared_pool') { this.tripExpenseDraft.paidBy = me; const trip = this.tripsMap[this.tripExpenseDraft.tripId] || this.selectedTrip; if (trip && this.tripExpenseDraft.currency === 'ILS') this.tripExpenseDraft.currency = trip.currency; }
        else if (this.tripExpenseDraft.paidBy === 'joint') this.tripExpenseDraft.paidBy = me;
        this.syncTripExpenseSheetUI(); return;
      }
      if (act === 'te-payer' && this.tripExpenseDraft) { if (this.tripExpenseDraft.paymentMethod === 'joint_card') this.tripExpenseDraft.paymentMethod = 'personal_card'; this.tripExpenseDraft.paidBy = btn.dataset.payer === 'adi' ? 'adi' : 'ronen'; this.syncTripExpenseSheetUI(); return; }
      if (act === 'te-split' && this.tripExpenseDraft) {
        const sp = btn.dataset.val;
        if (this.tripExpenseDraft.paymentMethod === 'joint_card') { this.tripExpenseDraft.paymentMethod = 'personal_card'; this.tripExpenseDraft.paidBy = this.user === 'adi' ? 'adi' : 'ronen'; }
        if ((sp === 'for_self' || sp === 'for_other') && this.tripExpenseDraft.paidBy === 'joint') this.tripExpenseDraft.paidBy = this.user === 'adi' ? 'adi' : 'ronen';
        this.tripExpenseDraft.splitType = sp;
        if (sp === 'custom') {
          const td = this.tripExpenseDraft, trip = this.tripsMap[td.tripId] || this.selectedTrip, totalILS = (evalMathExpr(td.amountStr).value || 0) * (trip ? this.getEffectiveTripExpenseRate(trip, td).rate : 1);
          if (totalILS > 0 && !td.customRonenStr) { const half = +(totalILS / 2).toFixed(2); td.customRonenStr = String(half); td.customAdiStr = String(+(totalILS - half).toFixed(2)); const rIn = document.getElementById('te-custom-ronen'), aIn = document.getElementById('te-custom-adi'); if (rIn) rIn.value = td.customRonenStr; if (aIn) aIn.value = td.customAdiStr; }
        }
        this.syncTripExpenseSheetUI(); return;
      }
      if (act === 'toggle-te-more') { this.showTripExpMore = !this.showTripExpMore; this.syncTripExpenseSheetUI(); return; }
      if (act === 'shop-pick-suggest') { this.pickShoppingSuggestion(btn.dataset.val || ''); return; }
      if (act === 'set-start-tab') { if (['hub', 'home', 'shopping', 'wallet', 'calendar', 'travel'].includes(btn.dataset.val)) { this.startTab = btn.dataset.val; this.saveLocalImmediate(); this.renderSheet(); this.toast('מסך הפתיחה נשמר לטלפון זה ✅', 'emerald'); } return; }
      if (act === 'toggle-hub-tile') { const k = btn.dataset.key; if (k) { this.hubTiles[k] = !(this.hubTiles[k] !== false); this.saveLocalImmediate(); this.renderSheet(); this.renderMain(); } return; }
      if (act === 'copy-val') { this.copyText(btn.dataset.val || ''); return; }
      if (act === 'copy-firebase-rules') { this.copyText(FIREBASE_RECOMMENDED_RULES); return; }
      if (act === 'copy-ai-diag' && this.aiTestDiag) { this.copyText(`Error: ${this.aiTestDiag.error} | Tried: ${(this.aiTestDiag.triedLog || []).join(', ')} | Detail: ${this.aiTestDiag.detail || ''}`); return; }
      if (act === 'wa-send-install-adi') { window.open(`https://wa.me/?text=${encodeURIComponent(`היי עדי ❤️ הנה קישור להתקנת האפליקציה המשותפת שלנו על מסך הבית באייפון:\n\n${this.buildInstallLink('adi')}\n\n1. לפתוח ב-Safari\n2. ללחוץ למטה על שתף (⬆️) ← "הוסף למסך הבית" ✨`)}`, '_blank'); return; }
      if (act === 'toggle-user') {
        this.stopVoiceRecognition(true); this.user = this.user === 'ronen' ? 'adi' : 'ronen'; localStorage.setItem(KEYS.USER, this.user);
        FeedbackEngine.play('pop', this.settings.soundEnabled); this.renderHeader(); this.renderMain();
        if (this.sheet === 'quick-add') this.syncQuickSheetUI(); else if (this.sheet === 'trip-expense') this.syncTripExpenseSheetUI(); else if (this.sheet === 'trip-finish') this.syncTripFinishUI();
        this.toast(`משתמש פעיל: ${USERS[this.user].avatar} ${USERS[this.user].name}`); return;
      }
      if (act === 'toggle-sound') { this.settings.soundEnabled = !this.settings.soundEnabled; this.saveLocal(); if (this.sheet === 'tools') this.renderSheet(); this.toast(this.settings.soundEnabled ? 'צלילים הופעלו 🔊' : 'צלילים הושתקו 🔇'); return; }
      if (act === 'toggle-theme') {
        const currentlyDark = this.resolveActiveVisuals().isDark;
        this.darkMode = !currentlyDark;
        this.visuals.autoDayNight = false;
        if (!this.darkMode && this.visuals.bg === 'night') this.visuals.bg = 'classic';
        localStorage.setItem(KEYS.THEME, this.darkMode ? 'dark' : 'light');
        this.saveLocalImmediate(); this.applyTheme(); this.renderHeader(); this.renderMain();
        if (this.sheet === 'tools') this.renderSheet();
        return;
      }
      if (act === 'open-quick') { this.stopVoiceRecognition(true); this.openQuickSheet(btn.dataset.mode || 'task'); return; }
      if (act === 'open-sheet') { this.stopVoiceRecognition(true); this.sheet = btn.dataset.sheet; this.renderSheet(); this.renderNav(); return; }
      if (act === 'quick-mode') { this.quickMode = btn.dataset.mode; this.syncQuickSheetUI(); document.getElementById(this.quickMode === 'task' ? 'qa-task-input' : 'qa-exp-amount')?.focus(); return; }
      if (act === 'qa-date-chip') { const days = Number(btn.dataset.days); this.quickTaskDraft.touched.date = true; this.quickTaskDraft.dueDate = days === -1 ? '' : (this.quickTaskDraft.dueDate === todayISO(days) ? '' : todayISO(days)); this.syncQuickSheetUI(); return; }
      if (act === 'qa-assignee') { this.quickTaskDraft.assignee = btn.dataset.val; this.quickTaskDraft.touched.assignee = true; this.syncQuickSheetUI(); return; }
      if (act === 'qa-priority') { this.quickTaskDraft.priority = btn.dataset.val; this.quickTaskDraft.touched.priority = true; this.syncQuickSheetUI(); return; }
      if (act === 'qa-cat') { this.quickTaskDraft.category = btn.dataset.val; this.quickTaskDraft.touched.category = true; this.syncQuickSheetUI(); return; }
      if (act === 'qa-attach-parent') {
        const pid = btn.dataset.parentId, raw = document.getElementById('qa-task-input')?.value.trim(); if (!pid || !raw || !this.tasksMap[pid]) return;
        const clean = raw.replace(/^(>|תת:|\+)\s*/, '').trim(), parent = this.tasksMap[pid];
        this.sheet = null; this.renderSheet(); this.renderNav();
        this.saveTask({ ...parent, subtasks: [...(parent.subtasks || []), { id: uid('s'), title: clean, done: false }] }, `הוסיף/ה שלב תחת "${parent.title}"`);
        FeedbackEngine.play('pop', this.settings.soundEnabled); this.toast(`שויך כשלב תחת "${parent.title}" 🧠`, 'indigo'); return;
      }
      if (act === 'voice-input') { this.toggleVoiceRecognition('task'); return; }
      if (act === 'qa-exp-preset') { const pr = EXPENSE_PRESETS[Number(btn.dataset.idx)]; if (!pr) return; this.quickExpenseDraft.title = pr.title; this.quickExpenseDraft.category = pr.category; const inp = document.getElementById('qa-exp-title'); if (inp) inp.value = pr.title; this.syncQuickSheetUI(); return; }
      if (act === 'qa-exp-curr') { const ord = ['ILS', 'EUR', 'USD']; this.quickExpenseDraft.currency = ord[(ord.indexOf(this.quickExpenseDraft.currency) + 1) % ord.length]; this.syncQuickSheetUI(); return; }
      if (act === 'qa-exp-payer-pill') { const me = this.user === 'adi' ? 'adi' : 'ronen', other = me === 'ronen' ? 'adi' : 'ronen'; this.quickExpenseDraft.paymentMethod = 'personal'; this.quickExpenseDraft.paidBy = btn.dataset.payer === 'self' ? me : other; this.syncQuickSheetUI(); return; }
      if (act === 'qa-exp-method') { this.quickExpenseDraft.paymentMethod = btn.dataset.val; if (btn.dataset.val === 'joint_card' && (this.quickExpenseDraft.splitType === 'to_joint' || this.quickExpenseDraft.splitType === 'joint_transfer')) this.quickExpenseDraft.splitType = 'equal'; this.syncQuickSheetUI(); return; }
      if (act === 'tile-voice') { this.toggleVoiceRecognition(btn.dataset.vmode || 'tile-task', { tripId: btn.dataset.id || this.selectedTrip?.id || '' }); return; }
      if (act === 'stop-tile-voice') {
        if (this.activeVoice) {
          const av = this.activeVoice, pending = (av.latestTranscript || '').trim();
          if (pending && !av.committed) { av.committed = true; const mode = av.mode, meta = av.meta || {}; this.stopVoiceRecognition(true); this.handleTileVoiceResult(mode, pending, meta); }
          else this.stopVoiceRecognition(false, 'ההקלטה הופסקה 🎤');
        }
        return;
      }
      if (act === 'toggle-task-more') { this.showTaskMore = !this.showTaskMore; this.syncQuickSheetUI(); return; }
      if (act === 'toggle-exp-more') { this.showExpMore = !this.showExpMore; this.syncQuickSheetUI(); return; }
      if (act === 'go-add-shopping') { this.stopVoiceRecognition(true); this.tab = 'shopping'; this.renderHeader(); this.renderMain(); this.renderNav(); window.scrollTo(0, 0); document.getElementById('shop-add-input')?.focus(); return; }
      if (act === 'focus-shop-add') { window.scrollTo(0, 0); document.getElementById('shop-add-input')?.focus(); return; }
      if (act === 'toggle-edit-regulars') { this.editShopRegulars = !this.editShopRegulars; this.renderMain(); return; }
      if (act === 'hide-shop-regular') { this.hideShopRegular(btn.dataset.id); return; }
      if (act === 'restore-shop-regulars') { this.restoreHiddenShopRegulars(); return; }
      if (act === 'apay-sim-preset') { const a = document.getElementById('apay-sim-amount'), m = document.getElementById('apay-sim-merchant'), c = document.getElementById('apay-sim-card'); if (a) a.value = btn.dataset.amt || ''; if (m) m.value = btn.dataset.mer || ''; if (c) c.value = btn.dataset.card || ''; return; }
      if (act === 'shop-staple') { const val = btn.dataset.val || ''; if (val) { this.addShoppingFromText(val); this.toast(`נוסף לקניות: ${val} 🛒`, 'indigo'); } return; }
      if (act === 'shop-voice-input') { this.toggleVoiceRecognition('shopping'); return; }
      if (act === 'toggle-shop') { this.toggleShoppingItem(btn.dataset.id); return; }
      if (act === 'del-shop') { this.deleteShoppingItem(btn.dataset.id); return; }
      if (act === 'toggle-shop-icon-picker') { this.shopIconPickerId = this.shopIconPickerId === btn.dataset.id ? null : btn.dataset.id; this.renderMain(); return; }
      if (act === 'set-shop-icon') { const it = this.shoppingMap[btn.dataset.id]; if (it && btn.dataset.icon) { this.shopIconPickerId = null; this.saveShoppingItem({ ...it, icon: btn.dataset.icon }, ''); } return; }
      if (act === 'start-shop-mode') { this.startShoppingMode(); return; }
      if (act === 'exit-shop-mode') { this.exitShoppingMode(); return; }
      if (act === 'toggle-shop-aisle') { this.shopGroupByAisle = !this.shopGroupByAisle; try { localStorage.setItem(KEYS.SHOP_GROUP_BY_AISLE, this.shopGroupByAisle ? '1' : '0'); } catch {} this.renderMain(); return; }
      if (act === 'toggle-shop-mode-add') { this.shopModeAddOpen = !this.shopModeAddOpen; this.renderMain(); if (this.shopModeAddOpen) document.getElementById('shop-add-input')?.focus(); return; }
      if (act === 'toggle-shop-mode-cart') { this.shopModeShowCart = !this.shopModeShowCart; this.renderMain(); return; }
      if (act === 'open-shop-checkout') { this.stopVoiceRecognition(true); this.sheet = 'shop-checkout'; this.renderSheet(); return; }
      if (act === 'shop-checkout-expense') { this.sheet = null; this.renderSheet(); this.clearCheckedShopping(true); return; }
      if (act === 'shop-checkout-clear') { this.sheet = null; this.renderSheet(); this.clearCheckedShopping(false); return; }
      if (act === 'shop-clear-checked') { this.clearCheckedShopping(false); return; }
      if (act === 'wa-share-shopping') { this.waShareMode = 'shopping'; this.sheet = 'wa-share'; this.renderSheet(); return; }
      if (act === 'qa-exp-split') {
        if (this.quickExpenseDraft.paymentMethod === 'joint_card') this.quickExpenseDraft.paymentMethod = 'personal';
        this.quickExpenseDraft.splitType = btn.dataset.val;
        if (btn.dataset.val === 'custom') {
          const ed = this.quickExpenseDraft, totalILS = (evalMathExpr(ed.amountStr).value || 0) * (ed.currency === 'ILS' ? 1 : FxEngine.getRate(this.fxCache, ed.currency).rate);
          if (totalILS > 0 && !ed.customRonenStr) { const half = +(totalILS / 2).toFixed(2); ed.customRonenStr = String(half); ed.customAdiStr = String(+(totalILS - half).toFixed(2)); const rIn = document.getElementById('qa-exp-custom-ronen'), aIn = document.getElementById('qa-exp-custom-adi'); if (rIn) rIn.value = ed.customRonenStr; if (aIn) aIn.value = ed.customAdiStr; }
        }
        this.syncQuickSheetUI(); return;
      }
      if (act === 'ed-date-chip') { const days = Number(btn.dataset.days), inp = document.getElementById('ed-dueDate'); if (inp) { inp.value = days === -1 ? '' : (inp.value === todayISO(days) ? '' : todayISO(days)); this.syncEditTaskDateChips(); } return; }
      if (act === 'ed-add-sub' && this.editingTask) { this.editingTask.subtasks = [...this.readEditSubtasksFromDOM(), { id: uid('s'), title: '', done: false }]; const box = document.getElementById('ed-subs-list'); if (box) { box.innerHTML = this.buildEditSubtasksHTML(this.editingTask.subtasks); const ins = box.querySelectorAll('.ed-sub-title'); ins[ins.length - 1]?.focus(); } return; }
      if (act === 'ed-del-sub' && this.editingTask) { const cur = this.readEditSubtasksFromDOM(); cur.splice(Number(btn.dataset.idx), 1); this.editingTask.subtasks = cur; const box = document.getElementById('ed-subs-list'); if (box) box.innerHTML = this.buildEditSubtasksHTML(cur); return; }
      if (act === 'toggle-radar-filter') { this.taskFilters.radarOnly = !this.taskFilters.radarOnly; this.renderMain(); return; }
      if (act === 'filter-who') { this.taskFilters.who = btn.dataset.val; this.renderMain(); return; }
      if (act === 'toggle-search') { this.showSearchBar = !this.showSearchBar; if (!this.showSearchBar) this.taskFilters.q = ''; this.renderMain(); if (this.showSearchBar) setTimeout(() => document.getElementById('home-search-input')?.focus(), 20); return; }
      if (act === 'toggle-done-section') { this.showDoneSection = !this.showDoneSection; this.renderMain(); return; }
      if (act === 'expand-task') { this.expandedTaskId = this.expandedTaskId === btn.dataset.id ? null : btn.dataset.id; this.renderMain(); return; }
      if (act === 'toggle-task') { this.toggleTaskDone(btn.dataset.id); return; }
      if (act === 'snooze-task') { this.snoozeTaskToTomorrow(btn.dataset.id); return; }
      if (act === 'pin-task') { const t = this.tasksMap[btn.dataset.id]; if (t) this.saveTask({ ...t, pinned: !t.pinned }, t.pinned ? 'שחרר/ה נעיצה' : 'נעץ/ה משימה'); return; }
      if (act === 'react-task') { const t = this.tasksMap[btn.dataset.id]; if (!t) return; const cyc = ['', '❤️', '🔥', '👏', '🎉'], next = cyc[(cyc.indexOf(t.reaction || '') + 1) % cyc.length]; this.saveTask({ ...t, reaction: next }, next ? `פרגן/ה ${next}` : 'הסיר/ה תגובה'); FeedbackEngine.play('pop', this.settings.soundEnabled); return; }
      if (act === 'toggle-sub') { const t = this.tasksMap[btn.dataset.id]; if (!t) return; this.saveTask({ ...t, subtasks: (t.subtasks || []).map(s => s.id === btn.dataset.sub ? { ...s, done: !s.done } : s) }, 'עדכן/ה שלב'); FeedbackEngine.play('pop', this.settings.soundEnabled); return; }
      if (act === 'del-sub') { const t = this.tasksMap[btn.dataset.id]; if (!t) return; this.saveTask({ ...t, subtasks: (t.subtasks || []).filter(s => s.id !== btn.dataset.sub) }, 'מחק/ה שלב'); return; }
      if (act === 'del-task') { this.deleteTask(btn.dataset.id); return; }
      if (act === 'open-edit-task') { const t = this.tasksMap[btn.dataset.id]; if (!t) return; this.editingTask = JSON.parse(JSON.stringify(t)); this.sheet = 'edit-task'; this.renderSheet(); return; }
      if (act === 'task-to-expense') { const t = this.tasksMap[btn.dataset.id]; if (!t) return; this.quickMode = 'expense'; this.quickExpenseDraft = this.freshExpenseDraft({ title: t.title, amountStr: t.estimatedBudget > 0 ? String(t.estimatedBudget) : '', category: t.category, linkedTaskId: t.id }); this.sheet = 'quick-add'; this.renderSheet(); return; }
      if (act === 'ics-single') { const t = this.tasksMap[btn.dataset.id]; if (t) AlertEngine.exportICS([t], `task-${t.id}.ics`).then(r => { if (r.ok && r.mode === 'download') this.toast('קובץ ליומן ירד 📅', 'indigo'); }); return; }
      if (act === 'gcal-single') { const t = this.tasksMap[btn.dataset.id], url = t ? AlertEngine.buildGoogleCalendarUrl(t) : ''; if (url) window.open(url, '_blank', 'noopener,noreferrer'); return; }
      if (act === 'ics-all') { AlertEngine.exportICS(this.tasksList, 'ronen-adi-deadlines.ics').then(r => { if (!r.ok) this.toast('אין משימות פתוחות עם תאריך יעד', 'amber'); else if (r.mode === 'download') this.toast('כל הדדליינים יוצאו ליומן (.ics)! 📅', 'emerald'); }); return; }
      if (act === 'wa-single') { const t = this.tasksMap[btn.dataset.id]; if (!t) return; const subs = (t.subtasks || []).map(s => `${s.done ? '✅' : '▫️'} ${s.title}`).join('\n'); window.open(`https://wa.me/?text=${encodeURIComponent(`⚡ *${t.title}*\nאחראי: ${USERS[t.assignee].name}${t.dueDate ? '\n📅 ' + formatShortHebDate(t.dueDate) + (t.dueTime ? ' ' + t.dueTime : '') : ''}${t.notes ? '\n📝 ' + t.notes : ''}${subs ? '\n\n*שלבים:*\n' + subs : ''}`)}`, '_blank'); return; }
      if (act === 'wallet-tab') { this.walletTab = btn.dataset.val; this.renderMain(); return; }
      if (act === 'toggle-settled-history') { this.showSettledHistory = !this.showSettledHistory; this.renderMain(); return; }
      if (act === 'open-edit-expense') { const ex = this.expensesMap[btn.dataset.id]; if (!ex) return; this.editingExpense = JSON.parse(JSON.stringify(ex)); this.sheet = 'edit-expense'; this.renderSheet(); return; }
      if (act === 'del-expense') { this.deleteExpense(btn.dataset.id); return; }
      if (act === 'wa-send-balance') { this.waShareMode = 'balance'; this.sheet = 'wa-share'; this.renderSheet(); return; }
      if (act === 'toggle-tools-audit') { this.showToolsAudit = !this.showToolsAudit; document.getElementById('tools-audit-list')?.classList.toggle('hidden', !this.showToolsAudit); return; }
      if (act === 'req-notif-perm') { if (!('Notification' in window)) { this.toast('הדפדפן לא תומך — השתמש ב-.ics או ntfy', 'amber'); return; } Notification.requestPermission().then(p => { if (this.sheet === 'tools') this.renderSheet(); if (p === 'granted') { new Notification('⚡ Pulse Duo מוכן!', { body: 'תקבל התראות כשדדליינים מתקרבים.' }); this.toast('התראות הופעלו! 🔔', 'emerald'); } else this.toast('התראות נחסמו', 'amber'); }); return; }
      if (act === 'save-ntfy') { this.settings.ntfyTopic = document.getElementById('hub-ntfy-topic')?.value.trim() || ''; this.saveLocal(); this.toast(this.settings.ntfyTopic ? 'ערוץ ntfy נשמר! 📱' : 'ערוץ ntfy נוקה', 'emerald'); return; }
      if (act === 'tools-tab') {
        this.toolsTab = btn.dataset.val === 'advanced' ? 'advanced' : 'general';
        this.renderSheet(); return;
      }
      if (act === 'check-app-update') {
        if (!('serviceWorker' in navigator)) { this.toast('מרענן את הדף...', 'indigo'); setTimeout(() => location.reload(), 300); return; }
        this.toast('בודק עדכונים מול GitHub... 🔄', 'indigo');
        navigator.serviceWorker.getRegistration().then(reg => {
          if (!reg) { location.reload(); return; }
          return reg.update().then(() => {
            if (reg.waiting || reg.installing) this.notifyUpdateReady();
            else this.toast(`אתה על הגרסה העדכנית (v${APP_VERSION}) ✅`, 'emerald');
          });
        }).catch(() => this.toast('לא ניתן לבדוק עדכון באופליין', 'amber'));
        return;
      }
      if (act === 'hard-reset-cache') {
        this.toast('מנקה מטמון קוד ומרענן (הנתונים שלך נשמרים)... 🧹', 'indigo');
        const go = () => location.replace(`${location.pathname}?r=${Date.now()}`);
        const tasks = [];
        if ('serviceWorker' in navigator) {
          tasks.push(navigator.serviceWorker.getRegistrations().then(rs => Promise.all(rs.map(r => r.unregister()))));
        }
        if ('caches' in window) {
          tasks.push(caches.keys().then(ks => Promise.all(ks.map(k => caches.delete(k)))));
        }
        Promise.all(tasks).then(go, go);
        return;
      }
      if (act === 'test-ntfy') { const topic = document.getElementById('hub-ntfy-topic')?.value.trim() || this.settings.ntfyTopic; if (!topic) { this.toast('הזן קודם שם ערוץ סודי', 'amber'); return; } AlertEngine.sendNtfyPush(topic, `⚡ בדיקת Push מ-Pulse Duo v${APP_VERSION}!`).then(ok => this.toast(ok ? 'הודעת בדיקה נשלחה! 📱' : 'שגיאה בשליחה ל-ntfy', ok ? 'emerald' : 'rose')); return; }
      if (act === 'export-json') {
        const payload = JSON.stringify({ version: APP_VERSION, exportedAt: new Date().toISOString(), tasks: this.tasksList, shopping: this.shoppingList, shop_stats: Object.values(this.shopStatsMap), expenses: this.expensesList, trips: this.tripsList, trip_expenses: this.tripExpensesList, events: this.eventsList, work_schedule: this.workSchedules }, null, 2);
        shareOrDownloadTextFile(payload, `pulse-duo-backup-${todayISO(0)}.json`, 'application/json;charset=utf-8', `גיבוי Pulse Duo v${APP_VERSION}`)
          .then(r => { if (r.ok && r.mode === 'download') this.toast(`קובץ גיבוי v${APP_VERSION} ירד 💾`, 'emerald'); });
        return;
      }
      if (act === 'analyze-wa') { this.waRawInput = document.getElementById('wa-import-box')?.value || ''; this.waDrafts = NLPEngine.parseWhatsApp(this.waRawInput, this.tasksList); if (!this.waDrafts.length) this.toast('לא זוהו שורות טקסט תקינות', 'amber'); const wrap = document.getElementById('wa-drafts-wrap'); if (wrap) wrap.innerHTML = this.buildWaDraftsHTML(); return; }
      if (act === 'del-wa-draft') { this.waDrafts.splice(Number(btn.dataset.idx), 1); const wrap = document.getElementById('wa-drafts-wrap'); if (wrap) wrap.innerHTML = this.buildWaDraftsHTML(); return; }
      if (act === 'commit-wa') {
        let tc = 0, sc = 0, ec = 0, shc = 0;
        for (const d of this.waDrafts) {
          if (!d.title.trim()) continue;
          if (d.targetType === 'shopping') shc += this.addShoppingFromText(d.title.trim());
          else if (d.targetType === 'expense') { this.saveExpense(normExpense({ title: d.title, amountAgorot: Math.round((d.amount || 0) * 100), paidBy: d.paidBy, category: d.category, createdBy: this.user }), 'ייבא/ה הוצאה'); ec++; }
          else if (d.targetType === 'subtask' && d.parentTaskId && this.tasksMap[d.parentTaskId]) { const p = this.tasksMap[d.parentTaskId]; this.saveTask({ ...p, subtasks: [...(p.subtasks || []), { id: uid('s'), title: d.title.trim(), done: false }] }, 'ייבא/ה שלב'); sc++; }
          else { this.saveTask(normTask({ title: d.title, assignee: d.assignee, category: d.category, priority: d.priority, dueDate: d.dueDate, dueTime: d.dueTime, estimatedBudget: d.amount }, this.user), 'ייבא/ה משימה'); tc++; }
        }
        this.waDrafts = []; this.waRawInput = ''; this.sheet = null; this.renderSheet(); this.renderNav();
        const parts = []; if (tc) parts.push(`${tc} משימות`); if (sc) parts.push(`${sc} שלבים`); if (ec) parts.push(`${ec} הוצאות`); if (shc) parts.push(`${shc} קניות`);
        this.toast(`יובאו: ${parts.join(', ') || '0 פריטים'} 📥`, 'emerald'); return;
      }
      if (act === 'wa-share-mode') { this.waShareMode = btn.dataset.mode; document.querySelectorAll('[data-act="wa-share-mode"]').forEach(b => b.className = `chip ${b.dataset.mode === this.waShareMode ? 'active-emerald' : ''}`); const box = document.getElementById('wa-share-box'); if (box) box.value = this.composeWaShareMsg(); return; }
      if (act === 'copy-wa-share') { this.copyText(document.getElementById('wa-share-box')?.value || ''); return; }
      if (act === 'send-wa-share') { window.open(`https://wa.me/?text=${encodeURIComponent(document.getElementById('wa-share-box')?.value || '')}`, '_blank'); return; }
      if (act === 'copy-gemini') { this.copyText(document.getElementById('gemini-json-box')?.value || ''); return; }
      if (act === 'merge-gemini') { this.mergeExternalJSON(document.getElementById('gemini-json-box')?.value || ''); return; }
      if (act === 'save-cloud-url') { const val = document.getElementById('cloud-url-in')?.value.trim().replace(/\/$/, '') || ''; this.cloudUrl = val; localStorage.setItem(KEYS.CLOUD, val); this.sheet = null; this.renderSheet(); this.renderNav(); if (val) { this.cloud.connect({ force: true }); this.toast('מתחבר לענן... ☁️', 'emerald'); } else { this.cloud.disconnect(); this.setCloudStatus('offline'); } return; }
      if (act === 'qa-ai-parse') { this.runQuickAddAIParse(); return; }
      if (act === 'ai-analyze-wa') { this.runWaAIParse(); return; }
      if (act === 'select-ai-provider') { const np = btn.dataset.val; if (AI_PROVIDERS[np]) { this.aiProvider = np; localStorage.setItem(KEYS.AI_PROVIDER, np); this.settings.aiModel = 'auto'; this.geminiModels = FastAIEngine.getStoredModelsFor(np); this.aiTestDiag = null; this.saveLocalImmediate(); this.renderSheet(); } return; }
      if (act === 'save-gemini-key') { this.saveAndTestGeminiKey(); return; }
      if (act === 'clear-gemini-key') {
        const prov = this.aiProvider || 'groq'; this.aiKeys[prov] = ''; if (prov === 'gemini') { this.geminiKey = ''; localStorage.removeItem(KEYS.GEMINI_KEY); }
        localStorage.setItem(KEYS.AI_KEYS, JSON.stringify(this.aiKeys));
        const nextProv = ['groq', 'gemini', 'openrouter'].find(p => Boolean(this.aiKeys[p]));
        if (nextProv) { this.aiProvider = nextProv; localStorage.setItem(KEYS.AI_PROVIDER, nextProv); this.geminiModels = FastAIEngine.getStoredModelsFor(nextProv); }
        this.aiBrief = null; this.aiTestDiag = null; this.renderSheet(); this.toast(`מפתח ${AI_PROVIDERS[prov]?.name || prov} נמחק 🗑️`, 'amber'); return;
      }
      if (act === 'refresh-ai-models') { this.refreshGeminiModelsList(); return; }
      if (act === 'toggle-ai-smart-decide') { this.settings.aiSmartDecide = !(this.settings.aiSmartDecide !== false); this.saveLocalImmediate(); this.renderSheet(); this.toast(this.settings.aiSmartDecide ? 'ניתוח AI זריז הופעל 🧠' : 'ניתוח AI זריז כובה', 'indigo'); return; }
      if (act === 'toggle-ai-auto-refine') { this.settings.aiAutoRefine = !(this.settings.aiAutoRefine !== false); this.saveLocalImmediate(); this.renderSheet(); this.toast(this.settings.aiAutoRefine ? 'טיוב שקט ברקע הופעל ⚡' : 'טיוב שקט ברקע כובה', 'indigo'); return; }
      if (act === 'run-ai-brief') { this.runWeeklyAIBrief(); return; }
      if (act === 'wa-share-brief' && this.aiBrief) { const b = this.aiBrief; const prios = b.topPriorities.map((p, i) => `${i + 1}. *${p.title}* — ${p.why}`).join('\n'); window.open(`https://wa.me/?text=${encodeURIComponent(`🧠 *תדריך שבועי (Pulse Duo)*\n${b.headline}\n\n🎯 *עדיפויות:*\n${prios || '• הכל רגוע'}${b.financeInsight ? `\n\n💸 *התחשבנות:* ${b.financeInsight}` : ''}${b.coupleTip ? `\n\n💡 *טיפ:* ${b.coupleTip}` : ''}`)}`, '_blank'); return; }
      if (act === 'force-sync') { if (!this.cloudUrl) { this.toast('לא הוגדרה כתובת ענן', 'amber'); return; } this.cloudAuthAlerted = false; this.cloud.connect({ force: true }); this.toast('מסנכרן מול הענן... 🔄', 'indigo'); }
    });
  }

  navigateCalendar(dir = 1) {
    if (this.tab === 'hub' || this.calViewMode === 'week') {
      this.calAnchorDate = addDaysISO(this.calAnchorDate, dir * 7);
      const weekSun = CalendarEngine.getWeekStartISO(this.calAnchorDate);
      const curWeekSun = CalendarEngine.getWeekStartISO(todayISO(0));
      this.calSelectedDate = weekSun === curWeekSun ? todayISO(0) : weekSun;
    } else {
      const d = parseLocalDate(this.calAnchorDate) || new Date();
      const next = new Date(d.getFullYear(), d.getMonth() + dir, 1, 12, 0, 0, 0);
      this.calAnchorDate = isoFromDate(next);
      this.calSelectedDate = this.calAnchorDate;
    }
    this.renderMain();
  }

  handleCalcTap(calcBtn) {
    if (!calcBtn) return;
    const tgt = calcBtn.dataset.calcTarget, op = calcBtn.dataset.calcOp;
    if (navigator.vibrate) try { navigator.vibrate(6); } catch {}
    if (tgt === 'qa' && this.quickExpenseDraft) {
      const inp = document.getElementById('qa-exp-amount'), nextVal = applyCalcAction(inp ? inp.value : this.quickExpenseDraft.amountStr, op);
      this.quickExpenseDraft.amountStr = nextVal;
      if (inp) { inp.value = nextVal; inp.focus(); if (inp.setSelectionRange) try { inp.setSelectionRange(nextVal.length, nextVal.length); } catch {} }
      this.updateExpenseImpactLive();
    } else if (tgt === 'te' && this.tripExpenseDraft) {
      const inp = document.getElementById('te-amount'), nextVal = applyCalcAction(inp ? inp.value : this.tripExpenseDraft.amountStr, op);
      this.tripExpenseDraft.amountStr = nextVal;
      if (inp) { inp.value = nextVal; inp.focus(); if (inp.setSelectionRange) try { inp.setSelectionRange(nextVal.length, nextVal.length); } catch {} }
      this.updateTripExpenseLive();
    } else if (tgt === 'fx') {
      const isIls = this.fxConv.lastSide === 'ils', inp = document.getElementById(isIls ? 'fx-ils' : 'fx-foreign');
      const nextVal = applyCalcAction(inp ? inp.value : (isIls ? this.fxConv.ilsStr : this.fxConv.foreignStr), op);
      if (isIls) this.fxConv.ilsStr = nextVal; else this.fxConv.foreignStr = nextVal;
      if (inp) { inp.value = nextVal; inp.focus(); if (inp.setSelectionRange) try { inp.setSelectionRange(nextVal.length, nextVal.length); } catch {} }
      this.updateFxConverterLive(this.fxConv.lastSide, false);
    }
  }

  setVoiceButtonUI(mode, listening, liveText = '') {
    if (String(mode || '').startsWith('tile-')) {
      document.querySelectorAll('[data-act="tile-voice"]').forEach(b => {
        const match = listening && b.dataset.vmode === mode;
        b.classList.toggle('is-listening', match); b.textContent = match ? '⏹️' : '🎤';
      });
      const banner = document.getElementById('tile-voice-banner'), lblEl = document.getElementById('tile-voice-label'), txtEl = document.getElementById('tile-voice-text');
      const labels = { 'tile-task': 'מקשיב למשימה חדשה ⚡', 'tile-shopping': 'מקשיב לרשימת קניות 🛒', 'tile-expense': 'מקשיב להוצאה / החזר / למשותף 💸', 'tile-cal': 'מקשיב לאירוע בלוח השנה 🗓️', 'tile-trip-expense': 'מקשיב להוצאת טיול ✈️', 'tile-trip-pool': 'מקשיב להוצאה מהקופה 💵', 'tile-trip-pcash': 'מקשיב להוצאה במזומן 💵', 'tile-trip-task': 'מקשיב למשימת טיול 🧳' };
      if (banner) { banner.classList.toggle('hidden', !listening); if (listening) banner.classList.remove('is-ai-thinking'); }
      if (lblEl && listening) { lblEl.style.color = 'var(--rose)'; lblEl.textContent = labels[mode] || 'מקשיב...'; }
      if (txtEl && listening) txtEl.textContent = liveText || 'דבר עכשיו בעברית...';
      return;
    }
    const id = mode === 'shopping' ? 'shop-voice-btn' : mode === 'cal-sheet' ? 'ce-voice-btn' : 'qa-voice-btn';
    const btn = document.getElementById(id);
    if (btn) { btn.classList.toggle('is-listening', Boolean(listening)); btn.textContent = listening ? '⏹️' : '🎤'; }
  }

  stopVoiceRecognition(silent = true, reasonMsg = '') {
    const av = this.activeVoice; if (!av) return;
    this.activeVoice = null;
    clearTimeout(av.silenceTimer); clearTimeout(av.maxTimer); clearTimeout(av.commitTimer);
    this.setVoiceButtonUI(av.mode, false);
    try { av.rec.onresult = null; av.rec.onerror = null; av.rec.onend = null; av.rec.stop(); } catch {}
    if (!silent && reasonMsg) this.toast(reasonMsg, 'amber');
  }

  setAIThinkingBanner(text = '') {
    this.aiThinkingText = String(text || '').trim();
    const banner = document.getElementById('tile-voice-banner'), lblEl = document.getElementById('tile-voice-label'), txtEl = document.getElementById('tile-voice-text');
    if (!banner) return;
    const active = Boolean(this.aiThinkingText);
    banner.classList.toggle('hidden', !active); banner.classList.toggle('is-ai-thinking', active);
    if (active) {
      if (lblEl) { lblEl.style.color = 'var(--indigo)'; lblEl.textContent = `🧠 ${AI_PROVIDERS[this.aiProvider]?.name || 'AI'} מנתח ומחליט...`; }
      if (txtEl) txtEl.textContent = this.aiThinkingText;
    }
  }

  saveVoiceCalendarEvents(events = [], fromAI = false) {
    const valid = (events || []).filter(ev => ev && ev.title);
    if (!valid.length) return false;
    const spark = fromAI ? '✨' : '', created = [];
    for (const ev of valid) {
      const saved = this.saveEvent(ev, fromAI ? 'הוסיף/ה אירוע (AI)' : 'הוסיף/ה אירוע');
      created.push(saved);
    }
    FeedbackEngine.play('complete', this.settings.soundEnabled);
    const first = created[0];
    const conflicts = CalendarEngine.findConflicts(first, this.eventsList.filter(x => x.id !== first.id), this.workSchedules);
    const warnTxt = conflicts.eventConflicts.length ? ` • ⚠️ חופף ל-"${conflicts.eventConflicts[0].title}"` : '';
    const tm = first.allDay ? 'כל היום' : (first.startTime || '');
    this.toast(`🗓️${spark} נשמר: "${first.title}" (${formatShortHebDate(first.date)}${tm ? ' ' + tm : ''})${warnTxt}`, conflicts.eventConflicts.length ? 'amber' : 'indigo', [
      { label: '✏️ ערוך', onClick: () => this.openCalEventSheet({ id: first.id }) },
      { label: '📅 .ics', onClick: () => AlertEngine.exportEventICS(first) },
      { label: '↩️ בטל', onClick: () => { for (const c of created) this.deleteEvent(c.id); } }
    ], 7500);
    return true;
  }

  saveVoiceHomeExpenses(items = [], fromAI = false) {
    const valid = (items || []).filter(pe => pe && pe.amount > 0);
    if (!valid.length) return false;
    const spark = fromAI ? '✨' : '', auditSuffix = fromAI ? ' (AI)' : '', created = [];
    let totalAgorot = 0, netDelta = 0;

    for (const pe of valid) {
      let amt = pe.amount, curr = pe.currency || 'ILS', convNote = pe.convertedNote || '';
      if (!['ILS', 'EUR', 'USD'].includes(curr)) {
        const r = FxEngine.getRate(this.fxCache, curr).rate, orig = amt;
        amt = Math.round((amt * r + Number.EPSILON) * 100) / 100; convNote = `${getCurrSym(curr)}${orig} → ₪${amt}`; curr = 'ILS';
      }
      const safePaidBy = pe.paidBy === 'adi' ? 'adi' : 'ronen';

      if (pe.splitType === 'to_joint' || pe.splitType === 'joint_transfer') {
        const exp = normExpense({
          title: pe.title, amountAgorot: Math.round(amt * 100), originalAmount: amt, currency: 'ILS', rateUsed: 1,
          paymentMethod: 'personal', paidBy: safePaidBy, splitType: pe.splitType, category: 'bills', date: todayISO(0), notes: convNote, createdBy: this.user
        });
        this.saveExpense(exp, (pe.splitType === 'to_joint' ? 'רשם/ה כסף למשותף' : 'העביר/ה למשותף') + auditSuffix);
        created.push(exp); totalAgorot += exp.amountAgorot; continue;
      }

      if (pe.isSettlement || pe.splitType === 'settlement') {
        const set = normExpense({ title: `העברת התחשבנות (${USERS[safePaidBy].name} ← ${safePaidBy === 'adi' ? 'רונן' : 'עדי'})`, amountAgorot: Math.round(amt * 100), paymentMethod: 'personal', paidBy: safePaidBy, splitType: 'settlement', category: 'bills', date: todayISO(0), createdBy: this.user });
        this.saveExpense(set, 'סגר/ה התחשבנות' + auditSuffix);
        created.push(set); totalAgorot += set.amountAgorot; netDelta += FinanceEngine.expenseDelta(set); continue;
      }

      const rate = curr === 'ILS' ? 1 : FxEngine.getRate(this.fxCache, curr).rate, agorot = Math.round(amt * rate * 100);
      const isJoint = pe.paymentMethod === 'joint_card', isSelfOnly = pe.splitType === 'custom_self' || pe.splitType === 'for_self';
      const exp = normExpense({ title: pe.title, amountAgorot: agorot, originalAmount: amt, currency: curr, rateUsed: rate, paymentMethod: isJoint ? 'joint_card' : 'personal', paidBy: safePaidBy, splitType: isSelfOnly ? 'custom' : pe.splitType, ronenShareAgorot: isSelfOnly ? (safePaidBy === 'ronen' ? agorot : 0) : 0, category: CATEGORIES[pe.category] ? pe.category : 'other', date: todayISO(0), notes: convNote, createdBy: this.user });
      this.saveExpense(exp, 'רשם/ה הוצאה' + auditSuffix);
      created.push(exp); totalAgorot += exp.amountAgorot; netDelta += FinanceEngine.expenseDelta(exp);
    }

    FeedbackEngine.play(created.every(x => x.splitType === 'settlement' || FinanceEngine.isToJointType(x)) ? 'complete' : 'coin', this.settings.soundEnabled);
    const formatDeltaTxt = (d, allJoint) => allJoint ? 'באשראי משותף' : d > 0 ? (this.user === 'ronen' ? `עדי מחזירה לך ${formatILS(d)}` : `את מחזירה לרונן ${formatILS(d)}`) : d < 0 ? (this.user === 'ronen' ? `אתה מחזיר לעדי ${formatILS(Math.abs(d))}` : `רונן מחזיר לך ${formatILS(Math.abs(d))}`) : 'מאוזן (ללא החזר)';

    if (created.length === 1) {
      const one = created[0];
      const editAct = { label: '✏️ תקן', onClick: () => { this.editingExpense = JSON.parse(JSON.stringify(this.expensesMap[one.id] || one)); this.sheet = 'edit-expense'; this.renderSheet(); } };
      const undoAct = { label: '↩️ בטל', onClick: () => { delete this.expensesMap[one.id]; this.cloud.atomicWrite('expenses', one.id, null); this.saveLocal(); this.renderMainPreservingFocus(); this.toast('בוטל', 'dark'); } };
      if (one.splitType === 'to_joint') this.toast(`🏦${spark} נשמר למשותף: ${USERS[one.paidBy].name} ${formatILS(one.amountAgorot)} (${one.title})`, 'emerald', [editAct, undoAct], 7500);
      else if (one.splitType === 'joint_transfer') this.toast(`✅${spark} הועבר למשותף: ${USERS[one.paidBy].name} ${formatILS(one.amountAgorot)}`, 'emerald', [editAct, undoAct], 7500);
      else if (one.splitType === 'settlement') this.toast(`🤝${spark} נרשמה העברה: ${formatILS(one.amountAgorot)} (${USERS[one.paidBy].name} ← ${one.paidBy === 'adi' ? 'רונן' : 'עדי'})`, 'emerald', [editAct, undoAct], 7000);
      else this.toast(`💸${spark} נשמר: ${one.title} ${formatILS(one.amountAgorot)}${one.notes ? ` (${one.notes})` : ''} • ${formatDeltaTxt(netDelta, one.paymentMethod === 'joint_card')}`, 'emerald', [editAct, undoAct], 7500);
    } else {
      const breakdown = created.map(x => `${USERS[x.paidBy].name} ${formatILS(x.amountAgorot)}`).join(' + ');
      this.toast(`💸${spark} פוצל ל-${created.length} הוצאות (${breakdown}) • ${formatDeltaTxt(netDelta, created.every(x => x.paymentMethod === 'joint_card'))}`, 'emerald', [{ label: '↩️ בטל הכל', onClick: () => { for (const x of created) { delete this.expensesMap[x.id]; this.cloud.atomicWrite('expenses', x.id, null); } this.saveLocal(); this.renderMainPreservingFocus(); this.toast(`בוטלו ${created.length} הוצאות`, 'dark'); } }], 8500);
    }
    return true;
  }

  saveVoiceTripExpenses(trip, mode, items = [], fromAI = false) {
    const valid = (items || []).filter(pe => pe && pe.amount > 0);
    if (!trip || !valid.length) return false;
    const spark = fromAI ? '✨' : '', auditSuffix = fromAI ? ' (AI)' : '', created = [];
    let totalAgorot = 0, netDelta = 0;

    for (const pe of valid) {
      const safePaidBy = pe.paidBy === 'adi' ? 'adi' : 'ronen', curr = TRIP_CURRENCIES[pe.currency] ? pe.currency : getTripDefaultCurrency(trip);
      if (pe.isSettlement || pe.splitType === 'settlement') {
        const rInfo = this.getEffectiveTripExpenseRate(trip, { currency: curr, customRateStr: '', paymentMethod: 'personal_card', date: todayISO(0) }), fc = Math.round(pe.amount * 100);
        const set = normTripExpense({ tripId: trip.id, entryType: 'settlement', title: `העברת התחשבנות (${USERS[safePaidBy].name} ← ${safePaidBy === 'adi' ? 'רונן' : 'עדי'})`, category: 'other', currency: curr, foreignCents: fc, rateUsed: rInfo.rate, rateDate: rInfo.date, amountAgorot: Math.round(fc * rInfo.rate), paymentMethod: 'personal_card', paidBy: safePaidBy, splitType: 'settlement', date: todayISO(0), createdBy: this.user }, this.user);
        this.saveTripExpense(set, 'סגר/ה התחשבנות טיול' + auditSuffix); created.push(set); totalAgorot += set.amountAgorot; netDelta += TravelFinanceEngine.entryDelta(set); continue;
      }
      let method = mode === 'tile-trip-pool' ? 'shared_pool' : mode === 'tile-trip-pcash' ? 'personal_cash' : pe.paymentMethod === 'joint_card' ? 'joint_card' : (pe.isPoolHint && trip.cashMode === 'shared_pool') ? 'shared_pool' : pe.isCashHint ? (trip.cashMode === 'shared_pool' ? 'shared_pool' : 'personal_cash') : 'personal_card';
      const splitType = pe.splitType === 'custom_self' ? 'for_self' : pe.splitType, paidBy = method === 'joint_card' ? 'joint' : safePaidBy;
      const rInfo = this.getEffectiveTripExpenseRate(trip, { currency: curr, customRateStr: '', paymentMethod: method, date: todayISO(0) }), fc = Math.round(pe.amount * 100);
      const exp = normTripExpense({ tripId: trip.id, entryType: 'expense', title: pe.title, category: TRIP_CATEGORIES[pe.category] ? pe.category : 'other', currency: curr, foreignCents: fc, rateUsed: rInfo.rate, rateDate: rInfo.date, amountAgorot: Math.round(fc * rInfo.rate), paymentMethod: method, paidBy, splitType: method === 'joint_card' ? 'equal' : splitType, date: todayISO(0), createdBy: this.user }, this.user);
      this.saveTripExpense(exp, 'רשם/ה הוצאת טיול' + auditSuffix); created.push(exp); totalAgorot += exp.amountAgorot; netDelta += TravelFinanceEngine.entryDelta(exp);
    }
    FeedbackEngine.play(created.every(x => x.entryType === 'settlement') ? 'complete' : 'coin', this.settings.soundEnabled);
    if (created.length === 1) {
      const exp = created[0], amtLabel = exp.currency !== 'ILS' ? `${formatForeign(exp.foreignCents, exp.currency)} (${formatILS(exp.amountAgorot)})` : formatILS(exp.amountAgorot);
      const acts = [{ label: '✏️ תקן', onClick: () => { this.editingTripExpense = JSON.parse(JSON.stringify(this.tripExpensesMap[exp.id] || exp)); this.sheet = 'edit-trip-expense'; this.renderSheet(); } }, { label: '↩️ בטל', onClick: () => { delete this.tripExpensesMap[exp.id]; this.cloud.atomicWrite('trip_expenses', exp.id, null); this.saveLocal(); this.renderMainPreservingFocus(); this.toast('בוטל מהטיול', 'dark'); } }];
      this.toast(`✈️${spark} נשמר ב-${trip.name}: ${exp.title} ${amtLabel}`, 'emerald', acts, 7500);
    } else {
      const breakdown = created.map(x => `${USERS[x.paidBy]?.name || 'משותף'} ${x.currency !== 'ILS' ? formatForeign(x.foreignCents, x.currency) : formatILS(x.amountAgorot)}`).join(' + ');
      this.toast(`✈️${spark} פוצל ל-${created.length} הוצאות ב-${trip.name} (${breakdown} • ${formatILS(totalAgorot)})`, 'emerald', [{ label: '↩️ בטל הכל', onClick: () => { for (const x of created) { delete this.tripExpensesMap[x.id]; this.cloud.atomicWrite('trip_expenses', x.id, null); } this.saveLocal(); this.renderMainPreservingFocus(); } }], 8500);
    }
    return true;
  }

  async handleTileVoiceResult(mode, rawText, meta = {}) {
    const clean = String(rawText || '').trim(); if (!clean) return;
    let aiDec = null;
    if (!meta?.skipAI && this.hasAnyAIKey && this.settings.aiSmartDecide !== false && navigator.onLine !== false) {
      this.setAIThinkingBanner(clean);
      try { aiDec = await FastAIEngine.analyzeVoiceAction(this.aiConfig, clean, mode, { activeUser: this.user, trips: this.tripsList, activeTrip: this.tripsMap[meta.tripId] || this.selectedTrip || null }); }
      catch { aiDec = null; }
      finally { this.setAIThinkingBanner(''); }
    }

    if (aiDec && mode === 'tile-cal' && aiDec.kind === 'calendar' && aiDec.calendarEvents?.length) { this.saveVoiceCalendarEvents(aiDec.calendarEvents, true); return; }
    if (aiDec && mode === 'tile-shopping' && aiDec.kind === 'shopping' && aiDec.shoppingItems.length) {
      const beforeIds = new Set(Object.keys(this.shoppingMap)), cnt = this.addShoppingFromText(aiDec.shoppingItems.join(', '));
      const createdIds = Object.keys(this.shoppingMap).filter(id => !beforeIds.has(id)); this.renderMainPreservingFocus();
      if (cnt > 0) this.toast(`🛒✨ נוספו ${cnt} פריטים`, 'emerald', { label: '↩️ בטל', onClick: () => { for (const cid of createdIds) { delete this.shoppingMap[cid]; this.cloud.atomicWrite('shopping', cid, null); } this.saveLocal(); this.renderMainPreservingFocus(); } }, 6500);
      return;
    }
    if (aiDec && (mode === 'tile-task' || mode === 'tile-trip-task') && aiDec.kind === 'task' && aiDec.tasks.length) {
      const isTrip = mode === 'tile-trip-task', createdTasks = [];
      for (const tData of aiDec.tasks) { const task = normTask({ ...tData, category: isTrip ? 'trip' : (tData.category || 'home'), remindLead: this.settings.alertLeadDays, tripId: isTrip ? (meta.tripId || this.selectedTrip?.id || '') : '' }, this.user); this.saveTask(task, 'הוסיף/ה משימה (AI)'); createdTasks.push(task); }
      FeedbackEngine.play('pop', this.settings.soundEnabled);
      this.toast(createdTasks.length === 1 ? `⚡✨ נוספה משימה: "${createdTasks[0].title}"` : `⚡✨ פוצל ל-${createdTasks.length} משימות`, 'indigo', { label: '↩️ בטל', onClick: () => { for (const t of createdTasks) { delete this.tasksMap[t.id]; this.cloud.atomicWrite('tasks', t.id, null); } this.saveLocal(); this.renderMainPreservingFocus(); } }, 7000);
      return;
    }
    if (aiDec && mode === 'tile-expense' && aiDec.kind === 'expense' && aiDec.expenses.length) { this.saveVoiceHomeExpenses(aiDec.expenses, true); return; }
    if (aiDec && (mode === 'tile-trip-expense' || mode === 'tile-trip-pool' || mode === 'tile-trip-pcash') && aiDec.kind === 'expense' && aiDec.expenses.length) {
      const trip = this.tripsMap[meta.tripId] || this.selectedTrip; if (trip) { this.saveVoiceTripExpenses(trip, mode, aiDec.expenses, true); return; }
    }

    // Local 0ms Engine
    if (mode === 'tile-cal') {
      const parsed = NLPEngine.parseCalendarSpeech(clean, this.user, this.calSelectedDate || todayISO(0));
      this.saveVoiceCalendarEvents([parsed], false); return;
    }
    if (mode === 'tile-shopping') {
      const beforeIds = new Set(Object.keys(this.shoppingMap)), cnt = this.addShoppingFromText(clean);
      const createdIds = Object.keys(this.shoppingMap).filter(id => !beforeIds.has(id)); this.renderMainPreservingFocus();
      if (cnt > 0) this.toast(`🛒 נוסף לקניות (${cnt})`, 'emerald', { label: '↩️ בטל', onClick: () => { for (const cid of createdIds) { delete this.shoppingMap[cid]; this.cloud.atomicWrite('shopping', cid, null); } this.saveLocal(); this.renderMainPreservingFocus(); } }, 6500);
      return;
    }
    if (mode === 'tile-task' || mode === 'tile-trip-task') {
      const parsed = NLPEngine.classifyOmniInput(clean, { activeUser: this.user, forcedMode: 'task', fxCache: this.fxCache }), isTrip = mode === 'tile-trip-task';
      const task = normTask({ title: parsed.title || clean, assignee: parsed.assignee || 'both', category: isTrip ? 'trip' : (parsed.category || 'home'), priority: parsed.priority || 'medium', dueDate: parsed.dueDate, dueTime: parsed.dueTime, remindLead: this.settings.alertLeadDays, estimatedBudget: parsed.estimatedBudget || 0, tripId: isTrip ? (meta.tripId || this.selectedTrip?.id || '') : '' }, this.user);
      this.saveTask(task, 'הוסיף/ה משימה'); FeedbackEngine.play('pop', this.settings.soundEnabled);
      const dtTag = task.dueDate ? ` (${formatShortHebDate(task.dueDate)}${task.dueTime ? ' ' + task.dueTime : ''})` : '';
      this.toast(`⚡ נוספה משימה: "${task.title}"${dtTag}`, 'indigo', [{ label: '✏️ ערוך', onClick: () => { this.editingTask = JSON.parse(JSON.stringify(this.tasksMap[task.id] || task)); this.sheet = 'edit-task'; this.renderSheet(); } }], 7000);
      if (this.hasAnyAIKey && this.settings.aiAutoRefine !== false && clean.length >= 6) this.runBackgroundTaskRefine(task.id, clean, isTrip ? { category: true } : {});
      return;
    }
    if (mode === 'tile-expense') {
      const parsedList = NLPEngine.parseMultipleExpensesSpeech(clean, this.user, 'home', 'ILS', this.fxCache);
      if (parsedList.some(x => x.amount > 0)) { this.saveVoiceHomeExpenses(parsedList, false); return; }
      const pe = parsedList[0] || NLPEngine.parseExpenseSpeech(clean, this.user, 'home', 'ILS', this.fxCache);
      this.quickMode = 'expense'; this.showExpMore = (pe.splitType !== 'equal' || pe.paymentMethod === 'joint_card');
      this.quickExpenseDraft = this.freshExpenseDraft({ title: pe.title, amountStr: '', currency: ['ILS', 'EUR', 'USD'].includes(pe.currency) ? pe.currency : 'ILS', paymentMethod: pe.paymentMethod, paidBy: pe.paidBy, splitType: pe.splitType === 'custom_self' ? 'equal' : pe.splitType, category: pe.category });
      this.sheet = 'quick-add'; this.renderSheet(); this.renderNav();
      this.toast(`🎤 לא נקלט סכום ב-"${clean}" — הזן סכום ושמור`, 'amber'); return;
    }
    if (mode === 'tile-trip-expense' || mode === 'tile-trip-pool' || mode === 'tile-trip-pcash') {
      const trip = this.tripsMap[meta.tripId] || this.selectedTrip; if (!trip) return;
      const defCurr = mode === 'tile-trip-pool' ? (trip.currency || 'EUR') : getTripDefaultCurrency(trip);
      const parsedList = NLPEngine.parseMultipleExpensesSpeech(clean, this.user, 'trip', defCurr, this.fxCache);
      if (parsedList.some(x => x.amount > 0)) { this.saveVoiceTripExpenses(trip, mode, parsedList, false); return; }
      const pe = parsedList[0] || NLPEngine.parseExpenseSpeech(clean, this.user, 'trip', defCurr, this.fxCache);
      this.openTripExpenseSheet(trip.id, { title: pe.title, amountStr: '', currency: pe.currency, category: pe.category, paymentMethod: mode === 'tile-trip-pool' ? 'shared_pool' : mode === 'tile-trip-pcash' ? 'personal_cash' : 'personal_card', paidBy: pe.paidBy });
      this.toast(`🎤 לא נקלט סכום ל-${trip.name} — הזן סכום ושמור`, 'amber');
    }
  }

  toggleVoiceRecognition(mode = 'task', meta = {}) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const isTileMode = String(mode || '').startsWith('tile-');
    if (!SR) {
      if (mode === 'tile-task') this.openQuickSheet('task');
      else if (mode === 'tile-expense') this.openQuickSheet('expense');
      else if (mode === 'tile-cal') this.openCalEventSheet();
      else if (mode === 'tile-shopping') { this.tab = 'shopping'; this.renderHeader(); this.renderMain(); this.renderNav(); setTimeout(() => document.getElementById('shop-add-input')?.focus(), 40); }
      else if (mode.startsWith('tile-trip-')) this.openTripExpenseSheet(meta.tripId || this.selectedTrip?.id);
      this.toast('לחץ על 🎙️ במקלדת האייפון להכתבה מהירה', 'amber'); return;
    }
    if (this.activeVoice) {
      const prev = this.activeVoice, sameMode = prev.mode === mode, pending = (prev.latestTranscript || '').trim(), shouldCommit = sameMode && pending && !prev.committed;
      if (shouldCommit) prev.committed = true;
      this.stopVoiceRecognition(shouldCommit, shouldCommit ? '' : 'ההקלטה הופסקה 🎤');
      if (shouldCommit) {
        if (isTileMode) this.handleTileVoiceResult(mode, pending, prev.meta || meta);
        else if (mode === 'shopping') { const cnt = this.addShoppingFromText(pending); if (cnt > 0) this.toast(`נוספו ${cnt} פריטים לקניות 🛒`, 'emerald'); }
        else if (mode === 'cal-sheet') { const inp = document.getElementById('ce-title'); if (inp) { inp.value = pending; inp.dispatchEvent(new Event('input', { bubbles: true })); } }
        else { const inp = document.getElementById('qa-task-input'); if (inp) { inp.value = pending; this.updateQuickTaskNLP(pending); inp.focus(); } }
      }
      if (sameMode) return;
    }

    const rec = new SR(); rec.lang = 'he-IL'; rec.interimResults = true; rec.continuous = false;
    const session = { mode, meta, rec, heardSpeech: false, gotResult: false, committed: false, latestTranscript: '', silenceTimer: null, maxTimer: null, commitTimer: null };
    this.activeVoice = session; this.setVoiceButtonUI(mode, true);
    if (navigator.vibrate) try { navigator.vibrate(10); } catch {}
    if (!isTileMode) this.toast('מקשיב בעברית... 🎤', 'indigo');

    const commitVoice = (text) => {
      if (session.committed) return;
      const clean = String(text || '').replace(/\s{2,}/g, ' ').trim();
      session.committed = true; this.stopVoiceRecognition(true); if (!clean) return;
      if (isTileMode) this.handleTileVoiceResult(mode, clean, session.meta || meta);
      else if (mode === 'shopping') { const cnt = this.addShoppingFromText(clean); if (cnt > 0) this.toast(`נוספו ${cnt} פריטים לקניות 🛒`, 'emerald'); }
      else if (mode === 'cal-sheet') { const inp = document.getElementById('ce-title'); if (inp) { inp.value = clean; inp.dispatchEvent(new Event('input', { bubbles: true })); } }
      else { const inp = document.getElementById('qa-task-input'); if (inp) { inp.value = clean; this.updateQuickTaskNLP(clean); inp.focus(); } }
    };

    session.silenceTimer = setTimeout(() => { if (this.activeVoice === session && !session.heardSpeech && !session.gotResult) this.stopVoiceRecognition(false, 'לא נקלט דיבור — המיקרופון נסגר 🎤'); }, 5500);
    rec.onspeechstart = () => {
      if (this.activeVoice !== session) return; session.heardSpeech = true; clearTimeout(session.silenceTimer); clearTimeout(session.maxTimer);
      session.maxTimer = setTimeout(() => { if (this.activeVoice === session) { if (session.latestTranscript) commitVoice(session.latestTranscript); else this.stopVoiceRecognition(true); } }, 12000);
    };
    rec.onresult = ev => {
      if (this.activeVoice !== session) return;
      session.heardSpeech = true; session.gotResult = true; clearTimeout(session.silenceTimer);
      let spoken = '', hasFinal = false;
      for (let i = 0; i < (ev.results || []).length; i++) { spoken += (ev.results[i]?.[0]?.transcript || '') + ' '; if (ev.results[i]?.isFinal) hasFinal = true; }
      spoken = spoken.replace(/\s{2,}/g, ' ').trim();
      if (spoken) {
        session.latestTranscript = spoken;
        if (isTileMode) this.setVoiceButtonUI(mode, true, spoken);
        else if (mode === 'task') { const inp = document.getElementById('qa-task-input'); if (inp) inp.value = spoken; }
        else if (mode === 'shopping') { const inp = document.getElementById('shop-add-input'); if (inp) inp.value = spoken; }
        else if (mode === 'cal-sheet') { const inp = document.getElementById('ce-title'); if (inp) inp.value = spoken; }
      }
      if (hasFinal) { clearTimeout(session.commitTimer); commitVoice(spoken); }
      else if (spoken) { clearTimeout(session.commitTimer); session.commitTimer = setTimeout(() => { if (this.activeVoice === session && !session.committed) commitVoice(session.latestTranscript); }, 1700); }
    };
    rec.onerror = ev => {
      if (this.activeVoice !== session) return;
      const err = ev?.error || '';
      if (session.latestTranscript && !session.committed && err !== 'not-allowed') { commitVoice(session.latestTranscript); return; }
      this.stopVoiceRecognition(true);
      if (err === 'not-allowed' || err === 'service-not-allowed') this.toast('אין הרשאת מיקרופון — השתמש ב-🎙️ במקלדת האייפון', 'rose');
      else if (err === 'no-speech') this.toast('לא נקלט דיבור — המיקרופון נסגר 🎤', 'amber');
    };
    rec.onend = () => { if (this.activeVoice === session) { if (session.latestTranscript && !session.committed) commitVoice(session.latestTranscript); else this.stopVoiceRecognition(true); } };
    try { rec.start(); } catch { this.stopVoiceRecognition(false, 'לא ניתן להפעיל מיקרופון כרגע'); }
  }

  async refreshGeminiModelsList() {
    const prov = this.aiProvider || 'groq', key = this.aiKeys[prov]; if (!key) return;
    this.toast(`טוען מודלים זמינים מ-${AI_PROVIDERS[prov]?.name || prov}... 🔄`, 'indigo');
    try { const list = await FastAIEngine.fetchModels(prov, key, true); if (list.length) { this.geminiModels = list; this.renderSheet(); this.toast(`נמצאו ${list.length} מודלים זמינים ✨`, 'emerald'); } }
    catch (err) { this.toast(FastAIEngine.humanError(err), 'rose'); }
  }

  async saveAndTestGeminiKey() {
    const key = (document.getElementById('gemini-key-in')?.value || '').trim();
    if (!key) { this.toast('הדבק מפתח API (Groq / Gemini / OpenRouter)', 'amber'); return; }
    const detected = FastAIEngine.detectProviderFromKey(key), prov = detected || this.aiProvider || 'groq';
    if (detected && detected !== this.aiProvider) { this.aiProvider = detected; localStorage.setItem(KEYS.AI_PROVIDER, detected); this.settings.aiModel = 'auto'; }
    const provName = AI_PROVIDERS[prov]?.name || prov; this.aiTestDiag = null;
    const btn = document.getElementById('save-gemini-key-btn'); if (btn) { btn.disabled = true; btn.textContent = `⏳ בודק חיבור מול ${provName}...`; }
    const res = await FastAIEngine.testConnection(prov, key, !this.aiKeys[prov] ? 'auto' : (this.settings.aiModel || 'auto'));
    if (Array.isArray(res.models) && res.models.length) this.geminiModels = res.models;
    if (res.ok) {
      this.aiKeys[prov] = key; localStorage.setItem(KEYS.AI_KEYS, JSON.stringify(this.aiKeys)); localStorage.setItem(KEYS.AI_PROVIDER, prov);
      if (prov === 'gemini') { this.geminiKey = key; localStorage.setItem(KEYS.GEMINI_KEY, key); }
      if (res.modelUsed) { this.settings.aiModel = res.modelUsed; if (!this.geminiModels.some(m => m.id === res.modelUsed)) { this.geminiModels = [{ id: res.modelUsed, label: `${res.modelUsed} (פעיל)` }, ...this.geminiModels]; FastAIEngine.saveStoredModelsFor(prov, this.geminiModels); } }
      this.saveLocalImmediate(); FeedbackEngine.play('complete', this.settings.soundEnabled); this.toast(`${provName} AI מחובר ופעיל! ✨`, 'emerald'); this.renderSheet();
    } else {
      this.aiTestDiag = { error: res.error, detail: res.detail, triedLog: res.triedLog || [], isVertexExpressKey: Boolean(res.isVertexExpressKey) };
      this.renderSheet(); const keyIn = document.getElementById('gemini-key-in'); if (keyIn) keyIn.value = key; this.toast(`${provName}: ${res.error}`, 'rose');
    }
  }

  async runQuickAddAIParse() {
    if (!this.hasAnyAIKey) { this.sheet = 'gemini-ai'; this.renderSheet(); return; }
    const inp = document.getElementById('qa-task-input'), raw = (inp?.value || '').trim();
    if (raw.length < 3 || this.aiBusy) return;
    this.aiBusy = true; document.getElementById('qa-ai-btn')?.classList.add('is-loading');
    try {
      const items = await FastAIEngine.smartParseText(this.aiConfig, raw, { tasks: this.tasksList, trips: this.tripsList, activeUser: this.user });
      if (!items.length) { this.toast('ה-AI לא זיהה פריטים בטקסט', 'amber'); return; }
      if (items.length === 1 && items[0].type === 'task') {
        const it = items[0], td = this.quickTaskDraft; td.rawInput = it.title; if (inp) inp.value = it.title;
        td.dueDate = it.dueDate || td.dueDate; td.dueTime = it.dueTime || td.dueTime; td.category = it.category || td.category; td.assignee = it.assignee || td.assignee; td.priority = it.priority || td.priority; td.estimatedBudget = it.amount || 0;
        td.touched = { date: Boolean(it.dueDate), time: Boolean(it.dueTime), assignee: true, category: true, priority: true };
        this.syncQuickSheetUI(); FeedbackEngine.play('complete', this.settings.soundEnabled); this.toast('פוענח עם AI ✨', 'indigo'); return;
      }
      this.waRawInput = raw;
      this.waDrafts = items.map(it => ({ tempId: uid('ai'), title: it.title, assignee: it.assignee, category: it.category, priority: it.priority, dueDate: it.dueDate, dueTime: it.dueTime, amount: it.amount, paidBy: it.paidBy, targetType: it.type === 'expense' ? 'expense' : it.type === 'shopping' ? 'shopping' : it.type === 'subtask' ? 'subtask' : 'new_task', parentTaskId: it.parentTaskId || (this.tasksList.find(t => !t.done)?.id || ''), matchReason: it.reason || '✨ AI' }));
      this.sheet = 'wa-import'; this.renderSheet();
    } catch (err) { this.toast(`AI: ${FastAIEngine.humanError(err)}`, 'rose'); }
    finally { this.aiBusy = false; document.getElementById('qa-ai-btn')?.classList.remove('is-loading'); }
  }

  async runWaAIParse() {
    if (!this.hasAnyAIKey) { this.sheet = 'gemini-ai'; this.renderSheet(); return; }
    this.waRawInput = (document.getElementById('wa-import-box')?.value || '').trim();
    if (this.waRawInput.length < 3 || this.aiBusy) return;
    this.aiBusy = true; const btn = document.getElementById('wa-ai-btn'); if (btn) { btn.disabled = true; btn.textContent = '⏳ AI מנתח...'; }
    try {
      const items = await FastAIEngine.smartParseText(this.aiConfig, this.waRawInput, { tasks: this.tasksList, trips: this.tripsList, activeUser: this.user });
      this.waDrafts = items.map(it => ({ tempId: uid('ai'), title: it.title, assignee: it.assignee, category: it.category, priority: it.priority, dueDate: it.dueDate, dueTime: it.dueTime, amount: it.amount, paidBy: it.paidBy, targetType: it.type === 'expense' ? 'expense' : it.type === 'shopping' ? 'shopping' : it.type === 'subtask' ? 'subtask' : 'new_task', parentTaskId: it.parentTaskId || (this.tasksList.find(t => !t.done)?.id || ''), matchReason: it.reason || '✨ AI' }));
      const wrap = document.getElementById('wa-drafts-wrap'); if (wrap) wrap.innerHTML = this.buildWaDraftsHTML();
      if (this.waDrafts.length) { FeedbackEngine.play('complete', this.settings.soundEnabled); this.toast(`AI זיהה ${this.waDrafts.length} פריטים ✨`, 'emerald'); }
    } catch (err) { this.toast(`AI: ${FastAIEngine.humanError(err)}`, 'rose'); }
    finally { this.aiBusy = false; const b = document.getElementById('wa-ai-btn'); if (b) { b.disabled = false; b.textContent = '✨ נתח חכם (AI)'; } }
  }

  async runBackgroundTaskRefine(taskId, rawText, touched = {}) {
    try {
      if (!this.hasAnyAIKey) return;
      const current = this.tasksMap[taskId]; if (!current || current.done) return;
      const sug = await FastAIEngine.refineSingleTask(this.aiConfig, rawText, current, { tasks: this.tasksList, trips: this.tripsList, touched, activeUser: this.user });
      if (!sug) return;
      const latest = this.tasksMap[taskId]; if (!latest || latest.done) return;
      const backup = { ...latest }, next = { ...latest }; let changed = false;
      if (!touched.date && /^\d{4}-\d{2}-\d{2}$/.test(String(sug.dueDate || '')) && sug.dueDate !== latest.dueDate) { next.dueDate = sug.dueDate; changed = true; }
      if (!touched.time && /^\d{2}:\d{2}$/.test(String(sug.dueTime || '')) && sug.dueTime !== latest.dueTime) { next.dueTime = sug.dueTime; changed = true; }
      if (!touched.category && CATEGORIES[sug.category] && sug.category !== latest.category) { next.category = sug.category; changed = true; }
      if (!touched.assignee && USERS[sug.assignee] && sug.assignee !== latest.assignee) { next.assignee = sug.assignee; changed = true; }
      if (!touched.priority && PRIORITIES[sug.priority] && sug.priority !== latest.priority) { next.priority = sug.priority; changed = true; }
      if (sug.title && String(sug.title).trim().length >= 2 && String(sug.title).trim() !== latest.title) { next.title = String(sug.title).trim(); changed = true; }
      if (!changed) return;
      this.saveTask(next, 'טיוב חכם (AI)');
      this.toast(`✨ AI שדרג: ${sug.summary || 'עודכן'}`, 'indigo', { label: '↩️ בטל', onClick: () => this.saveTask(backup, 'ביטל טיוב AI') });
    } catch {}
  }

  async runWeeklyAIBrief() {
    this.sheet = 'ai-brief'; if (!this.hasAnyAIKey) { this.renderSheet(); return; }
    this.aiBriefLoading = true; this.aiBriefError = ''; this.renderSheet();
    try {
      this.aiBrief = await FastAIEngine.generateWeeklyBrief(this.aiConfig, { tasks: this.tasksList, expenses: this.expensesList, shopping: this.shoppingList, trips: this.tripsList, tripExpenses: this.tripExpensesList, events: this.eventsList, fxCache: this.fxCache, activeUser: this.user });
      FeedbackEngine.play('complete', this.settings.soundEnabled);
    } catch (err) { this.aiBriefError = FastAIEngine.humanError(err); }
    finally { this.aiBriefLoading = false; if (this.sheet === 'ai-brief') this.renderSheet(); }
  }

  async submitOmniInput(rawText, mode = 'auto') {
    const raw = String(rawText || '').trim(); if (!raw) return;
    if (mode === 'auto' && this.hasAnyAIKey && this.settings.aiSmartDecide !== false && navigator.onLine !== false) {
      this.setAIThinkingBanner(raw);
      try {
        const dec = await FastAIEngine.analyzeVoiceAction(this.aiConfig, raw, 'omni', { activeUser: this.user, trips: this.tripsList, activeTrip: this.activeTrip });
        this.setAIThinkingBanner('');
        if (dec) {
          if (dec.kind === 'calendar' && dec.calendarEvents?.length) { this.saveVoiceCalendarEvents(dec.calendarEvents, true); return; }
          if (dec.kind === 'shopping' && dec.shoppingItems.length) { await this.handleTileVoiceResult('tile-shopping', dec.shoppingItems.join(', '), { skipAI: true }); return; }
          if (dec.kind === 'expense' && dec.expenses.length) { this.saveVoiceHomeExpenses(dec.expenses, true); return; }
          if (dec.kind === 'task' && dec.tasks.length) { for (const td of dec.tasks) this.saveTask(normTask({ ...td, remindLead: this.settings.alertLeadDays }, this.user), 'הוסיף/ה משימה (AI)'); FeedbackEngine.play('pop', this.settings.soundEnabled); this.toast(`⚡✨ נוספו ${dec.tasks.length} משימות`, 'indigo'); return; }
        }
      } catch { this.setAIThinkingBanner(''); }
    }
    const parsed = NLPEngine.classifyOmniInput(raw, { activeUser: this.user, shopHistory: this.shopHistory, shopStatsMap: this.shopStatsMap, forcedMode: mode, fxCache: this.fxCache });
    if (!parsed) return;
    if (parsed.kind === 'shopping') { this.addShoppingFromText((parsed.items || []).join(', ')); this.toast('🛒 נוסף לקניות', 'amber'); return; }
    if (parsed.kind === 'expense') { this.handleTileVoiceResult('tile-expense', raw, { skipAI: true }); return; }
    if (parsed.kind === 'calendar') { this.saveVoiceCalendarEvents([parsed], false); return; }
    const task = normTask({ ...parsed, remindLead: this.settings.alertLeadDays }, this.user);
    this.saveTask(task, 'הוסיף/ה משימה'); FeedbackEngine.play('pop', this.settings.soundEnabled);
    this.toast(`⚡ נוסף למשימות: "${task.title}"`, 'indigo');
  }

  openQuickSheet(mode = 'task') {
    this.quickMode = mode; this.showExpMore = false; this.showTaskMore = false;
    this.quickTaskDraft = this.freshTaskDraft(); this.quickExpenseDraft = this.freshExpenseDraft();
    this.sheet = 'quick-add'; this.renderSheet(); this.renderNav();
  }

  toggleTaskDone(id, forceUndoToast = false) {
    const t = this.tasksMap[id]; if (!t) return;
    const next = !t.done;
    this.saveTask({ ...t, done: next, completedBy: next ? this.user : null, completedAt: next ? new Date().toISOString() : null }, next ? 'סימן/ה כבוצע ✅' : 'פתח/ה מחדש');
    if (next) {
      FeedbackEngine.play('complete', this.settings.soundEnabled);
      if (t.priority === 'urgent' || t.priority === 'high') FeedbackEngine.confetti();

      // Recurring task: spawn next occurrence automatically with unified Undo
      if (t.recurrence && RECURRENCE_LABELS[t.recurrence]) {
        const nextDate = computeNextRecurrenceDate(t.dueDate || todayISO(0), t.recurrence);
        const nextTask = normTaskWithMeta({
          ...t,
          id: uid('t'),
          done: false,
          dueDate: nextDate,
          completedAt: null,
          completedBy: null,
          reaction: '',
          subtasks: (t.subtasks || []).map(s => ({ ...s, id: uid('s'), done: false })),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        }, this.user);
        this.saveTask(nextTask, `פתח/ה מופע חוזר (${RECURRENCE_LABELS[t.recurrence]})`);
        const acts = [{
          label: '↩️ בטל',
          onClick: () => {
            delete this.tasksMap[nextTask.id];
            this.cloud.atomicWrite('tasks', nextTask.id, null);
            const cur = this.tasksMap[id];
            if (cur) this.saveTask({ ...cur, done: false, completedBy: null, completedAt: null }, 'פתח/ה מחדש');
          }
        }];
        if (t.estimatedBudget > 0 || ['shopping', 'wedding', 'trip', 'bills'].includes(t.category)) {
          acts.unshift({
            label: '💸 הוצאה?',
            onClick: () => { this.quickMode = 'expense'; this.quickExpenseDraft = this.freshExpenseDraft({ title: t.title, amountStr: t.estimatedBudget > 0 ? String(t.estimatedBudget) : '', category: t.category, linkedTaskId: t.id }); this.sheet = 'quick-add'; this.renderSheet(); }
          });
        }
        this.toast(`🔁 "${t.title}" בוצע • הבא: ${formatShortHebDate(nextDate)}`, 'emerald', acts, 7500);
        return;
      }

      if (forceUndoToast) {
        this.toast(`✅ "${t.title}" סומן כבוצע`, 'emerald', {
          label: '↩️ בטל',
          onClick: () => { const cur = this.tasksMap[id]; if (cur) this.saveTask({ ...cur, done: false, completedBy: null, completedAt: null }, 'פתח/ה מחדש'); }
        });
      } else if (t.estimatedBudget > 0 || ['shopping', 'wedding', 'trip', 'bills'].includes(t.category)) {
        this.toast(`כל הכבוד! "${t.title}" בוצע ✅`, 'emerald', {
          label: '💸 רשום הוצאה?',
          onClick: () => { this.quickMode = 'expense'; this.quickExpenseDraft = this.freshExpenseDraft({ title: t.title, amountStr: t.estimatedBudget > 0 ? String(t.estimatedBudget) : '', category: t.category, linkedTaskId: t.id }); this.sheet = 'quick-add'; this.renderSheet(); }
        });
      }
    } else FeedbackEngine.play('pop', this.settings.soundEnabled);
  }

  snoozeTaskToTomorrow(id) {
    const t = this.tasksMap[id]; if (!t || t.done) return;
    this.saveTask({ ...t, dueDate: todayISO(1) }, 'דחה/תה למחר');
    FeedbackEngine.play('pop', this.settings.soundEnabled); this.toast(`"${t.title}" נדחה למחר ⏰`, 'amber');
  }

  mergeExternalJSON(rawStr) {
    try {
      const m = String(rawStr || '').match(/```(?:json)?\s*([\s\S]*?)```/i);
      const parsed = JSON.parse(m ? m[1] : rawStr);
      const tasks = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.tasks) ? parsed.tasks : []);
      const exps = Array.isArray(parsed.expenses) ? parsed.expenses : [];
      const shops = Array.isArray(parsed.shopping) ? parsed.shopping : [];
      const shopStats = Array.isArray(parsed.shop_stats) ? parsed.shop_stats : (parsed.shop_stats && typeof parsed.shop_stats === 'object' ? Object.values(parsed.shop_stats) : []);
      const trips = Array.isArray(parsed.trips) ? parsed.trips : [];
      const tripExps = Array.isArray(parsed.trip_expenses) ? parsed.trip_expenses : [];
      const events = Array.isArray(parsed.events) ? parsed.events : [];
      let added = 0;

      for (const rt of tasks) { const nt = normTaskWithMeta(rt, this.user); this.tasksMap[nt.id] = nt; this.cloud.atomicWrite('tasks', nt.id, nt); added++; }
      for (const re of exps) { const ne = normExpense(re); this.expensesMap[ne.id] = ne; this.cloud.atomicWrite('expenses', ne.id, ne); added++; }
      for (const rs of shops) { const ns = normShoppingItem(rs, this.user); this.shoppingMap[ns.id] = ns; this.cloud.atomicWrite('shopping', ns.id, ns); added++; }
      for (const rst of shopStats) { const nst = normShopStat(rst); this.shopStatsMap[nst.id] = nst; this.cloud.atomicWrite('shop_stats', nst.id, nst); }
      for (const rtr of trips) { const ntr = normTrip(rtr, this.user); this.tripsMap[ntr.id] = ntr; this.cloud.atomicWrite('trips', ntr.id, ntr); added++; }
      for (const rte of tripExps) { const nte = normTripExpense(rte, this.user); this.tripExpensesMap[nte.id] = nte; this.cloud.atomicWrite('trip_expenses', nte.id, nte); added++; }
      for (const rev of events) { const nev = normCalendarEvent(rev, this.user); this.eventsMap[nev.id] = nev; this.cloud.atomicWrite('events', nev.id, nev); added++; }
      if (parsed.work_schedule && typeof parsed.work_schedule === 'object') {
        if (parsed.work_schedule.ronen) this.saveWorkSchedule('ronen', parsed.work_schedule.ronen);
        if (parsed.work_schedule.adi) this.saveWorkSchedule('adi', parsed.work_schedule.adi);
      }

      this.saveLocalImmediate(); this.sheet = null; this.renderAll();
      this.toast(`מוזגו ${added} רשומות בהצלחה! 🔀`, 'emerald');
    } catch { this.toast('שגיאה בקריאת JSON — ודא שהקובץ תקין', 'rose'); }
  }

  copyText(str) {
    if (!str) return;
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(str).then(() => this.toast('הועתק ללוח! 📋', 'emerald')).catch(() => this.fallbackCopy(str));
    else this.fallbackCopy(str);
  }

  fallbackCopy(str) {
    const ta = document.createElement('textarea');
    ta.value = str;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      this.toast('הועתק ללוח! 📋', 'emerald');
    } catch {
      this.toast('לא ניתן להעתיק אוטומטית', 'amber');
    }
    ta.remove();
  }
}

Object.assign(PulseDuoApp.prototype, viewsMethods);

// 5-Layer iOS Safari Peek Pop-up Wrapper (prevents text selection & tap-through while finger is down)
const _origOpenPeek = PulseDuoApp.prototype.openPeek;
PulseDuoApp.prototype.openPeek = function (key, opts = {}) {
  try { window.getSelection()?.removeAllRanges(); } catch {}
  const res = _origOpenPeek.call(this, key, opts);
  if (this.peekActive && !opts.silentVibrate) {
    if (this._peekPointerDown) {
      document.documentElement.classList.add('is-peeking-hold');
      document.getElementById('peek-backdrop')?.classList.add('is-finger-down');
    }
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => { try { window.getSelection()?.removeAllRanges(); } catch {} });
    }
  }
  return res;
};

const _origClosePeek = PulseDuoApp.prototype.closePeek;
PulseDuoApp.prototype.closePeek = function (opts = {}) {
  document.documentElement.classList.remove('is-peeking-hold');
  this._peekPointerDown = false;
  if (opts && opts.keepScrollLock) {
    if (!this.peekActive) return;
    this.peekActive = false;
    this.peekKey = null;
    this.peekOpenedAt = 0;
    const root = document.getElementById('peek-root');
    if (root) root.innerHTML = '';
    return;
  }
  return _origClosePeek.call(this);
};

// Clean 2-Tab Settings Sheet (v6.4.0): ⚙️ כללי (User) vs 🛠️ מתקדם (Developer / Infrastructure)
PulseDuoApp.prototype.buildToolsSheet = function () {
  const isAdv = this.toolsTab === 'advanced';
  const perm = ('Notification' in window) ? Notification.permission : 'unsupported';
  const permTxt = perm === 'granted' ? '✅ פעיל' : perm === 'denied' ? '🚫 חסום' : perm === 'default' ? '⏳ לא הופעל' : 'לא נתמך';
  const v = this.visuals;
  const provName = AI_PROVIDERS[this.aiProvider]?.name || 'Groq';
  const cloudTxt = this.cloudStatus === 'online' ? '🟢 מחובר' : this.cloudStatus === 'auth_error' ? '🔴 הרשאה פגה' : this.cloudUrl ? '🟡 מתחבר' : '⚪ לא מחובר';

  const tileDefs = [
    { key: 'tasks', label: '⚡ משימות הבית', desc: 'אריח משימות + דדליינים וכפתור +' },
    { key: 'shopping', label: '🛒 רשימת קניות', desc: 'רשימה שטוחה מהירה + מצב סופר' },
    { key: 'wallet', label: '💸 התחשבנות בית', desc: 'מאזן החזרים חי וכפתור + הוצאה' },
    { key: 'radar', label: '🔔 דדליינים קרובים', desc: 'אריח התמקדות ל-3 הימים הקרובים' },
    { key: 'calendar', label: '🗓️ לוח שנה שבועי (פתוח בבית)', desc: 'לוח שבועי מצומצם + פסי שעות עבודה בתחתית הבית' },
    { key: 'wa', label: '📲 וואטסאפ מהיר', desc: 'קיצור לייבוא ושליחת עדכון' },
    { key: 'travel', label: '✈️ התחשבנות חו״ל', desc: 'אריח טיולים (מוצג אוטומטית כשיש טיול פעיל)' }
  ];

  const generalBody = `
    <div class="tool-grid">
      <button type="button" data-act="open-sheet" data-sheet="trip-create" class="tool-tile" style="background:rgba(2,132,199,0.11);border-color:#0284c7">
        <span style="font-size:20px">✈️</span><strong style="font-size:13px;color:#0284c7">פתח טיול חדש</strong><span style="font-size:11px;color:var(--text-2)">ארנק חו״ל + מט״ח ומזומן</span>
      </button>
      <button type="button" data-act="tab-from-sheet" data-tab="travel" class="tool-tile">
        <span style="font-size:20px">🗺️</span><strong style="font-size:13px">טיולים וארכיון (${this.tripsList.length})</strong><span style="font-size:11px;color:var(--text-2)">טיול פעיל והיסטוריה</span>
      </button>
      <button type="button" data-act="open-work-schedule" class="tool-tile" style="background:var(--purple-soft);border-color:var(--purple)">
        <span style="font-size:20px">🕒</span><strong style="font-size:13px;color:var(--purple)">משמרות ופסי LED</strong><span style="font-size:11px;color:var(--text-2)">שעות עבודה ופיצול משמרות</span>
      </button>
      <button type="button" data-act="open-fx-converter" class="tool-tile" style="background:var(--emerald-soft);border-color:var(--emerald)">
        <span style="font-size:20px">💱</span><strong style="font-size:13px;color:var(--emerald)">ממיר מט״ח מהיר</strong><span style="font-size:11px;color:var(--text-2)">שער יומי נקי + טיפ</span>
      </button>
      <button type="button" data-act="open-sheet" data-sheet="wa-share" class="tool-tile">
        <span style="font-size:20px">📲</span><strong style="font-size:13px">שלח עדכון בוואטסאפ</strong><span style="font-size:11px;color:var(--text-2)">משימות, קניות, מאזן וטיול</span>
      </button>
      <button type="button" data-act="run-ai-brief" class="tool-tile" style="background:rgba(124,58,237,0.09);border-color:rgba(124,58,237,0.34)">
        <span style="font-size:20px">🧠</span><strong style="font-size:13px;color:#7c3aed">ניתוח ותדריך שבועי</strong><span style="font-size:11px;color:var(--text-2)">עדיפויות, לוח והוצאות</span>
      </button>
    </div>

    <div class="grid-2">
      <button type="button" data-act="toggle-theme" class="btn-soft">${this.resolveActiveVisuals().isDark ? '☀️ מצב בהיר' : '🌙 מצב כהה'}</button>
      <button type="button" data-act="toggle-sound" class="btn-soft">${this.settings.soundEnabled ? '🔊 צלילים: פועל' : '🔇 צלילים: מושתק'}</button>
    </div>

    <details class="acc-box">
      <summary>🎨 עיצוב, רקעים מרגיעים ולוח שנה כהה</summary>
      <div class="acc-body">
        <div class="bg-swatch-grid">
          ${BG_THEMES.map(bt => `
            <button type="button" data-act="set-bg-theme" data-val="${bt.id}" class="bg-swatch-btn ${!v.autoDayNight && v.bg === bt.id ? 'active' : ''}">
              <span class="bg-swatch-dot" style="background:${bt.swatch}">${bt.icon}</span>
              <span>${bt.label}</span>
            </button>
          `).join('')}
        </div>
        <button type="button" data-act="toggle-vis-auto" class="switch-row">
          <div style="text-align:right">
            <div style="font-size:12px;font-weight:800">🌗 מעבר אוטומטי יום / לילה</div>
            <div style="font-size:10px;color:var(--text-2)">זריחה בבוקר ← רקע יום ← שקיעה בערב ← לילה כהה</div>
          </div>
          <span class="toggle-pill ${v.autoDayNight ? 'on' : ''}"></span>
        </button>
        <button type="button" data-act="toggle-vis-anim" class="switch-row">
          <div style="text-align:right">
            <div style="font-size:12px;font-weight:800">✨ הנפשת רקע קלה מאוד</div>
            <div style="font-size:10px;color:var(--text-2)">תנועת אור עדינה ב-GPU בלבד (כבה לחיסכון מקסימלי)</div>
          </div>
          <span class="toggle-pill ${v.animateBg ? 'on' : ''}"></span>
        </button>
        <button type="button" data-act="toggle-vis-dark-cal" class="switch-row">
          <div style="text-align:right">
            <div style="font-size:12px;font-weight:800">🗓️ לוח שנה על רקע כהה גם במצב בהיר</div>
            <div style="font-size:10px;color:var(--text-2)">מדגיש בצורה חדה את פסי ה-LED והאירועים גם ביום</div>
          </div>
          <span class="toggle-pill ${v.darkCalendar ? 'on' : ''}"></span>
        </button>
      </div>
    </details>

    <details class="acc-box">
      <summary>🎛️ התאמת מסך הבית ומסך פתיחה</summary>
      <div class="acc-body">
        <div>
          <span class="lbl">באיזה מסך האפליקציה נפתחת (כשאין טיול פעיל)?</span>
          <div class="seg-bar grid-cols-4">
            <button type="button" data-act="set-start-tab" data-val="hub" class="${this.startTab === 'hub' ? 'active-indigo' : ''}">🏠 בית</button>
            <button type="button" data-act="set-start-tab" data-val="home" class="${this.startTab === 'home' ? 'active-indigo' : ''}">⚡ משימות</button>
            <button type="button" data-act="set-start-tab" data-val="shopping" class="${this.startTab === 'shopping' ? 'active-indigo' : ''}">🛒 קניות</button>
            <button type="button" data-act="set-start-tab" data-val="calendar" class="${this.startTab === 'calendar' ? 'active-indigo' : ''}">🗓️ לוח</button>
          </div>
        </div>
        <div class="stack-sm">
          ${tileDefs.map(td => `
            <button type="button" data-act="toggle-hub-tile" data-key="${td.key}" class="switch-row">
              <div style="text-align:right"><div style="font-size:12px;font-weight:800">${td.label}</div><div style="font-size:10px;color:var(--text-2)">${td.desc}</div></div>
              <span class="toggle-pill ${this.hubTiles[td.key] !== false ? 'on' : ''}"></span>
            </button>
          `).join('')}
        </div>
      </div>
    </details>

    <details class="acc-box">
      <summary>🔔 התראות, יומן <bdi dir="ltr" class="ltr-tok">(.ics)</bdi> והתקנה (${permTxt})</summary>
      <div class="acc-body">
        <div class="grid-2">
          <button type="button" data-act="req-notif-perm" class="btn-primary" style="font-size:12px;padding:8px">🔔 הפעל בדפדפן</button>
          <button type="button" data-act="ics-all" class="btn-soft" style="background:var(--bg-card)">📅 ייצא ליומן <bdi dir="ltr" class="ltr-tok">(.ics)</bdi></button>
        </div>
        <button type="button" data-act="open-sheet" data-sheet="install" class="btn-soft" style="background:var(--indigo-soft);border-color:var(--indigo);color:var(--indigo);width:100%">📱 התקנה למסך הבית (קישור קבוע לרונן ולעדי)</button>
      </div>
    </details>
  `;

  const advancedBody = `
    <div class="dev-status-strip">
      <span>⚡ <bdi dir="ltr" class="ltr-tok">v${APP_VERSION}</bdi></span>
      <span>•</span>
      <span>ענן: ${cloudTxt}${this.cloudSecret ? ' 🔐' : ''}</span>
      <span>•</span>
      <span>תור: ${this.cloud?.queue?.length || 0}</span>
      <span>•</span>
      <span>AI: ${this.hasAnyAIKey ? `✅ ${provName}` : '⚪ כבוי'}</span>
    </div>

    <div class="tool-grid">
      <button type="button" data-act="open-sheet" data-sheet="cloud" class="tool-tile" style="background:var(--indigo-soft);border-color:var(--indigo)">
        <span style="font-size:20px">☁️</span><strong style="font-size:13px;color:var(--indigo)">ענן <bdi dir="ltr" class="ltr-tok">Firebase</bdi></strong><span style="font-size:11px;color:var(--text-2)">כתובת DB, סנכרון ו-Rules</span>
      </button>
      <button type="button" data-act="open-sheet" data-sheet="gemini-ai" class="tool-tile" style="background:linear-gradient(135deg,rgba(79,70,229,0.12),rgba(147,51,234,0.12));border-color:rgba(99,102,241,0.45)">
        <span style="font-size:20px">✨</span><strong style="font-size:13px;color:var(--indigo)">מוח AI ומפתחות</strong><span style="font-size:11px;color:var(--text-2)">${this.hasAnyAIKey ? `✅ ${provName} פעיל` : 'Groq / Gemini / OpenRouter'}</span>
      </button>
      <button type="button" data-act="open-sheet" data-sheet="shortcuts" class="tool-tile" style="background:var(--emerald-soft);border-color:var(--emerald)">
        <span style="font-size:20px">⚡</span><strong style="font-size:13px;color:var(--emerald)">קיצורי דרך ו-NFC</strong><span style="font-size:11px;color:var(--text-2)">Apple Pay, סירי, API ומקרר</span>
      </button>
      <button type="button" data-act="open-sheet" data-sheet="wa-import" class="tool-tile">
        <span style="font-size:20px">📥</span><strong style="font-size:13px">ייבוא מ-<bdi dir="ltr" class="ltr-tok">WhatsApp</bdi></strong><span style="font-size:11px;color:var(--text-2)">פירוק הודעות וטקסט חופשי</span>
      </button>
    </div>

    <div class="grid-2">
      <button type="button" data-act="force-sync" class="btn-soft">🔄 סנכרן ענן עכשיו</button>
      <button type="button" data-act="open-sheet" data-sheet="gemini" class="btn-soft">✨ גשר <bdi dir="ltr" class="ltr-tok">JSON / Gemini</bdi></button>
    </div>

    <details class="acc-box">
      <summary>📱 התראות <bdi dir="ltr" class="ltr-tok">Push (ntfy.sh)</bdi></summary>
      <div class="acc-body">
        <span style="font-size:11px;font-weight:700;color:var(--text-2)">שם ערוץ סודי לקבלת Push חי בין הטלפונים</span>
        <div style="display:flex;gap:6px">
          <input type="text" id="hub-ntfy-topic" value="${esc(this.settings.ntfyTopic)}" placeholder="שם ערוץ סודי ב-ntfy" class="field field-sm mono" style="flex:1" />
          <button type="button" data-act="save-ntfy" class="btn-dark" style="padding:7px 11px;font-size:12px">שמור</button>
          <button type="button" data-act="test-ntfy" class="btn-soft" style="background:var(--bg-card)">בדוק</button>
        </div>
      </div>
    </details>

    <details class="acc-box">
      <summary>💾 גיבוי, שחזור <bdi dir="ltr" class="ltr-tok">JSON</bdi> ויומן פעילות (${this.auditList.length})</summary>
      <div class="acc-body">
        <div class="grid-2">
          <button type="button" data-act="export-json" class="btn-dark" style="padding:9px;font-size:12px">⬇️ הורד גיבוי <bdi dir="ltr" class="ltr-tok">JSON</bdi></button>
          <label class="btn-soft" style="cursor:pointer;background:var(--bg-card);width:100%">⬆️ שחזר מגיבוי<input type="file" id="import-json-file" accept=".json" class="hidden" /></label>
        </div>
        <div style="border-top:1px solid var(--border);padding-top:8px">
          <button type="button" data-act="toggle-tools-audit" style="font-size:12px;font-weight:800;color:var(--text-2);display:flex;align-items:center;gap:6px">
            <span>${this.showToolsAudit ? '▾' : '◂'}</span><span>🕒 יומן פעילות אחרונה (${this.auditList.length})</span>
          </button>
          <div id="tools-audit-list" class="${this.showToolsAudit ? '' : 'hidden'}" style="margin-top:8px;max-height:170px;overflow-y:auto;border:1px solid var(--border);border-radius:12px;background:var(--bg-card)">
            ${this.auditList.map(a => `<div style="padding:7px 10px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;gap:8px;font-size:11px"><div class="truncate">${a.actorAvatar || '⚡'} <strong>${esc(a.actorName || '')}</strong> ${esc(a.action || '')} ${a.detail || a.taskTitle ? `<strong style="color:var(--indigo)">"${esc(a.detail || a.taskTitle)}"</strong>` : ''}</div><span class="mono" style="color:var(--text-3);flex-shrink:0">${esc(a.time || '')}</span></div>`).join('') || '<div style="padding:14px;text-align:center;font-size:11px;color:var(--text-3)">אין פעילות עדיין</div>'}
          </div>
        </div>
      </div>
    </details>

    <details class="acc-box">
      <summary>🔧 תחזוקה, מהירות ומטמון (<bdi dir="ltr" class="ltr-tok">SW Cache</bdi>)</summary>
      <div class="acc-body">
        <div style="font-size:11px;color:var(--text-2);line-height:1.45">
          האפליקציה עולה מיידית מהמטמון המקומי ומתעדכנת ברקע. ניקוי המטמון כאן מאלץ הורדה טרייה מ-GitHub <strong>בלי למחוק נתונים או מפתחות</strong>.
        </div>
        <div class="grid-2">
          <button type="button" data-act="check-app-update" class="btn-primary" style="font-size:12px;padding:9px">🔄 בדוק עדכון</button>
          <button type="button" data-act="hard-reset-cache" class="btn-soft" style="background:var(--rose-soft);color:var(--rose);border-color:rgba(225,29,72,0.3);font-size:12px;padding:9px">🧹 נקה מטמון ורענן</button>
        </div>
      </div>
    </details>
  `;

  return `
    <div class="sheet-head">
      <strong style="font-size:16px">${isAdv ? '🛠️ הגדרות מתקדמות (מתכנת)' : '⚙️ הגדרות וכלים'}</strong>
      <button type="button" data-act="close-sheet" class="close-btn">✕</button>
    </div>

    <div class="seg-bar grid-cols-2">
      <button type="button" data-act="tools-tab" data-val="general" class="${!isAdv ? 'active-indigo' : ''}">⚙️ כללי</button>
      <button type="button" data-act="tools-tab" data-val="advanced" class="${isAdv ? 'active-indigo' : ''}">🛠️ מתקדם (מתכנת)</button>
    </div>

    ${isAdv ? advancedBody : generalBody}

    <div style="text-align:center;font-size:10px;color:var(--text-3)" class="mono">Pulse Duo v${APP_VERSION}</div>
  `;
};

// Lazy-Aware renderSheet: 0ms when closed, instant when sheets.js is preloaded, smooth loader if tapped immediately
PulseDuoApp.prototype.renderSheet = function (...args) {
  const root = document.getElementById('sheet-root');
  if (!this.sheet) {
    if (root) root.innerHTML = '';
    this.syncBodyScrollLock();
    return;
  }
  // Self-contained sheets (Tools, Free Slots, Day Shift Override) work instantly even before sheets.js loads!
  if (this.sheet === 'tools' && !this._sheetsLoaded) {
    if (root) root.innerHTML = `<div id="sheet-backdrop" class="sheet-backdrop"><div class="sheet-panel">${this.buildToolsSheet()}</div></div>`;
    this.syncBodyScrollLock();
    this.ensureSheetsLoaded().catch(() => {});
    return;
  }
  if (this.sheet === 'cal-free-slots') {
    if (root) root.innerHTML = `<div id="sheet-backdrop" class="sheet-backdrop"><div class="sheet-panel">${this.buildFreeSlotsSheet()}</div></div>`;
    this.syncBodyScrollLock();
    return;
  }
  if (this.sheet === 'day-shift-override' && this.dayShiftOverrideDraft) {
    if (root) root.innerHTML = `<div id="sheet-backdrop" class="sheet-backdrop"><div class="sheet-panel">${this.buildDayShiftOverrideSheet()}</div></div>`;
    this.syncBodyScrollLock();
    return;
  }
  if (!this._sheetsLoaded || !this._origRenderSheet) {
    const requested = this.sheet;
    if (root) {
      root.innerHTML = `<div id="sheet-backdrop" class="sheet-backdrop"><div class="sheet-panel"><div class="sheet-head"><strong style="font-size:15px">⏳ טוען חלונית...</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div><div style="padding:26px 0;text-align:center;font-size:13px;color:var(--text-2)">מכין את הממשק...</div></div></div>`;
    }
    this.syncBodyScrollLock();
    this.ensureSheetsLoaded().then(() => {
      if (this.sheet === requested) this.renderSheet(...args);
    }).catch(() => {
      if (this.sheet === requested) {
        this.sheet = null;
        this.renderSheet();
        this.toast('אין חיבור לטעינת החלונית — נסה שוב', 'amber');
      }
    });
    return;
  }
  const out = this._origRenderSheet.apply(this, args);
  if (this._peekPointerDown) document.getElementById('sheet-backdrop')?.classList.add('is-finger-down');
  return out;
};


// =========================================================================
// 10. שדרוגי v6.4.0 — הקשחת CloudSync, לוח שנה חכם, משמרות חריגות,
//     משימות חוזרות, חיפוש ודפדוף חודשים בארנק, קניות +/-, ייצוא CSV ואבטחת ענן
// =========================================================================

// --- 10.1 CloudSyncEngine Hardening (Fixes 1.1, 1.2, 3.1, 3.7) ---
Object.defineProperty(CloudSyncEngine.prototype, 'base', {
  configurable: true,
  get() {
    if (!this.app.cloudUrl) return '';
    const sec = sanitizeCloudSecret(this.app.cloudSecret || '');
    return sec ? `${this.app.cloudUrl}/ronen_adi_v4_${sec}` : `${this.app.cloudUrl}/ronen_adi_v4`;
  }
});

CloudSyncEngine.prototype.enqueueWrite = function (col, id, data) {
  const idx = this.queue.findIndex(it => it.col === col && it.id === id);
  if (idx !== -1) this.queue[idx] = { col, id, data };
  else this.queue.push({ col, id, data });
  if (this.queue.length > 200) this.queue = this.queue.slice(-200);
  this.saveQueue();
  this.app.syncCloudQueueBadge();
};

CloudSyncEngine.prototype.atomicWrite = async function (col, id, data) {
  if (!this.base) return false;
  this.markLocalWrite(col, id, data === null ? 'DEL' : (data.updatedAt || data.ts || ''));
  try {
    const res = await fetch(`${this.base}/${col}/${encodeURIComponent(id)}.json`, {
      method: data === null ? 'DELETE' : 'PUT',
      headers: data === null ? {} : { 'Content-Type': 'application/json' },
      body: data === null ? undefined : JSON.stringify(data)
    });
    if (this.isAuthStatus(res.status)) {
      this.enqueueWrite(col, id, data);
      this.handleAuthFailure();
      return false;
    }
    if (!res.ok) throw new Error(res.status);
    this.lastActivityTs = Date.now();
    this.app.setCloudStatus('online');
    return true;
  } catch {
    this.enqueueWrite(col, id, data);
    this.app.setCloudStatus('error');
    return false;
  }
};

CloudSyncEngine.prototype.flushQueue = async function () {
  if (this._flushingQueue || !this.base || !this.queue.length || this.app.cloudStatus === 'auth_error') return 0;
  this._flushingQueue = true;
  let flushed = 0;
  try {
    const list = [...this.queue];
    this.queue = [];
    this.saveQueue();
    this.app.syncCloudQueueBadge();
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      const ok = await this.atomicWrite(it.col, it.id, it.data);
      if (ok) flushed++;
      if (this.app.cloudStatus === 'auth_error') {
        for (let j = i + 1; j < list.length; j++) this.enqueueWrite(list[j].col, list[j].id, list[j].data);
        break;
      }
    }
  } finally {
    this._flushingQueue = false;
    this.app.syncCloudQueueBadge();
  }
  return flushed;
};

CloudSyncEngine.prototype.openEventStream = function () {
  if (!window.EventSource || !this.base) return;
  try {
    this.es = new EventSource(`${this.base}.json`);
    this.lastActivityTs = Date.now();
    const onEv = (isPatch) => (ev) => {
      try {
        this.lastActivityTs = Date.now();
        const msg = JSON.parse(ev.data);
        if (msg && typeof msg.path === 'string') {
          this.app.applyCloudStreamDelta(msg.path, msg.data, isPatch);
          this.app.setCloudStatus('online');
        }
      } catch {}
    };
    this.es.addEventListener('put', onEv(false));
    this.es.addEventListener('patch', onEv(true));
    this.es.onerror = () => {
      this.disconnect();
      if (this.app.cloudStatus === 'auth_error') return;
      this.app.setCloudStatus('error');
      this.scheduleReconnect();
    };
  } catch {
    this.scheduleReconnect();
  }
};

CloudSyncEngine.prototype.connect = async function (opts = {}) {
  const force = Boolean(opts && opts.force);
  if (!this.base) {
    this.disconnect();
    this.app.setCloudStatus('offline');
    return;
  }
  // Keep healthy SSE stream alive on short background switches (e.g. WhatsApp return)
  if (!force && this.es && this.es.readyState === 1 && !this.queue.length && this.app.cloudStatus === 'online' && (Date.now() - (this.lastActivityTs || 0) < 90000)) {
    return;
  }
  if (this._isConnecting) return;
  this._isConnecting = true;
  this.disconnect();
  this.app.setCloudStatus('connecting');
  try {
    // STEP 1: Flush offline writes BEFORE downloading root snapshot (prevents offline data loss!)
    let flushedCount = 0;
    if (this.queue.length) {
      flushedCount = await this.flushQueue();
      if (this.app.cloudStatus === 'auth_error') return;
    }

    // STEP 2: Fetch cloud root
    const res = await fetch(`${this.base}.json`);
    if (this.isAuthStatus(res.status)) { this.handleAuthFailure(); return; }
    if (!res.ok) throw new Error(res.status);
    let data = await res.json();

    if (!data || (!data.tasks && !data.expenses && !data.shopping && !data.trips && !data.events)) {
      const mig = !this.app.cloudSecret ? await this.tryMigrateFromV3() : null;
      if (mig) data = mig;
      else if (Object.keys(this.app.tasksMap).length || Object.keys(this.app.expensesMap).length || Object.keys(this.app.shoppingMap).length || Object.keys(this.app.tripsMap).length || Object.keys(this.app.eventsMap).length) {
        const seed = {
          tasks: this.app.tasksMap, expenses: this.app.expensesMap, shopping: this.app.shoppingMap,
          shop_stats: this.app.shopStatsMap, trips: this.app.tripsMap, trip_expenses: this.app.tripExpensesMap,
          events: this.app.eventsMap, work_schedule: this.app.workSchedules, audit: this.app.auditMap
        };
        const putRes = await fetch(`${this.base}.json`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(seed) });
        if (this.isAuthStatus(putRes.status)) { this.handleAuthFailure(); return; }
        data = seed;
      }
    }

    // STEP 3: Overlay any still-queued local edits on top of downloaded snapshot before hydrating UI
    if (data && this.queue.length) {
      for (const it of this.queue) {
        if (!data[it.col] || typeof data[it.col] !== 'object') data[it.col] = {};
        if (it.data === null) delete data[it.col][it.id];
        else data[it.col][it.id] = it.data;
      }
    }

    if (data) this.app.hydrateFromCloudRoot(data);
    this.lastActivityTs = Date.now();
    this.app.cloudAuthAlerted = false;
    this.app.setCloudStatus('online');
    this.openEventStream();
    if (flushedCount > 0) {
      this.app.toast(`☁️ ${flushedCount} שינויים מאופליין סונכרנו לענן`, 'emerald');
    }
  } catch {
    this.app.setCloudStatus('error');
    this.scheduleReconnect();
  } finally {
    this._isConnecting = false;
  }
};

// --- 10.2 CalendarEngine Enhancements (Per-Day Overrides, Multi-Day Conflicts, Free-Slot Finder) ---
CalendarEngine.getEffectiveDayShifts = function (schedule, dow, dateIso = '') {
  if (!schedule || !schedule.enabled) return [];
  if (dateIso && schedule.overrides && Object.prototype.hasOwnProperty.call(schedule.overrides, dateIso)) {
    return Array.isArray(schedule.overrides[dateIso]) ? schedule.overrides[dateIso] : [];
  }
  return Array.isArray(schedule.days?.[dow]) ? schedule.days[dow] : [];
};

CalendarEngine.findConflicts = function (candidate, allEvents = [], workSchedules = {}) {
  if (!candidate || !candidate.date) return { eventConflicts: [], shiftConflicts: [] };
  const candEnd = candidate.endDate && candidate.endDate >= candidate.date ? candidate.endDate : candidate.date;
  const cStartMin = candidate.allDay ? 0 : (timeToMin(candidate.startTime) ?? 0);
  const rawCEnd = candidate.allDay ? 1440 : (timeToMin(candidate.endTime) ?? (cStartMin + 60));
  const isPastMidnight = !candidate.allDay && rawCEnd <= cStartMin;
  const cEndMin = candidate.allDay ? 1440 : (isPastMidnight ? 1440 : Math.max(cStartMin + 30, rawCEnd));

  const eventConflicts = [];
  for (const ev of (allEvents || [])) {
    if (!ev || ev.id === candidate.id) continue;
    const evEnd = ev.endDate && ev.endDate >= ev.date ? ev.endDate : ev.date;
    if (ev.date > candEnd || evEnd < candidate.date) continue;
    if (!this.participantsOverlap(candidate.who, ev.who)) continue;
    if (candidate.allDay || ev.allDay) { eventConflicts.push(ev); continue; }
    const eStart = timeToMin(ev.startTime);
    if (eStart === null) continue;
    const rawEEnd = timeToMin(ev.endTime) ?? (eStart + 60);
    const eEnd = rawEEnd <= eStart ? 1440 : Math.max(eStart + 30, rawEEnd);
    if (cStartMin < eEnd && eStart < cEndMin) eventConflicts.push(ev);
  }

  // Check shift conflicts across ALL days in candidate range (up to 14 days) + respect per-day overrides
  const shiftConflicts = [];
  if (!candidate.allDay && timeToMin(candidate.startTime) !== null) {
    const partners = candidate.who === 'both' ? ['ronen', 'adi'] : [candidate.who];
    let curIso = candidate.date;
    for (let step = 0; step < 14 && curIso <= candEnd; step++) {
      const dObj = parseLocalDate(curIso);
      if (!dObj) break;
      const dow = dObj.getDay();
      const dayStartM = (step === 0) ? cStartMin : 0;
      const dayEndM = (curIso === candEnd && !isPastMidnight) ? cEndMin : (isPastMidnight && curIso === candEnd ? rawCEnd : 1440);
      for (const p of partners) {
        const ws = workSchedules?.[p];
        if (!ws || !ws.enabled) continue;
        for (const b of this.getEffectiveDayShifts(ws, dow, curIso)) {
          const bs = timeToMin(b.start), be = timeToMin(b.end);
          if (bs !== null && be !== null && dayStartM < be && bs < dayEndM) {
            shiftConflicts.push({ partner: p, date: curIso, start: b.start, end: b.end });
          }
        }
      }
      if (curIso === candEnd) break;
      curIso = addDaysISO(curIso, 1);
    }
  }
  return { eventConflicts, shiftConflicts };
};

CalendarEngine.findCoupleFreeSlots = function (eventsList = [], workSchedules = {}, tripsList = [], opts = {}) {
  const daysCount = opts.daysCount || 7;
  const minDur = opts.minDurationMin || 60;
  const eveningsOnly = Boolean(opts.eveningsOnly);
  const now = new Date();
  const today = todayISO(0);
  const nowCeil30 = Math.ceil((now.getHours() * 60 + now.getMinutes()) / 30) * 30;
  const out = [];

  for (let i = 0; i < daysCount; i++) {
    const iso = addDaysISO(today, i);
    const dObj = parseLocalDate(iso);
    if (!dObj) continue;
    const dow = dObj.getDay();
    const isWeekend = (dow === 5 || dow === 6);
    const winStart = i === 0 ? Math.max(420, nowCeil30) : 420; // 07:00
    const winEnd = 1380; // 23:00
    if (winStart >= winEnd - minDur) continue;

    // Skip days with an active/planned trip
    const dayTrips = this.tripsOnDate(tripsList, iso);
    if (dayTrips.length) continue;

    const busy = [];
    for (const p of ['ronen', 'adi']) {
      for (const b of this.getEffectiveDayShifts(workSchedules?.[p], dow, iso)) {
        const s = timeToMin(b.start), e = timeToMin(b.end);
        if (s !== null && e !== null && e > s) busy.push([s, e]);
      }
    }
    let allDayBlocked = false;
    for (const ev of (eventsList || [])) {
      if (!this.occursOnDate(ev, iso)) continue;
      if (ev.allDay || !ev.startTime) { allDayBlocked = true; break; }
      const s = timeToMin(ev.startTime), rawE = timeToMin(ev.endTime) ?? (s + 60);
      if (s !== null) {
        if (ev.date === iso) busy.push([s, rawE <= s ? 1440 : Math.max(s + 30, rawE)]);
        else if (ev.endDate === iso && rawE <= s) busy.push([0, rawE]);
        else { allDayBlocked = true; break; }
      }
    }
    if (allDayBlocked) continue;

    // Merge busy intervals
    busy.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const [s, e] of busy) {
      const cs = Math.max(winStart, s), ce = Math.min(winEnd, e);
      if (ce <= cs) continue;
      if (!merged.length || cs > merged[merged.length - 1][1]) merged.push([cs, ce]);
      else merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], ce);
    }

    // Compute complement free intervals
    const slots = [];
    let cursor = winStart;
    for (const [bs, be] of merged) {
      if (bs - cursor >= minDur) slots.push([cursor, bs]);
      cursor = Math.max(cursor, be);
    }
    if (winEnd - cursor >= minDur) slots.push([cursor, winEnd]);

    const filteredSlots = slots
      .map(([s, e]) => {
        const effS = eveningsOnly && !isWeekend ? Math.max(s, 1020) : s; // >= 17:00 on weekdays if eveningsOnly
        return [effS, e];
      })
      .filter(([s, e]) => (e - s) >= minDur)
      .map(([s, e]) => ({
        date: iso,
        startMin: s,
        endMin: e,
        durationMin: e - s,
        startStr: minToTime(s),
        endStr: minToTime(e),
        suggestedEndStr: minToTime(Math.min(e, s + 120)),
        isPrime: isWeekend || s >= 1020 || e >= 1140
      }));

    if (filteredSlots.length) {
      out.push({
        iso,
        dow,
        isWeekend,
        label: `יום ${HEB_DOW_FULL[dow]} ${dObj.getDate()}/${dObj.getMonth() + 1}${i === 0 ? ' (היום)' : i === 1 ? ' (מחר)' : ''}`,
        slots: filteredSlots
      });
    }
  }
  return out;
};

// --- 10.3 NLPEngine Noon / Afternoon / Past-Midnight Calendar Speech Fix (Fix 1.7) ---
const _origParseCalSpeech = NLPEngine.parseCalendarSpeech.bind(NLPEngine);
NLPEngine.parseCalendarSpeech = function (rawText = '', activeUser = 'ronen', fallbackDate = todayISO(0)) {
  const res = _origParseCalSpeech(rawText, activeUser, fallbackDate);
  const orig = NLPEngine.sanitizeText(rawText).trim();
  const trH = orig.match(/(?:^|\s)מ-?\s*(\d{1,2})\s+עד\s+(\d{1,2})(?:\s+(בערב|בלילה|בצהריים|בצהרים|אחה["״]?צ|אחר הצהריים|בבוקר))?(?=\s|$|[,.:\!?])/);
  if (trH) {
    let sH = Number(trH[1]), eH = Number(trH[2]);
    const per = trH[3] || '';
    if (/(בערב|בלילה|אחה|אחר הצהריים)/.test(per)) {
      if (sH >= 1 && sH <= 11 && !(/בלילה/.test(per) && sH <= 4)) sH += 12;
      if (eH >= 1 && eH <= 11 && !(/בלילה/.test(per) && eH <= 5)) eH += 12;
    } else if (/(בצהריים|בצהרים)/.test(per)) {
      if (sH >= 1 && sH <= 6) sH += 12;
      if (eH >= 1 && eH <= 6) eH += 12;
    }
    if (sH <= 23 && eH <= 23) {
      res.allDay = false;
      res.startTime = `${String(sH).padStart(2, '0')}:00`;
      res.endTime = `${String(eH).padStart(2, '0')}:00`;
      if (eH <= sH) res.endDate = addDaysISO(res.date, 1);
    }
  }
  return res;
};

// --- 10.4 PulseDuoApp v6.4 Methods (Targeted Hub Cal Update, Shift Override, Free Slots, CSV, Secret Migration) ---
PulseDuoApp.prototype.getEffectiveWorkSchedulesForWeek = function (anchorDate) {
  const days = CalendarEngine.getWeekDays(anchorDate);
  const out = {};
  for (const p of ['ronen', 'adi']) {
    const src = this.workSchedules[p] || normWorkScheduleWithOverrides({}, p);
    const effDays = {};
    for (const d of days) {
      effDays[d.dow] = CalendarEngine.getEffectiveDayShifts(src, d.dow, d.iso);
    }
    out[p] = { ...src, days: effDays };
  }
  return out;
};

PulseDuoApp.prototype.updateHubCalendarSelectedDay = function (dateIso) {
  const tile = document.querySelector('.hub-cal-compact');
  if (!tile) return false;
  const days = CalendarEngine.getWeekDays(this.calAnchorDate);
  if (!days.some(d => d.iso === dateIso)) return false;

  tile.querySelectorAll('.cal-day-hd[data-date], .cal-day-col[data-date]').forEach(el => {
    el.classList.toggle('is-selected', el.dataset.date === dateIso);
  });

  const addBtn = tile.querySelector('[data-act="open-cal-event"]');
  if (addBtn) addBtn.dataset.date = dateIso;

  const daybar = tile.querySelector('.hub-cal-daybar');
  if (!daybar) return false;

  const selDateObj = parseLocalDate(dateIso) || new Date();
  const selDow = selDateObj.getDay();
  const selLabel = `יום ${HEB_DOW_FULL[selDow]} ${selDateObj.getDate()}/${selDateObj.getMonth() + 1}${dateIso === todayISO(0) ? ' (היום)' : ''}`;
  const rShifts = CalendarEngine.getEffectiveDayShifts(this.workSchedules.ronen, selDow, dateIso);
  const aShifts = CalendarEngine.getEffectiveDayShifts(this.workSchedules.adi, selDow, dateIso);
  const trips = this.tripsList.filter(tr => tr.status !== 'archived' && tr.startDate);
  const visibleTasks = this.calOpts.showTasks ? this.tasksList.filter(t => !t.done && t.dueDate) : [];
  const dayTrips = CalendarEngine.tripsOnDate(trips, dateIso);
  const dayEvs = this.eventsList.filter(ev => CalendarEngine.occursOnDate(ev, dateIso));
  const dayTasks = visibleTasks.filter(t => t.dueDate === dateIso);

  const chips = [];
  for (const tr of dayTrips) chips.push(`<button type="button" data-act="open-trip-view" data-id="${tr.id}" class="hub-cal-chip who-trip truncate">✈️ ${esc(tr.name)}</button>`);
  for (const ev of dayEvs.slice(0, 4)) {
    const tm = ev.allDay ? 'כל היום' : (ev.startTime || '');
    chips.push(`<button type="button" data-act="open-cal-event" data-id="${ev.id}" class="hub-cal-chip who-${ev.who} truncate">${tm ? `<span class="mono" style="opacity:.9">${esc(tm)}</span>` : ''} ${esc(ev.title)}</button>`);
  }
  for (const t of dayTasks.slice(0, 2)) chips.push(`<button type="button" data-act="open-edit-task" data-id="${t.id}" class="hub-cal-chip who-task truncate">📌 ${esc(t.title)}</button>`);

  daybar.innerHTML = `
    <div class="hub-cal-daybar-top">
      <strong style="font-size:11.5px">${esc(selLabel)}</strong>
      <div class="hub-cal-shifts">
        <span>🔵 ${rShifts.length ? rShifts.map(s => `${s.start}–${s.end}`).join(', ') : 'חופש'}</span>
        <span style="opacity:.45">|</span>
        <span>🩷 ${aShifts.length ? aShifts.map(s => `${s.start}–${s.end}`).join(', ') : 'חופש'}</span>
      </div>
    </div>
    ${chips.length ? `<div class="hub-cal-chips">${chips.join('')}</div>` : `<div style="font-size:11px;color:var(--cal-text-3)">✨ פנוי לתיאום — גע ביום אחר למעלה לצפייה</div>`}
  `;
  return true;
};

PulseDuoApp.prototype.buildFreeSlotsSheet = function () {
  const mode = this.freeSlotsFilter || 'all';
  const days = CalendarEngine.findCoupleFreeSlots(this.eventsList, this.workSchedules, this.tripsList, {
    daysCount: 7,
    minDurationMin: mode === 'long' ? 120 : 60,
    eveningsOnly: mode === 'evening'
  });
  return `
    <div class="sheet-head">
      <strong style="font-size:16px">✨ מתי שניכם פנויים? (7 ימים)</strong>
      <button type="button" data-act="close-sheet" class="close-btn">✕</button>
    </div>
    <div style="font-size:12px;color:var(--text-2);line-height:1.45">
      מחושב אוטומטית מול שעות העבודה (כולל משמרות מפוצלות וחריגות), כל האירועים והטיולים. לחץ על כל חלון לקביעת אירוע משותף.
    </div>
    <div class="seg-bar grid-cols-3">
      <button type="button" data-act="free-slot-filter" data-val="all" class="${mode === 'all' ? 'active-indigo' : ''}">הכל (שעה+)</button>
      <button type="button" data-act="free-slot-filter" data-val="evening" class="${mode === 'evening' ? 'active-indigo' : ''}">🌙 ערבים וסופ״ש</button>
      <button type="button" data-act="free-slot-filter" data-val="long" class="${mode === 'long' ? 'active-indigo' : ''}">⏳ שעתיים+</button>
    </div>
    <div class="stack-sm">
      ${days.length ? days.map(d => `
        <div class="free-slot-day">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <strong style="font-size:13px">${esc(d.label)}</strong>
            ${d.isWeekend ? '<span class="badge badge-emerald">סופ״ש</span>' : ''}
          </div>
          <div class="free-slot-chips">
            ${d.slots.map(sl => {
              const hrs = +(sl.durationMin / 60).toFixed(1);
              return `<button type="button" data-act="pick-free-slot" data-date="${esc(sl.date)}" data-start="${esc(sl.startStr)}" data-end="${esc(sl.suggestedEndStr)}" class="free-slot-chip ${sl.isPrime ? 'is-prime' : ''}">
                <span class="mono">${esc(sl.startStr)}–${esc(sl.endStr)}</span>
                <span style="font-size:10px;opacity:.8">(${hrs} שע׳)</span>
              </button>`;
            }).join('')}
          </div>
        </div>
      `).join('') : `<div class="empty-box"><div style="font-size:30px">🗓️</div><strong>אין חלונות פנויים תחת הסינון</strong><span style="font-size:12px;color:var(--text-2)">נסה לעבור ל-"הכל (שעה+)" או לבדוק את שעות המשמרות.</span></div>`}
    </div>
  `;
};

PulseDuoApp.prototype.openDayShiftOverrideSheet = function (dateIso) {
  this.stopVoiceRecognition(true);
  const dt = /^\d{4}-\d{2}-\d{2}$/.test(String(dateIso || '')) ? dateIso : todayISO(0);
  const dow = (parseLocalDate(dt) || new Date()).getDay();
  this.dayShiftOverrideDate = dt;
  this.dayShiftOverrideDraft = {};
  for (const p of ['ronen', 'adi']) {
    const sched = this.workSchedules[p] || normWorkScheduleWithOverrides({}, p);
    const hasOvr = Boolean(sched.overrides && Object.prototype.hasOwnProperty.call(sched.overrides, dt));
    const shifts = CalendarEngine.getEffectiveDayShifts(sched, dow, dt).map(b => ({ ...b }));
    this.dayShiftOverrideDraft[p] = { isCustom: hasOvr, shifts };
  }
  this.sheet = 'day-shift-override';
  this.renderSheet(); this.renderNav();
};

PulseDuoApp.prototype.buildDayShiftOverrideSheet = function () {
  const dt = this.dayShiftOverrideDate;
  const dObj = parseLocalDate(dt) || new Date();
  const label = `יום ${HEB_DOW_FULL[dObj.getDay()]} • ${dObj.getDate()}/${dObj.getMonth() + 1} (${formatShortHebDate(dt)})`;
  const renderPartner = (p, title) => {
    const cur = this.dayShiftOverrideDraft[p];
    return `
      <div class="ws-day-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
          <strong style="font-size:13px">${title} ${cur.isCustom ? '<span class="shift-override-badge">חריגה ליום זה</span>' : '<span style="font-size:11px;color:var(--text-3);font-weight:700">(שגרה)</span>'}</strong>
          <div style="display:flex;gap:4px">
            <button type="button" data-act="dso-set-off" data-partner="${p}" class="mini-act">🏖️ יום חופש</button>
            ${cur.shifts.length < 3 ? `<button type="button" data-act="dso-add-shift" data-partner="${p}" class="mini-act indigo">+ משמרת</button>` : ''}
            ${cur.isCustom ? `<button type="button" data-act="dso-reset" data-partner="${p}" class="mini-act">↺ שגרה</button>` : ''}
          </div>
        </div>
        ${cur.shifts.length ? cur.shifts.map((sh, idx) => `
          <div class="ws-shift-row">
            <input type="time" data-dso-partner="${p}" data-dso-idx="${idx}" data-dso-field="start" value="${esc(sh.start)}" class="field field-sm mono" />
            <span style="font-size:11px;color:var(--text-3);font-weight:800">עד</span>
            <input type="time" data-dso-partner="${p}" data-dso-idx="${idx}" data-dso-field="end" value="${esc(sh.end)}" class="field field-sm mono" />
            <button type="button" data-act="dso-del-shift" data-partner="${p}" data-idx="${idx}" class="mini-act rose">✕</button>
          </div>
        `).join('') : '<div style="font-size:12px;color:var(--emerald);font-weight:800;padding:4px 2px">🏖️ חופש (אין פס עבודה ביום זה)</div>'}
      </div>
    `;
  };
  return `
    <div class="sheet-head">
      <strong style="font-size:15px">🕒 שינוי משמרת ליום בודד</strong>
      <button type="button" data-act="close-sheet" class="close-btn">✕</button>
    </div>
    <div style="font-size:12px;color:var(--text-2)">
      <strong>${esc(label)}</strong> — שינוי כאן משפיע רק על התאריך הזה בלי לגעת בשגרה השבועית.
    </div>
    <div class="stack-sm">
      ${renderPartner('ronen', '🔵 רונן')}
      ${renderPartner('adi', '🩷 עדי')}
    </div>
    <button type="button" data-act="dso-save" class="btn-emerald" style="width:100%;padding:13px;font-size:14px">💾 שמור משמרת ליום זה</button>
  `;
};

PulseDuoApp.prototype.exportTripCSV = function (trip) {
  if (!trip) return;
  const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
  const typeLbl = { expense: 'הוצאה', pool_deposit: 'הפקדה לקופה', pool_refund: 'סגירת עודף', settlement: 'התחשבנות' };
  const methLbl = { personal_card: 'אשראי אישי', personal_cash: 'מזומן אישי', shared_pool: 'קופת מזומן', joint_card: 'אשראי משותף' };
  const splitLbl = { equal: '50/50', for_other: 'על השני', for_self: 'אישי', custom: 'מותאם', settlement: 'סגירה' };
  const rows = [
    ['תאריך', 'סוג', 'תיאור', 'קטגוריה', 'סכום במט"ח', 'מטבע', 'שער נעול', 'סכום בש"ח', 'אמצעי תשלום', 'משלם', 'חלוקה', 'חלק רונן (₪)', 'חלק עדי (₪)', 'השפעה על המאזן (₪)', 'הערות']
  ];
  for (const e of sum.entries) {
    const cat = TRIP_CATEGORIES[e.category]?.label || e.category || '';
    const payer = e.paidBy === 'joint' ? 'משותף' : (USERS[e.paidBy]?.name || e.paidBy);
    const deltaILS = +(TravelFinanceEngine.entryDelta(e) / 100).toFixed(2);
    rows.push([
      e.date,
      typeLbl[e.entryType] || e.entryType,
      e.title,
      cat,
      +(e.foreignCents / 100).toFixed(2),
      e.currency,
      e.rateUsed,
      +(e.amountAgorot / 100).toFixed(2),
      methLbl[e.paymentMethod] || e.paymentMethod,
      payer,
      splitLbl[e.splitType] || e.splitType,
      +(e.ronenShareAgorot / 100).toFixed(2),
      +(e.adiShareAgorot / 100).toFixed(2),
      deltaILS,
      e.notes || ''
    ]);
  }
  const csv = '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');
  const safeName = String(trip.name || 'trip').replace(/[^\u0590-\u05FFa-zA-Z0-9_-]+/g, '-');
  shareOrDownloadTextFile(csv, `pulse-duo-${safeName}.csv`, 'text/csv;charset=utf-8', `טבלת הוצאות ${trip.name}`)
    .then(r => { if (r.ok && r.mode === 'download') this.toast(`טבלת "${trip.name}" ירדה (CSV ל-Google Sheets) 📊`, 'emerald'); });
};

PulseDuoApp.prototype.migrateCloudToSecret = async function (cleanSecret) {
  if (!this.cloudUrl) { this.toast('חבר קודם כתובת Firebase', 'amber'); return; }
  const targetBase = `${this.cloudUrl}/ronen_adi_v4_${cleanSecret}`;
  const payload = {
    tasks: this.tasksMap, expenses: this.expensesMap, shopping: this.shoppingMap,
    shop_stats: this.shopStatsMap, trips: this.tripsMap, trip_expenses: this.tripExpensesMap,
    events: this.eventsMap, work_schedule: this.workSchedules, audit: this.auditMap
  };
  this.toast('מעביר נתונים לנתיב הסודי... 🔐', 'indigo');
  try {
    const res = await fetch(`${targetBase}.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      this.toast(`שגיאה (${res.status}) — ודא שעדכנת תחילה את Firebase Rules לנתיב החדש`, 'rose', null, 7000);
      return;
    }
    this.cloudSecret = cleanSecret;
    localStorage.setItem(CLOUD_SECRET_KEY, cleanSecret);
    this.cloud.connect({ force: true });
    this.renderSheet();
    FeedbackEngine.play('complete', this.settings.soundEnabled);
    this.toast('🔐 הנתונים הועברו והנתיב הסודי פעיל! שלח לעדי את קישור ההתקנה המעודכן', 'emerald', null, 7500);
  } catch {
    this.toast('אין תקשורת ל-Firebase — בדוק חיבור לאינטרנט', 'rose');
  }
};

// --- 10.5 Surgical View & Sheet Wrappers (Consistent Avatar, Recurring, Free Slots, Wallet Nav, Qty, Secret Rules) ---
const _v63RenderHeader = PulseDuoApp.prototype.renderHeader;
PulseDuoApp.prototype.renderHeader = function (...args) {
  const out = _v63RenderHeader.apply(this, args);
  this.syncCloudQueueBadge();
  return out;
};

const _v63GetPersonalBal = PulseDuoApp.prototype.getPersonalBalanceCopy;
PulseDuoApp.prototype.getPersonalBalanceCopy = function (...args) {
  const res = _v63GetPersonalBal.apply(this, args);
  if (res && res.headline) res.headline = res.headline.replace(/👩🏻‍🦰/g, USERS.adi.avatar);
  return res;
};

const _v63BuildHomeView = PulseDuoApp.prototype.buildHomeView;
PulseDuoApp.prototype.buildHomeView = function (...args) {
  return _v63BuildHomeView.apply(this, args).replace(/👩🏻‍🦰/g, USERS.adi.avatar);
};

const _v63BuildTaskRow = PulseDuoApp.prototype.buildTaskRow;
PulseDuoApp.prototype.buildTaskRow = function (t) {
  let html = _v63BuildTaskRow.call(this, t);
  if (t && t.recurrence && RECURRENCE_LABELS[t.recurrence]) {
    const recBadge = `<span class="rec-badge">🔁 ${esc(RECURRENCE_LABELS[t.recurrence])}</span>`;
    html = html.replace('<div class="task-meta">', `<div class="task-meta">${recBadge}`);
  }
  return html;
};

const _v63BuildShoppingRow = PulseDuoApp.prototype.buildShoppingRow;
PulseDuoApp.prototype.buildShoppingRow = function (s) {
  let html = _v63BuildShoppingRow.call(this, s);
  if (!s || s.checked) return html;
  const qtyControls = `<div class="shop-qty-bar">
    <button type="button" data-act="shop-qty" data-id="${s.id}" data-delta="-1" class="shop-qty-btn" title="הפחת כמות">−</button>
    <button type="button" data-act="shop-qty" data-id="${s.id}" data-delta="1" class="shop-qty-btn" title="הגדל כמות">+</button>
    <button type="button" data-act="shop-start-edit" data-id="${s.id}" class="shop-qty-btn" title="ערוך שם">✏️</button>
  </div>`;
  html = html.replace(
    `<button type="button" data-act="del-shop" data-id="${s.id}"`,
    `${qtyControls}<button type="button" data-act="del-shop" data-id="${s.id}"`
  );
  if (this.editingShopId === s.id) {
    const editForm = `<form data-shop-edit-form="${s.id}" class="shop-edit-inline">
      <input type="text" id="shop-edit-in-${s.id}" value="${esc(s.title)}" class="field field-sm" style="flex:1;font-weight:700" required />
      <button type="submit" class="btn-emerald" style="padding:7px 11px;font-size:12px">שמור</button>
    </form>`;
    html = html.replace('</article>', `${editForm}</article>`);
  }
  return html;
};

const _v63BuildHubCalTile = PulseDuoApp.prototype.buildHubCalendarTile;
PulseDuoApp.prototype.buildHubCalendarTile = function (...args) {
  const saved = this.workSchedules;
  try {
    this.workSchedules = this.getEffectiveWorkSchedulesForWeek(this.calAnchorDate);
    return _v63BuildHubCalTile.apply(this, args);
  } finally {
    this.workSchedules = saved;
  }
};

// Helper: normalize past-midnight events (endDate === date+1 & endTime <= startTime) so week grid draws them as timed blocks up to 23:30
PulseDuoApp.prototype._prepareEventsForWeekGrid = function (events = []) {
  return events.map(ev => {
    if (!ev || ev.allDay || !ev.startTime || !ev.endTime) return ev;
    const sm = timeToMin(ev.startTime), em = timeToMin(ev.endTime);
    if (sm !== null && em !== null && em <= sm && ev.endDate === addDaysISO(ev.date, 1)) {
      return { ...ev, endDate: ev.date, endTime: '23:30', title: `${ev.title} (עד ${ev.endTime})` };
    }
    return ev;
  });
};

const _v63BuildCalWeekGrid = PulseDuoApp.prototype.buildCalendarWeekGrid;
PulseDuoApp.prototype.buildCalendarWeekGrid = function (visibleEvents, trips, visibleTasks, whoFilter, opts = {}) {
  return _v63BuildCalWeekGrid.call(this, this._prepareEventsForWeekGrid(visibleEvents), trips, visibleTasks, whoFilter, opts);
};

const _v63BuildCalView = PulseDuoApp.prototype.buildCalendarView;
PulseDuoApp.prototype.buildCalendarView = function (...args) {
  const saved = this.workSchedules;
  try {
    this.workSchedules = this.getEffectiveWorkSchedulesForWeek(this.calAnchorDate);
    let html = _v63BuildCalView.apply(this, args);
    html = html.replace(
      /<button type="button" data-act="open-cal-event" class="btn-primary"[^>]*>\+ אירוע<\/button>/,
      '<button type="button" data-act="open-free-slots" class="chip active-emerald" style="padding:5px 9px;font-size:11px">✨ פנויים?</button><button type="button" data-act="open-cal-event" class="btn-primary" style="padding:6px 11px;font-size:12px">+ אירוע</button>'
    );
    return html;
  } finally {
    this.workSchedules = saved;
  }
};

const _v63BuildCalDayCard = PulseDuoApp.prototype.buildCalendarDayDetailCard;
PulseDuoApp.prototype.buildCalendarDayDetailCard = function (dateIso, ...rest) {
  let html = _v63BuildCalDayCard.call(this, dateIso, ...rest);
  const hasOvr = Boolean(
    (this.workSchedules?.ronen?.overrides && Object.prototype.hasOwnProperty.call(this.workSchedules.ronen.overrides, dateIso)) ||
    (this.workSchedules?.adi?.overrides && Object.prototype.hasOwnProperty.call(this.workSchedules.adi.overrides, dateIso))
  );
  const ovrBtn = `<button type="button" data-act="open-day-shift-override" data-date="${esc(dateIso)}" class="mini-act" title="שינוי משמרת או יום חופש ליום זה בלבד">${hasOvr ? '🕒 חריגה' : '🕒 יום זה'}</button>`;
  html = html.replace(
    `<button type="button" data-act="open-cal-event" data-date="${esc(dateIso)}" class="mini-act indigo">+ ליום זה</button>`,
    `<div style="display:flex;gap:4px;flex-shrink:0">${ovrBtn}<button type="button" data-act="open-cal-event" data-date="${esc(dateIso)}" class="mini-act indigo">+ ליום זה</button></div>`
  );
  return html;
};

const _v63BuildTravelExpSub = PulseDuoApp.prototype.buildTravelExpensesSubView;
PulseDuoApp.prototype.buildTravelExpensesSubView = function (trip, sum) {
  let html = _v63BuildTravelExpSub.call(this, trip, sum);
  if (trip && sum && sum.entries.length) {
    html += `<button type="button" data-act="export-trip-csv" data-id="${trip.id}" class="btn-soft" style="width:100%;padding:11px">📊 ייצא טבלת הטיול ל-Google Sheets (CSV)</button>`;
  }
  return html;
};

const _v63BuildWalletView = PulseDuoApp.prototype.buildWalletView;
PulseDuoApp.prototype.buildWalletView = function () {
  const origList = this.expensesList;
  const q = (this.walletSearch || '').trim().toLowerCase();

  // Compute filtered list if searching
  let html = '';
  if (q) {
    const savedMap = this.expensesMap;
    const filteredMap = {};
    for (const e of origList) {
      const catLbl = CATEGORIES[e.category]?.label || '';
      const payerName = USERS[e.paidBy]?.name || '';
      if (`${e.title} ${catLbl} ${payerName} ${e.notes || ''}`.toLowerCase().includes(q)) {
        filteredMap[e.id] = e;
      }
    }
    this.expensesMap = filteredMap;
    try { html = _v63BuildWalletView.call(this); }
    finally { this.expensesMap = savedMap; }
  } else {
    html = _v63BuildWalletView.call(this);
  }
  html = html.replace(/👩🏻‍🦰/g, USERS.adi.avatar);

  // Inject search toggle next to wallet seg-bar + search input
  const searchBtn = `<button type="button" data-act="wallet-toggle-search" class="icon-btn ${this.showWalletSearch || q ? 'is-active' : ''}" title="חפש הוצאות">🔍</button>`;
  const searchInput = (this.showWalletSearch || q)
    ? `<input type="search" id="wallet-search-input" value="${esc(this.walletSearch)}" placeholder="🔍 חפש הוצאה לפי שם, קטגוריה או משלם..." class="field field-sm" />`
    : '';
  html = html.replace(
    /<section style="display:flex;justify-content:space-between;align-items:center;gap:8px">\s*<div class="seg-bar grid-cols-3">([\s\S]*?)<\/div>\s*<\/section>/,
    `<section class="stack-sm"><div style="display:flex;justify-content:space-between;align-items:center;gap:6px"><div class="seg-bar grid-cols-3" style="flex:1">$1</div>${searchBtn}</div>${searchInput}</section>`
  );

  // Upgrade category summary card with Month Stepper (‹ דצמבר 2026 › + הכל)
  const wm = this.walletMonth || todayISO(0).slice(0, 7);
  const isAllM = wm === 'all';
  let monthTitle = 'כל הזמנים';
  if (!isAllM && /^\d{4}-\d{2}$/.test(wm)) {
    const [yy, mm] = wm.split('-').map(Number);
    monthTitle = `${HEB_MONTHS[(mm - 1) % 12]} ${yy}`;
  }
  const byCat = {};
  let periodTotal = 0;
  for (const e of origList) {
    if (FinanceEngine.isToJointType(e) || e.splitType === 'settlement') continue;
    if (!isAllM && !(e.date || '').startsWith(wm)) continue;
    byCat[e.category] = (byCat[e.category] || 0) + e.amountAgorot;
    periodTotal += e.amountAgorot;
  }
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const totalCat = periodTotal || 1;
  const monthCardHtml = `
    <section class="card" style="padding:14px;display:flex;flex-direction:column;gap:9px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap">
        <strong style="font-size:12px">📊 הוצאות לפי נושא</strong>
        <div class="wallet-month-nav">
          <button type="button" data-act="wallet-month-nav" data-dir="-1" class="wallet-m-btn" title="חודש קודם">›</button>
          <span style="font-size:11.5px;font-weight:900;min-width:74px;text-align:center">${esc(monthTitle)}</span>
          <button type="button" data-act="wallet-month-nav" data-dir="1" class="wallet-m-btn" title="חודש הבא">‹</button>
          <button type="button" data-act="wallet-month-nav" data-dir="0" class="wallet-m-btn ${isAllM ? 'active' : ''}">הכל</button>
        </div>
      </div>
      <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--text-2);font-weight:700">
        <span>סה״כ ${esc(monthTitle)}:</span>
        <strong class="mono" style="color:var(--text-1)">${formatILS(periodTotal)}</strong>
      </div>
      ${cats.length ? `
        <div class="cat-bar">${cats.map(([cid, v]) => `<div style="width:${(v / totalCat) * 100}%;background:${(CATEGORIES[cid] || CATEGORIES.other).color}"></div>`).join('')}</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px 12px;font-size:11px;color:var(--text-2)">
          ${cats.map(([cid, v]) => { const c = CATEGORIES[cid] || CATEGORIES.other; return `<span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${c.color};margin-left:4px"></span>${c.icon} ${c.label}: <strong class="mono" style="color:var(--text-1)">${formatILS(v)}</strong></span>`; }).join('')}
        </div>
      ` : `<div style="font-size:11px;color:var(--text-3);text-align:center;padding:6px">אין הוצאות ב-${esc(monthTitle)}</div>`}
    </section>
  `;
  const catSecRe = /<section class="card" style="padding:14px;display:flex;flex-direction:column;gap:8px">\s*<div style="display:flex;justify-content:space-between;font-size:12px">\s*<strong>📊[\s\S]*?<\/section>/;
  if (catSecRe.test(html)) {
    html = html.replace(catSecRe, monthCardHtml);
  } else if (origList.length) {
    html += monthCardHtml;
  }
  return html;
};

PulseDuoApp.prototype._installV64SheetWrappers = function () {
  if (PulseDuoApp.prototype._v64SheetsWrapped) return;
  PulseDuoApp.prototype._v64SheetsWrapped = true;

  const _origQA = PulseDuoApp.prototype.buildQuickAddSheet;
  PulseDuoApp.prototype.buildQuickAddSheet = function () {
    let html = _origQA.call(this);
    const rec = this.quickTaskDraft?.recurrence || '';
    const recHtml = `<div style="display:flex;align-items:center;gap:8px">
      <span class="lbl" style="margin:0;white-space:nowrap">🔁 חזרה:</span>
      <select id="qa-recurrence" class="field field-sm" style="flex:1">
        <option value="" ${!rec ? 'selected' : ''}>ללא חזרה</option>
        <option value="weekly" ${rec === 'weekly' ? 'selected' : ''}>🔁 כל שבוע</option>
        <option value="monthly" ${rec === 'monthly' ? 'selected' : ''}>🔁 כל חודש</option>
        <option value="yearly" ${rec === 'yearly' ? 'selected' : ''}>🔁 כל שנה</option>
      </select>
    </div>`;
    const anchor = '<button type="submit" id="qa-task-submit-btn"';
    const drawerClose = html.lastIndexOf('</div>', html.indexOf(anchor));
    if (drawerClose !== -1) {
      html = html.slice(0, drawerClose) + recHtml + html.slice(drawerClose);
    }
    return html;
  };

  const _origEditTask = PulseDuoApp.prototype.buildEditTaskSheet;
  PulseDuoApp.prototype.buildEditTaskSheet = function () {
    let html = _origEditTask.call(this);
    const rec = this.editingTask?.recurrence || '';
    const recHtml = `<div><span class="lbl">🔁 משימה חוזרת (פותחת מופע חדש אוטומטית בסיום)</span>
      <select id="ed-recurrence" class="field field-sm">
        <option value="" ${!rec ? 'selected' : ''}>ללא חזרה (חד-פעמית)</option>
        <option value="weekly" ${rec === 'weekly' ? 'selected' : ''}>🔁 כל שבוע</option>
        <option value="monthly" ${rec === 'monthly' ? 'selected' : ''}>🔁 כל חודש</option>
        <option value="yearly" ${rec === 'yearly' ? 'selected' : ''}>🔁 כל שנה</option>
      </select>
    </div>`;
    return html.replace('<div><span class="lbl">הערות</span>', `${recHtml}<div><span class="lbl">הערות</span>`);
  };

  const _origCalEv = PulseDuoApp.prototype.buildCalEventSheet;
  PulseDuoApp.prototype.buildCalEventSheet = function () {
    let html = _origCalEv.call(this);
    if (this.editingEventId) {
      const dupBtn = `<button type="button" data-act="dup-event-next-week" data-id="${esc(this.editingEventId)}" class="btn-soft" style="width:100%;color:var(--indigo)">📋 שכפל לשבוע הבא (+7 ימים)</button>`;
      html = html.replace('<button type="submit" class="btn-primary"', `${dupBtn}<button type="submit" class="btn-primary"`);
    }
    return html;
  };

  const _origTripFinish = PulseDuoApp.prototype.buildTripFinishSheet;
  PulseDuoApp.prototype.buildTripFinishSheet = function () {
    let html = _origTripFinish.call(this);
    const tid = this.tripFinishDraft?.tripId || this.selectedTrip?.id || '';
    if (tid) {
      html += `<button type="button" data-act="export-trip-csv" data-id="${esc(tid)}" class="btn-soft" style="width:100%;padding:11px">📊 ייצא טבלת הטיול ל-Google Sheets (CSV)</button>`;
    }
    return html;
  };

  const _origCloudSheet = PulseDuoApp.prototype.buildCloudSheet;
  PulseDuoApp.prototype.buildCloudSheet = function () {
    let html = _origCloudSheet.call(this);
    const rulesTxt = buildFirebaseRulesForSecret(this.cloudSecret);
    const secBox = `
      <details class="acc-box">
        <summary>🔐 שדרוג אבטחה — נתיב סודי ב-Firebase (${this.cloudSecret ? 'פעיל ✅' : 'אופציונלי'})</summary>
        <div class="acc-body">
          <div style="font-size:11px;color:var(--text-2);line-height:1.45">
            הוסף מפתח סודי לנתיב המסד כך שלא יופיע בקוד ב-GitHub (נשמר רק בטלפון ובקישור ההתקנה).
          </div>
          <div style="display:flex;gap:6px">
            <input type="text" id="cloud-secret-in" value="${esc(this.cloudSecret)}" placeholder="מפתח סודי (אותיות ומספרים)" class="field field-sm mono" dir="ltr" style="flex:1" />
            <button type="button" data-act="gen-cloud-secret" class="btn-soft" style="background:var(--bg-card)" title="צור מפתח אקראי">🎲</button>
          </div>
          <div class="grid-2">
            <button type="button" data-act="save-cloud-secret" class="btn-soft" style="background:var(--bg-card)">💾 שמור מפתח</button>
            <button type="button" data-act="migrate-cloud-secret" class="btn-primary" style="font-size:12px">🚚 העבר נתונים לנתיב</button>
          </div>
          <div style="font-size:11px;font-weight:800;color:var(--text-2);margin-top:2px">Rules מתואמים לנתיב הפעיל:</div>
          <div class="code-box">${esc(rulesTxt)}</div>
          <button type="button" data-act="copy-dynamic-firebase-rules" class="btn-soft" style="background:var(--bg-card)">📋 העתק Rules מותאמים</button>
        </div>
      </details>
    `;
    return html + secBox;
  };

  const _origShortcuts = PulseDuoApp.prototype.buildShortcutsSheet;
  PulseDuoApp.prototype.buildShortcutsSheet = function () {
    let html = _origShortcuts.call(this);
    if (this.cloudSecret) {
      html = html.replace(/\/ronen_adi_v4\//g, `/ronen_adi_v4_${this.cloudSecret}/`);
    }
    return html;
  };
};

window.app = new PulseDuoApp();
