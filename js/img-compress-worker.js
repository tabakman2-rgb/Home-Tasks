// Pulse Duo v7.5.1
function detectBrightCardCropOffscreen(bmp, origW, origH) {
let c = null;
try {
const sampleMax = 144;
const sc = Math.min(1, sampleMax / Math.max(origW, origH));
const sw = Math.max(16, Math.round(origW * sc));
const sh = Math.max(16, Math.round(origH * sc));
c = new OffscreenCanvas(sw, sh);
const ctx = c.getContext('2d', { willReadFrequently: true });
if (!ctx) return null;
ctx.drawImage(bmp, 0, 0, sw, sh);
const { data } = ctx.getImageData(0, 0, sw, sh);
const yStart = Math.floor(sh * 0.07);
const yEnd = Math.ceil(sh * 0.90);
const isBright = new Uint8Array(sw * sh);
let borderSum = 0, borderCnt = 0;
for (let y = yStart; y < yEnd; y++) {
for (let x = 0; x < sw; x++) {
const idx = (y * sw + x) * 4;
const r = data[idx], g = data[idx + 1], b = data[idx + 2];
const luma = 0.299 * r + 0.587 * g + 0.114 * b;
const spread = Math.max(r, g, b) - Math.min(r, g, b);
if (luma >= 210 && spread <= 55) isBright[y * sw + x] = 1;
if (x < Math.max(3, Math.floor(sw * 0.06)) || x >= sw - Math.max(3, Math.floor(sw * 0.06))) {
borderSum += luma;
borderCnt++;
}
}
}
const borderAvg = borderCnt ? (borderSum / borderCnt) : 255;
if (borderAvg > 188) return null;
const rowBright = new Int32Array(sh);
const colBright = new Int32Array(sw);
for (let y = yStart; y < yEnd; y++) {
for (let x = 0; x < sw; x++) {
if (isBright[y * sw + x]) {
rowBright[y]++;
colBright[x]++;
}
}
}
const minRowPx = Math.max(6, Math.floor(sw * 0.22));
const minColPx = Math.max(6, Math.floor((yEnd - yStart) * 0.14));
let minY = -1, maxY = -1, minX = -1, maxX = -1;
for (let y = yStart; y < yEnd; y++) {
if (rowBright[y] >= minRowPx) {
if (minY === -1) minY = y;
maxY = y;
}
}
for (let x = 0; x < sw; x++) {
if (colBright[x] >= minColPx) {
if (minX === -1) minX = x;
maxX = x;
}
}
if (minX === -1 || minY === -1 || maxX <= minX || maxY <= minY) return null;
const areaRatio = ((maxX - minX) * (maxY - minY)) / (sw * sh);
if (areaRatio < 0.08 || areaRatio > 0.78) return null;
const padX = Math.round(origW * 0.045);
const padY = Math.round(origH * 0.04);
const sx = Math.max(0, Math.round(minX / sc) - padX);
const sy = Math.max(0, Math.round(minY / sc) - padY);
const ex = Math.min(origW, Math.round((maxX + 1) / sc) + padX);
const ey = Math.min(origH, Math.round((maxY + 1) / sc) + padY);
const cw = ex - sx;
const ch = ey - sy;
if (cw < 120 || ch < 120) return null;
return { sx, sy, cw, ch };
} catch {
return null;
} finally {
if (c) { c.width = 0; c.height = 0; }
}
}
function blobToDataUrl(blob) {
if (typeof FileReaderSync !== 'undefined') {
return new FileReaderSync().readAsDataURL(blob);
}
return new Promise((resolve, reject) => {
const fr = new FileReader();
fr.onload = () => resolve(String(fr.result || ''));
fr.onerror = () => reject(new Error('filereader_failed'));
fr.readAsDataURL(blob);
});
}
async function renderRegionOffscreen(bmp, sx, sy, sw, sh, maxDim, qHigh, qLow, maxLen, enhanceContrast = false) {
const scale = Math.min(1, maxDim / Math.max(sw, sh));
const w = Math.max(1, Math.round(sw * scale));
const h = Math.max(1, Math.round(sh * scale));
const canvas = new OffscreenCanvas(w, h);
try {
const ctx = canvas.getContext('2d');
if (!ctx) throw new Error('no_2d_ctx');
ctx.imageSmoothingEnabled = true;
ctx.imageSmoothingQuality = 'high';
ctx.fillStyle = '#ffffff';
ctx.fillRect(0, 0, w, h);
if (enhanceContrast) { try { ctx.filter = 'contrast(1.08)'; } catch {} }
ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, w, h);
if (enhanceContrast) { try { ctx.filter = 'none'; } catch {} }
let blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: qHigh });
let url = await blobToDataUrl(blob);
if (maxLen && url.length > maxLen) {
blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: qLow });
url = await blobToDataUrl(blob);
}
const kb = Math.max(1, Math.round((url.length * 0.75) / 1024));
return { url, w, h, kb };
} finally {
canvas.width = 0;
canvas.height = 0;
}
}
self.onmessage = async (ev) => {
const { id, file, opts = {} } = ev.data || {};
let bmp = null;
try {
if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap !== 'function') {
throw new Error('offscreen_unsupported');
}
if (!file) throw new Error('no_file');
const hdMode = Boolean(opts.hdMode);
const batchMode = Boolean(opts.batchMode) && !hdMode;
bmp = await createImageBitmap(file);
const origW = bmp.width || 800;
const origH = bmp.height || 800;
const cardBox = detectBrightCardCropOffscreen(bmp, origW, origH);
const storeRes = opts.scanOnly
? null
: await renderRegionOffscreen(bmp, 0, 0, origW, origH, 1280, 0.78, 0.66, 300000);
const scanMaxDim = hdMode ? 1536 : (batchMode ? 800 : 896);
const scanQHigh = hdMode ? 0.86 : (batchMode ? 0.75 : 0.78);
const scanQLow = hdMode ? 0.76 : (batchMode ? 0.64 : 0.68);
const scanMaxLen = hdMode ? 480000 : (batchMode ? 120000 : 165000);
let sx = 0, sy = 0, sw = origW, sh = origH;
if (cardBox && !opts.ignoreCrop) {
sx = cardBox.sx; sy = cardBox.sy; sw = cardBox.cw; sh = cardBox.ch;
} else {
const isTallScreenshot = (origH / Math.max(1, origW)) >= 1.75 && origH >= 900;
if (isTallScreenshot) {
const trimTop = Math.round(origH * 0.055);
const trimBot = Math.round(origH * 0.075);
sy = trimTop;
sh = Math.max(120, origH - trimTop - trimBot);
}
}
const scanRes = await renderRegionOffscreen(bmp, sx, sy, sw, sh, scanMaxDim, scanQHigh, scanQLow, scanMaxLen, true);
self.postMessage({
id,
ok: true,
result: {
dataUrl: storeRes ? storeRes.url : '',
scanDataUrl: scanRes.url,
scanKb: scanRes.kb,
scanDims: `${scanRes.w}×${scanRes.h}`,
hasBrightCrop: Boolean(cardBox),
width: storeRes ? storeRes.w : scanRes.w,
height: storeRes ? storeRes.h : scanRes.h,
kb: storeRes ? storeRes.kb : scanRes.kb,
viaWorker: true
}
});
} catch (err) {
self.postMessage({ id, ok: false, error: String(err?.message || err || 'worker_err') });
} finally {
if (bmp) { try { bmp.close(); } catch {} }
}
};
