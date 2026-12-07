// Pulse Duo v7.5.1
import { KEYS, TRIP_CURRENCIES, TRIP_CATEGORIES, todayISO, getTripDefaultCurrency, formatILS, normTripExpense } from './constants.js';
import { GeminiAIEngine, AI_PROVIDERS } from './nlp-ai.js';
export const BATCH_CONCURRENCY = 2;
export const EDGE_BATCH_CONCURRENCY = 3;
export const MAX_BATCH_FILES = 8;
function hasEdgeGatewayConfigured() {
try { return Boolean((localStorage.getItem(EDGE_URL_LS_KEY) || '').trim()); } catch { return false; }
}
const MEDIA_CACHE_NAME = 'pulse-duo-media-v1';
const PENDING_MEDIA_LS_KEY = 'ra_v68_pending_media';
const EDGE_URL_LS_KEY = 'ra_v72_edge_url';
const EDGE_TOKEN_LS_KEY = 'ra_v72_edge_token';
const GEMINI_VISION_FALLBACKS = [
  'gemini-3-flash-preview',
  'gemini-3.1-flash-lite-preview',
  'gemini-2.5-flash',
  'gemini-flash-latest',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash'
];
const GROQ_VISION_FALLBACKS = [
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'meta-llama/llama-4-maverick-17b-128e-instruct'
];
const _v751VisionModelCache = { gemini: { ts: 0, list: null }, groq: { ts: 0, list: null } };
const CONSUMER_CLUBS = [
'ביחד בשבילך', 'מועדון טוב', 'מצר', 'htzone', 'הייטקזון', 'hot', 'מועדון הוט',
'max', 'מקס', 'ישראכרט', 'כאל', 'cal', 'בהצדעה', 'חבר', 'buyme', 'ביימי',
'פאוורקארד', 'powercard', 'נופשונית', 'שוברים', 'תו הזהב', 'מגה לאן', 'אשמורת', 'קרנות השוטרים'
];
const CANCEL_OR_PURCHASE_CLAUSE_RE = /(?:ניתן\s*לביטול|ביטול\s*(?:חינם|הזמנה|עסקה)?|החזר|תאריך\s*(?:רכישה|הזמנה|הנפקה)|נרכש(?:ה)?\s*ב|cancel(?:lation)?|refund|purchase\s*date|order\s*date|valid\s*from)[^\d]{0,18}\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?/gi;
const NO_EXPIRY_RE = /(?:ללא\s*(?:הגבלת\s*)?(?:תוקף|זמן)|אין\s*(?:הגבלת\s*)?תוקף|לא\s*פג\s*תוקף|no\s*expir|never\s*expires)/i;
function escHtml(s = '') {
return String(s ?? '')
.replace(/&/g, '&amp;')
.replace(/</g, '&lt;')
.replace(/>/g, '&gt;')
.replace(/"/g, '&quot;')
.replace(/'/g, '&#39;');
}
function makeUid(prefix = 'vch') {
return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}
export function resolveVoucherAIKeys(app) {
const keys = { ...(app?.aiKeys || {}) };
try {
const ls = JSON.parse(localStorage.getItem(KEYS.AI_KEYS) || 'null');
if (ls && typeof ls === 'object') {
for (const p of ['gemini', 'groq', 'openrouter']) {
if (!keys[p] && ls[p]) keys[p] = String(ls[p]).trim();
}
}
if (!keys.gemini) {
const leg = app?.geminiKey || localStorage.getItem(KEYS.GEMINI_KEY);
if (leg && String(leg).trim()) keys.gemini = String(leg).trim();
}
} catch {}
return {
gemini: String(keys.gemini || '').trim(),
groq: String(keys.groq || '').trim(),
openrouter: String(keys.openrouter || '').trim()
};
}
export function buildBatchVoucherPrompt() {
return [
'Extract ALL Israeli vouchers / coupons visible in this image as STRICT valid JSON only (no markdown, no prose).',
'There may be 1 voucher OR multiple vouchers/codes in a list inside the same screenshot.',
'Rules:',
'1) Separate the real business (merchant, e.g. "קפה גרג","פלאנט","מקדונלדס","קסטרו") from the consumer club / issuer platform ("ביחד בשבילך","מועדון טוב","מצר","HTZone","Hot","Max","BuyMe"). Put the club name in "notes", NEVER as "merchant" when a real business is present.',
'2) Israeli dates are DD/MM/YYYY or MM/YYYY. Convert ONLY the voucher expiration date to ISO "YYYY-MM-DD" (for MM/YYYY use the last day of that month). NEVER use purchase date, order date, or cancellation deadline as expiryDate.',
'3) Extract numeric ILS value in "amount" (0 if free item / movie ticket without NIS value).',
'4) Extract exact redemption code / barcode digits in "code".',
'5) Copy ONLY the short expiry/cancel date phrase (<=80 chars) into "expiryLine" (never dump full page text).',
'Output schema: {"vouchers":[{"merchant":"","title":"","amount":0,"code":"","expiryDate":"YYYY-MM-DD","notes":""}],"expiryLine":""}'
].join('\n');
}
function parseSingleDateToken(raw = '') {
const s = String(raw || '').trim();
if (!s) return '';
if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
const full = s.match(/(?:^|\D)(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})(?:\D|$)/);
if (full) {
let d = Number(full[1]), m = Number(full[2]), y = Number(full[3]);
if (y < 100) y += 2000;
if (m > 12 && d <= 12) { const tmp = d; d = m; m = tmp; }
if (d >= 1 && d <= 31 && m >= 1 && m <= 12 && y >= 2024 && y <= 2045) {
return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
}
const my = s.match(/(?:^|\D)(\d{1,2})[./-](\d{2,4})(?:\D|$)/);
if (my) {
const m = Number(my[1]);
let y = Number(my[2]);
if (y < 100) y += 2000;
if (m >= 1 && m <= 12 && y >= 2024 && y <= 2045) {
const lastDay = new Date(y, m, 0).getDate();
return `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}
}
return '';
}
export function extractIsraeliExpiryFromText(rawText = '') {
const raw = String(rawText || '');
if (!raw.trim()) return '';
const cleaned = raw.replace(CANCEL_OR_PURCHASE_CLAUSE_RE, ' ');
const strictFull = cleaned.match(/(?:בתוקף\s*(?:למימוש\s*)?עד|תוקף\s*(?:השובר|הקופון|הכרטיס)?\s*(?:עד|[:\-])|למימוש\s*עד|valid\s*(?:until|thru|through|to)|expires?\s*(?:on|by)?|until|exp\.?\s*[:\-])[^\d]{0,18}(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/i);
if (strictFull) {
const iso = parseSingleDateToken(`${strictFull[1]}/${strictFull[2]}/${strictFull[3]}`);
if (iso) return iso;
}
const strictMY = cleaned.match(/(?:בתוקף\s*(?:למימוש\s*)?עד|תוקף\s*(?:השובר|הקופון|הכרטיס)?\s*(?:עד|[:\-])|למימוש\s*עד|valid\s*(?:until|thru|through|to)|expires?\s*(?:on|by)?|until|exp\.?\s*[:\-])[^\d]{0,18}(\d{1,2})[./-](\d{2,4})(?!\s*[./-]\s*\d)/i);
if (strictMY) {
const iso = parseSingleDateToken(`${strictMY[1]}/${strictMY[2]}`);
if (iso) return iso;
}
if (NO_EXPIRY_RE.test(cleaned)) return '';
return '';
}
function isClubOnlyName(name = '') {
const low = String(name || '').trim().toLowerCase();
if (!low) return false;
return CONSUMER_CLUBS.some(c => low === c || low === `מועדון ${c}`);
}
export function normalizeVoucherCandidate(raw = {}, fallbackExpiry = '') {
let merchant = String(raw.merchant || '').trim().slice(0, 60);
let title = String(raw.title || raw.description || '').trim().slice(0, 90);
let notes = String(raw.notes || '').trim().slice(0, 260);
if (merchant && isClubOnlyName(merchant) && title) {
notes = notes ? `${merchant} • ${notes}` : merchant;
merchant = title.slice(0, 60);
title = '';
}
const numAmt = parseReceiptAmount(raw.amount ?? raw.initialAmount ?? '');
const amountAgorot = Number.isFinite(numAmt) && numAmt > 0
? Math.round(numAmt * 100)
: (Number.isFinite(Number(raw.amountAgorot)) ? Math.max(0, Math.round(Number(raw.amountAgorot))) : 0);
const code = String(raw.code || '').trim().slice(0, 80);
let expiryDate = parseSingleDateToken(raw.expiryDate || raw.expiry || '');
if (!expiryDate && fallbackExpiry && /^\d{4}-\d{2}-\d{2}$/.test(fallbackExpiry)) {
expiryDate = fallbackExpiry;
}
return {
merchant,
title: title || (merchant ? '' : 'שובר'),
amountAgorot,
code,
expiryDate,
notes
};
}
export function normalizeVoucherArray(parsed, extraRawText = '') {
if (!parsed || typeof parsed !== 'object') return [];
const rawText = [parsed.expiryLine, parsed.rawText, extraRawText].filter(Boolean).join('\n');
const rescuedExpiry = extractIsraeliExpiryFromText(rawText);
let arr = [];
if (Array.isArray(parsed.vouchers) && parsed.vouchers.length) {
arr = parsed.vouchers;
} else if (Array.isArray(parsed.items) && parsed.items.length) {
arr = parsed.items;
} else if (parsed.merchant || parsed.title || parsed.code || Number(parsed.amount || parsed.initialAmount) > 0) {
arr = [parsed];
}
return arr
.map(v => normalizeVoucherCandidate(v, rescuedExpiry))
.filter(v => v.merchant || v.code || v.amountAgorot > 0 || (v.title && v.title !== 'שובר'));
}
function normCodeKey(code = '') {
return String(code || '').replace(/[\s\-_]/g, '').toLowerCase();
}
function softFingerprint(v = {}) {
const m = String(v.merchant || v.title || '').trim().toLowerCase();
const amt = Number(v.amountAgorot) || 0;
const exp = String(v.expiryDate || '');
if (!m || (!amt && !exp)) return '';
return `${m}|${amt}|${exp}`;
}
export function reconcileBatchVisionResults(geminiParsed = null, groqParsed = null, extraRaw = '') {
const gList = normalizeVoucherArray(geminiParsed, extraRaw);
const qList = normalizeVoucherArray(groqParsed, extraRaw);
if (!gList.length) return qList;
if (!qList.length) return gList;
const primary = gList.length >= qList.length ? gList.map(x => ({ ...x })) : qList.map(x => ({ ...x }));
const secondary = gList.length >= qList.length ? qList : gList;
for (let i = 0; i < primary.length; i++) {
const p = primary[i];
const pCode = normCodeKey(p.code);
const match = (pCode && secondary.find(s => normCodeKey(s.code) === pCode)) || secondary[i];
if (!match) continue;
if (!p.merchant && match.merchant) p.merchant = match.merchant;
if (!p.title && match.title && match.title !== 'שובר') p.title = match.title;
if (!p.amountAgorot && match.amountAgorot) p.amountAgorot = match.amountAgorot;
if (!p.code && match.code) p.code = match.code;
if (!p.expiryDate && match.expiryDate) p.expiryDate = match.expiryDate;
if (!p.notes && match.notes) p.notes = match.notes;
}
return primary;
}
export function detectDuplicateVouchers(candidates = [], existingVouchersMap = {}) {
const existingCodes = new Map();
const existingFpNoCode = new Map();
const existingFpAny = new Map();
for (const v of Object.values(existingVouchersMap || {})) {
if (!v || v.used) continue;
const ck = normCodeKey(v.code);
const label = v.merchant || v.title || 'שובר קיים';
const hasCode = ck.length >= 4;
if (hasCode) existingCodes.set(ck, label);
const fp = softFingerprint(v);
if (fp) {
existingFpAny.set(fp, label);
if (!hasCode) existingFpNoCode.set(fp, label);
}
}
const batchCodes = new Set();
const batchFpNoCode = new Set();
const batchFpAny = new Set();
return candidates.map((item) => {
const ck = normCodeKey(item.code);
const hasCode = ck.length >= 4;
const fp = softFingerprint(item);
let duplicateReason = '';
if (hasCode && existingCodes.has(ck)) {
duplicateReason = `קוד קיים כבר (${existingCodes.get(ck)})`;
} else if (hasCode && batchCodes.has(ck)) {
duplicateReason = 'קוד כפול בתוך הבאץ׳';
} else if (fp) {
if (!hasCode && existingFpAny.has(fp)) {
duplicateReason = `שובר זהה קיים כבר (${existingFpAny.get(fp)})`;
} else if (hasCode && existingFpNoCode.has(fp)) {
duplicateReason = `שובר זהה קיים כבר (${existingFpNoCode.get(fp)})`;
} else if (!hasCode && batchFpAny.has(fp)) {
duplicateReason = 'שובר כפול בתוך הבאץ׳';
} else if (hasCode && batchFpNoCode.has(fp)) {
duplicateReason = 'שובר כפול בתוך הבאץ׳';
}
}
if (hasCode) batchCodes.add(ck);
if (fp) {
batchFpAny.add(fp);
if (!hasCode) batchFpNoCode.add(fp);
}
return {
...item,
duplicateReason,
selected: !duplicateReason
};
});
}
async function compressImageForBatch(app, file) {
if (app?._v70LazyVouchersApi?.compressVoucherImage) {
const res = await app._v70LazyVouchersApi.compressVoucherImage(file, { hdMode: false, batchMode: true });
const storeUrl = res?.dataUrl || res?.storeDataUrl || '';
const scanUrl = res?.scanDataUrl || storeUrl;
if (scanUrl) return { storeDataUrl: storeUrl || scanUrl, scanDataUrl: scanUrl };
}
const objUrl = URL.createObjectURL(file);
try {
const img = await new Promise((resolve, reject) => {
const el = new Image();
el.decoding = 'async';
el.onload = () => resolve(el);
el.onerror = () => reject(new Error('img_decode_error'));
el.src = objUrl;
});
const renderScaled = (maxDim, quality) => {
const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || img.width || 1, img.naturalHeight || img.height || 1));
const w = Math.max(1, Math.round((img.naturalWidth || img.width || 1) * scale));
const h = Math.max(1, Math.round((img.naturalHeight || img.height || 1) * scale));
const canvas = document.createElement('canvas');
canvas.width = w;
canvas.height = h;
try {
const ctx = canvas.getContext('2d');
ctx.fillStyle = '#ffffff';
ctx.fillRect(0, 0, w, h);
ctx.drawImage(img, 0, 0, w, h);
return canvas.toDataURL('image/jpeg', quality);
} finally {
canvas.width = 0;
canvas.height = 0;
}
};
return {
storeDataUrl: renderScaled(1280, 0.78),
scanDataUrl: renderScaled(800, 0.74)
};
} finally {
try { URL.revokeObjectURL(objUrl); } catch {}
}
}
function splitDataUrl(dataUrl = '') {
const m = String(dataUrl).match(/^data:([^;]+);base64,(.+)$/);
if (!m) return { mimeType: 'image/jpeg', base64Data: '' };
return { mimeType: m[1] || 'image/jpeg', base64Data: m[2] || '' };
}
async function fetchJsonWithTimeout(url, options = {}, ms = 14000, externalSignal = null) {
const ctrl = new AbortController();
const t = setTimeout(() => ctrl.abort(), ms);
let onExt = null;
if (externalSignal) {
if (externalSignal.aborted) {
clearTimeout(t);
const e = new Error('Aborted');
e.name = 'AbortError';
throw e;
}
onExt = () => ctrl.abort();
externalSignal.addEventListener('abort', onExt, { once: true });
}
try {
return await fetch(url, { ...options, signal: ctrl.signal });
} finally {
clearTimeout(t);
if (externalSignal && onExt) externalSignal.removeEventListener('abort', onExt);
}
}
async function discoverDirectGeminiVisionModels(apiKey, signal = null) {
  const now = Date.now();
  if (_v751VisionModelCache.gemini.list && (now - _v751VisionModelCache.gemini.ts) < 600000) {
    return _v751VisionModelCache.gemini.list;
  }
  const scored = [];
  const scoreId = (id = '') => {
    const s = String(id || '').toLowerCase();
    if (!s.startsWith('gemini-') || /(embedding|aqa|imagen|veo|tts|audio|robotics|computer-use|deep-research|live)/.test(s)) return -1;
    let sc = 0;
    if (/gemini-3(\.\d+)?-flash/.test(s)) sc += 130;
    else if (/gemini-3/.test(s)) sc += 105;
    else if (/gemini-2\.5-flash/.test(s)) sc += 95;
    else if (s === 'gemini-flash-latest') sc += 90;
    else if (/gemini-2\.0-flash/.test(s)) sc += 50;
    else return -1;
    if (/flash-lite/.test(s)) sc -= 4;
    if (/pro/.test(s)) sc -= 20;
    return sc;
  };
  try {
    const stored = GeminiAIEngine?.discoveredCache?.models || GeminiAIEngine?.loadStoredModels?.() || [];
    for (const m of stored) {
      const id = String(m?.id || m || '').replace(/^models\//, '').trim();
      const sc = scoreId(id);
      if (sc > 0) scored.push({ id, sc });
    }
  } catch {}
  if (!scored.length) {
    try {
      const res = await fetchJsonWithTimeout(
        `https://generativelanguage.googleapis.com/v1beta/models?pageSize=100&key=${encodeURIComponent(apiKey)}`,
        { method: 'GET' }, 4000, signal
      );
      if (res?.ok) {
        const data = await res.json();
        for (const m of (data?.models || [])) {
          if (!Array.isArray(m?.supportedGenerationMethods) || !m.supportedGenerationMethods.includes('generateContent')) continue;
          const id = String(m.name || '').replace(/^models\//, '').trim();
          const sc = scoreId(id);
          if (sc > 0) scored.push({ id, sc });
        }
      }
    } catch {}
  }
  scored.sort((a, b) => b.sc - a.sc);
  const out = [];
  const seen = new Set();
  for (const x of scored) { if (!seen.has(x.id)) { seen.add(x.id); out.push(x.id); } }
  for (const fb of GEMINI_VISION_FALLBACKS) { if (!seen.has(fb)) { seen.add(fb); out.push(fb); } }
  const finalList = out.slice(0, 5);
  if (scored.length) _v751VisionModelCache.gemini = { ts: now, list: finalList };
  return finalList;
}

async function discoverDirectGroqVisionModels(apiKey, signal = null) {
  const now = Date.now();
  if (_v751VisionModelCache.groq.list && (now - _v751VisionModelCache.groq.ts) < 600000) {
    return _v751VisionModelCache.groq.list;
  }
  const scored = [];
  try {
    const res = await fetchJsonWithTimeout(
      'https://api.groq.com/openai/v1/models',
      { method: 'GET', headers: { Authorization: `Bearer ${apiKey}` } }, 4000, signal
    );
    if (res?.ok) {
      const data = await res.json();
      for (const m of (data?.data || [])) {
        if (m?.active === false) continue;
        const id = String(m?.id || '').trim();
        const s = id.toLowerCase();
        if (!id || /(whisper|tts|orpheus|playai|guard|safeguard|embed|rerank|compound)/.test(s)) continue;
        if (/llama-4-scout/.test(s)) scored.push({ id, sc: 120 });
        else if (/llama-4-maverick/.test(s)) scored.push({ id, sc: 110 });
        else if (/(llama-4|vision|pixtral|qwen.*vl|multimodal)/.test(s)) scored.push({ id, sc: 90 });
      }
    }
  } catch {}
  scored.sort((a, b) => b.sc - a.sc);
  const out = [];
  const seen = new Set();
  for (const x of scored) { if (!seen.has(x.id)) { seen.add(x.id); out.push(x.id); } }
  for (const fb of GROQ_VISION_FALLBACKS) { if (!seen.has(fb)) { seen.add(fb); out.push(fb); } }
  const finalList = out.slice(0, 4);
  if (scored.length) _v751VisionModelCache.groq = { ts: now, list: finalList };
  return finalList;
}

async function callGeminiVisionFallbackChain(apiKey, mimeType, base64Data, prompt, signal = null) {
  const models = await discoverDirectGeminiVisionModels(apiKey, signal);
  let lastErr = '';
  for (const model of models) {
    if (signal?.aborted) throw new Error('cancelled');
    const modes = [{ noThink: false, noJson: false }, { noThink: true, noJson: false }, { noThink: true, noJson: true }];
    for (const mode of modes) {
      try {
        const genCfg = { temperature: 0.1, maxOutputTokens: 1400 };
        if (!mode.noJson) genCfg.responseMimeType = 'application/json';
        if (!mode.noThink) {
          if (/gemini-3/i.test(model)) genCfg.thinkingConfig = { thinkingLevel: 'minimal' };
          else if (/gemini-2\.5-flash/i.test(model)) genCfg.thinkingConfig = { thinkingBudget: 0 };
        }
        const res = await fetchJsonWithTimeout(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [
                { inlineData: { mimeType, data: base64Data } },
                { text: prompt }
              ] }],
              generationConfig: genCfg
            })
          },
          16000,
          signal
        );
        if (!res.ok) {
          lastErr = `Gemini HTTP ${res.status} (${model})`;
          if (res.status === 400 && !mode.noJson) continue;
          if (res.status === 401 || res.status === 403) return { parsed: null, error: lastErr };
          break;
        }
        const data = await res.json();
        const parts = data?.candidates?.[0]?.content?.parts || [];
        const txt = parts.filter(p => !p.thought).map(p => p.text || '').join('\n').trim();
        if (txt) {
          const parsed = GeminiAIEngine.extractJSON(txt);
          if (parsed && typeof parsed === 'object') return { parsed, error: '' };
          lastErr = 'Gemini JSON לא תקין';
        }
        break;
      } catch (e) {
        if (signal?.aborted) throw e;
        lastErr = String(e?.message || 'Gemini err');
        break;
      }
    }
  }
  return { parsed: null, error: lastErr };
}

async function callGroqVisionFallbackChain(apiKey, mimeType, base64Data, prompt, signal = null) {
  const endpoint = AI_PROVIDERS?.groq?.endpoint || 'https://api.groq.com/openai/v1/chat/completions';
  const models = await discoverDirectGroqVisionModels(apiKey, signal);
  let lastErr = '';
  for (const model of models) {
    if (signal?.aborted) throw new Error('cancelled');
    for (const useJsonFmt of [true, false]) {
      try {
        const payload = {
          model,
          temperature: 0.1,
          max_tokens: 1400,
          messages: [{
            role: 'user',
            content: [
              { type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64Data}` } },
              { type: 'text', text: prompt }
            ]
          }]
        };
        if (useJsonFmt) payload.response_format = { type: 'json_object' };
        const res = await fetchJsonWithTimeout(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify(payload)
        }, 15000, signal);
        if (!res.ok) {
          lastErr = `Groq HTTP ${res.status} (${model})`;
          if (res.status === 400 && useJsonFmt) continue;
          if (res.status === 401 || res.status === 403) return { parsed: null, error: lastErr };
          break;
        }
        const data = await res.json();
        const txt = data?.choices?.[0]?.message?.content || '';
        if (txt) {
          const parsed = GeminiAIEngine.extractJSON(txt);
          if (parsed && typeof parsed === 'object') return { parsed, error: '' };
          lastErr = 'Groq JSON לא תקין';
        }
        break;
      } catch (e) {
        if (signal?.aborted) throw e;
        lastErr = String(e?.message || 'Groq err');
        break;
      }
    }
  }
  return { parsed: null, error: lastErr };
}

async function scanSingleImageVision(app, scanDataUrl, signal = null) {
const { mimeType, base64Data } = splitDataUrl(scanDataUrl);
if (!base64Data) throw new Error('empty_image');
const prompt = buildBatchVoucherPrompt();
let edgeUrl = '';
let edgeToken = '';
try {
edgeUrl = (localStorage.getItem(EDGE_URL_LS_KEY) || '').trim().replace(/\/$/, '');
edgeToken = (localStorage.getItem(EDGE_TOKEN_LS_KEY) || '').trim();
} catch {}
let edgeErr = '';
if (edgeUrl) {
try {
const res = await fetchJsonWithTimeout(`${edgeUrl}/ai/parallel-vision`, {
method: 'POST',
headers: {
'Content-Type': 'application/json',
...(edgeToken ? { Authorization: `Bearer ${edgeToken}` } : {})
},
body: JSON.stringify({ mimeType, base64Data, prompt, multiVoucher: true, maxTokens: 1600, budgetMs: 22000 })
      }, 26000, signal);
if (res.ok) {
const data = await res.json();
app?._recordEdgeVisionTelemetry?.(data);
if (Array.isArray(data.vouchers) && data.vouchers.length) {
return data.vouchers.map(v => normalizeVoucherCandidate(v, data.rescuedExpiry || ''));
}
return reconcileBatchVisionResults(data.gemini?.parsed, data.groq?.parsed, data.rescuedExpiry || '');
}
edgeErr = `Edge HTTP ${res.status}`;
} catch (e) {
if (signal?.aborted) throw e;
edgeErr = String(e?.message || 'Edge err');
}
}
const keys = resolveVoucherAIKeys(app);
if (!keys.gemini && !keys.groq) {
throw new Error(edgeErr || 'חסר מפתח Gemini או Groq בהגדרות AI (או שער Edge)');
}
let gemRes = { parsed: null, error: '' };
let groqRes = { parsed: null, error: '' };
if (keys.gemini) {
gemRes = await callGeminiVisionFallbackChain(keys.gemini, mimeType, base64Data, prompt, signal);
}
const gemList = normalizeVoucherArray(gemRes.parsed);
if (gemList.length) return gemList;
if (keys.groq) {
groqRes = await callGroqVisionFallbackChain(keys.groq, mimeType, base64Data, prompt, signal);
}
const merged = reconcileBatchVisionResults(gemRes.parsed, groqRes.parsed);
if (!merged.length && !gemRes.parsed && !groqRes.parsed) {
const errMsg = [edgeErr, gemRes.error, groqRes.error].filter(Boolean).join(' • ');
if (errMsg) throw new Error(errMsg);
}
return merged;
}
function createPrecompressQueue(app, files, signal) {
const cache = new Map();
const prefetch = (i) => {
if (i < 0 || i >= files.length || cache.has(i) || signal?.aborted) return;
const p = compressImageForBatch(app, files[i]).catch((e) => ({ __err: e }));
cache.set(i, p);
};
return {
prefetch,
async take(i) {
prefetch(i);
prefetch(i + 1);
const res = await cache.get(i);
cache.delete(i);
if (res && res.__err) throw res.__err;
return res;
}
};
}
export async function scanVoucherBatch(app, fileList, onProgress = null, signal = null) {
const files = Array.from(fileList || []).slice(0, MAX_BATCH_FILES);
const total = files.length;
const effConcurrency = hasEdgeGatewayConfigured() ? EDGE_BATCH_CONCURRENCY : BATCH_CONCURRENCY;
let completed = 0;
const rawItems = [];
const errors = [];
const fileStatuses = files.map((f, i) => ({ idx: i, name: f.name || `תמונה ${i + 1}`, state: 'scanning' }));
const precompress = createPrecompressQueue(app, files, signal);
for (let p = 0; p < Math.min(effConcurrency, total); p++) precompress.prefetch(p);
let cursor = 0;
const worker = async () => {
while (cursor < files.length) {
if (signal?.aborted) return;
const idx = cursor++;
const file = files[idx];
try {
const { storeDataUrl, scanDataUrl } = await precompress.take(idx);
if (signal?.aborted) return;
const extracted = await scanSingleImageVision(app, scanDataUrl, signal);
if (signal?.aborted) return;
const imageId = makeUid('img');
fileStatuses[idx].state = 'done';
if (!extracted.length) {
rawItems.push({
tempId: makeUid('tmp'),
sourceIdx: idx,
fileName: file.name || `תמונה ${idx + 1}`,
imageId,
storeDataUrl,
merchant: '',
title: 'שובר (לעריכה ידנית)',
amountAgorot: 0,
code: '',
expiryDate: '',
notes: ''
});
} else {
extracted.forEach((v, subIdx) => {
rawItems.push({
tempId: makeUid('tmp'),
sourceIdx: idx,
subIdx,
fileName: file.name || `תמונה ${idx + 1}`,
imageId,
storeDataUrl,
...v
});
});
}
} catch (err) {
if (signal?.aborted || err?.name === 'AbortError' || err?.message === 'cancelled') return;
fileStatuses[idx].state = 'err';
errors.push({ fileName: file.name || `תמונה ${idx + 1}`, message: String(err?.message || 'שגיאת סריקה') });
} finally {
completed++;
if (!signal?.aborted && typeof onProgress === 'function') {
try { onProgress({ completed, total, foundCount: rawItems.length, fileStatuses: fileStatuses.slice() }); } catch {}
}
}
}
};
const workers = Array.from({ length: Math.min(effConcurrency, total) }, () => worker());
await Promise.all(workers);
rawItems.sort((a, b) => (a.sourceIdx - b.sourceIdx) || ((a.subIdx || 0) - (b.subIdx || 0)));
const items = detectDuplicateVouchers(rawItems, app?.vouchersMap || {});
return { items, errors, totalImages: total, cancelled: Boolean(signal?.aborted) };
}
async function saveMediaLocallyAndCloud(app, imageId, dataUrl) {
if (!imageId || !dataUrl) return { ok: false, auth: false };
if (typeof window !== 'undefined' && 'caches' in window) {
try {
const c = await caches.open(MEDIA_CACHE_NAME);
await c.put(
`https://pulse-duo.local/media/${encodeURIComponent(imageId)}`,
new Response(dataUrl, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
);
} catch {}
}
const base = app?.cloud?.base;
if (!base) return { ok: false, auth: false };
try {
const res = await fetchJsonWithTimeout(`${base}_media/${encodeURIComponent(imageId)}.json`, {
method: 'PUT',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify({ dataUrl, updatedAt: new Date().toISOString() })
}, 15000);
if (res && (res.status === 401 || res.status === 403)) {
app._vchMediaAuthBlocked = true;
try {
const arr = JSON.parse(localStorage.getItem(PENDING_MEDIA_LS_KEY) || '[]');
if (Array.isArray(arr) && !arr.includes(imageId)) {
arr.push(imageId);
localStorage.setItem(PENDING_MEDIA_LS_KEY, JSON.stringify(arr));
}
} catch {}
return { ok: false, auth: true };
}
if (res && res.ok) {
app._vchMediaAuthBlocked = false;
return { ok: true, auth: false };
}
} catch {}
try {
const arr = JSON.parse(localStorage.getItem(PENDING_MEDIA_LS_KEY) || '[]');
if (Array.isArray(arr) && !arr.includes(imageId)) {
arr.push(imageId);
localStorage.setItem(PENDING_MEDIA_LS_KEY, JSON.stringify(arr));
}
} catch {}
return { ok: false, auth: false };
}
export async function commitBatchVouchers(app, items = []) {
const selected = items.filter(it => it && it.selected);
if (!selected.length) return { savedCount: 0, cloudSynced: false, mediaSynced: 0, mediaAuthBlocked: false };
const nowIso = new Date().toISOString();
const actor = app?.user === 'adi' ? 'adi' : 'ronen';
if (!app.vouchersMap) app.vouchersMap = {};
const uniqueImages = new Map();
const firebasePatch = {};
const savedVouchers = [];
for (const it of selected) {
const amtAg = Math.max(0, Math.round(Number(it.amountAgorot) || 0));
const merchant = String(it.merchant || '').trim().slice(0, 60);
const title = String(it.title || '').trim().slice(0, 90) || (merchant ? '' : 'שובר');
const clean = {
id: makeUid('vch'),
merchant,
title,
amountAgorot: amtAg,
initialAmountAgorot: amtAg,
redemptions: [],
code: String(it.code || '').trim().slice(0, 80),
expiryDate: parseSingleDateToken(it.expiryDate || ''),
notes: String(it.notes || '').trim().slice(0, 260),
imageId: String(it.imageId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
isTravelPass: Boolean(it.isTravelPass),
tripId: String(it.tripId || '').slice(0, 64),
used: false,
usedAt: '',
addedBy: actor,
createdAt: nowIso,
updatedAt: nowIso
};
app.vouchersMap[clean.id] = clean;
firebasePatch[clean.id] = clean;
savedVouchers.push(clean);
if (clean.imageId && it.storeDataUrl && !uniqueImages.has(clean.imageId)) {
uniqueImages.set(clean.imageId, it.storeDataUrl);
}
}
app.logAudit?.('הוסיף/ה באץ׳ שוברים (AI)', `${savedVouchers.length} שוברים`);
app.saveLocal?.('vouchers', 'audit');
app.renderMainPreservingFocus?.();
app.refreshPeekIfOpen?.();
let cloudSynced = false;
const base = app?.cloud?.base;
if (base) {
savedVouchers.forEach(v => app.cloud?.markLocalWrite?.('vouchers', v.id, v.updatedAt));
try {
const res = await fetchJsonWithTimeout(`${base}/vouchers.json`, {
method: 'PATCH',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify(firebasePatch)
}, 10000);
if (app.cloud?.isAuthStatus?.(res.status)) {
app.cloud.handleAuthFailure?.();
savedVouchers.forEach(v => app.cloud?.enqueueWrite?.('vouchers', v.id, v));
} else if (!res.ok) {
throw new Error(`HTTP ${res.status}`);
} else {
cloudSynced = true;
}
} catch {
savedVouchers.forEach(v => app.cloud?.atomicWrite?.('vouchers', v.id, v));
}
}
let mediaSynced = 0;
let mediaAuthBlocked = false;
const imgEntries = Array.from(uniqueImages.entries());
for (let i = 0; i < imgEntries.length; i += BATCH_CONCURRENCY) {
const chunk = imgEntries.slice(i, i + BATCH_CONCURRENCY);
const resList = await Promise.all(chunk.map(([id, url]) => saveMediaLocallyAndCloud(app, id, url)));
mediaSynced += resList.filter(r => r.ok).length;
if (resList.some(r => r.auth)) mediaAuthBlocked = true;
}
if (mediaAuthBlocked) app.renderMainPreservingFocus?.();
return { savedCount: savedVouchers.length, cloudSynced, mediaSynced, mediaAuthBlocked };
}
function openBatchQuickZoom(dataUrl, title = 'צילום מקור') {
if (typeof document === 'undefined' || !dataUrl) return;
const old = document.getElementById('v73-batch-zoom');
if (old) old.remove();
const wrap = document.createElement('div');
wrap.id = 'v73-batch-zoom';
wrap.className = 'v73-zoom-backdrop';
wrap.innerHTML = `
    <div class="v73-zoom-head">
      <strong class="truncate" style="font-size:14px">🔍 ${escHtml(title || 'צילום מקור')}</strong>
      <button type="button" id="v73-zoom-close" class="close-btn" style="background:rgba(255,255,255,0.16);color:#fff" aria-label="סגור">✕</button>
    </div>
    <div class="v73-zoom-stage">
      <img src="${dataUrl}" alt="" class="v73-zoom-img" id="v73-zoom-img" />
    </div>
  `;
const close = () => {
document.removeEventListener('keydown', onEsc);
wrap.remove();
};
const onEsc = (e) => { if (e.key === 'Escape') close(); };
document.addEventListener('keydown', onEsc);
wrap.querySelector('#v73-zoom-close')?.addEventListener('click', close);
const img = wrap.querySelector('#v73-zoom-img');
img?.addEventListener('click', (e) => {
e.stopPropagation();
img.classList.toggle('is-zoomed');
});
wrap.addEventListener('click', (e) => {
if (e.target === wrap || e.target.classList.contains('v73-zoom-stage')) close();
});
document.body.appendChild(wrap);
}
export function openBatchVoucherModal(app) {
if (typeof document === 'undefined') return;
const existing = document.getElementById('v72-batch-vouchers-modal');
if (existing) existing.remove();
let batchState = {
stage: 'pick',
items: [],
errors: [],
markAllTravelPass: app?.voucherFilterExpiry === 'travel_pass',
progress: { completed: 0, total: 0, foundCount: 0, fileStatuses: [] }
};
let activeScanCtrl = null;
const overlay = document.createElement('div');
overlay.id = 'v72-batch-vouchers-modal';
overlay.className = 'sheet-backdrop';
overlay.style.zIndex = '98';
const onKeyDown = (e) => {
if (e.key === 'Escape' && !document.getElementById('v73-batch-zoom')) closeModal();
};
const closeModal = () => {
if (activeScanCtrl) { try { activeScanCtrl.abort(); } catch {} activeScanCtrl = null; }
document.getElementById('v73-batch-zoom')?.remove();
document.removeEventListener('keydown', onKeyDown);
overlay.remove();
if (typeof app?.recoverIOSViewport === 'function') app.recoverIOSViewport(true); else if (!app?.sheet && !app?.peekActive) { document.body.classList.remove('modal-open'); document.body.style.top = ''; }
};
if (typeof app?.lockScrollForOverlay === 'function') app.lockScrollForOverlay(); else document.body.classList.add('modal-open');
document.addEventListener('keydown', onKeyDown);
const updateScanningProgressInPlace = (p) => {
const pct = p.total ? Math.round((p.completed / p.total) * 100) : 0;
const bar = overlay.querySelector('#v72-batch-prog-bar');
const txt = overlay.querySelector('#v72-batch-prog-text');
const chips = overlay.querySelector('#v73-scan-chips');
if (bar) bar.style.width = `${pct}%`;
if (txt) txt.textContent = `הושלמו ${p.completed} מתוך ${p.total} תמונות • זוהו ${p.foundCount} שוברים`;
if (chips && Array.isArray(p.fileStatuses)) {
chips.innerHTML = p.fileStatuses.map((fs, i) => {
const cls = fs.state === 'done' ? 'is-done' : fs.state === 'err' ? 'is-err' : '';
const ico = fs.state === 'done' ? '✅' : fs.state === 'err' ? '⚠️' : '⏳';
return `<span class="v73-scan-chip ${cls}">${ico} תמונה ${i + 1}</span>`;
}).join('');
}
};
const renderModal = () => {
const selCount = batchState.items.filter(x => x.selected).length;
const dupCount = batchState.items.filter(x => x.duplicateReason).length;
const allSelected = batchState.items.length > 0 && selCount === batchState.items.length;
let bodyHtml = '';
if (batchState.stage === 'pick') {
bodyHtml = `
        <div style="text-align:center;padding:14px 6px">
          <div style="font-size:34px;margin-bottom:6px">📚🎟️</div>
          <div style="font-size:15px;font-weight:900;color:var(--text-1);margin-bottom:6px">סריקת כמה שוברים במכה (עד ${MAX_BATCH_FILES} תמונות)</div>
          <div style="font-size:12px;color:var(--text-2);line-height:1.5;margin-bottom:12px">
            בחר כמה צילומי מסך מהגלריה יחד — וגם צילום אחד עם רשימת קופונים מתפצל אוטומטית עם בדיקת כפילויות חכמה.
          </div>
          <label class="v67-ce-rec-box" style="margin-bottom:12px;text-align:right">
            <input type="checkbox" id="v73-batch-travel-pass" ${batchState.markAllTravelPass ? 'checked' : ''} style="width:17px;height:17px;accent-color:#0284c7;flex-shrink:0" />
            <span>✈️ סמן ככרטיסי טיול (Boarding Pass / רכבת / מלון לאופליין)</span>
          </label>
          <label class="btn-primary" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:12px 20px;font-size:14px;cursor:pointer;width:100%">
            <span>📸 בחר תמונות מהגלריה</span>
            <input id="v72-batch-file-input" type="file" accept="image/*" multiple class="hidden" />
          </label>
        </div>
      `;
} else if (batchState.stage === 'scanning') {
const { completed, total, foundCount, fileStatuses } = batchState.progress;
const pct = total ? Math.round((completed / total) * 100) : 0;
bodyHtml = `
        <div style="text-align:center;padding:20px 8px">
          <div style="font-size:20px;font-weight:900;color:var(--indigo);margin-bottom:6px">⚡ סורק שוברים במקביל...</div>
          <div id="v72-batch-prog-text" style="font-size:13px;font-weight:800;color:var(--text-1);margin-bottom:10px">הושלמו ${completed} מתוך ${total} תמונות • זוהו ${foundCount} שוברים</div>
          <div style="height:8px;background:var(--bg-elev);border:1px solid var(--border);border-radius:99px;overflow:hidden;margin:0 auto;max-width:280px">
            <div id="v72-batch-prog-bar" style="height:100%;width:${pct}%;background:var(--indigo);transition:width .25s ease"></div>
          </div>
          <div id="v73-scan-chips" class="v73-scan-chips">
            ${(fileStatuses || []).map((_, i) => `<span class="v73-scan-chip">⏳ תמונה ${i + 1}</span>`).join('')}
          </div>
          <div style="font-size:11.5px;color:var(--text-2);margin-top:10px">עובד ב-${hasEdgeGatewayConfigured() ? EDGE_BATCH_CONCURRENCY : BATCH_CONCURRENCY} ערוצים במקביל עם דחיסה מקדימה (Edge מהיר)</div>
        </div>
      `;
} else if (batchState.stage === 'review') {
const rows = batchState.items.map((it, idx) => `
        <div class="v72-batch-card ${it.duplicateReason ? 'is-dup' : ''}" data-bidx="${idx}">
          <div class="v72-batch-card-head">
            <input type="checkbox" class="v72-b-sel" data-idx="${idx}" ${it.selected ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--indigo);flex-shrink:0" />
            ${it.storeDataUrl ? `<button type="button" class="v72-batch-thumb-btn" data-zoom-idx="${idx}" title="לחץ להגדלת הצילום"><img src="${it.storeDataUrl}" alt="" class="v72-batch-thumb" /></button>` : ''}
            <div class="truncate" style="flex:1;min-width:0;font-size:12.5px;font-weight:900;color:var(--text-1)">${escHtml(it.merchant || it.title || 'שובר חדש')}</div>
            ${it.duplicateReason ? `<span class="v72-batch-dup-pill">⚠️ ${escHtml(it.duplicateReason)}</span>` : ''}
          </div>
          <div class="v72-batch-grid-main">
            <input type="text" class="field field-sm v72-b-field" data-idx="${idx}" data-field="merchant" value="${escHtml(it.merchant)}" placeholder="שם העסק" />
            <input type="number" step="0.01" inputmode="decimal" class="field field-sm mono v72-b-field" data-idx="${idx}" data-field="amount" value="${it.amountAgorot ? (it.amountAgorot / 100) : ''}" placeholder="₪ סכום" />
          </div>
          <div class="v72-batch-grid-sub">
            <input type="text" class="field field-sm mono v72-b-field" data-idx="${idx}" data-field="code" value="${escHtml(it.code)}" placeholder="קוד מימוש" dir="ltr" />
            <input type="date" class="field field-sm mono v72-b-field" data-idx="${idx}" data-field="expiryDate" value="${escHtml(it.expiryDate)}" />
          </div>
        </div>
      `).join('');
bodyHtml = `
        <div style="font-size:12px;color:var(--text-2);display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap">
          <span>זוהו <strong style="color:var(--text-1)">${batchState.items.length}</strong> שוברים${dupCount ? ` (${dupCount} כפולים סוננו)` : ''} • גע בתמונה לזום</span>
          <div style="display:flex;gap:6px;align-items:center">
            ${batchState.items.length ? `<button type="button" id="v72-batch-toggle-all" class="mini-act">${allSelected ? 'נקה בחירה' : 'בחר הכל'}</button>` : ''}
            <button type="button" id="v72-batch-rescan" class="mini-act indigo">+ בחר אחרות</button>
          </div>
        </div>
        <div class="v72-batch-list">${rows || '<div style="text-align:center;padding:18px;color:var(--text-2);font-weight:700">לא זוהו שוברים בתמונות שנבחרו</div>'}</div>
        ${batchState.errors.length ? `<div style="font-size:11.5px;color:var(--rose);font-weight:800">⚠️ ${batchState.errors.length} תמונות נכשלו: ${escHtml(batchState.errors[0].message)}</div>` : ''}
        <div class="v73-batch-footer">
          <button type="button" id="v72-batch-commit" class="btn-emerald" ${selCount ? '' : 'disabled'} style="width:100%;padding:12px;font-size:14px;opacity:${selCount ? 1 : .45}">✓ שמור ${selCount} שוברים בענן</button>
        </div>
      `;
}
overlay.innerHTML = `
      <div class="sheet-panel">
        <div class="sheet-head">
          <strong style="font-size:16px">📚 סריקת באץ׳ שוברים (v7.5.1)</strong>
          <button type="button" id="v72-batch-close" class="close-btn" aria-label="סגור">✕</button>
        </div>
        ${bodyHtml}
      </div>
    `;
overlay.querySelector('#v72-batch-close')?.addEventListener('click', closeModal);
overlay.querySelector('#v73-batch-travel-pass')?.addEventListener('change', (ev) => {
batchState.markAllTravelPass = Boolean(ev.target.checked);
});
const fileInput = overlay.querySelector('#v72-batch-file-input');
if (fileInput) {
fileInput.addEventListener('change', async (ev) => {
const files = ev.target.files;
if (!files || !files.length) return;
if (files.length > MAX_BATCH_FILES) {
app?.toast?.(`נבחרו ${files.length} תמונות — סורק את ${MAX_BATCH_FILES} הראשונות לשמירה על יציבות האייפון`, 'amber');
}
if (activeScanCtrl) { try { activeScanCtrl.abort(); } catch {} }
activeScanCtrl = new AbortController();
const sig = activeScanCtrl.signal;
const count = Math.min(files.length, MAX_BATCH_FILES);
batchState.stage = 'scanning';
batchState.progress = {
completed: 0,
total: count,
foundCount: 0,
fileStatuses: Array.from({ length: count }, (_, i) => ({ idx: i, name: files[i]?.name || `תמונה ${i + 1}`, state: 'scanning' }))
};
renderModal();
const res = await scanVoucherBatch(app, files, (p) => {
batchState.progress = p;
if (!sig.aborted) updateScanningProgressInPlace(p);
}, sig);
if (sig.aborted || res.cancelled) return;
activeScanCtrl = null;
const activeTripId = app?.activeTrip?.id || '';
batchState.items = res.items.map(it => ({
...it,
isTravelPass: Boolean(batchState.markAllTravelPass || it.isTravelPass),
tripId: batchState.markAllTravelPass ? activeTripId : ''
}));
batchState.errors = res.errors;
batchState.stage = 'review';
renderModal();
});
}
overlay.querySelector('#v72-batch-rescan')?.addEventListener('click', () => {
batchState = { stage: 'pick', items: [], errors: [], markAllTravelPass: batchState.markAllTravelPass, progress: { completed: 0, total: 0, foundCount: 0, fileStatuses: [] } };
renderModal();
});
overlay.querySelector('#v72-batch-toggle-all')?.addEventListener('click', () => {
const nextVal = !allSelected;
batchState.items.forEach(it => { it.selected = nextVal; });
renderModal();
});
overlay.querySelectorAll('[data-zoom-idx]').forEach(btn => {
btn.addEventListener('click', () => {
const it = batchState.items[Number(btn.dataset.zoomIdx)];
if (it?.storeDataUrl) openBatchQuickZoom(it.storeDataUrl, it.merchant || it.title || 'צילום שובר');
});
});
overlay.querySelectorAll('.v72-b-sel').forEach(chk => {
chk.addEventListener('change', (ev) => {
const idx = Number(ev.target.dataset.idx);
if (batchState.items[idx]) {
batchState.items[idx].selected = ev.target.checked;
const btn = overlay.querySelector('#v72-batch-commit');
const c = batchState.items.filter(x => x.selected).length;
if (btn) { btn.textContent = `✓ שמור ${c} שוברים בענן`; btn.disabled = !c; btn.style.opacity = c ? '1' : '.45'; }
}
});
});
overlay.querySelectorAll('.v72-b-field').forEach(inp => {
inp.addEventListener('input', (ev) => {
const idx = Number(ev.target.dataset.idx);
const field = ev.target.dataset.field;
const item = batchState.items[idx];
if (!item) return;
if (field === 'amount') {
const n = parseFloat(ev.target.value);
item.amountAgorot = Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
} else {
item[field] = ev.target.value;
}
});
});
overlay.querySelector('#v72-batch-commit')?.addEventListener('click', async (ev) => {
const btn = ev.currentTarget;
btn.disabled = true;
btn.textContent = '⏳ שומר שוברים ותמונות...';
const out = await commitBatchVouchers(app, batchState.items);
closeModal();
if (out.mediaAuthBlocked) {
app?.toast?.(`🎟️ נשמרו ${out.savedCount} שוברים, אך Firebase חסם את _media — עדכן Rules לסנכרון התמונות`, 'amber', null, 7500);
} else if (out.cloudSynced) {
app?.toast?.(`🎟️ נשמרו ${out.savedCount} שוברים בענן בהצלחה!`, 'emerald');
} else {
app?.toast?.(`💾 נשמרו ${out.savedCount} שוברים מקומית (יסונכרנו לענן בחיבור)`, 'amber');
}
});
};
overlay.addEventListener('click', (ev) => {
if (ev.target === overlay) closeModal();
});
document.body.appendChild(overlay);
renderModal();
}
export function parseReceiptAmount(raw = '') {
let s = String(raw ?? '').trim().replace(/[^\d.,]/g, '');
if (!s) return 0;
const hasComma = s.includes(',');
const hasDot = s.includes('.');
if (hasComma && hasDot) {
if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
s = s.replace(/\./g, '').replace(',', '.');
} else {
s = s.replace(/,/g, '');
}
} else if (hasComma) {
if (/,\d{1,2}$/.test(s) && s.indexOf(',') === s.lastIndexOf(',')) {
s = s.replace(',', '.');
} else {
s = s.replace(/,/g, '');
}
} else if (hasDot) {
if (s.indexOf('.') !== s.lastIndexOf('.') || /^[1-9]\d{0,2}\.\d{3}$/.test(s)) {
s = s.replace(/\./g, '');
}
}
const num = Number(s);
return Number.isFinite(num) && num > 0 ? Math.round((num + Number.EPSILON) * 100) / 100 : 0;
}
export function buildBatchReceiptPrompt(defaultCurrency = 'EUR') {
return [
'Extract travel receipt / bill expense details from this photo as STRICT valid JSON only (no markdown, no prose).',
`Default currency if unclear: "${defaultCurrency}".`,
'Rules:',
'1) Extract final GRAND TOTAL paid (including tax/service) in numeric "amount" (use dot decimal, e.g. 42.5).',
'2) Identify ISO currency code in "currency" (EUR, USD, GBP, ILS, CHF, HUF, CZK, PLN, RON, TRY, AED, THB, JPY, CAD, AUD).',
'3) Identify business / restaurant / store name in "merchant".',
'4) Classify "category" strictly as one of: "food","coffee","transport","attractions","stay","shopping","other".',
'5) Extract receipt date in ISO "YYYY-MM-DD" (leave empty string if unreadable).',
'Output schema: {"receipts":[{"merchant":"","amount":0,"currency":"' + defaultCurrency + '","date":"YYYY-MM-DD","category":"food","notes":""}]}'
].join('\n');
}
export function normalizeReceiptCandidate(raw = {}, defaultCurrency = 'EUR', fallbackDate = '') {
const merchant = String(raw.merchant || raw.title || raw.vendor || '').trim().slice(0, 70);
const amount = parseReceiptAmount(raw.amount ?? raw.total ?? '');
const rawCurr = String(raw.currency || defaultCurrency || 'EUR').trim().toUpperCase();
const currency = TRIP_CURRENCIES[rawCurr] ? rawCurr : (TRIP_CURRENCIES[defaultCurrency] ? defaultCurrency : 'EUR');
const rawCat = String(raw.category || 'other').trim().toLowerCase();
const category = TRIP_CATEGORIES[rawCat] ? rawCat : 'other';
const date = parseSingleDateToken(raw.date || '') || fallbackDate || todayISO(0);
const notes = String(raw.notes || '').trim().slice(0, 200);
return { merchant, amount, currency, date, category, notes };
}
export function normalizeReceiptArray(parsed, defaultCurrency = 'EUR', fallbackDate = '') {
if (!parsed || typeof parsed !== 'object') return [];
let arr = [];
if (Array.isArray(parsed.receipts) && parsed.receipts.length) arr = parsed.receipts;
else if (Array.isArray(parsed.expenses) && parsed.expenses.length) arr = parsed.expenses;
else if (parsed.merchant || parseReceiptAmount(parsed.amount ?? parsed.total ?? '') > 0) arr = [parsed];
return arr
.map(r => normalizeReceiptCandidate(r, defaultCurrency, fallbackDate))
.filter(r => r.merchant || r.amount > 0);
}
async function scanSingleReceiptVision(app, scanDataUrl, defaultCurrency = 'EUR', signal = null) {
const { mimeType, base64Data } = splitDataUrl(scanDataUrl);
if (!base64Data) throw new Error('empty_image');
const prompt = buildBatchReceiptPrompt(defaultCurrency);
let edgeUrl = '';
let edgeToken = '';
try {
edgeUrl = (localStorage.getItem(EDGE_URL_LS_KEY) || '').trim().replace(/\/$/, '');
edgeToken = (localStorage.getItem(EDGE_TOKEN_LS_KEY) || '').trim();
} catch {}
let edgeErr = '';
if (edgeUrl) {
try {
const res = await fetchJsonWithTimeout(`${edgeUrl}/ai/parallel-vision`, {
method: 'POST',
headers: {
'Content-Type': 'application/json',
...(edgeToken ? { Authorization: `Bearer ${edgeToken}` } : {})
},
body: JSON.stringify({ mimeType, base64Data, prompt, mode: 'travel_receipt', defaultCurrency, maxTokens: 800, budgetMs: 18000 })
      }, 22000, signal);
if (res.ok) {
const data = await res.json();
app?._recordEdgeVisionTelemetry?.(data);
if (Array.isArray(data.receipts) && data.receipts.length) {
return data.receipts.map(r => normalizeReceiptCandidate(r, defaultCurrency));
}
const gL = normalizeReceiptArray(data.gemini?.parsed, defaultCurrency);
if (gL.length) return gL;
return normalizeReceiptArray(data.groq?.parsed, defaultCurrency);
}
edgeErr = `Edge HTTP ${res.status}`;
} catch (e) {
if (signal?.aborted) throw e;
edgeErr = String(e?.message || 'Edge err');
}
}
const keys = resolveVoucherAIKeys(app);
if (!keys.gemini && !keys.groq) {
throw new Error(edgeErr || 'חסר מפתח Gemini או Groq בהגדרות AI (או שער Edge)');
}
let gemRes = { parsed: null, error: '' };
let groqRes = { parsed: null, error: '' };
if (keys.gemini) {
gemRes = await callGeminiVisionFallbackChain(keys.gemini, mimeType, base64Data, prompt, signal);
const gl = normalizeReceiptArray(gemRes.parsed, defaultCurrency);
if (gl.length) return gl;
}
if (keys.groq) {
groqRes = await callGroqVisionFallbackChain(keys.groq, mimeType, base64Data, prompt, signal);
const ql = normalizeReceiptArray(groqRes.parsed, defaultCurrency);
if (ql.length) return ql;
}
const errMsg = [edgeErr, gemRes.error, groqRes.error].filter(Boolean).join(' • ');
if (errMsg && !gemRes.parsed && !groqRes.parsed) throw new Error(errMsg);
return [];
}
function getRateToIls(app, currency = 'EUR') {
const c = String(currency || 'ILS').toUpperCase();
if (c === 'ILS') return 1;
const cached = Number(app?.fxCache?.rates?.[c]);
if (Number.isFinite(cached) && cached > 0) return cached;
return Number(TRIP_CURRENCIES[c]?.fallback) || 1;
}
export async function commitBatchTravelReceipts(app, trip, items = [], opts = {}) {
const selected = items.filter(it => it && it.selected && Number(it.amount) > 0);
if (!selected.length || !trip?.id) return { savedCount: 0, cloudSynced: false, mediaSynced: 0 };
const nowIso = new Date().toISOString();
const actor = opts.paidBy === 'adi' ? 'adi' : (opts.paidBy === 'ronen' ? 'ronen' : (app?.user === 'adi' ? 'adi' : 'ronen'));
const payMethod = ['personal', 'joint_card', 'shared_pool', 'personal_cash'].includes(opts.paymentMethod) ? opts.paymentMethod : 'personal';
if (!app.tripExpensesMap) app.tripExpensesMap = {};
const firebasePatch = {};
const saved = [];
const uniqueImages = new Map();
for (const it of selected) {
const curr = TRIP_CURRENCIES[it.currency] ? it.currency : (getTripDefaultCurrency(trip) || 'EUR');
const rate = getRateToIls(app, curr);
const amt = Math.round((Number(it.amount) + Number.EPSILON) * 100) / 100;
const ilsAgorot = Math.round(amt * rate * 100);
const rawRec = {
id: makeUid('texp'),
tripId: trip.id,
title: String(it.merchant || TRIP_CATEGORIES[it.category]?.label || 'הוצאת טיול').trim().slice(0, 90),
originalAmount: amt,
currency: curr,
rateToILS: rate,
rateDate: app?.fxCache?.date || todayISO(0),
amountAgorot: ilsAgorot,
category: TRIP_CATEGORIES[it.category] ? it.category : 'other',
paidBy: actor,
paymentMethod: payMethod,
splitType: 'equal',
entryType: 'expense',
date: /^\d{4}-\d{2}-\d{2}$/.test(String(it.date || '')) ? String(it.date) : todayISO(0),
notes: String(it.notes || '').trim().slice(0, 200),
imageId: String(it.imageId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
createdAt: nowIso,
updatedAt: nowIso
};
const clean = typeof normTripExpense === 'function'
? { ...normTripExpense(rawRec, actor), imageId: rawRec.imageId }
: rawRec;
app.tripExpensesMap[clean.id] = clean;
firebasePatch[clean.id] = clean;
saved.push(clean);
if (clean.imageId && it.storeDataUrl && !uniqueImages.has(clean.imageId)) {
uniqueImages.set(clean.imageId, it.storeDataUrl);
}
}
app.logAudit?.('סריקת באץ׳ קבלות חו״ל (AI)', `${saved.length} הוצאות ל-${trip.name || 'טיול'}`);
app.saveLocal?.('trip_expenses', 'audit');
app.renderMainPreservingFocus?.();
app.refreshPeekIfOpen?.();
let cloudSynced = false;
const base = app?.cloud?.base;
if (base) {
saved.forEach(e => app.cloud?.markLocalWrite?.('trip_expenses', e.id, e.updatedAt));
try {
const res = await fetchJsonWithTimeout(`${base}/trip_expenses.json`, {
method: 'PATCH',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify(firebasePatch)
}, 10000);
if (app.cloud?.isAuthStatus?.(res.status)) {
app.cloud.handleAuthFailure?.();
saved.forEach(e => app.cloud?.enqueueWrite?.('trip_expenses', e.id, e));
} else if (!res.ok) {
throw new Error(`HTTP ${res.status}`);
} else {
cloudSynced = true;
}
} catch {
saved.forEach(e => app.cloud?.atomicWrite?.('trip_expenses', e.id, e));
}
}
let mediaSynced = 0;
const imgEntries = Array.from(uniqueImages.entries());
for (let i = 0; i < imgEntries.length; i += BATCH_CONCURRENCY) {
const chunk = imgEntries.slice(i, i + BATCH_CONCURRENCY);
const resList = await Promise.all(chunk.map(([id, url]) => saveMediaLocallyAndCloud(app, id, url)));
mediaSynced += resList.filter(r => r.ok).length;
}
return { savedCount: saved.length, cloudSynced, mediaSynced };
}
export function openBatchTravelReceiptsModal(app) {
if (typeof document === 'undefined') return;
const trip = (app?.currentTripId && app?.tripsMap?.[app.currentTripId]) || app?.activeTrip || (app?.tripsList || []).find(t => t.status !== 'archived');
if (!trip) {
app?.toast?.('פתח או הפעל טיול לפני סריקת קבלות חו״ל ✈️', 'amber');
return;
}
const existing = document.getElementById('v73-batch-receipts-modal');
if (existing) existing.remove();
const defCurr = getTripDefaultCurrency(trip) || trip.currency || 'EUR';
const defaultPm = trip.cashMode === 'shared_pool' ? 'shared_pool' : 'personal';
let state = {
stage: 'pick',
items: [],
errors: [],
paidBy: app?.user === 'adi' ? 'adi' : 'ronen',
paymentMethod: defaultPm,
progress: { completed: 0, total: 0, foundCount: 0, fileStatuses: [] }
};
let activeCtrl = null;
const overlay = document.createElement('div');
overlay.id = 'v73-batch-receipts-modal';
overlay.className = 'sheet-backdrop';
overlay.style.zIndex = '98';
const onKeyDown = (e) => {
if (e.key === 'Escape' && !document.getElementById('v73-batch-zoom')) closeModal();
};
const closeModal = () => {
if (activeCtrl) { try { activeCtrl.abort(); } catch {} activeCtrl = null; }
document.getElementById('v73-batch-zoom')?.remove();
document.removeEventListener('keydown', onKeyDown);
overlay.remove();
if (typeof app?.recoverIOSViewport === 'function') app.recoverIOSViewport(true); else if (!app?.sheet && !app?.peekActive) { document.body.classList.remove('modal-open'); document.body.style.top = ''; }
};
if (typeof app?.lockScrollForOverlay === 'function') app.lockScrollForOverlay(); else document.body.classList.add('modal-open');
document.addEventListener('keydown', onKeyDown);
const updateScanProgress = (p) => {
const pct = p.total ? Math.round((p.completed / p.total) * 100) : 0;
const bar = overlay.querySelector('#v73-rec-prog-bar');
const txt = overlay.querySelector('#v73-rec-prog-text');
const chips = overlay.querySelector('#v73-rec-chips');
if (bar) bar.style.width = `${pct}%`;
if (txt) txt.textContent = `הושלמו ${p.completed} מתוך ${p.total} קבלות • זוהו ${p.foundCount} הוצאות`;
if (chips && Array.isArray(p.fileStatuses)) {
chips.innerHTML = p.fileStatuses.map((fs, i) => {
const cls = fs.state === 'done' ? 'is-done' : fs.state === 'err' ? 'is-err' : '';
const ico = fs.state === 'done' ? '✅' : fs.state === 'err' ? '⚠️' : '⏳';
return `<span class="v73-scan-chip ${cls}">${ico} קבלה ${i + 1}</span>`;
}).join('');
}
};
const renderModal = () => {
const selItems = state.items.filter(x => x.selected && Number(x.amount) > 0);
const totalIlsAg = selItems.reduce((acc, it) => acc + Math.round((Number(it.amount) || 0) * getRateToIls(app, it.currency) * 100), 0);
let bodyHtml = '';
if (state.stage === 'pick') {
bodyHtml = `
        <div style="text-align:center;padding:14px 6px">
          <div style="font-size:34px;margin-bottom:6px">🧾✈️</div>
          <div style="font-size:15px;font-weight:900;color:var(--text-1);margin-bottom:6px">באץ׳ קבלות ל-${escHtml(trip.name || 'טיול')} (${escHtml(defCurr)})</div>
          <div style="font-size:12px;color:var(--text-2);line-height:1.5;margin-bottom:14px">
            צלם או בחר עד ${MAX_BATCH_FILES} קבלות בסוף יום הטיול — ה-AI מזהה סכום, מטבע, תאריך וקטגוריה וממיר אוטומטית לשקלים לפי השער היומי.
          </div>
          <label class="btn-primary" style="display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:12px 20px;font-size:14px;cursor:pointer;width:100%;background:linear-gradient(135deg,#0284c7,#4f46e5)">
            <span>📸 בחר צילומי קבלות מהגלריה</span>
            <input id="v73-rec-file-input" type="file" accept="image/*" multiple class="hidden" />
          </label>
        </div>
      `;
} else if (state.stage === 'scanning') {
const { completed, total, foundCount, fileStatuses } = state.progress;
const pct = total ? Math.round((completed / total) * 100) : 0;
bodyHtml = `
        <div style="text-align:center;padding:20px 8px">
          <div style="font-size:20px;font-weight:900;color:var(--indigo);margin-bottom:6px">⚡ מפענח קבלות חו״ל במקביל...</div>
          <div id="v73-rec-prog-text" style="font-size:13px;font-weight:800;color:var(--text-1);margin-bottom:10px">הושלמו ${completed} מתוך ${total} קבלות • זוהו ${foundCount} הוצאות</div>
          <div style="height:8px;background:var(--bg-elev);border:1px solid var(--border);border-radius:99px;overflow:hidden;margin:0 auto;max-width:280px">
            <div id="v73-rec-prog-bar" style="height:100%;width:${pct}%;background:#0284c7;transition:width .25s ease"></div>
          </div>
          <div id="v73-rec-chips" class="v73-scan-chips">
            ${(fileStatuses || []).map((_, i) => `<span class="v73-scan-chip">⏳ קבלה ${i + 1}</span>`).join('')}
          </div>
        </div>
      `;
} else if (state.stage === 'review') {
const currOpts = Object.keys(TRIP_CURRENCIES).map(c => `<option value="${c}">${c}</option>`).join('');
const catOpts = Object.entries(TRIP_CATEGORIES).map(([k, v]) => `<option value="${k}">${v.icon || ''} ${escHtml(v.label || k)}</option>`).join('');
const rows = state.items.map((it, idx) => {
const ilsAg = Math.round((Number(it.amount) || 0) * getRateToIls(app, it.currency) * 100);
return `
          <div class="v72-batch-card">
            <div class="v72-batch-card-head">
              <input type="checkbox" class="v73-r-sel" data-idx="${idx}" ${it.selected ? 'checked' : ''} style="width:18px;height:18px;accent-color:#0284c7;flex-shrink:0" />
              ${it.storeDataUrl ? `<button type="button" class="v72-batch-thumb-btn" data-rzoom-idx="${idx}" title="לחץ להגדלת הקבלה"><img src="${it.storeDataUrl}" alt="" class="v72-batch-thumb" /></button>` : ''}
              <div class="truncate" data-rmerch-idx="${idx}" style="flex:1;min-width:0;font-size:12.5px;font-weight:900;color:var(--text-1)">${escHtml(it.merchant || 'קבלה')}</div>
              <span class="mono" data-rils-idx="${idx}" style="font-size:11.5px;font-weight:900;color:var(--emerald)">≈ ${formatILS(ilsAg)}</span>
            </div>
            <div class="v72-batch-grid-main">
              <input type="text" class="field field-sm v73-r-field" data-idx="${idx}" data-field="merchant" value="${escHtml(it.merchant)}" placeholder="בית עסק / מסעדה" />
              <input type="number" step="0.01" inputmode="decimal" class="field field-sm mono v73-r-field" data-idx="${idx}" data-field="amount" value="${it.amount || ''}" placeholder="סכום" />
            </div>
            <div class="v72-batch-grid-sub">
              <select class="field field-sm v73-r-field" data-idx="${idx}" data-field="category">${catOpts.replace(`value="${it.category}"`, `value="${it.category}" selected`)}</select>
              <select class="field field-sm mono v73-r-field" data-idx="${idx}" data-field="currency">${currOpts.replace(`value="${it.currency}"`, `value="${it.currency}" selected`)}</select>
            </div>
          </div>
        `;
}).join('');
bodyHtml = `
        <div class="v73-trip-bar">
          <select id="v73-rec-paidby" class="field field-sm">
            <option value="ronen" ${state.paidBy === 'ronen' ? 'selected' : ''}>👨🏻‍💻 שולם ע״י רונן</option>
            <option value="adi" ${state.paidBy === 'adi' ? 'selected' : ''}>👩🏻 שולם ע״י עדי</option>
          </select>
          <select id="v73-rec-pm" class="field field-sm">
            <option value="personal" ${state.paymentMethod === 'personal' ? 'selected' : ''}>💳 כרטיס אישי</option>
            <option value="joint_card" ${state.paymentMethod === 'joint_card' ? 'selected' : ''}>🏦 אשראי משותף</option>
            <option value="shared_pool" ${state.paymentMethod === 'shared_pool' ? 'selected' : ''}>💵 קופת מזומן</option>
            <option value="personal_cash" ${state.paymentMethod === 'personal_cash' ? 'selected' : ''}>👛 מזומן אישי</option>
          </select>
        </div>
        <div class="v72-batch-list">${rows || '<div style="text-align:center;padding:18px;color:var(--text-2);font-weight:700">לא זוהו סכומים בקבלות שנבחרו</div>'}</div>
        ${state.errors.length ? `<div style="font-size:11.5px;color:var(--rose);font-weight:800">⚠️ ${state.errors.length} קבלות נכשלו: ${escHtml(state.errors[0].message)}</div>` : ''}
        <div class="v73-batch-footer">
          <button type="button" id="v73-rec-commit" class="btn-emerald" ${selItems.length ? '' : 'disabled'} style="width:100%;padding:12px;font-size:14px;opacity:${selItems.length ? 1 : .45}">✓ שמור ${selItems.length} הוצאות לטיול (${formatILS(totalIlsAg)})</button>
        </div>
      `;
}
overlay.innerHTML = `
      <div class="sheet-panel">
        <div class="sheet-head">
          <strong style="font-size:16px">🧾 באץ׳ קבלות חו״ל (${escHtml(trip.name || 'טיול')})</strong>
          <button type="button" id="v73-rec-close" class="close-btn" aria-label="סגור">✕</button>
        </div>
        ${bodyHtml}
      </div>
    `;
overlay.querySelector('#v73-rec-close')?.addEventListener('click', closeModal);
const fIn = overlay.querySelector('#v73-rec-file-input');
if (fIn) {
fIn.addEventListener('change', async (ev) => {
const rawFiles = ev.target.files;
if (!rawFiles || !rawFiles.length) return;
if (rawFiles.length > MAX_BATCH_FILES) {
app?.toast?.(`נבחרו ${rawFiles.length} קבלות — סורק את ${MAX_BATCH_FILES} הראשונות לשמירה על יציבות האייפון`, 'amber');
}
const files = Array.from(rawFiles).slice(0, MAX_BATCH_FILES);
if (activeCtrl) { try { activeCtrl.abort(); } catch {} }
activeCtrl = new AbortController();
const sig = activeCtrl.signal;
const fileStatuses = files.map((f, i) => ({ idx: i, name: f.name || `קבלה ${i + 1}`, state: 'scanning' }));
state.stage = 'scanning';
state.progress = { completed: 0, total: files.length, foundCount: 0, fileStatuses };
renderModal();
const effConc = hasEdgeGatewayConfigured() ? EDGE_BATCH_CONCURRENCY : BATCH_CONCURRENCY;
const precompress = createPrecompressQueue(app, files, sig);
for (let p = 0; p < Math.min(effConc, files.length); p++) precompress.prefetch(p);
let cursor = 0, completed = 0;
const rawItems = [], errors = [];
const worker = async () => {
while (cursor < files.length) {
if (sig.aborted) return;
const idx = cursor++;
const file = files[idx];
try {
const { storeDataUrl, scanDataUrl } = await precompress.take(idx);
if (sig.aborted) return;
const extracted = await scanSingleReceiptVision(app, scanDataUrl, defCurr, sig);
if (sig.aborted) return;
const imageId = makeUid('img');
fileStatuses[idx].state = 'done';
if (!extracted.length) {
rawItems.push({ sourceIdx: idx, imageId, storeDataUrl, merchant: '', amount: 0, currency: defCurr, date: todayISO(0), category: 'other', notes: '', selected: true });
} else {
extracted.forEach(r => rawItems.push({ sourceIdx: idx, imageId, storeDataUrl, ...r, selected: r.amount > 0 }));
}
} catch (err) {
if (sig.aborted || err?.name === 'AbortError') return;
fileStatuses[idx].state = 'err';
errors.push({ fileName: file.name || `קבלה ${idx + 1}`, message: String(err?.message || 'שגיאת סריקה') });
} finally {
completed++;
if (!sig.aborted) updateScanProgress({ completed, total: files.length, foundCount: rawItems.length, fileStatuses: fileStatuses.slice() });
}
}
};
await Promise.all(Array.from({ length: Math.min(effConc, files.length) }, () => worker()));
if (sig.aborted) return;
activeCtrl = null;
rawItems.sort((a, b) => a.sourceIdx - b.sourceIdx);
state.items = rawItems;
state.errors = errors;
state.stage = 'review';
renderModal();
});
}
overlay.querySelector('#v73-rec-paidby')?.addEventListener('change', (ev) => { state.paidBy = ev.target.value; });
overlay.querySelector('#v73-rec-pm')?.addEventListener('change', (ev) => { state.paymentMethod = ev.target.value; });
overlay.querySelectorAll('[data-rzoom-idx]').forEach(btn => {
btn.addEventListener('click', () => {
const it = state.items[Number(btn.dataset.rzoomIdx)];
if (it?.storeDataUrl) openBatchQuickZoom(it.storeDataUrl, it.merchant || 'קבלה');
});
});
const refreshRecCommitBtn = (changedIdx = -1) => {
if (changedIdx >= 0 && state.items[changedIdx]) {
const it = state.items[changedIdx];
const ilsAg = Math.round((Number(it.amount) || 0) * getRateToIls(app, it.currency) * 100);
const badge = overlay.querySelector(`[data-rils-idx="${changedIdx}"]`);
if (badge) badge.textContent = `≈ ${formatILS(ilsAg)}`;
const mEl = overlay.querySelector(`[data-rmerch-idx="${changedIdx}"]`);
if (mEl) mEl.textContent = it.merchant || 'קבלה';
}
const sel = state.items.filter(x => x.selected && Number(x.amount) > 0);
const tot = sel.reduce((acc, it) => acc + Math.round((Number(it.amount) || 0) * getRateToIls(app, it.currency) * 100), 0);
const btn = overlay.querySelector('#v73-rec-commit');
if (btn) {
btn.textContent = `✓ שמור ${sel.length} הוצאות לטיול (${formatILS(tot)})`;
btn.disabled = !sel.length;
btn.style.opacity = sel.length ? '1' : '.45';
}
};
overlay.querySelectorAll('.v73-r-sel').forEach(chk => {
chk.addEventListener('change', (ev) => {
const idx = Number(ev.target.dataset.idx);
const it = state.items[idx];
if (it) { it.selected = ev.target.checked; refreshRecCommitBtn(idx); }
});
});
overlay.querySelectorAll('.v73-r-field').forEach(inp => {
const evt = inp.tagName === 'SELECT' ? 'change' : 'input';
inp.addEventListener(evt, (ev) => {
const idx = Number(ev.target.dataset.idx);
const it = state.items[idx];
if (!it) return;
const f = ev.target.dataset.field;
if (f === 'amount') {
it.amount = parseReceiptAmount(ev.target.value);
} else {
it[f] = ev.target.value;
}
refreshRecCommitBtn(idx);
});
});
overlay.querySelector('#v73-rec-commit')?.addEventListener('click', async (ev) => {
const btn = ev.currentTarget;
btn.disabled = true;
btn.textContent = '⏳ שומר קבלות לטיול...';
const out = await commitBatchTravelReceipts(app, trip, state.items, { paidBy: state.paidBy, paymentMethod: state.paymentMethod });
closeModal();
app?.toast?.(`🧾 נשמרו ${out.savedCount} הוצאות ל-${trip.name || 'טיול'}${out.cloudSynced ? ' בענן!' : ' (אופליין — יסונכרן ב-Wi-Fi)'}`, 'emerald');
});
};
overlay.addEventListener('click', (ev) => { if (ev.target === overlay) closeModal(); });
document.body.appendChild(overlay);
renderModal();
}
export function runBatchTravelReceiptSelfTest() {
const sample = {
receipts: [
{ merchant: 'Hotel Sorrento', amount: '1.250,50', currency: 'EUR', date: '19/12/2026', category: 'stay' },
{ merchant: 'Taverna Limassol', amount: '48,50', currency: 'EUR', date: '19/12/2026', category: 'food' },
{ merchant: 'NYC Steakhouse', amount: '1,250.50', currency: 'usd', date: '2026-12-19', category: 'food' },
{ merchant: 'Coffee Island', amount: 9.2, currency: 'eur', date: '2026-12-19', category: 'coffee' }
]
};
const arr = normalizeReceiptArray(sample, 'EUR', '2026-12-19');
const euroThousandsOk = arr[0]?.amount === 1250.5 && arr[0]?.currency === 'EUR';
const euroCommaOk = arr[1]?.amount === 48.5 && arr[1]?.date === '2026-12-19';
const usThousandsOk = arr[2]?.amount === 1250.5 && arr[2]?.currency === 'USD';
const simpleOk = arr[3]?.amount === 9.2 && arr[3]?.category === 'coffee';
return { pass: Boolean(arr.length === 4 && euroThousandsOk && euroCommaOk && usThousandsOk && simpleOk), count: arr.length, euroThousandsOk, euroCommaOk, usThousandsOk };
}
export function runBatchVoucherSelfTest(app = null) {
const sample = {
vouchers: [
{ merchant: 'ביחד בשבילך', title: 'פלאנט חיפה זוגי', amount: 78, code: 'PL-99881', expiryDate: '' },
{ merchant: 'ביחד בשבילך', title: 'פלאנט חיפה זוגי', amount: 78, code: 'PL-99882', expiryDate: '' },
{ merchant: 'קפה גרג', title: 'ארוחת בוקר זוגית', amount: 119, code: 'GR-44110', expiryDate: '31/03/2027' }
],
rawText: 'תאריך רכישה 03/12/2026 ניתן לביטול עד 17/12/2026 בתוקף למימוש עד 31/05/2027'
};
const norm = normalizeVoucherArray(sample);
const clubFixed = norm[0]?.merchant === 'פלאנט חיפה זוגי' && norm[0]?.notes.includes('ביחד בשבילך');
const dateRescued = norm[0]?.expiryDate === '2027-05-31' && norm[2]?.expiryDate === '2027-03-31';
const duped = detectDuplicateVouchers(norm, {
v1: { id: 'v1', merchant: 'קפה גרג', code: 'gr44110', amountAgorot: 11900, used: false }
});
const distinctCodesKept = !duped[0].duplicateReason && duped[0].selected && !duped[1].duplicateReason && duped[1].selected;
const dupCaught = Boolean(duped[2].duplicateReason) && !duped[2].selected;
const testKeys = resolveVoucherAIKeys({ aiKeys: { gemini: 'test_g', groq: 'test_q' } });
const keysFnOk = testKeys.gemini === 'test_g' && testKeys.groq === 'test_q';
return {
pass: Boolean(norm.length === 3 && clubFixed && dateRescued && distinctCodesKept && dupCaught && keysFnOk),
count: norm.length,
clubFixed,
dateRescued,
distinctCodesKept,
dupCaught,
keysFnOk
};
}
