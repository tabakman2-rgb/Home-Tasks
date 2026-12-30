// Pulse Duo — SpareEat Radar v1.4.2-Lite Main View (Anonymous On-Demand, Multi-PID, Monthly Tracking-Days Quota)
import { escapeHtml, triggerHaptic } from '../vouchers/config.js';
import { showToast } from '../vouchers/ui-modals.js';
import {
  HOME_COORDS, getRadarConfig, saveRadarSettings, buildLogoUrl,
  fetchWatches, armWatch, cancelWatch, updateWatchWho, rearmWatch, triggerPollNow, triggerCatalogRefresh, syncQuota,
  getCachedCatalogSync, fetchCatalog, fetchJournal, getStorePhotoUrl, getCachedStorePhotoUrlSync,
  getCachedStatsSync, fetchStats, manageCalibration,
  haversineKm, searchPlacesIsrael, loadRecentPlaces, saveRecentPlace, formatDistanceHe, openStoreNav,
  todayIsraelISO, formatNextPickupHe, formatWakeTimeHe, formatShortDateHe
} from './api.js?v=1.3.7';
import { buildTodayContext, computeTodayStatus, computePrimaryWatchIntent, getStorePickupWindowDisplay, buildWatchForecastSummary } from './oracle.js?v=1.3.7';
import {
  openTimingOracleModal, openScheduleModal, openAiAuditModal,
  openJournalModal, openPhotoLightbox, closeSpareEatModal, closePhotoLightbox
} from './ui-modals.js?v=1.3.7';

const NOTIFY_SCOPE_KEY = 'ra_v85_se_notify_scope';

function loadNotifyScope() {
  try { return localStorage.getItem(NOTIFY_SCOPE_KEY) === 'both' ? 'both' : 'me'; } catch { return 'me'; }
}

function getPreferredWho() {
  const { activeUser } = getRadarConfig();
  return state.notifyScope === 'both' ? 'both' : activeUser;
}

const state = {
  watches: [],
  notifyScope: loadNotifyScope(),
  maxActive: 5,
  meta: {},
  journal: [],
  catalog: [],
  catalogUpdatedAtMs: 0,
  statsMap: {},
  statsUpdatedAtMs: 0,
  statsDays: {},
  statsOverrideCount: 0,
  oracleFilter: 'all', // 'all' | 'today' | 'tonight'
  focusMode: false,
  query: '',
  minStars: 0,
  geoCenter: null,
  placeCandidates: [],
  recentPlaces: loadRecentPlaces(),
  radiusKm: 5,
  geoLoading: false,
  cfgOpen: false,
  loading: false,
  highlightWatchId: ''
};

let cssInjected = false;
let refreshSeq = 0;
let geoSearchSeq = 0;
let searchDebounceTimer = null;
let catalogPollRunId = 0;
const pendingWhoIds = new Set();
let catalogByKey = new Map();
let journalByKey = new Map();
let armedByKey = new Map();

function rebuildIndexes() {
  catalogByKey = new Map();
  for (const s of state.catalog) {
    if (s?.k) catalogByKey.set(s.k, s);
  }
  journalByKey = new Map();
  for (const j of state.journal) {
    if (j?.storeKey) journalByKey.set(j.storeKey, j);
  }
  armedByKey = new Map();
  for (const w of state.watches) {
    if (w && w.status === 'ARMED') {
      const wk = getWatchKey(w);
      if (wk) armedByKey.set(wk, w);
    }
  }
}

function navigateBackToHubLocal() {
  catalogPollRunId++;
  closePhotoLightbox();
  closeSpareEatModal();
  const app = window.app;
  if (app && typeof app.renderMain === 'function') {
    app.tab = 'hub';
    app.sheet = null;
    try { app.renderHeader?.(); } catch {}
    try { app.renderMain?.(); } catch {}
    try { app.renderNav?.(); } catch {}
    return true;
  }
  return false;
}

function ensureStylesheet() {
  if (cssInjected || document.getElementById('se-radar-css-link')) return;
  cssInjected = true;
  const link = document.createElement('link');
  link.id = 'se-radar-css-link';
  link.rel = 'stylesheet';
  link.href = './css/spareeat.css?v=1.3.7';
  document.head.appendChild(link);
}

function getWatchKey(w) {
  return w?.storeKey || (Number(w?.storeId) > 0 ? `pid_${w.storeId}` : '');
}

function getArmedWatches() {
  return state.watches.filter((w) => w && w.status === 'ARMED');
}

function findArmedWatchForStore(storeKey) {
  return armedByKey.get(storeKey) || null;
}

function getRecentTriggeredWatches() {
  const cutoff = Date.now() - 12 * 3600 * 1000;
  return state.watches.filter((w) =>
    w && w.status === 'TRIGGERED' &&
    ((Number(w.triggeredAtMs) || 0) >= cutoff || w.watchId === state.highlightWatchId)
  );
}

function findCatalogStore(storeKey) {
  return catalogByKey.get(storeKey) || null;
}

function findJournalEntry(storeKey) {
  return journalByKey.get(storeKey) || null;
}

function hasAnyStatsData() {
  return Object.keys(state.statsMap || {}).length > 0;
}

function storePayloadFromCatalog(c) {
  const pids = Array.isArray(c.pids) && c.pids.length ? c.pids : (c.id > 0 ? [c.id] : []);
  return {
    storeKey: c.k,
    storeId: c.id || pids[0] || 0,
    pids,
    storeName: c.n || c.en || 'חנות',
    logo: c.lg || '',
    price: c.p || 0,
    nextPickupHour: c.nh || ''
  };
}

function storePayloadFromJournal(j) {
  const cat = findCatalogStore(j.storeKey);
  const pids = Array.isArray(cat?.pids) && cat.pids.length
    ? cat.pids
    : ((j.storeId || cat?.id) > 0 ? [j.storeId || cat.id] : []);
  return {
    storeKey: j.storeKey,
    storeId: j.storeId || cat?.id || pids[0] || 0,
    pids,
    storeName: j.storeName || cat?.n || 'חנות',
    logo: j.logo || cat?.lg || '',
    price: j.price || cat?.p || 0,
    nextPickupHour: cat?.nh || ''
  };
}

function getCardWatchIntent(storeKey, todayCtx, status = null) {
  return computePrimaryWatchIntent(
    state.statsMap?.[storeKey] || null,
    state.statsDays,
    findArmedWatchForStore(storeKey),
    todayCtx,
    status
  );
}

function renderPickupChipsHtml(storeKey, todayCtx, status = null, explicitWatch = null) {
  const w = explicitWatch || findArmedWatchForStore(storeKey);
  const pw = getStorePickupWindowDisplay(state.statsMap?.[storeKey], w, todayCtx, status);
  if (!pw || !pw.primary) return '';
  const tagPart = pw.dayTag ? ` ${escapeHtml(pw.dayTag)}` : '';
  const liveCls = pw.isLive ? ' live' : '';
  const mainChip = `<span class="se-chip pickup${liveCls}">איסוף${tagPart} <bdi dir="ltr">${escapeHtml(pw.primary)}</bdi></span>`;
  const friChip = pw.friAlt ? `<span class="se-chip pickup-fri">ו׳ <bdi dir="ltr">${escapeHtml(pw.friAlt)}</bdi></span>` : '';
  return mainChip + friChip;
}

function renderOracleStripHtml(storeKey, todayCtx, precomputedStatus = null, targetDateAttr = '') {
  const st = state.statsMap?.[storeKey];
  const status = precomputedStatus || computeTodayStatus(st, state.statsDays, findArmedWatchForStore(storeKey), todayCtx);
  if (!status.headline) return '';
  const showAiNote = Boolean(st?.override && st?.note && status.code !== 'override_note_only');
  const aiNote = showAiNote ? `<div class="se-oracle-sub">${escapeHtml(st.note)}</div>` : '';
  const dtAttr = targetDateAttr ? ` data-dt="${escapeHtml(targetDateAttr)}"` : '';
  return `
    <button type="button" class="se-oracle-strip tone-${escapeHtml(status.tone)}" data-se-act="open-oracle" data-skey="${escapeHtml(storeKey)}"${dtAttr}>
      <div class="se-oracle-main">${escapeHtml(status.headline)}</div>
      ${status.subline ? `<div class="se-oracle-sub">${escapeHtml(status.subline)}</div>` : ''}
      ${aiNote}
    </button>
  `;
}

function renderWatchForecastHtml(w, activeCtx) {
  const wKey = getWatchKey(w);
  const stat = state.statsMap?.[wKey];
  if (!stat) return '';
  const fc = buildWatchForecastSummary(stat, state.statsDays, w, activeCtx);
  if (!fc || !fc.headline) return '';
  const dtAttr = w.targetDate ? ` data-dt="${escapeHtml(w.targetDate)}"` : '';
  return `
    <button type="button" class="se-oracle-strip tone-${escapeHtml(fc.tone)}" data-se-act="open-oracle" data-skey="${escapeHtml(wKey)}"${dtAttr}>
      <div class="se-oracle-main">${escapeHtml(fc.headline)}</div>
      ${fc.subline ? `<div class="se-oracle-sub">${escapeHtml(fc.subline)}</div>` : ''}
    </button>
  `;
}

function renderNotifyWhoBar() {
  const { activeUser } = getRadarConfig();
  const meLbl = activeUser === 'adi' ? 'רק לעדי' : 'רק לרונן';
  const isBoth = state.notifyScope === 'both';
  return `
    <div class="se-who-bar" role="group" aria-label="למי לשלוח התראה במעקב מהיר">
      <span class="se-who-lbl">התראה במעקב מהיר</span>
      <div class="se-who-seg">
        <button type="button" class="se-who-opt ${!isBoth ? 'active' : ''}" data-se-act="set-notify-scope" data-val="me">${meLbl}</button>
        <button type="button" class="se-who-opt ${isBoth ? 'active is-both' : ''}" data-se-act="set-notify-scope" data-val="both">לשנינו</button>
      </div>
    </div>
  `;
}

function renderBackoffBanner() {
  if (!state.meta?.globalBackoffActive) return '';
  const untilStr = formatWakeTimeHe(state.meta.globalBackoffUntilMs);
  return `
    <div class="se-backoff-banner">
      <div class="se-backoff-txt">
        <strong>עצירת הגנה פעילה${untilStr ? ` עד ${escapeHtml(untilStr)}` : ''}</strong>
        <span>התקבלה תגובת חסימה/טוקן (${escapeHtml(state.meta.globalBackoffReason || 'WAF')}). הסריקות הושהו אוטומטית.</span>
      </div>
      <button type="button" class="se-btn ghost sm" data-se-act="cal-resume">שחרר</button>
    </div>
  `;
}

function renderOracleFilterBar(isSearchContext = false) {
  if (!hasAnyStatsData()) return '';
  return `
    <div class="se-filter-row ${isSearchContext ? '' : 'se-today-quickbar'}">
      <button type="button" class="se-fchip ${state.oracleFilter === 'all' ? 'active' : ''}" data-se-act="set-oracle-filter" data-val="all">הכל</button>
      <button type="button" class="se-fchip ${state.oracleFilter === 'today' ? 'active' : ''}" data-se-act="set-oracle-filter" data-val="today">צפוי היום</button>
      <button type="button" class="se-fchip ${state.oracleFilter === 'tonight' ? 'active' : ''}" data-se-act="set-oracle-filter" data-val="tonight">הערב למחר</button>
    </div>
  `;
}

function computeSearchResults({ forceOracleList = false, todayCtx = null } = {}) {
  const ctx = todayCtx || buildTodayContext();
  const q = forceOracleList ? '' : state.query.trim().toLowerCase();
  const useGeo = !forceOracleList && Boolean(state.geoCenter);
  const centerLat = useGeo ? state.geoCenter.lat : HOME_COORDS.lat;
  const centerLng = useGeo ? state.geoCenter.lng : HOME_COORDS.lng;

  const list = [];
  for (const s of state.catalog) {
    if (!forceOracleList && state.minStars > 0 && (Number(s.r) || 0) < state.minStars) continue;

    const dist = (s.lat && s.lng) ? haversineKm(centerLat, centerLng, s.lat, s.lng) : (Number(s.d) || 999);
    const isFav = journalByKey.has(s.k);

    if (useGeo) {
      if (dist > state.radiusKm) continue;
      if (q) {
        const hay = `${s.n || ''} ${s.en || ''} ${s.t || ''}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
    } else if (q) {
      const hay = `${s.n || ''} ${s.en || ''} ${s.t || ''}`.toLowerCase();
      if (!hay.includes(q)) continue;
    } else if (forceOracleList || state.minStars === 0) {
      if (dist > 15 && !isFav) continue;
    }

    let oracleStatus = null;
    if (state.oracleFilter !== 'all') {
      oracleStatus = computeTodayStatus(state.statsMap?.[s.k], state.statsDays, findArmedWatchForStore(s.k), ctx);
      if (state.oracleFilter === 'today' && !oracleStatus.expectedToday) continue;
      if (state.oracleFilter === 'tonight' && !oracleStatus.expectedTonightForTomorrow) continue;
    }

    let score = 0;
    if (q) {
      const nLow = (s.n || '').toLowerCase();
      if (nLow.startsWith(q)) score += 3;
      else if (nLow.includes(q)) score += 2;
      else score += 1;
    }
    const sortKeyMin = oracleStatus
      ? (state.oracleFilter === 'tonight' ? oracleStatus.tonightSortMin : oracleStatus.sortMin)
      : 9999;
    list.push({ store: s, dist, score, oracleSortMin: sortKeyMin, oracleStatus, isFav });
  }

  list.sort((a, b) => {
    if (state.oracleFilter !== 'all') {
      if (a.oracleSortMin !== b.oracleSortMin) return a.oracleSortMin - b.oracleSortMin;
      if (a.isFav !== b.isFav) return a.isFav ? -1 : 1;
      return a.dist - b.dist;
    }
    if (!useGeo && q && b.score !== a.score) return b.score - a.score;
    if (useGeo || !q) return a.dist - b.dist;
    return (Number(b.store.r) || 0) - (Number(a.store.r) || 0) || (a.dist - b.dist);
  });

  return list.slice(0, 45);
}

function renderStoreAvatarHtml(logoRel, fallbackEmoji = '🥐') {
  const url = buildLogoUrl(logoRel);
  if (url) {
    return `<div class="se-avatar"><img src="${escapeHtml(url)}" alt="" width="48" height="48" loading="lazy" decoding="async" onerror="this.remove()" /></div>`;
  }
  return `<div class="se-avatar">${fallbackEmoji}</div>`;
}

function renderTriggeredSection() {
  const list = getRecentTriggeredWatches();
  if (!list.length) return '';
  return `
    <div class="se-section">
      <div class="se-sec-title">נפתח מלאי!</div>
      ${list.map((w) => {
        const d = w.triggerDetail || {};
        const bags = d.itemsLeft === 1 ? 'סל אחד' : `${d.itemsLeft || '?'} סלים`;
        const price = d.price > 0 ? `<bdi dir="ltr">₪${Math.round(d.price)}</bdi>` : '';
        const win = d.pickupWindow ? `איסוף <bdi dir="ltr">${escapeHtml(d.pickupWindow)}</bdi>` : '';
        const metaHtml = [escapeHtml(bags), price, win].filter(Boolean).join(' · ');
        const isHi = w.watchId === state.highlightWatchId;
        return `
          <div class="se-alert-card ${isHi ? 'highlight' : ''}">
            <div class="se-row-top">
              ${renderStoreAvatarHtml(w.logo, '🥐')}
              <div class="se-row-info">
                <div class="se-row-name">${escapeHtml(w.storeName)}</div>
                <div class="se-meta-line">${metaHtml || 'מלאי נפתח ב-SpareEat'}</div>
              </div>
              <button type="button" class="se-ico-btn" data-se-act="dismiss-watch" data-wid="${escapeHtml(w.watchId)}" title="הסתר">✕</button>
            </div>
            <div class="se-alert-actions">
              <button type="button" class="se-btn warn sm" style="flex:1.2" data-se-act="rearm" data-wid="${escapeHtml(w.watchId)}">פספסתי — המשך</button>
              <button type="button" class="se-btn ok sm" style="flex:1" data-se-act="bought-watch" data-wid="${escapeHtml(w.watchId)}">קניתי / דרג</button>
              <button type="button" class="se-btn ghost sm" data-se-act="nav-store" data-skey="${escapeHtml(getWatchKey(w))}" data-sname="${escapeHtml(w.storeName)}">Waze</button>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function renderActiveWatchesSection() {
  const armed = getArmedWatches();
  if (!armed.length) return '';
  const activeCtx = buildTodayContext();
  const now = activeCtx.nowMs;
  return `
    <div class="se-section">
      <div class="se-sec-hdr">
        <span class="se-sec-title">מעקבים פעילים (<bdi dir="ltr">${armed.length}/${state.maxActive}</bdi>)</span>
        <button type="button" class="se-mini-link" data-se-act="poll-now">בדוק עכשיו</button>
      </div>
      <div class="se-list">
        ${armed.map((w) => {
          const wKey = getWatchKey(w);
          const whoLbl = w.who === 'adi' ? 'עדי' : (w.who === 'both' ? 'שנינו' : 'רונן');
          const isBoth = w.who === 'both';
          const modeLbl = w.targetDate ? formatShortDateHe(w.targetDate) : '48 שעות';
          let isLiveScan = true;
          let statusTxt = 'סורק כל 3 דק׳';
          if (w.waitForZeroOrIncrease) {
            isLiveScan = false;
            statusTxt = 'ממתין לנגלה הבאה';
          } else if (Number(w.startAtMs) > now) {
            isLiveScan = false;
            statusTxt = w.smartStart
              ? `מעקב חכם · מתחיל ב-${formatWakeTimeHe(w.startAtMs)}`
              : `יתעורר ב-${formatWakeTimeHe(w.startAtMs)}`;
          } else if (Number(w.wakeAtMs) > now) {
            isLiveScan = false;
            statusTxt = `יתעורר ב-${formatWakeTimeHe(w.wakeAtMs)}`;
          } else if (w.lastCheckedAtMs) {
            const mins = Math.max(0, Math.round((now - Number(w.lastCheckedAtMs)) / 60000));
            statusTxt = mins === 0 ? 'סורק · נבדק כרגע' : `סורק · נבדק לפני ${mins} דק׳`;
          }
          const dtAttr = w.targetDate ? ` data-dt="${escapeHtml(w.targetDate)}"` : '';
          return `
            <div class="se-card">
              <div class="se-row-top">
                ${renderStoreAvatarHtml(w.logo, '🥐')}
                <div class="se-row-info">
                  <button type="button" class="se-name-link" data-se-act="open-oracle" data-skey="${escapeHtml(wKey)}"${dtAttr}>${escapeHtml(w.storeName)}</button>
                  <div class="se-row-sub">
                    <span class="se-chip">${escapeHtml(modeLbl)}</span>
                    ${w.smartStart ? '<span class="se-chip ok">חכם</span>' : ''}
                    <button type="button" class="se-chip se-who-pill ${isBoth ? 'is-both' : ''}" data-se-act="toggle-watch-who" data-wid="${escapeHtml(w.watchId)}" ${pendingWhoIds.has(w.watchId) ? 'disabled' : ''} title="הקש להחלפה בין אישי לשנינו">${whoLbl} ⇄</button>
                    ${renderPickupChipsHtml(wKey, activeCtx, null, w)}
                  </div>
                  <div class="se-status-line"><span class="se-dot ${isLiveScan ? 'live' : 'sleep'}"></span>${escapeHtml(statusTxt)}</div>
                  ${w.stalePidWarning ? '<div class="se-status-line" style="color:#d97706">⚠️ ייתכן שהמזהה התחלף — לחץ "סנכרן קטלוג" ב-⚙️ כשהחנות פתוחה</div>' : ''}
                  ${renderWatchForecastHtml(w, activeCtx)}
                </div>
                <button type="button" class="se-ico-btn danger" data-se-act="cancel-watch" data-wid="${escapeHtml(w.watchId)}" title="בטל מעקב">✕</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

function buildPrimaryWatchLabel(isArmed, watchIntent) {
  if (isArmed) return '✓ במעקב פעיל';
  const base = watchIntent?.baseLabel || 'עקוב לסל הבא';
  return state.notifyScope === 'both' ? `${base} · שנינו` : base;
}

function renderCatalogStoreCardHtml(s, dist, todayCtx, preStatus = null) {
  const isArmed = armedByKey.has(s.k);
  const jEntry = findJournalEntry(s.k);
  const nextHe = formatNextPickupHe(s.nh);
  const distTxt = formatDistanceHe(dist);
  const status = preStatus || computeTodayStatus(state.statsMap?.[s.k], state.statsDays, findArmedWatchForStore(s.k), todayCtx);
  const pickupChipsHtml = renderPickupChipsHtml(s.k, todayCtx, status);
  const metaParts = [];
  if (s.r > 0) metaParts.push(`<bdi dir="ltr">★ ${s.r.toFixed(1)}${s.rc ? ` (${s.rc})` : ''}</bdi>`);
  if (s.p > 0) metaParts.push(`<bdi dir="ltr">₪${Math.round(s.p)}</bdi>`);
  if (distTxt) metaParts.push(escapeHtml(distTxt));
  const extraParts = [];
  if (s.t) extraParts.push(escapeHtml(s.t));
  if (!pickupChipsHtml && nextHe) extraParts.push(`איסוף הבא: ${escapeHtml(nextHe)}`);
  const watchIntent = !isArmed ? getCardWatchIntent(s.k, todayCtx, status) : null;
  const primaryAct = isArmed ? 'already-armed' : 'smart-arm-today';
  const primaryLbl = buildPrimaryWatchLabel(isArmed, watchIntent);

  return `
    <div class="se-card">
      <div class="se-row-top">
        ${renderStoreAvatarHtml(s.lg, '🥐')}
        <div class="se-row-info">
          <button type="button" class="se-name-link" data-se-act="open-oracle" data-skey="${escapeHtml(s.k)}">${escapeHtml(s.n)}</button>
          ${metaParts.length ? `<div class="se-meta-line">${metaParts.join(' · ')}</div>` : ''}
          ${(pickupChipsHtml || jEntry?.rating > 0) ? `
            <div class="se-row-sub">
              ${pickupChipsHtml}
              ${jEntry?.rating > 0 ? `<span class="se-chip accent">שלנו <bdi dir="ltr">★${jEntry.rating}</bdi></span>` : ''}
            </div>` : ''}
          ${extraParts.length ? `<div class="se-row-meta">${extraParts.join(' · ')}</div>` : ''}
          ${renderOracleStripHtml(s.k, todayCtx, status)}
        </div>
      </div>
      <div class="se-card-actions">
        <button type="button" class="se-btn ${isArmed ? 'ok' : 'primary'} sm" style="flex:1" data-se-act="${primaryAct}" data-skey="${escapeHtml(s.k)}">
          ${primaryLbl}
        </button>
        <button type="button" class="se-btn ghost sm" data-se-act="open-oracle" data-skey="${escapeHtml(s.k)}">יום אחר / פרטים</button>
      </div>
    </div>
  `;
}

function renderOracleDiscoverySection(todayCtx) {
  if (state.oracleFilter === 'all') return '';
  const items = computeSearchResults({ forceOracleList: true, todayCtx });
  const title = state.oracleFilter === 'today'
    ? `צפויים להיפתח היום בסביבה (${items.length})`
    : `צפויים להיפתח הערב למחר (${items.length})`;
  if (!items.length) {
    return `
      <div class="se-section">
        <div class="se-sec-title">${title}</div>
        <div class="se-empty" style="padding:18px 14px">
          <strong>אין כרגע חנויות קרובות שצפויות להיפתח בחלון הזה</strong>
          <div style="font-size:12px;opacity:0.75;margin-top:4px">לחץ על "הכל" או חפש אזור אחר בתיבת החיפוש.</div>
        </div>
      </div>
    `;
  }
  return `
    <div class="se-section">
      <div class="se-sec-title">${title}</div>
      <div class="se-list">
        ${items.map(({ store, dist, oracleStatus }) => renderCatalogStoreCardHtml(store, dist, todayCtx, oracleStatus)).join('')}
      </div>
    </div>
  `;
}

function renderJournalSection(todayCtx) {
  if (!state.journal.length) {
    return `
      <div class="se-empty">
        <div style="font-size:28px;margin-bottom:6px">🥐</div>
        <div style="font-size:15px;font-weight:900;margin-bottom:4px">עדיין אין מועדפים או הזמנות מתועדות</div>
        <div style="font-size:12.5px;opacity:0.75">
          חפש חנות למעלה כדי להפעיל מעקב בלחיצה אחת או לשמור למועדפים.
        </div>
      </div>
    `;
  }

  return `
    <div class="se-section">
      <div class="se-sec-title">המועדפים שלנו (${state.journal.length})</div>
      <div class="se-list">
        ${state.journal.map((j) => {
          const isArmed = armedByKey.has(j.storeKey);
          const status = computeTodayStatus(state.statsMap?.[j.storeKey], state.statsDays, findArmedWatchForStore(j.storeKey), todayCtx);
          const watchIntent = !isArmed ? getCardWatchIntent(j.storeKey, todayCtx, status) : null;
          const ordersLbl = j.orderCount > 0 ? `${j.orderCount} ${j.orderCount === 1 ? 'הזמנה' : 'הזמנות'}` : 'מועדף';
          const metaParts = [ordersLbl];
          if (j.rating > 0) metaParts.push(`<bdi dir="ltr">★ ${j.rating}/5</bdi>`);
          if (j.price > 0) metaParts.push(`<bdi dir="ltr">₪${Math.round(j.price)}</bdi>`);
          const pickupChipsHtml = renderPickupChipsHtml(j.storeKey, todayCtx, status);
          const primaryAct = isArmed ? 'already-armed' : 'smart-arm-today';
          const primaryLbl = buildPrimaryWatchLabel(isArmed, watchIntent);
          return `
            <div class="se-card">
              <div class="se-row-top">
                ${(() => {
                  if (!j.hasPhoto) return renderStoreAvatarHtml(j.logo, '🥐');
                  const cachedUrl = getCachedStorePhotoUrlSync(j.storeKey, j.photoUpdatedAtMs || 0);
                  if (cachedUrl) {
                    return `<button type="button" class="se-photo-thumb" data-loaded="1" data-img-url="${escapeHtml(cachedUrl)}" data-se-act="view-photo" data-skey="${escapeHtml(j.storeKey)}" data-pts="${j.photoUpdatedAtMs || 0}" data-sname="${escapeHtml(j.storeName)}"><img src="${escapeHtml(cachedUrl)}" alt="תמונת סל" width="48" height="48" decoding="async" /></button>`;
                  }
                  return `<button type="button" class="se-photo-thumb" data-se-act="view-photo" data-skey="${escapeHtml(j.storeKey)}" data-pts="${j.photoUpdatedAtMs || 0}" data-sname="${escapeHtml(j.storeName)}">תמונה</button>`;
                })()}
                <div class="se-row-info">
                  <button type="button" class="se-name-link" data-se-act="open-oracle" data-skey="${escapeHtml(j.storeKey)}">${escapeHtml(j.storeName)}</button>
                  <div class="se-meta-line">${metaParts.join(' · ')}</div>
                  ${pickupChipsHtml ? `<div class="se-row-sub">${pickupChipsHtml}</div>` : ''}
                  ${j.note ? `<div class="se-note">${escapeHtml(j.note)}</div>` : ''}
                  ${renderOracleStripHtml(j.storeKey, todayCtx, status)}
                </div>
              </div>
              <div class="se-card-actions">
                <button type="button" class="se-btn ${isArmed ? 'ok' : 'primary'} sm" style="flex:1" data-se-act="${primaryAct}" data-skey="${escapeHtml(j.storeKey)}">
                  ${primaryLbl}
                </button>
                <button type="button" class="se-btn ghost sm" data-se-act="open-oracle" data-skey="${escapeHtml(j.storeKey)}">יום אחר / פרטים</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

function findNextRadiusExpansion() {
  if (!state.geoCenter) return null;
  const radii = [2, 5, 15, 30].filter((r) => r > state.radiusKm);
  for (const r of radii) {
    let cnt = 0;
    for (const s of state.catalog) {
      if (state.minStars > 0 && (Number(s.r) || 0) < state.minStars) continue;
      if (!s.lat || !s.lng) continue;
      if (haversineKm(state.geoCenter.lat, state.geoCenter.lng, s.lat, s.lng) <= r) cnt++;
    }
    if (cnt > 0) return { radius: r, count: cnt };
  }
  return null;
}

function renderSearchFocusArea(todayCtx) {
  const results = computeSearchResults({ todayCtx });
  const q = state.query.trim();

  const recentChips = (!state.geoCenter && !q && state.recentPlaces.length)
    ? state.recentPlaces.slice(0, 3).map((p, idx) =>
        `<button type="button" class="se-fchip" data-se-act="pick-recent" data-idx="${idx}">${escapeHtml(p.label)}</button>`
      ).join('')
    : '';

  const geoControls = state.geoCenter
    ? `
      <div class="se-geo-bar">
        <span class="se-geo-tag">אזור: ${escapeHtml(state.geoCenter.label)} <button type="button" data-se-act="clear-geo" aria-label="נקה אזור">✕</button></span>
        <div class="se-rad-pills">
          ${[1, 2, 5, 15].map((r) => `<button type="button" class="se-fchip ${state.radiusKm === r ? 'active' : ''}" data-se-act="set-radius" data-val="${r}">${r} ק״מ</button>`).join('')}
        </div>
      </div>
      ${q.length >= 2 ? `<div class="se-filter-row"><button type="button" class="se-fchip accent" data-se-act="geocode-query" ${state.geoLoading ? 'disabled' : ''}>${state.geoLoading ? 'מחפש מקום...' : `העבר אזור אל "${escapeHtml(q)}"`}</button></div>` : ''}`
    : `
      <div class="se-filter-row">
        <button type="button" class="se-fchip" data-se-act="use-gps" ${state.geoLoading ? 'disabled' : ''}>${state.geoLoading ? 'מאתר...' : 'קרוב אליי'}</button>
        ${q.length >= 2
          ? `<button type="button" class="se-fchip accent" data-se-act="geocode-query" ${state.geoLoading ? 'disabled' : ''}>${state.geoLoading ? 'מחפש מקום...' : `חפש סביב "${escapeHtml(q)}"`}</button>`
          : `<button type="button" class="se-fchip" data-se-act="use-home">אזור הבית</button>${recentChips}`}
      </div>`;

  const candidatePicker = state.placeCandidates.length
    ? `
      <div class="se-place-picker">
        <div class="se-place-pick-hdr">
          <span>בחר מיקום מדויק</span>
          <button type="button" class="se-place-pick-x" data-se-act="clear-candidates" aria-label="סגור">✕</button>
        </div>
        ${state.placeCandidates.map((p, idx) => `
          <button type="button" class="se-place-hit" data-se-act="pick-candidate" data-idx="${idx}">
            <strong>${escapeHtml(p.label)}</strong>
            ${p.address ? `<span>${escapeHtml(p.address)}</span>` : ''}
          </button>
        `).join('')}
      </div>`
    : '';

  const oracleRow = renderOracleFilterBar(true);

  const starRow = `
    <div class="se-filter-row">
      <button type="button" class="se-fchip ${state.minStars === 0 ? 'active' : ''}" data-se-act="set-stars" data-val="0">כל הדירוגים</button>
      <button type="button" class="se-fchip ${state.minStars === 4 ? 'active' : ''}" data-se-act="set-stars" data-val="4"><bdi dir="ltr">4.0+</bdi></button>
      <button type="button" class="se-fchip ${state.minStars === 4.5 ? 'active' : ''}" data-se-act="set-stars" data-val="4.5"><bdi dir="ltr">4.5+</bdi></button>
      <span class="se-res-cnt">${results.length} תוצאות</span>
    </div>
  `;

  if (!state.catalog.length) {
    return `${geoControls}${candidatePicker}${oracleRow}${starRow}<div class="se-empty">טוען קטלוג חנויות...</div>`;
  }

  if (!results.length) {
    const expandHint = state.geoCenter && !q ? findNextRadiusExpansion() : null;
    return `
      ${geoControls}
      ${candidatePicker}
      ${oracleRow}
      ${starRow}
      <div class="se-empty">
        <strong>${state.geoCenter && !q ? `אין חנויות בטווח ${state.radiusKm} ק״מ מכאן` : 'לא נמצאו חנויות תואמות'}</strong>
        ${expandHint ? `<div style="margin-top:9px"><button type="button" class="se-btn primary sm" data-se-act="set-radius" data-val="${expandHint.radius}">הרחב ל-${expandHint.radius} ק״מ (${expandHint.count} חנויות)</button></div>` : ''}
        ${q.length >= 2 ? `<div style="margin-top:8px"><button type="button" class="se-btn primary sm" data-se-act="geocode-query">חפש את "${escapeHtml(q)}" כמקום / כתובת</button></div>` : ''}
      </div>
    `;
  }

  return `
    ${geoControls}
    ${candidatePicker}
    ${oracleRow}
    ${starRow}
    <div class="se-list">
      ${results.map(({ store, dist, oracleStatus }) => renderCatalogStoreCardHtml(store, dist, todayCtx, oracleStatus)).join('')}
    </div>
  `;
}

function hydrateJournalPhotos(container) {
  container.querySelectorAll('.se-photo-thumb[data-skey]').forEach((btn) => {
    if (btn.dataset.loaded === '1') return;
    btn.dataset.loaded = '1';
    const skey = btn.dataset.skey;
    const pts = Number(btn.dataset.pts) || 0;
    getStorePhotoUrl(skey, pts).then((url) => {
      if (!url || !btn.isConnected) return;
      btn.dataset.imgUrl = url;
      btn.innerHTML = `<img src="${escapeHtml(url)}" alt="תמונת סל" />`;
    }).catch(() => {});
  });
}

function updateDynamicBody(root) {
  if (!root || !root.isConnected) return;
  rebuildIndexes();
  if (!hasAnyStatsData() && state.oracleFilter !== 'all') {
    state.oracleFilter = 'all';
  }
  const todayCtx = buildTodayContext();

  const { radarUrl, edgeToken } = getRadarConfig();
  const cfgEl = root.querySelector('#se-cfg-drawer');
  const showCfg = state.cfgOpen || !edgeToken;
  if (cfgEl) {
    cfgEl.style.display = showCfg ? 'block' : 'none';
    if (showCfg) {
      const inp = cfgEl.querySelector('#se-cfg-url');
      if (inp && document.activeElement !== inp) inp.value = radarUrl;
      const tokInp = cfgEl.querySelector('#se-cfg-tok');
      if (tokInp && document.activeElement !== tokInp) tokInp.value = edgeToken;
      const metaEl = cfgEl.querySelector('#se-cfg-meta');
      if (metaEl) {
        const synced = state.catalogUpdatedAtMs
          ? new Date(state.catalogUpdatedAtMs).toLocaleString('he-IL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
          : 'לא סונכרן';
        const errPart = state.meta.lastCatalogError ? ` • ⚠️ ${state.meta.lastCatalogError}` : '';
        metaEl.textContent = `קטלוג: ${state.catalog.length} חנויות (${synced}) • שגיאות: ${state.meta.consecutiveErrors || 0}${errPart}`;
        metaEl.style.color = state.meta.lastCatalogError ? '#e11d48' : '';
      }

      const cal = state.meta.cal || {};
      const calBadge = cfgEl.querySelector('#se-cal-badge');
      const calMeta = cfgEl.querySelector('#se-cal-meta');
      const calActs = cfgEl.querySelector('#se-cal-actions');
      if (calBadge && calMeta && calActs) {
        const phaseLabels = {
          running: 'פועל כרגע',
          quiet: 'שעות שקטות (לילה)',
          holiday: 'דילוג חג אוטומטי',
          backoff: 'השהיית הגנה (6ש׳)',
          cap_reached: 'מכסה חודשית מלאה'
        };
        const hasDays = (cal.observedDaysCount || 0) > 0;
        const hasStats = (cal.statsStoreCount || 0) > 0 || hasAnyStatsData();
        const ovTxt = state.statsOverrideCount > 0 ? ` • ${state.statsOverrideCount} תובנות AI` : '';

        if (cal.disabledInLite) {
          const q = state.meta?.quota || null;
          const qCls = q?.level === 'danger' ? 'accent' : (q?.level === 'warn' ? 'gold' : 'ok');
          calBadge.textContent = q
            ? `Lite · נותרו ${q.fullDaysRemaining} ימי עקיבה`
            : 'Lite · 0 כיול רקע';
          calBadge.className = `se-chip ${q ? qCls : 'ok'}`;
          calMeta.textContent = q
            ? `יתרה חודשית: ${q.fullDaysRemaining} ימי מרתון מלאים (~${q.typicalDaysRemaining} ימי מעקב רגילים) · נוצלו ${q.usedMinutes}/${q.monthlyLimitMinutes} דק׳ (${q.usedPct}%) · מתאפס בעוד ${q.daysUntilReset} ימים.`
            : 'מצב אנונימי לפי דרישה: 0 כיול רקע ו-0 שימוש בטוקן במעקבים. עדכון קטלוג שבועי אוטומטי + ידני.';
          calActs.innerHTML = `
            <button type="button" class="se-btn ghost sm" style="flex:1" data-se-act="sync-quota">🔄 רענן יתרת ימים</button>
            ${(state.meta?.globalBackoffActive || state.meta?.tokenBackoffActive) ? '<button type="button" class="se-btn ok sm" style="flex:1" data-se-act="cal-resume">▶ שחרר עצירת הגנה</button>' : ''}
            ${hasDays || hasStats ? '<button type="button" class="se-btn ghost sm" style="color:#e11d48" data-se-act="cal-clear">🗑️ נקה כיול ישן</button>' : ''}
          `;
        } else if (cal.active) {
          const dayIdx = cal.dayIndex || 1;
          const totalD = cal.totalDays || (cal.mode === '7d' ? 7 : 21);
          const phTxt = phaseLabels[cal.statusPhase] || 'פעיל';
          calBadge.textContent = cal.backoffActive
            ? '🛡️ הושהה (הגנה)'
            : `פעיל • יום ${dayIdx}/${totalD}`;
          calBadge.className = cal.backoffActive ? 'se-chip gold' : 'se-chip accent';
          calMeta.textContent = `${phTxt} • נאספו ${cal.observedDaysCount || 0} ימים (${cal.totalEvents || 0} אירועים) • חנויות ממופות: ${cal.statsStoreCount || 0} (${cal.multiWaveCount || 0} דו-גליות${ovTxt}) • ריצות החודש: ${cal.runsThisMonth || 0}/${cal.monthlyCap || 1100}${cal.lastError ? ` • ⚠️ ${cal.lastError}` : ''}`;
          calActs.innerHTML = `
            <button type="button" class="se-btn ghost sm" style="flex:1" data-se-act="cal-recompute">🧮 חשב עכשיו</button>
            <button type="button" class="se-btn ghost sm" data-se-act="open-ai-audit">🤖 ייצוא / AI</button>
            ${cal.backoffActive ? '<button type="button" class="se-btn ok sm" data-se-act="cal-resume">▶ שחרר הגנה</button>' : ''}
            <button type="button" class="se-btn ghost sm" style="color:#e11d48" data-se-act="cal-stop">⏹ עצור עכשיו</button>
          `;
        } else {
          calBadge.textContent = hasStats ? 'שמור ✓ (סורק כבוי)' : 'כבוי';
          calBadge.className = hasStats ? 'se-chip ok' : 'se-chip soft';
          const lastUpd = state.statsUpdatedAtMs
            ? new Date(state.statsUpdatedAtMs).toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit' })
            : '';
          calMeta.textContent = hasStats
            ? `מפת שעות שמורה (${lastUpd || 'עדכני'}): ${cal.statsStoreCount || Object.keys(state.statsMap || {}).length} חנויות מ-${cal.observedDaysCount || 0} ימי תצפית (${cal.multiWaveCount || 0} דו-גליות${ovTxt}) • 0 בקשות רקע כרגע.`
            : 'מריץ ספרינט כיול יזום (Stealth-Precision) ללמידת ימי שבוע, פתיחות יום-לפני, גל שני והתנעה חכמה — ונכבה אוטומטית בסיום.';
          calActs.innerHTML = `
            <button type="button" class="se-btn primary sm" style="flex:1" data-se-act="cal-start-21d">▶ כיול מלא (21 יום)</button>
            <button type="button" class="se-btn ghost sm" data-se-act="cal-start-7d">🔄 רענון (7 ימים)</button>
            ${hasDays ? '<button type="button" class="se-btn ghost sm" data-se-act="cal-recompute" title="חשב מחדש">🧮</button>' : ''}
            <button type="button" class="se-btn ghost sm" style="flex:1" data-se-act="open-ai-audit">🤖 ניתוח AI / תובנות</button>
            ${hasDays || hasStats ? '<button type="button" class="se-btn ghost sm" style="color:#e11d48" data-se-act="cal-clear" title="נקה נתוני כיול">🗑️ נקה</button>' : ''}
          `;
        }
      }
    }
  }

  const cancelBtn = root.querySelector('#se-search-cancel');
  if (cancelBtn) cancelBtn.style.display = state.focusMode ? 'inline-flex' : 'none';

  const bodySlot = root.querySelector('#se-body-slot');
  if (!bodySlot) return;

  if (state.focusMode) {
    bodySlot.innerHTML = renderNotifyWhoBar() + renderBackoffBanner() + renderSearchFocusArea(todayCtx);
  } else {
    bodySlot.innerHTML = [
      renderNotifyWhoBar(),
      renderBackoffBanner(),
      renderTriggeredSection(),
      renderActiveWatchesSection(),
      renderOracleFilterBar(false),
      state.oracleFilter === 'all' ? renderJournalSection(todayCtx) : renderOracleDiscoverySection(todayCtx)
    ].join('');
    hydrateJournalPhotos(bodySlot);
  }
}

async function refreshAllData(root, { forceCatalog = false } = {}) {
  const mySeq = ++refreshSeq;
  state.loading = true;

  const cached = getCachedCatalogSync();
  if (cached && !state.catalog.length) {
    state.catalog = cached.items;
    state.catalogUpdatedAtMs = cached.updatedAtMs || 0;
  }
  const cachedStats = getCachedStatsSync();
  if (cachedStats && !Object.keys(state.statsMap).length) {
    state.statsMap = cachedStats.stores || {};
    state.statsUpdatedAtMs = cachedStats.updatedAtMs || 0;
    state.statsDays = cachedStats.days || {};
    state.statsOverrideCount = cachedStats.overrideCount || 0;
  }
  if (cached || cachedStats) updateDynamicBody(root);

  const [wRes, jRes, cRes, sRes] = await Promise.allSettled([
    fetchWatches(),
    fetchJournal(),
    fetchCatalog({ force: forceCatalog }),
    fetchStats({ force: forceCatalog })
  ]);

  if (mySeq !== refreshSeq || !root.isConnected) return;

  if (wRes.status === 'fulfilled' && wRes.value?.ok) {
    state.watches = wRes.value.watches || [];
    state.maxActive = wRes.value.maxActiveWatches || 5;
    state.meta = wRes.value.meta || {};
  } else if (wRes.status === 'rejected') {
    showToast(`⚠️ ${wRes.reason?.message || 'שגיאה בטעינת מעקבים'}`, 'error');
  }

  if (jRes.status === 'fulfilled' && jRes.value?.ok) {
    state.journal = jRes.value.entries || [];
  }

  if (cRes.status === 'fulfilled' && cRes.value?.items) {
    state.catalog = cRes.value.items;
    state.catalogUpdatedAtMs = cRes.value.updatedAtMs || 0;
  }
  if (sRes.status === 'fulfilled' && sRes.value?.stores) {
    state.statsMap = sRes.value.stores;
    state.statsUpdatedAtMs = sRes.value.updatedAtMs || 0;
    state.statsDays = sRes.value.days || {};
    state.statsOverrideCount = sRes.value.overrideCount || 0;
  }
  const serverStatsMs = Math.max(
    Number(state.meta?.cal?.lastStatsAtMs) || 0,
    Number(state.meta?.cal?.lastOverridesAtMs) || 0
  );
  if (!forceCatalog && serverStatsMs > Number(state.statsUpdatedAtMs || 0)) {
    try {
      const freshStats = await fetchStats({ force: true });
      if (mySeq === refreshSeq && freshStats?.stores) {
        state.statsMap = freshStats.stores;
        state.statsUpdatedAtMs = freshStats.updatedAtMs || serverStatsMs;
        state.statsDays = freshStats.days || {};
        state.statsOverrideCount = freshStats.overrideCount || 0;
      }
    } catch {}
  }

  const serverSyncMs = Number(state.meta?.lastCatalogSyncAtMs) || 0;
  const serverCount = Number(state.meta?.catalogCount) || 0;
  if (!forceCatalog && ((serverSyncMs > Number(state.catalogUpdatedAtMs || 0)) || (state.catalog.length === 0 && serverCount > 0))) {
    try {
      const freshCat = await fetchCatalog({ force: true });
      if (mySeq === refreshSeq && freshCat?.items) {
        state.catalog = freshCat.items;
        state.catalogUpdatedAtMs = freshCat.updatedAtMs || serverSyncMs;
      }
    } catch {}
  }

  state.loading = false;
  updateDynamicBody(root);
}

async function pollCatalogUntilUpdated(root, baselineMs, startedAtMs) {
  const myRun = ++catalogPollRunId;
  const delays = [20000, 15000, 15000, 20000, 25000];
  for (const ms of delays) {
    await new Promise((r) => setTimeout(r, ms));
    if (myRun !== catalogPollRunId || !root.isConnected) return;
    try {
      const w = await fetchWatches();
      if (myRun !== catalogPollRunId || !root.isConnected) return;
      const meta = w?.meta || {};
      state.meta = meta;
      const nextSyncMs = Number(meta.lastCatalogSyncAtMs) || 0;
      const errMs = Number(meta.lastCatalogErrorAtMs) || 0;
      if (nextSyncMs > baselineMs) {
        const freshCat = await fetchCatalog({ force: true });
        if (myRun !== catalogPollRunId || !root.isConnected) return;
        if (freshCat?.items?.length) {
          state.catalog = freshCat.items;
          state.catalogUpdatedAtMs = freshCat.updatedAtMs || nextSyncMs;
        }
        updateDynamicBody(root);
        showToast(`✅ הקטלוג עודכן (${state.catalog.length} חנויות)`, 'ok');
        return;
      }
      if (errMs >= startedAtMs && meta.lastCatalogError) {
        updateDynamicBody(root);
        showToast(`❌ סנכרון הקטלוג נכשל: ${meta.lastCatalogError}`, 'error');
        return;
      }
    } catch {}
  }
  showToast('⏳ הסנכרון עדיין רץ — לחץ ↻ בעוד דקה', 'info');
}

function exitFocusMode(root) {
  geoSearchSeq++;
  state.geoLoading = false;
  state.focusMode = false;
  state.query = '';
  state.geoCenter = null;
  state.placeCandidates = [];
  const searchInp = root.querySelector('#se-search-input');
  const clearBtn = root.querySelector('#se-search-clear');
  if (searchInp) { searchInp.value = ''; searchInp.blur(); }
  if (clearBtn) clearBtn.style.display = 'none';
  window.app?._v82RecoverViewport?.();
}

function ensureShell(main) {
  let root = document.getElementById('se-radar-root');
  if (root && main.contains(root)) return root;

  main.innerHTML = `
    <section id="se-radar-root">
      <header class="se-hdr">
        <button type="button" class="se-hdr-btn" id="se-back-hub">← בית</button>
        <div class="se-hdr-title">SpareEat Radar</div>
        <div class="se-hdr-tools">
          <button type="button" class="se-hdr-btn" id="se-refresh-btn" title="רענן">↻</button>
          <button type="button" class="se-hdr-btn" id="se-cfg-btn" title="הגדרות מתקדמות">⚙️</button>
        </div>
      </header>

      <div class="se-cfg-drawer" id="se-cfg-drawer" style="display:none">
        <div style="font-size:13px;font-weight:900;margin-bottom:6px">⚙️ הגדרות מתקדמות — SpareEat Radar v1.4.2-Lite</div>
        <label class="v80-label">כתובת Worker</label>
        <input class="v80-input" id="se-cfg-url" dir="ltr" placeholder="https://spareeat-radar.tabakman2.workers.dev" style="margin-bottom:8px" />
        <label class="v80-label">מפתח גישה (PULSE_EDGE_TOKEN)</label>
        <input class="v80-input" id="se-cfg-tok" dir="ltr" type="password" placeholder="PULSE_EDGE_TOKEN" style="margin-bottom:8px" />
        <div style="display:flex;gap:6px;margin-bottom:8px">
          <button type="button" class="se-btn ok sm" style="flex:1" id="se-cfg-save">💾 שמור הגדרות</button>
          <button type="button" class="se-btn ghost sm" id="se-cfg-sync-cat">🔄 סנכרן קטלוג</button>
        </div>
        <div id="se-cfg-meta" style="font-size:11.5px;opacity:0.75"></div>
        <div class="se-cal-box" id="se-cal-box">
          <div class="se-cal-hdr">
            <span>📊 מצב Lite ויתרת ימי עקיבה</span>
            <span class="se-chip soft" id="se-cal-badge">כבוי</span>
          </div>
          <div id="se-cal-meta" style="font-size:11.5px;opacity:0.84;margin-bottom:8px;line-height:1.45"></div>
          <div id="se-cal-actions" style="display:flex;flex-wrap:wrap;gap:6px"></div>
        </div>
      </div>

      <div class="se-search-row">
        <div class="se-search-shell">
          <span class="se-search-ico">🔍</span>
          <input type="search" class="se-search-input" id="se-search-input" placeholder="חפש חנות, קניון, רחוב או אזור..." autocomplete="off" enterkeyhint="search" />
          <button type="button" class="se-search-clear" id="se-search-clear" style="display:none" aria-label="נקה">✕</button>
        </div>
        <button type="button" class="se-cancel-btn" id="se-search-cancel" style="display:none">ביטול</button>
      </div>

      <div id="se-body-slot"></div>
    </section>
  `;

  root = document.getElementById('se-radar-root');

  root.querySelector('#se-back-hub').onclick = () => {
    exitFocusMode(root);
    navigateBackToHubLocal();
  };

  root.querySelector('#se-refresh-btn').onclick = async () => {
    triggerHaptic('tap');
    await refreshAllData(root, { forceCatalog: true });
    showToast('☁️ הרדאר, הקטלוג ומפת השעות עודכנו', 'ok');
  };

  root.querySelector('#se-cfg-btn').onclick = () => {
    state.cfgOpen = !state.cfgOpen;
    updateDynamicBody(root);
  };

  root.querySelector('#se-cfg-save').onclick = async () => {
    saveRadarSettings({
      radarUrl: root.querySelector('#se-cfg-url').value,
      edgeToken: root.querySelector('#se-cfg-tok').value
    });
    state.cfgOpen = false;
    showToast('✅ הגדרות החיבור נשמרו', 'ok');
    await refreshAllData(root, { forceCatalog: true });
  };

  const syncBtn = root.querySelector('#se-cfg-sync-cat');
  syncBtn.onclick = async () => {
    syncBtn.disabled = true;
    const startedAtMs = Date.now();
    try {
      const res = await triggerCatalogRefresh();
      const baselineMs = Number(res?.previousSyncAtMs || state.catalogUpdatedAtMs || 0);
      showToast(res?.alreadyRunning ? '⏳ סנכרון קטלוג כבר רץ — ממתין לעדכון...' : '🔄 סנכרון הופעל ב-GitHub Actions — יתרענן אוטומטית...', 'info');
      pollCatalogUntilUpdated(root, baselineMs, startedAtMs);
    } catch (err) {
      showToast(`❌ ${err.message}`, 'error');
    } finally {
      syncBtn.disabled = false;
    }
  };

  const searchInp = root.querySelector('#se-search-input');
  const clearBtn = root.querySelector('#se-search-clear');
  const cancelBtn = root.querySelector('#se-search-cancel');

  searchInp.addEventListener('focus', () => {
    if (!state.focusMode) {
      state.focusMode = true;
      updateDynamicBody(root);
    }
    if (window.scrollY > 24) {
      try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch { try { window.scrollTo(0, 0); } catch {} }
    }
    window.app?._v82SyncViewport?.();
  });

  const selectGeoPlace = (place, { saveRecent = true } = {}) => {
    if (!place) return;
    geoSearchSeq++;
    state.geoLoading = false;
    state.geoCenter = { lat: Number(place.lat), lng: Number(place.lng), label: place.label };
    state.placeCandidates = [];
    if (saveRecent) state.recentPlaces = saveRecentPlace(state.geoCenter);
    state.query = '';
    searchInp.value = '';
    clearBtn.style.display = 'none';
    searchInp.blur();
    updateDynamicBody(root);
  };

  const runGeoPlaceSearch = async () => {
    const q = state.query.trim();
    if (q.length < 2 || state.geoLoading) return;
    const myGeoSeq = ++geoSearchSeq;
    state.geoLoading = true;
    state.placeCandidates = [];
    updateDynamicBody(root);
    try {
      const res = await searchPlacesIsrael(q, { limit: 4 });
      if (myGeoSeq !== geoSearchSeq || !root.isConnected || !state.focusMode) return;
      const places = Array.isArray(res?.places) ? res.places : [];
      if (!places.length) {
        showToast('לא נמצא מקום תואם בישראל', 'info');
      } else if (places.length === 1) {
        selectGeoPlace(places[0], { saveRecent: true });
      } else {
        state.placeCandidates = places;
        searchInp.blur();
      }
    } finally {
      if (myGeoSeq === geoSearchSeq) {
        state.geoLoading = false;
        if (root.isConnected) updateDynamicBody(root);
      }
    }
  };

  searchInp.addEventListener('input', () => {
    state.query = searchInp.value;
    state.focusMode = true;
    if (state.placeCandidates.length) state.placeCandidates = [];
    clearBtn.style.display = state.query ? 'inline-flex' : 'none';
    if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      searchDebounceTimer = null;
      updateDynamicBody(root);
    }, 90);
  });

  searchInp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (searchDebounceTimer) { clearTimeout(searchDebounceTimer); searchDebounceTimer = null; }
      const matches = computeSearchResults();
      if (state.query.trim().length >= 2 && matches.length === 0) {
        runGeoPlaceSearch().catch((err) => showToast(`❌ ${err?.message || 'שגיאה בחיפוש מקום'}`, 'error'));
        return;
      }
      updateDynamicBody(root);
      searchInp.blur();
    }
  });

  clearBtn.onclick = () => {
    if (searchDebounceTimer) { clearTimeout(searchDebounceTimer); searchDebounceTimer = null; }
    state.query = '';
    state.placeCandidates = [];
    searchInp.value = '';
    clearBtn.style.display = 'none';
    updateDynamicBody(root);
    searchInp.focus();
  };

  cancelBtn.onclick = () => {
    if (searchDebounceTimer) { clearTimeout(searchDebounceTimer); searchDebounceTimer = null; }
    state.minStars = 0;
    exitFocusMode(root);
    updateDynamicBody(root);
  };

  root.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-se-act]');
    if (!btn) return;
    const act = btn.dataset.seAct;
    const skey = btn.dataset.skey || '';
    const wid = btn.dataset.wid || '';

    try {
      if (act === 'set-oracle-filter') {
        const nextVal = ['all', 'today', 'tonight'].includes(btn.dataset.val) ? btn.dataset.val : 'all';
        state.oracleFilter = nextVal;
        triggerHaptic('tap');
        updateDynamicBody(root);
        return;
      }
      if (act === 'set-stars') {
        state.minStars = Number(btn.dataset.val) || 0;
        updateDynamicBody(root);
        return;
      }
      if (act === 'set-radius') {
        state.radiusKm = Number(btn.dataset.val) || 5;
        updateDynamicBody(root);
        return;
      }
      if (act === 'clear-geo') {
        geoSearchSeq++;
        state.geoLoading = false;
        state.geoCenter = null;
        state.placeCandidates = [];
        updateDynamicBody(root);
        return;
      }
      if (act === 'clear-candidates') {
        state.placeCandidates = [];
        updateDynamicBody(root);
        return;
      }
      if (act === 'pick-candidate') {
        const p = state.placeCandidates[Number(btn.dataset.idx)];
        if (p) { triggerHaptic('tap'); selectGeoPlace(p, { saveRecent: true }); }
        return;
      }
      if (act === 'pick-recent') {
        const p = state.recentPlaces[Number(btn.dataset.idx)];
        if (p) { triggerHaptic('tap'); selectGeoPlace(p, { saveRecent: true }); }
        return;
      }
      if (act === 'use-home') {
        triggerHaptic('tap');
        selectGeoPlace({ lat: HOME_COORDS.lat, lng: HOME_COORDS.lng, label: 'אזור הבית' }, { saveRecent: false });
        return;
      }
      if (act === 'geocode-query') {
        await runGeoPlaceSearch();
        return;
      }
      if (act === 'nav-store') {
        triggerHaptic('tap');
        const cat = findCatalogStore(skey);
        const sname = btn.dataset.sname || cat?.n || '';
        openStoreNav({ lat: cat?.lat, lng: cat?.lng, name: sname });
        return;
      }
      if (act === 'use-gps') {
        if (!('geolocation' in navigator)) { showToast('אין תמיכה במיקום בדפדפן', 'error'); return; }
        const myGpsSeq = ++geoSearchSeq;
        state.geoLoading = true;
        state.placeCandidates = [];
        updateDynamicBody(root);
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            if (myGpsSeq !== geoSearchSeq || !root.isConnected || !state.focusMode) return;
            state.geoLoading = false;
            selectGeoPlace({ lat: pos.coords.latitude, lng: pos.coords.longitude, label: 'המיקום שלי' }, { saveRecent: false });
          },
          () => {
            if (myGpsSeq !== geoSearchSeq) return;
            state.geoLoading = false;
            showToast('לא ניתן לקבל מיקום נוכחי', 'error');
            if (root.isConnected) updateDynamicBody(root);
          },
          { enableHighAccuracy: false, timeout: 8000 }
        );
        return;
      }
      if (act === 'cal-start-21d' || act === 'cal-start-7d') {
        btn.disabled = true;
        const mode = act === 'cal-start-7d' ? '7d' : '21d';
        try {
          const res = await manageCalibration('start', mode);
          if (res?.cal) state.meta.cal = res.cal;
          state.meta.globalBackoffActive = false;
          triggerHaptic('ok');
          showToast(
            mode === '7d'
              ? '🔄 רענון כיול 7 ימים הופעל (כיבוי אוטומטי בסיום)'
              : '📊 כיול מלא 21 יום הופעל (3 תצפיות לכל יום בשבוע, כיבוי אוטומטי)',
            'ok'
          );
          updateDynamicBody(root);
        } finally {
          btn.disabled = false;
        }
        return;
      }
      if (act === 'cal-stop') {
        btn.disabled = true;
        try {
          const res = await manageCalibration('stop');
          if (res?.cal) state.meta.cal = res.cal;
          triggerHaptic('tap');
          showToast('⏹ הכיול נעצר — הנתונים שנאספו נשמרים ומחושבים', 'info');
          updateDynamicBody(root);
        } finally {
          btn.disabled = false;
        }
        return;
      }
      if (act === 'sync-quota') {
        btn.disabled = true;
        try {
          const res = await syncQuota();
          if (res?.quota) state.meta.quota = res.quota;
          triggerHaptic('tap');
          showToast(
            res?.quota
              ? `📊 יתרה מעודכנת: ${res.quota.fullDaysRemaining} ימי מרתון מלאים`
              : '📊 יתרת הימים עודכנה',
            'ok'
          );
          updateDynamicBody(root);
        } finally {
          btn.disabled = false;
        }
        return;
      }
      if (act === 'cal-resume') {
        btn.disabled = true;
        try {
          const res = await manageCalibration('resume');
          if (res?.cal) state.meta.cal = res.cal;
          state.meta.globalBackoffActive = false;
          state.meta.globalBackoffUntilMs = 0;
          state.meta.globalBackoffReason = '';
          triggerHaptic('ok');
          showToast('▶ השהיית ההגנה שוחררה — המערכת חוזרת לפעילות', 'ok');
          updateDynamicBody(root);
        } finally {
          btn.disabled = false;
        }
        return;
      }
      if (act === 'cal-recompute') {
        btn.disabled = true;
        try {
          await manageCalibration('recompute');
          triggerHaptic('tap');
          showToast('🧮 חישוב מפת השעות הופעל — לחץ ↻ בעוד ~30 שנ׳', 'info');
        } finally {
          btn.disabled = false;
        }
        return;
      }
      if (act === 'cal-clear') {
        if (!window.confirm('למחוק את כל נתוני הכיול שנאספו? (תיקוני AI יישמרו)')) return;
        btn.disabled = true;
        try {
          const res = await manageCalibration('clear', '21d', { clearOverrides: false });
          if (res?.cal) state.meta.cal = res.cal;
          state.statsMap = {};
          state.statsDays = {};
          state.statsUpdatedAtMs = 0;
          state.oracleFilter = 'all';
          try { localStorage.removeItem('ra_v89_se_stats_v2'); } catch {}
          triggerHaptic('warn');
          showToast('🗑️ נתוני הכיול נוקו', 'info');
          await refreshAllData(root, { forceCatalog: true });
        } finally {
          btn.disabled = false;
        }
        return;
      }
      if (act === 'open-ai-audit') {
        openAiAuditModal({
          onApplied: () => refreshAllData(root, { forceCatalog: true })
        });
        return;
      }
      if (act === 'set-notify-scope') {
        const nextScope = btn.dataset.val === 'both' ? 'both' : 'me';
        state.notifyScope = nextScope;
        try { localStorage.setItem(NOTIFY_SCOPE_KEY, nextScope); } catch {}
        triggerHaptic('tap');
        updateDynamicBody(root);
        return;
      }
      if (act === 'toggle-watch-who') {
        if (!wid || pendingWhoIds.has(wid)) return;
        const w = state.watches.find((x) => x.watchId === wid);
        if (!w) return;
        const { activeUser } = getRadarConfig();
        const prevWho = w.who || activeUser;
        const nextWho = prevWho === 'both' ? activeUser : 'both';
        pendingWhoIds.add(wid);
        w.who = nextWho;
        triggerHaptic('tap');
        updateDynamicBody(root);
        try {
          await updateWatchWho(wid, nextWho);
          const lbl = nextWho === 'both' ? 'לשנינו' : (nextWho === 'adi' ? 'לעדי בלבד' : 'לרונן בלבד');
          showToast(`ההתראה עודכנה ${lbl}`, 'ok');
        } catch (err) {
          w.who = prevWho;
          throw err;
        } finally {
          pendingWhoIds.delete(wid);
          if (root.isConnected) updateDynamicBody(root);
        }
        return;
      }
      if (act === 'open-oracle') {
        const cat = findCatalogStore(skey);
        const j = findJournalEntry(skey);
        const wFallback = state.watches.find((x) => getWatchKey(x) === skey);
        const payload = cat
          ? storePayloadFromCatalog(cat)
          : (j
            ? storePayloadFromJournal(j)
            : (wFallback ? { storeKey: skey, storeId: wFallback.storeId || 0, pids: Array.isArray(wFallback.pids) && wFallback.pids.length ? wFallback.pids : (wFallback.storeId > 0 ? [wFallback.storeId] : []), storeName: wFallback.storeName || 'חנות', logo: wFallback.logo || '', price: wFallback.lastPrice || 0, nextPickupHour: wFallback.nextPickupHour || '' } : null));
        if (!payload) return;
        triggerHaptic('tap');
        const initialDateIso = btn.dataset.dt || '';
        openTimingOracleModal(payload, {
          storeStat: state.statsMap?.[payload.storeKey] || null,
          statsDays: state.statsDays,
          activeWatch: findArmedWatchForStore(payload.storeKey),
          defaultWho: getPreferredWho(),
          initialDateIso,
          journalEntry: j,
          onOpenNav: () => {
            triggerHaptic('tap');
            openStoreNav({ lat: cat?.lat, lng: cat?.lng, name: payload.storeName });
          },
          onOpenSchedule: (selDate = '', selWho = '') => {
            openScheduleModal(payload, {
              storeStat: state.statsMap?.[payload.storeKey] || null,
              statsDays: state.statsDays,
              defaultWho: selWho || getPreferredWho(),
              initialDateIso: selDate,
              onArmed: () => {
                exitFocusMode(root);
                refreshAllData(root);
              }
            });
          },
          onOpenJournal: () => {
            openJournalModal(payload, j, {
              defaultIncrement: !j,
              onSaved: () => refreshAllData(root)
            });
          },
          onArmed: () => {
            exitFocusMode(root);
            refreshAllData(root);
          }
        });
        return;
      }
      if (act === 'poll-now') {
        btn.disabled = true;
        try {
          await triggerPollNow();
          triggerHaptic('tap');
          showToast('⚡ סריקה מיידית הופעלה', 'ok');
        } finally {
          btn.disabled = false;
        }
        return;
      }
      if (act === 'already-armed') {
        triggerHaptic('tap');
        exitFocusMode(root);
        updateDynamicBody(root);
        showToast('✓ החנות כבר במעקב פעיל', 'info');
        return;
      }
      if (act === 'smart-arm-today') {
        const cat = findCatalogStore(skey);
        const j = findJournalEntry(skey);
        const payload = cat ? storePayloadFromCatalog(cat) : (j ? storePayloadFromJournal(j) : null);
        const todayCtx = buildTodayContext();
        const intent = getCardWatchIntent(skey, todayCtx);
        if (!payload) return;
        btn.disabled = true;
        const chosenWho = getPreferredWho();
        const whoNote = chosenWho === 'both' ? ' (לשנינו)' : '';
        const armPayload = { ...payload, who: chosenWho };
        if (intent.targetDate) {
          armPayload.targetDate = intent.targetDate;
        }
        if (intent.isFutureSmart && intent.startAtMs > 0) {
          armPayload.smartStartAtMs = intent.startAtMs;
          armPayload.smartStartLabel = intent.smartStartLabel;
        }
        const res = await armWatch(armPayload);
        triggerHaptic('ok');
        const scopeWord = intent.toastScope ? ` ${intent.toastScope}` : '';
        showToast(
          res?.backoffBlocked
            ? 'המעקב נשמר (מושהה זמנית עקב עצירת הגנה)'
            : (intent.isFutureSmart && intent.smartStartLabel
              ? `מעקב${scopeWord}${whoNote} נדרך ל-${payload.storeName} · יתחיל ${intent.smartStartLabel}`
              : `עוקב${scopeWord}${whoNote} אחרי ${payload.storeName}`),
          res?.backoffBlocked ? 'info' : 'ok'
        );
        exitFocusMode(root);
        await refreshAllData(root);
        return;
      }

      if (act === 'bought-watch') {
        const w = state.watches.find((x) => x.watchId === wid);
        if (!w) return;
        const wk = getWatchKey(w);
        const j = findJournalEntry(wk);
        openJournalModal({
          storeKey: wk,
          storeId: w.storeId || 0,
          storeName: w.storeName,
          logo: w.logo || '',
          price: w.triggerDetail?.price || w.lastPrice || 0
        }, j, {
          defaultIncrement: true,
          onSaved: async () => {
            await cancelWatch(wid, true).catch(() => {});
            await refreshAllData(root);
          }
        });
        return;
      }
      if (act === 'rearm') {
        btn.disabled = true;
        await rearmWatch(wid, { ignoreCurrent: false, waitForZeroOrIncrease: true });
        triggerHaptic('ok');
        showToast('🔄 ממשיך לעקוב אחרי הנגלה הבאה!', 'ok');
        await refreshAllData(root);
        return;
      }
      if (act === 'cancel-watch' || act === 'dismiss-watch') {
        btn.disabled = true;
        await cancelWatch(wid, act === 'dismiss-watch');
        triggerHaptic('tap');
        if (act === 'cancel-watch') showToast('המעקב בוטל', 'info');
        await refreshAllData(root);
        return;
      }
      if (act === 'view-photo') {
        const url = btn.dataset.imgUrl || await getStorePhotoUrl(skey, Number(btn.dataset.pts) || 0);
        if (url) openPhotoLightbox(url, btn.dataset.sname || 'תמונת סל');
        return;
      }
    } catch (err) {
      showToast(`❌ ${err?.message || 'שגיאה בפעולה'}`, 'error');
      btn.disabled = false;
    }
  });

  return root;
}

export async function renderSpareEatTab(opts = {}) {
  ensureStylesheet();
  const main = document.getElementById('main-root');
  if (!main) return;
  if (opts.watchId) {
    state.highlightWatchId = opts.watchId;
    state.focusMode = false;
  }
  const root = ensureShell(main);
  updateDynamicBody(root);
  await refreshAllData(root);
}
