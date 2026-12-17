// Pulse Duo — SpareEat Radar v1.1.1 Main View (Self-Contained Lazy CSS, Focus Mode Search, Active Watches, Shared Journal)
import { escapeHtml, triggerHaptic } from '../vouchers/config.js';
import { showToast } from '../vouchers/ui-modals.js';
import {
  HOME_COORDS, getRadarConfig, saveRadarSettings, buildLogoUrl,
  fetchWatches, armWatch, cancelWatch, rearmWatch, triggerPollNow, triggerCatalogRefresh,
  getCachedCatalogSync, fetchCatalog, fetchJournal, getStorePhotoUrl,
  haversineKm, geocodeAddressIsrael, formatNextPickupHe, formatWakeTimeHe, formatShortDateHe
} from './api.js';
import { openScheduleModal, openJournalModal, openPhotoLightbox } from './ui-modals.js';

const SPAREEAT_INLINE_CSS = `/* Pulse Duo — SpareEat Radar v1.1.1 Styles */
#se-radar-root {
  direction: rtl;
  width: 100%;
  max-width: 100%;
  box-sizing: border-box;
  overflow-x: clip;
  padding: 6px 0 calc(104px + env(safe-area-inset-bottom));
  font-family: 'Heebo', -apple-system, BlinkMacSystemFont, sans-serif;
}

.se-hdr {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 18px;
  background: linear-gradient(135deg, rgba(217, 119, 6, 0.94), rgba(234, 88, 12, 0.92));
  color: #ffffff;
  box-shadow: 0 8px 22px rgba(180, 83, 9, 0.25);
  margin-bottom: 10px;
}
.se-hdr-title { font-size: 16px; font-weight: 900; }
.se-hdr-tools { display: flex; gap: 5px; }
.se-hdr-btn {
  border: 1px solid rgba(255, 255, 255, 0.28);
  background: rgba(255, 255, 255, 0.18);
  color: #ffffff;
  border-radius: 999px;
  padding: 6px 11px;
  font-size: 12.5px;
  font-weight: 800;
  font-family: inherit;
  cursor: pointer;
}
.se-hdr-btn:active { transform: scale(0.95); }

.se-cfg-drawer {
  background: rgba(255, 255, 255, 0.94);
  color: #0f172a;
  border-radius: 18px;
  padding: 12px;
  margin-bottom: 10px;
  border: 1px solid rgba(148, 163, 184, 0.25);
}
html.dark .se-cfg-drawer {
  background: rgba(15, 23, 42, 0.92);
  color: #f8fafc;
}

.se-search-row {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 10px;
}
.se-search-shell {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  background: rgba(255, 255, 255, 0.95);
  color: #0f172a;
  border: 1.5px solid rgba(255, 255, 255, 0.85);
  border-radius: 15px;
  padding: 4px 11px 4px 6px;
  min-height: 44px;
  box-shadow: 0 4px 14px rgba(15, 23, 42, 0.08);
}
html.dark .se-search-shell {
  background: rgba(15, 23, 42, 0.92);
  color: #f8fafc;
  border-color: rgba(148, 163, 184, 0.28);
}
.se-search-shell:focus-within {
  border-color: #ea580c;
  box-shadow: 0 0 0 3px rgba(234, 88, 12, 0.18);
}
.se-search-input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font-size: 16px;
  font-weight: 600;
  font-family: inherit;
  padding: 6px 2px;
}
.se-search-input:focus { outline: none; }
.se-search-ico { font-size: 15px; opacity: 0.65; flex-shrink: 0; }
.se-search-clear {
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: 99px;
  background: rgba(148, 163, 184, 0.24);
  color: inherit;
  font-size: 12px;
  font-weight: 900;
  cursor: pointer;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
}
.se-cancel-btn {
  border: 0;
  background: rgba(255, 255, 255, 0.9);
  color: #ea580c;
  border-radius: 13px;
  padding: 0 12px;
  height: 44px;
  font-size: 13.5px;
  font-weight: 900;
  font-family: inherit;
  cursor: pointer;
  flex-shrink: 0;
  align-items: center;
}
html.dark .se-cancel-btn { background: rgba(30, 41, 59, 0.92); color: #fb923c; }

.se-filter-row {
  display: flex;
  align-items: center;
  gap: 6px;
  overflow-x: auto;
  padding-bottom: 8px;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none;
}
.se-filter-row::-webkit-scrollbar { display: none; }
.se-fchip {
  flex-shrink: 0;
  border: 1px solid rgba(255, 255, 255, 0.72);
  background: rgba(255, 255, 255, 0.92);
  color: #1e293b;
  border-radius: 999px;
  padding: 6px 11px;
  font-size: 12px;
  font-weight: 800;
  font-family: inherit;
  cursor: pointer;
  white-space: nowrap;
}
html.dark .se-fchip {
  background: rgba(15, 23, 42, 0.88);
  color: #e2e8f0;
  border-color: rgba(148, 163, 184, 0.25);
}
.se-fchip.active { background: #ea580c; color: #ffffff; border-color: #ea580c; }
.se-fchip.accent { background: rgba(79, 70, 229, 0.14); color: #4338ca; border-color: rgba(79, 70, 229, 0.35); }
html.dark .se-fchip.accent { background: rgba(99, 102, 241, 0.25); color: #c7d2fe; }

.se-res-cnt {
  margin-inline-start: auto;
  flex-shrink: 0;
  font-size: 11.5px;
  font-weight: 800;
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.42);
  color: #ffffff;
  backdrop-filter: blur(8px);
  white-space: nowrap;
}
html[data-bg="classic"]:not(.dark) .se-res-cnt {
  background: rgba(15, 23, 42, 0.08);
  color: #334155;
}

.se-geo-bar {
  display: flex;
  flex-direction: column;
  gap: 6px;
  background: rgba(255, 255, 255, 0.92);
  color: #0f172a;
  padding: 9px 11px;
  border-radius: 15px;
  margin-bottom: 8px;
}
html.dark .se-geo-bar { background: rgba(15, 23, 42, 0.88); color: #f8fafc; }
.se-geo-tag {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12.5px;
  font-weight: 900;
}
.se-geo-tag button {
  border: 0;
  background: rgba(148, 163, 184, 0.22);
  color: inherit;
  border-radius: 99px;
  width: 24px;
  height: 24px;
  font-weight: 900;
  cursor: pointer;
}
.se-rad-pills { display: flex; gap: 6px; }

.se-section { margin-bottom: 14px; }
.se-sec-hdr {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 7px;
}
.se-sec-title {
  display: inline-block;
  font-size: 12.5px;
  font-weight: 900;
  padding: 3px 10px;
  border-radius: 999px;
  margin-bottom: 7px;
  background: rgba(15, 23, 42, 0.42);
  color: #ffffff;
  backdrop-filter: blur(8px);
}
.se-sec-hdr .se-sec-title { margin-bottom: 0; }
html[data-bg="classic"]:not(.dark) .se-sec-title {
  background: rgba(15, 23, 42, 0.08);
  color: #334155;
}
.se-mini-link {
  border: 0;
  border-radius: 999px;
  padding: 4px 10px;
  font-size: 11.5px;
  font-weight: 900;
  background: rgba(255, 255, 255, 0.92);
  color: #c2410c;
  cursor: pointer;
  font-family: inherit;
}

.se-list { display: flex; flex-direction: column; gap: 9px; }

.se-card, .se-alert-card {
  background: rgba(255, 255, 255, 0.95);
  color: #0f172a;
  border-radius: 18px;
  padding: 12px;
  border: 1.5px solid rgba(255, 255, 255, 0.85);
  box-shadow: 0 5px 18px rgba(15, 23, 42, 0.09);
}
html.dark .se-card, html.dark .se-alert-card {
  background: rgba(17, 26, 46, 0.93);
  color: #f8fafc;
  border-color: rgba(148, 163, 184, 0.2);
}
.se-alert-card {
  border-color: #f59e0b;
  background: linear-gradient(135deg, rgba(254, 243, 199, 0.96), rgba(255, 255, 255, 0.96));
}
html.dark .se-alert-card {
  background: linear-gradient(135deg, rgba(120, 53, 15, 0.55), rgba(17, 26, 46, 0.95));
  border-color: #fbbf24;
}
.se-alert-card.highlight { box-shadow: 0 0 0 3px rgba(245, 158, 11, 0.45); }
.se-alert-actions { display: flex; gap: 7px; margin-top: 10px; }

.se-row-top { display: flex; align-items: center; gap: 10px; }
.se-avatar, .se-photo-thumb {
  width: 48px;
  height: 48px;
  border-radius: 13px;
  flex-shrink: 0;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(234, 88, 12, 0.12);
  border: 1px solid rgba(148, 163, 184, 0.24);
  font-size: 20px;
  padding: 0;
}
.se-photo-thumb { cursor: zoom-in; }
.se-avatar img, .se-photo-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }

.se-row-info { flex: 1; min-width: 0; }
.se-row-name {
  font-size: 15px;
  font-weight: 900;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.se-row-sub { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 4px; }
.se-row-meta { font-size: 11.5px; opacity: 0.78; margin-top: 4px; font-weight: 600; }
.se-note {
  font-size: 12px;
  margin-top: 5px;
  color: #334155;
  font-weight: 600;
  line-height: 1.35;
}
html.dark .se-note { color: #cbd5e1; }

.se-chip {
  font-size: 11px;
  font-weight: 800;
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(234, 88, 12, 0.13);
  color: #c2410c;
  white-space: nowrap;
}
html.dark .se-chip { background: rgba(234, 88, 12, 0.26); color: #fdba74; }
.se-chip.soft { background: rgba(148, 163, 184, 0.18); color: inherit; }
.se-chip.gold { background: rgba(245, 158, 11, 0.18); color: #b45309; }
html.dark .se-chip.gold { background: rgba(245, 158, 11, 0.28); color: #fde68a; }
.se-chip.accent { background: rgba(79, 70, 229, 0.14); color: #4338ca; }
html.dark .se-chip.accent { background: rgba(99, 102, 241, 0.25); color: #c7d2fe; }

.se-card-actions {
  display: flex;
  gap: 6px;
  margin-top: 9px;
  padding-top: 8px;
  border-top: 1px dashed rgba(148, 163, 184, 0.26);
}

.se-btn {
  border: 0;
  border-radius: 12px;
  padding: 9px 12px;
  font-size: 13px;
  font-weight: 800;
  font-family: inherit;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  white-space: nowrap;
  flex-shrink: 0;
}
.se-btn.sm { padding: 7px 10px; font-size: 12px; border-radius: 10px; min-height: 34px; }
.se-btn.primary { background: linear-gradient(135deg, #ea580c, #f97316); color: #ffffff; }
.se-btn.ok { background: linear-gradient(135deg, #059669, #10b981); color: #ffffff; }
.se-btn.warn { background: linear-gradient(135deg, #d97706, #f59e0b); color: #ffffff; }
.se-btn.ghost {
  background: rgba(148, 163, 184, 0.14);
  color: inherit;
  border: 1px solid rgba(148, 163, 184, 0.26);
}
.se-btn:disabled { opacity: 0.55; cursor: not-allowed; }

.se-ico-btn {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  border: 1px solid rgba(148, 163, 184, 0.28);
  background: rgba(148, 163, 184, 0.12);
  color: inherit;
  font-weight: 900;
  cursor: pointer;
  flex-shrink: 0;
}
.se-ico-btn.danger { color: #e11d48; border-color: rgba(225, 29, 72, 0.3); background: rgba(225, 29, 72, 0.1); }

.se-empty {
  background: rgba(255, 255, 255, 0.92);
  color: #334155;
  border-radius: 20px;
  padding: 28px 18px;
  text-align: center;
}
html.dark .se-empty { background: rgba(17, 26, 46, 0.9); color: #cbd5e1; }

.se-date-input {
  display: block;
  width: 100%;
  min-width: 0;
  max-width: 100%;
  min-height: 44px;
  -webkit-appearance: none;
  appearance: none;
  box-sizing: border-box;
}

@media (max-width: 768px) {
  .se-backdrop {
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
    background: rgba(6, 10, 22, 0.72);
  }
}

.se-star-picker { display: flex; gap: 6px; margin-bottom: 6px; }
.se-star-btn {
  flex: 1;
  height: 42px;
  border-radius: 12px;
  border: 1.5px solid rgba(148, 163, 184, 0.32);
  background: rgba(148, 163, 184, 0.1);
  color: #94a3b8;
  font-size: 22px;
  cursor: pointer;
}
.se-star-btn.on {
  background: rgba(245, 158, 11, 0.18);
  border-color: #f59e0b;
  color: #f59e0b;
}

.se-lightbox {
  position: fixed;
  inset: 0;
  z-index: 99999;
  background: rgba(6, 10, 22, 0.94);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 16px;
}
.se-lb-top {
  position: fixed;
  top: max(14px, env(safe-area-inset-top));
  left: 16px;
  right: 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: #ffffff;
  font-weight: 900;
  direction: rtl;
}
.se-lb-close {
  border: 0;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.18);
  color: #ffffff;
  padding: 8px 14px;
  font-weight: 800;
  cursor: pointer;
}
.se-lightbox img {
  max-width: 96vw;
  max-height: 80dvh;
  border-radius: 16px;
  object-fit: contain;
}`;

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
  radiusKm: 5,
  geoLoading: false,
  cfgOpen: false,
  loading: false,
  highlightWatchId: ''
};

let refreshSeq = 0;
let searchDebounceTimer = null;

function navigateBackToHubLocal() {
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
  if (document.getElementById('se-radar-style')) return;
  const style = document.createElement('style');
  style.id = 'se-radar-style';
  style.textContent = SPAREEAT_INLINE_CSS;
  document.head.appendChild(style);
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
    } else if (q) {
      const hay = `${s.n || ''} ${s.en || ''} ${s.t || ''}`.toLowerCase();
      if (!hay.includes(q)) continue;
    } else if (state.minStars === 0) {
      if (dist > 15) continue;
    }

    let score = 0;
    if (!useGeo && q) {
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

function renderSearchFocusArea() {
  const armedKeys = new Set(getArmedWatches().map(getWatchKey));
  const results = computeSearchResults();
  const q = state.query.trim();

  const geoControls = state.geoCenter
    ? `
      <div class="se-geo-bar">
        <span class="se-geo-tag">📍 ${escapeHtml(state.geoCenter.label)} <button type="button" data-se-act="clear-geo">✕</button></span>
        <div class="se-rad-pills">
          ${[1, 5, 15].map((r) => `<button type="button" class="se-fchip ${state.radiusKm === r ? 'active' : ''}" data-se-act="set-radius" data-val="${r}">${r} ק״מ</button>`).join('')}
        </div>
      </div>`
    : `
      <div class="se-filter-row">
        <button type="button" class="se-fchip" data-se-act="use-gps" ${state.geoLoading ? 'disabled' : ''}>${state.geoLoading ? '⏳ מאתר...' : '📍 קרוב אליי'}</button>
        ${q.length >= 2 ? `<button type="button" class="se-fchip accent" data-se-act="geocode-query" ${state.geoLoading ? 'disabled' : ''}>🗺️ חפש באזור "${escapeHtml(q)}"</button>` : ''}
      </div>`;

  const starRow = `
    <div class="se-filter-row">
      <button type="button" class="se-fchip ${state.minStars === 0 ? 'active' : ''}" data-se-act="set-stars" data-val="0">כל הדירוגים</button>
      <button type="button" class="se-fchip ${state.minStars === 4 ? 'active' : ''}" data-se-act="set-stars" data-val="4"><bdi dir="ltr">★ 4.0+</bdi></button>
      <button type="button" class="se-fchip ${state.minStars === 4.5 ? 'active' : ''}" data-se-act="set-stars" data-val="4.5"><bdi dir="ltr">★ 4.5+</bdi></button>
      <span class="se-res-cnt">${results.length} תוצאות</span>
    </div>
  `;

  if (!state.catalog.length) {
    return `${geoControls}${starRow}<div class="se-empty">טוען קטלוג חנויות...</div>`;
  }

  if (!results.length) {
    return `
      ${geoControls}
      ${starRow}
      <div class="se-empty">
        <div style="font-size:28px;margin-bottom:4px">🔎</div>
        <strong>לא נמצאו חנויות תואמות</strong>
        ${q.length >= 2 && !state.geoCenter ? `<div style="margin-top:8px"><button type="button" class="se-btn primary sm" data-se-act="geocode-query">🗺️ חפש את "${escapeHtml(q)}" ככתובת / עיר</button></div>` : ''}
      </div>
    `;
  }

  return `
    ${geoControls}
    ${starRow}
    <div class="se-list">
      ${results.map(({ store: s, dist }) => {
        const isArmed = armedKeys.has(s.k);
        const jEntry = findJournalEntry(s.k);
        const nextHe = formatNextPickupHe(s.nh);
        const isClosed = !s.id;
        const distTxt = Number.isFinite(dist) && dist < 500 ? `${dist < 1 ? dist.toFixed(1) : Math.round(dist)} ק״מ` : '';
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
          ? new Date(state.catalogUpdatedAtMs).toLocaleDateString('he-IL')
          : 'לא סונכרן';
        metaEl.textContent = `קטלוג: ${state.catalog.length} חנויות (${synced}) • שגיאות רצופות: ${state.meta.consecutiveErrors || 0}`;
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

  state.loading = false;
  updateDynamicBody(root);
}

function exitFocusMode(root) {
  state.focusMode = false;
  state.query = '';
  state.geoCenter = null;
  const searchInp = root.querySelector('#se-search-input');
  const clearBtn = root.querySelector('#se-search-clear');
  if (searchInp) { searchInp.value = ''; searchInp.blur(); }
  if (clearBtn) clearBtn.style.display = 'none';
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
          <input type="search" class="se-search-input" id="se-search-input" placeholder="חפש חנות או כתובת..." autocomplete="off" enterkeyhint="search" />
          <button type="button" class="se-search-clear" id="se-search-clear" style="display:none" aria-label="נקה">✕</button>
        </div>
        <button type="button" class="se-cancel-btn" id="se-search-cancel" style="display:none">ביטול</button>
      </div>

      <div id="se-body-slot"></div>
    </section>
  `;

  root = document.getElementById('se-radar-root');

  root.querySelector('#se-back-hub').onclick = () => {
    state.focusMode = false;
    state.query = '';
    state.geoCenter = null;
    navigateBackToHubLocal();
  };

  root.querySelector('#se-refresh-btn').onclick = async () => {
    triggerHaptic('tap');
    await refreshAllData(root);
    showToast('☁️ הרדאר מעודכן', 'ok');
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

  root.querySelector('#se-cfg-sync-cat').onclick = async () => {
    try {
      await triggerCatalogRefresh();
      showToast('🔄 סנכרון קטלוג הופעל ב-GitHub Actions (יתעדכן תוך ~30 שניות)', 'info');
    } catch (err) {
      showToast(`❌ ${err.message}`, 'error');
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
  });

  searchInp.addEventListener('input', () => {
    state.query = searchInp.value;
    state.focusMode = true;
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
      updateDynamicBody(root);
      searchInp.blur();
    }
  });

  clearBtn.onclick = () => {
    if (searchDebounceTimer) { clearTimeout(searchDebounceTimer); searchDebounceTimer = null; }
    state.query = '';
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
        state.geoCenter = null;
        updateDynamicBody(root);
        return;
      }
      if (act === 'geocode-query') {
        if (!state.query.trim()) return;
        state.geoLoading = true;
        updateDynamicBody(root);
        try {
          const geo = await geocodeAddressIsrael(state.query);
          if (!geo) showToast('לא נמצאה כתובת תואמת בישראל', 'info');
          else {
            state.geoCenter = geo;
            state.query = '';
            searchInp.value = '';
            clearBtn.style.display = 'none';
            searchInp.blur();
          }
        } finally {
          state.geoLoading = false;
          updateDynamicBody(root);
        }
        return;
      }
      if (act === 'use-gps') {
        if (!('geolocation' in navigator)) { showToast('אין תמיכה במיקום בדפדפן', 'error'); return; }
        state.geoLoading = true;
        updateDynamicBody(root);
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            state.geoLoading = false;
            state.geoCenter = { lat: pos.coords.latitude, lng: pos.coords.longitude, label: 'המיקום שלי' };
            state.query = '';
            searchInp.value = '';
            clearBtn.style.display = 'none';
            searchInp.blur();
            updateDynamicBody(root);
          },
          () => {
            state.geoLoading = false;
            showToast('לא ניתן לקבל מיקום נוכחי', 'error');
            updateDynamicBody(root);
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
