import { USERS, formatForeign, formatRateDisplay } from './constants.js';
import { TravelFinanceEngine } from './engines.js';
const V83_VERSION = '8.4.1';
const BOOT_SNAP_KEY = 'ra_v83_boot_snap_v1';
const CRITICAL_IOS_CSS = "html.v83-boot-freeze #ambient-bg *,html.v83-boot-freeze .hub-tile,html.v83-boot-freeze .hub-ico{animation:none!important;transition:none!important}:root{--v82-sat:env(safe-area-inset-top,0px)}.sheet-backdrop,.peek-backdrop{overscroll-behavior:contain;touch-action:pan-y}@media (hover:none) and (pointer:coarse){#sheet-root .sheet-backdrop,#peek-root .peek-backdrop{backdrop-filter:none !important;-webkit-backdrop-filter:none !important;background:rgba(10,15,30,0.56) !important;transition:none !important;animation:none !important}}html.is-kbd-open #sheet-root .sheet-backdrop,#sheet-root .sheet-backdrop.v82-kbd-active,html.v82-kbd-active #sheet-root .sheet-backdrop{position:fixed !important;top:0 !important;bottom:0 !important;left:0 !important;right:0 !important;height:auto !important;min-height:100% !important;box-sizing:border-box !important;align-items:flex-start !important;justify-content:center !important;padding-top:calc(env(safe-area-inset-top,0px) + 6px) !important;padding-bottom:0 !important;padding-left:8px !important;padding-right:8px !important;background:rgba(10,15,30,0.58) !important;backdrop-filter:none !important;-webkit-backdrop-filter:none !important;transition:none !important;overflow:hidden !important;touch-action:none !important}html.is-kbd-open #sheet-root .sheet-panel,html.v82-kbd-active #sheet-root .sheet-panel,#sheet-root .sheet-backdrop.v82-kbd-active .sheet-panel{width:100% !important;max-width:520px !important;border-radius:22px !important;max-height:var(--v82-kbd-maxh,370px) !important;padding:10px 13px 10px !important;gap:6px !important;box-shadow:0 18px 46px rgba(2,6,23,0.42),0 0 0 1px rgba(255,255,255,0.14) !important;transform:none !important;transition:none !important;will-change:auto}.v82-peek-handle{width:40px;height:4px;border-radius:999px;background:var(--border-2,rgba(148,163,184,0.55));margin:-4px auto 6px auto;opacity:0.78;touch-action:none;flex-shrink:0}html.v82-kbd-active #sheet-root .sheet-panel::before{margin-bottom:2px !important;opacity:0.45 !important}.v82-sheet-dragging{transition:none !important;user-select:none;-webkit-user-select:none}.v82-sheet-spring{transition:transform 0.22s cubic-bezier(0.22,1,0.36,1) !important}@media (hover:none) and (pointer:coarse){#sheet-root input,#sheet-root select,#sheet-root textarea,#trip-select-active{font-size:16px !important}}.top-header .brand{min-width:0;flex:1 1 auto}.top-header .brand-title{min-width:0;overflow:hidden}.top-header .brand-title > button:first-child{min-width:0;flex-shrink:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}@keyframes v827TileFloatCrisp{0%,100%{transform:translate3d(0,0px,0)}50%{transform:translate3d(0,-3px,0)}}html.amb-anim:not(.amb-paused) .hub-tile:not(.hub-cal-compact){animation-name:v827TileFloatCrisp !important;animation-timing-function:ease-in-out !important}html.amb-anim:not(.amb-paused) .hub-tile.tile-pool .hub-ico{animation:v65IconBob 4.6s ease-in-out infinite}.hub-tile-arrow{white-space:nowrap;flex-shrink:0}.hub-cta-row .hub-cta-btn{padding:0 6px;font-size:12.5px;overflow:hidden;text-overflow:ellipsis}@media (max-width:390px){.hub-tile{padding:12px}.hub-cta-row{gap:5px}.hub-mic-btn{width:44px;min-width:44px;min-height:44px;font-size:19px}.hub-cta-row .hub-cta-btn{min-height:44px;font-size:12px}}.compact-filter{min-width:0}.compact-filter .seg-bar{min-width:0;flex:1 1 auto}.compact-filter .seg-bar button{padding:6px 6px;font-size:11.5px}.compact-filter > div:last-child{flex-shrink:0;min-width:0}.compact-filter .cat-select{max-width:114px;padding:6px 7px}.shop-hero > div:first-child{min-width:0;flex:1 1 auto}.chip-strip{-webkit-overflow-scrolling:touch}.hero-stat-box{min-width:0;overflow:hidden}.hero-stat-box strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.v67-scroll-viewport{overscroll-behavior:contain}.v84-task-top-acts{display:inline-flex;align-items:center;gap:5px;flex-shrink:0;min-width:0}.v84-tile-cam-btn{width:36px;height:34px;border-radius:11px;display:inline-flex;align-items:center;justify-content:center;font-size:16.5px;line-height:1;background:rgba(79,70,229,0.11);border:1.5px solid rgba(79,70,229,0.24);color:var(--indigo);box-shadow:0 2px 6px rgba(79,70,229,0.10);flex-shrink:0}.v84-tile-cam-btn:active{transform:scale(0.92)}html.dark .v84-tile-cam-btn{background:rgba(99,102,241,0.22);border-color:rgba(129,140,248,0.36);color:#c7d2fe}@media (max-width:390px){.v84-tile-cam-btn{width:34px;height:34px;font-size:15.5px;border-radius:10px}.v84-task-top-acts{gap:4px}.v84-task-top-acts .hub-tile-arrow{font-size:11px}}";
if (typeof document !== 'undefined') {
const root = document.documentElement;
if (!root.classList.contains('v83-boot-done') && !root.classList.contains('v83-boot-freeze')) {
root.classList.add('v83-boot-freeze');
const release = () => {
root.classList.remove('v83-boot-freeze');
root.classList.add('v83-boot-done');
};
setTimeout(() => {
if (typeof requestAnimationFrame === 'function') requestAnimationFrame(release);
else release();
}, 580);
}
}
function injectCriticalIOSCss() {
if (typeof document === 'undefined') return;
if (window.__PD_TURBO_BUNDLE__) return;
if (document.getElementById('v83-ios-core-css')) return;
const st = document.createElement('style');
st.id = 'v83-ios-core-css';
st.textContent = CRITICAL_IOS_CSS;
document.head.appendChild(st);
}
function formatPoolSnippetQuick(trip, sum, activeUser = 'ronen') {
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
const hStrip = t.closest('.v82-cat-strip, .v82-suggest-strip, .chip-strip, .vch-filter-row, .code-box, .no-scroll');
if (hStrip && Math.abs(dx) >= Math.abs(dy)) return;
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
let travelUiPromise = null;
export function ensureTravelUILoaded(app) {
if (app && app._v82TravelVersion === V83_VERSION) return Promise.resolve(true);
if (!travelUiPromise) {
travelUiPromise = import('./v82-travel-ui.js?v=8.4.1')
.then((mod) => {
if (app && mod && typeof mod.applyV82TravelUI === 'function') {
mod.applyV82TravelUI(app);
}
return true;
})
.catch((err) => {
travelUiPromise = null;
throw err;
});
}
return travelUiPromise;
}
let photoTasksPromise = null;
export function ensurePhotoTasksLoaded(app) {
if (app && app._v84PhotoTasksApplied) return Promise.resolve(true);
if (!photoTasksPromise) {
photoTasksPromise = import('./v84-photo-tasks.js?v=8.4.1')
.then((mod) => {
if (app && mod && typeof mod.applyV84PhotoTasks === 'function') {
mod.applyV84PhotoTasks(app);
}
return true;
})
.catch((err) => {
photoTasksPromise = null;
throw err;
});
}
return photoTasksPromise;
}
const TASK_IMGS_LS_KEY = 'ra_v84_task_imgs_v1';
let taskImgsCache = null;
function loadTaskImgsMap() {
if (taskImgsCache) return taskImgsCache;
try {
const raw = JSON.parse(localStorage.getItem(TASK_IMGS_LS_KEY) || '{}');
taskImgsCache = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
} catch {
taskImgsCache = {};
}
return taskImgsCache;
}
function saveTaskImgsMap() {
try { localStorage.setItem(TASK_IMGS_LS_KEY, JSON.stringify(loadTaskImgsMap())); } catch {}
}
function setTaskImageId(taskId, imgId) {
if (!taskId) return;
const m = loadTaskImgsMap();
const clean = String(imgId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
if (clean) m[taskId] = clean;
else delete m[taskId];
saveTaskImgsMap();
}
function getTaskImageId(taskId) {
if (!taskId) return '';
return loadTaskImgsMap()[taskId] || '';
}
function injectHubTasksCameraBtn(html) {
if (typeof html !== 'string' || html.includes('v84-quick-photo-task')) return html;
return html.replace(
/(<div class="hub-tile[^"]*tile-tasks[^"]*"[\s\S]*?<div class="hub-tile-top">[\s\S]*?<div class="hub-ico">[^<]*<\/div>)\s*(<span class="hub-tile-arrow">[\s\S]*?<\/span>)/,
'$1<div class="v84-task-top-acts"><button type="button" data-act="v84-quick-photo-task" class="v84-tile-cam-btn" aria-label="משימה עם תמונה" title="משימה עם תמונה">📷</button>$2</div>'
);
}
function patchHubTasksTileInDom() {
try {
const top = document.querySelector('#main-root .hub-tile.tile-tasks .hub-tile-top');
if (!top || top.querySelector('[data-act="v84-quick-photo-task"]')) return;
const arrow = top.querySelector('.hub-tile-arrow');
const wrap = document.createElement('div');
wrap.className = 'v84-task-top-acts';
const btn = document.createElement('button');
btn.type = 'button';
btn.dataset.act = 'v84-quick-photo-task';
btn.className = 'v84-tile-cam-btn';
btn.setAttribute('aria-label', 'משימה עם תמונה');
btn.title = 'משימה עם תמונה';
btn.textContent = '📷';
wrap.appendChild(btn);
if (arrow) {
arrow.replaceWith(wrap);
wrap.appendChild(arrow);
} else {
top.appendChild(wrap);
}
} catch {}
}
function ensureHiddenPhotoInput(app) {
if (typeof document === 'undefined') return null;
let inp = document.getElementById('v84-task-photo-input');
if (!inp) {
inp = document.createElement('input');
inp.type = 'file';
inp.accept = 'image/*';
inp.id = 'v84-task-photo-input';
inp.setAttribute('aria-hidden', 'true');
inp.tabIndex = -1;
inp.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;';
document.body.appendChild(inp);
inp.addEventListener('change', () => {
const file = inp.files && inp.files[0];
const ctx = inp.dataset.v84Ctx || 'quick';
inp.value = '';
if (!file) return;
ensurePhotoTasksLoaded(app).then(() => {
app._v84HandlePickedPhoto?.(file, ctx);
}).catch(() => {});
});
}
return inp;
}
function syncVisibleVersion() {
try {
window.PULSE_DUO_VERSION = V83_VERSION;
if (typeof document !== 'undefined' && document.title) {
if (/v\d+\.\d+\.\d+/.test(document.title)) {
document.title = document.title.replace(/v\d+\.\d+\.\d+/, `v${V83_VERSION}`);
} else {
document.title = `${document.title} v${V83_VERSION}`;
}
}
} catch {}
}
function getLiveVersionTag() {
return window.__PD_TURBO_BUNDLE__ ? `v${V83_VERSION} ⚡ Turbo` : `v${V83_VERSION}`;
}
function syncSettingsVersionText() {
try {
const root = document.getElementById('sheet-root');
if (!root) return;
const tag = getLiveVersionTag();
const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
let node;
while ((node = walker.nextNode())) {
if (node.nodeValue && /v(?:6|7|8)\.\d+(?:\.\d+)?\b/.test(node.nodeValue)) {
node.nodeValue = node.nodeValue.replace(/v(?:6|7|8)\.\d+(?:\.\d+)?(?:\s*⚡\s*Turbo)?\b/g, tag);
}
}
} catch {}
}
function injectPeekHandle() {
const panel = document.querySelector('#peek-root .peek-card');
if (!panel || panel.querySelector('.v82-peek-handle')) return;
const h = document.createElement('div');
h.className = 'v82-peek-handle';
h.setAttribute('aria-hidden', 'true');
panel.insertBefore(h, panel.firstChild);
}
function saveBootSnapshot(app) {
try {
if (!app || (app.tab !== 'hub' && (app.tab !== 'travel' || app.travelView !== 'hub'))) return;
const main = document.getElementById('main-root');
if (!main || !main.innerHTML || main.innerHTML.length > 42000) return;
localStorage.setItem(BOOT_SNAP_KEY, JSON.stringify({
tab: app.tab,
user: app.user || 'ronen',
ts: Date.now(),
html: main.innerHTML
}));
} catch {}
}
function patchHomeTravelTileInPlace(app) {
try {
const actTrip = app.activeTrip;
if (!actTrip || actTrip.cashMode !== 'shared_pool') return;
const sub = document.querySelector('#main-root .tile-travel .hub-sub, #main-root [data-peek="travel"] .hub-sub');
if (!sub || !sub.textContent || !sub.textContent.includes('💵 בקופה ')) return;
const tSum = TravelFinanceEngine.computeTripSummary(actTrip, app.tripExpensesList, app.fxCache);
const snip = formatPoolSnippetQuick(actTrip, tSum, app.user);
const oldTxt = `💵 בקופה ${formatForeign(tSum.pool.remainingCents, actTrip.currency)}`;
const newTxt = tSum.pool.remainingCents > 0
? `💵 ${formatForeign(tSum.pool.remainingCents, actTrip.currency)} (${snip})`
: `💵 מזומן ${formatForeign(0, actTrip.currency)}`;
if (sub.textContent.includes(oldTxt)) {
sub.textContent = sub.textContent.replace(oldTxt, newTxt);
}
} catch {}
}
export function applyV83BootGuard(app) {
if (!app || app._v83BootGuardApplied) return;
app._v83BootGuardApplied = true;
injectCriticalIOSCss();
installIOSPopupHardening(app);
syncVisibleVersion();
try {
const prevSeen = localStorage.getItem('ra_v82_seen_ver') || '';
if (prevSeen !== V83_VERSION) {
localStorage.setItem('ra_v82_seen_ver', V83_VERSION);
setTimeout(() => {
app.toast?.(`✨ עודכן לגרסה v${V83_VERSION} (טעינה מהירה ⚡)`, 'emerald');
}, 950);
}
} catch {}
const Proto = Object.getPrototypeOf(app);
const origBuildHubView = Proto.buildHubView;
if (typeof origBuildHubView === 'function' && !origBuildHubView._v822Wrapped) {
const wrappedHub = function (...args) {
let html = origBuildHubView.apply(this, args);
const actTrip = this.activeTrip;
if (actTrip && actTrip.cashMode === 'shared_pool' && typeof html === 'string' && html.includes('💵 בקופה ')) {
const tSum = TravelFinanceEngine.computeTripSummary(actTrip, this.tripExpensesList, this.fxCache);
const snip = formatPoolSnippetQuick(actTrip, tSum, this.user);
const oldTxt = `💵 בקופה ${formatForeign(tSum.pool.remainingCents, actTrip.currency)}`;
const newTxt = tSum.pool.remainingCents > 0
? `💵 ${formatForeign(tSum.pool.remainingCents, actTrip.currency)} (${snip})`
: `💵 מזומן ${formatForeign(0, actTrip.currency)}`;
html = html.replace(oldTxt, newTxt);
}
html = injectHubTasksCameraBtn(html);
return html;
};
wrappedHub._v822Wrapped = true;
Proto.buildHubView = wrappedHub;
}
const origRenderMain = Proto.renderMain;
if (typeof origRenderMain === 'function' && !origRenderMain._v827ScrollReset) {
let prevTab = app.tab;
let prevTravelView = app.travelView;
let snapTimer = null;
const wrappedRenderMain = function (...args) {
const tabChanged = this.tab !== prevTab;
const travelSubChanged = this.tab === 'travel' && this.travelView !== prevTravelView;
prevTab = this.tab;
prevTravelView = this.travelView;
if (this.tab === 'travel' && this._v82TravelVersion !== V83_VERSION) {
ensureTravelUILoaded(this).then(() => {
if (this.tab === 'travel') this.renderMainPreservingFocus?.();
}).catch(() => {});
}
if ((this.tab === 'home' || (this.tab === 'travel' && this.travelView === 'tasks')) && !this._v84PhotoTasksApplied) {
ensurePhotoTasksLoaded(this).catch(() => {});
}
const out = origRenderMain.apply(this, args);
this._v83RenderedOnce = true;
if ((tabChanged || travelSubChanged) && !document.body.classList.contains('modal-open') && window.scrollY > 0) {
try { window.scrollTo(0, 0); } catch {}
}
if (snapTimer) clearTimeout(snapTimer);
snapTimer = setTimeout(() => saveBootSnapshot(this), 380);
return out;
};
wrappedRenderMain._v827ScrollReset = true;
Proto.renderMain = wrappedRenderMain;
}
const TRAVEL_SHEETS = new Set(['trip-expense', 'edit-trip-expense', 'trip-deposit', 'trip-reconcile', 'trip-create', 'trip-closeout', 'trip-finish', 'trip-checklist']);
const origRenderSheet = Proto.renderSheet;
if (typeof origRenderSheet === 'function' && !origRenderSheet._v83GuardWrapped) {
const wrappedRenderSheet = function (...args) {
if ((this.sheet === 'quick-add' || this.sheet === 'edit-task') && !this._v84PhotoTasksApplied) {
ensurePhotoTasksLoaded(this).catch(() => {});
}
if (this._v82TravelVersion === V83_VERSION) return origRenderSheet.apply(this, args);
if (this.sheet && TRAVEL_SHEETS.has(this.sheet)) {
ensureTravelUILoaded(this).then(() => {
if (this.sheet && TRAVEL_SHEETS.has(this.sheet)) this.renderSheet();
}).catch(() => origRenderSheet.apply(this, args));
return;
}
const out = origRenderSheet.apply(this, args);
if (this.sheet) {
this._v82SyncViewport?.();
setTimeout(() => this._v82SyncViewport?.(), 140);
if (this.sheet === 'tools' || this.sheet === 'settings') syncSettingsVersionText();
if (this.sheet === 'quick-add' || this.sheet === 'edit-task') ensurePhotoTasksLoaded(this).catch(() => {});
} else {
this._v82KbdHoldUntil = 0;
this._v82InputSwapUntil = 0;
this._v82RecoverViewport?.();
}
return out;
};
wrappedRenderSheet._v83GuardWrapped = true;
Proto.renderSheet = wrappedRenderSheet;
}
const origOpenPeek = Proto.openPeek;
if (typeof origOpenPeek === 'function' && !origOpenPeek._v83GuardWrapped) {
const wrappedOpenPeek = function (key, opts = {}) {
if (this._v82TravelVersion === V83_VERSION) return origOpenPeek.call(this, key, opts);
const isTravelPeek = ['travel', 'travel-expenses', 'travel-balance', 'travel-pool', 'travel-tasks'].includes(key);
if (isTravelPeek) {
ensureTravelUILoaded(this).then(() => this.openPeek(key, opts)).catch(() => origOpenPeek.call(this, key, opts));
return;
}
const out = origOpenPeek.call(this, key, opts);
injectPeekHandle();
this._v82SyncViewport?.();
return out;
};
wrappedOpenPeek._v83GuardWrapped = true;
Proto.openPeek = wrappedOpenPeek;
}
for (const methodName of ['openTripExpenseSheet', 'openTripFinish', 'exportTripCSV', 'saveVoiceTripExpenses']) {
const origFn = Proto[methodName];
if (typeof origFn === 'function' && !origFn._v83LazyStub) {
const stub = function (...args) {
if (this._v82TravelVersion === V83_VERSION) return origFn.apply(this, args);
return ensureTravelUILoaded(this).then(() => {
const upgraded = Proto[methodName];
return typeof upgraded === 'function' && upgraded !== stub
? upgraded.apply(this, args)
: origFn.apply(this, args);
}).catch(() => origFn.apply(this, args));
};
stub._v83LazyStub = true;
Proto[methodName] = stub;
}
}
app.runV82TravelAudit = () => ensureTravelUILoaded(app).then(() => app.runV82TravelAudit());
app._v84GetTaskImageId = getTaskImageId;
app._v84ClearTaskImageId = (tid) => setTaskImageId(tid, '');
app._v84TriggerFilePicker = (ctx = 'quick') => {
const inp = ensureHiddenPhotoInput(app);
if (!inp) return;
inp.dataset.v84Ctx = ctx;
inp.click();
};
if (!window.__v84QuickPhotoClickBound) {
window.__v84QuickPhotoClickBound = true;
document.addEventListener('touchstart', (e) => {
if (e.target?.closest?.('[data-act="v84-quick-photo-task"]')) {
e.stopPropagation();
}
}, { capture: true, passive: true });
document.addEventListener('click', (e) => {
const btn = e.target?.closest?.('[data-act="v84-quick-photo-task"]');
if (!btn) return;
e.preventDefault();
e.stopImmediatePropagation();
app._v84TriggerFilePicker('quick');
}, true);
}
const reattachAllTaskImages = (targetApp) => {
const m = loadTaskImgsMap();
if (!targetApp.tasksMap) return;
for (const [tid, t] of Object.entries(targetApp.tasksMap)) {
if (!t) continue;
if (t.imageId) {
if (m[tid] !== t.imageId) setTaskImageId(tid, t.imageId);
} else if (m[tid]) {
t.imageId = m[tid];
}
}
};
reattachAllTaskImages(app);
const origHydrateV84 = Proto.hydrateFromCloudRoot;
if (typeof origHydrateV84 === 'function' && !origHydrateV84._v84ImgWrapped) {
const wrappedHydrate = function (data, ...rest) {
let sawPhotoTask = false;
if (data && data.tasks && typeof data.tasks === 'object') {
const m = loadTaskImgsMap();
let changed = false;
const liveIds = new Set(Object.keys(data.tasks));
for (const oldTid of Object.keys(m)) {
if (!liveIds.has(oldTid)) { delete m[oldTid]; changed = true; }
}
for (const [tid, raw] of Object.entries(data.tasks)) {
if (raw && typeof raw.imageId === 'string' && raw.imageId.trim()) {
const clean = raw.imageId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
if (clean) {
sawPhotoTask = true;
if (m[tid] !== clean) { m[tid] = clean; changed = true; }
}
} else if (m[tid]) {
delete m[tid]; changed = true;
}
}
if (changed) saveTaskImgsMap();
}
const out = origHydrateV84.call(this, data, ...rest);
reattachAllTaskImages(this);
if (sawPhotoTask && !this._v84PhotoTasksApplied && (this.tab === 'home' || this.tab === 'travel')) {
ensurePhotoTasksLoaded(this).catch(() => {});
}
return out;
};
wrappedHydrate._v84ImgWrapped = true;
Proto.hydrateFromCloudRoot = wrappedHydrate;
}
const origDeltaV84 = Proto.applyCloudStreamDelta;
if (typeof origDeltaV84 === 'function' && !origDeltaV84._v84ImgWrapped) {
const wrappedDelta = function (p, data, isPatch) {
let sawPhotoUpdate = false;
if (typeof p === 'string' && (p === '/' || p.startsWith('/tasks'))) {
const m = loadTaskImgsMap();
let changed = false;
const syncTasksObj = (obj, fullReplace) => {
if (!obj || typeof obj !== 'object') return;
if (fullReplace) {
const live = new Set(Object.keys(obj));
for (const k of Object.keys(m)) { if (!live.has(k)) { delete m[k]; changed = true; } }
}
for (const [tid, raw] of Object.entries(obj)) {
if (raw && typeof raw.imageId === 'string' && raw.imageId.trim()) {
const clean = raw.imageId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
if (clean) {
sawPhotoUpdate = true;
if (m[tid] !== clean) { m[tid] = clean; changed = true; }
}
} else if (raw === null || (raw && Object.prototype.hasOwnProperty.call(raw, 'imageId') && !raw.imageId) || fullReplace) {
if (m[tid]) { delete m[tid]; changed = true; }
}
}
};
if (p === '/' && data && data.tasks) {
syncTasksObj(data.tasks, !isPatch);
} else if (p === '/tasks') {
if (data === null) {
for (const k of Object.keys(m)) { delete m[k]; changed = true; }
} else {
syncTasksObj(data, !isPatch);
}
} else if (p.startsWith('/tasks/')) {
const parts = p.split('/').filter(Boolean);
const tid = parts[1];
if (tid && parts.length === 2) {
if (data === null) { if (m[tid]) { delete m[tid]; changed = true; } }
else if (data && typeof data === 'object') {
if (data.imageId) {
const clean = String(data.imageId).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
if (clean) {
sawPhotoUpdate = true;
if (m[tid] !== clean) { m[tid] = clean; changed = true; }
}
} else if (Object.prototype.hasOwnProperty.call(data, 'imageId') && !data.imageId && m[tid]) {
delete m[tid]; changed = true;
}
}
}
}
if (changed) saveTaskImgsMap();
}
const out = origDeltaV84.call(this, p, data, isPatch);
if (typeof p === 'string' && (p === '/' || p.startsWith('/tasks'))) {
reattachAllTaskImages(this);
if (sawPhotoUpdate && !this._v84PhotoTasksApplied && (this.tab === 'home' || this.tab === 'travel')) {
ensurePhotoTasksLoaded(this).catch(() => {});
}
}
return out;
};
wrappedDelta._v84ImgWrapped = true;
Proto.applyCloudStreamDelta = wrappedDelta;
}
const origSaveTaskV84 = Proto.saveTask;
if (typeof origSaveTaskV84 === 'function' && !origSaveTaskV84._v84ImgWrapped) {
const wrappedSaveTask = function (task, ...rest) {
const tid = task?.id;
const prevImgId = tid ? (this.tasksMap?.[tid]?.imageId || getTaskImageId(tid) || '') : '';
let imgId = task?.imageId || '';
let explicitImgOp = false;
if (this._v84PendingEditImageOp && this._v84PendingEditImageOp.taskId === tid) {
imgId = this._v84PendingEditImageOp.imageId || '';
this._v84PendingEditImageOp = null;
explicitImgOp = true;
} else if (this._v84PendingTaskImageId) {
imgId = this._v84PendingTaskImageId;
this._v84PendingTaskImageId = '';
explicitImgOp = true;
} else if (!imgId && prevImgId) {
imgId = prevImgId;
}
if (tid && (imgId || prevImgId)) {
setTaskImageId(tid, imgId);
}
const out = origSaveTaskV84.call(this, task, ...rest);
const saved = tid ? this.tasksMap?.[tid] : null;
if (saved && (imgId || prevImgId || explicitImgOp)) {
saved.imageId = imgId || '';
setTaskImageId(saved.id, saved.imageId);
saved.updatedAt = new Date().toISOString();
this.cloud?.atomicWrite?.('tasks', saved.id, saved);
this.saveLocalImmediate?.(true);
}
return out;
};
wrappedSaveTask._v84ImgWrapped = true;
Proto.saveTask = wrappedSaveTask;
}
for (const mName of ['toggleTask', 'snoozeTask', 'pinTask']) {
const origM = Proto[mName];
if (typeof origM === 'function' && !origM._v84ImgWrapped) {
const wrappedM = function (id, ...rest) {
const prevImg = this.tasksMap?.[id]?.imageId || getTaskImageId(id) || '';
const out = origM.call(this, id, ...rest);
if (prevImg && this.tasksMap?.[id] && !this.tasksMap[id].imageId) {
this.tasksMap[id].imageId = prevImg;
this.cloud?.atomicWrite?.('tasks', id, this.tasksMap[id]);
}
return out;
};
wrappedM._v84ImgWrapped = true;
Proto[mName] = wrappedM;
}
}
const origDeleteTaskV84 = Proto.deleteTask;
if (typeof origDeleteTaskV84 === 'function' && !origDeleteTaskV84._v84ImgWrapped) {
const wrappedDelTask = function (id, ...rest) {
const imgId = this.tasksMap?.[id]?.imageId || getTaskImageId(id) || '';
const out = origDeleteTaskV84.call(this, id, ...rest);
if (imgId) {
ensurePhotoTasksLoaded(this).then(() => {
this._v84ScheduleTaskMediaDelete?.(id, imgId);
}).catch(() => {
setTimeout(() => { if (!this.tasksMap?.[id]) setTaskImageId(id, ''); }, 7600);
});
}
return out;
};
wrappedDelTask._v84ImgWrapped = true;
Proto.deleteTask = wrappedDelTask;
}
const wrapToolsVersion = () => {
const origTools = Proto.buildToolsSheet;
if (typeof origTools === 'function' && !origTools._v84VerWrapped) {
const wrappedTools = function (...args) {
let html = origTools.apply(this, args);
if (typeof html === 'string') {
html = html.replace(/Pulse Duo v(?:6|7|8)\.\d+(?:\.\d+)?/g, `Pulse Duo ${getLiveVersionTag()}`);
}
return html;
};
wrappedTools._v84VerWrapped = true;
Proto.buildToolsSheet = wrappedTools;
}
};
wrapToolsVersion();
const origEnsSheetsGuard = Proto.ensureSheetsLoaded;
if (typeof origEnsSheetsGuard === 'function' && !origEnsSheetsGuard._v84VerWrapped) {
const wrappedEns = function (...args) {
return origEnsSheetsGuard.apply(this, args).then((r) => { wrapToolsVersion(); return r; });
};
wrappedEns._v84VerWrapped = true;
Proto.ensureSheetsLoaded = wrappedEns;
}
if (app.tab === 'travel') {
ensureTravelUILoaded(app);
} else {
patchHubTasksTileInDom();
patchHomeTravelTileInPlace(app);
const hasLiveTrip = Boolean(app.activeTrip || (Array.isArray(app.tripsList) && app.tripsList.some(t => t && t.status !== 'archived')));
if (hasLiveTrip) {
const prefetch = () => { ensureTravelUILoaded(app).catch(() => {}); };
setTimeout(() => {
if (typeof requestIdleCallback === 'function') requestIdleCallback(prefetch, { timeout: 3000 });
else prefetch();
}, 4500);
}
const hasPhotoTasks = Object.keys(loadTaskImgsMap()).length > 0;
if (hasPhotoTasks && !app._v84PhotoTasksApplied) {
setTimeout(() => { ensurePhotoTasksLoaded(app).catch(() => {}); }, 3200);
}
}
}
if (typeof navigator !== 'undefined' && navigator.serviceWorker && !window.__v83SwPromoteBound) {
window.__v83SwPromoteBound = true;
const promoteWaitingSw = () => {
try {
navigator.serviceWorker.getRegistration?.().then((reg) => {
if (reg && reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
}).catch(() => {});
} catch {}
};
document.addEventListener('visibilitychange', () => {
if (document.visibilityState === 'hidden') promoteWaitingSw();
}, { passive: true });
window.addEventListener('pagehide', promoteWaitingSw, { passive: true });
}
if (typeof window !== 'undefined') {
let tries = 0;
const boot = () => {
if (window.app) {
applyV83BootGuard(window.app);
return;
}
if (++tries < 120) {
if (tries < 6 && typeof requestAnimationFrame === 'function') requestAnimationFrame(boot);
else setTimeout(boot, 30);
}
};
boot();
}
