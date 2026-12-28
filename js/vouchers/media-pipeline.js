// Pulse Duo v8.9.1 — High-Clarity OCR Media Pipeline (Lossless iPhone Screenshot Passthrough, Full-Res zxing-wasm, Same-Order Budget)
import { IMAGE_CACHE_NAME, getPulseConfig } from './config.js';

const MAX_RAW_AI_BYTES = 2.4 * 1024 * 1024;
const MAX_RAW_AI_DIM = 2600;
const AI_FALLBACK_MAX_DIM = 2048;
const AI_FALLBACK_QUALITY = 0.92;
const SAME_ORDER_RAW_AI_BYTES = 1.1 * 1024 * 1024;
const SAME_ORDER_MAX_DIM = 1920;
const SAME_ORDER_QUALITY = 0.90;
const DISPLAY_MAX_DIM = 1080;
const DISPLAY_QUALITY = 0.82;
const PDF_MAX_DIM = 1600;
const PDF_MAX_PIXELS = 6_000_000;
const PREFETCH_MIN_INTERVAL_MS = 60 * 1000;
const ZXING_TIMEOUT_MS = 2500; // Fix #9: Never stall uploads in poor mall/garage signal
const STANDARD_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

let zxingPromise = null;
let jsQrPromise = null;
let pdfJsPromise = null;

function withTimeout(promise, ms, fallbackVal = null) {
  let timer = null;
  return Promise.race([
    promise,
    new Promise((resolve) => { timer = setTimeout(() => resolve(fallbackVal), ms); })
  ]).finally(() => { if (timer) clearTimeout(timer); });
}

// Fix #9: Clear cached loader promises on failure so offline-then-online transitions recover automatically
function loadZxingWasm() {
  if (!zxingPromise) {
    zxingPromise = import('https://cdn.jsdelivr.net/npm/zxing-wasm@2.1.2/dist/es/reader/index.js')
      .then((mod) => {
        if (typeof mod?.readBarcodes === 'function') return mod;
        zxingPromise = null;
        return null;
      })
      .catch(() => {
        zxingPromise = null;
        return null;
      });
  }
  return zxingPromise;
}

function loadJsQr() {
  if (typeof window.jsQR === 'function') return Promise.resolve(window.jsQR);
  if (!jsQrPromise) {
    jsQrPromise = new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.min.js';
      s.async = true;
      s.onload = () => {
        if (typeof window.jsQR === 'function') resolve(window.jsQR);
        else { jsQrPromise = null; resolve(null); }
      };
      s.onerror = () => { jsQrPromise = null; resolve(null); };
      document.head.appendChild(s);
    });
  }
  return jsQrPromise;
}

function loadPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (!pdfJsPromise) {
    pdfJsPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
      s.async = true;
      s.onload = () => {
        if (window.pdfjsLib) {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc =
            'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
          resolve(window.pdfjsLib);
        } else {
          pdfJsPromise = null;
          reject(new Error('PDF.js init failed'));
        }
      };
      s.onerror = () => { pdfJsPromise = null; reject(new Error('Failed to load PDF.js')); };
      document.head.appendChild(s);
    });
  }
  return pdfJsPromise;
}

// Fix #12: Fast EXIF Orientation parser (reads only first 64KB of JPEG; skips PNGs completely)
async function readJpegExifOrientation(blob) {
  if (!blob || blob.type !== 'image/jpeg') return 1;
  try {
    const slice = blob.slice(0, 65536);
    const buf = await slice.arrayBuffer();
    const view = new DataView(buf);
    if (view.byteLength < 12 || view.getUint16(0, false) !== 0xFFD8) return 1;
    let offset = 2;
    while (offset + 4 < view.byteLength) {
      const marker = view.getUint16(offset, false);
      offset += 2;
      if (marker === 0xFFE1) {
        if (offset + 8 >= view.byteLength) return 1;
        if (view.getUint32(offset + 2, false) !== 0x45786966) return 1; // "Exif"
        const tiffStart = offset + 8;
        const little = view.getUint16(tiffStart, false) === 0x4949;
        const firstIfd = view.getUint32(tiffStart + 4, little);
        const dirStart = tiffStart + firstIfd;
        if (dirStart + 2 > view.byteLength) return 1;
        const entries = view.getUint16(dirStart, little);
        for (let i = 0; i < entries; i++) {
          const entryOff = dirStart + 2 + i * 12;
          if (entryOff + 10 > view.byteLength) break;
          if (view.getUint16(entryOff, little) === 0x0112) {
            return view.getUint16(entryOff + 8, little) || 1;
          }
        }
        return 1;
      } else if ((marker & 0xFF00) !== 0xFF00) {
        break;
      } else {
        const segLen = view.getUint16(offset, false);
        if (segLen < 2) break;
        offset += segLen;
      }
    }
  } catch {}
  return 1;
}

function releaseCanvas(canvas) {
  if (!canvas) return;
  try {
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    canvas.width = 0;
    canvas.height = 0;
  } catch {}
}

async function decodeImageSource(blob) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(blob);
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {}
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => resolve({
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      close: () => URL.revokeObjectURL(url)
    });
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('לא ניתן לפענח את התמונה')); };
    img.src = url;
  });
}

async function renderPdfFirstPage(pdfFile) {
  const pdfjsLib = await loadPdfJs();
  const data = await pdfFile.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data }).promise;
  const page = await pdf.getPage(1);
  const baseVp = page.getViewport({ scale: 1.0 });
  const maxDimScale = PDF_MAX_DIM / Math.max(baseVp.width || 1, baseVp.height || 1);
  const maxPixScale = Math.sqrt(PDF_MAX_PIXELS / Math.max(1, (baseVp.width || 1) * (baseVp.height || 1)));
  const safeScale = Math.max(0.5, Math.min(2.0, maxDimScale, maxPixScale));
  const viewport = page.getViewport({ scale: safeScale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PDF render failed'))), 'image/png');
  });
  releaseCanvas(canvas);
  await pdf.destroy();
  return blob;
}

async function renderScaledCanvas(decoded, maxDim, quality, mimeType = 'image/jpeg') {
  const scale = Math.min(1, maxDim / Math.max(decoded.width, decoded.height));
  const width = Math.max(1, Math.round(decoded.width * scale));
  const height = Math.max(1, Math.round(decoded.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(decoded.source, 0, 0, width, height);

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Compression failed'))), mimeType, quality);
  });
  return { blob, canvas, ctx };
}

async function decodeBarcodesClientSide(decoded, canvas, ctx, barcodeSourceBlob) {
  const found = new Set();

  // Tier 1: zxing-wasm (1D+2D) on full-res OCR image (sharper 1D bars than 1080px displayBlob), bounded to 2500ms
  try {
    const zxing = await withTimeout(loadZxingWasm(), ZXING_TIMEOUT_MS, null);
    if (zxing && barcodeSourceBlob) {
      const results = await withTimeout(
        zxing.readBarcodes(barcodeSourceBlob, { tryHarder: true, tryRotate: true, tryInvert: true, maxNumberOfSymbols: 6 }),
        ZXING_TIMEOUT_MS,
        null
      );
      if (Array.isArray(results)) {
        for (const r of results) if (r?.text) found.add(String(r.text).trim());
      }
    }
  } catch {}

  // Tier 2: Native BarcodeDetector
  if ('BarcodeDetector' in window) {
    try {
      const det = new window.BarcodeDetector({
        formats: ['qr_code', 'code_128', 'code_39', 'ean_13', 'ean_8', 'upc_a', 'pdf417', 'aztec', 'itf']
      });
      const rows = await det.detect(decoded.source);
      for (const r of rows) if (r?.rawValue) found.add(String(r.rawValue).trim());
    } catch {}
  }

  // Tier 3: jsQR fallback
  if (found.size === 0) {
    try {
      const jsQR = await withTimeout(loadJsQr(), 1800, null);
      if (jsQR && canvas.width > 0 && canvas.height > 0) {
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const qr = jsQR(imgData.data, imgData.width, imgData.height, { inversionAttempts: 'attemptBoth' });
        if (qr?.data) found.add(String(qr.data).trim());
      }
    } catch {}
  }

  return Array.from(found).slice(0, 10);
}

export async function prepareVoucherUploadAssets(file, opts = {}) {
  const isSameOrder = Boolean(opts?.sameOrder);
  let working = file;
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
  if (isPdf) working = await renderPdfFirstPage(file);

  const exifOrientation = isPdf ? 1 : await readJpegExifOrientation(working);
  const decoded = await decodeImageSource(working);
  let dispCanvas = null;
  try {
    let aiBlob;
    const needsRotationBake = exifOrientation > 1;
    const maxSourceDim = Math.max(decoded.width || 0, decoded.height || 0);
    const maxBytesCap = isSameOrder ? SAME_ORDER_RAW_AI_BYTES : MAX_RAW_AI_BYTES;
    const maxDimCap = isSameOrder ? SAME_ORDER_MAX_DIM : MAX_RAW_AI_DIM;
    const fbDim = isSameOrder ? SAME_ORDER_MAX_DIM : AI_FALLBACK_MAX_DIM;
    const fbQual = isSameOrder ? SAME_ORDER_QUALITY : AI_FALLBACK_QUALITY;

    if (!needsRotationBake && STANDARD_MIMES.has(working.type) && working.size <= maxBytesCap && maxSourceDim <= maxDimCap) {
      aiBlob = working;
    } else {
      const targetMaxDim = Math.min(fbDim, Math.max(1, maxSourceDim));
      const aiRes = await renderScaledCanvas(decoded, targetMaxDim, fbQual, 'image/jpeg');
      releaseCanvas(aiRes.canvas);
      aiBlob = aiRes.blob;
    }

    const disp = await renderScaledCanvas(decoded, DISPLAY_MAX_DIM, DISPLAY_QUALITY, 'image/jpeg');
    dispCanvas = disp.canvas;
    const barcodes = await decodeBarcodesClientSide(decoded, disp.canvas, disp.ctx, aiBlob || disp.blob);
    releaseCanvas(dispCanvas);
    dispCanvas = null;

    return { aiBlob, displayBlob: disp.blob, barcodes };
  } finally {
    if (dispCanvas) releaseCanvas(dispCanvas);
    decoded.close();
  }
}

export async function renderSmartCroppedBlob(sourceBlob, cardBox, quietZonePx = 24) {
  if (!sourceBlob || !Array.isArray(cardBox) || cardBox.length !== 4) return null;
  const [ymin, xmin, ymax, xmax] = cardBox.map(Number);
  if (!(ymax > ymin && xmax > xmin)) return null;

  const decoded = await decodeImageSource(sourceBlob);
  let canvas = null;
  try {
    const padY = 25;
    const padX = 25;
    const sx = Math.floor((Math.max(0, xmin - padX) / 1000) * decoded.width);
    const sy = Math.floor((Math.max(0, ymin - padY) / 1000) * decoded.height);
    const ex = Math.ceil((Math.min(1000, xmax + padX) / 1000) * decoded.width);
    const ey = Math.ceil((Math.min(1000, ymax + padY) / 1000) * decoded.height);
    const sw = Math.max(40, ex - sx);
    const sh = Math.max(40, ey - sy);

    canvas = document.createElement('canvas');
    canvas.width = sw + quietZonePx * 2;
    canvas.height = sh + quietZonePx * 2;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(decoded.source, sx, sy, sw, sh, quietZonePx, quietZonePx, sw, sh);

    return await new Promise((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Crop failed'))), 'image/jpeg', 0.90);
    });
  } finally {
    if (canvas) releaseCanvas(canvas);
    decoded.close();
  }
}

const MAX_RAM_IMAGES = 20;

export const imageStore = {
  objectUrls: new Map(),
  blobCache: new Map(),
  inflight: new Map(),
  lastPrefetchTs: 0,
  lastPrefetchSig: '',
  maxRamImages: MAX_RAM_IMAGES,
  evictionsCount: 0,

  cacheUrl(mediaId) {
    const { edgeUrl } = getPulseConfig();
    return `${edgeUrl}/vouchers/image/${encodeURIComponent(mediaId)}`;
  },

  _touchLru(mediaId) {
    if (this.blobCache.has(mediaId)) {
      const b = this.blobCache.get(mediaId);
      this.blobCache.delete(mediaId);
      this.blobCache.set(mediaId, b);
    }
    if (this.objectUrls.has(mediaId)) {
      const u = this.objectUrls.get(mediaId);
      this.objectUrls.delete(mediaId);
      this.objectUrls.set(mediaId, u);
    }
  },

  _storeInRamLru(mediaId, blob) {
    if (!mediaId || !blob) return;
    this.revoke(mediaId);
    this.blobCache.delete(mediaId);
    this.blobCache.set(mediaId, blob);
    this.objectUrls.set(mediaId, URL.createObjectURL(blob));
    this._evictLruIfNeeded(mediaId);
  },

  _evictLruIfNeeded(protectedId = '') {
    const cap = Math.max(4, Number(this.maxRamImages) || MAX_RAM_IMAGES);
    while (this.blobCache.size > cap) {
      let victim = '';
      for (const k of this.blobCache.keys()) {
        if (k !== protectedId) { victim = k; break; }
      }
      if (!victim) break;
      this.revoke(victim);
      this.blobCache.delete(victim);
      this.evictionsCount++;
    }
    while (this.objectUrls.size > cap) {
      let victim = '';
      for (const k of this.objectUrls.keys()) {
        if (k !== protectedId) { victim = k; break; }
      }
      if (!victim) break;
      this.revoke(victim);
      this.blobCache.delete(victim);
      this.evictionsCount++;
    }
  },

  async _putDiskCacheOnly(mediaId, blob) {
    if (!blob || typeof caches === 'undefined') return;
    try {
      const cache = await caches.open(IMAGE_CACHE_NAME);
      await cache.put(this.cacheUrl(mediaId), new Response(blob, {
        headers: { 'Content-Type': blob.type || 'image/jpeg', 'X-Cached-At': String(Date.now()) }
      }));
    } catch {}
  },

  async putLocal(mediaId, blob) {
    if (!blob) return;
    await this._putDiskCacheOnly(mediaId, blob);
    this._storeInRamLru(mediaId, blob);
  },

  async _fetchRemoteBlob(mediaId, createdAtMs = 0) {
    const key = this.cacheUrl(mediaId);
    const { edgeToken, firebaseOriginPath, firebaseQuery } = getPulseConfig();

    if (typeof caches !== 'undefined' && firebaseOriginPath) {
      try {
        const cache = await caches.open(IMAGE_CACHE_NAME);
        const legacyUrl = `${firebaseOriginPath}_media/${encodeURIComponent(mediaId)}.json${firebaseQuery}`;
        const legacyHit = (await cache.match(legacyUrl)) || (await cache.match(`media://${mediaId}`));
        if (legacyHit) {
          const ct = legacyHit.headers.get('content-type') || '';
          let blob = null;
          if (ct.includes('json')) {
            const j = await legacyHit.json().catch(() => null);
            if (j?.dataUrl) blob = await (await fetch(j.dataUrl)).blob();
          } else {
            blob = await legacyHit.blob();
          }
          if (blob && blob.size > 0) return blob;
        }
      } catch {}
    }

    const isFresh = createdAtMs > 0 && (Date.now() - createdAtMs) < 90000;
    const delays = isFresh ? [1500, 3000, 5000] : [];

    if (edgeToken) {
      for (let attempt = 0; attempt <= delays.length; attempt++) {
        try {
          const res = await fetch(key, {
            method: 'GET',
            headers: { Authorization: `Bearer ${edgeToken}` }
          });
          if (res.ok) return await res.blob();
          if (res.status === 404 && attempt < delays.length) {
            await new Promise((r) => setTimeout(r, delays[attempt]));
            continue;
          }
          break;
        } catch {
          if (attempt >= delays.length) break;
        }
      }
    }

    if (firebaseOriginPath) {
      try {
        const fbRes = await fetch(`${firebaseOriginPath}_media/${encodeURIComponent(mediaId)}.json${firebaseQuery}`);
        if (fbRes.ok) {
          const med = await fbRes.json();
          const dUrl = typeof med === 'string' ? med : med?.dataUrl;
          if (dUrl && String(dUrl).startsWith('data:')) {
            const blob = await (await fetch(dUrl)).blob();
            if (blob && blob.size > 0) return blob;
          }
        }
      } catch {}
    }

    throw new Error('Image unavailable');
  },

  async getBlob(mediaId, createdAtMs = 0) {
    if (this.blobCache.has(mediaId)) {
      this._touchLru(mediaId);
      return this.blobCache.get(mediaId);
    }
    if (this.inflight.has(mediaId)) return this.inflight.get(mediaId);

    const p = (async () => {
      const key = this.cacheUrl(mediaId);
      if (typeof caches !== 'undefined') {
        try {
          const cache = await caches.open(IMAGE_CACHE_NAME);
          const hit = await cache.match(key);
          if (hit) {
            const blob = await hit.blob();
            this._storeInRamLru(mediaId, blob);
            return blob;
          }
        } catch {}
      }

      const blob = await this._fetchRemoteBlob(mediaId, createdAtMs);
      await this.putLocal(mediaId, blob);
      return blob;
    })().finally(() => this.inflight.delete(mediaId));

    this.inflight.set(mediaId, p);
    return p;
  },

  async getUrl(mediaId, createdAtMs = 0) {
    if (this.objectUrls.has(mediaId)) {
      this._touchLru(mediaId);
      return this.objectUrls.get(mediaId);
    }
    await this.getBlob(mediaId, createdAtMs);
    return this.objectUrls.get(mediaId);
  },

  // v8.1.11 Fix #3: Prefetch warms ONLY persistent Cache API disk storage — ZERO RAM Blob / ObjectURL bloat!
  async prefetchActive(vouchers = []) {
    if (navigator.onLine === false || typeof caches === 'undefined') return;
    const targets = vouchers.filter((v) => v && !v.used && !v.archived && v.status !== 'failed' && v.status !== 'duplicate_deleted' && (v.storage?.hasDisplayImage || v.imageId));
    const sig = targets.map((v) => v.imageId || v.id).sort().join(',');
    const now = Date.now();
    if (sig === this.lastPrefetchSig && (now - this.lastPrefetchTs) < PREFETCH_MIN_INTERVAL_MS) return;
    this.lastPrefetchSig = sig;
    this.lastPrefetchTs = now;

    const cache = await caches.open(IMAGE_CACHE_NAME).catch(() => null);
    if (!cache) return;
    let idx = 0;
    await Promise.all(Array.from({ length: 3 }, async () => {
      while (idx < targets.length) {
        const v = targets[idx++];
        const id = v.imageId || v.id;
        try {
          const hit = await cache.match(this.cacheUrl(id));
          if (!hit) {
            const blob = await this._fetchRemoteBlob(id, v.createdAtMs || 0);
            await this._putDiskCacheOnly(id, blob);
          }
        } catch {}
      }
    }));
  },

  async evict(mediaId) {
    this.revoke(mediaId);
    this.blobCache.delete(mediaId);
    try {
      if (typeof caches !== 'undefined') {
        const cache = await caches.open(IMAGE_CACHE_NAME);
        await cache.delete(this.cacheUrl(mediaId));
      }
    } catch {}
  },

  revoke(mediaId) {
    const old = this.objectUrls.get(mediaId);
    if (old) { URL.revokeObjectURL(old); this.objectUrls.delete(mediaId); }
  },

  clearRamCache() {
    for (const u of this.objectUrls.values()) { try { URL.revokeObjectURL(u); } catch {} }
    this.objectUrls.clear();
    this.blobCache.clear();
  },

  getDiagStats() {
    return {
      ramBlobs: this.blobCache.size,
      activeObjectUrls: this.objectUrls.size,
      maxRamImages: this.maxRamImages,
      inflightCount: this.inflight.size,
      evictionsCount: this.evictionsCount
    };
  }
};
