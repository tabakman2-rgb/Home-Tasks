import { esc, formatShortHebDate, uid } from './constants.js';
const MEDIA_CACHE_NAME = 'pulse-duo-media-v1';
const PENDING_MEDIA_LS_KEY = 'ra_v68_pending_media';
const MEDIA_LRU_MAX = 20;
const PHOTO_MAX_DIM = 1200;
const PHOTO_QUALITY = 0.78;
const PHOTO_SECOND_PASS_KB = 240;
const ramImageLru = new Map();
const inFlightLoads = new Map();
const pendingDeletes = new Map();
let isFlushingPending = false;
function mediaCacheUrl(imgId) {
return `https://pulse-duo.local/media/${encodeURIComponent(imgId)}`;
}
function lruGet(imgId) {
if (!ramImageLru.has(imgId)) return '';
const entry = ramImageLru.get(imgId);
ramImageLru.delete(imgId);
ramImageLru.set(imgId, entry);
return entry.url;
}
function lruSet(imgId, url, isObjectUrl = false) {
if (ramImageLru.has(imgId)) {
const prev = ramImageLru.get(imgId);
if (prev.isObjectUrl && prev.url !== url) {
try { URL.revokeObjectURL(prev.url); } catch {}
}
ramImageLru.delete(imgId);
}
ramImageLru.set(imgId, { url, isObjectUrl });
while (ramImageLru.size > MEDIA_LRU_MAX) {
const oldestKey = ramImageLru.keys().next().value;
const oldest = ramImageLru.get(oldestKey);
ramImageLru.delete(oldestKey);
if (oldest && oldest.isObjectUrl) {
try { URL.revokeObjectURL(oldest.url); } catch {}
}
}
return url;
}
function dataUrlToBlobUrl(dataUrl) {
try {
const comma = dataUrl.indexOf(',');
if (comma < 0) return { url: dataUrl, isObj: false };
const meta = dataUrl.slice(0, comma);
const mime = (meta.match(/data:([^;]+)/i) || [])[1] || 'image/jpeg';
const bin = atob(dataUrl.slice(comma + 1));
const arr = new Uint8Array(bin.length);
for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
const blob = new Blob([arr], { type: mime });
return { url: URL.createObjectURL(blob), isObj: true };
} catch {
return { url: dataUrl, isObj: false };
}
}
function loadPendingMediaIds() {
try {
const raw = JSON.parse(localStorage.getItem(PENDING_MEDIA_LS_KEY) || '[]');
if (Array.isArray(raw)) return raw.filter(x => typeof x === 'string' && x.trim());
} catch {}
return [];
}
function enqueuePendingMedia(imgId) {
if (!imgId) return;
try {
const set = new Set(loadPendingMediaIds());
set.add(imgId);
localStorage.setItem(PENDING_MEDIA_LS_KEY, JSON.stringify(Array.from(set)));
} catch {}
}
function removePendingMedia(imgId) {
if (!imgId) return;
try {
const next = loadPendingMediaIds().filter(x => x !== imgId);
localStorage.setItem(PENDING_MEDIA_LS_KEY, JSON.stringify(next));
} catch {}
}
function drawCompressedJpeg(source, w, h, maxDim, quality) {
const scale = Math.min(1, maxDim / Math.max(w, h, 1));
const tw = Math.max(1, Math.round(w * scale));
const th = Math.max(1, Math.round(h * scale));
const canvas = document.createElement('canvas');
canvas.width = tw;
canvas.height = th;
const ctx = canvas.getContext('2d', { alpha: false });
if (!ctx) {
canvas.width = 0;
canvas.height = 0;
throw new Error('canvas_ctx_unavailable');
}
ctx.fillStyle = '#ffffff';
ctx.fillRect(0, 0, tw, th);
ctx.drawImage(source, 0, 0, tw, th);
const dataUrl = canvas.toDataURL('image/jpeg', quality);
canvas.width = 0;
canvas.height = 0;
const approxKB = Math.max(1, Math.round((dataUrl.length * 0.75) / 1024));
return { dataUrl, approxKB, width: tw, height: th };
}
async function compressTaskPhotoFile(file) {
let bitmap = null;
let imgEl = null;
let tempObjUrl = '';
let w = 0, h = 0;
try {
if (typeof createImageBitmap === 'function') {
try {
bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
w = bitmap.width;
h = bitmap.height;
} catch {
bitmap = null;
}
}
if (!bitmap) {
tempObjUrl = URL.createObjectURL(file);
imgEl = await new Promise((resolve, reject) => {
const im = new Image();
im.onload = () => resolve(im);
im.onerror = () => reject(new Error('image_load_failed'));
im.src = tempObjUrl;
});
w = imgEl.naturalWidth || imgEl.width || 1;
h = imgEl.naturalHeight || imgEl.height || 1;
}
const src = bitmap || imgEl;
let out = drawCompressedJpeg(src, w, h, PHOTO_MAX_DIM, PHOTO_QUALITY);
if (out.approxKB > PHOTO_SECOND_PASS_KB) {
const pass2 = drawCompressedJpeg(src, w, h, PHOTO_MAX_DIM, 0.64);
if (pass2.approxKB < out.approxKB) out = pass2;
if (out.approxKB > 340) {
const pass3 = drawCompressedJpeg(src, w, h, 960, 0.62);
if (pass3.approxKB < out.approxKB) out = pass3;
}
}
return out;
} finally {
if (bitmap && typeof bitmap.close === 'function') {
try { bitmap.close(); } catch {}
}
if (tempObjUrl) {
try { URL.revokeObjectURL(tempObjUrl); } catch {}
}
}
}
async function saveMediaToCache(imgId, dataUrl) {
const { url, isObj } = dataUrlToBlobUrl(dataUrl);
lruSet(imgId, url, isObj);
if (typeof caches !== 'undefined') {
try {
const mc = await caches.open(MEDIA_CACHE_NAME);
await mc.put(mediaCacheUrl(imgId), new Response(dataUrl, {
headers: { 'Content-Type': 'text/plain; charset=utf-8' }
}));
} catch {}
}
return url;
}
async function uploadMediaToCloud(app, imgId, dataUrl) {
const mBase = app?.cloud?.base ? `${app.cloud.base}_media` : '';
if (!mBase || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
enqueuePendingMedia(imgId);
return false;
}
try {
const ctrl = new AbortController();
const timer = setTimeout(() => ctrl.abort(), 14000);
const res = await fetch(`${mBase}/${encodeURIComponent(imgId)}.json`, {
method: 'PUT',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify({ dataUrl, updatedAt: new Date().toISOString() }),
signal: ctrl.signal
});
clearTimeout(timer);
if (res && res.ok) {
removePendingMedia(imgId);
return true;
}
} catch {}
enqueuePendingMedia(imgId);
return false;
}
async function flushPendingTaskMedia(app) {
if (isFlushingPending || !app?.cloud?.base) return;
if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
const ids = loadPendingMediaIds().filter(id => id.startsWith('tskimg'));
if (!ids.length || typeof caches === 'undefined') return;
isFlushingPending = true;
try {
const mc = await caches.open(MEDIA_CACHE_NAME);
for (const imgId of ids) {
if (typeof navigator !== 'undefined' && navigator.onLine === false) break;
const hit = await mc.match(mediaCacheUrl(imgId));
if (!hit) {
removePendingMedia(imgId);
continue;
}
const dataUrl = await hit.text();
if (!dataUrl || !dataUrl.startsWith('data:image/')) {
removePendingMedia(imgId);
continue;
}
const ok = await uploadMediaToCloud(app, imgId, dataUrl);
if (!ok) break;
}
} catch {} finally {
isFlushingPending = false;
}
}
async function deleteMediaFromCloudAndCache(app, imgId) {
if (!imgId) return;
removePendingMedia(imgId);
if (ramImageLru.has(imgId)) {
const prev = ramImageLru.get(imgId);
ramImageLru.delete(imgId);
if (prev?.isObjectUrl) try { URL.revokeObjectURL(prev.url); } catch {}
}
if (typeof caches !== 'undefined') {
try {
const mc = await caches.open(MEDIA_CACHE_NAME);
await mc.delete(mediaCacheUrl(imgId));
} catch {}
}
const mBase = app?.cloud?.base ? `${app.cloud.base}_media` : '';
if (mBase) {
try {
await fetch(`${mBase}/${encodeURIComponent(imgId)}.json`, { method: 'DELETE' });
} catch {}
}
}
async function loadTaskMediaUrl(app, imgId, { cacheOnly = false } = {}) {
if (!imgId) return '';
const cachedMem = lruGet(imgId);
if (cachedMem) return cachedMem;
if (inFlightLoads.has(imgId)) return inFlightLoads.get(imgId);
const task = (async () => {
if (typeof caches !== 'undefined') {
try {
const mc = await caches.open(MEDIA_CACHE_NAME);
const hit = await mc.match(mediaCacheUrl(imgId));
if (hit) {
const dataUrl = await hit.text();
if (dataUrl && dataUrl.startsWith('data:image/')) {
const { url, isObj } = dataUrlToBlobUrl(dataUrl);
return lruSet(imgId, url, isObj);
}
}
} catch {}
}
if (cacheOnly) return '';
const mBase = app?.cloud?.base ? `${app.cloud.base}_media` : '';
if (!mBase) return '';
try {
const ctrl = new AbortController();
const timer = setTimeout(() => ctrl.abort(), 12000);
const res = await fetch(`${mBase}/${encodeURIComponent(imgId)}.json`, { signal: ctrl.signal });
clearTimeout(timer);
if (!res || !res.ok) return '';
const payload = await res.json();
const dataUrl = typeof payload === 'string' ? payload : (payload?.dataUrl || '');
if (dataUrl && dataUrl.startsWith('data:image/')) {
return await saveMediaToCache(imgId, dataUrl);
}
} catch {}
return '';
})().finally(() => {
inFlightLoads.delete(imgId);
});
if (!cacheOnly) inFlightLoads.set(imgId, task);
return task;
}
export function applyV84PhotoTasks(app) {
if (!app || app._v84PhotoTasksApplied) return;
app._v84PhotoTasksApplied = true;
const Proto = Object.getPrototypeOf(app);
app._v84QuickPhoto = null;
app._v84EditPhoto = null;
const revokeDraftPreview = (draft) => {
if (draft?.tempObjUrl) {
try { URL.revokeObjectURL(draft.tempObjUrl); } catch {}
}
};
if (!window.__v84PendingMediaFlushBound) {
window.__v84PendingMediaFlushBound = true;
window.addEventListener('online', () => { flushPendingTaskMedia(app); }, { passive: true });
document.addEventListener('visibilitychange', () => {
if (document.visibilityState === 'visible') flushPendingTaskMedia(app);
}, { passive: true });
}
setTimeout(() => { flushPendingTaskMedia(app); }, 900);
app._v84ScheduleTaskMediaDelete = (taskId, imgId) => {
if (!imgId) return;
if (pendingDeletes.has(imgId)) clearTimeout(pendingDeletes.get(imgId));
const t = setTimeout(() => {
pendingDeletes.delete(imgId);
const taskRestored = Boolean(taskId && app.tasksMap?.[taskId]);
if (!taskRestored && taskId) {
app._v84ClearTaskImageId?.(taskId);
}
const stillReferenced = Object.values(app.tasksMap || {}).some(tk => tk && tk.imageId === imgId);
if (!stillReferenced) {
deleteMediaFromCloudAndCache(app, imgId);
}
}, 7600);
pendingDeletes.set(imgId, t);
};
const refreshDomForLoadedImage = (imgId, resolvedUrl) => {
if (!imgId || !resolvedUrl) return;
const main = document.getElementById('main-root');
if (!main) return;
const safeId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(imgId) : imgId.replace(/"/g, '\\"');
main.querySelectorAll(`.v84-task-thumb-btn[data-img="${safeId}"]`).forEach((btn) => {
btn.innerHTML = `<img src="${resolvedUrl}" alt="תמונה" />`;
});
main.querySelectorAll(`.v84-drawer-photo-wrap[data-img="${safeId}"] .v84-drawer-photo-slot`).forEach((slot) => {
slot.innerHTML = `<img src="${resolvedUrl}" alt="תמונת משימה" class="v84-drawer-photo-img" />`;
});
};
let lightboxEl = null;
let lbStartY = 0, lbCurDy = 0, lbDragging = false;
const closePhotoLightbox = () => {
if (lightboxEl) {
lightboxEl.remove();
lightboxEl = null;
}
if (typeof app.syncBodyScrollLock === 'function') {
app.syncBodyScrollLock();
} else if (!app.sheet && !app.peekActive) {
document.body.classList.remove('modal-open');
}
};
const openPhotoLightbox = async (taskId, imgIdOverride = '') => {
const task = taskId ? (app.tasksMap?.[taskId] || null) : null;
const imgId = imgIdOverride || task?.imageId || '';
let directUrl = '';
if (!imgId && app._v84QuickPhoto?.previewUrl) {
directUrl = app._v84QuickPhoto.previewUrl;
} else if (imgId && app._v84EditPhoto && app._v84EditPhoto.imageId === imgId && app._v84EditPhoto.previewUrl) {
directUrl = app._v84EditPhoto.previewUrl;
} else if (imgId && app._v84QuickPhoto && app._v84QuickPhoto.imageId === imgId && app._v84QuickPhoto.previewUrl) {
directUrl = app._v84QuickPhoto.previewUrl;
}
if (!imgId && !directUrl) return;
closePhotoLightbox();
const title = task ? task.title : 'תמונה מצורפת';
const sub = task?.dueDate ? `📅 ${formatShortHebDate(task.dueDate)}${task.dueTime ? ' • ' + task.dueTime : ''}` : 'גע בתמונה להגדלה • החלק מטה לסגירה';
const showEditBtn = Boolean(task && app.sheet !== 'edit-task' && app.sheet !== 'quick-add');
const bd = document.createElement('div');
bd.id = 'v84-photo-lightbox';
bd.className = 'v84-lightbox-bd';
bd.innerHTML = `
<div class="v84-lightbox-card" role="dialog" aria-modal="true" aria-label="תמונת משימה">
<div class="v84-lightbox-handle" aria-hidden="true"></div>
<div class="v84-lightbox-head">
<div style="min-width:0;flex:1">
<div class="truncate" style="font-size:14.5px;font-weight:900;color:var(--text-1)">🖼️ ${esc(title)}</div>
<div style="font-size:11px;color:var(--text-2);font-weight:700">${esc(sub)}</div>
</div>
<button type="button" data-v84-lb-close="1" class="close-btn" style="width:30px;height:30px;font-size:13px;flex-shrink:0" aria-label="סגור">✕</button>
</div>
<div class="v84-lightbox-stage" id="v84-lb-stage">
<div id="v84-lb-loader" style="color:#cbd5e1;font-size:13px;font-weight:800;padding:30px">⏳ טוען תמונה...</div>
</div>
<div class="v84-lightbox-foot">
${showEditBtn ? `<button type="button" data-v84-lb-edit="${esc(task.id)}" class="btn-soft" style="flex:1;padding:10px;font-size:12.5px">✏️ ערוך משימה</button>` : ''}
<button type="button" data-v84-lb-zoom="1" class="btn-soft" style="flex:1;padding:10px;font-size:12.5px">🔍 זום</button>
<button type="button" data-v84-lb-close="1" class="btn-primary" style="flex:1;padding:10px;font-size:12.5px">סגור</button>
</div>
</div>
`;
document.body.appendChild(bd);
document.body.classList.add('modal-open');
lightboxEl = bd;
const card = bd.querySelector('.v84-lightbox-card');
bd.addEventListener('click', (ev) => {
if (ev.target === bd || ev.target.closest('[data-v84-lb-close]')) {
closePhotoLightbox();
return;
}
const zoomBtn = ev.target.closest('[data-v84-lb-zoom]');
const img = bd.querySelector('.v84-lightbox-img');
if (zoomBtn || ev.target === img) {
if (img) img.classList.toggle('is-zoomed');
return;
}
const editBtn = ev.target.closest('[data-v84-lb-edit]');
if (editBtn) {
const tid = editBtn.getAttribute('data-v84-lb-edit');
closePhotoLightbox();
const cur = app.tasksMap?.[tid];
if (cur) {
app.editingTask = JSON.parse(JSON.stringify(cur));
app.sheet = 'edit-task';
app.renderSheet();
}
}
});
card.addEventListener('touchstart', (ev) => {
if (ev.touches.length !== 1) return;
const img = card.querySelector('.v84-lightbox-img');
if (img && img.classList.contains('is-zoomed')) return;
lbStartY = ev.touches[0].clientY;
lbCurDy = 0;
lbDragging = false;
}, { passive: true });
card.addEventListener('touchmove', (ev) => {
if (ev.touches.length !== 1) return;
const img = card.querySelector('.v84-lightbox-img');
if (img && img.classList.contains('is-zoomed')) return;
const dy = ev.touches[0].clientY - lbStartY;
if (dy > 10) {
lbDragging = true;
lbCurDy = dy;
card.style.transition = 'none';
card.style.transform = `translate3d(0, ${Math.round(dy)}px, 0)`;
if (ev.cancelable) ev.preventDefault();
}
}, { passive: false });
card.addEventListener('touchend', () => {
if (!lbDragging) return;
lbDragging = false;
card.style.transition = 'transform 0.2s ease';
if (lbCurDy > 82) {
card.style.transform = 'translate3d(0, 100%, 0)';
setTimeout(closePhotoLightbox, 160);
} else {
card.style.transform = '';
}
}, { passive: true });
const resolvedUrl = directUrl || await loadTaskMediaUrl(app, imgId, { cacheOnly: false });
if (!lightboxEl || lightboxEl !== bd) return;
const stage = bd.querySelector('#v84-lb-stage');
if (!stage) return;
if (resolvedUrl) {
stage.innerHTML = `<img src="${resolvedUrl}" alt="${esc(title)}" class="v84-lightbox-img" />`;
if (imgId && !directUrl) refreshDomForLoadedImage(imgId, resolvedUrl);
} else {
stage.innerHTML = `<div style="color:#fda4af;font-size:13px;font-weight:800;padding:28px;text-align:center">⚠️ לא ניתן לטעון את התמונה כרגע (בדוק חיבור אינטרנט)</div>`;
}
};
app.openTaskPhotoLightbox = openPhotoLightbox;
app._v84HandlePickedPhoto = async (file, context = 'quick') => {
if (!file) return;
const tempObjUrl = URL.createObjectURL(file);
const imgId = uid('tskimg');
if (context === 'edit' && app.editingTask) {
revokeDraftPreview(app._v84EditPhoto);
app._v84EditPhoto = {
taskId: app.editingTask.id,
imageId: imgId,
origImageId: app._v84EditPhoto?.origImageId ?? app.editingTask.imageId ?? '',
dataUrl: '',
previewUrl: tempObjUrl,
tempObjUrl,
approxKB: 0,
removed: false,
compressing: true
};
syncEditTaskPhotoUI();
try {
const res = await compressTaskPhotoFile(file);
if (app._v84EditPhoto && app._v84EditPhoto.imageId === imgId) {
app._v84EditPhoto.dataUrl = res.dataUrl;
app._v84EditPhoto.approxKB = res.approxKB;
app._v84EditPhoto.compressing = false;
syncEditTaskPhotoUI();
}
} catch {
app.toast?.('⚠️ לא ניתן לעבד את התמונה שנבחרה', 'rose');
revokeDraftPreview(app._v84EditPhoto);
app._v84EditPhoto = null;
syncEditTaskPhotoUI();
}
return;
}
revokeDraftPreview(app._v84QuickPhoto);
app._v84QuickPhoto = {
imageId: imgId,
dataUrl: '',
previewUrl: tempObjUrl,
tempObjUrl,
approxKB: 0,
compressing: true
};
if (app.sheet !== 'quick-add' || app.quickMode !== 'task') {
app.quickMode = 'task';
if (typeof app.openQuickSheet === 'function') {
app.openQuickSheet('task');
} else {
app.sheet = 'quick-add';
app.renderSheet();
}
} else {
syncQuickTaskPhotoUI();
}
try {
const res = await compressTaskPhotoFile(file);
if (app._v84QuickPhoto && app._v84QuickPhoto.imageId === imgId) {
app._v84QuickPhoto.dataUrl = res.dataUrl;
app._v84QuickPhoto.approxKB = res.approxKB;
app._v84QuickPhoto.compressing = false;
syncQuickTaskPhotoUI();
}
} catch {
app.toast?.('⚠️ לא ניתן לעבד את התמונה שנבחרה', 'rose');
revokeDraftPreview(app._v84QuickPhoto);
app._v84QuickPhoto = null;
syncQuickTaskPhotoUI();
}
};
function syncQuickTaskPhotoUI() {
const form = document.getElementById('quick-task-form');
if (!form) return;
const inp = document.getElementById('qa-task-input');
const draft = app._v84QuickPhoto;
if (inp) {
if (draft) inp.removeAttribute('required');
else inp.setAttribute('required', 'required');
}
let slot = document.getElementById('v84-qa-photo-slot');
if (!slot) {
slot = document.createElement('div');
slot.id = 'v84-qa-photo-slot';
const anchor = document.getElementById('qa-nlp-preview') || form.firstElementChild;
if (anchor && anchor.parentNode === form) {
anchor.insertAdjacentElement('afterend', slot);
} else {
form.insertBefore(slot, form.firstChild);
}
}
if (draft) {
const subTxt = draft.compressing
? '⏳ דוחס תמונה ברקע...'
: `✅ מוכן לשמירה (${draft.approxKB} KB • ללא האטת אפליקציה)`;
slot.innerHTML = `
<div class="v84-draft-photo-bar">
<img src="${draft.previewUrl}" alt="תצוגה מקדימה" class="v84-draft-thumb" data-act="v84-preview-draft-photo" />
<div class="v84-draft-meta">
<div class="v84-draft-title">📷 תמונה מצורפת למשימה</div>
<div class="v84-draft-sub">${subTxt}</div>
</div>
<button type="button" data-act="v84-pick-quick-photo" class="mini-act indigo" title="החלף תמונה">🔄</button>
<button type="button" data-act="v84-clear-quick-photo" class="mini-act rose" title="הסר תמונה">✕</button>
</div>
`;
} else {
slot.innerHTML = '';
}
const topRow = inp?.parentElement;
if (topRow && !document.getElementById('v84-qa-cam-btn')) {
const camBtn = document.createElement('button');
camBtn.type = 'button';
camBtn.id = 'v84-qa-cam-btn';
camBtn.dataset.act = 'v84-pick-quick-photo';
camBtn.className = 'icon-btn v84-qa-cam-btn';
camBtn.title = 'צרף תמונה למשימה';
camBtn.setAttribute('aria-label', 'צרף תמונה למשימה');
camBtn.textContent = '📷';
topRow.appendChild(camBtn);
}
const camBtnEl = document.getElementById('v84-qa-cam-btn');
if (camBtnEl) {
camBtnEl.style.borderColor = draft ? 'var(--indigo)' : '';
camBtnEl.style.background = draft ? 'var(--indigo-soft)' : '';
}
}
function syncEditTaskPhotoUI() {
const form = document.getElementById('edit-task-form');
const t = app.editingTask;
if (!form || !t) return;
if (!app._v84EditPhoto || app._v84EditPhoto.taskId !== t.id) {
const existingId = t.imageId || app._v84GetTaskImageId?.(t.id) || '';
app._v84EditPhoto = {
taskId: t.id,
imageId: existingId,
origImageId: existingId,
dataUrl: '',
previewUrl: existingId ? lruGet(existingId) : '',
tempObjUrl: '',
approxKB: 0,
removed: false,
compressing: false
};
}
const ep = app._v84EditPhoto;
let slot = document.getElementById('v84-ed-photo-slot');
if (!slot) {
slot = document.createElement('div');
slot.id = 'v84-ed-photo-slot';
const notesBox = document.getElementById('ed-notes')?.closest('div');
if (notesBox && notesBox.parentNode === form) {
notesBox.insertAdjacentElement('afterend', slot);
} else {
form.insertBefore(slot, form.lastElementChild);
}
}
if (ep.imageId && !ep.removed) {
const subTxt = ep.compressing
? '⏳ דוחס תמונה חדשה...'
: ep.dataUrl
? `✅ תמונה חדשה מוכנה (${ep.approxKB} KB)`
: '🖼️ תמונה שמורה למשימה';
slot.innerHTML = `
<div class="v84-draft-photo-bar">
${ep.previewUrl
? `<img src="${ep.previewUrl}" alt="תמונת משימה" class="v84-draft-thumb" data-act="v84-open-task-photo" data-id="${esc(t.id)}" data-img="${esc(ep.imageId)}" />`
: `<button type="button" data-act="v84-open-task-photo" data-id="${esc(t.id)}" data-img="${esc(ep.imageId)}" class="v84-task-thumb-btn" style="width:46px;height:46px;font-size:20px">🖼️</button>`}
<div class="v84-draft-meta">
<div class="v84-draft-title">📷 תמונת משימה</div>
<div class="v84-draft-sub">${subTxt}</div>
</div>
<button type="button" data-act="v84-pick-edit-photo" class="mini-act indigo" title="החלף תמונה">🔄</button>
<button type="button" data-act="v84-clear-edit-photo" class="mini-act rose" title="הסר תמונה">🗑️</button>
</div>
`;
if (!ep.previewUrl && !ep.dataUrl) {
loadTaskMediaUrl(app, ep.imageId, { cacheOnly: false }).then((u) => {
if (u && app._v84EditPhoto && app._v84EditPhoto.imageId === ep.imageId && !app._v84EditPhoto.removed) {
app._v84EditPhoto.previewUrl = u;
syncEditTaskPhotoUI();
}
});
}
} else {
slot.innerHTML = `
<button type="button" data-act="v84-pick-edit-photo" class="v84-photo-pick-btn" style="width:100%">📷 צרף תמונה למשימה</button>
`;
}
}
const hydrateVisibleTaskThumbs = () => {
const main = document.getElementById('main-root');
if (!main) return;
main.querySelectorAll('.v84-task-thumb-btn[data-img]:not([data-v84-hydrated="1"])').forEach((btn) => {
const imgId = btn.dataset.img;
if (!imgId) return;
btn.setAttribute('data-v84-hydrated', '1');
loadTaskMediaUrl(app, imgId, { cacheOnly: true }).then((u) => {
if (u && btn.isConnected) {
btn.innerHTML = `<img src="${u}" alt="תמונה" />`;
}
});
});
main.querySelectorAll('.v84-drawer-photo-wrap[data-img]:not([data-v84-hydrated="1"])').forEach((wrap) => {
const imgId = wrap.dataset.img;
if (!imgId) return;
wrap.setAttribute('data-v84-hydrated', '1');
loadTaskMediaUrl(app, imgId, { cacheOnly: false }).then((u) => {
if (!wrap.isConnected) return;
const slot = wrap.querySelector('.v84-drawer-photo-slot');
if (!slot) return;
if (u) {
slot.innerHTML = `<img src="${u}" alt="תמונת משימה" class="v84-drawer-photo-img" />`;
refreshDomForLoadedImage(imgId, u);
} else {
slot.innerHTML = `<div class="v84-drawer-photo-placeholder">📷 גע לצפייה / טעינה מחדש</div>`;
}
});
});
};
const origBuildTaskRow = Proto.buildTaskRow;
if (typeof origBuildTaskRow === 'function' && !origBuildTaskRow._v84PhotoWrapped) {
const wrappedTaskRow = function (t, ...rest) {
let html = origBuildTaskRow.call(this, t, ...rest);
const imgId = t?.imageId || this._v84GetTaskImageId?.(t?.id) || '';
if (!imgId || typeof html !== 'string') return html;
const memUrl = lruGet(imgId);
const thumbInner = memUrl ? `<img src="${memUrl}" alt="תמונה" />` : '🖼️';
const thumbBtn = `<button type="button" data-act="v84-open-task-photo" data-id="${esc(t.id)}" data-img="${esc(imgId)}" class="v84-task-thumb-btn" title="צפה בתמונה (לחץ לפתיחה)">${thumbInner}</button>`;
html = html.replace('data-swipe-id="', `data-has-photo="1" data-photo-img="${esc(imgId)}" data-swipe-id="`);
if (html.includes('<span class="avatar-circle"')) {
html = html.replace('<span class="avatar-circle"', `${thumbBtn}<span class="avatar-circle"`);
}
if (html.includes('<div class="task-drawer">')) {
const drawerImgHtml = memUrl
? `<img src="${memUrl}" alt="${esc(t.title)}" class="v84-drawer-photo-img" />`
: `<div class="v84-drawer-photo-placeholder">⏳ טוען תמונה מצורפת...</div>`;
const drawerBlock = `
<div class="v84-drawer-photo-wrap" data-act="v84-open-task-photo" data-id="${esc(t.id)}" data-img="${esc(imgId)}">
<div class="v84-drawer-photo-slot">${drawerImgHtml}</div>
<div class="v84-drawer-photo-bar"><span>🖼️ תמונה מצורפת</span><span style="color:var(--indigo)">🔍 לחץ להגדלה</span></div>
</div>
`;
html = html.replace('<div class="task-drawer">', `<div class="task-drawer">${drawerBlock}`);
}
return html;
};
wrappedTaskRow._v84PhotoWrapped = true;
Proto.buildTaskRow = wrappedTaskRow;
}
const origRenderMainV84 = Proto.renderMain;
if (typeof origRenderMainV84 === 'function' && !origRenderMainV84._v84PhotoWrapped) {
const wrappedRenderMain = function (...args) {
const out = origRenderMainV84.apply(this, args);
if (this.tab === 'home' || this.tab === 'travel') {
requestAnimationFrame(hydrateVisibleTaskThumbs);
}
return out;
};
wrappedRenderMain._v84PhotoWrapped = true;
Proto.renderMain = wrappedRenderMain;
}
const origRenderSheetV84 = Proto.renderSheet;
if (typeof origRenderSheetV84 === 'function' && !origRenderSheetV84._v84PhotoWrapped) {
const wrappedRenderSheet = function (...args) {
const out = origRenderSheetV84.apply(this, args);
if (this.sheet === 'quick-add') {
syncQuickTaskPhotoUI();
} else if (this.sheet === 'edit-task') {
syncEditTaskPhotoUI();
} else if (!this.sheet) {
revokeDraftPreview(this._v84QuickPhoto);
revokeDraftPreview(this._v84EditPhoto);
this._v84QuickPhoto = null;
this._v84EditPhoto = null;
}
return out;
};
wrappedRenderSheet._v84PhotoWrapped = true;
Proto.renderSheet = wrappedRenderSheet;
}
document.addEventListener('click', (e) => {
const actEl = e.target?.closest?.('[data-act]');
if (!actEl) return;
const act = actEl.dataset.act;
if (act === 'v84-open-task-photo') {
e.preventDefault();
e.stopImmediatePropagation();
openPhotoLightbox(actEl.dataset.id || '', actEl.dataset.img || '');
return;
}
if (act === 'v84-preview-draft-photo') {
e.preventDefault();
e.stopImmediatePropagation();
openPhotoLightbox('', '');
return;
}
if (act === 'v84-pick-quick-photo') {
e.preventDefault();
e.stopImmediatePropagation();
app._v84TriggerFilePicker?.('quick');
return;
}
if (act === 'v84-clear-quick-photo') {
e.preventDefault();
e.stopImmediatePropagation();
revokeDraftPreview(app._v84QuickPhoto);
app._v84QuickPhoto = null;
syncQuickTaskPhotoUI();
return;
}
if (act === 'v84-pick-edit-photo') {
e.preventDefault();
e.stopImmediatePropagation();
app._v84TriggerFilePicker?.('edit');
return;
}
if (act === 'v84-clear-edit-photo') {
e.preventDefault();
e.stopImmediatePropagation();
if (app._v84EditPhoto) {
revokeDraftPreview(app._v84EditPhoto);
app._v84EditPhoto.removed = true;
app._v84EditPhoto.imageId = '';
app._v84EditPhoto.dataUrl = '';
app._v84EditPhoto.previewUrl = '';
}
syncEditTaskPhotoUI();
return;
}
}, true);
document.addEventListener('submit', (e) => {
const form = e.target;
if (!form) return;
if (form.id === 'quick-task-form' && app._v84QuickPhoto) {
const draft = app._v84QuickPhoto;
if (draft.compressing) {
e.preventDefault();
e.stopImmediatePropagation();
app.toast?.('⏳ ממתין רגע לסיום דחיסת התמונה...', 'indigo');
return;
}
const inp = document.getElementById('qa-task-input');
if (inp && !inp.value.trim()) {
inp.value = 'משימה מצולמת';
if (app.quickTaskDraft) app.quickTaskDraft.rawInput = 'משימה מצולמת';
}
if (draft.dataUrl) {
const imgId = draft.imageId;
const dataUrl = draft.dataUrl;
app._v84PendingTaskImageId = imgId;
setTimeout(() => {
if (app._v84PendingTaskImageId === imgId) app._v84PendingTaskImageId = '';
}, 0);
saveMediaToCache(imgId, dataUrl).then(() => uploadMediaToCloud(app, imgId, dataUrl));
}
revokeDraftPreview(draft);
app._v84QuickPhoto = null;
return;
}
if (form.id === 'edit-task-form' && app._v84EditPhoto && app.editingTask) {
const ep = app._v84EditPhoto;
if (ep.compressing) {
e.preventDefault();
e.stopImmediatePropagation();
app.toast?.('⏳ ממתין רגע לסיום דחיסת התמונה...', 'indigo');
return;
}
const tid = app.editingTask.id;
if (ep.removed) {
app._v84PendingEditImageOp = { taskId: tid, imageId: '', prevImageId: ep.origImageId };
if (ep.origImageId) app._v84ScheduleTaskMediaDelete?.(tid, ep.origImageId);
} else if (ep.dataUrl && ep.imageId) {
app._v84PendingEditImageOp = { taskId: tid, imageId: ep.imageId, prevImageId: ep.origImageId };
saveMediaToCache(ep.imageId, ep.dataUrl).then(() => uploadMediaToCloud(app, ep.imageId, ep.dataUrl));
if (ep.origImageId && ep.origImageId !== ep.imageId) {
app._v84ScheduleTaskMediaDelete?.(tid, ep.origImageId);
}
}
revokeDraftPreview(ep);
app._v84EditPhoto = null;
}
}, true);
let lpTimer = null;
let lpStartX = 0, lpStartY = 0;
let lpFired = false;
const cancelLongPress = () => {
if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; }
};
document.addEventListener('touchstart', (e) => {
cancelLongPress();
lpFired = false;
if (e.touches.length !== 1 || app.sheet || app.peekActive) return;
const body = e.target?.closest?.('.task-body');
if (!body) return;
const card = body.closest('.task-card[data-has-photo="1"]');
if (!card) return;
const tid = card.getAttribute('data-swipe-id') || '';
const imgId = card.getAttribute('data-photo-img') || '';
if (!tid || !imgId) return;
lpStartX = e.touches[0].clientX;
lpStartY = e.touches[0].clientY;
lpTimer = setTimeout(() => {
lpTimer = null;
lpFired = true;
try { navigator.vibrate?.(14); } catch {}
try { window.getSelection?.()?.removeAllRanges(); } catch {}
openPhotoLightbox(tid, imgId);
}, 380);
}, { capture: true, passive: true });
document.addEventListener('touchmove', (e) => {
if (!lpTimer || e.touches.length !== 1) return;
const moved = Math.hypot(e.touches[0].clientX - lpStartX, e.touches[0].clientY - lpStartY);
if (moved > 10) cancelLongPress();
}, { capture: true, passive: true });
document.addEventListener('touchend', () => { cancelLongPress(); }, { capture: true, passive: true });
document.addEventListener('touchcancel', () => { cancelLongPress(); }, { capture: true, passive: true });
document.addEventListener('click', (e) => {
if (lpFired) {
lpFired = false;
e.preventDefault();
e.stopImmediatePropagation();
}
}, true);
if (app.tab === 'home' || app.tab === 'travel') {
app.renderMainPreservingFocus?.();
} else if (app.sheet === 'quick-add') {
syncQuickTaskPhotoUI();
} else if (app.sheet === 'edit-task') {
syncEditTaskPhotoUI();
}
}
