// Pulse Duo v8.9.2 — Calibrated Wallet Config, Smart 3-Tier Expiry, Dynamic Card Description & Duplicate-Tombstone Guard
export const APP_VERSION = '8.9.2';
export const IMAGE_CACHE_NAME = 'pulse-duo-media-v1';
export const ZOMBIE_TIMEOUT_MS = 45 * 1000;
export const DEFAULT_EDGE_URL = 'https://pulse-duo-edge.tabakman2.workers.dev';

export const STRIP_CVV_RE = /(?:(?:cvv2?|cvc2?|cid|pin(?:\s*code)?|קוד\s*(?:אבטחה|אימות|סודי|מימוש\s*משני))\s*[:\-–#]?\s*\d{3,4}|(?:^|[|•,\n])\s*\d{3,4}\s*[:\-–#]?\s*(?:cvv2?|cvc2?|cid|קוד\s*(?:אבטחה|אימות|סודי)))\s*[|•,\-–]?\s*/gi;

export const GENERIC_PLACEHOLDER_MERCHANT_RE = /^(?:ממתין\s*בתור|מפענח\s*במקסימום|שובר\s*בתור|ממתין\s*להשלמה|ממתין\s*לבדיקה|יתרה\s*למימוש|יתרה\s*בכרטיס|יתרה\s*נוכחית|סכום\s*השובר|סכום\s*בכרטיס|שובר\s*(?:מתנה|כספי|דיגיטלי|חדש|ללא\s*שם)|כרטיס\s*(?:מתנה|נטען)|gift\s*card|voucher\s*balance|card\s*balance)/i;

export const VOUCHER_CATEGORIES = [
  { id: 'אוכל', label: 'אוכל ומסעדות', short: 'אוכל', icon: '🍽️', accent: '#10b981', grad: 'linear-gradient(135deg, #059669, #10b981)' },
  { id: 'קניות', label: 'קניות וסופר', short: 'קניות', icon: '🛍️', accent: '#6366f1', grad: 'linear-gradient(135deg, #4f46e5, #7c3aed)' },
  { id: 'אטרקציות', label: 'אטרקציות ובילוי', short: 'אטרקציות', icon: '🎢', accent: '#f59e0b', grad: 'linear-gradient(135deg, #d97706, #f59e0b)' },
  { id: 'קולנוע', label: 'קולנוע והופעות', short: 'קולנוע', icon: '🎬', accent: '#ec4899', grad: 'linear-gradient(135deg, #db2777, #ec4899)' },
  { id: 'אחר', label: 'כללי ואחר', short: 'אחר', icon: '🎟️', accent: '#64748b', grad: 'linear-gradient(135deg, #475569, #64748b)' }
];

export const QUICK_CLUBS = ['טוב+', 'ביחד בשבילך', 'הייטקזון', 'HOT', 'BuyMe', 'תו הזהב', 'DreamCard', 'MAX'];
export const QUICK_MERCHANTS_DEFAULT = ['שופרסל', 'רמי לוי', 'מקדונלדס', 'פלאנט', 'ארומה', 'וולט', 'BuyMe', 'ויקטורי', 'סופר-פארם', 'DreamCard'];

// Israeli Brand Visual Identity Engine (Zero external assets — crisp gradients & monograms)
const BRAND_DIRECTORY = [
  { re: /שופרסל|shufersal|תו\s*הזהב/i, mono: 'SH', icon: '🛒', accent: '#dc2626', grad: 'linear-gradient(135deg, #b91c1c, #ef4444)', cat: 'קניות' },
  { re: /רמי\s*לוי|rami\s*levy/i, mono: 'RL', icon: '🛒', accent: '#1d4ed8', grad: 'linear-gradient(135deg, #1e3a8a, #2563eb)', cat: 'קניות' },
  { re: /ויקטורי|victory/i, mono: 'VC', icon: '🛒', accent: '#16a34a', grad: 'linear-gradient(135deg, #15803d, #22c55e)', cat: 'קניות' },
  { re: /יוחננוף|yohananof/i, mono: 'YH', icon: '🛒', accent: '#0284c7', grad: 'linear-gradient(135deg, #0369a1, #0ea5e9)', cat: 'קניות' },
  { re: /קרפור|carrefour/i, mono: 'CF', icon: '🛒', accent: '#2563eb', grad: 'linear-gradient(135deg, #1d4ed8, #dc2626)', cat: 'קניות' },
  { re: /אושר\s*עד|osher\s*ad/i, mono: 'OA', icon: '🛒', accent: '#ea580c', grad: 'linear-gradient(135deg, #c2410c, #f97316)', cat: 'קניות' },
  { re: /buyme|ביימי/i, mono: 'BM', icon: '🎁', accent: '#eab308', grad: 'linear-gradient(135deg, #ca8a04, #f59e0b)', cat: 'אחר' },
  { re: /dream\s*card|דרים\s*קארד/i, mono: 'DC', icon: '💎', accent: '#b45309', grad: 'linear-gradient(135deg, #1e293b, #b45309)', cat: 'קניות' },
  { re: /wolt|וולט/i, mono: 'W', icon: '🛵', accent: '#009de0', grad: 'linear-gradient(135deg, #0284c7, #009de0)', cat: 'אוכל' },
  { re: /(?:^|[\s"'׳״()\-–])(?:bbb|בי\.?בי\.?בי|בורגוס)(?:$|[\s"'׳״()\-–])/i, mono: 'BBB', icon: '🍔', accent: '#b91c1c', grad: 'linear-gradient(135deg, #7f1d1d, #dc2626)', cat: 'אוכל' },
  { re: /בורגר\s*אנץ['׳]?|בורגראנץ['׳]?|burger\s*ranch/i, mono: 'BR', icon: '🍔', accent: '#ea580c', grad: 'linear-gradient(135deg, #9a3412, #f97316)', cat: 'אוכל' },
  { re: /בלאק\s*בר\s*בורגר|black\s*burger|רשת\s*בלאק|מוזס|moses/i, mono: 'BG', icon: '🍔', accent: '#334155', grad: 'linear-gradient(135deg, #0f172a, #475569)', cat: 'אוכל' },
  { re: /10bis|תן\s*ביס/i, mono: '10', icon: '🛵', accent: '#ea580c', grad: 'linear-gradient(135deg, #c2410c, #fb923c)', cat: 'אוכל' },
  { re: /גולדה|golda/i, mono: 'GD', icon: '🍦', accent: '#0f172a', grad: 'linear-gradient(135deg, #1e293b, #64748b)', cat: 'אוכל' },
  { re: /פיצה\s*האט|pizza\s*hut|דומינו['׳]?ס|domino'?s/i, mono: 'PZ', icon: '🍕', accent: '#dc2626', grad: 'linear-gradient(135deg, #991b1b, #ef4444)', cat: 'אוכל' },
  { re: /מקדונלד|mcdonald/i, mono: 'M', icon: '🍔', accent: '#dc2626', grad: 'linear-gradient(135deg, #b91c1c, #f59e0b)', cat: 'אוכל' },
  { re: /ארומה|aroma/i, mono: 'AR', icon: '☕', accent: '#991b1b', grad: 'linear-gradient(135deg, #450a0a, #b91c1c)', cat: 'אוכל' },
  { re: /קפה\s*גרג|greg|לנדוור|landwer|קפה\s*קפה|רולדין|roladin/i, mono: 'CF', icon: '☕', accent: '#92400e', grad: 'linear-gradient(135deg, #78350f, #d97706)', cat: 'אוכל' },
  { re: /ג׳פניקה|גפניקה|japanika|מינה\s*טומיי|mina\s*tomei|רובן|ruben|פיצה|בורגר/i, mono: 'FD', icon: '🍜', accent: '#e11d48', grad: 'linear-gradient(135deg, #9f1239, #f43f5e)', cat: 'אוכל' },
  { re: /פלאנט|yes\s*planet|planet/i, mono: 'PL', icon: '🎬', accent: '#4f46e5', grad: 'linear-gradient(135deg, #1e1b4b, #4f46e5)', cat: 'קולנוע' },
  { re: /מובילנד|movieland|סינמה\s*סיטי|cinema\s*city|רב\s*חן|לב\s*קולנוע/i, mono: 'MV', icon: '🍿', accent: '#be123c', grad: 'linear-gradient(135deg, #881337, #e11d48)', cat: 'קולנוע' },
  { re: /סופר[\s-]?פארם|super[\s-]?pharm|be\s*פארם/i, mono: 'SP', icon: '💊', accent: '#0284c7', grad: 'linear-gradient(135deg, #0c4a6e, #0284c7)', cat: 'קניות' },
  { re: /איקאה|ikea/i, mono: 'IK', icon: '🛋️', accent: '#1d4ed8', grad: 'linear-gradient(135deg, #1e40af, #eab308)', cat: 'קניות' },
  { re: /ksp|באג|bug|אייבורי|ivory/i, mono: 'TC', icon: '💻', accent: '#2563eb', grad: 'linear-gradient(135deg, #0f172a, #2563eb)', cat: 'קניות' },
  { re: /זארה|zara|קסטרו|castro|פוקס|fox|גולף|golf|טרמינל|terminal|דלתא|delta|הודיס/i, mono: 'FS', icon: '👕', accent: '#334155', grad: 'linear-gradient(135deg, #0f172a, #475569)', cat: 'קניות' },
  { re: /babylon|בבילון|לונה|ספא|spa|חמת|מיא|אטרקצי|יקב|winery|באולינג|בריכה/i, mono: 'FN', icon: '🎢', accent: '#d97706', grad: 'linear-gradient(135deg, #b45309, #f59e0b)', cat: 'אטרקציות' },
  { re: /ביחד\s*בשבילך|מועדון\s*טוב|טוב\+|הייטקזון|htzone|hot|בהצדעה|חבר/i, mono: 'CL', icon: '✨', accent: '#7c3aed', grad: 'linear-gradient(135deg, #4c1d95, #7c3aed)', cat: 'אחר' }
];

export function triggerHaptic(kind = 'tap') {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      if (kind === 'ok') navigator.vibrate([12, 30, 18]);
      else if (kind === 'warn') navigator.vibrate([20, 40, 20]);
      else navigator.vibrate(10);
    }
  } catch {}
}

export function getCategoryMeta(cat = '') {
  const found = VOUCHER_CATEGORIES.find((c) => c.id === cat);
  return found || VOUCHER_CATEGORIES[VOUCHER_CATEGORIES.length - 1];
}

export function getBrandTheme(v = {}) {
  const cat = getCategoryMeta(v?.category);
  const hay = `${v?.merchant || ''} ${v?.title || ''} ${v?.provider || ''}`.trim();
  if (hay) {
    for (const b of BRAND_DIRECTORY) {
      if (b.re.test(hay)) {
        return { matched: true, mono: b.mono, icon: b.icon, accent: b.accent, grad: b.grad, suggestedCat: b.cat };
      }
    }
  }
  const cleanName = String(v?.merchant || v?.title || '').trim();
  const mono = cleanName
    ? cleanName.split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase().slice(0, 2)
    : '';
  return { matched: false, mono, icon: cat.icon, accent: cat.accent, grad: cat.grad, suggestedCat: cat.id };
}

export function inferCategoryFromMerchant(name = '') {
  const hay = String(name || '').trim();
  if (!hay) return '';
  for (const b of BRAND_DIRECTORY) {
    if (b.re.test(hay)) return b.cat;
  }
  return '';
}

export function isPlaceholderMerchant(raw = '') {
  const s = String(raw || '').trim();
  if (!s) return true;
  return GENERIC_PLACEHOLDER_MERCHANT_RE.test(s);
}

export function getCanonicalMerchantLabel(v = {}) {
  if (!isPlaceholderMerchant(v?.merchant)) return String(v.merchant).trim().replace(/\s+/g, ' ');
  if (!isPlaceholderMerchant(v?.title)) return String(v.title).trim().replace(/\s+/g, ' ');
  return '';
}

const MERCHANT_PREFIX_STRIP_RE = /^(?:תו\s*קני(?:יה|ה)|שובר\s*(?:מתנה|כספי|דיגיטלי)?|כרטיס\s*(?:מתנה|נטען)|קופון)\s*(?:בשווי\s*₪?\s*\d+(?:[.,]\d+)?\s*₪?\s*)?(?:ל(?:רשת|אתר|מסעדת|סניפי|חנות)?\s*)?|^(?:רשת|מסעדת|סניפי|אתר)\s+/i;

export function getCanonicalMerchantKey(v = {}) {
  const raw = getCanonicalMerchantLabel(v);
  if (!raw) return '';
  return raw
    .replace(MERCHANT_PREFIX_STRIP_RE, '')
    .replace(/[׳'״"`.,\-–_]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function getVoucherDisplayName(v = {}, isZombie = false) {
  if (!isPlaceholderMerchant(v.merchant)) return String(v.merchant).trim();
  if (!isPlaceholderMerchant(v.title)) return String(v.title).trim();
  if (v.provider && !isPlaceholderMerchant(v.provider)) return String(v.provider).trim();
  if (v.status === 'failed' || isZombie) return 'ממתין להשלמה ידנית';
  if (v.status === 'queued') return 'ממתין בתור החכם...';
  if (v.status === 'processing') return 'מפענח שובר...';
  return 'שובר ללא שם';
}

export function isVoucherZombie(v = {}, now = Date.now()) {
  if (!v || v.status !== 'processing') return false;
  // Prefer updatedAt (actual processing start time) over createdAtMs so queued/retried vouchers are never falsely flagged as zombies
  const startedAt = Date.parse(v.updatedAt || 0) || v.createdAtMs || now;
  return (now - startedAt) > ZOMBIE_TIMEOUT_MS;
}

export function isVoucherUsable(v = {}) {
  if (!v || typeof v !== 'object') return false;
  const hasName = !isPlaceholderMerchant(v.merchant) || !isPlaceholderMerchant(v.title) || !isPlaceholderMerchant(v.provider);
  const hasRedeem = Boolean(
    String(v.code || '').trim() ||
    String(v.redemptionUrl || '').trim() ||
    (Number(v.amountAgorot) || 0) > 0 ||
    v.imageId ||
    v.storage?.hasDisplayImage
  );
  return hasName && hasRedeem;
}

export function isVoucherTrulyActionable(v = {}, now = Date.now()) {
  if (!isVoucherActive(v)) return false;
  if (v.duplicateMatch?.type === 'balance_update') return true;
  if (v.status === 'failed') return true;
  if (isVoucherZombie(v, now)) return true;
  if (v.status === 'needs_review') return !isVoucherUsable(v);
  return false;
}

export function isVoucherActive(v = {}) {
  if (!v || typeof v !== 'object') return false;
  if (v.used || v.archived || v.status === 'used' || v.status === 'duplicate_deleted') return false;
  return true;
}

// FIFO-Expiry Multi-Voucher Bill Split Algorithm (Soonest expiring first, then smallest balance to minimize fragmentation)
export function planMultiVoucherSplit(vouchers = [], targetBillIls = 0) {
  const billAgorot = Math.max(0, Math.round((Number(targetBillIls) || 0) * 100));
  const usable = (Array.isArray(vouchers) ? vouchers : [])
    .filter((v) => isVoucherActive(v) && (Number(v.amountAgorot) || 0) > 0 && v.status !== 'failed' && v.status !== 'queued' && v.status !== 'processing')
    .slice()
    .sort((a, b) => {
      const ae = a.expiryDate || '9999-99-99';
      const be = b.expiryDate || '9999-99-99';
      if (ae !== be) return ae.localeCompare(be);
      return (Number(a.amountAgorot) || 0) - (Number(b.amountAgorot) || 0);
    });

  let remainingBillAgorot = billAgorot;
  const steps = [];
  let totalCoveredAgorot = 0;

  for (const v of usable) {
    if (remainingBillAgorot <= 0) break;
    const avail = Math.max(0, Number(v.amountAgorot) || 0);
    const take = Math.min(avail, remainingBillAgorot);
    const leftOnCard = avail - take;
    steps.push({
      voucher: v,
      availAgorot: avail,
      useAgorot: take,
      leftAgorot: leftOnCard,
      mode: leftOnCard === 0 ? 'full' : 'partial'
    });
    remainingBillAgorot -= take;
    totalCoveredAgorot += take;
  }

  return {
    billAgorot,
    steps,
    totalCoveredAgorot,
    outOfPocketAgorot: remainingBillAgorot,
    totalAvailableAgorot: usable.reduce((s, v) => s + (Number(v.amountAgorot) || 0), 0)
  };
}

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

export function formatMaskedTail(code = '') {
  return formatCardDisplay(code);
}

const CLIENT_OCR_JUNK_RE = /(?:שובר\s*פתוח|סטטוס\s*:\s*פתוח|זמינה?\s*למימוש(?:\s*לפי\s*תוקף)?|מצב\s*עסקה|לחץ\s*לביטול|לצפי(?:יה|ה)\s*בקודים(?:\s*למימוש)?|תודה\s*שרכשת(?:ם)?\s*אצלנו[,]?|להלן\s*הקודים\s*למימוש:?)/gi;

export function getCleanCardNotes(v = {}) {
  let txt = stripCvvMentionsClient(v?.notes || '').replace(CLIENT_OCR_JUNK_RE, ' ');
  if (!txt) return '';
  const prov = String(v?.provider || '').trim();
  if (prov) {
    const esc = prov.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    txt = txt.replace(new RegExp(`(?:^|[•|,]\\s*)${esc}(?:\\s*[•|,]|$)`, 'gi'), ' ');
  }
  return txt.replace(/[•|,-]{2,}/g, ' • ').replace(/^[\s•|,-]+|[\s•|,-]+$/g, '').replace(/\s{2,}/g, ' ').trim();
}

const GENERIC_MONEY_WORDS_RE = /(?:שובר|תו|קני(?:יה|ה)|מתנה|כספי|דיגיטלי|כרטיס|נטען|גיפט|קארד|קופון|בשווי|בסכום|רשת|סניפי|אתר|מסעדת|חנות|gift|card|voucher|שח|nis|ils)/gi;

export function getCardDescriptionLine(v = {}, displayName = '') {
  if (!v || typeof v !== 'object') return '';
  const norm = (s) => String(s || '').replace(/[׳'״"`.,\-–_₪+]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  const dispNorm = norm(displayName || getVoucherDisplayName(v));
  const provNorm = norm(v.provider);
  const codeRaw = String(v.code || '').replace(/\s+/g, '');
  const parts = [];

  const rawTitle = String(v.title || '').trim();
  if (rawTitle && !isPlaceholderMerchant(rawTitle)) {
    let leftover = norm(rawTitle);
    if (dispNorm) leftover = leftover.split(dispNorm).join(' ');
    if (provNorm) leftover = leftover.split(provNorm).join(' ');
    leftover = leftover
      .replace(GENERIC_MONEY_WORDS_RE, ' ')
      .replace(/\b\d+(?:\.\d+)?\b/g, ' ')
      .replace(/(?:^|\s)[למבהו](?=\s|$)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const isRedundant = leftover.length < 2;
    if (!isRedundant && (!codeRaw || !rawTitle.replace(/\s+/g, '').includes(codeRaw))) {
      parts.push(rawTitle);
    }
  }

  const rawTerms = stripCvvMentionsClient(v.termsShort || '').trim();
  const cleanNotes = getCleanCardNotes(v);
  const extra = rawTerms || cleanNotes;
  if (extra) {
    const eNorm = norm(extra);
    const alreadyIn = parts.some((p) => norm(p).includes(eNorm) || eNorm.includes(norm(p)));
    const isJustNameOrProv = !eNorm || eNorm === dispNorm || eNorm === provNorm;
    if (!alreadyIn && !isJustNameOrProv && (!codeRaw || !extra.replace(/\s+/g, '').includes(codeRaw))) {
      parts.push(extra);
    }
  }

  const minOrd = Number(v.minOrderAgorot) || 0;
  if (minOrd > 0) {
    const joined = parts.join(' ');
    if (!/מינ|הזמנ|מעל/.test(joined)) {
      parts.push(`מינ׳ הזמנה ${formatIlsShort(minOrd)}`);
    }
  }

  return parts.join(' · ').slice(0, 84).trim();
}

export function formatIlsShort(agorot = 0) {
  const val = (Number(agorot) || 0) / 100;
  if (val <= 0) return '₪0';
  const rounded = Math.round(val * 100) / 100;
  const isInt = Math.abs(rounded - Math.round(rounded)) < 0.005;
  return `₪${(isInt ? Math.round(rounded) : rounded).toLocaleString('he-IL')}`;
}

export function formatIlsWhole(agorot = 0) {
  const val = Math.round((Number(agorot) || 0) / 100);
  return `₪${Math.max(0, val).toLocaleString('he-IL')}`;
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

export function safeHttpUrl(raw = '') {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s.startsWith('http') ? s : `https://${s}`);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.href;
  } catch {}
  return '';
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

export function diffDaysISOClient(fromIso = '', toIso = '') {
  const a = String(fromIso || '').split('-').map(Number);
  const b = String(toIso || '').split('-').map(Number);
  if (a.length !== 3 || b.length !== 3) return null;
  const tA = Date.UTC(a[0], a[1] - 1, a[2]);
  const tB = Date.UTC(b[0], b[1] - 1, b[2]);
  if (!Number.isFinite(tA) || !Number.isFinite(tB)) return null;
  return Math.round((tB - tA) / 86400000);
}

export function getExpiryStatus(expiryDate = '') {
  const exp = String(expiryDate || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(exp)) {
    return { hasExpiry: false, daysLeft: null, tone: 'none', label: '', shortDate: '' };
  }
  const today = todayLocalISO();
  const daysLeft = diffDaysISOClient(today, exp);
  const dayMonth = `${exp.slice(8, 10)}/${exp.slice(5, 7)}`;
  const shortDate = `${dayMonth}/${exp.slice(2, 4)}`;
  if (daysLeft === null) return { hasExpiry: false, daysLeft: null, tone: 'none', label: '', shortDate };
  if (daysLeft < 0) {
    const absD = Math.abs(daysLeft);
    return { hasExpiry: true, daysLeft, tone: 'expired', label: absD <= 14 ? `פג לפני ${absD} ימים` : `פג ${shortDate}`, shortDate };
  }
  if (daysLeft === 0) return { hasExpiry: true, daysLeft, tone: 'urgent', label: 'פג היום!', shortDate };
  if (daysLeft === 1) return { hasExpiry: true, daysLeft, tone: 'urgent', label: 'פג מחר!', shortDate };
  if (daysLeft <= 7) return { hasExpiry: true, daysLeft, tone: 'urgent', label: `עוד ${daysLeft} ימים`, shortDate };
  if (daysLeft <= 14) return { hasExpiry: true, daysLeft, tone: 'soon', label: `עוד ${daysLeft} ימים`, shortDate };
  if (daysLeft <= 45) return { hasExpiry: true, daysLeft, tone: 'soon', label: `עד ${dayMonth}`, shortDate };
  return { hasExpiry: true, daysLeft, tone: 'calm', label: `עד ${shortDate}`, shortDate };
}

export function computeQuickExpiryPreset(preset = '') {
  const now = new Date();
  if (preset === 'none') return '';
  if (preset === 'eom') {
    const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, '0')}-${String(last.getDate()).padStart(2, '0')}`;
  }
  if (preset === '+3m') {
    const d = new Date(now.getFullYear(), now.getMonth() + 4, 0);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  if (preset === '+1y') {
    const d = new Date(now.getFullYear() + 1, now.getMonth() + 1, 0);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  if (preset === '+5y') {
    const d = new Date(now.getFullYear() + 5, now.getMonth() + 1, 0);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  return '';
}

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

  if (app) {
    pickExplicitEdgeFields(app.settings);
    pickDedicatedEdgeObj(app.edgeCfg);
    pickDedicatedEdgeObj(app.edge);
    if (!edgeUrl && isValidEdgeUrl(app.edgeUrl)) edgeUrl = app.edgeUrl.trim();
    if (!edgeToken && typeof app.edgeToken === 'string' && app.edgeToken.trim()) edgeToken = app.edgeToken.trim();
  }

  for (const k of ['ra_v72_edge_cfg', 'ra_v72_edge', 'ra_v75_edge_cfg', 'ra_edge_cfg']) {
    try { pickDedicatedEdgeObj(JSON.parse(localStorage.getItem(k) || 'null')); } catch {}
  }
  try { pickExplicitEdgeFields(JSON.parse(localStorage.getItem('ra_v4_settings') || 'null')); } catch {}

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
