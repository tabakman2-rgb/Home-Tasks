// Pulse Duo — SpareEat Radar v1.1.2 Main View (Focus Mode Search, Active Watches, Shared Journal, Live Catalog Sync)
import { escapeHtml, triggerHaptic } from '../vouchers/config.js';
import { showToast } from '../vouchers/ui-modals.js';
import {
  HOME_COORDS, getRadarConfig, saveRadarSettings, buildLogoUrl,
  fetchWatches, armWatch, cancelWatch, rearmWatch, triggerPollNow, triggerCatalogRefresh,
  getCachedCatalogSync, fetchCatalog, fetchJournal, getStorePhotoUrl,
  haversineKm, searchPlacesIsrael, loadRecentPlaces, saveRecentPlace, formatDistanceHe, openStoreNav,
  formatNextPickupHe, formatWakeTimeHe, formatShortDateHe
} from './api.js';
import { openScheduleModal, openJournalModal, openPhotoLightbox, closeSpareEatModal, closePhotoLightbox } from './ui-modals.js';

const state = {
  watches: [],
  maxActive: 10,
  meta: {},
  journal: [],
  catalog: [],
  catalogUpdatedAtMs: 0,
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
  link.href = './css/spareeat.css?v=1.1.3';
  document.head.appendChild(link);
}

function getWatchKey(w) {
  return w?.storeKey || (Number(w?.storeId) > 0 ? `pid_${w.storeId}` : '');
}

function getArmedWatches() {
  return state.watches.filter((w) => w && w.status === 'ARMED');
}

function getRecentTriggeredWatches() {
  const cutoff = Date.now() - 12 * 3600 * 1000;
  return state.watches.filter((w) =>
    w && w.status === 'TRIGGERED' &&
    ((Number(w.triggeredAtMs) || 0) >= cutoff || w.watchId === state.highlightWatchId)
  );
}

function findCatalogStore(storeKey) {
  return state.catalog.find((s) => s.k === storeKey) || null;
}

function findJournalEntry(storeKey) {
  return state.journal.find((j) => j.storeKey === storeKey) || null;
}

function storePayloadFromCatalog(c) {
  return {
    storeKey: c.k,
    storeId: c.id || 0,
    storeName: c.n || c.en || 'חנות',
    logo: c.lg || '',
    price: c.p || 0,
    nextPickupHour: c.nh || ''
  };
}

function storePayloadFromJournal(j) {
  const cat = findCatalogStore(j.storeKey);
  return {
    storeKey: j.storeKey,
    storeId: j.storeId || cat?.id || 0,
    storeName: j.storeName || cat?.n || 'חנות',
    logo: j.logo || cat?.lg || '',
    price: j.price || cat?.p || 0,
    nextPickupHour: cat?.nh || ''
  };
}

function computeSearchResults() {
  const q = state.query.trim().toLowerCase();
  const useGeo = Boolean(state.geoCenter);
  const centerLat = useGeo ? state.geoCenter.lat : HOME_COORDS.lat;
  const centerLng = useGeo ? state.geoCenter.lng : HOME_COORDS.lng;

  const list = [];
  for (const s of state.catalog) {
    if (state.minStars > 0 && (Number(s.r) || 0) < state.minStars) continue;

    const dist = (s.lat && s.lng) ? haversineKm(centerLat, centerLng, s.lat, s.lng) : (Number(s.d) || 999);

    if (useGeo) {
      if (dist > state.radiusKm) continue;
      if (q) {
        const hay = `${s.n || ''} ${s.en || ''} ${s.t || ''}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
    } else if (q) {
      const hay = `${s.n || ''} ${s.en || ''} ${s.t || ''}`.toLowerCase();
      if (!hay.includes(q)) continue;
    } else if (state.minStars === 0) {
      if (dist > 15) continue;
    }

    let score = 0;
    if (q) {
      const nLow = (s.n || '').toLowerCase();
      if (nLow.startsWith(q)) score += 3;
      else if (nLow.includes(q)) score += 2;
      else score += 1;
    }
    list.push({ store: s, dist, score });
  }

  list.sort((a, b) => {
    if (!useGeo && q && b.score !== a.score) return b.score - a.score;
    if (useGeo || !q) return a.dist - b.dist;
    return (Number(b.store.r) || 0) - (Number(a.store.r) || 0) || (a.dist - b.dist);
  });

  return list.slice(0, 45);
}

function renderStoreAvatarHtml(logoRel, fallbackEmoji = '🥐') {
  const url = buildLogoUrl(logoRel);
  if (url) {
    return `<div class="se-avatar"><img src="${escapeHtml(url)}" alt="" loading="lazy" onerror="this.remove()" /></div>`;
  }
  return `<div class="se-avatar">${fallbackEmoji}</div>`;
}

function renderTriggeredSection() {
  const list = getRecentTriggeredWatches();
  if (!list.length) return '';
  return `
    <div class="se-section">
      <div class="se-sec-title">🔥 נפתח מלאי!</div>
      ${list.map((w) => {
        const d = w.triggerDetail || {};
        const bags = d.itemsLeft === 1 ? 'סל אחד' : `${d.itemsLeft || '?'} סלים`;
        const price = d.price > 0 ? `<bdi dir="ltr">₪${Math.round(d.price)}</bdi>` : '';
        const win = d.pickupWindow ? `איסוף <bdi dir="ltr">${escapeHtml(d.pickupWindow)}</bdi>` : '';
        const metaHtml = [escapeHtml(bags), price, win].filter(Boolean).join(' • ');
        const isHi = w.watchId === state.highlightWatchId;
        return `
          <div class="se-alert-card ${isHi ? 'highlight' : ''}">
            <div class="se-row-top">
              ${renderStoreAvatarHtml(w.logo, '🔥')}
              <div class="se-row-info">
                <div class="se-row-name">${escapeHtml(w.storeName)}</div>
                <div class="se-row-sub">${metaHtml || 'מלאי נפתח ב-SpareEat'}</div>
              </div>
              <button type="button" class="se-ico-btn" data-se-act="dismiss-watch" data-wid="${escapeHtml(w.watchId)}" title="הסתר">✕</button>
            </div>
            <div class="se-alert-actions">
              <button type="button" class="se-btn warn" style="flex:1.2" data-se-act="rearm" data-wid="${escapeHtml(w.watchId)}">🔄 פספסתי — המשך</button>
              <button type="button" class="se-btn ok" style="flex:1" data-se-act="bought-watch" data-wid="${escapeHtml(w.watchId)}">🛍️ קניתי / דרג</button>
              <button type="button" class="se-btn ghost" data-se-act="nav-store" data-skey="${escapeHtml(getWatchKey(w))}" data-sname="${escapeHtml(w.storeName)}" title="נווט ב-Waze">🧭</button>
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
  const now = Date.now();
  return `
    <div class="se-section">
      <div class="se-sec-hdr">
        <span class="se-sec-title">📡 מעקבים פעילים (<bdi dir="ltr">${armed.length}/${state.maxActive}</bdi>)</span>
        <button type="button" class="se-mini-link" data-se-act="poll-now">⚡ בדוק עכשיו</button>
      </div>
      <div class="se-list">
        ${armed.map((w) => {
          const whoLbl = w.who === 'adi' ? 'עדי' : (w.who === 'both' ? 'שנינו' : 'רונן');
          const modeLbl = w.targetDate ? `📅 ${formatShortDateHe(w.targetDate)}` : 'המלאי הבא (48ש׳)';
          let statusTxt = 'סורק כל 3 דק׳';
          if (w.waitForZeroOrIncrease) {
            statusTxt = '🔄 ממתין לנגלה הבאה (הגנת כפילות)';
          } else if (Number(w.startAtMs) > now) {
            statusTxt = `💤 יתעורר ב-${formatWakeTimeHe(w.startAtMs)}`;
          } else if (Number(w.wakeAtMs) > now) {
            statusTxt = `💤 ישן עד ${formatWakeTimeHe(w.wakeAtMs)} (לפני הפתיחה)`;
          } else if (w.lastCheckedAtMs) {
            const mins = Math.max(0, Math.round((now - Number(w.lastCheckedAtMs)) / 60000));
            statusTxt = mins === 0 ? 'נבדק כרגע' : `נבדק לפני ${mins} דק׳`;
          }
          return `
            <div class="se-card">
              <div class="se-row-top">
                ${renderStoreAvatarHtml(w.logo, '📡')}
                <div class="se-row-info">
                  <div class="se-row-name">${escapeHtml(w.storeName)}</div>
                  <div class="se-row-sub">
                    <span class="se-chip">${escapeHtml(modeLbl)}</span>
                    <span class="se-chip soft">${whoLbl}</span>
                  </div>
                  <div class="se-row-meta">${escapeHtml(statusTxt)}</div>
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

function renderJournalSection() {
  const armedKeys = new Set(getArmedWatches().map(getWatchKey));
  if (!state.journal.length) {
    return `
      <div class="se-empty">
        <div style="font-size:32px;margin-bottom:6px">🥐</div>
        <div style="font-size:15px;font-weight:900;margin-bottom:4px">עדיין אין מועדפים או הזמנות מתועדות</div>
        <div style="font-size:12.5px;opacity:0.75">
          לחץ על תיבת החיפוש למעלה כדי למצוא חנויות לפי שם, כתובת וכוכבים, לדרוך מעקב בלחיצה אחת או לתעד סל שקניתם.
        </div>
      </div>
    `;
  }

  return `
    <div class="se-section">
      <div class="se-sec-title">⭐ המועדפים וההזמנות שלנו (${state.journal.length})</div>
      <div class="se-list">
        ${state.journal.map((j) => {
          const isArmed = armedKeys.has(j.storeKey);
          const ordersLbl = j.orderCount > 0 ? `${j.orderCount} ${j.orderCount === 1 ? 'הזמנה' : 'הזמנות'}` : 'מועדף';
          const ratingHtml = j.rating > 0 ? `<span class="se-chip gold"><bdi dir="ltr">★ ${j.rating}/5</bdi></span>` : '';
          return `
            <div class="se-card">
              <div class="se-row-top">
                ${j.hasPhoto
                  ? `<button type="button" class="se-photo-thumb" data-se-act="view-photo" data-skey="${escapeHtml(j.storeKey)}" data-pts="${j.photoUpdatedAtMs || 0}" data-sname="${escapeHtml(j.storeName)}">🖼️</button>`
                  : renderStoreAvatarHtml(j.logo, '🥐')}
                <div class="se-row-info">
                  <div class="se-row-name">${escapeHtml(j.storeName)}</div>
                  <div class="se-row-sub">
                    <span class="se-chip accent">${ordersLbl}</span>
                    ${ratingHtml}
                    ${j.price > 0 ? `<span class="se-chip soft"><bdi dir="ltr">₪${Math.round(j.price)}</bdi></span>` : ''}
                  </div>
                  ${j.note ? `<div class="se-note">📝 ${escapeHtml(j.note)}</div>` : ''}
                </div>
              </div>
              <div class="se-card-actions">
                <button type="button" class="se-btn ${isArmed ? 'ok' : 'primary'} sm" style="flex:1" data-se-act="${isArmed ? 'already-armed' : 'arm-journal'}" data-skey="${escapeHtml(j.storeKey)}">
                  ${isArmed ? '✓ במעקב פעיל' : '🔔 עקוב עכשיו'}
                </button>
                <button type="button" class="se-btn ghost sm" data-se-act="nav-store" data-skey="${escapeHtml(j.storeKey)}" data-sname="${escapeHtml(j.storeName)}" title="נווט ב-Waze">🧭</button>
                <button type="button" class="se-btn ghost sm" data-se-act="schedule-journal" data-skey="${escapeHtml(j.storeKey)}" title="תזמן לתאריך">📅</button>
                <button type="button" class="se-btn ghost sm" data-se-act="edit-journal" data-skey="${escapeHtml(j.storeKey)}">🛍️ דרג</button>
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

function renderSearchFocusArea() {
  const armedKeys = new Set(getArmedWatches().map(getWatchKey));
  const results = computeSearchResults();
  const q = state.query.trim();

  const recentChips = (!state.geoCenter && !q && state.recentPlaces.length)
    ? state.recentPlaces.slice(0, 3).map((p, idx) =>
        `<button type="button" class="se-fchip" data-se-act="pick-recent" data-idx="${idx}">🕒 ${escapeHtml(p.label)}</button>`
      ).join('')
    : '';

  const geoControls = state.geoCenter
    ? `
      <div class="se-geo-bar">
        <span class="se-geo-tag">📍 ${escapeHtml(state.geoCenter.label)} <button type="button" data-se-act="clear-geo" aria-label="נקה אזור">✕</button></span>
        <div class="se-rad-pills">
          ${[1, 2, 5, 15].map((r) => `<button type="button" class="se-fchip ${state.radiusKm === r ? 'active' : ''}" data-se-act="set-radius" data-val="${r}">${r} ק״מ</button>`).join('')}
        </div>
      </div>
      ${q.length >= 2 ? `<div class="se-filter-row"><button type="button" class="se-fchip accent" data-se-act="geocode-query" ${state.geoLoading ? 'disabled' : ''}>${state.geoLoading ? '⏳ מחפש מקום...' : `🗺️ העבר אזור אל "${escapeHtml(q)}"`}</button></div>` : ''}`
    : `
      <div class="se-filter-row">
        <button type="button" class="se-fchip" data-se-act="use-gps" ${state.geoLoading ? 'disabled' : ''}>${state.geoLoading ? '⏳ מאתר...' : '📍 קרוב אליי'}</button>
        ${q.length >= 2
          ? `<button type="button" class="se-fchip accent" data-se-act="geocode-query" ${state.geoLoading ? 'disabled' : ''}>${state.geoLoading ? '⏳ מחפש מקום...' : `🗺️ חפש סביב "${escapeHtml(q)}"`}</button>`
          : `<button type="button" class="se-fchip" data-se-act="use-home">🏠 אזור הבית</button>${recentChips}`}
      </div>`;

  const candidatePicker = state.placeCandidates.length
    ? `
      <div class="se-place-picker">
        <div class="se-place-pick-hdr">
          <span>📍 בחר מיקום מדויק (Google Maps)</span>
          <button type="button" class="se-place-pick-x" data-se-act="clear-candidates" aria-label="סגור">✕</button>
        </div>
        ${state.placeCandidates.map((p, idx) => `
          <button type="button" class="se-place-hit" data-se-act="pick-candidate" data-idx="${idx}">
            <strong>📍 ${escapeHtml(p.label)}</strong>
            ${p.address ? `<span>${escapeHtml(p.address)}</span>` : ''}
          </button>
        `).join('')}
      </div>`
    : '';

  const starRow = `
    <div class="se-filter-row">
      <button type="button" class="se-fchip ${state.minStars === 0 ? 'active' : ''}" data-se-act="set-stars" data-val="0">כל הדירוגים</button>
      <button type="button" class="se-fchip ${state.minStars === 4 ? 'active' : ''}" data-se-act="set-stars" data-val="4"><bdi dir="ltr">★ 4.0+</bdi></button>
      <button type="button" class="se-fchip ${state.minStars === 4.5 ? 'active' : ''}" data-se-act="set-stars" data-val="4.5"><bdi dir="ltr">★ 4.5+</bdi></button>
      <span class="se-res-cnt">${results.length} תוצאות</span>
    </div>
  `;

  if (!state.catalog.length) {
    return `${geoControls}${candidatePicker}${starRow}<div class="se-empty">טוען קטלוג חנויות...</div>`;
  }

  if (!results.length) {
    const expandHint = state.geoCenter && !q ? findNextRadiusExpansion() : null;
    return `
      ${geoControls}
      ${candidatePicker}
      ${starRow}
      <div class="se-empty">
        <div style="font-size:28px;margin-bottom:4px">🔎</div>
        <strong>${state.geoCenter && !q ? `אין חנויות בטווח ${state.radiusKm} ק״מ מכאן` : 'לא נמצאו חנויות תואמות'}</strong>
        ${expandHint ? `<div style="margin-top:9px"><button type="button" class="se-btn primary sm" data-se-act="set-radius" data-val="${expandHint.radius}">🔍 הרחב ל-${expandHint.radius} ק״מ (${expandHint.count} חנויות)</button></div>` : ''}
        ${q.length >= 2 ? `<div style="margin-top:8px"><button type="button" class="se-btn primary sm" data-se-act="geocode-query">🗺️ חפש את "${escapeHtml(q)}" כמקום / כתובת</button></div>` : ''}
      </div>
    `;
  }

  return `
    ${geoControls}
    ${candidatePicker}
    ${starRow}
    <div class="se-list">
      ${results.map(({ store: s, dist }) => {
        const isArmed = armedKeys.has(s.k);
        const jEntry = findJournalEntry(s.k);
        const nextHe = formatNextPickupHe(s.nh);
        const isClosed = !s.id;
        const distTxt = formatDistanceHe(dist);
        return `
          <div class="se-card">
            <div class="se-row-top">
              ${renderStoreAvatarHtml(s.lg, '🥐')}
              <div class="se-row-info">
                <div class="se-row-name">${escapeHtml(s.n)}</div>
                <div class="se-row-sub">
                  ${s.r > 0 ? `<span class="se-chip gold"><bdi dir="ltr">★ ${s.r.toFixed(1)}${s.rc ? ` (${s.rc})` : ''}</bdi></span>` : ''}
                  ${s.p > 0 ? `<span class="se-chip soft"><bdi dir="ltr">₪${Math.round(s.p)}</bdi></span>` : ''}
                  ${distTxt ? `<span class="se-chip soft">${distTxt}</span>` : ''}
                  ${jEntry?.rating > 0 ? `<span class="se-chip accent">שלנו <bdi dir="ltr">★${jEntry.rating}</bdi></span>` : ''}
                </div>
                ${isClosed && nextHe ? `<div class="se-row-meta">🕒 סגור כרגע • פתיחה הבאה: ${escapeHtml(nextHe)}</div>` : (s.t ? `<div class="se-row-meta">${escapeHtml(s.t)}</div>` : '')}
              </div>
            </div>
            <div class="se-card-actions">
              <button type="button" class="se-btn ${isArmed ? 'ok' : 'primary'} sm" style="flex:1" data-se-act="${isArmed ? 'already-armed' : 'arm-cat'}" data-skey="${escapeHtml(s.k)}">
                ${isArmed ? '✓ במעקב פעיל' : '🔔 עקוב למלאי הבא'}
              </button>
              <button type="button" class="se-btn ghost sm" data-se-act="nav-store" data-skey="${escapeHtml(s.k)}" data-sname="${escapeHtml(s.n)}" title="נווט ב-Waze">🧭</button>
              <button type="button" class="se-btn ghost sm" data-se-act="schedule-cat" data-skey="${escapeHtml(s.k)}" title="תזמן לתאריך ספציפי">📅</button>
              <button type="button" class="se-btn ghost sm" data-se-act="journal-cat" data-skey="${escapeHtml(s.k)}" title="קניתי / דרג">⭐</button>
            </div>
          </div>
        `;
      }).join('')}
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
      btn.innerHTML = `<img src="${url}" alt="תמונת סל" />`;
    }).catch(() => {});
  });
}

function updateDynamicBody(root) {
  if (!root) return;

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
    }
  }

  const cancelBtn = root.querySelector('#se-search-cancel');
  if (cancelBtn) cancelBtn.style.display = state.focusMode ? 'inline-flex' : 'none';

  const bodySlot = root.querySelector('#se-body-slot');
  if (!bodySlot) return;

  if (state.focusMode) {
    bodySlot.innerHTML = renderSearchFocusArea();
  } else {
    bodySlot.innerHTML = [
      renderTriggeredSection(),
      renderActiveWatchesSection(),
      renderJournalSection()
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
    updateDynamicBody(root);
  }

  const [wRes, jRes, cRes] = await Promise.allSettled([
    fetchWatches(),
    fetchJournal(),
    fetchCatalog({ force: forceCatalog })
  ]);

  if (mySeq !== refreshSeq) return;

  if (wRes.status === 'fulfilled' && wRes.value?.ok) {
    state.watches = wRes.value.watches || [];
    state.maxActive = wRes.value.maxActiveWatches || 10;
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

  // v1.1.2: Automatically pull fresh catalog if server synced newer version than local 12h cache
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
        <div class="se-hdr-title">🥐 SpareEat Radar</div>
        <div class="se-hdr-tools">
          <button type="button" class="se-hdr-btn" id="se-refresh-btn" title="רענן">↻</button>
          <button type="button" class="se-hdr-btn" id="se-cfg-btn" title="הגדרות">⚙️</button>
        </div>
      </header>

      <div class="se-cfg-drawer" id="se-cfg-drawer" style="display:none">
        <div style="font-size:13px;font-weight:900;margin-bottom:6px">⚙️ הגדרות SpareEat Radar</div>
        <label class="v80-label">כתובת Worker</label>
        <input class="v80-input" id="se-cfg-url" dir="ltr" placeholder="https://spareeat-radar.tabakman2.workers.dev" style="margin-bottom:8px" />
        <label class="v80-label">מפתח גישה (PULSE_EDGE_TOKEN)</label>
        <input class="v80-input" id="se-cfg-tok" dir="ltr" type="password" placeholder="PULSE_EDGE_TOKEN" style="margin-bottom:8px" />
        <div style="display:flex;gap:6px;margin-bottom:8px">
          <button type="button" class="se-btn ok sm" style="flex:1" id="se-cfg-save">💾 שמור הגדרות</button>
          <button type="button" class="se-btn ghost sm" id="se-cfg-sync-cat">🔄 סנכרן קטלוג</button>
        </div>
        <div id="se-cfg-meta" style="font-size:11.5px;opacity:0.75"></div>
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
    showToast('☁️ הרדאר והקטלוג עודכנו', 'ok');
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
      if (act === 'arm-cat' || act === 'arm-journal') {
        const cat = findCatalogStore(skey);
        const j = findJournalEntry(skey);
        const payload = cat ? storePayloadFromCatalog(cat) : (j ? storePayloadFromJournal(j) : null);
        if (!payload) return;
        btn.disabled = true;
        await armWatch(payload);
        triggerHaptic('ok');
        showToast(`🔔 עוקב אחרי ${payload.storeName} (למלאי הבא)`, 'ok');
        exitFocusMode(root);
        await refreshAllData(root);
        return;
      }
      if (act === 'schedule-cat' || act === 'schedule-journal') {
        const cat = findCatalogStore(skey);
        const j = findJournalEntry(skey);
        const payload = cat ? storePayloadFromCatalog(cat) : (j ? storePayloadFromJournal(j) : null);
        if (!payload) return;
        openScheduleModal(payload, {
          onArmed: () => {
            exitFocusMode(root);
            refreshAllData(root);
          }
        });
        return;
      }
      if (act === 'journal-cat' || act === 'edit-journal') {
        const cat = findCatalogStore(skey);
        const j = findJournalEntry(skey);
        const payload = cat ? storePayloadFromCatalog(cat) : (j ? storePayloadFromJournal(j) : null);
        if (!payload) return;
        openJournalModal(payload, j, {
          defaultIncrement: act === 'journal-cat',
          onSaved: () => refreshAllData(root)
        });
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
