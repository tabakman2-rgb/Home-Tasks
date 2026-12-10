// Pulse Duo v7.9.5 — Unified Client Config, Safe Zero-Setup Edge Auto-Discovery & Helpers
export const APP_VERSION = '7.9.5';
export const IMAGE_CACHE_NAME = 'pulse-duo-media-v1';
export const ZOMBIE_TIMEOUT_MS = 45 * 1000;
export const DEFAULT_EDGE_URL = 'https://pulse-duo-edge.tabakman2.workers.dev';

export const STRIP_CVV_RE = /(?:(?:cvv2?|cvc2?|cid|pin(?:\s*code)?|קוד\s*(?:אבטחה|אימות|סודי|מימוש\s*משני))\s*[:\-–#]?\s*\d{3,4}|(?:^|[|•,\n])\s*\d{3,4}\s*[:\-–#]?\s*(?:cvv2?|cvc2?|cid|קוד\s*(?:אבטחה|אימות|סודי)))\s*[|•,\-–]?\s*/gi;

export function sanitizeRtdbKey(raw = '') {
  return String(raw || '').trim().toUpperCase().replace(/[.#$\[\]\/\s\-]/g, '_').slice(0, 120);
}

export function stripCvvMentionsClient(text = '') {
  return String(text || '')
    .replace(STRIP_CVV_RE, '')
    .replace(/^[\s|•,\-–]+|[\s|•,\-–]+$/g, '')
    .trim();
}

export function formatCardDisplay(code = '') {
  const s = String(code || '').trim();
  const digits = s.replace(/\D/g, '');
  if (digits.length === 16 && digits === s.replace(/\s+/g, '')) {
    return digits.replace(/(.{4})/g, '$1 ').trim();
  }
  return s;
}

export function formatBytesMB(bytes = 0) {
  const n = Number(bytes) || 0;
  if (n < 1024 * 1024) return `${Math.max(0, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function escapeHtml(str = '') {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function todayLocalISO() {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

// Fix #5: Reject non-Worker URLs (Firebase, ntfy, Google/Groq APIs) during auto-discovery
export function isValidEdgeUrl(raw = '') {
  const s = String(raw || '').trim();
  if (!s) return false;
  try {
    const u = new URL(s);
    const isLocal = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && isLocal)) return false;
    if (/(?:firebaseio\.com|firebasedatabase\.app|ntfy\.sh|googleapis\.com|api\.groq\.com|openrouter\.ai|github\.io)$/i.test(u.hostname)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function getPulseConfig() {
  const app = window.app || null;
  const activeUser = ((app && app.user) || localStorage.getItem('ra_user_v2') || 'ronen').toLowerCase() === 'adi' ? 'adi' : 'ronen';
  const rawCloud = String((app && app.cloud?.base) || (app && app.cloudUrl) || localStorage.getItem('ra_cloud_url_v2') || '').trim();
  const secret = String((app && app.cloudSecret) || localStorage.getItem('ra_v6_cloud_secret') || '').trim();

  let firebaseOriginPath = '';
  let firebaseQuery = '';
  if (rawCloud) {
    try {
      const parsed = new URL(rawCloud);
      let path = parsed.pathname.replace(/\.json$/i, '').replace(/\/+$/, '');
      if (!path || path === '/') path = '/ronen_adi_v4';
      if (secret && !path.includes(secret)) path = `${path}_${secret}`;
      firebaseOriginPath = `${parsed.origin}${path}`;
      firebaseQuery = parsed.search || '';
    } catch {
      let clean = rawCloud.replace(/\.json$/i, '').replace(/\/+$/, '');
      if (secret && !clean.includes(secret)) clean = `${clean}_${secret}`;
      firebaseOriginPath = clean;
    }
  }

  let edgeUrl = '';
  let edgeToken = '';

  const pickExplicitEdgeFields = (obj) => {
    if (!obj || typeof obj !== 'object') return;
    const u = obj.edgeUrl || obj.edgeWorkerUrl || obj.workerUrl || obj.cfEdgeUrl || '';
    if (!edgeUrl && isValidEdgeUrl(u)) edgeUrl = String(u).trim();
    const t = obj.edgeToken || obj.edgeAuthToken || obj.workerToken || obj.cfEdgeToken || '';
    if (!edgeToken && typeof t === 'string' && t.trim()) edgeToken = t.trim();
  };

  const pickDedicatedEdgeObj = (obj) => {
    if (!obj || typeof obj !== 'object') return;
    pickExplicitEdgeFields(obj);
    if (!edgeUrl && isValidEdgeUrl(obj.url)) edgeUrl = String(obj.url).trim();
    const t = obj.authToken || obj.token || '';
    if (!edgeToken && typeof t === 'string' && t.trim()) edgeToken = t.trim();
  };

  // 1. Live window.app (explicit fields on app/settings; dedicated fields on edgeCfg/edge)
  if (app) {
    pickExplicitEdgeFields(app.settings);
    pickDedicatedEdgeObj(app.edgeCfg);
    pickDedicatedEdgeObj(app.edge);
    if (!edgeUrl && isValidEdgeUrl(app.edgeUrl)) edgeUrl = app.edgeUrl.trim();
    if (!edgeToken && typeof app.edgeToken === 'string' && app.edgeToken.trim()) edgeToken = app.edgeToken.trim();
  }

  // 2. Known dedicated Edge localStorage JSON keys
  for (const k of ['ra_v72_edge_cfg', 'ra_v72_edge', 'ra_v75_edge_cfg', 'ra_edge_cfg']) {
    try { pickDedicatedEdgeObj(JSON.parse(localStorage.getItem(k) || 'null')); } catch {}
  }

  // 3. General settings object (ONLY explicit edge* fields, never generic url/token!)
  try { pickExplicitEdgeFields(JSON.parse(localStorage.getItem('ra_v4_settings') || 'null')); } catch {}

  // 4. Defensive scan across remaining ra_* keys ONLY for edge/worker keys (strictly excluding push/vapid/firebase/ai keys)
  if (!edgeToken) {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || '';
        if (!/^ra_/i.test(k)) continue;
        if (!/(?:edge|worker)/i.test(k)) continue;
        if (/(?:push|vapid|sub|firebase|cloud|ntfy|gemini|groq|snap)/i.test(k)) continue;
        const val = localStorage.getItem(k) || '';
        if (val.startsWith('{')) {
          try { pickDedicatedEdgeObj(JSON.parse(val)); } catch {}
        } else if (/token/i.test(k) && val.trim().length >= 8) {
          edgeToken = edgeToken || val.trim();
        } else if (/url/i.test(k) && isValidEdgeUrl(val)) {
          edgeUrl = edgeUrl || val.trim();
        }
      }
    } catch {}
  }

  const overrideUrl = (localStorage.getItem('ra_v78_edge_url') || '').trim();
  const v72Url = (localStorage.getItem('ra_v72_edge_url') || '').trim();
  const rawEdgeUrl = (localStorage.getItem('ra_edge_url') || '').trim();

  edgeUrl = (
    (isValidEdgeUrl(overrideUrl) ? overrideUrl : '') ||
    (isValidEdgeUrl(edgeUrl) ? edgeUrl : '') ||
    (isValidEdgeUrl(v72Url) ? v72Url : '') ||
    (isValidEdgeUrl(rawEdgeUrl) ? rawEdgeUrl : '') ||
    DEFAULT_EDGE_URL
  ).replace(/\/+$/, '');

  edgeToken = (
    localStorage.getItem('ra_v78_edge_token') ||
    edgeToken ||
    localStorage.getItem('ra_v72_edge_token') ||
    localStorage.getItem('ra_edge_token') ||
    ''
  ).trim();

  return { activeUser, firebaseOriginPath, firebaseQuery, edgeUrl, edgeToken };
}

export function saveEdgeOverrides({ edgeUrl, edgeToken }) {
  if (edgeUrl !== undefined) {
    const clean = String(edgeUrl || '').trim().replace(/\/+$/, '');
    if (clean && isValidEdgeUrl(clean)) localStorage.setItem('ra_v78_edge_url', clean);
    else if (!clean) localStorage.removeItem('ra_v78_edge_url');
  }
  if (edgeToken !== undefined) {
    const cleanTok = String(edgeToken || '').trim();
    if (cleanTok) localStorage.setItem('ra_v78_edge_token', cleanTok);
    else localStorage.removeItem('ra_v78_edge_token');
  }
}

export async function rtdbFetch(relPath, method = 'GET', body = null) {
  const { firebaseOriginPath, firebaseQuery } = getPulseConfig();
  if (!firebaseOriginPath) throw new Error('כתובת Firebase אינה מוגדרת');
  const basePath = relPath.startsWith('_')
    ? `${firebaseOriginPath}${relPath}.json`
    : `${firebaseOriginPath}/${relPath.replace(/^\/+/, '')}.json`;
  const url = `${basePath}${firebaseQuery}`;
  const opts = { method };
  if (body !== null && method !== 'DELETE') {
    opts.headers = { 'Content-Type': 'application/json' };
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`Firebase HTTP ${res.status}`);
  return method === 'DELETE' ? true : res.json();
}

export function parseLocaleNumber(raw = '') {
  const s = String(raw ?? '').trim().replace(/[^\d.,-]/g, '').replace(',', '.');
  if (!s) return 0;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

export function normalizeExpiryInputClient(raw = '') {
  const s = String(raw || '').trim();
  if (!s) return { ok: true, value: '' };
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-').map(Number);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2020 && y <= 2050) {
      return { ok: true, value: s };
    }
    return { ok: false, error: 'תאריך תוקף לא חוקי (הזן YYYY-MM-DD או MM/YY)' };
  }
  const full = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/);
  if (full) {
    let d = Number(full[1]), m = Number(full[2]), y = Number(full[3]);
    if (y < 100) y += 2000;
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2020 && y <= 2050) {
      return { ok: true, value: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` };
    }
    return { ok: false, error: 'תאריך תוקף לא חוקי (יום/חודש שגויים)' };
  }
  const my = s.match(/^(\d{1,2})[./-](\d{2}|\d{4})$/);
  if (my) {
    const m = Number(my[1]);
    let y = Number(my[2]);
    if (y < 100) y += 2000;
    if (m >= 1 && m <= 12 && y >= 2020 && y <= 2050) {
      const lastDay = new Date(y, m, 0).getDate();
      return { ok: true, value: `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}` };
    }
    return { ok: false, error: 'חודש/שנה לא חוקיים (למשל 07/28)' };
  }
  return { ok: false, error: 'פורמט תוקף לא מזוהה — הזן 07/28 או 2028-07-31' };
}
