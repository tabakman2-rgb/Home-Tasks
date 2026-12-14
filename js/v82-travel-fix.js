// Pulse Duo v8.2.11 — Per-Wallet Cash, Simple Credit/Cash UX & iOS Pop-up / Peek Hardening
// Drop-in ES module auto-loaded by js/engines.js (zero index.html edits required)
import {
  USERS, TRIP_CATEGORIES, TRIP_CURRENCIES,
  esc, evalMathExpr, formatForeign, formatILS,
  formatRateDisplay, formatShortHebDate, getCurrSym, getTripDefaultCurrency,
  normTrip, normTripExpense, normTask, todayISO
} from './constants.js';
import {
  FxEngine, FeedbackEngine, TravelFinanceEngine, computeTripFinishProjection
} from './engines.js';

const V82_VERSION = '8.2.11';

const V82_TITLE_HIST_KEY = 'ra_v82_trip_title_hist';

const TRIP_TITLE_BANK = [
  { t: 'ארוחת ערב', cat: 'food' },
  { t: 'ארוחת צהריים', cat: 'food' },
  { t: 'ארוחת בוקר', cat: 'food' },
  { t: 'טברנה', cat: 'food' },
  { t: 'קפה', cat: 'coffee' },
  { t: 'אייס קפה', cat: 'coffee' },
  { t: 'בר / דרינק', cat: 'coffee' },
  { t: 'קוקטייל', cat: 'coffee' },
  { t: 'בירה', cat: 'coffee' },
  { t: 'גלידה', cat: 'coffee' },
  { t: 'נשנוש', cat: 'coffee' },
  { t: 'מונית', cat: 'transport' },
  { t: 'דלק', cat: 'transport' },
  { t: 'חניה', cat: 'transport' },
  { t: 'השכרת רכב', cat: 'transport' },
  { t: 'אוטובוס', cat: 'transport' },
  { t: 'נמל תעופה', cat: 'transport' },
  { t: 'מסעדה', cat: 'food' },
  { t: 'פיצה', cat: 'food' },
  { t: 'פסטה', cat: 'food' },
  { t: 'המבורגר', cat: 'food' },
  { t: 'מאפייה', cat: 'food' },
  { t: 'סופר', cat: 'food' },
  { t: 'מים ושתייה', cat: 'coffee' },
  { t: 'כרטיסים', cat: 'attractions' },
  { t: 'יקב', cat: 'attractions' },
  { t: 'כניסה', cat: 'attractions' },
  { t: 'שייט', cat: 'attractions' },
  { t: 'סיור', cat: 'attractions' },
  { t: 'חוף / מיטות', cat: 'attractions' },
  { t: 'מוזיאון', cat: 'attractions' },
  { t: 'שופינג', cat: 'shopping' },
  { t: 'מזכרות', cat: 'shopping' },
  { t: 'קניון', cat: 'shopping' },
  { t: 'פארם', cat: 'shopping' },
  { t: 'בגדים', cat: 'shopping' },
  { t: 'מתנה', cat: 'shopping' },
  { t: 'דיוטי פרי', cat: 'shopping' },
  { t: 'מלון', cat: 'hotel' },
  { t: 'מס עירוני', cat: 'hotel' },
  { t: 'טיפ', cat: 'other' },
  { t: 'סים / אינטרנט', cat: 'other' },
  { t: 'כביסה', cat: 'other' }
];

const TRIP_CAT_RULES = [
  ['transport', /(?:מונית|טקסי|אובר|בולט|דלק|בנזין|חניה|חניון|רכב|השכר|אוטובוס|רכבת|טיסה|נמל תעופה|שדה|מטרו|מעבורת|אגרה|taxi|uber|bolt|fuel|gas|parking|rental|bus|airport|transfer)/i],
  ['hotel', /(?:מלון|לינה|חדר|מס עירוני|לילה נוסף|אירבנב|hotel|airbnb|resort|suite|city tax|check-?in)/i],
  ['attractions', /(?:יקב|כרטיס|כניסה|מוזיאון|שייט|הפלגה|סיור|אטרקצ|חוף|מיטות|שמשיה|תצפית|מנזר|כנסייה|הופעה|פסטיבל|winery|ticket|tour|cruise|beach|museum|entry|boat)/i],
  ['shopping', /(?:שופינג|קניון|קניות|מזכר|מתנ|בגדים|נעליים|זארה|פארם|סופרפארם|בית מרקחת|קוסמטיקה|דיוטי|חנות|mall|zara|shop|souvenir|gift|pharmacy|duty free)/i],
  ['coffee', /(?:קפה|אייס|הפוך|אספרסו|לאטה|קפוצ|דרינק|קוקטייל|בירה|יין|אלכוהול|נשנוש|גלידה|מתוק|שתייה|שתיה|פאב|נרגילה|(?:^|\s)בר(?:\s|$|\/)|coffee|cafe|pub|drink|cocktail|beer|wine|gelato|ice cream|hookah|\bbar\b)/i],
  ['food', /(?:אוכל|ארוחת|בוקר|צהריים|ערב|טברנה|מסעדה|פיצה|פסטה|בורגר|סושי|בשר|סטייק|שווארמה|סופלקי|גירוס|מאפייה|סופר|מצרכים|taverna|restaurant|pizza|pasta|burger|steak|dinner|lunch|breakfast|bakery|supermarket)/i],
  ['other', /(?:(?:^|\s)טיפ(?:\s|$)|סים|אינטרנט|כביסה|עמלה|כספומט|ביטוח|שונות|esim|\bsim\b|\btip\b|laundry|\batm\b)/i]
];

function inferTripCategory(raw = '', fallback = null) {
  const s = String(raw || '').trim();
  if (!s) return fallback;
  for (const [cat, rx] of TRIP_CAT_RULES) {
    if (rx.test(s)) return cat;
  }
  return fallback;
}

function loadTripTitleHistory() {
  try {
    const arr = JSON.parse(localStorage.getItem(V82_TITLE_HIST_KEY) || '[]');
    if (Array.isArray(arr)) return arr.filter(x => x && typeof x.t === 'string' && x.t.trim());
  } catch {}
  return [];
}

function recordTripTitleHistory(title = '', cat = 'food') {
  const clean = String(title || '').trim();
  if (!clean || clean.length < 2) return;
  try {
    const list = loadTripTitleHistory();
    const key = clean.toLowerCase();
    const idx = list.findIndex(x => String(x.t || '').trim().toLowerCase() === key);
    if (idx >= 0) {
      list[idx] = { t: clean, cat: cat || list[idx].cat || 'food', n: (Number(list[idx].n) || 1) + 1, ts: Date.now() };
    } else {
      list.unshift({ t: clean, cat: cat || 'food', n: 1, ts: Date.now() });
    }
    list.sort((a, b) => (b.n - a.n) || ((b.ts || 0) - (a.ts || 0)));
    localStorage.setItem(V82_TITLE_HIST_KEY, JSON.stringify(list.slice(0, 80)));
  } catch {}
}

function highlightMatchHtml(label = '', query = '') {
  const q = String(query || '').trim();
  if (!q) return esc(label);
  const idx = label.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return esc(label);
  return `${esc(label.slice(0, idx))}<mark class="v82-hl">${esc(label.slice(idx, idx + q.length))}</mark>${esc(label.slice(idx + q.length))}`;
}

function injectTravelCss() {
  if (typeof document === 'undefined') return;
  const prev = document.getElementById('v82-travel-css');
  if (prev) {
    if (prev.getAttribute('data-ver') === V82_VERSION) return;
    prev.remove();
  }
  const link = document.createElement('link');
  link.id = 'v82-travel-css';
  link.setAttribute('data-ver', V82_VERSION);
  link.rel = 'stylesheet';
  link.href = `./css/v82-travel-fix.css?v=${V82_VERSION}`;
  document.head.appendChild(link);
}

async function warmOfflineTravelCache() {
  if (typeof caches === 'undefined' || typeof location === 'undefined') return;
  try {
    const keys = await caches.keys();
    const appCacheName = keys.find(k => k.startsWith('pulse-duo-') && !k.startsWith('pulse-duo-media'));
    if (!appCacheName) return;
    const cache = await caches.open(appCacheName);
    const urls = [
      './js/engines.js',
      './js/v82-travel-fix.js',
      './css/v82-travel-fix.css'
    ];
    for (const rel of urls) {
      const abs = new URL(rel, location.href).href;
      try {
        const res = await fetch(abs, { cache: 'no-cache' });
        if (res && res.status === 200) await cache.put(abs, res.clone());
      } catch {}
    }
  } catch {}
}

function parseNonNegativeAmount(raw = '') {
  const s = String(raw ?? '').trim();
  if (!s) return { empty: true, valid: false, value: 0 };
  if (/^0+(?:[.,]0+)?$/.test(s)) return { empty: false, valid: true, value: 0 };
  const ev = evalMathExpr(s);
  if (ev.valid && ev.value >= 0) return { empty: false, valid: true, value: ev.value };
  if (ev.isExpr && ev.value === 0 && !ev.hasTrailingOp && !/(?:חלוקה|לא תקין|תו)/.test(ev.error || '')) {
    return { empty: false, valid: true, value: 0 };
  }
  return { empty: false, valid: false, value: 0, error: ev.error || '' };
}

function formatDateShortSlash(iso = '') {
  const s = String(iso || '').trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  return `${Number(m[3])}/${Number(m[2])}`;
}

function formatDeltaForUser(deltaAgorot, activeUser = 'ronen', compact = false) {
  const d = Math.round(Number(deltaAgorot) || 0);
  if (d === 0) return { text: compact ? 'מאוזן' : '₪0 (מאוזן)', cls: 'is-zero', btnCls: 'is-neutral', badgeCls: 'badge-emerald' };
  const abs = formatILS(Math.abs(d));
  const adiOwesRonen = d > 0;
  if (activeUser === 'ronen') {
    if (adiOwesRonen) {
      return {
        text: compact ? `עדי מחזירה לך ${abs}` : `עדי מחזירה לך ${abs}`,
        cls: 'is-pos', btnCls: 'is-credit', badgeCls: 'badge-indigo'
      };
    }
    return {
      text: compact ? `אתה מחזיר לעדי ${abs}` : `אתה מחזיר לעדי ${abs}`,
      cls: 'is-neg', btnCls: 'is-debt', badgeCls: 'badge-pink'
    };
  }
  if (adiOwesRonen) {
    return {
      text: compact ? `את מחזירה לרונן ${abs}` : `את מחזירה לרונן ${abs}`,
      cls: 'is-pos', btnCls: 'is-debt', badgeCls: 'badge-indigo'
    };
  }
  return {
    text: compact ? `רונן מחזיר לך ${abs}` : `רונן מחזיר לך ${abs}`,
    cls: 'is-neg', btnCls: 'is-credit', badgeCls: 'badge-pink'
  };
}

function getOwnerShortLabel(key, activeUser = 'ronen') {
  if (key === 'joint') return '🏦 משותף';
  if (key === activeUser) return `${USERS[key]?.avatar || ''} שלך`.trim();
  return `${USERS[key]?.avatar || ''} ${USERS[key]?.name || key}`.trim();
}

function getPayerBtnLabel(key, activeUser = 'ronen') {
  if (key === 'joint') return '🏦 משותף';
  if (key === activeUser) return `${USERS[key]?.avatar || ''} אני`.trim();
  return `${USERS[key]?.avatar || ''} ${USERS[key]?.name || key}`.trim();
}

function buildWalletChipsHtml(trip, sum, activeUser = 'ronen') {
  const o = sum?.pool?.owners;
  if (!o) return '';
  const order = activeUser === 'adi' ? ['adi', 'ronen', 'joint'] : ['ronen', 'adi', 'joint'];
  const chips = [];
  for (const k of order) {
    const rem = o[k]?.remainingCents || 0;
    if (rem > 0) {
      const cls = k === 'ronen' ? 'is-ronen' : k === 'adi' ? 'is-adi' : 'is-joint';
      chips.push(`<span class="v82-cash-chip ${cls} mono">${getOwnerShortLabel(k, activeUser)} ${formatForeign(rem, trip.currency)}</span>`);
    }
  }
  if (!chips.length) return '';
  return `<div class="v82-cash-chips">${chips.join('')}</div>`;
}

function formatPoolOwnerSnippet(trip, sum, activeUser = 'ronen') {
  const o = sum?.pool?.owners;
  if (!o) return `מתוך ${formatForeign(sum.pool.depositedCents, trip.currency)}`;
  const order = activeUser === 'adi' ? ['adi', 'ronen', 'joint'] : ['ronen', 'adi', 'joint'];
  const parts = [];
  for (const k of order) {
    const rem = o[k]?.remainingCents || 0;
    if (rem > 0) {
      const name = k === 'joint' ? 'משותף' : (k === activeUser ? 'שלך' : USERS[k].name);
      parts.push(`${name} ${formatForeign(rem, trip.currency)}`);
    }
  }
  if (!parts.length) return `אין מזומן טעון • שער ₪${formatRateDisplay(sum.pool.weightedRate)}`;
  return parts.join(' • ');
}

function pickSmartCashPayer(sum, currentPayer, activeUser = 'ronen') {
  const o = sum?.pool?.owners;
  if (!o) return activeUser;
  if (currentPayer && o[currentPayer]?.remainingCents > 0) return currentPayer;
  const activeWallets = ['ronen', 'adi', 'joint'].filter(k => (o[k]?.remainingCents || 0) > 0);
  if (activeWallets.length === 1) return activeWallets[0];
  if ((o[activeUser]?.remainingCents || 0) > 0) return activeUser;
  return activeWallets[0] || activeUser;
}

function encodeSplitForStorage(whoFor, paidBy, totalAg, customRonenAg = 0) {
  const amt = Math.max(0, Math.round(Number(totalAg) || 0));
  if (whoFor === 'both') {
    const adi = Math.floor(amt / 2);
    return { splitType: 'equal', ronenShareAgorot: amt - adi, adiShareAgorot: adi };
  }
  if (whoFor === 'ronen') {
    if (paidBy === 'ronen') return { splitType: 'for_self', ronenShareAgorot: amt, adiShareAgorot: 0 };
    if (paidBy === 'adi') return { splitType: 'for_other', ronenShareAgorot: amt, adiShareAgorot: 0 };
    return { splitType: 'custom', ronenShareAgorot: amt, adiShareAgorot: 0 };
  }
  if (whoFor === 'adi') {
    if (paidBy === 'adi') return { splitType: 'for_self', ronenShareAgorot: 0, adiShareAgorot: amt };
    if (paidBy === 'ronen') return { splitType: 'for_other', ronenShareAgorot: 0, adiShareAgorot: amt };
    return { splitType: 'custom', ronenShareAgorot: 0, adiShareAgorot: amt };
  }
  const r = Math.min(amt, Math.max(0, Math.round(Number(customRonenAg) || 0)));
  return { splitType: 'custom', ronenShareAgorot: r, adiShareAgorot: amt - r };
}

function decodeWhoForFromEntry(entry) {
  if (!entry) return 'both';
  const split = entry.splitType || 'equal';
  const pb = entry.paidBy || 'ronen';
  if (split === 'equal') return 'both';
  if (split === 'for_self') return pb === 'adi' ? 'adi' : 'ronen';
  if (split === 'for_other') return pb === 'adi' ? 'ronen' : 'adi';
  if (split === 'custom') {
    const tot = Math.max(0, Math.round(Number(entry.amountAgorot) || 0));
    const r = Math.max(0, Math.round(Number(entry.ronenShareAgorot) || 0));
    if (tot > 0 && r === tot) return 'ronen';
    if (tot > 0 && r === 0) return 'adi';
    return 'custom';
  }
  return 'both';
}

function resolvePaymentMethod(trip, payMode, paidBy) {
  if (payMode === 'cash') {
    return trip?.cashMode === 'shared_pool' ? 'shared_pool' : 'personal_cash';
  }
  return paidBy === 'joint' ? 'joint_card' : 'personal_card';
}

function getDefaultCloseoutAction(sum) {
  const o = sum?.pool?.owners;
  if (!o) return 'owners';
  const r = o.ronen?.remainingCents || 0;
  const a = o.adi?.remainingCents || 0;
  const j = o.joint?.remainingCents || 0;
  if (r > 0 || a > 0) return 'owners';
  return j > 0 ? 'joint' : 'owners';
}

function describeCloseoutDelta(deltaAgorot, activeUser = 'ronen') {
  const d = Math.round(Number(deltaAgorot) || 0);
  if (d === 0) return '₪0 פער';
  return formatDeltaForUser(d, activeUser, true).text;
}

// =========================================================================
// Unified iOS Top-Anchored Floating Stage Above Keyboard & Scroll-Proof Guard
// =========================================================================
function installIOSPopupHardening(app) {
  if (typeof window === 'undefined' || window.__v825PopupHardeningInstalled) return;
  window.__v825PopupHardeningInstalled = true;
  window.__v82PopupHardeningInstalled = true;

  let cachedSat = -1;
  const getSafeAreaTopPx = () => {
    if (cachedSat >= 0) return cachedSat;
    try {
      const probe = document.createElement('div');
      probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:env(safe-area-inset-top, 0px);visibility:hidden;pointer-events:none;';
      document.body.appendChild(probe);
      const h = Math.round(probe.getBoundingClientRect().height || 0);
      probe.remove();
      cachedSat = h;
      return h;
    } catch {
      return 0;
    }
  };

  let lastKbdVvH = 0;
  let swapVerifyTimer = null;

  const isTextLikeSheetInput = (el) => {
    if (!el || !el.closest || !el.closest('#sheet-root')) return false;
    if (el.tagName === 'TEXTAREA') return !el.disabled && !el.readOnly;
    if (el.tagName !== 'INPUT' || el.disabled || el.readOnly) return false;
    const t = String(el.type || 'text').toLowerCase();
    return t === 'text' || t === 'number' || t === 'search' || t === 'tel' || t === 'email' || t === 'url';
  };

  const snapWindowTopIfLocked = () => {
    if (!app.sheet || !document.body.classList.contains('modal-open')) return;
    if (window.scrollY !== 0 || document.documentElement.scrollTop !== 0) {
      try { window.scrollTo(0, 0); } catch {}
    }
  };

  const armUniversalSwapHold = (ms = 480) => {
    const until = Date.now() + ms;
    app._v82InputSwapUntil = Math.max(app._v82InputSwapUntil || 0, until);
    app._v82KbdHoldUntil = Math.max(app._v82KbdHoldUntil || 0, until);
    if (swapVerifyTimer) clearTimeout(swapVerifyTimer);
    swapVerifyTimer = setTimeout(() => {
      swapVerifyTimer = null;
      syncViewport();
    }, ms + 35);
  };

  const syncViewport = () => {
    const vv = window.visualViewport;
    const root = document.documentElement;
    if (!vv) return;
    snapWindowTopIfLocked();

    const bd = document.querySelector('#sheet-root .sheet-backdrop');
    const baseH = Math.max(window.innerHeight || 0, document.documentElement.clientHeight || 0);
    const rawVvH = Math.max(220, Math.round(vv.height));
    const sat = getSafeAreaTopPx();

    const activeEl = document.activeElement;
    const inputFocused = Boolean(
      activeEl &&
      activeEl.closest &&
      activeEl.closest('#sheet-root') &&
      /^(INPUT|TEXTAREA|SELECT)$/.test(activeEl.tagName)
    );
    const isMobileViewport = (window.innerWidth < 768) || Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    const now = Date.now();
    const inputSwapActive = Boolean(app.sheet && app._v82InputSwapUntil && now < app._v82InputSwapUntil);
    const holdActive = Boolean(app.sheet && app._v82KbdHoldUntil && now < app._v82KbdHoldUntil);
    const heightDrop = baseH - rawVvH;
    const kbdOpen = isMobileViewport && Boolean(app.sheet) && (holdActive || inputSwapActive || heightDrop > 90 || (inputFocused && heightDrop > 45));

    // During Numeric -> Hebrew QWERTY keyboard swap, iOS Safari briefly reports full-screen vvH for 1-3 frames.
    // Freeze upward vvH bounce while inputSwapActive so maxCardH NEVER twitches or re-layouts!
    let effVvH = rawVvH;
    if (kbdOpen) {
      if (inputSwapActive && lastKbdVvH > 0 && rawVvH > lastKbdVvH + 60) {
        effVvH = lastKbdVvH;
      } else if (heightDrop > 90) {
        lastKbdVvH = rawVvH;
      }
    } else {
      lastKbdVvH = 0;
    }

    // Exact floating card ceiling STRICTLY above keyboard + iOS 26 liquid-glass accessory bar:
    const maxCardH = Math.max(220, effVvH - sat - 22);

    root.style.setProperty('--v82-vv-h', `${effVvH}px`);
    root.style.setProperty('--v82-vv-top', '0px');
    root.style.setProperty('--v82-kbd-maxh', `${maxCardH}px`);
    root.style.setProperty('--vv-height', `${effVvH}px`);
    root.style.setProperty('--vv-top', '0px');

    root.classList.toggle('v82-kbd-active', kbdOpen);
    if (bd) bd.classList.toggle('v82-kbd-active', kbdOpen);
    root.classList.remove('is-kbd-open');
  };

  const scheduleSyncBurst = (delays = [0, 40, 120, 260, 460]) => {
    for (const ms of delays) {
      if (ms === 0) requestAnimationFrame(syncViewport);
      else setTimeout(syncViewport, ms);
    }
  };

  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncViewport, { passive: true });
    window.visualViewport.addEventListener('scroll', () => {
      snapWindowTopIfLocked();
      syncViewport();
    }, { passive: true });
  }
  window.addEventListener('orientationchange', () => {
    cachedSat = -1;
    lastKbdVvH = 0;
    scheduleSyncBurst([120, 320]);
  }, { passive: true });

  // Atomic Input-to-Input Handoff on iOS (ALL Sheets: Home Expense + Travel Expense + All Sheets):
  // When switching directly from Amount (decimal pad) -> Title (Hebrew QWERTY), calling
  // preventDefault() + focus({ preventScroll: true }) on clean tap inside touchend bypasses
  // WebKit's native scrollRectToVisible jump and transitions keyboards in 1 atomic turn!
  let swapTapTarget = null;
  let swapTapX = 0;
  let swapTapY = 0;
  let swapTapTs = 0;

  document.addEventListener('touchstart', (e) => {
    swapTapTarget = null;
    if (!app.sheet || e.touches.length !== 1) return;
    const cand = e.target?.closest?.('button, a, select') ? null : (e.target?.closest?.('input, textarea') || e.target?.closest?.('label')?.control || null);
    const ae = document.activeElement;
    if (cand && cand !== ae && isTextLikeSheetInput(cand) && isTextLikeSheetInput(ae)) {
      swapTapTarget = cand;
      swapTapX = e.touches[0].clientX;
      swapTapY = e.touches[0].clientY;
      swapTapTs = Date.now();
      armUniversalSwapHold(480);
    }
  }, { capture: true, passive: true });

  document.addEventListener('touchend', (e) => {
    if (!swapTapTarget) return;
    const target = swapTapTarget;
    swapTapTarget = null;
    if (!app.sheet || !target.isConnected) return;
    const ch = e.changedTouches && e.changedTouches[0];
    if (!ch) return;
    const moved = Math.hypot(ch.clientX - swapTapX, ch.clientY - swapTapY);
    const elapsed = Date.now() - swapTapTs;
    if (moved >= 10 || elapsed > 420) return;
    if (document.activeElement === target) return;

    armUniversalSwapHold(480);
    if (e.cancelable) e.preventDefault();
    try {
      target.focus({ preventScroll: true });
    } catch {
      try { target.focus(); } catch {}
    }
    try {
      if (target.tagName === 'TEXTAREA' || target.type === 'text' || target.type === 'search' || target.type === 'tel') {
        const len = String(target.value || '').length;
        target.setSelectionRange(len, len);
      }
    } catch {}
    snapWindowTopIfLocked();
    syncViewport();
    scheduleSyncBurst([0, 40, 140, 300, 520]);
  }, { capture: true, passive: false });

  document.addEventListener('touchcancel', () => { swapTapTarget = null; }, { capture: true, passive: true });

  document.addEventListener('focusin', (e) => {
    if (e.target?.closest?.('#sheet-root')) {
      snapWindowTopIfLocked();
      syncViewport();
      scheduleSyncBurst([0, 40, 120, 260, 460]);
    }
  }, true);

  document.addEventListener('focusout', (e) => {
    if (e.target?.closest?.('#sheet-root')) {
      scheduleSyncBurst([80, 240, 420, 620]);
    }
  }, true);

  // Scroll-Proof Guard on iOS (v8.2.7):
  // (a) Capture-phase touchstart ALWAYS records lockTouchY/X BEFORE #sheet-root stops bubble propagation!
  // (b) Bubble-phase #sheet-root guard stops v65-hardening Pull-to-Dismiss from hijacking scroll
  //     when keyboard is open or inner .v82-sheet-body is scrolled down.
  // (c) Universal touchmove guard allows vertical scroll in ANY scrollable descendant (textarea,
  //     .cl-scroll-list, .vch-ai-diag-pre, .v82-sheet-body, .sheet-panel) and horizontal swipe
  //     in ALL app strips (.v82-cat-strip, .v82-suggest-strip, .chip-strip, .vch-filter-row, .code-box, .no-scroll).
  let lockTouchY = 0;
  let lockTouchX = 0;
  document.addEventListener('touchstart', (e) => {
    if (!app.sheet || e.touches.length !== 1) return;
    lockTouchY = e.touches[0].clientY;
    lockTouchX = e.touches[0].clientX;
  }, { capture: true, passive: true });

  const sheetRootEl = document.getElementById('sheet-root');
  if (sheetRootEl) {
    sheetRootEl.addEventListener('touchstart', (e) => {
      if (!app.sheet || e.touches.length !== 1) return;
      const body = e.target?.closest?.('.v82-sheet-body');
      const kbdOn = document.documentElement.classList.contains('v82-kbd-active');
      if (kbdOn || (body && body.scrollTop > 2)) {
        e.stopPropagation();
      }
    }, { passive: true });
  }

  document.addEventListener('touchmove', (e) => {
    if (!app.sheet || e.touches.length !== 1) return;
    const t = e.target;
    if (!t || !t.closest) return;
    if (!t.closest('#sheet-root')) return;

    const dy = e.touches[0].clientY - lockTouchY;
    const dx = e.touches[0].clientX - lockTouchX;

    // Allow horizontal scroll strips across ALL sheets (Travel + Home + Shopping + Vouchers + Settings)
    const hStrip = t.closest('.v82-cat-strip, .v82-suggest-strip, .chip-strip, .vch-filter-row, .code-box, .no-scroll');
    if (hStrip && Math.abs(dx) >= Math.abs(dy)) return;

    // Find nearest genuinely scrollable vertical container inside #sheet-root
    const findScrollable = (node) => {
      let cur = node.nodeType === 1 ? node : node.parentElement;
      const panel = cur?.closest?.('.sheet-panel');
      while (cur && cur !== document.body) {
        if (cur.matches?.('textarea, .v82-sheet-body, .cl-scroll-list, .vch-ai-diag-pre, .vch-text-paste-area, .code-box') ||
            (cur === panel && !cur.classList.contains('v82-flex-sheet'))) {
          if (cur.scrollHeight > cur.clientHeight + 2) return cur;
        }
        if (cur === panel) break;
        cur = cur.parentElement;
      }
      return null;
    };

    const scroller = findScrollable(t);
    if (scroller) {
      const atTop = scroller.scrollTop <= 0;
      const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1;
      if ((atTop && dy > 0) || (atBottom && dy < 0)) {
        if (e.cancelable) e.preventDefault();
      }
      return;
    }

    // Anywhere else inside #sheet-root (backdrop, header, footer, non-overflowing card):
    // block visualViewport rubber-band drag when keyboard is active!
    if (document.documentElement.classList.contains('v82-kbd-active')) {
      if (e.cancelable) e.preventDefault();
    }
  }, { passive: false });

  app._v82SyncViewport = syncViewport;
  app._v82RecoverViewport = () => {
    const pulse = () => {
      syncViewport();
      if (!app.sheet && !app.peekActive) {
        document.documentElement.classList.remove('v82-kbd-active', 'is-kbd-open');
        if (!app._isBodyLocked && window.scrollY < 0) window.scrollTo(0, 0);
      }
    };
    setTimeout(pulse, 60);
    setTimeout(pulse, 200);
    setTimeout(pulse, 380);
  };

  // Smooth Pull-to-Dismiss ONLY on .peek-card (sheet-panel uses native single handler in v65-hardening!)
  let dragPanel = null;
  let startY = 0;
  let startX = 0;
  let startTs = 0;
  let curDy = 0;
  let dragging = false;

  const resetPanel = (panel, closeNow = false) => {
    if (!panel) return;
    panel.classList.remove('v82-sheet-dragging');
    panel.classList.add('v82-sheet-spring');
    if (closeNow) {
      panel.style.transform = 'translate3d(0, 100%, 0)';
      setTimeout(() => {
        panel.style.transform = '';
        panel.classList.remove('v82-sheet-spring');
        app.closePeek?.();
        app._v82RecoverViewport();
      }, 150);
    } else {
      panel.style.transform = '';
      setTimeout(() => panel.classList.remove('v82-sheet-spring'), 230);
    }
  };

  document.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    const t = e.target;
    if (!t) return;
    const panel = t.closest('.peek-card');
    if (!panel) return;
    const onHandle = Boolean(t.closest('.v82-peek-handle'));
    if (!onHandle && t.closest('input, textarea, select, button, a, label')) return;
    if (!onHandle && panel.scrollTop > 2) return;
    dragPanel = panel;
    startY = e.touches[0].clientY;
    startX = e.touches[0].clientX;
    startTs = Date.now();
    curDy = 0;
    dragging = false;
  }, { passive: true });

  document.addEventListener('touchmove', (e) => {
    if (!dragPanel || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - startY;
    const dx = Math.abs(e.touches[0].clientX - startX);
    if (!dragging) {
      if (dy < 8) {
        if (dy < -8 || dx > 14) dragPanel = null;
        return;
      }
      if (dx > dy * 0.9 || dragPanel.scrollTop > 2) {
        dragPanel = null;
        return;
      }
      dragging = true;
      dragPanel.classList.remove('v82-sheet-spring');
      dragPanel.classList.add('v82-sheet-dragging');
    }
    curDy = Math.max(0, dy);
    if (e.cancelable) e.preventDefault();
    dragPanel.style.transform = `translate3d(0, ${Math.round(curDy)}px, 0)`;
  }, { passive: false });

  const endDrag = () => {
    if (!dragPanel) return;
    const panel = dragPanel;
    const wasDragging = dragging;
    const dy = curDy;
    const elapsed = Math.max(1, Date.now() - startTs);
    const velocity = dy / elapsed;
    dragPanel = null;
    dragging = false;
    curDy = 0;
    if (!wasDragging) return;
    const shouldClose = dy > 88 || (dy > 44 && velocity > 0.45);
    resetPanel(panel, shouldClose);
  };

  document.addEventListener('touchend', endDrag, { passive: true });
  document.addEventListener('touchcancel', () => {
    if (dragPanel) {
      const p = dragPanel;
      dragPanel = null;
      dragging = false;
      curDy = 0;
      resetPanel(p, false);
    }
  }, { passive: true });
}

// =========================================================================
// Main Installer: applyV82TravelFix(app)
// =========================================================================
export function applyV82TravelFix(app) {
  if (!app || app._v82TravelVersion === V82_VERSION) return;
  app._v82TravelVersion = V82_VERSION;
  app._v82TravelApplied = true;
  app._v82TravelFilter = app._v82TravelFilter || 'all';
  app._v82EditDraft = null;
  app._v82ReconcileOwner = null;

  injectTravelCss();
  warmOfflineTravelCache();
  installIOSPopupHardening(app);

  const Proto = Object.getPrototypeOf(app);

  const ensureFreshFxOnTravel = () => {
    try {
      const today = todayISO(0);
      if (app.fxCache?.fetchedAt !== today || app.fxCache?.source === 'fallback') {
        app.refreshFxRates?.(false);
      }
    } catch {}
  };

  const syncVisibleVersionEverywhere = () => {
    try {
      window.PULSE_DUO_VERSION = V82_VERSION;
      if (typeof document !== 'undefined' && document.title) {
        if (/v\d+\.\d+\.\d+/.test(document.title)) {
          document.title = document.title.replace(/v\d+\.\d+\.\d+/, `v${V82_VERSION}`);
        } else {
          document.title = `${document.title} v${V82_VERSION}`;
        }
      }
    } catch {}
  };
  syncVisibleVersionEverywhere();

  try {
    const prevSeen = localStorage.getItem('ra_v82_seen_ver') || '';
    if (prevSeen !== V82_VERSION) {
      localStorage.setItem('ra_v82_seen_ver', V82_VERSION);
      setTimeout(() => {
        app.toast?.(`✨ עודכן לגרסה v${V82_VERSION}`, 'emerald');
      }, 950);
    }
  } catch {}

  const syncSettingsVersionText = () => {
    try {
      const root = document.getElementById('sheet-root');
      if (!root) return;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (node.nodeValue && /v8\.(?:1\.\d+|2\.\d+)\b/.test(node.nodeValue)) {
          node.nodeValue = node.nodeValue.replace(/v8\.(?:1\.\d+|2\.\d+)\b/g, `v${V82_VERSION}`);
        }
      }
    } catch {}
  };

  const injectPeekHandle = () => {
    const panel = document.querySelector('#peek-root .peek-card');
    if (!panel || panel.querySelector('.v82-peek-handle')) return;
    const h = document.createElement('div');
    h.className = 'v82-peek-handle';
    h.setAttribute('aria-hidden', 'true');
    panel.insertBefore(h, panel.firstChild);
  };

  // Compute effective rate for Add/Edit Expense form (structured so header never duplicates rates!)
  const getExpenseDraftRate = (trip, draft, sum) => {
    const curr = draft.currency || trip.currency;
    if (curr === 'ILS') return { rate: 1, tag: 'בשקלים', dateTag: '', isWallet: false, isManual: false };
    const manual = parseFloat(draft.customRateStr || '0');
    if (draft.payMode === 'credit' && manual > 0) {
      return { rate: manual, tag: 'שער ידני', dateTag: '', isWallet: false, isManual: true };
    }
    if (draft.payMode === 'cash' && trip.cashMode === 'shared_pool' && curr === trip.currency) {
      const wk = (draft.paidBy === 'ronen' || draft.paidBy === 'adi') ? draft.paidBy : 'joint';
      const ow = sum?.pool?.owners?.[wk];
      if (ow && ow.remainingCents > 0 && ow.weightedRate > 0) {
        return { rate: ow.weightedRate, tag: 'שער טעינה', dateTag: '', isWallet: true, isManual: false };
      }
    }
    const fx = FxEngine.getRate(app.fxCache, curr);
    const dt = fx.date ? formatDateShortSlash(fx.date) : '';
    return { rate: fx.rate, tag: fx.isFallback ? 'משוער' : 'יומי', dateTag: dt, isWallet: false, isManual: false };
  };

  // Build reusable Credit/Cash + Payer block
  const buildPaymentControlsHtml = (prefix, trip, draft, sum) => {
    const isCash = draft.payMode === 'cash';
    const isPoolMode = trip.cashMode === 'shared_pool';
    const o = sum.pool.owners;
    const hasJointCash = isPoolMode && (o.joint.remainingCents > 0 || draft.paidBy === 'joint');
    const payerOrder = app.user === 'adi' ? ['adi', 'ronen'] : ['ronen', 'adi'];
    const showJointBtn = !isCash || hasJointCash;
    const payerBtns = showJointBtn ? [...payerOrder, 'joint'] : payerOrder;

    const totalCashTag = isPoolMode
      ? `<span class="v82-pay-tab-sub mono">(${formatForeign(sum.pool.remainingCents, trip.currency)})</span>`
      : '';

    const payerHtml = payerBtns.map(k => {
      const active = draft.paidBy === k;
      const aCls = active ? (k === 'ronen' ? 'is-ronen-active' : k === 'adi' ? 'is-adi-active' : 'is-joint-active') : '';
      let sub = '';
      if (isCash && isPoolMode) {
        const rem = o[k]?.remainingCents || 0;
        sub = `<span class="vp-sub mono">${rem > 0 ? formatForeign(rem, trip.currency) : `${formatForeign(0, trip.currency)} (לא נטען)`}</span>`;
      } else if (!isCash && k === 'joint') {
        sub = `<span class="vp-sub">ללא החזר</span>`;
      }
      return `<button type="button" data-act="${prefix}-payer" data-val="${k}" tabindex="-1" class="v82-payer-btn ${aCls}"><span class="vp-main">${getPayerBtnLabel(k, app.user)}</span>${sub}</button>`;
    }).join('');

    return `
      <div class="v82-pay-toggle" role="tablist" aria-label="אמצעי תשלום">
        <button type="button" data-act="${prefix}-paymode" data-val="credit" tabindex="-1" class="v82-pay-tab ${!isCash ? 'is-credit-active' : ''}">💳 אשראי</button>
        <button type="button" data-act="${prefix}-paymode" data-val="cash" tabindex="-1" class="v82-pay-tab ${isCash ? 'is-cash-active' : ''}">💵 מזומן ${totalCashTag}</button>
      </div>
      <div class="v82-payer-row ${payerBtns.length === 2 ? 'cols-2' : ''}">
        ${payerHtml}
      </div>
    `;
  };

  // Build 1-Tap Inline Split Strip (NO hidden drawer needed for 99% of splits!)
  const buildInlineSplitHtml = (prefix, draft) => {
    const isJointCard = draft.payMode !== 'cash' && draft.paidBy === 'joint';
    if (isJointCard) return '';
    const wf = draft.whoFor || 'both';
    return `
      <div class="v82-split-pills" role="group" aria-label="חלוקת ההוצאה">
        <button type="button" data-act="${prefix}-whofor" data-val="both" tabindex="-1" class="v82-split-pill ${wf === 'both' ? 'is-active' : ''}">⚖️ חצי-חצי</button>
        <button type="button" data-act="${prefix}-whofor" data-val="ronen" tabindex="-1" class="v82-split-pill ${wf === 'ronen' ? 'is-active' : ''}">👨🏻‍💻 רק רונן</button>
        <button type="button" data-act="${prefix}-whofor" data-val="adi" tabindex="-1" class="v82-split-pill is-adi ${wf === 'adi' ? 'is-active' : ''}">👩🏻 רק עדי</button>
        <button type="button" data-act="${prefix}-whofor" data-val="custom" tabindex="-1" class="v82-split-pill ${wf === 'custom' ? 'is-active' : ''}">✏️ ₪</button>
      </div>
      <div id="${prefix}-custom-wrap" class="v82-custom-drawer ${wf === 'custom' ? '' : 'hidden'}">
        <div class="grid-2">
          <label><span class="lbl">👨🏻‍💻 חלק רונן (₪)</span><input type="number" step="0.01" inputmode="decimal" id="${prefix}-custom-ronen" value="${esc(draft.customRonenStr || '')}" class="field field-sm mono" /></label>
          <label><span class="lbl">👩🏻 חלק עדי (₪)</span><input type="number" step="0.01" inputmode="decimal" id="${prefix}-custom-adi" value="${esc(draft.customAdiStr || '')}" class="field field-sm mono" /></label>
        </div>
        <div id="${prefix}-custom-sum-hint" class="mono" style="font-size:11px;color:var(--text-2);font-weight:700"></div>
      </div>
    `;
  };

  const getTripTitleSuggestions = (queryStr = '', tripId = '') => {
    const q = String(queryStr || '').trim().toLowerCase();
    const map = new Map();
    const upsert = (t, cat, score, learned) => {
      const clean = String(t || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      const prev = map.get(key);
      if (!prev) {
        map.set(key, { t: clean, cat: cat || inferTripCategory(clean, 'food'), score, learned });
      } else {
        prev.score += score;
        if (learned) {
          prev.learned = true;
          if (cat) prev.cat = cat;
        }
      }
    };

    // 1. Learned from actual saved trip expenses (active trip boosted!)
    const allExps = Array.isArray(app.tripExpensesList) ? app.tripExpensesList : [];
    for (const e of allExps) {
      if (!e || e.entryType !== 'expense' || !e.title) continue;
      const boost = e.tripId === tripId ? 24 : 12;
      upsert(e.title, e.category || inferTripCategory(e.title, 'food'), boost, true);
    }

    // 2. Learned from persisted local history
    for (const h of loadTripTitleHistory()) {
      upsert(h.t, h.cat || inferTripCategory(h.t, 'food'), Math.min(40, (Number(h.n) || 1) * 8), true);
    }

    // 3. Curated travel bank (fallback & cold-start essentials)
    TRIP_TITLE_BANK.forEach((item, idx) => {
      upsert(item.t, item.cat, Math.max(1, 14 - Math.floor(idx / 4)), false);
    });

    const out = [];
    for (const item of map.values()) {
      const low = item.t.toLowerCase();
      if (!q) {
        out.push({ ...item, rank: item.score + (item.learned ? 40 : 0) });
      } else {
        if (low === q) continue;
        let matchBonus = 0;
        if (low.startsWith(q)) matchBonus = 120;
        else if (low.split(/[\s/,-]+/).some(w => w.startsWith(q))) matchBonus = 80;
        else if (low.includes(q)) matchBonus = 40;
        else continue;
        out.push({ ...item, rank: matchBonus + item.score + (item.learned ? 25 : 0) });
      }
    }
    out.sort((a, b) => b.rank - a.rank);
    return out.slice(0, q ? 8 : 10);
  };

  const buildSuggestChipsHtml = (queryStr = '', tripId = '') => {
    const items = getTripTitleSuggestions(queryStr, tripId);
    return items.map(it => {
      const ico = (TRIP_CATEGORIES[it.cat] || TRIP_CATEGORIES.other).icon;
      const cls = it.learned ? 'v82-suggest-chip is-learned' : 'v82-suggest-chip';
      return `<button type="button" data-act="v82-te-suggest" data-val="${esc(it.t)}" data-cat="${esc(it.cat)}" tabindex="-1" class="${cls}"><span>${ico}</span><span>${highlightMatchHtml(it.t, queryStr)}</span></button>`;
    }).join('');
  };

  const refreshTeSuggestStrip = () => {
    const td = app.tripExpenseDraft;
    const strip = document.getElementById('te-suggest-strip');
    if (!td || !strip) return;
    if (!td.titleFocused || td.calcExpanded || td.suggestDismissed) {
      strip.classList.add('hidden');
      return;
    }
    const html = buildSuggestChipsHtml(td.title || '', td.tripId || '');
    strip.innerHTML = html;
    strip.classList.toggle('hidden', !html);
  };

  const syncTeCatBadge = () => {
    const td = app.tripExpenseDraft;
    const badge = document.getElementById('te-cat-badge');
    if (!td || !badge) return;
    const cat = TRIP_CATEGORIES[td.category] || TRIP_CATEGORIES.food;
    badge.textContent = cat.icon;
    badge.title = `קטגוריה: ${cat.label} (לחץ לשינוי)`;
    badge.classList.toggle('is-active', Boolean(td.catExpanded));
  };

  // -----------------------------------------------------------------------
  // 1. Travel Views Override (Hub, Expenses, Balance, Cash Wallets)
  // -----------------------------------------------------------------------
  Proto.buildTravelHubView = function (trip, sum) {
    ensureFreshFxOnTravel();
    const trips = this.tripsList;
    const fxInfo = FxEngine.getRate(this.fxCache, trip.currency);
    const balCopy = this.getPersonalBalanceCopy({ balanceAgorot: sum.balanceAgorot, openPersonal: sum.expenseOnly }, true);
    const wTone = sum.balanceAgorot > 0 ? 'is-owed-ronen' : sum.balanceAgorot < 0 ? 'is-owed-adi' : '';
    const openTripTasks = this.tasksList
      .filter(t => t.category === 'trip' && !t.done && (!t.tripId || t.tripId === trip.id))
      .sort((a, b) => ((a.dueDate || '9999-99-99') + (a.dueTime || '23:59')).localeCompare((b.dueDate || '9999-99-99') + (b.dueTime || '23:59')));
    const nextTripTask = openTripTasks[0];
    const budgetAgorot = Math.round((Number(trip.budgetILS) || 0) * 100);
    const budgetPct = budgetAgorot > 0 ? Math.min(100, Math.round((sum.totalCostAgorot / budgetAgorot) * 100)) : 0;
    const budgetOver = budgetAgorot > 0 && sum.totalCostAgorot > budgetAgorot;
    const expSub = sum.dailyAvgAgorot > 0
      ? `📅 ${formatILS(sum.dailyAvgAgorot)} ליום${sum.preTripCostAgorot > 0 ? ` • מראש ${formatILS(sum.preTripCostAgorot)}` : ''}`
      : (sum.expenseOnly.length ? `${sum.expenseOnly.length} הוצאות רשומות` : 'מוכן להוצאה הראשונה');
    const avMode = this.activeVoice?.mode || '';
    const statusLabel = trip.status === 'planning' ? '🗓️ מתוכנן • ' : trip.status === 'archived' ? '📦 ארכיון • ' : '';
    const poolEmpty = sum.pool.remainingCents <= 0 && sum.pool.depositedCents === 0;
    const poolSub = formatPoolOwnerSnippet(trip, sum, this.user);
    const bb = sum.balanceBreakdown || {};
    const balSub = sum.balanceAgorot === 0
      ? (sum.pool.remainingCents > 0 ? 'מזומן שלא נוצל לא יוצר חוב' : 'אין חובות פתוחים בטיול')
      : [
          bb.personalDirectAgorot ? `אשראי ${formatILS(Math.abs(bb.personalDirectAgorot))}` : '',
          bb.poolUsageAgorot ? `מזומן ${formatILS(Math.abs(bb.poolUsageAgorot))}` : ''
        ].filter(Boolean).join(' • ') || 'רק על הוצאות שבוזבזו';

    return `
      <div id="travel-view-hub" class="v82-travel-wrap" data-key="travel-hub">
        <section class="hub-greeting">
          <div style="min-width:0;flex:1">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
              <h1 class="truncate">✈️ ${esc(trip.name)}</h1>
              ${trips.length > 1 ? `<select id="trip-select-active" class="cat-select" style="padding:4px 8px;max-width:130px" aria-label="החלף טיול">${trips.map(tr => `<option value="${tr.id}" ${tr.id === trip.id ? 'selected' : ''}>${tr.status === 'active' ? '🟢 ' : tr.status === 'planning' ? '🗓️ ' : '📦 '}${esc(tr.name)}</option>`).join('')}</select>` : ''}
            </div>
            <div style="display:flex;align-items:center;gap:5px;margin-top:5px;flex-wrap:wrap">
              <button type="button" data-act="open-fx-converter" data-curr="${trip.currency}" class="travel-fx-chip mono">${statusLabel}1 ${getCurrSym(trip.currency)} = ₪${formatRateDisplay(fxInfo.rate)} ${fxInfo.date ? `• ${formatDateShortSlash(fxInfo.date)}` : ''} 💱</button>
              <button type="button" data-act="refresh-fx" class="travel-fx-chip" style="padding:5px 7px" title="רענן שער יומי">🔄</button><span class="v82-ver-pill mono">v${V82_VERSION}</span>
            </div>
          </div>
          <div style="display:flex;gap:5px;flex-shrink:0">
            <button type="button" data-act="open-trip-settings" data-id="${trip.id}" class="btn-soft" style="padding:7px 10px;font-size:11px">⚙️ ניהול</button>
            <button type="button" data-act="open-sheet" data-sheet="trip-create" class="btn-soft" style="padding:7px 9px;font-size:11px">+ טיול</button>
          </div>
        </section>
        ${this.buildTileVoiceBanner()}
        <section class="hub-grid">
          <div class="hub-tile tile-travel" data-act="travel-view" data-view="expenses" data-peek="travel-expenses" role="button" tabindex="0">
            <div class="hub-tile-top"><div class="hub-ico">✈️</div><span class="hub-tile-arrow">להוצאות ←</span></div>
            <div><div class="hub-label">הוצאות הטיול</div><div class="hub-kpi mono">${formatILS(sum.totalCostAgorot)}</div><div class="hub-sub truncate" style="margin-top:4px">${esc(expSub)}</div></div>
            <div class="hub-cta-row">
              <button type="button" data-act="open-trip-expense" data-id="${trip.id}" class="hub-cta-btn">+ הוצאה</button>
              <button type="button" data-act="tile-voice" data-vmode="tile-trip-expense" data-id="${trip.id}" class="hub-mic-btn ${avMode === 'tile-trip-expense' ? 'is-listening' : ''}">${avMode === 'tile-trip-expense' ? '⏹️' : '🎤'}</button>
            </div>
          </div>
          <div class="hub-tile tile-wallet ${wTone}" data-act="travel-view" data-view="balance" data-peek="travel-balance" role="button" tabindex="0">
            <div class="hub-tile-top"><div class="hub-ico">💸</div><span class="hub-tile-arrow">לפירוט ←</span></div>
            <div><div class="hub-label">${esc(sum.balanceAgorot === 0 ? 'מאזן הטיול' : balCopy.label)}</div><div class="hub-kpi mono">${esc(balCopy.kpi)}</div><div class="hub-sub truncate" style="margin-top:4px">${esc(balSub)}</div></div>
            ${sum.balanceAgorot !== 0 ? `<button type="button" data-act="open-trip-settle" data-id="${trip.id}" class="hub-cta-btn">🤝 סגור חשבון</button>` : `<button type="button" data-act="wa-share-trip" data-id="${trip.id}" class="hub-cta-btn">📲 סיכום טיול</button>`}
          </div>
          ${trip.cashMode === 'shared_pool' ? `
            <div class="hub-tile tile-pool" data-act="travel-view" data-view="pool" data-peek="travel-pool" role="button" tabindex="0">
              <div class="hub-tile-top"><div class="hub-ico">💵</div><span class="hub-tile-arrow">למזומן ←</span></div>
              <div>
                <div class="hub-label">מזומן זמין (${getCurrSym(trip.currency)})</div>
                <div class="hub-kpi mono">${formatForeign(sum.pool.remainingCents, trip.currency)}</div>
                <div class="hub-sub truncate mono" style="margin-top:4px">${esc(poolSub)}</div>
              </div>
              <div class="hub-cta-row">
                ${poolEmpty
                  ? `<button type="button" data-act="open-trip-deposit" data-id="${trip.id}" class="hub-cta-btn">+ טען מזומן</button>`
                  : `<button type="button" data-act="open-trip-expense-pool" data-id="${trip.id}" class="hub-cta-btn">💵 במזומן</button>`}
                <button type="button" data-act="tile-voice" data-vmode="tile-trip-pool" data-id="${trip.id}" class="hub-mic-btn ${avMode === 'tile-trip-pool' ? 'is-listening' : ''}">${avMode === 'tile-trip-pool' ? '⏹️' : '🎤'}</button>
              </div>
            </div>
          ` : `
            <div class="hub-tile tile-pool" data-act="travel-view" data-view="pool" data-peek="travel-pool" role="button" tabindex="0">
              <div class="hub-tile-top"><div class="hub-ico">👛</div><span class="hub-tile-arrow">לפירוט ←</span></div>
              <div><div class="hub-label">מזומן אישי</div><div class="hub-kpi mono">${formatILS(sum.byMethod.personal_cash || 0)}</div><div class="hub-sub truncate" style="margin-top:4px">כל אחד משלם משלו (במאזן)</div></div>
              <div class="hub-cta-row">
                <button type="button" data-act="open-trip-expense-pcash" data-id="${trip.id}" class="hub-cta-btn">💵 מזומן</button>
                <button type="button" data-act="tile-voice" data-vmode="tile-trip-pcash" data-id="${trip.id}" class="hub-mic-btn ${avMode === 'tile-trip-pcash' ? 'is-listening' : ''}">${avMode === 'tile-trip-pcash' ? '⏹️' : '🎤'}</button>
              </div>
            </div>
          `}
          <div class="hub-tile tile-tasks" data-act="travel-view" data-view="tasks" data-peek="travel-tasks" role="button" tabindex="0">
            <div class="hub-tile-top"><div class="hub-ico">🧳</div><span class="hub-tile-arrow">למשימות ←</span></div>
            <div><div class="hub-label">משימות לטיול</div><div class="hub-kpi mono">${openTripTasks.length ? `${openTripTasks.length} פתוחות` : 'הכל מוכן ✨'}</div><div class="hub-sub truncate" style="margin-top:4px">${nextTripTask ? `🔔 ${nextTripTask.dueDate ? formatShortHebDate(nextTripTask.dueDate) + ' • ' : ''}${esc(nextTripTask.title)}` : 'צ׳ק-אין, ביטוח, הזמנות וציוד'}</div></div>
            <div class="hub-cta-row">
              <button type="button" data-act="open-trip-task" class="hub-cta-btn">+ משימה</button>
              <button type="button" data-act="tile-voice" data-vmode="tile-trip-task" data-id="${trip.id}" class="hub-mic-btn ${avMode === 'tile-trip-task' ? 'is-listening' : ''}">${avMode === 'tile-trip-task' ? '⏹️' : '🎤'}</button>
            </div>
          </div>
        </section>
        ${budgetAgorot > 0 ? `<section class="travel-mini-budget"><div style="display:flex;justify-content:space-between;font-size:12px;font-weight:800"><span>🎯 תקציב יעד: ${formatILS(budgetAgorot)}</span><span class="mono" style="color:${budgetOver ? 'var(--rose)' : 'var(--teal)'}">${Math.round((sum.totalCostAgorot / budgetAgorot) * 100)}% ${budgetOver ? '(חריגה!)' : `(נשארו ${formatILS(budgetAgorot - sum.totalCostAgorot)})`}</span></div><div class="travel-mini-bar"><div class="travel-mini-fill ${budgetOver ? 'over' : ''}" style="width:${budgetPct}%"></div></div></section>` : ''}
        <section class="travel-util-bar">
          <button type="button" data-act="open-fx-converter" data-curr="${trip.currency}" class="travel-util-btn">💱 ממיר מט״ח מהיר</button>
          <button type="button" data-act="open-trip-finish" data-id="${trip.id}" class="travel-util-btn is-finish">${trip.status === 'archived' ? '📊 סיכום טיול' : '🏁 סיים וסכם טיול'}</button>
        </section>
      </div>
    `;
  };

  Proto.buildTravelExpensesSubView = function (trip, sum) {
    const flt = this._v82TravelFilter || 'all';
    const matchFilter = (e) => {
      if (flt === 'card') return e.paymentMethod === 'personal_card';
      if (flt === 'pool') return e.paymentMethod === 'shared_pool' || e.paymentMethod === 'personal_cash';
      if (flt === 'joint') return e.paymentMethod === 'joint_card';
      return true;
    };
    const filteredDays = sum.dayGroups
      .map(dg => {
        const items = dg.items.filter(matchFilter);
        const total = items.reduce((s, x) => s + (sum.entryMeta?.get(x.id)?.effectiveCostAg ?? x.amountAgorot), 0);
        return { ...dg, items, totalAgorot: total };
      })
      .filter(dg => dg.items.length > 0);
    const filteredPre = sum.preTripItems.filter(matchFilter);
    const filteredPreTotal = filteredPre.reduce((s, x) => s + (sum.entryMeta?.get(x.id)?.effectiveCostAg ?? x.amountAgorot), 0);
    const totalCat = Object.values(sum.byCategory).reduce((a, b) => a + b, 0) || 1;
    const cats = Object.entries(sum.byCategory).sort((a, b) => b[1] - a[1]);

    return `
      <div id="travel-view-expenses" class="v82-travel-wrap" data-key="travel-expenses">
        <section class="travel-subhead">
          <button type="button" data-act="travel-view" data-view="hub" class="travel-back-btn">→ ${esc(trip.name)}</button>
          <strong style="font-size:15px">✈️ הוצאות לפי ימים</strong>
          <div style="display:flex;gap:5px">
            <button type="button" data-act="export-trip-csv" data-id="${trip.id}" class="btn-soft" style="padding:7px 9px;font-size:11.5px" title="ייצוא ל-Google Sheets">📊 CSV</button>
            <button type="button" data-act="open-trip-expense" data-id="${trip.id}" class="btn-primary" style="padding:7px 11px;font-size:12px">+ הוצאה</button>
          </div>
        </section>
        <section class="grid-3">
          <div class="card" style="padding:10px;text-align:center"><div style="font-size:11px;color:var(--text-2);font-weight:700">✈️ מראש</div><div class="mono" style="font-size:14px;font-weight:900;margin-top:2px">${formatILS(sum.preTripCostAgorot)}</div></div>
          <div class="card" style="padding:10px;text-align:center"><div style="font-size:11px;color:var(--text-2);font-weight:700">🌍 שוטף</div><div class="mono" style="font-size:14px;font-weight:900;margin-top:2px">${formatILS(sum.onTripCostAgorot)}</div></div>
          <div class="card" style="padding:10px;text-align:center"><div style="font-size:11px;color:var(--text-2);font-weight:700">📅 ליום</div><div class="mono" style="font-size:14px;font-weight:900;margin-top:2px;color:var(--teal)">${sum.dailyAvgAgorot > 0 ? formatILS(sum.dailyAvgAgorot) : '—'}</div></div>
        </section>
        <section class="v82-filter-strip">
          <button type="button" data-act="v82-travel-filter" data-val="all" class="v82-filter-pill ${flt === 'all' ? 'is-active' : ''}">הכל (${sum.expenseOnly.length})</button>
          <button type="button" data-act="v82-travel-filter" data-val="card" class="v82-filter-pill ${flt === 'card' ? 'is-active' : ''}">💳 אשראי</button>
          <button type="button" data-act="v82-travel-filter" data-val="pool" class="v82-filter-pill ${flt === 'pool' ? 'is-active' : ''}">💵 מזומן</button>
          <button type="button" data-act="v82-travel-filter" data-val="joint" class="v82-filter-pill ${flt === 'joint' ? 'is-active' : ''}">🏦 משותף</button>
        </section>
        <div class="stack-md">
          ${filteredDays.map(dg => `<section><div class="trip-day-head"><span>📅 ${esc(dg.label)}</span><span class="mono" style="color:var(--text-1)">${formatILS(dg.totalAgorot)}</span></div><div class="stack-sm">${dg.items.map(e => this.buildTripExpenseRow(e, sum)).join('')}</div></section>`).join('')}
          ${filteredPre.length ? `<section><div class="trip-day-head" style="color:var(--indigo)"><span>✈️ הזמנות ששולמו מראש (${filteredPre.length})</span><span class="mono">${formatILS(filteredPreTotal)}</span></div><div class="stack-sm">${filteredPre.map(e => this.buildTripExpenseRow(e, sum)).join('')}</div></section>` : ''}
          ${!filteredDays.length && !filteredPre.length ? `<div class="card empty-box"><div style="font-size:32px">✈️</div><strong>${sum.expenseOnly.length ? 'אין הוצאות בסינון שנבחר' : `עדיין אין הוצאות בטיול "${esc(trip.name)}"`}</strong></div>` : ''}
        </div>
        ${cats.length ? `<section class="card" style="padding:14px;display:flex;flex-direction:column;gap:8px"><div style="display:flex;justify-content:space-between;font-size:12px"><strong>📊 חלוקת הוצאות הטיול</strong><span class="mono" style="color:var(--text-2);font-weight:700">סה״כ: ${formatILS(sum.totalCostAgorot)}</span></div><div class="cat-bar">${cats.map(([cid, v]) => `<div style="width:${(v / totalCat) * 100}%;background:${(TRIP_CATEGORIES[cid] || TRIP_CATEGORIES.other).color}"></div>`).join('')}</div><div style="display:flex;flex-wrap:wrap;gap:6px 12px;font-size:11px;color:var(--text-2)">${cats.map(([cid, v]) => { const c = TRIP_CATEGORIES[cid] || TRIP_CATEGORIES.other; return `<span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${c.color};margin-left:4px"></span>${c.icon} ${c.label}: <strong class="mono" style="color:var(--text-1)">${formatILS(v)}</strong></span>`; }).join('')}</div></section>` : ''}
      </div>
    `;
  };

  Proto.buildTravelBalanceSubView = function (trip, sum) {
    const heroCls = sum.balanceAgorot === 0 ? 'hero-balanced' : sum.balanceAgorot > 0 ? 'hero-ronen-owed' : 'hero-adi-owed';
    const balCopy = this.getPersonalBalanceCopy({ balanceAgorot: sum.balanceAgorot, openPersonal: sum.expenseOnly }, true);
    const impactList = [...sum.entries].reverse().filter(e => TravelFinanceEngine.entryDelta(e, sum) !== 0 || e.entryType === 'settlement');
    const bb = sum.balanceBreakdown || { personalDirectAgorot: 0, poolUsageAgorot: 0, poolCloseoutAgorot: 0, settlementAgorot: 0 };
    const pDir = formatDeltaForUser(bb.personalDirectAgorot, this.user);
    const poolDir = formatDeltaForUser(bb.poolUsageAgorot, this.user);
    const closeSettle = (bb.poolCloseoutAgorot || 0) + (bb.settlementAgorot || 0);
    const csDir = formatDeltaForUser(closeSettle, this.user);
    const totDir = formatDeltaForUser(sum.balanceAgorot, this.user);

    return `
      <div id="travel-view-balance" class="v82-travel-wrap" data-key="travel-balance">
        <section class="travel-subhead">
          <button type="button" data-act="travel-view" data-view="hub" class="travel-back-btn">→ ${esc(trip.name)}</button>
          <strong style="font-size:15px">💸 מאזן הטיול</strong>
          <button type="button" data-act="wa-share-trip" data-id="${trip.id}" class="btn-emerald" style="padding:7px 11px;font-size:12px">📲 סיכום</button>
        </section>
        <section class="hero-wallet ${heroCls}">
          <div>
            <div style="font-size:13px;font-weight:800;opacity:.95">${esc(balCopy.headline)}</div>
            <div class="mono" style="font-size:32px;font-weight:900;margin-top:2px;line-height:1.1">${sum.balanceAgorot === 0 ? '₪0' : formatILS(Math.abs(sum.balanceAgorot))}</div>
            <div style="font-size:11px;opacity:.88;margin-top:4px">מאזן עצמאי לטיול "${esc(trip.name)}" — רק על הוצאות שכבר בוזבזו</div>
          </div>
          <div class="grid-2">
            ${sum.balanceAgorot !== 0 ? `<button type="button" data-act="open-trip-settle" data-id="${trip.id}" style="background:rgba(255,255,255,0.22);color:#fff;padding:10px;border-radius:12px;font-size:12px;font-weight:800">🤝 סגור חשבון טיול</button>` : `<button type="button" data-act="open-trip-finish" data-id="${trip.id}" style="background:rgba(255,255,255,0.22);color:#fff;padding:10px;border-radius:12px;font-size:12px;font-weight:800">${trip.status === 'archived' ? '📊 סיכום טיול' : '🏁 סיים וסכם טיול'}</button>`}
            <button type="button" data-act="wa-share-trip" data-id="${trip.id}" style="background:#10b981;color:#fff;padding:10px;border-radius:12px;font-size:12px;font-weight:800">📲 שלח סיכום לביט</button>
          </div>
          <div class="hero-stats">
            <div class="hero-stat-box">💳 אשראי אישי<strong class="mono">${formatILS(sum.byMethod.personal_card || 0)}</strong></div>
            <div class="hero-stat-box">💵 מזומן שנוצל<strong class="mono">${formatILS((sum.byMethod.shared_pool || 0) + (sum.byMethod.personal_cash || 0))}</strong></div>
            <div class="hero-stat-box">🏦 משותף<strong class="mono">${formatILS(sum.byMethod.joint_card || 0)}</strong></div>
          </div>
        </section>

        <section class="v82-eq-card">
          <div class="v82-eq-title"><span>🧮 איך הגענו למאזן?</span><span style="font-size:10.5px;opacity:.75">חישוב שקוף באגורות</span></div>
          <div class="v82-eq-row"><span>💳 הוצאות אשראי אישי</span><span class="v82-eq-val mono ${pDir.cls}">${esc(pDir.text)}</span></div>
          ${trip.cashMode === 'shared_pool' ? `<div class="v82-eq-row"><span>💵 הוצאות במזומן</span><span class="v82-eq-val mono ${poolDir.cls}">${esc(poolDir.text)}</span></div>` : ''}
          ${closeSettle !== 0 ? `<div class="v82-eq-row"><span>🏁 סגירת עודף / העברות</span><span class="v82-eq-val mono ${csDir.cls}">${esc(csDir.text)}</span></div>` : ''}
          ${trip.cashMode === 'shared_pool' && sum.pool.remainingCents > 0 ? `<div class="v82-eq-row is-muted"><span>💡 מזומן שלא נוצל (${formatForeign(sum.pool.remainingCents, trip.currency)})</span><span class="mono">לא מחושב כחוב</span></div>` : ''}
          <div class="v82-eq-row is-total"><span>= מאזן סופי</span><span class="v82-eq-val mono ${totDir.cls}">${esc(totDir.text)}</span></div>
        </section>

        <section class="stack-sm">
          <div class="group-head" style="color:var(--indigo)"><span>🧾 תנועות שמרכיבות את המאזן (${impactList.length})</span></div>
          ${impactList.length ? impactList.map(e => this.buildTripExpenseRow(e, sum)).join('') : `<div class="card empty-box"><div style="font-size:30px">🤝</div><strong>הכל מאוזן!</strong><span style="font-size:12px;color:var(--text-2)">מזומן שנטען ייכנס למאזן רק אחרי שתשלמו ממנו בפועל.</span></div>`}
        </section>
      </div>
    `;
  };

  Proto.buildTravelPoolSubView = function (trip, sum) {
    if (trip.cashMode !== 'shared_pool') {
      const cashList = sum.expenseOnly.filter(e => e.paymentMethod === 'personal_cash');
      return `
        <div id="travel-view-pool" class="v82-travel-wrap" data-key="travel-pool">
          <section class="travel-subhead"><button type="button" data-act="travel-view" data-view="hub" class="travel-back-btn">→ ${esc(trip.name)}</button><strong style="font-size:15px">👛 מזומן אישי</strong><button type="button" data-act="open-trip-expense-pcash" data-id="${trip.id}" class="btn-primary" style="padding:7px 11px;font-size:12px;background:var(--amber)">+ במזומן</button></section>
          <section class="card" style="padding:14px;display:flex;justify-content:space-between;align-items:center;gap:10px"><div><div style="font-size:12px;color:var(--text-2);font-weight:700">סה״כ הוצאות במזומן אישי</div><div class="mono" style="font-size:24px;font-weight:900;margin-top:2px">${formatILS(sum.byMethod.personal_cash || 0)}</div></div><button type="button" data-act="open-trip-settings" data-id="${trip.id}" class="btn-soft">⚙️ עבור למעקב מזומן</button></section>
          <div class="stack-sm">${cashList.length ? cashList.map(e => this.buildTripExpenseRow(e, sum)).join('') : `<div class="card empty-box"><div style="font-size:30px">👛</div><strong>אין עדיין הוצאות במזומן אישי</strong></div>`}</div>
        </div>
      `;
    }
    const poolHistory = [...sum.entries].reverse().filter(e => e.entryType === 'pool_deposit' || e.entryType === 'pool_refund' || e.paymentMethod === 'shared_pool');
    const o = sum.pool.owners;
    const hasJoint = (o.joint.depositedCents > 0 || o.joint.remainingCents > 0);
    const chipsHtml = buildWalletChipsHtml(trip, sum, this.user);

    const buildOwnerCard = (key, cls) => {
      const ow = o[key];
      return `
        <div class="v82-owner-card ${cls}">
          <div class="v82-owner-head"><span>${getOwnerShortLabel(key, this.user)}</span><span class="mono" style="font-size:10px;opacity:.85">₪${formatRateDisplay(ow.weightedRate)}</span></div>
          <div class="v82-owner-rem mono">${formatForeign(ow.remainingCents, trip.currency)}</div>
          <div class="v82-owner-meta mono">נטען ${formatForeign(ow.depositedCents, trip.currency)} • נוצל ${formatForeign(ow.spentCents, trip.currency)}</div>
          <div class="v82-owner-meta mono" style="color:var(--teal)">שווי נותר ≈ ${formatILS(ow.remainingAgorot)}</div>
        </div>
      `;
    };

    const overdraftNotices = ['ronen', 'adi', 'joint']
      .filter(k => (o[k]?.overdraftCents || 0) > 0)
      .map(k => `${getOwnerShortLabel(k, this.user)}: ${formatForeign(o[k].overdraftCents, trip.currency)} מעבר ליתרה שנטענה`);

    return `
      <div id="travel-view-pool" class="v82-travel-wrap" data-key="travel-pool">
        <section class="travel-subhead">
          <button type="button" data-act="travel-view" data-view="hub" class="travel-back-btn">→ ${esc(trip.name)}</button>
          <strong style="font-size:15px">💵 מזומן בטיול</strong>
          <button type="button" data-act="open-trip-expense-pool" data-id="${trip.id}" class="btn-primary" style="padding:7px 11px;font-size:12px;background:var(--teal, #0d9488)">+ במזומן</button>
        </section>

        <section class="trip-pool-bar">
          <div class="trip-pool-top">
            <div style="width:100%">
              <div style="font-size:12px;font-weight:900;color:var(--teal)">💵 סה״כ מזומן זמין (${getCurrSym(trip.currency)})</div>
              <div class="mono" style="font-size:27px;font-weight:900;margin-top:2px;line-height:1.15">${formatForeign(sum.pool.remainingCents, trip.currency)} <span style="font-size:13px;font-weight:700;color:var(--text-2)">מתוך ${formatForeign(sum.pool.depositedCents, trip.currency)}</span></div>
              ${chipsHtml}
              <div style="font-size:11px;color:var(--text-2);margin-top:6px">שער טעינה משוקלל: <strong class="mono">₪${formatRateDisplay(sum.pool.weightedRate)}</strong> • שווי נותר: <strong class="mono">${formatILS(sum.pool.remainingAgorot)}</strong></div>
            </div>
          </div>
          <div class="trip-pool-actions">
            <button type="button" data-act="open-trip-deposit" data-id="${trip.id}" class="mini-act indigo" style="flex:1;justify-content:center;padding:9px">+ טען מזומן</button>
            <button type="button" data-act="open-trip-reconcile" data-id="${trip.id}" class="mini-act" style="flex:1;justify-content:center;padding:9px">⚖️ ספירת מזומן</button>
            ${sum.pool.remainingCents > 0 ? `<button type="button" data-act="open-trip-closeout" data-id="${trip.id}" class="mini-act emerald" style="flex:1;justify-content:center;padding:9px">🏁 סגירת עודף</button>` : ''}
          </div>
        </section>

        ${overdraftNotices.length ? `<div class="v82-overdraft-warn">⚠️ שולם במזומן מעבר למה שנטען (${esc(overdraftNotices.join(' • '))}) — היתרה נשארה 0 והחוב חושב לפי שער היום. אפשר לטעון מזומן כדי לדייק את השער.</div>` : ''}

        ${sum.pool.depositedCents > 0 ? `
          <details class="v82-wallet-details">
            <summary><span>📊 פירוט ארנקים ושערי טעינה</span><span style="font-size:11px;opacity:.8">הצג ▾</span></summary>
            <div class="v82-pool-owners-grid ${hasJoint ? 'has-joint' : ''}">
              ${buildOwnerCard(this.user === 'adi' ? 'adi' : 'ronen', this.user === 'adi' ? 'is-adi' : 'is-ronen')}
              ${buildOwnerCard(this.user === 'adi' ? 'ronen' : 'adi', this.user === 'adi' ? 'is-ronen' : 'is-adi')}
              ${hasJoint ? buildOwnerCard('joint', 'is-joint') : ''}
            </div>
          </details>
        ` : ''}

        <div class="v82-pool-rule-banner">💡 טעינת מזומן לא יוצרת חוב — החוב נוצר רק כשמשלמים בפועל במזומן, ויורד ישירות מארנק מי ששילם לפי שער יום הטעינה.</div>

        <section class="stack-sm">
          <div class="group-head" style="color:var(--teal)"><span>📜 תנועות מזומן (${poolHistory.length})</span></div>
          ${poolHistory.length ? poolHistory.map(e => this.buildTripExpenseRow(e, sum)).join('') : `<div class="card empty-box"><div style="font-size:30px">💵</div><strong>עדיין לא נטען מזומן</strong><button type="button" data-act="open-trip-deposit" data-id="${trip.id}" class="btn-primary" style="margin-top:8px">+ טען מזומן לטיול</button></div>`}
        </section>
      </div>
    `;
  };

  const origBuildTravelTasksSubView = Proto.buildTravelTasksSubView;
  if (typeof origBuildTravelTasksSubView === 'function') {
    Proto.buildTravelTasksSubView = function (trip) {
      return `<div id="travel-view-tasks" class="v82-travel-wrap" data-key="travel-tasks">${origBuildTravelTasksSubView.call(this, trip)}</div>`;
    };
  }

  // Non-invasive Home Screen Travel Tile wording update (preserves Vouchers & Calendar tiles intact)
  const origBuildHubView = Proto.buildHubView;
  if (typeof origBuildHubView === 'function' && !origBuildHubView._v822Wrapped) {
    const wrappedHub = function (...args) {
      let html = origBuildHubView.apply(this, args);
      const actTrip = this.activeTrip;
      if (actTrip && actTrip.cashMode === 'shared_pool' && typeof html === 'string' && html.includes('💵 בקופה ')) {
        const tSum = TravelFinanceEngine.computeTripSummary(actTrip, this.tripExpensesList, this.fxCache);
        const snip = formatPoolOwnerSnippet(actTrip, tSum, this.user);
        const oldTxt = `💵 בקופה ${formatForeign(tSum.pool.remainingCents, actTrip.currency)}`;
        const newTxt = tSum.pool.remainingCents > 0
          ? `💵 ${formatForeign(tSum.pool.remainingCents, actTrip.currency)} (${snip})`
          : `💵 מזומן ${formatForeign(0, actTrip.currency)}`;
        html = html.replace(oldTxt, newTxt);
      }
      return html;
    };
    wrappedHub._v822Wrapped = true;
    Proto.buildHubView = wrappedHub;
  }

  // Clean scroll-to-top ONLY when switching tabs or Travel sub-views (never on same-view updates)
  const origRenderMainNav = Proto.renderMain;
  if (typeof origRenderMainNav === 'function' && !origRenderMainNav._v827ScrollReset) {
    let prevTab = app.tab;
    let prevTravelView = app.travelView;
    const wrappedRenderMain = function (...args) {
      const tabChanged = this.tab !== prevTab;
      const travelSubChanged = this.tab === 'travel' && this.travelView !== prevTravelView;
      prevTab = this.tab;
      prevTravelView = this.travelView;
      const out = origRenderMainNav.apply(this, args);
      if ((tabChanged || travelSubChanged) && !document.body.classList.contains('modal-open') && window.scrollY > 0) {
        try { window.scrollTo(0, 0); } catch {}
      }
      return out;
    };
    wrappedRenderMain._v827ScrollReset = true;
    Proto.renderMain = wrappedRenderMain;
  }

  Proto.buildTripExpenseRow = function (e, sumOpt = null) {
    const trip = this.tripsMap[e.tripId] || this.selectedTrip;
    const sum = sumOpt || (trip ? TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache) : null);
    const cat = TRIP_CATEGORIES[e.category] || TRIP_CATEGORIES.other;
    const delta = TravelFinanceEngine.entryDelta(e, sum);
    const meta = sum?.entryMeta?.get(e.id) || null;
    const displayAgorot = meta?.effectiveCostAg ?? e.amountAgorot;
    const displayRate = meta?.effectiveRate ?? e.rateUsed;
    const payer = USERS[e.paidBy] || (e.paidBy === 'joint' ? { name: 'משותף', avatar: '🏦' } : USERS.ronen);
    const payerDisplay = e.paidBy === this.user ? `${payer.avatar} אני` : `${payer.avatar} ${payer.name}`;
    const dInfo = formatDeltaForUser(delta, this.user, true);

    let icon = cat.icon, methodTag = '';
    if (e.entryType === 'pool_deposit') {
      icon = '📥';
      const rd = e.rateDate ? ` • שער ${formatDateShortSlash(e.rateDate)}` : '';
      methodTag = `טעינת מזומן • ${payerDisplay}${rd}`;
    } else if (e.entryType === 'pool_refund') {
      icon = '🏁';
      const isOwners = meta?.keeper === 'owners' || (e.paidBy === 'joint' && (e.splitType === 'for_self' || String(e.notes || '').includes('pool_closeout:owners')));
      methodTag = isOwners ? 'כל אחד נשאר עם המזומן שלו' : e.paidBy === 'joint' ? 'חלוקת עודף 50/50' : `עודף נשמר אצל ${payer.avatar} ${payer.name}`;
    } else if (e.entryType === 'settlement') {
      icon = '🤝';
      methodTag = `העברת התחשבנות • ${payer.avatar} ${payer.name}`;
    } else if (e.paymentMethod === 'shared_pool') {
      methodTag = `💵 מזומן • ${payerDisplay}`;
    } else if (e.paymentMethod === 'joint_card') {
      methodTag = '🏦 אשראי משותף';
    } else if (e.paymentMethod === 'personal_cash') {
      methodTag = `💵 מזומן • ${payerDisplay}`;
    } else {
      methodTag = `💳 אשראי • ${payerDisplay}`;
    }

    const impact = e.entryType === 'settlement'
      ? `<span class="badge badge-emerald">🤝 סגירת חשבון</span>`
      : e.entryType === 'pool_deposit'
        ? `<span class="badge badge-emerald">📥 בארנק • ללא חוב עד שימוש</span>`
        : delta !== 0
          ? `<span class="badge ${dInfo.badgeCls}">${esc(dInfo.text)}</span>`
          : e.entryType === 'pool_refund'
            ? `<span class="badge badge-emerald">✨ סגירה ללא פער</span>`
            : e.paymentMethod === 'joint_card'
              ? `<span class="badge">🏦 אשראי משותף</span>`
              : `<span class="badge">ללא החזר</span>`;

    const fxSub = e.currency !== 'ILS'
      ? `<div class="mono" style="font-size:11px;color:var(--text-2);font-weight:700">${formatForeign(e.foreignCents, e.currency)} <span style="font-size:10px;color:var(--text-3)">(×${formatRateDisplay(displayRate)})</span></div>`
      : '';

    return `
      <article class="card exp-row" data-id="${e.id}">
        <div style="display:flex;align-items:center;gap:11px;min-width:0;flex:1;cursor:pointer" data-act="open-edit-trip-expense" data-id="${e.id}">
          <div class="exp-icon">${icon}</div>
          <div style="min-width:0;flex:1">
            <div style="font-size:14px;font-weight:800" class="truncate">${esc(e.title)}</div>
            <div style="font-size:11px;color:var(--text-2);margin-top:2px">${esc(formatShortHebDate(e.date))} • ${methodTag}</div>
            <div style="margin-top:5px">${impact}</div>
          </div>
        </div>
        <div style="text-align:left;flex-shrink:0;display:flex;flex-direction:column;align-items:flex-end;gap:3px">
          <div class="mono" style="font-size:16px;font-weight:900">${formatILS(displayAgorot)}</div>
          ${fxSub}
          <button type="button" data-act="del-trip-expense" data-id="${e.id}" style="font-size:13px;color:var(--text-3)" title="מחק">🗑️</button>
        </div>
      </article>
    `;
  };

  // -----------------------------------------------------------------------
  // 2. Travel Peek Pop-ups (Personal Phrasing, Tap-to-Edit, Wallet Chips)
  // -----------------------------------------------------------------------
  const origOpenPeek = Proto.openPeek;
  Proto.openPeek = function (key, opts = {}) {
    const isTravelPeek = ['travel', 'travel-expenses', 'travel-balance', 'travel-pool', 'travel-tasks'].includes(key);
    if (!isTravelPeek) {
      const out = origOpenPeek.call(this, key, opts);
      injectPeekHandle();
      this._v82SyncViewport?.();
      return out;
    }

    const root = document.getElementById('peek-root');
    const trip = this.selectedTrip || this.activeTrip;
    if (!root || !trip) return;
    const tSum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);

    let title = '', sub = '', rows = [], fullLabel = 'פתח מלא ←', extraActions = '';

    if (key === 'travel' || key === 'travel-expenses') {
      title = `✈️ הוצאות ${trip.name} • ${formatILS(tSum.totalCostAgorot)}`;
      sub = `${tSum.dailyAvgAgorot > 0 ? `ממוצע ${formatILS(tSum.dailyAvgAgorot)} ליום • ` : ''}גע בשורה לעריכה או החלק מטה`;
      fullLabel = 'להוצאות הטיול ←';
      rows = tSum.expenseOnly.slice(0, 7).map(e => {
        const cat = TRIP_CATEGORIES[e.category] || TRIP_CATEGORIES.other;
        const costAg = tSum.entryMeta?.get(e.id)?.effectiveCostAg ?? e.amountAgorot;
        const orig = e.currency !== 'ILS' ? `${formatForeign(e.foreignCents, e.currency)} • ` : '';
        const pmIco = e.paymentMethod === 'shared_pool' || e.paymentMethod === 'personal_cash' ? '💵' : e.paymentMethod === 'joint_card' ? '🏦' : '💳';
        return `<div class="peek-item">
          <div style="min-width:0;flex:1;cursor:pointer" data-act="peek-edit-trip-exp" data-id="${e.id}">
            <div class="truncate" style="font-weight:700">${cat.icon} ${esc(e.title)}</div>
            <div class="mono" style="font-size:11px;color:var(--text-2)">${pmIco} ${orig}${formatILS(costAg)}</div>
          </div>
          <button type="button" data-act="peek-del-trip-exp" data-id="${e.id}" class="peek-act-btn is-del" title="מחק">🗑️</button>
        </div>`;
      });
      if (!rows.length) rows.push('<div style="text-align:center;font-size:13px;color:var(--text-2);padding:10px">עדיין אין הוצאות בטיול ✈️</div>');
    } else if (key === 'travel-balance') {
      const bal = this.getPersonalBalanceCopy({ balanceAgorot: tSum.balanceAgorot, openPersonal: tSum.expenseOnly }, true);
      title = `💸 ${bal.label}: ${bal.kpi}`;
      sub = 'רק תנועות שיצרו חוב בפועל • גע לעריכה';
      fullLabel = 'לפירוט המאזן ←';
      const impactRows = [...tSum.entries].reverse().filter(e => TravelFinanceEngine.entryDelta(e, tSum) !== 0).slice(0, 6);
      rows = impactRows.map(e => {
        const d = TravelFinanceEngine.entryDelta(e, tSum);
        const di = formatDeltaForUser(d, this.user, true);
        return `<div class="peek-item">
          <span class="truncate" style="font-weight:700;flex:1;cursor:pointer" data-act="peek-edit-trip-exp" data-id="${e.id}">${esc(e.title)}</span>
          <span class="badge ${di.badgeCls}" style="flex-shrink:0">${esc(di.text)}</span>
          <button type="button" data-act="peek-del-trip-exp" data-id="${e.id}" class="peek-act-btn is-del" title="מחק">🗑️</button>
        </div>`;
      });
      if (!rows.length) rows.push('<div style="text-align:center;font-size:13px;color:var(--text-2);padding:10px">חשבון הטיול מאוזן לגמרי ✨</div>');
    } else if (key === 'travel-pool') {
      fullLabel = 'לפירוט המזומן ←';
      if (trip.cashMode === 'shared_pool') {
        title = `💵 מזומן זמין: ${formatForeign(tSum.pool.remainingCents, trip.currency)}`;
        sub = formatPoolOwnerSnippet(trip, tSum, this.user);
        const poolRows = [...tSum.entries].reverse().filter(e => e.entryType === 'pool_deposit' || e.entryType === 'pool_refund' || e.paymentMethod === 'shared_pool').slice(0, 6);
        rows = poolRows.map(e => {
          const sign = e.entryType === 'pool_deposit' ? '+' : '-';
          const col = e.entryType === 'pool_deposit' ? 'var(--emerald)' : 'var(--text-1)';
          const av = USERS[e.paidBy]?.avatar || '🏦';
          return `<div class="peek-item">
            <span class="truncate" style="font-weight:700;flex:1;cursor:pointer" data-act="peek-edit-trip-exp" data-id="${e.id}">${av} ${esc(e.title)}</span>
            <span class="mono" style="font-weight:900;color:${col};flex-shrink:0">${sign}${formatForeign(e.foreignCents, e.currency)}</span>
            <button type="button" data-act="peek-del-trip-exp" data-id="${e.id}" class="peek-act-btn is-del" title="מחק">🗑️</button>
          </div>`;
        });
        if (!rows.length) rows.push('<div style="text-align:center;font-size:13px;color:var(--text-2);padding:10px">עדיין לא נטען מזומן 💵</div>');
        extraActions = `<div class="v82-peek-actions">
          <button type="button" data-act="peek-trip-deposit" data-id="${trip.id}" class="v82-peek-btn is-primary">+ טען מזומן</button>
          <button type="button" data-act="peek-trip-pool-exp" data-id="${trip.id}" class="v82-peek-btn is-teal">💵 הוצאה במזומן</button>
        </div>`;
      } else {
        title = `👛 מזומן אישי בטיול: ${formatILS(tSum.byMethod.personal_cash || 0)}`;
        sub = 'תנועות מזומן אחרונות • גע לעריכה';
        rows = tSum.expenseOnly.filter(e => e.paymentMethod === 'personal_cash').slice(0, 6).map(e => `<div class="peek-item"><span class="truncate" style="font-weight:700;flex:1;cursor:pointer" data-act="peek-edit-trip-exp" data-id="${e.id}">${(USERS[e.paidBy] || USERS.ronen).avatar} ${esc(e.title)}</span><span class="mono" style="font-weight:900;flex-shrink:0">${formatForeign(e.foreignCents, e.currency)}</span><button type="button" data-act="peek-del-trip-exp" data-id="${e.id}" class="peek-act-btn is-del" title="מחק">🗑️</button></div>`);
        if (!rows.length) rows.push('<div style="text-align:center;font-size:13px;color:var(--text-2);padding:10px">אין הוצאות מזומן אישי עדיין 👛</div>');
      }
    } else if (key === 'travel-tasks') {
      const tripTasks = this.tasksList.filter(t => t.category === 'trip' && !t.done && (!t.tripId || t.tripId === trip.id)).sort((a, b) => ((a.dueDate || '9999-99-99') + (a.dueTime || '23:59')).localeCompare((b.dueDate || '9999-99-99') + (b.dueTime || '23:59')));
      title = `🧳 משימות לטיול (${tripTasks.length} פתוחות)`;
      sub = 'סמן ✓ או מחק 🗑️ • החלק מטה לסגירה';
      fullLabel = 'למשימות הטיול ←';
      rows = tripTasks.slice(0, 7).map(t => {
        const own = USERS[t.assignee] || USERS.both;
        const dt = t.dueDate ? `${formatShortHebDate(t.dueDate)}${t.dueTime ? ' ' + t.dueTime : ''}` : '';
        return `<div class="peek-item">
          <div style="min-width:0;flex:1">
            <div class="truncate" style="font-weight:700">${t.priority === 'urgent' ? '🔥 ' : ''}${esc(t.title)}</div>
            <div style="font-size:10px;color:var(--text-2)">${dt ? esc(dt) + ' • ' : ''}${own.avatar}</div>
          </div>
          <div class="peek-act-wrap">
            <button type="button" data-act="peek-check-task" data-id="${t.id}" class="peek-act-btn is-check" title="סמן בוצע">✓</button>
            <button type="button" data-act="peek-del-task" data-id="${t.id}" class="peek-act-btn is-del" title="מחק">🗑️</button>
          </div>
        </div>`;
      });
      if (!rows.length) rows.push('<div style="text-align:center;font-size:13px;color:var(--text-2);padding:10px">כל משימות הטיול הושלמו! ✈️✨</div>');
    }

    const wasOpen = this.peekActive;
    this.peekActive = true;
    this.peekKey = key;
    if (!wasOpen) this.peekOpenedAt = Date.now();
    if (!opts.silentVibrate && navigator.vibrate) try { navigator.vibrate(14); } catch {}
    try { window.getSelection()?.removeAllRanges(); } catch {}

    root.innerHTML = `
      <div id="peek-backdrop" class="peek-backdrop">
        <div class="peek-card">
          <div class="v82-peek-handle" aria-hidden="true"></div>
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px">
            <div style="min-width:0">
              <div style="font-size:15px;font-weight:900">${esc(title)}</div>
              <div style="font-size:11px;color:var(--text-3);margin-top:2px">${esc(sub)}</div>
            </div>
            <button type="button" data-act="close-peek" class="close-btn" style="width:30px;height:30px;font-size:13px;flex-shrink:0" aria-label="סגור">✕</button>
          </div>
          <div class="stack-sm">${rows.join('')}</div>
          ${extraActions}
          <button type="button" data-act="peek-open-full" data-peek="${esc(key)}" class="btn-soft" style="width:100%;padding:10px;font-size:13px;font-weight:800;color:var(--indigo)">${esc(fullLabel)}</button>
        </div>
      </div>
    `;
    if (opts.restoreScroll) {
      const card = root.querySelector('.peek-card');
      if (card) card.scrollTop = opts.restoreScroll;
    }
    this.syncBodyScrollLock();
    this._v82SyncViewport?.();
  };

  // -----------------------------------------------------------------------
  // 3. Open Trip Expense Sheet (Clean Simple Defaults)
  // -----------------------------------------------------------------------
  Proto.openTripExpenseSheet = function (tripId = '', overrides = {}) {
    const trip = this.tripsMap[tripId] || this.selectedTrip;
    if (!trip) {
      this.sheet = 'trip-create';
      this.renderSheet();
      return;
    }
    this.currentTripId = trip.id;
    const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
    const reqPm = overrides.paymentMethod || '';
    const isCash = reqPm === 'shared_pool' || reqPm === 'personal_cash';
    const defPayer = overrides.paidBy || (isCash ? pickSmartCashPayer(sum, this.user, this.user) : (reqPm === 'joint_card' ? 'joint' : this.user));
    const payMode = isCash ? 'cash' : 'credit';

    this.tripExpenseDraft = {
      tripId: trip.id,
      amountStr: overrides.amountStr || '',
      title: overrides.title || '',
      currency: overrides.currency || (isCash ? trip.currency : getTripDefaultCurrency(trip)),
      payMode,
      paidBy: defPayer,
      paymentMethod: resolvePaymentMethod(trip, payMode, defPayer),
      whoFor: 'both',
      splitType: 'equal',
      calcExpanded: false,
      metaExpanded: false,
      catExpanded: false,
      catManual: Boolean(overrides.category),
      titleFocused: false,
      suggestDismissed: false,
      category: overrides.category || inferTripCategory(overrides.title || '', 'food'),
      date: overrides.date || todayISO(0),
      customRateStr: '',
      customRonenStr: '',
      customAdiStr: ''
    };
    this.sheet = 'trip-expense';
    this.renderSheet();
    this.renderNav();
  };

  // -----------------------------------------------------------------------
  // 4. Travel Bottom Sheets Overrides (Simple Credit/Cash UX + Edit + Reconcile)
  // -----------------------------------------------------------------------
  const installSheetOverrides = () => {
    // 4a. Add Trip Expense Sheet — v8.2.11 Floating Smart Capsule (~282px total, Zero Category Row Clutter!)
    Proto.buildTripExpenseSheet = function () {
      ensureFreshFxOnTravel();
      const td = this.tripExpenseDraft, trip = this.tripsMap[td?.tripId] || this.selectedTrip;
      if (!td || !trip) return '';
      const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
      if (!td.payMode) {
        td.payMode = (td.paymentMethod === 'shared_pool' || td.paymentMethod === 'personal_cash') ? 'cash' : 'credit';
      }
      if (!td.whoFor) td.whoFor = decodeWhoForFromEntry(td);

      const currs = Array.from(new Set([trip.currency, 'EUR', 'USD', 'GBP', 'ILS'].filter(c => TRIP_CURRENCIES[c])));
      const catList = Object.values(TRIP_CATEGORIES);
      const activeCat = TRIP_CATEGORIES[td.category] || TRIP_CATEGORIES.food;
      const calcOpen = Boolean(td.calcExpanded);
      const metaOpen = Boolean(td.metaExpanded);
      const catOpen = Boolean(td.catExpanded);
      const hasCustomMeta = Boolean((td.date && td.date !== todayISO(0)) || String(td.customRateStr || '').trim());
      const metaBtnLabel = (td.date && td.date !== todayISO(0)) ? `📅 ${formatDateShortSlash(td.date)}` : '📅';
      const hasTitle = Boolean(String(td.title || '').trim());
      const sugHtml = buildSuggestChipsHtml(td.title || '', trip.id);
      const showSug = Boolean(td.titleFocused && !calcOpen && !td.suggestDismissed && sugHtml);

      return `
        <div class="v82-sheet-head">
          <strong class="v82-head-title">✈️ ${esc(trip.name)}</strong>
          <div id="te-fx-live" class="v82-head-pill mono"></div>
          <button type="button" data-act="v82-te-toggle-meta" id="te-meta-toggle-btn" tabindex="-1" class="v82-head-icon-btn ${metaOpen || hasCustomMeta ? 'is-active' : ''}" title="תאריך ושער ידני">${metaBtnLabel}</button>
          <button type="button" data-act="close-sheet" class="close-btn" style="width:28px;height:28px;font-size:12px;flex-shrink:0" aria-label="סגור">✕</button>
        </div>
        <form id="trip-expense-form" class="v82-flex-form">
          <div class="v82-sheet-body">
            <div id="te-smart-row" class="v82-smart-row ${calcOpen ? 'is-calc-open' : ''}">
              <select id="te-currency" class="field field-sm mono v82-curr-select" aria-label="מטבע">
                ${currs.map(c => `<option value="${c}" ${td.currency === c ? 'selected' : ''}>${TRIP_CURRENCIES[c].sym}</option>`).join('')}
              </select>
              <input type="text" dir="ltr" inputmode="decimal" autocomplete="off" id="te-amount" value="${esc(td.amountStr)}" required placeholder="0" class="field mono v82-amt-input" aria-label="סכום" />
              <div class="v82-title-wrap">
                <button type="button" data-act="v82-te-toggle-cat" id="te-cat-badge" tabindex="-1" class="v82-cat-badge ${catOpen ? 'is-active' : ''}" title="קטגוריה: ${esc(activeCat.label)} (לחץ לשינוי)" aria-label="שנה קטגוריה">${activeCat.icon}</button>
                <input type="text" id="te-title" value="${esc(td.title || '')}" autocomplete="off" placeholder="תיאור (אופ׳)" class="field field-sm v82-title-input" aria-label="תיאור" />
                <button type="button" data-act="v82-te-clear-title" id="te-title-clear" tabindex="-1" class="v82-title-clear ${hasTitle ? '' : 'hidden'}" aria-label="נקה תיאור">✕</button>
              </div>
              <button type="button" data-act="v82-te-toggle-calc" id="te-calc-toggle-btn" tabindex="-1" class="v82-calc-toggle ${calcOpen ? 'is-active' : ''}" title="מחשבון וטיפים" aria-label="מחשבון וטיפים">🧮</button>
            </div>

            <div id="te-suggest-strip" class="v82-suggest-strip no-scroll ${showSug ? '' : 'hidden'}">
              ${sugHtml}
            </div>

            <div id="te-cat-drawer" class="v82-cat-drawer ${catOpen ? '' : 'hidden'}">
              <div class="v82-cat-strip no-scroll">
                ${catList.map(c => `<button type="button" data-act="te-cat" data-val="${c.id}" tabindex="-1" class="v82-cat-btn ${td.category === c.id ? 'is-active' : ''}"><span class="vc-ico">${c.icon}</span><span>${c.label}</span></button>`).join('')}
              </div>
            </div>

            <div id="te-calc-drawer" class="v82-calc-drawer ${calcOpen ? '' : 'hidden'}">
              <div class="calc-strip" role="group" aria-label="מחשבון מהיר">
                <button type="button" data-calc-target="te" data-calc-op="+" tabindex="-1" class="calc-btn">+</button>
                <button type="button" data-calc-target="te" data-calc-op="-" tabindex="-1" class="calc-btn">−</button>
                <button type="button" data-calc-target="te" data-calc-op="*" tabindex="-1" class="calc-btn">×</button>
                <button type="button" data-calc-target="te" data-calc-op="/" tabindex="-1" class="calc-btn">÷</button>
                <button type="button" data-calc-target="te" data-calc-op="half" tabindex="-1" class="calc-btn">÷2</button>
                <button type="button" data-calc-target="te" data-calc-op="eq" id="te-calc-eq" tabindex="-1" class="calc-btn">=</button>
              </div>
              <div id="te-tip-strip" class="v82-tip-strip">
                <button type="button" tabindex="-1" data-act="te-tip" data-pct="10" class="mini-act">+10% טיפ</button>
                <button type="button" tabindex="-1" data-act="te-tip" data-pct="15" class="mini-act">+15% טיפ</button>
                <button type="button" tabindex="-1" data-act="te-tip" data-pct="18" class="mini-act">+18% טיפ</button>
              </div>
            </div>

            <div id="te-meta-drawer" class="v82-meta-drawer ${metaOpen ? '' : 'hidden'}">
              <div class="grid-2">
                <label><span class="lbl">תאריך</span><input type="date" id="te-date" value="${esc(td.date || todayISO(0))}" class="field field-sm" /></label>
                <label><span class="lbl">שער ידני (אשראי)</span><input type="number" step="0.0001" inputmode="decimal" id="te-custom-rate" value="${esc(td.customRateStr || '')}" placeholder="אוטו׳ יומי" class="field field-sm mono" /></label>
              </div>
            </div>

            <div id="te-payment-controls" class="v82-compact-stack">
              ${buildPaymentControlsHtml('v82-te', trip, td, sum)}
            </div>

            <div id="te-split-controls" class="v82-compact-stack">
              ${buildInlineSplitHtml('v82-te', td)}
            </div>
          </div>

          <div class="v82-sheet-footer">
            <button type="submit" id="te-submit-btn" class="v82-submit-btn is-neutral">✈️ שמור הוצאת טיול</button>
          </div>
        </form>
      `;
    };

    Proto.updateTripExpenseLive = function () {
      const td = this.tripExpenseDraft, trip = this.tripsMap[td?.tripId] || this.selectedTrip;
      if (!td || !trip) return;
      const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
      const ev = evalMathExpr(td.amountStr), amt = ev.valid ? ev.value : 0;
      const rInfo = getExpenseDraftRate(trip, td, sum);
      const foreignCents = Math.round(amt * 100);
      const agorot = Math.round(foreignCents * rInfo.rate);

      document.getElementById('te-calc-eq')?.classList.toggle('is-eq', ev.isExpr && ev.valid);
      document.getElementById('te-tip-strip')?.classList.toggle('hidden', !(amt > 0));

      const isCashPool = td.payMode === 'cash' && trip.cashMode === 'shared_pool';
      const wk = (td.paidBy === 'ronen' || td.paidBy === 'adi') ? td.paidBy : 'joint';
      const walletRemCents = isCashPool ? (sum.pool.owners[wk]?.remainingCents || 0) : 0;
      const dailyFxRate = td.currency === 'ILS' ? 1 : FxEngine.getRate(this.fxCache, td.currency).rate;

      // Compute exact preview FIRST (using engine chronological wallet state at td.date!)
      const pm = resolvePaymentMethod(trip, td.payMode, td.paidBy);
      const probeBaseAg = (isCashPool && td.currency === trip.currency)
        ? Math.round(foreignCents * dailyFxRate)
        : agorot;
      const customRAg = Math.round((parseFloat(td.customRonenStr) || 0) * 100);
      const enc0 = encodeSplitForStorage(td.whoFor || 'both', td.paidBy, probeBaseAg, customRAg);
      const makeCand = (baseAg, encSplit) => normTripExpense({
        tripId: trip.id,
        entryType: 'expense',
        title: td.title || 'בדיקה',
        currency: td.currency,
        foreignCents,
        amountAgorot: baseAg,
        rateUsed: (isCashPool && td.currency === trip.currency) ? dailyFxRate : rInfo.rate,
        paymentMethod: pm,
        paidBy: td.paidBy,
        splitType: encSplit.splitType,
        ronenShareAgorot: encSplit.ronenShareAgorot,
        adiShareAgorot: encSplit.adiShareAgorot,
        date: td.date || todayISO(0)
      }, this.user);

      let preview = TravelFinanceEngine.previewNextEntryDelta(trip, this.tripExpensesList, makeCand(probeBaseAg, enc0), this.fxCache);
      const effAg = preview.effectiveCostAg || agorot;
      this._v82TeEffAg = effAg;
      const effILS = effAg / 100;

      // If custom split, re-evaluate against exact effAg so user's exact ₪ split is NEVER rescaled!
      if (td.whoFor === 'custom' && effAg > 0 && effAg !== probeBaseAg) {
        const encExact = encodeSplitForStorage('custom', td.paidBy, effAg, Math.min(effAg, Math.max(0, customRAg)));
        const candExact = makeCand(probeBaseAg, encExact);
        // Preserve exact custom ratio relative to probeBaseAg so computeExpenseShares lands on exact customRAg
        const scaledR = probeBaseAg > 0 ? Math.round((encExact.ronenShareAgorot * probeBaseAg) / effAg) : encExact.ronenShareAgorot;
        candExact.ronenShareAgorot = Math.min(probeBaseAg, Math.max(0, scaledR));
        candExact.adiShareAgorot = Math.max(0, probeBaseAg - candExact.ronenShareAgorot);
        preview = TravelFinanceEngine.previewNextEntryDelta(trip, this.tripExpensesList, candExact, this.fxCache);
      }

      const delta = preview.delta;
      const overCents = isCashPool ? (preview.meta?.overCents || 0) : 0;
      const walletExceeds = isCashPool && overCents > 0 && amt > 0;
      const remAfterCents = isCashPool ? (preview.poolAfter?.owners?.[wk]?.remainingCents ?? Math.max(0, walletRemCents - foreignCents)) : 0;
      const perPersonAg = (delta !== 0 && td.whoFor === 'both') ? Math.abs(delta) : Math.floor(effAg / 2);
      const dInfo = formatDeltaForUser(delta, this.user, true);

      const fxEl = document.getElementById('te-fx-live');
      if (fxEl) {
        fxEl.classList.remove('calc-err', 'calc-warn', 'is-live');
        if (ev.error && !ev.hasTrailingOp) {
          fxEl.classList.add('calc-err');
          fxEl.textContent = `⚠️ ${ev.error}`;
        } else if (amt > 0) {
          fxEl.classList.add(walletExceeds ? 'calc-warn' : 'is-live');
          const sym = getCurrSym(td.currency);
          const exprBit = ev.isExpr ? `<bdi dir="ltr">=${sym}${amt.toLocaleString('he-IL', { maximumFractionDigits: 2 })}</bdi> • ` : '';
          const isEqualPersonal = td.whoFor === 'both' && !(td.payMode === 'credit' && td.paidBy === 'joint');
          if (walletExceeds) {
            fxEl.innerHTML = `⚠️ חריגה <bdi dir="ltr">${formatForeign(overCents, trip.currency)}</bdi> • ≈ ${formatILS(effAg)}`;
          } else if (isCashPool) {
            fxEl.innerHTML = `${exprBit}≈ ${formatILS(effAg)} • נשאר <bdi dir="ltr">${formatForeign(remAfterCents, trip.currency)}</bdi>`;
          } else if (td.currency === 'ILS') {
            fxEl.innerHTML = isEqualPersonal
              ? `${exprBit}${formatILS(effAg)} • ${formatILS(perPersonAg)} לאדם`
              : `${exprBit}${formatILS(effAg)} (בשקלים)`;
          } else if (isEqualPersonal) {
            fxEl.innerHTML = `${exprBit}≈ ${formatILS(effAg)} • ${formatILS(perPersonAg)} לאדם`;
          } else {
            fxEl.innerHTML = `${exprBit}≈ ${formatILS(effAg)} • <bdi dir="ltr">×₪${formatRateDisplay(rInfo.rate)}</bdi>`;
          }
        } else {
          if (td.currency === 'ILS') {
            fxEl.textContent = 'בשקלים (₪)';
          } else if (isCashPool) {
            fxEl.innerHTML = `${rInfo.tag} <bdi dir="ltr">₪${formatRateDisplay(rInfo.rate)}</bdi> • יתרה <bdi dir="ltr">${formatForeign(walletRemCents, trip.currency)}</bdi>`;
          } else {
            const dtPart = rInfo.dateTag ? ` • <bdi dir="ltr">${rInfo.dateTag}</bdi>` : '';
            fxEl.innerHTML = `<bdi dir="ltr">${getCurrSym(td.currency)}1 = ₪${formatRateDisplay(rInfo.rate)}</bdi>${dtPart}`;
          }
        }
      }

      if (td.whoFor === 'custom' && effILS > 0) {
        const activeId = document.activeElement?.id;
        if (activeId !== 'v82-te-custom-ronen' && activeId !== 'v82-te-custom-adi') {
          let rVal = parseFloat(td.customRonenStr);
          if (!Number.isFinite(rVal) || rVal < 0) rVal = +(effILS / 2).toFixed(2);
          if (rVal > effILS) rVal = +effILS.toFixed(2);
          td.customRonenStr = String(rVal);
          td.customAdiStr = String(Math.max(0, +(effILS - rVal).toFixed(2)));
          const rIn = document.getElementById('v82-te-custom-ronen');
          const aIn = document.getElementById('v82-te-custom-adi');
          if (rIn && rIn.value !== td.customRonenStr) rIn.value = td.customRonenStr;
          if (aIn && aIn.value !== td.customAdiStr) aIn.value = td.customAdiStr;
        }
        const sumHint = document.getElementById('v82-te-custom-sum-hint');
        if (sumHint) {
          const rAg = Math.min(effAg, Math.max(0, Math.round((parseFloat(td.customRonenStr) || 0) * 100)));
          sumHint.textContent = `רונן ${formatILS(rAg)} + עדי ${formatILS(effAg - rAg)} = ${formatILS(effAg)}`;
        }
      }

      const subBtn = document.getElementById('te-submit-btn');
      if (!subBtn) return;
      subBtn.classList.remove('is-credit', 'is-debt', 'is-neutral');
      if (effAg <= 0) {
        subBtn.classList.add('is-neutral');
        subBtn.textContent = td.payMode === 'cash' ? '💵 שמור הוצאה במזומן' : '✈️ שמור הוצאת טיול';
      } else if (pm === 'joint_card') {
        subBtn.classList.add('is-neutral');
        subBtn.textContent = `🏦 שמור באשראי משותף (${formatILS(effAg)})`;
      } else if (delta !== 0) {
        subBtn.classList.add(dInfo.btnCls);
        const prefix = td.payMode === 'cash' ? '💵 ממזומן' : '✈️ שמור';
        subBtn.textContent = `${prefix} • ${dInfo.text}`;
      } else {
        subBtn.classList.add('is-neutral');
        const prefix = td.payMode === 'cash' ? '💵 ממזומן' : '✈️ שמור';
        subBtn.textContent = `${prefix} • ללא החזר (${formatILS(effAg)})`;
      }
    };

    // 4b. Edit Trip Expense Sheet — Same Ultra-Simple Controls for Expenses!
    Proto.buildEditTripExpenseSheet = function () {
      const e = this.editingTripExpense;
      if (!e) return '';
      const trip = this.tripsMap[e.tripId] || this.selectedTrip;
      const isDeposit = e.entryType === 'pool_deposit';
      const isRefund = e.entryType === 'pool_refund';
      const isExpense = e.entryType === 'expense';

      if (isExpense && trip) {
        if (!this._v82EditDraft || this._v82EditDraft.id !== e.id) {
          const payMode = (e.paymentMethod === 'shared_pool' || e.paymentMethod === 'personal_cash') ? 'cash' : 'credit';
          const whoFor = decodeWhoForFromEntry(e);
          const initSum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
          const initEffAg = initSum.entryMeta?.get(e.id)?.effectiveCostAg ?? e.amountAgorot;
          const hasStoredCustom = e.splitType === 'custom' && (e.ronenShareAgorot > 0 || e.adiShareAgorot > 0);
          const initRonenAg = hasStoredCustom ? Math.min(initEffAg, e.ronenShareAgorot) : (initEffAg - Math.floor(initEffAg / 2));
          const initAdiAg = Math.max(0, initEffAg - initRonenAg);
          this._v82EditDraft = {
            id: e.id,
            payMode,
            paidBy: e.paidBy || (e.paymentMethod === 'joint_card' ? 'joint' : this.user),
            whoFor,
            currency: e.currency,
            customRonenStr: (initRonenAg / 100).toFixed(initRonenAg % 100 ? 2 : 0),
            customAdiStr: (initAdiAg / 100).toFixed(initAdiAg % 100 ? 2 : 0)
          };
        }
        const ed = this._v82EditDraft;
        const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);

        return `
          <div class="v82-sheet-head"><strong class="v82-head-title">✏️ עריכת הוצאת טיול</strong><button type="button" data-act="close-sheet" class="close-btn" style="width:28px;height:28px;font-size:12px">✕</button></div>
          <form id="edit-trip-expense-form" class="v82-flex-form">
            <div class="v82-sheet-body">
              <div class="grid-3">
                <label><span class="lbl">סכום (${getCurrSym(ed.currency)})</span><input type="text" dir="ltr" inputmode="decimal" id="ete-orig" required value="${(e.foreignCents / 100).toFixed(e.foreignCents % 100 ? 2 : 0)}" class="field field-sm mono" style="font-weight:800" /></label>
                <label><span class="lbl">מטבע</span><select id="ete-curr" class="field field-sm">${Object.values(TRIP_CURRENCIES).map(c => `<option value="${c.code}" ${ed.currency === c.code ? 'selected' : ''}>${c.sym} ${c.code}</option>`).join('')}</select></label>
                <label><span class="lbl">שער (₪)</span><input type="number" step="0.0001" inputmode="decimal" id="ete-rate" required value="${e.rateUsed}" class="field field-sm mono" /></label>
              </div>
              <div id="ete-live-preview" class="v82-fx-preview mono">
                <span>שווי: <strong>${formatILS(e.amountAgorot)}</strong></span>
              </div>

              <div id="ete-payment-controls" class="v82-compact-stack">
                ${buildPaymentControlsHtml('v82-ete', trip, ed, sum)}
                ${buildInlineSplitHtml('v82-ete', ed)}
              </div>

              <div class="grid-2">
                <label><span class="lbl">תיאור</span><input type="text" id="ete-title" required value="${esc(e.title)}" class="field field-sm" style="font-weight:700" /></label>
                <label><span class="lbl">תאריך</span><input type="date" id="ete-date" value="${esc(e.date)}" class="field field-sm" /></label>
              </div>
              <label><span class="lbl">קטגוריה</span><select id="ete-cat" class="field field-sm">${Object.values(TRIP_CATEGORIES).map(c => `<option value="${c.id}" ${e.category === c.id ? 'selected' : ''}>${c.icon} ${c.label}</option>`).join('')}</select></label>
            </div>
            <div class="v82-sheet-footer"><div class="grid-2"><button type="button" data-act="close-sheet" class="btn-soft">ביטול</button><button type="submit" id="ete-submit-btn" class="v82-submit-btn is-neutral" style="padding:10px">💾 שמור שינויים</button></div></div>
          </form>
        `;
      }

      const isOwnersRet = isRefund && (e.paidBy === 'owners' || (e.paidBy === 'joint' && (e.splitType === 'for_self' || String(e.notes || '').includes('pool_closeout:owners'))));
      return `
        <div class="v82-sheet-head"><strong class="v82-head-title">✏️ עריכת ${isDeposit ? 'טעינת מזומן' : isRefund ? 'סגירת עודף' : 'העברת התחשבנות'}</strong><button type="button" data-act="close-sheet" class="close-btn" style="width:28px;height:28px;font-size:12px">✕</button></div>
        <form id="edit-trip-expense-form" class="v82-flex-form"><div class="v82-sheet-body">
          <div class="grid-3">
            <label><span class="lbl">סכום (${getCurrSym(e.currency)})</span><input type="text" dir="ltr" inputmode="decimal" id="ete-orig" required value="${(e.foreignCents / 100).toFixed(e.foreignCents % 100 ? 2 : 0)}" class="field field-sm mono" style="font-weight:800" /></label>
            <label><span class="lbl">מטבע</span><select id="ete-curr" class="field field-sm">${Object.values(TRIP_CURRENCIES).map(c => `<option value="${c.code}" ${e.currency === c.code ? 'selected' : ''}>${c.sym} ${c.code}</option>`).join('')}</select></label>
            <label><span class="lbl">שער נעול (₪)</span><input type="number" step="0.0001" inputmode="decimal" id="ete-rate" required value="${e.rateUsed}" class="field field-sm mono" /></label>
          </div>
          <div id="ete-live-preview" class="v82-fx-preview mono">
            <span>שווי נעול: <strong>${formatILS(e.amountAgorot)}</strong></span>
            ${e.rateDate ? `<span>שער ${formatDateShortSlash(e.rateDate)}</span>` : ''}
          </div>
          ${isDeposit ? `
            <label><span class="lbl">או עדכן עלות כוללת ב-₪ (מעדכן את השער הנעול)</span><input type="number" step="0.01" inputmode="decimal" id="ete-ils-total" value="${(e.amountAgorot / 100).toFixed(e.amountAgorot % 100 ? 2 : 0)}" class="field field-sm mono" /></label>
          ` : ''}
          <div class="grid-2"><label><span class="lbl">תיאור</span><input type="text" id="ete-title" required value="${esc(e.title)}" class="field field-sm" style="font-weight:700" /></label><label><span class="lbl">תאריך</span><input type="date" id="ete-date" value="${esc(e.date)}" class="field field-sm" /></label></div>
          ${isRefund ? `
            <div><span class="lbl">איך חולק העודף?</span><select id="ete-payer" class="field field-sm">
              <option value="owners" ${isOwnersRet ? 'selected' : ''}>👤 כל אחד נשאר עם שלו (₪0 פער)</option>
              <option value="joint" ${!isOwnersRet && e.paidBy === 'joint' ? 'selected' : ''}>🤝 חולק פיזית 50/50</option>
              <option value="ronen" ${e.paidBy === 'ronen' ? 'selected' : ''}>👨🏻‍💻 נשמר אצל רונן</option>
              <option value="adi" ${e.paidBy === 'adi' ? 'selected' : ''}>👩🏻 נשמר אצל עדי</option>
            </select></div>
          ` : isDeposit ? `
            <div><span class="lbl">של מי הארנק?</span><select id="ete-payer" class="field field-sm"><option value="ronen" ${e.paidBy === 'ronen' ? 'selected' : ''}>👨🏻‍💻 רונן</option><option value="adi" ${e.paidBy === 'adi' ? 'selected' : ''}>👩🏻 עדי</option><option value="joint" ${e.paidBy === 'joint' ? 'selected' : ''}>🏦 משותף</option></select></div>
          ` : `
            <div><span class="lbl">מי העביר את התשלום?</span><select id="ete-payer" class="field field-sm"><option value="ronen" ${e.paidBy === 'ronen' ? 'selected' : ''}>👨🏻‍💻 רונן העביר לעדי</option><option value="adi" ${e.paidBy === 'adi' ? 'selected' : ''}>👩🏻 עדי העבירה לרונן</option></select></div>
          `}
          </div><div class="v82-sheet-footer"><div class="grid-2"><button type="button" data-act="close-sheet" class="btn-soft">ביטול</button><button type="submit" class="btn-emerald">💾 שמור שינויים</button></div></div>
        </form>
      `;
    };

    // Sync hooks so app.js / sheets.js callers route cleanly into v8.2.11
    Proto.syncTripExpenseSheetUI = function () {
      this._v82RefreshTeControls?.();
    };

    Proto.updateTripReconcilePreview = function () {
      this._v82SyncReconcilePreview?.();
    };

    // 4c. Per-Wallet Cash Reconciliation Sheet (⚖️ ספירת מזומן)
    Proto.buildTripReconcileSheet = function () {
      const trip = this.selectedTrip; if (!trip) return '';
      const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
      const o = sum.pool.owners;
      if (!this._v82ReconcileOwner) {
        this._v82ReconcileOwner = pickSmartCashPayer(sum, this.user, this.user);
      }
      const wk = this._v82ReconcileOwner;
      const hasJoint = o.joint.depositedCents > 0 || o.joint.remainingCents > 0;
      const order = this.user === 'adi' ? ['adi', 'ronen'] : ['ronen', 'adi'];
      const wallets = hasJoint ? [...order, 'joint'] : order;
      const recCents = o[wk]?.remainingCents || 0;

      return `
        <div class="v82-sheet-head"><strong class="v82-head-title">⚖️ ספירת מזומן (${esc(trip.name)})</strong><button type="button" data-act="close-sheet" class="close-btn" style="width:28px;height:28px;font-size:12px">✕</button></div>
        <form id="trip-reconcile-form" class="v82-flex-form"><div class="v82-sheet-body">
          <div>
            <span class="lbl">איזה ארנק סופרים עכשיו?</span>
            <div class="v82-payer-row ${wallets.length === 2 ? 'cols-2' : ''}">
              ${wallets.map(k => {
                const act = wk === k;
                const aCls = act ? (k === 'ronen' ? 'is-ronen-active' : k === 'adi' ? 'is-adi-active' : 'is-joint-active') : '';
                return `<button type="button" data-act="v82-rec-owner" data-val="${k}" tabindex="-1" class="v82-payer-btn ${aCls}"><span class="vp-main">${getOwnerShortLabel(k, this.user)}</span><span class="vp-sub mono">רשום ${formatForeign(o[k].remainingCents, trip.currency)}</span></button>`;
              }).join('')}
            </div>
          </div>
          <div class="impact-box">
            רשום כרגע ב-${getOwnerShortLabel(wk, this.user)}: <strong class="mono">${formatForeign(recCents, trip.currency)}</strong> (שער ₪${formatRateDisplay(o[wk].weightedRate)})
          </div>
          <div>
            <span class="lbl">כמה מזומן יש בפועל ביד (${getCurrSym(trip.currency)})?</span>
            <input type="text" dir="ltr" inputmode="decimal" autocomplete="off" id="tr-actual" required placeholder="${(recCents / 100).toFixed(recCents % 100 ? 2 : 0)}" class="field mono amount-input" />
          </div>
          <div id="tr-diff-preview" class="v82-fx-preview">הזן את הסכום שנספר בפועל כדי לראות את ההפרש</div>
          </div><div class="v82-sheet-footer"><button type="submit" class="btn-teal" style="width:100%;padding:12px">⚖️ אשר יישור מזומן</button></div>
        </form>
      `;
    };

    // 4d. Trip Create Sheet
    Proto.buildTripCreateSheet = function () {
      ensureFreshFxOnTravel();
      const fx = FxEngine.getRate(this.fxCache, 'EUR');
      const dateTag = fx.date ? formatDateShortSlash(fx.date) : formatDateShortSlash(todayISO(0));
      return `
        <div class="v82-sheet-head"><strong class="v82-head-title">✈️ פתיחת טיול חדש</strong><button type="button" data-act="close-sheet" class="close-btn" style="width:28px;height:28px;font-size:12px">✕</button></div>
        <form id="trip-create-form" class="v82-flex-form"><div class="v82-sheet-body">
          <div><span class="lbl">לאן טסים? (שם הטיול)</span><input type="text" id="tc-name" required placeholder='למשל: "לרנקה", "ניו יורק", "אתונה"' class="field" style="font-weight:800" /></div>
          <div>
            <span class="lbl">מטבע עיקרי בטיול (שער יומי ללא עמלה)</span>
            <div class="grid-3" style="margin-bottom:6px"><button type="button" data-act="tc-curr-chip" data-val="EUR" class="payer-card active-ronen">€ יורו</button><button type="button" data-act="tc-curr-chip" data-val="USD" class="payer-card">$ דולר</button><button type="button" data-act="tc-curr-chip" data-val="GBP" class="payer-card">£ ליש״ט</button></div>
            <select id="tc-currency" class="field field-sm">${Object.values(TRIP_CURRENCIES).filter(c => c.code !== 'ILS').map(c => `<option value="${c.code}" ${c.code === 'EUR' ? 'selected' : ''}>${c.sym} ${c.code} — ${c.label} (≈ ₪${formatRateDisplay(FxEngine.getRate(this.fxCache, c.code).rate)})</option>`).join('')}</select>
          </div>
          <div>
            <span class="lbl">ניהול מזומן בטיול</span>
            <div class="grid-2"><button type="button" data-act="tc-cash-mode" data-val="shared_pool" id="tc-mode-pool" class="split-card active"><span class="sc-title">💵 מעקב ארנקי מזומן</span><span class="sc-sub" style="font-size:10px">כל אחד עם שלו • שער יום הטעינה</span></button><button type="button" data-act="tc-cash-mode" data-val="personal_cash" id="tc-mode-personal" class="split-card"><span class="sc-title">👛 ללא טעינה מראש</span><span class="sc-sub" style="font-size:10px">רישום מזומן לפי שער יום ההוצאה</span></button></div>
            <input type="hidden" id="tc-cashMode" value="shared_pool" />
          </div>
          <div id="tc-pool-init-box" class="exp-more-drawer">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
              <span style="font-size:12px;font-weight:800">💵 כמה מזומן כל אחד מביא היום?</span>
              <button type="button" data-act="refresh-fx" class="mini-act indigo" style="font-size:10.5px;padding:3px 7px">🔄 רענן שער</button>
            </div>
            <div class="grid-3">
              <label><span class="lbl">👨🏻‍💻 רונן מביא</span><input type="number" step="0.01" inputmode="decimal" id="tc-pool-ronen" placeholder="0" class="field field-sm mono" /></label>
              <label><span class="lbl">👩🏻 עדי מביאה</span><input type="number" step="0.01" inputmode="decimal" id="tc-pool-adi" placeholder="0" class="field field-sm mono" /></label>
              <label><span class="lbl">🏦 משותף</span><input type="number" step="0.01" inputmode="decimal" id="tc-pool-joint" placeholder="0" class="field field-sm mono" /></label>
            </div>
            <div class="grid-2">
              <label><span class="lbl">שער טעינה (אופ׳ — יום ${dateTag})</span><input type="number" step="0.0001" inputmode="decimal" id="tc-pool-rate" placeholder="₪${formatRateDisplay(fx.rate)}" class="field field-sm mono" /></label>
              <div class="v82-fx-preview" style="align-self:end;min-height:38px"><span id="tc-rate-hint" class="mono">₪${formatRateDisplay(fx.rate)}</span><span id="tc-pool-ils-live" class="mono" style="color:var(--teal)">₪0</span></div>
            </div>
            <div style="font-size:11px;color:var(--teal);font-weight:700">💡 הטעינה לא יוצרת חוב — השער ננעל להיום והחלוקה תחושב רק כשתשלמו במזומן.</div>
          </div>
          <div><span class="lbl">סטטוס הטיול</span><div class="seg-bar grid-cols-2"><button type="button" data-act="tc-status" data-val="active" id="tc-st-active" class="active-indigo">🟢 פעיל (במסך הבית)</button><button type="button" data-act="tc-status" data-val="planning" id="tc-st-planning">🗓️ תכנון מראש</button></div><input type="hidden" id="tc-status-val" value="active" /></div>
          <details style="padding:10px 12px;border-radius:12px;background:var(--bg-elev);border:1px solid var(--border)"><summary style="font-size:12px;font-weight:800;cursor:pointer">📅 תאריכים ותקציב יעד (יוצגו אוטומטית בלוח השנה)</summary><div class="stack-sm" style="margin-top:10px"><div class="grid-2"><label><span class="lbl">תאריך יציאה</span><input type="date" id="tc-startDate" class="field field-sm" /></label><label><span class="lbl">תאריך חזרה</span><input type="date" id="tc-endDate" class="field field-sm" /></label></div><label><span class="lbl">תקציב יעד כולל ב-₪</span><input type="number" inputmode="decimal" id="tc-budgetILS" placeholder="למשל 5000" class="field field-sm mono" /></label></div></details>
          </div><div class="v82-sheet-footer"><button type="submit" class="btn-primary" style="width:100%;padding:12px;font-size:14px;background:linear-gradient(135deg,#0284c7,#0d9488)">✈️ פתח טיול</button></div>
        </form>
      `;
    };

    // 4e. Trip Deposit Sheet
    Proto.buildTripDepositSheet = function () {
      ensureFreshFxOnTravel();
      const trip = this.selectedTrip; if (!trip) return '';
      const fx = FxEngine.getRate(this.fxCache, trip.currency);
      const dateTag = fx.date ? formatDateShortSlash(fx.date) : formatDateShortSlash(todayISO(0));
      return `
        <div class="v82-sheet-head"><strong class="v82-head-title">💵 טעינת מזומן (${esc(trip.name)})</strong><button type="button" data-act="close-sheet" class="close-btn" style="width:28px;height:28px;font-size:12px">✕</button></div>
        <form id="trip-deposit-form" class="v82-flex-form"><div class="v82-sheet-body">
          <div>
            <span class="lbl">כמה מזומן טוענים (${getCurrSym(trip.currency)})?</span>
            <input type="text" dir="ltr" inputmode="decimal" autocomplete="off" id="td-amount" required placeholder="200" class="field mono amount-input" />
          </div>
          <div class="v82-fx-preview">
            <span id="td-live-preview" class="mono">1 ${getCurrSym(trip.currency)} = <strong>₪${formatRateDisplay(fx.rate)}</strong> (${fx.isFallback ? 'שער משוער' : `שער ${dateTag}`})</span>
            <button type="button" data-act="refresh-fx" class="mini-act indigo" style="font-size:10.5px;padding:3px 7px">🔄 רענן שער</button>
          </div>
          <div>
            <span class="lbl">לארנק של מי נטען המזומן?</span>
            <select id="td-payer" class="field field-sm">
              <option value="ronen" ${this.user === 'ronen' ? 'selected' : ''}>👨🏻‍💻 רונן (שמור בארנק של רונן)</option>
              <option value="adi" ${this.user === 'adi' ? 'selected' : ''}>👩🏻 עדי (שמור בארנק של עדי)</option>
              <option value="joint">🏦 מזומן משותף</option>
            </select>
          </div>
          <div class="grid-2">
            <label><span class="lbl">עלות בפועל ב-₪ (אופ׳)</span><input type="number" step="0.01" inputmode="decimal" id="td-ils" placeholder="אוטו׳ לפי שער היום" class="field field-sm mono" /></label>
            <label><span class="lbl">תאריך טעינה</span><input type="date" id="td-date" value="${todayISO(0)}" class="field field-sm" /></label>
          </div>
          <div class="v82-pool-rule-banner" style="padding:7px 10px;font-size:11px">💡 השער של יום הטעינה ננעל על הארנק הזה — לא נוצר חוב עד שמשלמים ממנו בפועל.</div>
          </div><div class="v82-sheet-footer"><button type="submit" id="td-submit-btn" class="btn-teal" style="width:100%;padding:12px">💵 טען מזומן</button></div>
        </form>
      `;
    };

    // 4f. Trip Closeout Sheet
    Proto.buildTripCloseoutSheet = function () {
      const trip = this.selectedTrip; if (!trip) return '';
      const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
      const proj = computeTripFinishProjection(trip, sum, 'owners', this.fxCache);
      const defAction = getDefaultCloseoutAction(sum);
      return `
        <div class="sheet-head"><strong style="font-size:16px">🏁 סגירת עודף מזומן (${esc(trip.name)})</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div>
        <div class="impact-box">
          נשאר מזומן: <strong class="mono">${formatForeign(proj.remCents, trip.currency)}</strong> (≈ ${formatILS(proj.refundAgorot)})<br />
          <span style="font-size:11px;opacity:.9">${esc(formatPoolOwnerSnippet(trip, sum, this.user))}</span>
        </div>
        <form id="trip-closeout-form" class="stack-md">
          <div>
            <span class="lbl">מה עשיתם עם העודף שנשאר?</span>
            <select id="tco-keeper" class="field field-sm">
              <option value="owners" ${defAction === 'owners' ? 'selected' : ''}>👤 כל אחד נשאר עם המזומן שלו (${describeCloseoutDelta(0, this.user)})</option>
              <option value="joint" ${defAction === 'joint' ? 'selected' : ''}>🤝 חילקנו פיזית חצי-חצי (${describeCloseoutDelta(proj.jointSplitDelta, this.user)})</option>
              <option value="ronen">👨🏻‍💻 רונן לקח הכל (${describeCloseoutDelta(proj.ronenKeepDelta, this.user)})</option>
              <option value="adi">👩🏻 עדי לקחה הכל (${describeCloseoutDelta(proj.adiKeepDelta, this.user)})</option>
            </select>
          </div>
          <button type="submit" class="btn-emerald" style="width:100%;padding:13px">✅ סגור יתרת מזומן</button>
        </form>
      `;
    };

    // 4g. Trip Finish Sheet
    Proto.buildTripFinishSheet = function () {
      const tf = this.tripFinishDraft, trip = this.tripsMap[tf?.tripId] || this.selectedTrip;
      if (!tf || !trip) return '';
      const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
      const openTripTasks = this.tasksList.filter(t => t.category === 'trip' && !t.done && (!t.tripId || t.tripId === trip.id));
      const hasPoolRem = sum.pool.remainingCents > 0;
      const proj = computeTripFinishProjection(trip, sum, tf.poolAction, this.fxCache);
      return `
        <div class="sheet-head"><strong style="font-size:16px">🏁 סיום וסיכום טיול — ${esc(trip.name)}</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div>
        <section class="finish-hero">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
            <div><div style="font-size:12px;font-weight:800;opacity:.9">💰 סה״כ עלות הטיול</div><div class="mono" style="font-size:28px;font-weight:900;line-height:1.15;margin-top:2px">${formatILS(sum.totalCostAgorot)}</div><div style="font-size:11px;opacity:.9;margin-top:2px">${formatILS(Math.round(sum.totalCostAgorot / 2))} לאדם • ${sum.expenseOnly.length} הוצאות</div></div>
            <span class="trip-fx-pill mono">${trip.status === 'archived' ? '📦 ארכיון' : '🟢 פעיל'}</span>
          </div>
          <div class="hero-stats" style="padding-top:8px"><div class="hero-stat-box">✈️ מראש<strong class="mono">${formatILS(sum.preTripCostAgorot)}</strong></div><div class="hero-stat-box">🌍 שוטף<strong class="mono">${formatILS(sum.onTripCostAgorot)}</strong></div><div class="hero-stat-box">📅 ליום<strong class="mono">${sum.dailyAvgAgorot > 0 ? formatILS(sum.dailyAvgAgorot) : '—'}</strong></div></div>
        </section>
        <form id="trip-finish-form" class="stack-sm">
          ${hasPoolRem ? `
            <div class="finish-step">
              <div class="finish-step-head"><span>1️⃣ סגירת עודף מזומן</span><span class="badge badge-today mono">${formatForeign(proj.remCents, trip.currency)}</span></div>
              <div style="font-size:11px;color:var(--text-2);font-weight:700">${esc(formatPoolOwnerSnippet(trip, sum, this.user))}</div>
              <select id="tf-pool-action" class="field field-sm">
                <option value="owners" ${tf.poolAction === 'owners' ? 'selected' : ''}>👤 כל אחד נשאר עם המזומן שלו (${describeCloseoutDelta(0, this.user)})</option>
                <option value="joint" ${tf.poolAction === 'joint' ? 'selected' : ''}>🤝 חילקנו פיזית חצי-חצי (${describeCloseoutDelta(proj.jointSplitDelta, this.user)})</option>
                <option value="ronen" ${tf.poolAction === 'ronen' ? 'selected' : ''}>👨🏻‍💻 רונן לקח הכל (${describeCloseoutDelta(proj.ronenKeepDelta, this.user)})</option>
                <option value="adi" ${tf.poolAction === 'adi' ? 'selected' : ''}>👩🏻 עדי לקחה הכל (${describeCloseoutDelta(proj.adiKeepDelta, this.user)})</option>
                <option value="skip" ${tf.poolAction === 'skip' ? 'selected' : ''}>⏸️ אל תסגור כרגע</option>
              </select>
            </div>
          ` : ''}
          <div class="finish-step">
            <div class="finish-step-head"><span>${hasPoolRem ? '2️⃣' : '1️⃣'} מאזן סופי והתחשבנות</span><span id="tf-bal-badge" class="badge mono"></span></div>
            <div id="tf-bal-desc" style="font-size:12px;font-weight:800"></div>
            <label id="tf-settle-wrap" style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;color:var(--text-2);cursor:pointer"><input type="checkbox" id="tf-settle-now" ${tf.settleNow ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--emerald)" /><span id="tf-settle-lbl">רשום העברת סגירה ואפס מאזן</span></label>
          </div>
          <div class="finish-step">
            ${openTripTasks.length ? `<label style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;color:var(--text-2);cursor:pointer"><input type="checkbox" id="tf-close-tasks" ${tf.closeTasks ? 'checked' : ''} style="width:17px;height:17px;accent-color:var(--indigo)" /><span>✅ סמן גם ${openTripTasks.length} משימות טיול כהושלמו</span></label>` : ''}
            <label style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;color:var(--text-2);cursor:pointer"><input type="checkbox" id="tf-archive-trip" ${tf.archiveTrip ? 'checked' : ''} style="width:17px;height:17px;accent-color:var(--indigo)" /><span>📦 העבר את הטיול לארכיון וחזור למסך הבית</span></label>
            <label style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;color:var(--text-2);cursor:pointer"><input type="checkbox" id="tf-send-wa" ${tf.sendWa ? 'checked' : ''} style="width:17px;height:17px;accent-color:var(--emerald)" /><span>📲 פתח גם סיכום מלא ב-WhatsApp</span></label>
          </div>
          <button type="submit" id="tf-submit-btn" class="btn-emerald" style="width:100%;padding:14px;font-size:14px">🏁 סיים וסכם טיול</button>
        </form>
        <div class="grid-2"><button type="button" data-act="tf-copy-summary" class="btn-soft">📋 העתק סיכום</button><button type="button" data-act="tf-wa-summary" class="btn-soft" style="color:var(--emerald)">📲 שלח לוואטסאפ</button></div>
      `;
    };

    Proto.syncTripFinishUI = function () {
      const tf = this.tripFinishDraft, trip = this.tripsMap[tf?.tripId] || this.selectedTrip;
      if (!tf || !trip) return;
      const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
      const proj = computeTripFinishProjection(trip, sum, tf.poolAction, this.fxCache);
      const balCopy = this.getPersonalBalanceCopy({ balanceAgorot: proj.projectedBalance, openPersonal: sum.expenseOnly }, true);
      const badge = document.getElementById('tf-bal-badge');
      const desc = document.getElementById('tf-bal-desc');
      const sWrap = document.getElementById('tf-settle-wrap');
      const sLbl = document.getElementById('tf-settle-lbl');
      const sChk = document.getElementById('tf-settle-now');
      const subBtn = document.getElementById('tf-submit-btn');
      if (badge) { badge.className = `badge mono ${proj.projectedBalance === 0 ? 'badge-emerald' : proj.projectedBalance > 0 ? 'badge-indigo' : 'badge-pink'}`; badge.textContent = proj.projectedBalance === 0 ? '₪0 מאוזנים' : formatILS(Math.abs(proj.projectedBalance)); }
      if (desc) desc.textContent = proj.projectedBalance === 0 ? '✨ חשבון הטיול מאוזן לגמרי!' : `${balCopy.headline}: ${formatILS(Math.abs(proj.projectedBalance))}`;
      if (sWrap) sWrap.classList.toggle('hidden', proj.projectedBalance === 0);
      if (sLbl && proj.projectedBalance !== 0) sLbl.textContent = `🤝 רשום העברה של ${formatILS(Math.abs(proj.projectedBalance))} (${proj.projectedBalance > 0 ? 'עדי לרונן' : 'רונן לעדי'}) ואפס מאזן`;
      if (sChk && proj.projectedBalance === 0) { sChk.checked = false; tf.settleNow = false; }
      if (subBtn) {
        const actions = [];
        if (proj.remCents > 0 && tf.poolAction !== 'skip') actions.push('סגירת עודף');
        if (proj.projectedBalance !== 0 && tf.settleNow) actions.push('איפוס מאזן');
        if (tf.archiveTrip && trip.status !== 'archived') actions.push('ארכיון');
        subBtn.textContent = actions.length ? `🏁 בצע סיום טיול (${actions.join(' + ')})` : '✅ סגור חלון סיכום';
      }
    };

    Proto.composeTripSummaryText = function (trip) {
      if (!trip) return '';
      const base = this.getBaseAppUrl();
      const secretParam = (localStorage.getItem('ra_v6_cloud_secret') || '').trim();
      const linkParts = [];
      if (this.cloudUrl) linkParts.push(`cloud=${encodeURIComponent(this.cloudUrl)}`);
      if (secretParam) linkParts.push(`secret=${encodeURIComponent(secretParam)}`);
      linkParts.push('tab=travel');
      const link = `${base}?${linkParts.join('&')}`;
      const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
      const datesLine = trip.startDate ? `\n🗓️ תאריכים: ${trip.startDate.split('-').reverse().join('/')}${trip.endDate ? ' – ' + trip.endDate.split('-').reverse().join('/') : ''}` : '';
      const budgetAgorot = Math.round((Number(trip.budgetILS) || 0) * 100);
      const budgetLine = budgetAgorot > 0 ? `\n🎯 תקציב יעד: ${formatILS(budgetAgorot)} (${Math.round((sum.totalCostAgorot / budgetAgorot) * 100)}%)` : '';
      const dayLine = sum.dailyAvgAgorot > 0 ? `\n📅 ממוצע ליום (${sum.activeDaysCount} ימים): ${formatILS(sum.dailyAvgAgorot)}` : '';
      const poolLine = sum.pool.depositedCents > 0
        ? `\n💵 מזומן נותר: ${formatForeign(sum.pool.remainingCents, trip.currency)} מתוך ${formatForeign(sum.pool.depositedCents, trip.currency)} (${formatPoolOwnerSnippet(trip, sum, this.user)})`
        : '';
      const cats = Object.entries(sum.byCategory).sort((a, b) => b[1] - a[1]).map(([cid, v]) => {
        const c = TRIP_CATEGORIES[cid] || TRIP_CATEGORIES.other;
        return `• ${c.icon} ${c.label}: ${formatILS(v)} (${sum.totalCostAgorot > 0 ? Math.round((v / sum.totalCostAgorot) * 100) : 0}%)`;
      }).join('\n');
      return `✈️ *סיכום טיול — ${trip.name}*${trip.status === 'archived' ? ' (הסתיים ✅)' : ''}${datesLine}\n\n💰 *סה״כ עלות הטיול:* ${formatILS(sum.totalCostAgorot)} (${formatILS(Math.round(sum.totalCostAgorot / 2))} לאדם)\n• הזמנות מראש: ${formatILS(sum.preTripCostAgorot)}\n• שוטף בטיול: ${formatILS(sum.onTripCostAgorot)}${dayLine}${budgetLine}${poolLine}\n\n📊 *חלוקה לפי קטגוריות:*\n${cats || '• אין הוצאות עדיין'}\n\n🤝 *מאזן הטיול:* ${sum.direction.fullText}\n\n🔗 לפתיחה:\n${link}`;
    };
  };

  installSheetOverrides();
  const origEnsureSheets = Proto.ensureSheetsLoaded;
  if (typeof origEnsureSheets === 'function') {
    Proto.ensureSheetsLoaded = function (...args) {
      return origEnsureSheets.apply(this, args).then(res => {
        installSheetOverrides();
        return res;
      });
    };
  }

  const origRenderSheet = Proto.renderSheet;
  Proto.renderSheet = function (...args) {
    const out = origRenderSheet.apply(this, args);
    if (this.sheet) {
      // Remove any stray duplicate handle & enable True Flexbox Pinned Footer on travel input sheets
      document.querySelectorAll('#sheet-root .v82-sheet-handle').forEach(el => el.remove());
      const sp = document.querySelector('#sheet-root .sheet-panel');
      if (sp) {
        const isFlexTravel = ['trip-expense', 'edit-trip-expense', 'trip-deposit', 'trip-reconcile', 'trip-create'].includes(this.sheet);
        sp.classList.toggle('v82-flex-sheet', isFlexTravel);
      }
      this._v82SyncViewport?.();
      setTimeout(() => this._v82SyncViewport?.(), 140);
      setTimeout(() => this._v82SyncViewport?.(), 340);
      if (this.sheet === 'trip-expense') this.updateTripExpenseLive?.();
      else if (this.sheet === 'trip-deposit') this._v82SyncDepositPreview?.();
      else if (this.sheet === 'trip-create') this._v82SyncCreatePoolPreview?.();
      else if (this.sheet === 'edit-trip-expense') this._v82SyncEditTripPreview?.();
      else if (this.sheet === 'trip-reconcile') this._v82SyncReconcilePreview?.();
      else if (this.sheet === 'settings') syncSettingsVersionText();
    } else {
      this._v82EditDraft = null;
      this._v82ReconcileOwner = null;
      this._v82KbdHoldUntil = 0;
      this._v82InputSwapUntil = 0;
      this._v82TeEffAg = 0;
      this._v82EteEffAg = 0;
      this._v82RecoverViewport?.();
    }
    return out;
  };

  Proto.openTripFinish = function (tripId = '') {
    const trip = this.tripsMap[tripId] || this.selectedTrip;
    if (!trip) return;
    this.currentTripId = trip.id;
    const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
    const hasPoolRem = sum.pool.remainingCents > 0;
    this.tripFinishDraft = {
      tripId: trip.id,
      poolAction: hasPoolRem ? getDefaultCloseoutAction(sum) : 'skip',
      settleNow: sum.balanceAgorot !== 0,
      closeTasks: false,
      archiveTrip: trip.status !== 'archived',
      sendWa: false
    };
    this.sheet = 'trip-finish';
    this.renderSheet();
    this.renderNav();
  };

  // Safe CSV Export accepting EITHER trip object OR tripId string
  Proto.exportTripCSV = function (tripOrId = '') {
    const trip = (tripOrId && typeof tripOrId === 'object')
      ? tripOrId
      : (this.tripsMap[tripOrId] || this.selectedTrip);
    if (!trip) return;
    const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
    const csvEsc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['תאריך', 'סוג', 'תיאור', 'קטגוריה', 'אמצעי תשלום', 'משלם/ארנק', 'סכום במט״ח', 'מטבע', 'שער נעול', 'סכום בש״ח', 'השפעה על מאזן (₪)'];
    const lines = [header.map(csvEsc).join(',')];
    for (const e of sum.entries) {
      const delta = TravelFinanceEngine.entryDelta(e, sum);
      const meta = sum.entryMeta?.get(e.id);
      const effAg = meta?.effectiveCostAg ?? e.amountAgorot;
      const effRate = meta?.effectiveRate ?? e.rateUsed;
      const catLbl = (TRIP_CATEGORIES[e.category] || TRIP_CATEGORIES.other).label;
      const typeLbl = e.entryType === 'pool_deposit' ? 'טעינת מזומן' : e.entryType === 'pool_refund' ? 'סגירת עודף' : e.entryType === 'settlement' ? 'העברת התחשבנות' : 'הוצאה';
      const methLbl = (e.paymentMethod === 'shared_pool' || e.paymentMethod === 'personal_cash') ? 'מזומן' : e.paymentMethod === 'joint_card' ? 'אשראי משותף' : 'אשראי אישי';
      const payerLbl = e.paidBy === 'ronen' ? 'רונן' : e.paidBy === 'adi' ? 'עדי' : 'משותף';
      lines.push([
        e.date, typeLbl, e.title, catLbl, methLbl, payerLbl,
        (e.foreignCents / 100).toFixed(2), e.currency, effRate,
        (effAg / 100).toFixed(2), (delta / 100).toFixed(2)
      ].map(csvEsc).join(','));
    }
    const csv = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pulse-duo-trip-${trip.name.replace(/[^\w\u0590-\u05FF-]+/g, '_')}-${todayISO(0)}.csv`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
    this.toast(`יוצא קובץ CSV ל-${trip.name} 📊`, 'emerald');
  };

  // Enhance saveVoiceTripExpenses so cash voice expenses pick smart wallet & show exact locked Toast
  const origSaveVoiceTrip = Proto.saveVoiceTripExpenses;
  if (typeof origSaveVoiceTrip === 'function') {
    Proto.saveVoiceTripExpenses = function (trip, mode, items = [], fromAI = false) {
      const beforeIds = new Set(Object.keys(this.tripExpensesMap || {}));
      const res = origSaveVoiceTrip.call(this, trip, mode, items, fromAI);
      if (res && trip) {
        let added = Object.values(this.tripExpensesMap || {}).filter(x => x && x.tripId === trip.id && !beforeIds.has(x.id));
        if (added.length && trip.cashMode === 'shared_pool') {
          const preList = this.tripExpensesList.filter(x => x && beforeIds.has(x.id));
          const preSum = TravelFinanceEngine.computeTripSummary(trip, preList, this.fxCache);
          const jointEmpty = (preSum.pool.owners.joint.remainingCents || 0) <= 0;
          const smartPayer = pickSmartCashPayer(preSum, this.user, this.user);
          if (jointEmpty && smartPayer !== 'joint') {
            let rewrote = false;
            for (const x of added) {
              if (x.entryType === 'expense' && x.paymentMethod === 'shared_pool' && x.paidBy === 'joint') {
                const fixed = normTripExpense({ ...x, paidBy: smartPayer }, this.user);
                this.tripExpensesMap[fixed.id] = fixed;
                this.cloud?.atomicWrite?.('trip_expenses', fixed.id, fixed);
                rewrote = true;
              }
            }
            if (rewrote) {
              this.saveLocalImmediate?.();
              added = Object.values(this.tripExpensesMap || {}).filter(x => x && x.tripId === trip.id && !beforeIds.has(x.id));
            }
          }
        }
        const afterSum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
        if (added.length) {
          const totalDelta = added.reduce((s, x) => s + TravelFinanceEngine.entryDelta(x, afterSum), 0);
          const totalEffAg = added.reduce((s, x) => s + (afterSum.entryMeta?.get(x.id)?.effectiveCostAg ?? x.amountAgorot), 0);
          const dInfo = formatDeltaForUser(totalDelta, this.user, true);
          const label = added.length === 1 ? added[0].title : `${added.length} הוצאות`;
          const lastId = added[added.length - 1].id;
          this.toast(
            `${fromAI ? '✨ ' : ''}נשמר: ${label} (${formatILS(totalEffAg)}) • ${dInfo.text}`,
            totalDelta === 0 ? 'emerald' : (dInfo.btnCls === 'is-debt' ? 'amber' : 'emerald'),
            { label: '✏️ ערוך', onClick: () => { const cur = this.tripExpensesMap[lastId]; if (cur) { this.editingTripExpense = JSON.parse(JSON.stringify(cur)); this.sheet = 'edit-trip-expense'; this.renderSheet(); } } }
          );
        }
        this.renderMainPreservingFocus();
      }
      return res;
    };
  }

  const syncTeMetaBtn = () => {
    const td = app.tripExpenseDraft;
    const mb = document.getElementById('te-meta-toggle-btn');
    if (!td || !mb) return;
    const isOtherDate = Boolean(td.date && td.date !== todayISO(0));
    const hasCustomRate = Boolean(String(td.customRateStr || '').trim());
    mb.textContent = isOtherDate ? `📅 ${formatDateShortSlash(td.date)}` : '📅';
    mb.classList.toggle('is-active', Boolean(td.metaExpanded || isOtherDate || hasCustomRate));
  };

  // Live preview helpers
  app._v82RefreshTeControls = () => {
    const td = app.tripExpenseDraft, trip = app.tripsMap[td?.tripId] || app.selectedTrip;
    const host = document.getElementById('te-payment-controls');
    if (!td || !trip || !host) return;
    const sum = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache);
    host.innerHTML = buildPaymentControlsHtml('v82-te', trip, td, sum);
    const splitHost = document.getElementById('te-split-controls');
    if (splitHost) {
      const isJointCard = td.payMode !== 'cash' && td.paidBy === 'joint';
      const hasCustomDom = Boolean(document.getElementById('v82-te-custom-ronen'));
      if (!isJointCard && td.whoFor === 'custom' && hasCustomDom) {
        splitHost.querySelectorAll('[data-act="v82-te-whofor"]').forEach(b => b.classList.toggle('is-active', b.dataset.val === 'custom'));
        document.getElementById('v82-te-custom-wrap')?.classList.remove('hidden');
      } else {
        splitHost.innerHTML = buildInlineSplitHtml('v82-te', td);
      }
    }
    app.updateTripExpenseLive?.();
  };

  app._v82RefreshEteControls = () => {
    const ed = app._v82EditDraft, e = app.editingTripExpense;
    const trip = app.tripsMap[e?.tripId] || app.selectedTrip;
    const host = document.getElementById('ete-payment-controls');
    if (!ed || !trip || !host) return;
    const sum = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache);
    host.innerHTML = buildPaymentControlsHtml('v82-ete', trip, ed, sum)
      + buildInlineSplitHtml('v82-ete', ed);
    app._v82SyncEditTripPreview?.(false);
  };

  app._v82SyncDepositPreview = () => {
    const trip = app.selectedTrip;
    const prevEl = document.getElementById('td-live-preview');
    const btn = document.getElementById('td-submit-btn');
    if (!trip || !prevEl) return;
    const fx = FxEngine.getRate(app.fxCache, trip.currency);
    const ev = evalMathExpr(document.getElementById('td-amount')?.value || '');
    const amt = ev.valid ? ev.value : 0;
    const manualILS = parseFloat(document.getElementById('td-ils')?.value || '0') || 0;
    const sym = getCurrSym(trip.currency);
    const dateTag = fx.date ? formatDateShortSlash(fx.date) : formatDateShortSlash(todayISO(0));
    if (amt > 0) {
      const fc = Math.round(amt * 100);
      const ag = manualILS > 0 ? Math.round(manualILS * 100) : Math.round(fc * fx.rate);
      const effRate = fc > 0 ? ag / fc : fx.rate;
      prevEl.innerHTML = `<strong>${formatForeign(fc, trip.currency)} ≈ ${formatILS(ag)}</strong> • שער נעול ₪${formatRateDisplay(effRate)} (${manualILS > 0 ? 'עלות ידנית' : `יום ${dateTag}`})`;
      if (btn) btn.textContent = `💵 טען ${formatForeign(fc, trip.currency)} (${formatILS(ag)})`;
    } else {
      prevEl.innerHTML = `1 ${sym} = <strong>₪${formatRateDisplay(fx.rate)}</strong> (${fx.isFallback ? 'שער משוער' : `שער ${dateTag}`})`;
      if (btn) btn.textContent = '💵 טען מזומן';
    }
  };

  app._v82SyncCreatePoolPreview = () => {
    const curr = document.getElementById('tc-currency')?.value || 'EUR';
    const fx = FxEngine.getRate(app.fxCache, curr);
    const manualRate = parseFloat(document.getElementById('tc-pool-rate')?.value || '0');
    const rate = manualRate > 0 ? manualRate : fx.rate;
    const r = Math.max(0, parseFloat(document.getElementById('tc-pool-ronen')?.value || '0') || 0);
    const a = Math.max(0, parseFloat(document.getElementById('tc-pool-adi')?.value || '0') || 0);
    const j = Math.max(0, parseFloat(document.getElementById('tc-pool-joint')?.value || '0') || 0);
    const tot = r + a + j;
    const rh = document.getElementById('tc-rate-hint');
    const live = document.getElementById('tc-pool-ils-live');
    if (rh) rh.textContent = `₪${formatRateDisplay(rate)}`;
    if (live) live.textContent = tot > 0 ? `${formatForeign(Math.round(tot * 100), curr)} ≈ ${formatILS(Math.round(tot * rate * 100))}` : '₪0';
  };

  app._v82SyncEditTripPreview = (fromIls = false) => {
    const origEl = document.getElementById('ete-orig');
    const rateEl = document.getElementById('ete-rate');
    const currEl = document.getElementById('ete-curr');
    const ilsEl = document.getElementById('ete-ils-total');
    const box = document.getElementById('ete-live-preview');
    if (!origEl || !rateEl || !box) return;
    const ev = evalMathExpr(origEl.value || '');
    const orig = ev.valid ? ev.value : 0;
    const curr = currEl?.value || 'EUR';
    let rate = curr === 'ILS' ? 1 : (parseFloat(rateEl.value || '0') || 0);
    if (fromIls && ilsEl && orig > 0 && curr !== 'ILS') {
      const ilsVal = parseFloat(ilsEl.value || '0') || 0;
      if (ilsVal > 0) {
        rate = +(ilsVal / orig).toFixed(6);
        rateEl.value = String(rate);
      }
    }
    const ag = Math.round(orig * 100 * (rate || 1));
    if (!fromIls && ilsEl && orig > 0 && rate > 0) {
      ilsEl.value = (ag / 100).toFixed(ag % 100 ? 2 : 0);
    }
    const ed = app._v82EditDraft;
    const e = app.editingTripExpense;
    const subBtn = document.getElementById('ete-submit-btn');
    let shownAg = ag;
    let shownRate = rate;
    let rateNote = '';

    if (ed && e && e.entryType === 'expense' && subBtn) {
      const trip = app.tripsMap[e.tripId] || app.selectedTrip;
      const pm = resolvePaymentMethod(trip, ed.payMode, ed.paidBy);
      const editDate = document.getElementById('ete-date')?.value || e.date || todayISO(0);
      const dailyFxRate = curr === 'ILS' ? 1 : FxEngine.getRate(app.fxCache, curr).rate;
      const probeBaseAg = (pm === 'shared_pool' && curr === trip.currency) ? Math.round(orig * 100 * dailyFxRate) : ag;
      const probeRate = (pm === 'shared_pool' && curr === trip.currency) ? dailyFxRate : rate;
      const customRAg = Math.round((parseFloat(ed.customRonenStr) || 0) * 100);
      const enc0 = encodeSplitForStorage(ed.whoFor || 'both', ed.paidBy, probeBaseAg, customRAg);
      const makeCand = (encSplit) => normTripExpense({
        ...e,
        date: editDate,
        currency: curr,
        foreignCents: Math.round(orig * 100),
        rateUsed: probeRate,
        amountAgorot: probeBaseAg,
        paymentMethod: pm,
        paidBy: ed.paidBy,
        splitType: encSplit.splitType,
        ronenShareAgorot: encSplit.ronenShareAgorot,
        adiShareAgorot: encSplit.adiShareAgorot
      }, app.user);
      let preview = TravelFinanceEngine.previewNextEntryDelta(trip, app.tripExpensesList, makeCand(enc0), app.fxCache);
      if (pm === 'shared_pool' && orig > 0 && preview.effectiveCostAg > 0) {
        shownAg = preview.effectiveCostAg;
        shownRate = preview.meta?.effectiveRate || rate;
        rateNote = (preview.meta?.overCents || 0) > 0 ? ' (טעינה+יומי)' : ' (שער טעינה)';
      }
      app._v82EteEffAg = shownAg;
      if (ed.whoFor === 'custom' && shownAg > 0) {
        const shownILS = shownAg / 100;
        const activeId = document.activeElement?.id;
        if (activeId !== 'v82-ete-custom-ronen' && activeId !== 'v82-ete-custom-adi') {
          let rVal = parseFloat(ed.customRonenStr);
          if (!Number.isFinite(rVal) || rVal < 0) rVal = +(shownILS / 2).toFixed(2);
          if (rVal > shownILS) rVal = +shownILS.toFixed(2);
          ed.customRonenStr = String(rVal);
          ed.customAdiStr = String(Math.max(0, +(shownILS - rVal).toFixed(2)));
          const rIn = document.getElementById('v82-ete-custom-ronen');
          const aIn = document.getElementById('v82-ete-custom-adi');
          if (rIn && rIn.value !== ed.customRonenStr) rIn.value = ed.customRonenStr;
          if (aIn && aIn.value !== ed.customAdiStr) aIn.value = ed.customAdiStr;
        }
        const finalRAg = Math.min(shownAg, Math.max(0, Math.round((parseFloat(ed.customRonenStr) || 0) * 100)));
        if (shownAg !== probeBaseAg) {
          const scaledR = probeBaseAg > 0 ? Math.round((finalRAg * probeBaseAg) / shownAg) : finalRAg;
          const encExact = { splitType: 'custom', ronenShareAgorot: Math.min(probeBaseAg, Math.max(0, scaledR)), adiShareAgorot: Math.max(0, probeBaseAg - Math.min(probeBaseAg, Math.max(0, scaledR))) };
          preview = TravelFinanceEngine.previewNextEntryDelta(trip, app.tripExpensesList, makeCand(encExact), app.fxCache);
        }
        const sumHint = document.getElementById('v82-ete-custom-sum-hint');
        if (sumHint) {
          sumHint.textContent = `רונן ${formatILS(finalRAg)} + עדי ${formatILS(shownAg - finalRAg)} = ${formatILS(shownAg)}`;
        }
      }
      const dInfo = formatDeltaForUser(preview.delta, app.user, true);
      subBtn.classList.remove('is-credit', 'is-debt', 'is-neutral');
      subBtn.classList.add(pm === 'joint_card' || preview.delta === 0 ? 'is-neutral' : dInfo.btnCls);
      subBtn.textContent = preview.delta !== 0 ? `💾 שמור • ${dInfo.text}` : '💾 שמור שינויים';
    }

    box.innerHTML = orig > 0
      ? `<span>שווי: <strong>${formatILS(shownAg)}</strong></span><span>${formatForeign(Math.round(orig * 100), curr)} × ₪${formatRateDisplay(shownRate)}${rateNote}</span>`
      : `<span>הזן סכום תקין</span>`;
  };

  app._v82SyncReconcilePreview = () => {
    const trip = app.selectedTrip;
    const box = document.getElementById('tr-diff-preview');
    const inp = document.getElementById('tr-actual');
    if (!trip || !box || !inp) return;
    const sum = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache);
    const wk = app._v82ReconcileOwner || app.user;
    const ow = sum.pool.owners[wk];
    const recCents = ow?.remainingCents || 0;
    const parsed = parseNonNegativeAmount(inp.value || '');
    if (parsed.empty) {
      box.textContent = 'הזן את הסכום שנספר בפועל כדי לראות את ההפרש';
      return;
    }
    if (!parsed.valid) {
      box.textContent = '⚠️ הזן סכום תקין (0 ומעלה)';
      return;
    }
    const ev = parsed;
    const actCents = Math.round(ev.value * 100);
    const diffCents = recCents - actCents; // positive = missing cash (spent), negative = extra cash (deposit)
    const rate = ow?.weightedRate || sum.pool.weightedRate || FxEngine.getRate(app.fxCache, trip.currency).rate;
    const diffAg = Math.round(Math.abs(diffCents) * rate);
    if (diffCents === 0) {
      box.innerHTML = `<strong style="color:var(--emerald)">✨ בול על השקל! אין הפרש בארנק</strong>`;
    } else if (diffCents > 0) {
      const cand = normTripExpense({
        tripId: trip.id, entryType: 'expense', currency: trip.currency,
        foreignCents: diffCents, rateUsed: rate, amountAgorot: diffAg,
        paymentMethod: 'shared_pool', paidBy: wk, splitType: 'equal', date: todayISO(0)
      }, app.user);
      const prev = TravelFinanceEngine.previewNextEntryDelta(trip, app.tripExpensesList, cand, app.fxCache);
      const dInfo = formatDeltaForUser(prev.delta, app.user, true);
      box.innerHTML = `<span>חסר <strong>${formatForeign(diffCents, trip.currency)}</strong> (הוצאות קטנות במזומן)</span><span class="mono">${esc(dInfo.text)}</span>`;
    } else {
      box.innerHTML = `<span>עודף של <strong>+${formatForeign(Math.abs(diffCents), trip.currency)}</strong> — יתווסף לארנק ${getOwnerShortLabel(wk, app.user)}</span><span class="mono" style="color:var(--emerald)">₪0 חוב</span>`;
    }
  };

  const origRefreshFx = Proto.refreshFxRates;
  if (typeof origRefreshFx === 'function') {
    Proto.refreshFxRates = async function (...args) {
      const out = await origRefreshFx.apply(this, args);
      if (this.sheet === 'trip-deposit') this._v82SyncDepositPreview?.();
      else if (this.sheet === 'trip-create') this._v82SyncCreatePoolPreview?.();
      else if (this.sheet === 'trip-expense') this.updateTripExpenseLive?.();
      return out;
    };
  }

  // -----------------------------------------------------------------------
  // 5. Capture-Phase Event Interceptors for Travel Forms & New Controls
  // -----------------------------------------------------------------------
  document.addEventListener('input', (e) => {
    const id = e.target?.id;
    if (id === 'te-amount' && app.tripExpenseDraft) {
      app.tripExpenseDraft.amountStr = e.target.value;
      app.updateTripExpenseLive?.();
    } else if (id === 'te-title' && app.tripExpenseDraft) {
      const td = app.tripExpenseDraft;
      td.title = e.target.value;
      td.suggestDismissed = false;
      const trimmed = e.target.value.trim();
      const hasTxt = Boolean(trimmed);
      document.getElementById('te-title-clear')?.classList.toggle('hidden', !hasTxt);
      if (!hasTxt) {
        td.catManual = false;
        td.category = 'food';
        syncTeCatBadge();
      } else if (!td.catManual) {
        const guessed = inferTripCategory(trimmed, null);
        if (guessed && guessed !== td.category) {
          td.category = guessed;
          syncTeCatBadge();
          document.querySelectorAll('#te-cat-drawer .v82-cat-btn').forEach(b => b.classList.toggle('is-active', b.dataset.val === td.category));
        }
      }
      refreshTeSuggestStrip();
    } else if (id === 'te-custom-rate' && app.tripExpenseDraft) {
      app.tripExpenseDraft.customRateStr = e.target.value;
      syncTeMetaBtn();
      app.updateTripExpenseLive?.();
    } else if (id === 'v82-te-custom-ronen' && app.tripExpenseDraft) {
      const td = app.tripExpenseDraft;
      const trip = app.tripsMap[td.tripId] || app.selectedTrip;
      const sum = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache);
      const ev = evalMathExpr(td.amountStr);
      const rInfo = getExpenseDraftRate(trip, td, sum);
      const fallbackILS = ev.valid ? Math.round(ev.value * 100 * rInfo.rate) / 100 : 0;
      const totalILS = app._v82TeEffAg > 0 ? (app._v82TeEffAg / 100) : fallbackILS;
      td.customRonenStr = e.target.value;
      const r = Math.min(totalILS, Math.max(0, parseFloat(e.target.value) || 0));
      td.customAdiStr = String(Math.max(0, +(totalILS - r).toFixed(2)));
      const aIn = document.getElementById('v82-te-custom-adi');
      if (aIn) aIn.value = td.customAdiStr;
      app.updateTripExpenseLive?.();
    } else if (id === 'v82-te-custom-adi' && app.tripExpenseDraft) {
      const td = app.tripExpenseDraft;
      const trip = app.tripsMap[td.tripId] || app.selectedTrip;
      const sum = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache);
      const ev = evalMathExpr(td.amountStr);
      const rInfo = getExpenseDraftRate(trip, td, sum);
      const fallbackILS = ev.valid ? Math.round(ev.value * 100 * rInfo.rate) / 100 : 0;
      const totalILS = app._v82TeEffAg > 0 ? (app._v82TeEffAg / 100) : fallbackILS;
      td.customAdiStr = e.target.value;
      const a = Math.min(totalILS, Math.max(0, parseFloat(e.target.value) || 0));
      td.customRonenStr = String(Math.max(0, +(totalILS - a).toFixed(2)));
      const rIn = document.getElementById('v82-te-custom-ronen');
      if (rIn) rIn.value = td.customRonenStr;
      app.updateTripExpenseLive?.();
    } else if (id === 'v82-ete-custom-ronen' && app._v82EditDraft) {
      const orig = evalMathExpr(document.getElementById('ete-orig')?.value || '');
      const rate = parseFloat(document.getElementById('ete-rate')?.value || '1') || 1;
      const fallbackILS = orig.valid ? Math.round(orig.value * 100 * rate) / 100 : 0;
      const totILS = app._v82EteEffAg > 0 ? (app._v82EteEffAg / 100) : fallbackILS;
      app._v82EditDraft.customRonenStr = e.target.value;
      const r = Math.min(totILS, Math.max(0, parseFloat(e.target.value) || 0));
      app._v82EditDraft.customAdiStr = String(Math.max(0, +(totILS - r).toFixed(2)));
      const aIn = document.getElementById('v82-ete-custom-adi');
      if (aIn) aIn.value = app._v82EditDraft.customAdiStr;
      app._v82SyncEditTripPreview?.(false);
    } else if (id === 'v82-ete-custom-adi' && app._v82EditDraft) {
      const orig = evalMathExpr(document.getElementById('ete-orig')?.value || '');
      const rate = parseFloat(document.getElementById('ete-rate')?.value || '1') || 1;
      const fallbackILS = orig.valid ? Math.round(orig.value * 100 * rate) / 100 : 0;
      const totILS = app._v82EteEffAg > 0 ? (app._v82EteEffAg / 100) : fallbackILS;
      app._v82EditDraft.customAdiStr = e.target.value;
      const a = Math.min(totILS, Math.max(0, parseFloat(e.target.value) || 0));
      app._v82EditDraft.customRonenStr = String(Math.max(0, +(totILS - a).toFixed(2)));
      const rIn = document.getElementById('v82-ete-custom-ronen');
      if (rIn) rIn.value = app._v82EditDraft.customRonenStr;
      app._v82SyncEditTripPreview?.(false);
    } else if (id === 'td-amount' || id === 'td-ils') {
      app._v82SyncDepositPreview?.();
    } else if (id === 'tc-pool-ronen' || id === 'tc-pool-adi' || id === 'tc-pool-joint' || id === 'tc-pool-rate') {
      app._v82SyncCreatePoolPreview?.();
    } else if (id === 'ete-orig' || id === 'ete-rate') {
      app._v82SyncEditTripPreview?.(false);
    } else if (id === 'ete-ils-total') {
      app._v82SyncEditTripPreview?.(true);
    } else if (id === 'tr-actual') {
      app._v82SyncReconcilePreview?.();
    }
  }, true);

  document.addEventListener('change', (e) => {
    const id = e.target?.id;
    if (id === 'te-currency' && app.tripExpenseDraft) {
      app.tripExpenseDraft.currency = e.target.value;
      app.updateTripExpenseLive?.();
    } else if (id === 'te-date' && app.tripExpenseDraft) {
      app.tripExpenseDraft.date = e.target.value;
      syncTeMetaBtn();
      app.updateTripExpenseLive?.();
    } else if (id === 'ete-date' && app._v82EditDraft) {
      app._v82SyncEditTripPreview?.(false);
    } else if (id === 'tc-currency') {
      setTimeout(() => app._v82SyncCreatePoolPreview?.(), 0);
    } else if (id === 'ete-curr') {
      if (app._v82EditDraft) app._v82EditDraft.currency = e.target.value;
      const rateEl = document.getElementById('ete-rate');
      if (rateEl) {
        rateEl.value = e.target.value === 'ILS' ? '1' : String(FxEngine.getRate(app.fxCache, e.target.value).rate);
      }
      setTimeout(() => app._v82SyncEditTripPreview?.(false), 0);
    }
  }, true);


  const KBD_LOCK_SELECTOR = [
    '[data-act="v82-te-paymode"]',
    '[data-act="v82-te-payer"]',
    '[data-act="v82-te-whofor"]:not([data-val="custom"])',
    '[data-act="v82-te-suggest"]',
    '[data-act="v82-te-clear-title"]',
    '[data-act="v82-te-toggle-cat"]',
    '[data-act="te-cat"]',
    '[data-act="v82-te-toggle-calc"]',
    '[data-act="v82-te-toggle-meta"]',
    '[data-act="te-tip"]',
    'button.calc-btn'
  ].join(', ');

  const TE_HOLDABLE_INPUTS = new Set(['te-amount', 'te-title', 'v82-te-custom-ronen', 'v82-te-custom-adi']);
  let kbdHoldInputId = '';
  let kbdHoldVerifyTimer = null;
  let isRestoringKbdFocus = false;
  let suggestBlurTimer = null;
  let touchingSuggestStrip = false;

  const cancelSuggestBlur = () => {
    if (suggestBlurTimer) { clearTimeout(suggestBlurTimer); suggestBlurTimer = null; }
  };

  const armKbdHold = (inputId) => {
    kbdHoldInputId = inputId;
    app._v82KbdHoldUntil = Date.now() + 360;
    if (kbdHoldVerifyTimer) clearTimeout(kbdHoldVerifyTimer);
    kbdHoldVerifyTimer = setTimeout(() => {
      kbdHoldVerifyTimer = null;
      app._v82SyncViewport?.();
    }, 395);
  };

  const restoreTeKbdFocusIfHeld = (overrideInputId = '') => {
    const targetId = overrideInputId || kbdHoldInputId;
    if (!targetId || app.sheet !== 'trip-expense') return;
    const el = document.getElementById(targetId);
    if (!el || el.offsetParent === null) return;
    if (document.activeElement !== el) {
      isRestoringKbdFocus = true;
      try { el.focus({ preventScroll: true }); } catch { try { el.focus(); } catch {} }
      isRestoringKbdFocus = false;
    }
  };

  document.addEventListener('touchstart', (e) => {
    const target = e.target;
    if (target?.closest?.('#te-suggest-strip, [data-act="v82-te-clear-title"]')) {
      touchingSuggestStrip = true;
      cancelSuggestBlur();
    } else {
      touchingSuggestStrip = false;
    }

    // Lock keyboard & floating stage position when tapping ANY selection button in Trip Expense sheet!
    if (app.sheet === 'trip-expense') {
      if (target?.closest?.(KBD_LOCK_SELECTOR)) {
        const ae = document.activeElement;
        if (ae && TE_HOLDABLE_INPUTS.has(ae.id)) {
          armKbdHold(ae.id);
          if (ae.id === 'te-title') cancelSuggestBlur();
        }
      } else if (!target?.closest?.('input, textarea, label, #te-suggest-strip')) {
        kbdHoldInputId = '';
        app._v82KbdHoldUntil = 0;
      }
    }
  }, { capture: true, passive: true });

  document.addEventListener('touchend', () => {
    if (touchingSuggestStrip) {
      setTimeout(() => { touchingSuggestStrip = false; }, 260);
    }
  }, { capture: true, passive: true });

  document.addEventListener('focusin', (e) => {
    const id = e.target?.id;
    if (app.sheet === 'trip-expense' && TE_HOLDABLE_INPUTS.has(id)) {
      kbdHoldInputId = id;
    }
    if (id === 'te-title' && app.tripExpenseDraft) {
      cancelSuggestBlur();
      app.tripExpenseDraft.titleFocused = true;
      // Never pop suggestion strip back open when restoring focus after a button tap!
      if (!isRestoringKbdFocus) {
        if (app.tripExpenseDraft.catExpanded) {
          app.tripExpenseDraft.catExpanded = false;
          document.getElementById('te-cat-drawer')?.classList.add('hidden');
          syncTeCatBadge();
        }
        app.tripExpenseDraft.suggestDismissed = false;
        refreshTeSuggestStrip();
      }
    } else if (app.sheet === 'trip-expense' && app.tripExpenseDraft && e.target?.closest?.('#sheet-root') && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '')) {
      // Immediately close autocomplete chips when switching from description -> amount / custom split / rate!
      cancelSuggestBlur();
      app.tripExpenseDraft.titleFocused = false;
      document.getElementById('te-suggest-strip')?.classList.add('hidden');
    }
  }, true);

  document.addEventListener('focusout', (e) => {
    if (e.target?.id === 'te-title' && app.tripExpenseDraft) {
      cancelSuggestBlur();
      suggestBlurTimer = setTimeout(() => {
        if (touchingSuggestStrip) return;
        if (app._v82KbdHoldUntil && Date.now() < app._v82KbdHoldUntil) return;
        if (document.activeElement?.id === 'te-title') return;
        if (app.tripExpenseDraft) app.tripExpenseDraft.titleFocused = false;
        document.getElementById('te-suggest-strip')?.classList.add('hidden');
      }, 220);
    }
  }, true);

  document.addEventListener('mousedown', (e) => {
    if (app.sheet === 'trip-expense' && e.target?.closest?.(KBD_LOCK_SELECTOR)) {
      const ae = document.activeElement;
      if (ae && TE_HOLDABLE_INPUTS.has(ae.id)) {
        armKbdHold(ae.id);
        e.preventDefault();
        if (ae.id === 'te-title') cancelSuggestBlur();
      }
    }
  }, true);

  document.addEventListener('click', (e) => {
    const btn = e.target?.closest?.('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;

    // Add Trip Expense controls (all preserve iOS keyboard focus to prevent card jumps!)
    if (act === 'v82-te-paymode' && app.tripExpenseDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      const td = app.tripExpenseDraft;
      const trip = app.tripsMap[td.tripId] || app.selectedTrip;
      const nextMode = btn.dataset.val === 'cash' ? 'cash' : 'credit';
      td.payMode = nextMode;
      if (nextMode === 'cash') {
        const sum = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache);
        td.paidBy = pickSmartCashPayer(sum, td.paidBy, app.user);
        if (trip.cashMode === 'shared_pool' && td.currency !== trip.currency) {
          td.currency = trip.currency;
          const currSel = document.getElementById('te-currency');
          if (currSel) currSel.value = trip.currency;
        }
      } else if (td.paidBy === 'joint' && trip.cashMode !== 'shared_pool') {
        td.paidBy = app.user;
      }
      td.paymentMethod = resolvePaymentMethod(trip, td.payMode, td.paidBy);
      app._v82RefreshTeControls();
      restoreTeKbdFocusIfHeld();
      return;
    }

    if (act === 'v82-te-payer' && app.tripExpenseDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      const td = app.tripExpenseDraft;
      const trip = app.tripsMap[td.tripId] || app.selectedTrip;
      td.paidBy = btn.dataset.val || app.user;
      td.paymentMethod = resolvePaymentMethod(trip, td.payMode, td.paidBy);
      app._v82RefreshTeControls();
      restoreTeKbdFocusIfHeld();
      return;
    }

    if (act === 'v82-te-toggle-calc' && app.tripExpenseDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      const td = app.tripExpenseDraft;
      td.calcExpanded = !td.calcExpanded;
      if (td.calcExpanded) {
        td.metaExpanded = false;
        td.catExpanded = false;
        document.getElementById('te-meta-drawer')?.classList.add('hidden');
        document.getElementById('te-cat-drawer')?.classList.add('hidden');
        syncTeMetaBtn();
        syncTeCatBadge();
      }
      document.getElementById('te-smart-row')?.classList.toggle('is-calc-open', td.calcExpanded);
      document.getElementById('te-calc-drawer')?.classList.toggle('hidden', !td.calcExpanded);
      document.getElementById('te-calc-toggle-btn')?.classList.toggle('is-active', td.calcExpanded);
      if (td.calcExpanded) {
        document.getElementById('te-suggest-strip')?.classList.add('hidden');
        restoreTeKbdFocusIfHeld('te-amount');
      } else {
        restoreTeKbdFocusIfHeld();
      }
      app.updateTripExpenseLive?.();
      return;
    }

    if (act === 'v82-te-toggle-meta' && app.tripExpenseDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      const td = app.tripExpenseDraft;
      td.metaExpanded = !td.metaExpanded;
      if (td.metaExpanded) {
        td.suggestDismissed = true;
        document.getElementById('te-suggest-strip')?.classList.add('hidden');
        if (td.calcExpanded) {
          td.calcExpanded = false;
          document.getElementById('te-smart-row')?.classList.remove('is-calc-open');
          document.getElementById('te-calc-drawer')?.classList.add('hidden');
          document.getElementById('te-calc-toggle-btn')?.classList.remove('is-active');
        }
        if (td.catExpanded) {
          td.catExpanded = false;
          document.getElementById('te-cat-drawer')?.classList.add('hidden');
          syncTeCatBadge();
        }
      }
      document.getElementById('te-meta-drawer')?.classList.toggle('hidden', !td.metaExpanded);
      syncTeMetaBtn();
      restoreTeKbdFocusIfHeld();
      return;
    }

    if (act === 'v82-te-toggle-cat' && app.tripExpenseDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      const td = app.tripExpenseDraft;
      td.catExpanded = !td.catExpanded;
      if (td.catExpanded) {
        td.suggestDismissed = true;
        document.getElementById('te-suggest-strip')?.classList.add('hidden');
        if (td.metaExpanded) {
          td.metaExpanded = false;
          document.getElementById('te-meta-drawer')?.classList.add('hidden');
          syncTeMetaBtn();
        }
      }
      document.getElementById('te-cat-drawer')?.classList.toggle('hidden', !td.catExpanded);
      syncTeCatBadge();
      restoreTeKbdFocusIfHeld();
      return;
    }

    if (act === 'v82-te-suggest' && app.tripExpenseDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      cancelSuggestBlur();
      touchingSuggestStrip = false;
      const td = app.tripExpenseDraft;
      const val = btn.dataset.val || '';
      const sugCat = btn.dataset.cat || inferTripCategory(val, null);
      td.title = val;
      td.suggestDismissed = true;
      if (sugCat && !td.catManual) {
        td.category = sugCat;
        syncTeCatBadge();
        document.querySelectorAll('#te-cat-drawer .v82-cat-btn').forEach(b => b.classList.toggle('is-active', b.dataset.val === td.category));
      }
      const inp = document.getElementById('te-title');
      if (inp) inp.value = val;
      document.getElementById('te-title-clear')?.classList.toggle('hidden', !val);
      document.getElementById('te-suggest-strip')?.classList.add('hidden');
      restoreTeKbdFocusIfHeld('te-title');
      return;
    }

    if (act === 'v82-te-clear-title' && app.tripExpenseDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      cancelSuggestBlur();
      const td = app.tripExpenseDraft;
      td.title = '';
      td.catManual = false;
      td.category = 'food';
      td.titleFocused = true;
      td.suggestDismissed = false;
      syncTeCatBadge();
      document.querySelectorAll('#te-cat-drawer .v82-cat-btn').forEach(b => b.classList.toggle('is-active', b.dataset.val === 'food'));
      const inp = document.getElementById('te-title');
      if (inp) { inp.value = ''; inp.focus({ preventScroll: true }); }
      document.getElementById('te-title-clear')?.classList.add('hidden');
      refreshTeSuggestStrip();
      return;
    }

    if (act === 'v82-te-whofor' && app.tripExpenseDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      app.tripExpenseDraft.whoFor = btn.dataset.val || 'both';
      app._v82RefreshTeControls();
      if (app.tripExpenseDraft.whoFor === 'custom') {
        kbdHoldInputId = '';
        app._v82KbdHoldUntil = 0;
        setTimeout(() => document.getElementById('v82-te-custom-ronen')?.focus(), 40);
      } else {
        restoreTeKbdFocusIfHeld();
      }
      return;
    }

    if (act === 'te-cat' && app.tripExpenseDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      const td = app.tripExpenseDraft;
      td.category = btn.dataset.val || 'food';
      td.catManual = true;
      td.catExpanded = false;
      document.querySelectorAll('#te-cat-drawer .v82-cat-btn').forEach(b => b.classList.toggle('is-active', b.dataset.val === td.category));
      document.getElementById('te-cat-drawer')?.classList.add('hidden');
      syncTeCatBadge();
      app.updateTripExpenseLive?.();
      restoreTeKbdFocusIfHeld();
      return;
    }

    if (act === 'te-tip' && app.tripExpenseDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      const pct = Number(btn.dataset.pct) || 0;
      const ev = evalMathExpr(app.tripExpenseDraft.amountStr);
      if (ev.valid && ev.value > 0 && pct > 0) {
        const next = +(ev.value * (1 + pct / 100)).toFixed(2);
        app.tripExpenseDraft.amountStr = String(next);
        const inp = document.getElementById('te-amount');
        if (inp) inp.value = String(next);
        app.updateTripExpenseLive?.();
      }
      restoreTeKbdFocusIfHeld('te-amount');
      return;
    }

    // Edit Trip Expense controls
    if (act === 'v82-ete-paymode' && app._v82EditDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      const ed = app._v82EditDraft;
      const eObj = app.editingTripExpense;
      const trip = app.tripsMap[eObj?.tripId] || app.selectedTrip;
      ed.payMode = btn.dataset.val === 'cash' ? 'cash' : 'credit';
      if (ed.payMode === 'cash' && trip) {
        const sum = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache);
        if (ed.paidBy === 'joint' && (sum.pool.owners.joint.remainingCents || 0) <= 0) {
          ed.paidBy = pickSmartCashPayer(sum, app.user, app.user);
        }
        if (trip.cashMode === 'shared_pool' && ed.currency !== trip.currency) {
          ed.currency = trip.currency;
          const currEl = document.getElementById('ete-curr');
          if (currEl) currEl.value = trip.currency;
          const rateEl = document.getElementById('ete-rate');
          const wk = (ed.paidBy === 'ronen' || ed.paidBy === 'adi') ? ed.paidBy : 'joint';
          const wRate = sum.pool.owners[wk]?.weightedRate || sum.pool.weightedRate || FxEngine.getRate(app.fxCache, trip.currency).rate;
          if (rateEl && wRate > 0) rateEl.value = String(wRate);
        }
      }
      app._v82RefreshEteControls();
      return;
    }

    if (act === 'v82-ete-payer' && app._v82EditDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      app._v82EditDraft.paidBy = btn.dataset.val || app.user;
      app._v82RefreshEteControls();
      return;
    }

    if (act === 'v82-ete-whofor' && app._v82EditDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      const wf = btn.dataset.val || 'both';
      app._v82EditDraft.whoFor = wf;
      app._v82RefreshEteControls();
      return;
    }

    // Reconcile wallet selector
    if (act === 'v82-rec-owner') {
      e.preventDefault(); e.stopImmediatePropagation();
      app._v82ReconcileOwner = btn.dataset.val || app.user;
      app.renderSheet();
      return;
    }

    if (act === 'v82-travel-filter') {
      e.preventDefault(); e.stopImmediatePropagation();
      app._v82TravelFilter = btn.dataset.val || 'all';
      app.renderMain();
      return;
    }

    if (act === 'export-trip-csv') {
      e.preventDefault(); e.stopImmediatePropagation();
      app.exportTripCSV(btn.dataset.id || app.selectedTrip?.id);
      return;
    }

    if (act === 'peek-edit-trip-exp') {
      e.preventDefault(); e.stopImmediatePropagation();
      const te = app.tripExpensesMap[btn.dataset.id];
      if (!te) return;
      app.closePeek({ keepScrollLock: true });
      app.editingTripExpense = JSON.parse(JSON.stringify(te));
      app._v82EditDraft = null;
      app.sheet = 'edit-trip-expense';
      app.renderSheet();
      return;
    }

    if (act === 'peek-trip-deposit') {
      e.preventDefault(); e.stopImmediatePropagation();
      if (btn.dataset.id) app.currentTripId = btn.dataset.id;
      app.closePeek({ keepScrollLock: true });
      app.sheet = 'trip-deposit';
      app.renderSheet();
      return;
    }

    if (act === 'peek-trip-pool-exp') {
      e.preventDefault(); e.stopImmediatePropagation();
      const tr = app.tripsMap[btn.dataset.id] || app.selectedTrip;
      app.closePeek({ keepScrollLock: true });
      app.openTripExpenseSheet(tr?.id, { paymentMethod: 'shared_pool', currency: tr?.currency || 'EUR' });
      return;
    }

    if (act === 'tc-curr-chip') {
      setTimeout(() => app._v82SyncCreatePoolPreview?.(), 0);
    }
  }, true);

  document.addEventListener('submit', (e) => {
    const form = e.target;
    if (!form) return;

    // 1. trip-expense-form — Save with exact per-wallet rate, clear split encoding & personal Toast!
    if (form.id === 'trip-expense-form' && app.tripExpenseDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      const td = app.tripExpenseDraft;
      const trip = app.tripsMap[td.tripId] || app.selectedTrip;
      if (!trip) return;
      const rawAmtStr = document.getElementById('te-amount')?.value ?? td.amountStr;
      const ev = evalMathExpr(rawAmtStr);
      const amt = ev.valid ? ev.value : 0;
      if (!(amt > 0)) { app.toast(ev.error || 'הזן סכום תקין גדול מ-0', 'rose'); return; }

      const sumBefore = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache);
      const rInfo = getExpenseDraftRate(trip, td, sumBefore);
      const curr = td.currency || trip.currency;
      const foreignCents = Math.round(amt * 100);
      const pm = resolvePaymentMethod(trip, td.payMode, td.paidBy);
      const date = document.getElementById('te-date')?.value || td.date || todayISO(0);
      const dailyFxRate = curr === 'ILS' ? 1 : FxEngine.getRate(app.fxCache, curr).rate;
      const isCashPoolTripCurr = pm === 'shared_pool' && curr === trip.currency;
      const baseRate = isCashPoolTripCurr ? dailyFxRate : rInfo.rate;
      let storedRate = baseRate;
      let storedAgorot = Math.round(foreignCents * baseRate);
      let effectiveForSplit = storedAgorot;

      if (isCashPoolTripCurr) {
        const probe = normTripExpense({
          tripId: trip.id, entryType: 'expense', currency: curr, foreignCents,
          rateUsed: dailyFxRate, amountAgorot: storedAgorot, paymentMethod: pm,
          paidBy: td.paidBy, splitType: 'equal', date
        }, app.user);
        const pv = TravelFinanceEngine.previewNextEntryDelta(trip, app.tripExpensesList, probe, app.fxCache);
        if (pv.effectiveCostAg > 0) {
          effectiveForSplit = pv.effectiveCostAg;
          if ((pv.meta?.overCents || 0) === 0) {
            storedAgorot = pv.effectiveCostAg;
            storedRate = pv.meta?.effectiveRate || rInfo.rate;
          }
        }
      }

      const customRAg = Math.round((parseFloat(td.customRonenStr) || 0) * 100);
      let enc = encodeSplitForStorage(td.whoFor || 'both', td.paidBy, effectiveForSplit, customRAg);
      if (td.whoFor === 'custom' && storedAgorot > 0 && effectiveForSplit > 0 && storedAgorot !== effectiveForSplit) {
        const scaledR = Math.min(storedAgorot, Math.max(0, Math.round((enc.ronenShareAgorot * storedAgorot) / effectiveForSplit)));
        enc = { splitType: 'custom', ronenShareAgorot: scaledR, adiShareAgorot: Math.max(0, storedAgorot - scaledR) };
      }

      const titleInput = (document.getElementById('te-title')?.value ?? td.title ?? '').trim();
      const finalCatId = td.catManual ? (td.category || 'food') : (inferTripCategory(titleInput, td.category || 'food') || 'food');
      const cat = TRIP_CATEGORIES[finalCatId] || TRIP_CATEGORIES.other;
      if (titleInput) recordTripTitleHistory(titleInput, finalCatId);

      const exp = normTripExpense({
        tripId: trip.id,
        entryType: 'expense',
        title: titleInput || cat.label,
        category: finalCatId,
        currency: curr,
        foreignCents,
        rateUsed: storedRate,
        rateDate: todayISO(0),
        amountAgorot: storedAgorot,
        paymentMethod: pm,
        paidBy: td.paidBy,
        splitType: pm === 'joint_card' ? 'equal' : enc.splitType,
        ronenShareAgorot: enc.ronenShareAgorot,
        adiShareAgorot: enc.adiShareAgorot,
        date,
        createdBy: app.user
      }, app.user);

      // Remember sticky currency on trip
      if (trip.lastCurrency !== exp.currency) {
        app.saveTrip({ ...trip, lastCurrency: exp.currency }, '');
      }

      app.sheet = null;
      app.tripExpenseDraft = null;
      app.renderSheet();
      app.saveTripExpense(exp, 'הוסיף/ה הוצאת טיול');

      const sumAfter = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache);
      const delta = TravelFinanceEngine.entryDelta(exp, sumAfter);
      const effAg = sumAfter.entryMeta?.get(exp.id)?.effectiveCostAg ?? exp.amountAgorot;
      const dInfo = formatDeltaForUser(delta, app.user, true);

      FeedbackEngine.play('coin', app.settings.soundEnabled);
      app.toast(
        `${td.payMode === 'cash' ? '💵' : '✈️'} ${exp.title} (${formatILS(effAg)}) • ${pm === 'joint_card' ? 'אשראי משותף' : dInfo.text}`,
        'emerald',
        { label: '↩️ בטל', onClick: () => app.deleteTripExpense(exp.id) }
      );
      return;
    }

    // 2. trip-reconcile-form — Per-Wallet Reconciliation (shortage -> expense, surplus -> owner deposit!)
    if (form.id === 'trip-reconcile-form') {
      e.preventDefault(); e.stopImmediatePropagation();
      const trip = app.selectedTrip;
      if (!trip) return;
      const ev = parseNonNegativeAmount(document.getElementById('tr-actual')?.value || '');
      if (!ev.valid) { app.toast('הזן סכום תקין (0 ומעלה)', 'rose'); return; }
      const sum = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache);
      const wk = app._v82ReconcileOwner || app.user;
      const ow = sum.pool.owners[wk];
      const recCents = ow?.remainingCents || 0;
      const actCents = Math.round(ev.value * 100);
      const diffCents = recCents - actCents;
      app.sheet = null;
      app._v82ReconcileOwner = null;
      app.renderSheet();
      if (diffCents === 0) {
        app.toast('הארנק מאוזן בול על האגורה! ✨', 'emerald');
        return;
      }
      const rate = ow?.weightedRate || sum.pool.weightedRate || FxEngine.getRate(app.fxCache, trip.currency).rate;
      const absCents = Math.abs(diffCents);
      const agorot = Math.round(absCents * rate);

      if (diffCents > 0) {
        app.saveTripExpense(normTripExpense({
          tripId: trip.id,
          entryType: 'expense',
          title: `יישור מזומן (${USERS[wk]?.name || 'משותף'})`,
          category: 'other',
          currency: trip.currency,
          foreignCents: absCents,
          rateUsed: rate,
          rateDate: todayISO(0),
          amountAgorot: agorot,
          paymentMethod: 'shared_pool',
          paidBy: wk,
          splitType: 'equal',
          date: todayISO(0),
          createdBy: app.user
        }, app.user), 'יישר/ה יתרת מזומן');
        app.toast(`נוספה הוצאת יישור של ${formatForeign(absCents, trip.currency)} מ-${getOwnerShortLabel(wk, app.user)} ⚖️`, 'emerald');
      } else {
        app.saveTripExpense(normTripExpense({
          tripId: trip.id,
          entryType: 'pool_deposit',
          title: `השלמת עודף מזומן (${USERS[wk]?.name || 'משותף'})`,
          currency: trip.currency,
          foreignCents: absCents,
          rateUsed: rate,
          rateDate: todayISO(0),
          amountAgorot: agorot,
          paymentMethod: wk === 'joint' ? 'joint_card' : 'personal_cash',
          paidBy: wk,
          date: todayISO(0),
          createdBy: app.user
        }, app.user), 'הוסיף/ה עודף מזומן בספירה');
        app.toast(`נוספו +${formatForeign(absCents, trip.currency)} לארנק ${getOwnerShortLabel(wk, app.user)} (₪0 חוב) 💵`, 'emerald');
      }
      FeedbackEngine.play('complete', app.settings.soundEnabled);
      return;
    }

    // 3. trip-create-form: lock load-day date (todayISO(0)) & optional custom rate
    if (form.id === 'trip-create-form') {
      e.preventDefault(); e.stopImmediatePropagation();
      const name = document.getElementById('tc-name')?.value.trim();
      if (!name) return;
      const currency = document.getElementById('tc-currency')?.value || 'EUR';
      const cashMode = document.getElementById('tc-cashMode')?.value || 'shared_pool';
      const status = document.getElementById('tc-status-val')?.value || 'active';
      const startDate = document.getElementById('tc-startDate')?.value || '';
      const endDate = document.getElementById('tc-endDate')?.value || '';
      const budgetILS = Number(document.getElementById('tc-budgetILS')?.value) || 0;
      const trip = normTrip({ name, currency, lastCurrency: currency, cashMode, status, startDate, endDate, budgetILS, createdBy: app.user }, app.user);
      app.sheet = null;
      app.tab = 'travel';
      app.travelView = 'hub';
      app.saveTrip(trip, 'פתח/ה טיול');

      if (cashMode === 'shared_pool') {
        const fx = FxEngine.getRate(app.fxCache, currency);
        const manualRate = parseFloat(document.getElementById('tc-pool-rate')?.value || '0');
        const usedRate = manualRate > 0 ? manualRate : fx.rate;
        const depDate = todayISO(0);
        const rateDate = manualRate > 0 ? depDate : (fx.date || depDate);
        for (const d of [
          { payer: 'ronen', val: parseFloat(document.getElementById('tc-pool-ronen')?.value || '0'), title: 'טעינת מזומן פתיחה (רונן)' },
          { payer: 'adi', val: parseFloat(document.getElementById('tc-pool-adi')?.value || '0'), title: 'טעינת מזומן פתיחה (עדי)' },
          { payer: 'joint', val: parseFloat(document.getElementById('tc-pool-joint')?.value || '0'), title: 'טעינת מזומן פתיחה (משותף)' }
        ]) {
          if (d.val > 0) {
            const fc = Math.round(d.val * 100);
            app.saveTripExpense(normTripExpense({
              tripId: trip.id,
              entryType: 'pool_deposit',
              title: d.title,
              currency,
              foreignCents: fc,
              rateUsed: usedRate,
              rateDate,
              amountAgorot: Math.round(fc * usedRate),
              paymentMethod: d.payer === 'joint' ? 'joint_card' : 'personal_cash',
              paidBy: d.payer,
              date: depDate,
              createdBy: app.user
            }, app.user), '');
          }
        }
      }
      app.renderAll();
      FeedbackEngine.play('complete', app.settings.soundEnabled);
      app.toast(`הטיול "${trip.name}" נפתח! ✈️`, 'emerald', { label: '📋 צ׳ק-ליסט?', onClick: () => app.openTripChecklist(trip.id) });
      return;
    }

    // 4. trip-deposit-form
    if (form.id === 'trip-deposit-form') {
      e.preventDefault(); e.stopImmediatePropagation();
      const trip = app.selectedTrip;
      if (!trip) return;
      const ev = evalMathExpr(document.getElementById('td-amount')?.value || '');
      const amt = ev.valid ? ev.value : 0;
      if (!(amt > 0)) { app.toast(ev.error || 'הזן סכום מזומן תקין גדול מ-0', 'rose'); return; }
      const payer = document.getElementById('td-payer')?.value || app.user;
      const manualILS = parseFloat(document.getElementById('td-ils')?.value || '0') || 0;
      const date = document.getElementById('td-date')?.value || todayISO(0);
      const fx = FxEngine.getRate(app.fxCache, trip.currency);
      const fc = Math.round(amt * 100);
      const agorot = manualILS > 0 ? Math.round(manualILS * 100) : Math.round(fc * fx.rate);
      const rateUsed = fc > 0 ? (agorot / fc) : fx.rate;
      const rateDate = manualILS > 0 ? date : (fx.date || date);

      app.sheet = null;
      app.renderSheet();
      app.saveTripExpense(normTripExpense({
        tripId: trip.id,
        entryType: 'pool_deposit',
        title: `טעינת מזומן (${payer === 'joint' ? 'משותף' : USERS[payer].name})`,
        currency: trip.currency,
        foreignCents: fc,
        rateUsed,
        rateDate,
        amountAgorot: agorot,
        paymentMethod: payer === 'joint' ? 'joint_card' : 'personal_cash',
        paidBy: payer,
        date,
        createdBy: app.user
      }, app.user), 'טען/ה מזומן לטיול');
      FeedbackEngine.play('coin', app.settings.soundEnabled);
      app.toast(`נטענו ${formatForeign(fc, trip.currency)} לארנק ${getOwnerShortLabel(payer, app.user)} (שער ₪${formatRateDisplay(rateUsed)} • ללא חוב) 💵`, 'emerald');
      return;
    }

    // 5. trip-closeout-form
    if (form.id === 'trip-closeout-form') {
      e.preventDefault(); e.stopImmediatePropagation();
      const trip = app.selectedTrip;
      if (!trip) return;
      const keeper = document.getElementById('tco-keeper')?.value || 'owners';
      const sum = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache);
      const rem = Math.max(0, sum.pool.remainingCents);
      app.sheet = null;
      app.renderSheet();
      if (rem <= 0) return;
      const rate = sum.pool.weightedRate || FxEngine.getRate(app.fxCache, trip.currency).rate;
      const remAg = sum.pool.remainingAgorot > 0 ? sum.pool.remainingAgorot : Math.round(rem * rate);
      const isOwners = keeper === 'owners';
      app.saveTripExpense(normTripExpense({
        tripId: trip.id,
        entryType: 'pool_refund',
        title: isOwners
          ? 'סגירת עודף מזומן (כל אחד נשאר עם שלו)'
          : keeper === 'joint'
            ? 'סגירת עודף מזומן (חולק 50/50)'
            : `סגירת עודף מזומן (נשמר אצל ${USERS[keeper].name})`,
        currency: trip.currency,
        foreignCents: rem,
        rateUsed: rate,
        rateDate: todayISO(0),
        amountAgorot: remAg,
        paymentMethod: 'shared_pool',
        paidBy: isOwners ? 'joint' : keeper,
        splitType: isOwners ? 'for_self' : 'equal',
        notes: isOwners ? 'pool_closeout:owners' : '',
        date: todayISO(0),
        createdBy: app.user
      }, app.user), 'סגר/ה עודף מזומן');
      FeedbackEngine.play('complete', app.settings.soundEnabled);
      app.toast('יתרת המזומן נסגרה והמאזן התעדכן! 🏁', 'emerald');
      return;
    }

    // 6. trip-finish-form
    if (form.id === 'trip-finish-form' && app.tripFinishDraft) {
      e.preventDefault(); e.stopImmediatePropagation();
      const tf = app.tripFinishDraft, trip = app.tripsMap[tf.tripId] || app.selectedTrip;
      if (!trip) return;
      let sum = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache), didChange = false;
      if (sum.pool.remainingCents > 0 && tf.poolAction !== 'skip') {
        const rem = Math.max(0, sum.pool.remainingCents);
        const rate = sum.pool.weightedRate || FxEngine.getRate(app.fxCache, trip.currency).rate;
        const remAg = sum.pool.remainingAgorot > 0 ? sum.pool.remainingAgorot : Math.round(rem * rate);
        const keeper = ['owners', 'ronen', 'adi', 'joint'].includes(tf.poolAction) ? tf.poolAction : 'owners';
        const isOwners = keeper === 'owners';
        app.saveTripExpense(normTripExpense({
          tripId: trip.id,
          entryType: 'pool_refund',
          title: isOwners
            ? 'סגירת עודף מזומן (כל אחד נשאר עם שלו)'
            : keeper === 'joint'
              ? 'סגירת עודף מזומן (חולק 50/50)'
              : `סגירת עודף מזומן (נשמר אצל ${USERS[keeper].name})`,
          currency: trip.currency,
          foreignCents: rem,
          rateUsed: rate,
          rateDate: todayISO(0),
          amountAgorot: remAg,
          paymentMethod: 'shared_pool',
          paidBy: isOwners ? 'joint' : keeper,
          splitType: isOwners ? 'for_self' : 'equal',
          notes: isOwners ? 'pool_closeout:owners' : '',
          date: todayISO(0),
          createdBy: app.user
        }, app.user), 'סגר/ה עודף מזומן בסיום טיול');
        didChange = true;
        sum = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache);
      }
      if (tf.settleNow && sum.balanceAgorot !== 0) {
        const paidBy = sum.balanceAgorot > 0 ? 'adi' : 'ronen', absAg = Math.abs(sum.balanceAgorot);
        app.saveTripExpense(normTripExpense({
          tripId: trip.id,
          entryType: 'settlement',
          title: `העברת סגירת טיול (${USERS[paidBy].name} ← ${paidBy === 'adi' ? 'רונן' : 'עדי'})`,
          currency: 'ILS',
          foreignCents: absAg,
          rateUsed: 1,
          amountAgorot: absAg,
          paymentMethod: 'personal_card',
          paidBy,
          splitType: 'settlement',
          date: todayISO(0),
          createdBy: app.user
        }, app.user), 'סגר/ה חשבון טיול');
        didChange = true;
      }
      if (tf.closeTasks) {
        const nowIso = new Date().toISOString();
        const openTripTasks = app.tasksList.filter(t => t.category === 'trip' && !t.done && (!t.tripId || t.tripId === trip.id));
        for (const t of openTripTasks) {
          const doneT = normTask({ ...t, done: true, completedAt: nowIso, completedBy: app.user, updatedAt: nowIso }, app.user);
          app.tasksMap[doneT.id] = doneT;
          app.cloud.atomicWrite('tasks', doneT.id, doneT);
        }
        if (openTripTasks.length) didChange = true;
      }
      let finalTrip = app.tripsMap[trip.id] || trip;
      if (tf.archiveTrip && finalTrip.status !== 'archived') {
        app.saveTrip({ ...finalTrip, status: 'archived' }, 'סיים/ה וארכב/ה טיול');
        app.hubTiles.travel = false;
        app.tab = app.startTab === 'travel' ? 'hub' : app.startTab;
        app.travelView = 'hub';
        finalTrip = app.tripsMap[trip.id] || { ...finalTrip, status: 'archived' };
        didChange = true;
      }
      const shouldSendWa = Boolean(tf.sendWa);
      app.sheet = null;
      app.tripFinishDraft = null;
      app.saveLocalImmediate();
      app.renderAll();
      if (didChange) {
        FeedbackEngine.play('complete', app.settings.soundEnabled);
        FeedbackEngine.confetti();
        app.toast(`הטיול "${finalTrip.name}" סוכם ונסגר בהצלחה! 🏁✈️`, 'emerald');
      }
      if (shouldSendWa) window.open(`https://wa.me/?text=${encodeURIComponent(app.composeTripSummaryText(finalTrip))}`, '_blank');
      return;
    }

    // 7. edit-trip-expense-form
    if (form.id === 'edit-trip-expense-form' && app.editingTripExpense) {
      e.preventDefault(); e.stopImmediatePropagation();
      const prev = app.editingTripExpense;
      const trip = app.tripsMap[prev.tripId] || app.selectedTrip;
      const ev = evalMathExpr(document.getElementById('ete-orig')?.value || '');
      const orig = ev.valid ? ev.value : 0;
      if (!(orig > 0)) { app.toast(ev.error || 'הזן סכום תקין גדול מ-0', 'rose'); return; }
      const curr = document.getElementById('ete-curr')?.value || prev.currency;
      const rate = curr === 'ILS' ? 1 : (parseFloat(document.getElementById('ete-rate')?.value || '0') || prev.rateUsed);
      const fc = Math.round(orig * 100);
      const agorot = Math.round(fc * rate);

      let updated;
      if (prev.entryType === 'expense' && app._v82EditDraft) {
        const ed = app._v82EditDraft;
        const pm = resolvePaymentMethod(trip, ed.payMode, ed.paidBy);
        const editDate = document.getElementById('ete-date')?.value || prev.date;
        const dailyFxRate = curr === 'ILS' ? 1 : FxEngine.getRate(app.fxCache, curr).rate;
        let storedRate = rate;
        let storedAg = agorot;
        let effectiveForSplit = agorot;
        if (pm === 'shared_pool' && trip && curr === trip.currency) {
          const baseAg = Math.round(fc * dailyFxRate);
          const probe = normTripExpense({
            ...prev,
            date: editDate,
            currency: curr,
            foreignCents: fc,
            rateUsed: dailyFxRate,
            amountAgorot: baseAg,
            paymentMethod: pm,
            paidBy: ed.paidBy
          }, app.user);
          const pv = TravelFinanceEngine.previewNextEntryDelta(trip, app.tripExpensesList, probe, app.fxCache);
          if (pv.effectiveCostAg > 0) {
            effectiveForSplit = pv.effectiveCostAg;
            if ((pv.meta?.overCents || 0) === 0) {
              storedAg = pv.effectiveCostAg;
              storedRate = pv.meta?.effectiveRate || rate;
            } else {
              storedAg = baseAg;
              storedRate = dailyFxRate;
            }
          }
        }
        const customRAg = Math.round((parseFloat(ed.customRonenStr) || 0) * 100);
        let enc = encodeSplitForStorage(ed.whoFor || 'both', ed.paidBy, effectiveForSplit, customRAg);
        if (ed.whoFor === 'custom' && storedAg > 0 && effectiveForSplit > 0 && storedAg !== effectiveForSplit) {
          const scaledR = Math.min(storedAg, Math.max(0, Math.round((enc.ronenShareAgorot * storedAg) / effectiveForSplit)));
          enc = { splitType: 'custom', ronenShareAgorot: scaledR, adiShareAgorot: Math.max(0, storedAg - scaledR) };
        }
        updated = normTripExpense({
          ...prev,
          createdAt: prev.createdAt,
          title: document.getElementById('ete-title')?.value.trim() || prev.title,
          date: editDate,
          currency: curr,
          foreignCents: fc,
          rateUsed: storedRate,
          amountAgorot: storedAg,
          paymentMethod: pm,
          paidBy: ed.paidBy,
          splitType: pm === 'joint_card' ? 'equal' : enc.splitType,
          ronenShareAgorot: enc.ronenShareAgorot,
          adiShareAgorot: enc.adiShareAgorot,
          category: document.getElementById('ete-cat')?.value || prev.category
        }, app.user);
      } else {
        const rawPayer = document.getElementById('ete-payer')?.value || prev.paidBy;
        const isOwnersRefund = prev.entryType === 'pool_refund' && rawPayer === 'owners';
        const split = isOwnersRefund ? 'for_self' : (prev.entryType === 'pool_refund' ? 'equal' : prev.splitType);
        const notes = isOwnersRefund ? 'pool_closeout:owners' : (prev.entryType === 'pool_refund' ? '' : prev.notes);
        updated = normTripExpense({
          ...prev,
          createdAt: prev.createdAt,
          title: document.getElementById('ete-title')?.value.trim() || prev.title,
          date: document.getElementById('ete-date')?.value || prev.date,
          currency: curr,
          foreignCents: fc,
          rateUsed: rate,
          amountAgorot: agorot,
          paidBy: isOwnersRefund ? 'joint' : rawPayer,
          splitType: split,
          notes
        }, app.user);
      }

      app.sheet = null;
      app.editingTripExpense = null;
      app._v82EditDraft = null;
      app.renderSheet();
      app.saveTripExpense(updated, 'ערך/ה תנועת טיול');
      app.toast('תנועת הטיול עודכנה! ✏️', 'emerald');
    }
  }, true);

  // -----------------------------------------------------------------------
  // 6. Built-in Live Smoke Audit (Zero Firebase Writes!)
  // -----------------------------------------------------------------------
  app.runV82TravelAudit = () => {
    const checks = [];
    const ok = (name, pass, detail = '') => checks.push({ name, pass: Boolean(pass), detail });
    const mockTrip = normTrip({ id: '__audit_trip__', name: 'לרנקה בדיקה', currency: 'EUR', cashMode: 'shared_pool', startDate: '2026-12-18' });
    const fx = { rates: { EUR: 4.0, ILS: 1 }, date: '2026-12-14', source: 'test' };

    const depAdi = normTripExpense({ id: 'd1', tripId: mockTrip.id, entryType: 'pool_deposit', currency: 'EUR', foreignCents: 30000, rateUsed: 4.0, amountAgorot: 120000, paymentMethod: 'personal_cash', paidBy: 'adi', date: '2026-12-14' });
    const depRonen = normTripExpense({ id: 'd2', tripId: mockTrip.id, entryType: 'pool_deposit', currency: 'EUR', foreignCents: 10000, rateUsed: 3.8, amountAgorot: 38000, paymentMethod: 'personal_cash', paidBy: 'ronen', date: '2026-12-14' });

    // T1: Loading both wallets -> ZERO debt!
    const s1 = TravelFinanceEngine.computeTripSummary(mockTrip, [depAdi, depRonen], fx);
    ok('T1_DepositsZeroPhantomDebt', s1.balanceAgorot === 0 && s1.pool.remainingCents === 40000 && s1.pool.owners.adi.remainingCents === 30000 && s1.pool.owners.ronen.remainingCents === 10000, `bal=${s1.balanceAgorot}`);

    // T2: Adi pays €100 cash (equal) -> deducts ONLY from Adi's wallet! Ronen's €100 untouched!
    const exp1 = normTripExpense({ id: 'e1', tripId: mockTrip.id, entryType: 'expense', currency: 'EUR', foreignCents: 10000, rateUsed: 4.0, amountAgorot: 40000, paymentMethod: 'shared_pool', paidBy: 'adi', splitType: 'equal', date: '2026-12-18' });
    const s2 = TravelFinanceEngine.computeTripSummary(mockTrip, [depAdi, depRonen, exp1], fx);
    ok('T2_PerWalletDeductionAdiOnly', s2.balanceAgorot === -20000 && s2.pool.owners.adi.remainingCents === 20000 && s2.pool.owners.ronen.remainingCents === 10000, `bal=${s2.balanceAgorot} r=${s2.pool.owners.ronen.remainingCents} a=${s2.pool.owners.adi.remainingCents}`);

    // T3: Adi pays €40 cash ONLY FOR RONEN -> Ronen owes Adi additional ₪160 (total -36000)
    const exp2 = normTripExpense({ id: 'e2', tripId: mockTrip.id, entryType: 'expense', currency: 'EUR', foreignCents: 4000, rateUsed: 4.0, amountAgorot: 16000, paymentMethod: 'shared_pool', paidBy: 'adi', splitType: 'for_other', date: '2026-12-18' });
    const s3 = TravelFinanceEngine.computeTripSummary(mockTrip, [depAdi, depRonen, exp1, exp2], fx);
    ok('T3_AdiCashOnlyForRonen', s3.balanceAgorot === -36000 && s3.pool.owners.adi.remainingCents === 16000 && s3.pool.owners.ronen.remainingCents === 10000, `bal=${s3.balanceAgorot}`);

    // T4: Ronen pays €50 cash (equal, locked @ 3.80 = ₪190) -> Adi owes Ronen ₪95 (+9500) -> net -26500
    const exp3 = normTripExpense({ id: 'e3', tripId: mockTrip.id, entryType: 'expense', currency: 'EUR', foreignCents: 5000, rateUsed: 3.8, amountAgorot: 19000, paymentMethod: 'shared_pool', paidBy: 'ronen', splitType: 'equal', date: '2026-12-18' });
    const s4 = TravelFinanceEngine.computeTripSummary(mockTrip, [depAdi, depRonen, exp1, exp2, exp3], fx);
    ok('T4_RonenWalletLockedRate380', s4.balanceAgorot === -26500 && s4.pool.owners.ronen.remainingCents === 5000 && s4.pool.owners.adi.remainingCents === 16000, `bal=${s4.balanceAgorot}`);

    // T5: Overdraft isolation: Ronen spends €80 cash when only €50 left -> does NOT touch Adi's wallet!
    const expOver = normTripExpense({ id: 'e4', tripId: mockTrip.id, entryType: 'expense', currency: 'EUR', foreignCents: 8000, rateUsed: 4.0, amountAgorot: 32000, paymentMethod: 'shared_pool', paidBy: 'ronen', splitType: 'equal', date: '2026-12-19' });
    const s5 = TravelFinanceEngine.computeTripSummary(mockTrip, [depAdi, depRonen, exp1, exp2, exp3, expOver], fx);
    ok('T5_OverdraftNoDesyncNoSteal', s5.pool.owners.adi.remainingCents === 16000 && s5.pool.owners.ronen.remainingCents === 0 && s5.pool.remainingCents === 16000 && s5.pool.owners.ronen.overdraftCents === 3000);

    // T6: Closeout owners -> zero extra debt
    const refOwners = normTripExpense({ id: 'r1', tripId: mockTrip.id, entryType: 'pool_refund', currency: 'EUR', foreignCents: 21000, rateUsed: 4.0, amountAgorot: 84000, paymentMethod: 'shared_pool', paidBy: 'joint', splitType: 'for_self', notes: 'pool_closeout:owners', date: '2026-12-21' });
    const s6 = TravelFinanceEngine.computeTripSummary(mockTrip, [depAdi, depRonen, exp1, exp2, exp3, refOwners], fx);
    ok('T6_CloseoutOwnersZeroExtra', s6.balanceAgorot === -26500 && s6.pool.remainingCents === 0, `bal=${s6.balanceAgorot}`);

    // T7: Reconcile to 0 parser & all 7 categories present
    ok('T7_ZeroReconcileAndAll7Categories', parseNonNegativeAmount('0').valid && parseNonNegativeAmount('0').value === 0 && parseNonNegativeAmount('5-5').valid && parseNonNegativeAmount('5-5').value === 0 && Object.keys(TRIP_CATEGORIES).length === 7);

    // T8: CSS + Popup hardening + Smart Auto-Categorizer
    ok('T8_CssPopupAndAutoCategory', Boolean(document.getElementById('v82-travel-css')) && Boolean(window.__v825PopupHardeningInstalled) && inferTripCategory('קפה הפוך') === 'coffee' && inferTripCategory('מונית לשדה') === 'transport' && inferTripCategory('טברנה בנמל') === 'food' && inferTripCategory('יקב אומודוס') === 'attractions');

    // T9: Version 8.2.11 synced visibly
    ok('T9_Version8211VisibleSync', window.PULSE_DUO_VERSION === '8.2.11');

    const passed = checks.filter(c => c.pass).length;
    console.table(checks);
    return { version: V82_VERSION, status: passed === checks.length ? 'PASS' : 'FAIL', score: `${passed}/${checks.length}`, checks };
  };

  if (app.tab === 'travel' || app.tab === 'hub') {
    app.renderMainPreservingFocus();
  }
}

if (typeof window !== 'undefined') {
  let tries = 0;
  const boot = () => {
    if (window.app) {
      applyV82TravelFix(window.app);
      return;
    }
    if (++tries < 120) setTimeout(boot, 50);
  };
  boot();
}
