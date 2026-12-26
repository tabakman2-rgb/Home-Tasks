import {
USERS, TRIP_CATEGORIES, TRIP_CURRENCIES,
esc, evalMathExpr, formatForeign, formatILS,
formatRateDisplay, formatShortHebDate, getCurrSym, getTripDefaultCurrency,
TRIP_CHECKLIST_TEMPLATES, calcTripChecklistDueDate, normTrip, normTripExpense, normTask, todayISO, uid
} from './constants.js';
import {
FxEngine, FeedbackEngine, TravelFinanceEngine, computeTripFinishProjection
} from './engines.js';
import { ensurePhotoTasksLoaded } from './v82-ios-guard.js';
const V82_VERSION = '8.8.0';
const V82_TITLE_HIST_KEY = 'ra_v82_trip_title_hist';
const V86_EXP_META_KEY = 'ra_v86_trip_exp_meta_v1';
const V86_TRIP_META_KEY = 'ra_v86_trip_meta_v1';
const TRIP_TITLE_BANK = [
{ t: 'ארוחת ערב', cat: 'food' },
{ t: 'ארוחת צהריים', cat: 'food' },
{ t: 'ארוחת בוקר', cat: 'food' },
{ t: 'טברנה', cat: 'food' },
{ t: 'קפה', cat: 'coffee' },
{ t: 'אייס קפה', cat: 'coffee' },
{ t: 'בר / דרינק', cat: 'coffee' },
{ t: 'קוקטייל', cat: 'coffee' },
{ t: 'בירה', cat: 'coffee' },
{ t: 'גלידה', cat: 'coffee' },
{ t: 'נשנוש', cat: 'coffee' },
{ t: 'מונית', cat: 'transport' },
{ t: 'דלק', cat: 'transport' },
{ t: 'חניה', cat: 'transport' },
{ t: 'השכרת רכב', cat: 'transport' },
{ t: 'אוטובוס', cat: 'transport' },
{ t: 'נמל תעופה', cat: 'transport' },
{ t: 'מסעדה', cat: 'food' },
{ t: 'פיצה', cat: 'food' },
{ t: 'פסטה', cat: 'food' },
{ t: 'המבורגר', cat: 'food' },
{ t: 'מאפייה', cat: 'food' },
{ t: 'סופר', cat: 'food' },
{ t: 'מים ושתייה', cat: 'coffee' },
{ t: 'כרטיסים', cat: 'attractions' },
{ t: 'יקב', cat: 'attractions' },
{ t: 'כניסה', cat: 'attractions' },
{ t: 'שייט', cat: 'attractions' },
{ t: 'סיור', cat: 'attractions' },
{ t: 'חוף / מיטות', cat: 'attractions' },
{ t: 'מוזיאון', cat: 'attractions' },
{ t: 'שופינג', cat: 'shopping' },
{ t: 'מזכרות', cat: 'shopping' },
{ t: 'קניון', cat: 'shopping' },
{ t: 'פארם', cat: 'shopping' },
{ t: 'בגדים', cat: 'shopping' },
{ t: 'מתנה', cat: 'shopping' },
{ t: 'דיוטי פרי', cat: 'shopping' },
{ t: 'מלון', cat: 'stay' },
{ t: 'מס עירוני', cat: 'stay' },
{ t: 'טיפ', cat: 'other' },
{ t: 'סים / אינטרנט', cat: 'other' },
{ t: 'כביסה', cat: 'other' }
];
// Stage 3: Precision Categorizer (Real Hebrew Word Boundaries, 2-Char Exact Guard, Expanded Intl Dictionary, Shared Learning & Option-A Zero-Flicker)
const HEB_BOUND_L = '(?:^|[\\s/.,\\-–—()"\'״׳!?&+])';
const HEB_BOUND_R = '(?=$|[\\s/.,\\-–—()"\'״׳!?&+])';
const HEB_PREFIX = '(?:מה|וה|שה|ול|וב|ומ|שמ|שב|של|[בלמהוש])?';

function escapeRx(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compileCategoryRegex(spec) {
  const parts = [];
  // 2-char Hebrew keywords: STRICT whole-word only (never allow prefixes like מ/ב/ל -> prevents מברשת/מגזין false positives)
  if (spec.hebExact && spec.hebExact.length) {
    parts.push(`${HEB_BOUND_L}(?:${spec.hebExact.map(escapeRx).join('|')})${HEB_BOUND_R}`);
  }
  // >=3-char Hebrew keywords: allow optional single Hebrew prefix [בלמהוש] at word boundary
  if (spec.heb3Plus && spec.heb3Plus.length) {
    parts.push(`${HEB_BOUND_L}${HEB_PREFIX}(?:${spec.heb3Plus.map(escapeRx).join('|')})${HEB_BOUND_R}`);
  }
  // Hebrew stem/prefix phrases (>=4 chars, safe for plural/construct inflections like מזכרות/מסעדות/אטרקציות)
  if (spec.hebStems && spec.hebStems.length) {
    parts.push(`${HEB_BOUND_L}${HEB_PREFIX}(?:${spec.hebStems.map(escapeRx).join('|')})[\\u0590-\\u05FF]*`);
  }
  // Latin / English keywords & multi-word brands with strict word boundaries
  if (spec.en && spec.en.length) {
    parts.push(`\\b(?:${spec.en.map(escapeRx).join('|')})\\b`);
  }
  return new RegExp(parts.join('|'), 'i');
}

const TRIP_CAT_SPECS = [
  ['transport', {
    hebExact: ['גז'],
    heb3Plus: ['דלק', 'בנזין', 'סולר', 'תדלוק', 'חניה', 'חנייה', 'חניון', 'רכב', 'מטרו', 'אגרה', 'פנגו', 'סלופארק', 'מונית', 'טקסי', 'אובר', 'בולט', 'טיסה', 'רכבת', 'אוטובוס', 'מעבורת', 'שאטל', 'טרמינל', 'מזוודה', 'כבודה', 'נמל תעופה', 'שדה תעופה', 'שדה', 'השכרת רכב', 'איסוף רכב', 'החזרת רכב'],
    hebStems: ['מוניו', 'חניו', 'טיסו', 'רכבו', 'השכר'],
    en: ['taxi', 'cab', 'uber', 'bolt', 'lyft', 'fuel', 'gas', 'petrol', 'shell', 'bp', 'parking', 'garage', 'rental', 'budget', 'hertz', 'avis', 'sixt', 'europcar', 'bus', 'tram', 'metro', 'subway', 'mta', 'omny', 'oyster', 'train', 'trenitalia', 'italo', 'ferry', 'shuttle', 'airport', 'flight', 'transfer', 'toll', 'ezpass', 'air haifa', 'el al', 'elal', 'wizz', 'ryanair', 'easyjet', 'lufthansa', 'united', 'delta', 'pango', 'cellopark']
  }],
  ['stay', {
    hebExact: [],
    heb3Plus: ['מלון', 'לינה', 'אירוח', 'חדר', 'צימר', 'וילה', 'דירה', 'מס עירוני', 'לילה נוסף', 'אירבנב', 'בוקינג', 'צ׳ק אין', 'צ׳ק אאוט'],
    hebStems: ['מלונ', 'לינו'],
    en: ['hotel', 'airbnb', 'booking', 'resort', 'hostel', 'villa', 'suite', 'motel', 'hilton', 'marriott', 'hyatt', 'radisson', 'leonardo', 'ibis', 'city tax', 'resort fee', 'check-in', 'check-out', 'checkin', 'checkout']
  }],
  ['attractions', {
    hebExact: [],
    heb3Plus: ['יקב', 'יקבים', 'טעימות', 'טעימות יין', 'כרטיס', 'כרטיסים', 'כניסה', 'מוזיאון', 'שייט', 'שיט', 'הפלגה', 'קרוז', 'סיור', 'חוף', 'מיטות', 'שמשיה', 'תצפית', 'מנזר', 'כנסייה', 'כנסיה', 'טירה', 'מבצר', 'הופעה', 'הצגה', 'תאטרון', 'תיאטרון', 'סטנדאפ', 'פסטיבל', 'סדנה', 'סדנת', 'רכבל', 'לונה פארק', 'פארק מים', 'אקווריום', 'גן חיות', 'כריסמס'],
    hebStems: ['אטרקצ', 'מוזיאו', 'כרטיס', 'הופעו', 'סדנאו'],
    en: ['winery', 'vineyard', 'wine tasting', 'ticket', 'tickets', 'tour', 'cruise', 'boat', 'yacht', 'beach', 'sunbed', 'umbrella', 'museum', 'gallery', 'entry', 'admission', 'attraction', 'broadway', 'show', 'concert', 'theater', 'theatre', 'opera', 'observatory', 'summit', 'edge', 'empire state', 'top of the rock', 'statue of liberty', 'central park', 'water park', 'aquarium', 'zoo', 'theme park', 'disney', 'universal', 'cable car', 'workshop', 'castle', 'church']
  }],
  ['shopping', {
    hebExact: [],
    heb3Plus: ['שופינג', 'קניון', 'קניות', 'מזכרת', 'מזכרות', 'מתנה', 'מתנות', 'בגדים', 'ביגוד', 'נעליים', 'זארה', 'פריימרק', 'פארם', 'סופרפארם', 'סופר פארם', 'בית מרקחת', 'קוסמטיקה', 'בושם', 'משקפיים', 'דיוטי', 'דיוטי פרי', 'חנות', 'חנויות', 'אאוטלט', 'שוק', 'ביגוד'],
    hebStems: ['מזכר', 'שופינ', 'קניונ'],
    en: ['mall', 'outlet', 'zara', 'kiabi', 'kaibi', 'primark', 'h&m', 'hm', 'bershka', 'pull&bear', 'pull and bear', 'stradivarius', 'mango', 'uniqlo', 'sephora', 'nike', 'adidas', 'foot locker', 'decathlon', 'jumbo', 'tiger', 'flying tiger', 'miniso', 'cosco', 'costco', 'target', 'walmart', 'macy', 'macys', 'tj maxx', 'marshalls', 'ross', 'century 21', 'best buy', 'apple store', 'b&h', 'metropolis', 'shop', 'shopping', 'store', 'souvenir', 'souvenirs', 'gift', 'gifts', 'pharmacy', 'cvs', 'walgreens', 'duane reade', 'super-pharm', 'duty free', 'clothes', 'shoes', 'perfume']
  }],
  ['coffee', {
    hebExact: ['בר'],
    heb3Plus: ['קפה', 'אייס', 'אייס קפה', 'הפוך', 'אספרסו', 'לאטה', 'קפוצ׳ינו', 'קפוצינו', 'פרדו', 'דרינק', 'קוקטייל', 'בירה', 'יין', 'אלכוהול', 'נשנוש', 'נשנושים', 'גלידה', 'גלידריה', 'קרפ', 'וופל', 'קרואסון', 'קינוח', 'עוגה', 'עוגיות', 'מתוק', 'שתייה', 'שתיה', 'מים', 'מיץ', 'שייק', 'פאב', 'נרגילה'],
    hebStems: ['קוקטיי', 'גלידו', 'קינוח'],
    en: ['coffee', 'cafe', 'café', 'espresso', 'latte', 'cappuccino', 'freddo', 'frappe', 'starbucks', 'costa', 'nero', 'greg', 'aroma', 'dunkin', 'pastry', 'croissant', 'donut', 'donuts', 'gelato', 'ice cream', 'crepe', 'waffle', 'dessert', 'cake', 'snack', 'snacks', 'smoothie', 'juice', 'drink', 'drinks', 'cocktail', 'cocktails', 'beer', 'wine', 'bar', 'pub', 'lounge', 'rooftop', 'hookah', 'shisha', 'water']
  }],
  ['food', {
    hebExact: [],
    heb3Plus: ['אוכל', 'ארוחה', 'ארוחת', 'בוקר', 'צהריים', 'ערב', 'בראנץ', 'בראנץ׳', 'טברנה', 'מסעדה', 'ביסטרו', 'פיצה', 'פיצריה', 'פסטה', 'בורגר', 'המבורגר', 'מקדונלדס', 'סושי', 'ראמן', 'אסייתי', 'תאילנדי', 'נודלס', 'בשר', 'סטייק', 'שיפודים', 'שווארמה', 'סופלקי', 'גירוס', 'קבב', 'פלאפל', 'חומוס', 'מאפייה', 'מאפיה', 'בייגל', 'כריך', 'סנדוויץ', 'סנדוויץ׳', 'טורטייה', 'טורטיה', 'סופר', 'סופרמרקט', 'מצרכים', 'וולט', 'בלו פיין', 'ג׳פניקה', 'גפניקה'],
    hebStems: ['מסעדו', 'טברנו', 'פיצרי', 'המבורג', 'מאפיי'],
    en: ['taverna', 'restaurant', 'bistro', 'grill', 'steak', 'steakhouse', 'burger', 'burgers', 'mcdonald', 'mcdonalds', 'five guys', 'shake shack', 'kfc', 'wendys', 'pizza', 'pizzeria', 'pizza hut', 'domino', 'dominos', 'pasta', 'trattoria', 'osteria', 'sushi', 'japanika', 'ramen', 'asian', 'thai', 'noodles', 'taco', 'tacos', 'mexican', 'shawarma', 'gyros', 'souvlaki', 'kebab', 'falafel', 'hummus', 'bbq', 'barbecue', 'diner', 'deli', 'bagel', 'sandwich', 'brunch', 'breakfast', 'lunch', 'dinner', 'food', 'bakery', 'supermarket', 'grocery', 'lidl', 'aldi', 'carrefour', 'alphamega', 'sklavenitis', 'trader joe', 'trader joes', 'whole foods', 'wolt', 'ubereats', 'doordash', 'blue pine', 'red pepper', 'stou roushia']
  }],
  ['other', {
    hebExact: [],
    heb3Plus: ['טיפ', 'טיפים', 'סים', 'איסים', 'אינטרנט', 'כביסה', 'מכבסה', 'עמלה', 'כספומט', 'ביטוח', 'שונות', 'לוקר', 'שמירת חפצים'],
    hebStems: ['כביסו', 'עמלו'],
    en: ['esim', 'sim', 'airalo', 'roaming', 'wifi', 'laundry', 'atm', 'fee', 'commission', 'insurance', 'tip', 'tips', 'locker', 'luggage storage']
  }]
];

const TRIP_CAT_RULES = TRIP_CAT_SPECS.map(([cat, spec]) => [cat, compileCategoryRegex(spec)]);

function lookupLearnedTripCategory(raw = '', expensesList = null) {
  const key = String(raw || '').trim().toLowerCase();
  if (!key || key.length < 2) return null;
  const votes = {};
  const list = Array.isArray(expensesList) ? expensesList : (typeof window !== 'undefined' && Array.isArray(window.app?.tripExpensesList) ? window.app.tripExpensesList : []);
  for (const e of list) {
    if (!e || e.entryType !== 'expense' || !e.title || !e.category || !TRIP_CATEGORIES[e.category]) continue;
    if (String(e.title).trim().toLowerCase() === key) {
      votes[e.category] = (votes[e.category] || 0) + (e.catManual ? 3 : 2);
    }
  }
  for (const h of loadTripTitleHistory()) {
    if (!h || !h.t || !h.cat || !TRIP_CATEGORIES[h.cat]) continue;
    if (String(h.t).trim().toLowerCase() === key) {
      votes[h.cat] = (votes[h.cat] || 0) + Math.min(4, Number(h.n) || 1);
    }
  }
  let bestCat = null;
  let bestScore = 0;
  for (const [cat, sc] of Object.entries(votes)) {
    if (sc > bestScore) { bestScore = sc; bestCat = cat; }
  }
  return bestCat;
}

function inferTripCategory(raw = '', fallback = null, opts = {}) {
  const s = String(raw || '').trim();
  if (!s) return opts.emptyDefault !== undefined ? opts.emptyDefault : fallback;
  const learned = lookupLearnedTripCategory(s, opts.expensesList);
  if (learned) return learned;
  for (const [cat, rx] of TRIP_CAT_RULES) {
    if (rx.test(s)) return cat;
  }
  if (opts.optionA) {
    return s.length >= 3 ? 'other' : fallback;
  }
  return fallback;
}

// Stage 3: Persistent Expense Meta Store (preserves itineraryItemId & catManual across normTripExpense / reloads / SSE)
let expMetaCache = null;
function loadTripExpMetaMap() {
  if (expMetaCache) return expMetaCache;
  try {
    const raw = JSON.parse(localStorage.getItem(V86_EXP_META_KEY) || '{}');
    expMetaCache = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  } catch {
    expMetaCache = {};
  }
  return expMetaCache;
}
function saveTripExpMetaMap() {
  try { localStorage.setItem(V86_EXP_META_KEY, JSON.stringify(loadTripExpMetaMap())); } catch {}
}
function setTripExpMeta(expId, meta = null) {
  if (!expId) return;
  const m = loadTripExpMetaMap();
  const cleanStopId = String(meta?.itineraryItemId || '').trim().slice(0, 64);
  const catManual = Boolean(meta?.catManual);
  if (cleanStopId || catManual) {
    const entry = {};
    if (cleanStopId) entry.itineraryItemId = cleanStopId;
    if (catManual) entry.catManual = true;
    m[expId] = entry;
  } else {
    delete m[expId];
  }
  saveTripExpMetaMap();
}
function getTripExpMeta(expId) {
  if (!expId) return null;
  return loadTripExpMetaMap()[expId] || null;
}

// Stage 5: Persistent Trip Meta Store (preserves itineraryOnly across normTrip / reloads / SSE)
let tripMetaCache = null;
function loadTripMetaMap() {
  if (tripMetaCache) return tripMetaCache;
  try {
    const raw = JSON.parse(localStorage.getItem(V86_TRIP_META_KEY) || '{}');
    tripMetaCache = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  } catch {
    tripMetaCache = {};
  }
  return tripMetaCache;
}
function saveTripMetaMap() {
  try { localStorage.setItem(V86_TRIP_META_KEY, JSON.stringify(loadTripMetaMap())); } catch {}
}
const V87_EXT_TRIP_FIELDS = ['itineraryOnly', 'timezone', 'morningBriefing', 'sheetId', 'sheetUrl', 'autoSyncDrive', 'salesTaxPct', 'baseCity', 'prefs', 'legs', 'vault'];
function extractV87ExtTripMeta(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  let hasAny = false;
  for (const k of V87_EXT_TRIP_FIELDS) {
    const v = raw[k];
    if (v !== undefined && v !== null && v !== '' && v !== false) {
      if (Array.isArray(v) && !v.length) continue;
      if (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length) continue;
      out[k] = v;
      hasAny = true;
    }
  }
  return hasAny ? out : null;
}
function setTripMeta(tripId, meta = null) {
  if (!tripId) return;
  const m = loadTripMetaMap();
  const cur = (m[tripId] && typeof m[tripId] === 'object') ? { ...m[tripId] } : {};
  if (meta && typeof meta === 'object') {
    for (const k of V87_EXT_TRIP_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(meta, k)) {
        if (meta[k] === undefined || meta[k] === null || meta[k] === '' || meta[k] === false || (Array.isArray(meta[k]) && !meta[k].length) || (typeof meta[k] === 'object' && !Array.isArray(meta[k]) && !Object.keys(meta[k]).length)) delete cur[k];
        else cur[k] = meta[k];
      }
    }
  }
  if (Object.keys(cur).length) m[tripId] = cur;
  else delete m[tripId];
  saveTripMetaMap();
}
function getTripMeta(tripId) {
  if (!tripId) return null;
  return loadTripMetaMap()[tripId] || null;
}
function deleteTripMeta(tripId) {
  if (!tripId) return;
  const m = loadTripMetaMap();
  if (m[tripId]) {
    delete m[tripId];
    saveTripMetaMap();
  }
}

// =========================================================================
// Upgrade #1 (v8.8.0): Hotel-Style Unified Date Range Picker (RTL, iOS Touch)
// =========================================================================
const V88_HEB_MONTHS_FULL = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
const V88_HEB_MONTHS_SHORT = ['ינו׳', 'פבר׳', 'מרץ', 'אפר׳', 'מאי', 'יוני', 'יולי', 'אוג׳', 'ספט׳', 'אוק׳', 'נוב׳', 'דצמ׳'];
const V88_HEB_DOW_1 = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];

function isIsoDateStr(s = '') {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '').trim());
}

function diffIsoDaysSimple(startIso = '', endIso = '') {
  if (!isIsoDateStr(startIso) || !isIsoDateStr(endIso)) return 0;
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  return Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86400000);
}

function formatHotelDateShort(iso = '', includeYear = true) {
  if (!isIsoDateStr(iso)) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const mon = V88_HEB_MONTHS_SHORT[m - 1] || String(m);
  const curYear = new Date().getFullYear();
  const yrPart = includeYear && y !== curYear ? ` ${y}` : '';
  return `${d} ב${mon}${yrPart}`;
}

function computeTripRangeSummary(startIso = '', endIso = '') {
  const s = isIsoDateStr(startIso) ? String(startIso).trim() : '';
  const eRaw = isIsoDateStr(endIso) ? String(endIso).trim() : '';
  if (!s) {
    return {
      start: '', end: '', days: 0, nights: 0,
      rangeLabel: 'בחר תאריכי הלוך וחזור',
      badge: 'לחץ לבחירה'
    };
  }
  const e = (eRaw && eRaw >= s) ? eRaw : s;
  const diff = Math.max(0, diffIsoDaysSimple(s, e));
  const days = diff + 1;
  const nights = diff;
  if (days <= 1) {
    return {
      start: s, end: s, days: 1, nights: 0,
      rangeLabel: formatHotelDateShort(s, true),
      badge: 'יום אחד'
    };
  }
  const sameYear = s.slice(0, 4) === e.slice(0, 4);
  const nightsTxt = nights === 1 ? 'לילה' : 'לילות';
  return {
    start: s, end: e, days, nights,
    rangeLabel: `${formatHotelDateShort(s, !sameYear)} ← ${formatHotelDateShort(e, true)}`,
    badge: `${days} ימים • ${nights} ${nightsTxt}`
  };
}

function getUpcomingWeekendRange() {
  const baseIso = todayISO(0);
  const [y, m, d] = baseIso.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..4=Thu,5=Fri,6=Sat
  const deltaToThu = dow <= 4 ? (4 - dow) : (dow === 5 ? 0 : 5);
  const start = shiftISODateDays(baseIso, deltaToThu);
  const end = shiftISODateDays(start, dow === 5 ? 1 : 2);
  return { start, end };
}

function buildHotelDateCardHtml({ id = 'tc-date-card', act = 'v88-open-date-picker', startDate = '', endDate = '', label = '📅 תאריכי הטיול' } = {}) {
  const sum = computeTripRangeSummary(startDate, endDate);
  const hasRange = sum.days > 0;
  return `
    <div class="v88-date-card-wrap">
      <span class="lbl">${esc(label)}</span>
      <button type="button" id="${esc(id)}" data-act="${esc(act)}" class="v88-date-card ${hasRange ? 'has-dates' : ''}">
        <span class="v88-date-card-main">
          <span class="v88-date-card-ico">📅</span>
          <span class="v88-date-card-txt" id="${esc(id)}-txt">${esc(sum.rangeLabel)}</span>
        </span>
        <span class="v88-date-card-badge ${hasRange ? 'is-set' : ''}" id="${esc(id)}-badge">${esc(sum.badge)}</span>
      </button>
    </div>
  `;
}

function openHotelDateRangeModal({ startDate = '', endDate = '', title = '📅 בחירת תאריכי טיול', allowEmpty = true, onApply = null } = {}) {
  const prev = document.getElementById('pd-v88-date-modal');
  if (prev) prev.remove();

  const today = todayISO(0);
  let selStart = isIsoDateStr(startDate) ? startDate : '';
  let selEnd = (selStart && isIsoDateStr(endDate) && endDate >= selStart) ? endDate : '';
  // If user passed equal start/end, treat as completed 1-day selection; tap anywhere starts new range
  let pickingPhase = (selStart && !selEnd) ? 'end' : 'start';

  const anchorIso = selStart || today;
  const [ay, am] = anchorIso.split('-').map(Number);
  let viewYear = ay;
  let viewMonth = am - 1; // 0..11

  const bd = document.createElement('div');
  bd.id = 'pd-v88-date-modal';
  bd.className = 'v88-cal-bd';
  bd.setAttribute('data-v82-flex-stage', '1');

  const prevOverflow = document.body.style.overflow;
  const lockedBySelf = !document.body.classList.contains('modal-open') && !document.body.classList.contains('pd-it-open');
  if (lockedBySelf) document.body.style.overflow = 'hidden';
  const onCalKey = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); close(); } };
  document.addEventListener('keydown', onCalKey, true);
  const close = () => {
    document.removeEventListener('keydown', onCalKey, true);
    if (lockedBySelf) document.body.style.overflow = prevOverflow;
    bd.remove();
    window.app?._v82RecoverViewport?.();
  };

  const renderCal = () => {
    const firstDow = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay(); // 0=Sun..6=Sat
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
    const cells = [];
    for (let i = 0; i < firstDow; i++) {
      cells.push('<span class="v88-cal-empty" aria-hidden="true"></span>');
    }
    const effEnd = selEnd || (pickingPhase === 'start' ? selStart : '');
    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const isToday = iso === today;
      const isStart = Boolean(selStart && iso === selStart);
      const isEnd = Boolean(effEnd && iso === effEnd);
      const isSingle = isStart && (!effEnd || effEnd === selStart);
      const isInRange = Boolean(selStart && effEnd && effEnd > selStart && iso > selStart && iso < effEnd);
      const isPast = iso < today;
      const cls = [
        'v88-cal-day',
        isToday ? 'is-today' : '',
        isSingle ? 'is-single' : (isStart ? 'is-start' : (isEnd ? 'is-end' : '')),
        isInRange ? 'is-in-range' : '',
        isPast ? 'is-past' : ''
      ].filter(Boolean).join(' ');
      cells.push(`<button type="button" class="${cls}" data-cal-iso="${iso}">${day}</button>`);
    }

    const sum = computeTripRangeSummary(selStart, effEnd || selStart);
    let hintText = 'גע בתאריך ההתחלה (הלוך)';
    if (selStart && pickingPhase === 'end') {
      hintText = `הלוך: ${formatHotelDateShort(selStart, false)} — בחר תאריך חזרה (או לחץ אישור ליום אחד)`;
    } else if (selStart && sum.days === 1) {
      hintText = `טיול יום אחד • ${formatHotelDateShort(selStart, true)}`;
    } else if (selStart && sum.days > 1) {
      hintText = `${sum.rangeLabel} • ${sum.badge}`;
    }

    const confirmLbl = sum.days > 0 ? `✓ אשר (${sum.badge})` : '✓ שמור ללא תאריך';

    bd.innerHTML = `
      <div class="v88-cal-card" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="v88-cal-hdr">
          <strong>${esc(title)}</strong>
          <button type="button" class="close-btn" id="v88-cal-close" style="width:32px;height:32px;font-size:13px" aria-label="סגור">✕</button>
        </div>
        <div class="v88-cal-presets">
          <button type="button" class="v88-cal-preset" data-cal-preset="today">היום</button>
          <button type="button" class="v88-cal-preset" data-cal-preset="tomorrow">מחר</button>
          <button type="button" class="v88-cal-preset" data-cal-preset="weekend">סופ״ש</button>
        </div>
        <div class="v88-cal-nav">
          <button type="button" class="v88-cal-nav-btn" id="v88-cal-prev" aria-label="חודש קודם">‹</button>
          <strong class="v88-cal-month-lbl">${esc(V88_HEB_MONTHS_FULL[viewMonth])} ${viewYear}</strong>
          <button type="button" class="v88-cal-nav-btn" id="v88-cal-next" aria-label="חודש הבא">›</button>
        </div>
        <div class="v88-cal-dows">${V88_HEB_DOW_1.map(d => `<span>${d}</span>`).join('')}</div>
        <div class="v88-cal-grid">${cells.join('')}</div>
        <div class="v88-cal-status ${sum.days > 0 ? 'has-val' : ''}">${esc(hintText)}</div>
        <div class="v88-cal-foot">
          ${allowEmpty ? `<button type="button" class="btn-soft" id="v88-cal-clear" style="padding:10px 12px;font-size:12.5px">נקה</button>` : ''}
          <button type="button" class="btn-primary" id="v88-cal-apply" style="flex:1;padding:11px;font-size:13.5px" ${(!allowEmpty && !selStart) ? 'disabled' : ''}>${esc(confirmLbl)}</button>
        </div>
      </div>
    `;

    bd.querySelector('#v88-cal-close').onclick = close;
    bd.querySelector('#v88-cal-prev').onclick = () => {
      viewMonth -= 1;
      if (viewMonth < 0) { viewMonth = 11; viewYear -= 1; }
      renderCal();
    };
    bd.querySelector('#v88-cal-next').onclick = () => {
      viewMonth += 1;
      if (viewMonth > 11) { viewMonth = 0; viewYear += 1; }
      renderCal();
    };

    bd.querySelectorAll('[data-cal-preset]').forEach((pb) => {
      pb.onclick = () => {
        const k = pb.dataset.calPreset;
        if (k === 'today') {
          selStart = today; selEnd = today; pickingPhase = 'start';
        } else if (k === 'tomorrow') {
          const tm = shiftISODateDays(today, 1);
          selStart = tm; selEnd = tm; pickingPhase = 'start';
        } else if (k === 'weekend') {
          const wk = getUpcomingWeekendRange();
          selStart = wk.start; selEnd = wk.end; pickingPhase = 'start';
        }
        if (selStart) {
          const [ny, nm] = selStart.split('-').map(Number);
          viewYear = ny; viewMonth = nm - 1;
        }
        renderCal();
      };
    });

    bd.querySelectorAll('[data-cal-iso]').forEach((db) => {
      db.onclick = () => {
        const iso = db.dataset.calIso;
        if (pickingPhase === 'start' || !selStart) {
          selStart = iso;
          selEnd = '';
          pickingPhase = 'end';
        } else {
          if (iso < selStart) {
            // Tapping an earlier date smoothly restarts range from the earlier date
            selStart = iso;
            selEnd = '';
            pickingPhase = 'end';
          } else {
            // Same date = 1-day trip; later date = multi-day range
            selEnd = iso;
            pickingPhase = 'start';
          }
        }
        renderCal();
      };
    });

    const clearBtn = bd.querySelector('#v88-cal-clear');
    if (clearBtn) {
      clearBtn.onclick = () => {
        selStart = '';
        selEnd = '';
        pickingPhase = 'start';
        renderCal();
      };
    }

    bd.querySelector('#v88-cal-apply').onclick = () => {
      const finalStart = selStart || '';
      const finalEnd = finalStart ? (selEnd && selEnd >= finalStart ? selEnd : finalStart) : '';
      close();
      if (typeof onApply === 'function') onApply(finalStart, finalEnd);
    };
  };

  const openedAt = Date.now();
  bd.onclick = (e) => { if (e.target === bd && (Date.now() - openedAt) > 260) close(); };
  renderCal();
  document.body.appendChild(bd);
  window.app?._v82SyncViewport?.();
}
function getEdgeAuthConfig(appRef) {
  const url = String(localStorage.getItem('ra_v72_edge_url') || appRef?.settings?.edgeUrl || '').trim().replace(/\/+$/, '');
  const token = String(localStorage.getItem('ra_v72_edge_token') || appRef?.settings?.edgeToken || '').trim();
  return { url, token };
}
async function edgePostJson(appRef, path, body, timeoutMs = 8000) {
  const { url, token } = getEdgeAuthConfig(appRef);
  if (!url || !token) return { ok: false, error: 'edge_not_configured' };
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetch(`${url}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body || {}),
      ...(ctrl ? { signal: ctrl.signal } : {})
    });
    if (!res.ok) return { ok: false, status: res.status };
    return await res.json();
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
const VAULT_MEDIA_CACHE_NAME = 'pulse-duo-media-v1';
const prefetchedVaultTrips = new Set();
async function prefetchTripVaultMedia(appRef, trip) {
  if (!trip || !trip.id || !trip.vault || typeof caches === 'undefined') return;
  const base = appRef?.cloud?.base;
  if (!base) return;
  const items = Object.values(trip.vault).filter(x => x && x.imageId);
  if (!items.length) return;
  const sig = `${trip.id}|${items.map(x => x.imageId).sort().join(',')}`;
  if (prefetchedVaultTrips.has(sig)) return;
  prefetchedVaultTrips.add(sig);
  try {
    const cache = await caches.open(VAULT_MEDIA_CACHE_NAME);
    for (const it of items) {
      const reqUrl = `${base}_media/${encodeURIComponent(it.imageId)}.json`;
      if (await cache.match(reqUrl)) continue;
      const res = await fetch(reqUrl).catch(() => null);
      if (res && res.ok) await cache.put(reqUrl, res.clone());
    }
  } catch {}
}
async function compressVaultImageFile(file) {
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read_failed'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('img_decode_failed'));
      img.onload = () => {
        const maxDim = 1100;
        let w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
        if (w > maxDim || h > maxDim) { const s = maxDim / Math.max(w, h); w = Math.round(w * s); h = Math.round(h * s); }
        const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
        const ctx = cv.getContext('2d'); if (!ctx) { reject(new Error('no_ctx')); return; }
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = cv.toDataURL('image/jpeg', 0.72); cv.width = 0; cv.height = 0; resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}
function getActiveSalesTaxPct(trip, dateIso = '') {
  const leg = TravelFinanceEngine.getActiveLegForDate?.(trip, dateIso);
  if (leg && leg.salesTaxPct !== undefined && leg.salesTaxPct !== null && leg.salesTaxPct !== '') {
    const lv = Number(leg.salesTaxPct);
    if (Number.isFinite(lv) && lv >= 0) return lv;
  }
  if (trip && trip.salesTaxPct !== undefined && trip.salesTaxPct !== null && trip.salesTaxPct !== '') {
    const tv = Number(trip.salesTaxPct);
    if (Number.isFinite(tv) && tv >= 0) return tv;
  }
  return 8.875;
}
function calcUsPreTaxTotal(basePrice, taxPct = 8.875, tipPct = 0) {
  const p = Number(basePrice) || 0;
  if (!(p > 0)) return 0;
  return +(p * (1 + Math.max(0, Number(taxPct) || 0) / 100 + Math.max(0, Number(tipPct) || 0) / 100)).toFixed(2);
}

// Stage 3: Itinerary Cross-Reference Helpers
const STOP_LOGISTICS_RE = /(?:טיס[הת]|שדה\s*תעופה|נמל\s*תעופה|מלון|צ׳ק[\s-]*אין|צ׳ק[\s-]*אאוט|חני[יה]|מנוחה|נסיעה|העברה|דירה|איסוף\s*רכב|החזרת\s*רכב|\bflight\b|\bairport\b|\bhotel\b|\bairbnb\b|check[\s-]?(?:in|out)|\bparking\b|\btransfer\b|\bdrive\b)/i;

function shiftISODateDays(iso, delta = 0) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return todayISO(delta);
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + delta));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

// Stage 4: Dedicated Trip Expense Relative Date ("לפני X ימים" — NEVER task-deadline "באיחור X ימים"!)
function formatTripRelativeDate(iso = '') {
  const s = String(iso || '').trim().slice(0, 10);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return s ? formatShortHebDate(s).replace(/באיחור/g, 'לפני') : '';
  const today = todayISO(0);
  const tm = today.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const dUtc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const tUtc = tm ? Date.UTC(Number(tm[1]), Number(tm[2]) - 1, Number(tm[3])) : dUtc;
  const diff = Math.round((dUtc - tUtc) / 86400000);
  if (diff === 0) return 'היום';
  if (diff === -1) return 'אתמול';
  if (diff === -2) return 'לפני יומיים';
  if (diff < -2 && diff >= -30) return `לפני ${Math.abs(diff)} ימים`;
  if (diff === 1) return 'מחר';
  if (diff > 1 && diff <= 30) return `בעוד ${diff} ימים`;
  return `${Number(m[3])}/${Number(m[2])}/${String(m[1]).slice(-2)}`;
}

// Stage 4: Native 0KB Interactive SVG Donut Chart (strictly entryType === 'expense', circle stroke-dasharray)
function buildTripDonutChartHtml(scopedExpenses = [], sum = null, activeCat = '') {
  const byCat = {};
  const countByCat = {};
  let totalAg = 0;
  for (const e of scopedExpenses) {
    if (!e || e.entryType !== 'expense') continue;
    const ag = Math.max(0, Math.round(Number(sum?.entryMeta?.get(e.id)?.effectiveCostAg ?? e.amountAgorot) || 0));
    if (ag <= 0) continue;
    const cid = TRIP_CATEGORIES[e.category] ? e.category : 'other';
    byCat[cid] = (byCat[cid] || 0) + ag;
    countByCat[cid] = (countByCat[cid] || 0) + 1;
    totalAg += ag;
  }
  const rows = Object.entries(byCat)
    .map(([cid, ag]) => ({ cid, ag, count: countByCat[cid] || 0, cat: TRIP_CATEGORIES[cid] || TRIP_CATEGORIES.other }))
    .sort((a, b) => b.ag - a.ag);

  if (!rows.length || totalAg <= 0) {
    return `<div class="card empty-box"><div style="font-size:32px">🍩</div><strong>אין עדיין הוצאות להצגה בחלוקה</strong></div>`;
  }

  const selRow = activeCat ? rows.find(r => r.cid === activeCat) || null : null;
  const R = 64;
  const C = 2 * Math.PI * R;
  let offset = 0;
  const gapPx = rows.length > 1 ? 2.2 : 0;

  const circles = rows.map(r => {
    const frac = r.ag / totalAg;
    const rawLen = frac * C;
    const segLen = Math.max(2, rawLen - gapPx);
    const isSel = selRow && selRow.cid === r.cid;
    const isDim = Boolean(selRow && !isSel);
    const sw = isSel ? 26 : 21;
    const dashOffset = (-offset).toFixed(2);
    offset += rawLen;
    return `<circle cx="90" cy="90" r="${R}" fill="none" stroke="${r.cat.color}" stroke-width="${sw}" stroke-dasharray="${segLen.toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${dashOffset}" transform="rotate(-90 90 90)" class="v86-donut-slice ${isSel ? 'is-sel' : ''} ${isDim ? 'is-dim' : ''}" data-act="v86-donut-cat" data-val="${esc(r.cid)}" />`;
  }).join('');

  const centerTitle = selRow ? `${selRow.cat.icon} ${selRow.cat.label}` : 'סה״כ הוצאות';
  const centerVal = formatILS(selRow ? selRow.ag : totalAg);
  const centerSub = selRow
    ? `${Math.round((selRow.ag / totalAg) * 100)}% • ${selRow.count} הוצאות`
    : `${scopedExpenses.length} הוצאות`;

  const legendHtml = rows.map(r => {
    const pct = Math.max(1, Math.round((r.ag / totalAg) * 100));
    const isSel = selRow && selRow.cid === r.cid;
    return `
      <button type="button" data-act="v86-donut-cat" data-val="${esc(r.cid)}" class="v86-donut-row ${isSel ? 'is-active' : ''}">
        <span class="v86-donut-row-start">
          <span class="v86-donut-dot" style="background:${r.cat.color}"></span>
          <span class="v86-donut-ico">${r.cat.icon}</span>
          <span class="v86-donut-lbl">${esc(r.cat.label)}</span>
          <span class="v86-donut-cnt">(${r.count})</span>
        </span>
        <span class="v86-donut-row-end mono">
          <strong>${formatILS(r.ag)}</strong>
          <span class="v86-donut-pct">${pct}%</span>
        </span>
      </button>
    `;
  }).join('');

  return `
    <section class="card v86-donut-card">
      <div class="v86-donut-stage">
        <svg viewBox="0 0 180 180" class="v86-donut-svg" role="img" aria-label="חלוקת הוצאות לפי קטגוריות">
          <circle cx="90" cy="90" r="${R}" fill="none" stroke="rgba(148,163,184,0.16)" stroke-width="21" />
          ${circles}
        </svg>
        <button type="button" data-act="v86-donut-cat" data-val="" class="v86-donut-center" aria-label="נקה סינון קטגוריה">
          <span class="v86-dc-lbl truncate">${esc(centerTitle)}</span>
          <strong class="v86-dc-val mono">${centerVal}</strong>
          <span class="v86-dc-sub">${esc(centerSub)}</span>
        </button>
      </div>
      <div class="v86-donut-legend">${legendHtml}</div>
    </section>
  `;
}

// Stage 4: Exact Agora-Accurate "מי שילם עד עכשיו?" 2-Layer Summary
function computeWhoPaidSummary(sum) {
  let ronenPaidAg = 0;
  let adiPaidAg = 0;
  let ronenShareAg = 0;
  let adiShareAg = 0;
  let ronenCount = 0;
  let adiCount = 0;
  let jointPaidAg = 0;
  let jointCount = 0;

  for (const e of (sum?.entries || [])) {
    if (!e || e.entryType !== 'expense') continue;
    const meta = sum.entryMeta?.get(e.id) || null;
    const effAg = Math.max(0, Math.round(Number(meta?.effectiveCostAg ?? e.amountAgorot) || 0));

    if (e.paymentMethod === 'joint_card') {
      jointPaidAg += effAg;
      jointCount += 1;
      continue;
    }

    const shares = meta?.shares || { ronen: effAg - Math.floor(effAg / 2), adi: Math.floor(effAg / 2) };
    ronenShareAg += shares.ronen;
    adiShareAg += shares.adi;

    let contribR = 0;
    let contribA = 0;
    if (meta?.kind === 'shared_pool_expense' && meta.fundedAgorot) {
      const f = meta.fundedAgorot;
      contribR = (f.ronen || 0) + ((f.joint || 0) - Math.floor((f.joint || 0) / 2));
      contribA = Math.max(0, effAg - contribR);
    } else if (e.paidBy === 'ronen') {
      contribR = effAg;
    } else if (e.paidBy === 'adi') {
      contribA = effAg;
    } else {
      contribR = effAg - Math.floor(effAg / 2);
      contribA = effAg - contribR;
    }

    ronenPaidAg += contribR;
    adiPaidAg += contribA;
    if (e.paidBy === 'ronen') ronenCount += 1;
    else if (e.paidBy === 'adi') adiCount += 1;
    else {
      if (contribR > 0) ronenCount += 1;
      if (contribA > 0) adiCount += 1;
    }
  }

  const bb = sum?.balanceBreakdown || {};
  const closeSettleAg = (bb.poolCloseoutAgorot || 0) + (bb.settlementAgorot || 0);
  const personalTotalAg = ronenPaidAg + adiPaidAg;
  return {
    ronenPaidAg, adiPaidAg, ronenShareAg, adiShareAg,
    ronenCount, adiCount, jointPaidAg, jointCount,
    personalTotalAg, closeSettleAg
  };
}

function getTripItineraryStopsSafe(tripId) {
  if (!tripId) return [];
  const S = typeof window !== 'undefined' ? window.__PULSE_ITINERARY_STORE__ : null;
  if (S && typeof S.getTripItems === 'function') {
    return S.getTripItems(tripId) || [];
  }
  try {
    const raw = JSON.parse(localStorage.getItem('ra_v85_trip_itinerary_v1') || '{}');
    const bag = raw?.[tripId];
    if (bag && typeof bag === 'object') return Object.values(bag).filter(x => x && x.title);
  } catch {}
  return [];
}

function isLogisticsItineraryStop(stop) {
  if (!stop) return false;
  if (stop.color === 'slate') return true;
  return STOP_LOGISTICS_RE.test(String(stop.title || ''));
}

function inferCategoryFromStop(stop, expensesList = null) {
  if (!stop) return 'food';
  const fromTitle = inferTripCategory(stop.title || '', null, { expensesList });
  if (fromTitle) return fromTitle;
  const fromNote = inferTripCategory(stop.note || '', null, { expensesList });
  if (fromNote) return fromNote;
  const pt = String(stop.placeType || '').trim().toLowerCase();
  if (pt) {
    if (/(cafe|coffee|bar|pub|bakery|gelato|dessert)/i.test(pt)) return 'coffee';
    if (/(winery|museum|church|castle|beach|park|view|nature|cruise|tour|attraction|theater|gallery)/i.test(pt)) return 'attractions';
    if (/(restaurant|food|bistro|grill|steak|pizza|burger)/i.test(pt)) return 'food';
    if (/(shop|store|mall|market|outlet|pharmacy)/i.test(pt)) return 'shopping';
    if (/(hotel|lodging|resort)/i.test(pt)) return 'stay';
    if (/(airport|transit|train|bus|parking|car_rental|gas)/i.test(pt)) return 'transport';
  }
  if (stop.color === 'amber') return 'food';
  if (stop.color === 'rose') return 'shopping';
  if (stop.color === 'emerald' || stop.color === 'teal') return 'attractions';
  if (stop.color === 'slate') return /(?:מלון|דירה|hotel|airbnb)/i.test(stop.title || '') ? 'stay' : 'transport';
  return 'other';
}

function getStopLinkedSpentMap(tripId, expensesList = []) {
  const out = new Map();
  if (!tripId || !Array.isArray(expensesList)) return out;
  for (const e of expensesList) {
    if (!e || e.tripId !== tripId || e.entryType !== 'expense') continue;
    const sid = e.itineraryItemId || getTripExpMeta(e.id)?.itineraryItemId || '';
    if (!sid) continue;
    let rec = out.get(sid);
    if (!rec) { rec = { count: 0, byCur: {}, totalIlsAg: 0 }; out.set(sid, rec); }
    rec.count += 1;
    const cur = String(e.currency || 'ILS').toUpperCase();
    const cents = Math.max(0, Math.round(Number(e.foreignCents) || 0));
    if (cents > 0) rec.byCur[cur] = (rec.byCur[cur] || 0) + cents;
    rec.totalIlsAg += Math.max(0, Math.round(Number(e.amountAgorot) || 0));
  }
  return out;
}

function formatStopSpentBadge(spentRec) {
  if (!spentRec || spentRec.count <= 0) return '';
  const fmtCents = (c) => {
    const v = c / 100;
    return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/\.00$/, '');
  };
  const parts = Object.entries(spentRec.byCur).map(([cur, cents]) => `${getCurrSym(cur)}${fmtCents(cents)}`);
  const main = parts.length ? parts.join('+') : formatILS(spentRec.totalIlsAg);
  return `${main} ✓`;
}

function getRankedItineraryStopsForExpense(tripId, targetDate, queryStr = '', expensesList = []) {
  const stops = getTripItineraryStopsSafe(tripId);
  if (!stops.length) return [];
  const q = String(queryStr || '').trim().toLowerCase();
  const today = todayISO(0);
  const selDate = targetDate || today;
  const isToday = selDate === today;
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const isLateNight = isToday && nowMin < 240; // 00:00 - 04:00
  const yesterday = shiftISODateDays(today, -1);
  const spentMap = getStopLinkedSpentMap(tripId, expensesList);

  const candidates = [];
  if (q.length >= 2) {
    // Cross-day search across ALL trip stops (including backlog)
    for (const s of stops) {
      const lowTitle = String(s.title || '').toLowerCase();
      const lowNote = String(s.note || '').toLowerCase();
      let matchBonus = 0;
      if (lowTitle.startsWith(q)) matchBonus = 320;
      else if (lowTitle.split(/[\s/,-]+/).some(w => w.startsWith(q))) matchBonus = 260;
      else if (lowTitle.includes(q)) matchBonus = 200;
      else if (lowNote.includes(q)) matchBonus = 140;
      else continue;
      const sameDayBonus = s.day === selDate ? 45 : 0;
      const logPenalty = isLogisticsItineraryStop(s) ? -25 : 0;
      candidates.push({
        stop: s,
        cat: inferCategoryFromStop(s, expensesList),
        spentBadge: formatStopSpentBadge(spentMap.get(s.id)),
        rank: matchBonus + sameDayBonus + logPenalty
      });
    }
    candidates.sort((a, b) => b.rank - a.rank);
    return candidates.slice(0, 6);
  }

  // Empty or 1-char query: stops for selected date (+ yesterday evening if 00:00-04:00 today)
  for (const s of stops) {
    const isTargetDay = s.day === selDate;
    const isYesterdayLate = isLateNight && s.day === yesterday && Number(s.endMin || 0) >= 18 * 60;
    if (!isTargetDay && !isYesterdayLate) continue;
    if (q.length === 1 && !String(s.title || '').toLowerCase().includes(q)) continue;

    const logistics = isLogisticsItineraryStop(s);
    const sMin = Number(s.startMin) || 0;
    const eMin = Number(s.endMin) || (sMin + 60);
    const dur = Math.max(15, eMin - sMin);
    const mid = (sMin + eMin) / 2;

    let tier = 1;
    let distScore = 0;
    if (isToday && isTargetDay) {
      const activeNow = sMin <= nowMin && eMin >= nowMin;
      const justEnded = nowMin > eMin && (nowMin - eMin) <= 90;
      if (activeNow && !logistics) tier = 0;
      else if (justEnded && !logistics && !s.done) tier = 0.3;
      else if (!logistics && !s.done) tier = 1;
      else if (!logistics && s.done) tier = 2;
      else tier = 3;
      distScore = Math.abs(mid - nowMin);
    } else if (isYesterdayLate) {
      tier = logistics ? 3.5 : 1.5;
      distScore = (1440 - eMin) + nowMin;
    } else {
      tier = logistics ? 3 : (s.done ? 2 : 1);
      distScore = sMin;
    }

    const durPenalty = dur >= 300 ? 120 : 0;
    candidates.push({
      stop: s,
      cat: inferCategoryFromStop(s, expensesList),
      spentBadge: formatStopSpentBadge(spentMap.get(s.id)),
      tier,
      sortKey: distScore + durPenalty
    });
  }

  candidates.sort((a, b) => (a.tier - b.tier) || (a.sortKey - b.sortKey));
  return candidates.slice(0, 7);
}

function injectV86InlineCss() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('v86-travel-ui-css')) return;
  const st = document.createElement('style');
  st.id = 'v86-travel-ui-css';
  st.textContent = `
    .v82-suggest-chip.is-itinerary {
      border-color: rgba(14, 165, 233, 0.42) !important;
      background: rgba(14, 165, 233, 0.11) !important;
      color: var(--text-1, #0f172a) !important;
    }
    html.dark .v82-suggest-chip.is-itinerary {
      background: rgba(56, 189, 248, 0.18) !important;
      border-color: rgba(56, 189, 248, 0.44) !important;
      color: #f0f9ff !important;
    }
    .v82-suggest-chip.is-itinerary.has-spent {
      border-color: rgba(5, 150, 105, 0.44) !important;
      background: rgba(16, 185, 129, 0.12) !important;
    }
    .v86-stop-spent-tag {
      font-size: 10.5px;
      font-weight: 900;
      padding: 1px 5px;
      border-radius: 999px;
      background: rgba(5, 150, 105, 0.18);
      color: #047857;
      margin-inline-start: 2px;
      direction: ltr;
      unicode-bidi: embed;
    }
    html.dark .v86-stop-spent-tag {
      background: rgba(16, 185, 129, 0.28);
      color: #6ee7b7;
    }
    .v86-link-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 3px 9px;
      border-radius: 9px;
      background: rgba(14, 165, 233, 0.11);
      border: 1px solid rgba(14, 165, 233, 0.28);
      font-size: 11px;
      font-weight: 800;
      color: #0369a1;
      min-height: 24px;
    }
    html.dark .v86-link-bar {
      background: rgba(56, 189, 248, 0.16);
      border-color: rgba(56, 189, 248, 0.34);
      color: #7dd3fc;
    }
    .v86-link-unlink {
      border: 0;
      background: rgba(14, 165, 233, 0.16);
      color: inherit;
      border-radius: 7px;
      padding: 2px 7px;
      font-size: 10.5px;
      font-weight: 900;
      cursor: pointer;
      flex-shrink: 0;
    }
    /* Stage 4: High-contrast date header (Fix #2 from 21.12 screenshot) */
    #travel-view-expenses .trip-day-head,
    .v82-travel-wrap .trip-day-head {
      background: rgba(255, 255, 255, 0.86);
      color: #0f172a !important;
      padding: 7px 12px;
      border-radius: 12px;
      border: 1px solid rgba(15, 23, 42, 0.08);
      font-weight: 900;
      font-size: 12.5px;
      margin-bottom: 8px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      box-shadow: 0 2px 8px rgba(15, 23, 42, 0.06);
    }
    html.dark #travel-view-expenses .trip-day-head,
    html.dark .v82-travel-wrap .trip-day-head {
      background: rgba(15, 23, 42, 0.82);
      color: #f8fafc !important;
      border-color: rgba(148, 163, 184, 0.22);
    }
    .v86-exp-seg {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 4px;
      padding: 4px;
      border-radius: 14px;
      background: rgba(255, 255, 255, 0.84);
      border: 1px solid var(--border, rgba(15, 23, 42, 0.1));
      box-shadow: 0 2px 10px rgba(15, 23, 42, 0.06);
    }
    html.dark .v86-exp-seg {
      background: rgba(15, 23, 42, 0.78);
      border-color: rgba(148, 163, 184, 0.2);
    }
    .v86-exp-seg button {
      border: 0;
      border-radius: 10px;
      padding: 8px 10px;
      min-height: 38px;
      font-size: 13px;
      font-weight: 900;
      font-family: inherit;
      background: transparent;
      color: var(--text-2, #475569);
      cursor: pointer;
      touch-action: manipulation;
    }
    .v86-exp-seg button.is-active {
      background: linear-gradient(135deg, #4f46e5, #6366f1);
      color: #ffffff;
      box-shadow: 0 3px 10px rgba(79, 70, 229, 0.26);
    }
    .v86-top-tools-slot {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
      align-items: center;
    }
    .v86-top-tools-slot:empty {
      display: none;
    }
    .v86-top-tools-slot > button {
      flex: 1 1 auto;
      min-height: 36px;
      font-size: 12px !important;
      padding: 7px 10px !important;
      border-radius: 11px !important;
    }
    /* Interactive SVG Donut Chart */
    .v86-donut-card {
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .v86-donut-stage {
      position: relative;
      width: 196px;
      height: 196px;
      margin: 0 auto;
    }
    .v86-donut-svg {
      width: 100%;
      height: 100%;
      display: block;
      overflow: visible;
    }
    .v86-donut-slice {
      cursor: pointer;
      transition: stroke-width 0.18s ease, opacity 0.18s ease;
    }
    .v86-donut-slice.is-dim {
      opacity: 0.34;
    }
    .v86-donut-center {
      position: absolute;
      inset: 34px;
      border: 0;
      border-radius: 999px;
      background: transparent;
      color: inherit;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 2px;
      padding: 6px;
      cursor: pointer;
      text-align: center;
      font-family: inherit;
    }
    .v86-dc-lbl {
      font-size: 11.5px;
      font-weight: 800;
      color: var(--text-2, #64748b);
      max-width: 112px;
    }
    .v86-dc-val {
      font-size: 20px;
      font-weight: 900;
      line-height: 1.1;
    }
    .v86-dc-sub {
      font-size: 10.5px;
      font-weight: 700;
      color: var(--text-3, #94a3b8);
    }
    .v86-donut-legend {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .v86-donut-row {
      width: 100%;
      min-height: 44px;
      padding: 8px 11px;
      border-radius: 12px;
      border: 1.5px solid var(--border, rgba(15, 23, 42, 0.08));
      background: var(--bg-elev, rgba(148, 163, 184, 0.08));
      color: inherit;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      cursor: pointer;
      font-family: inherit;
      touch-action: manipulation;
      transition: border-color 0.15s ease, background 0.15s ease;
    }
    .v86-donut-row.is-active {
      border-color: var(--indigo, #4f46e5);
      background: rgba(79, 70, 229, 0.12);
    }
    .v86-donut-row-start {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    .v86-donut-dot {
      width: 10px;
      height: 10px;
      border-radius: 999px;
      flex-shrink: 0;
    }
    .v86-donut-ico { font-size: 15px; flex-shrink: 0; }
    .v86-donut-lbl { font-size: 13px; font-weight: 800; }
    .v86-donut-cnt { font-size: 11px; color: var(--text-3, #94a3b8); font-weight: 700; }
    .v86-donut-row-end {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      font-size: 13px;
      flex-shrink: 0;
    }
    .v86-donut-pct {
      font-size: 11px;
      font-weight: 800;
      padding: 2px 6px;
      border-radius: 999px;
      background: rgba(148, 163, 184, 0.16);
      color: var(--text-2, #475569);
    }
    html.dark .v86-donut-pct { color: #cbd5e1; }
    .v86-active-filter-chip {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 6px 12px;
      min-height: 36px;
      border-radius: 999px;
      border: 1.5px solid rgba(79, 70, 229, 0.4);
      background: rgba(79, 70, 229, 0.12);
      color: var(--indigo, #4338ca);
      font-size: 12px;
      font-weight: 900;
      font-family: inherit;
      cursor: pointer;
    }
    html.dark .v86-active-filter-chip {
      color: #c7d2fe;
      background: rgba(99, 102, 241, 0.24);
    }
    /* Stage 4: Lean 2-Layer Who-Paid Card */
    .v86-who-card {
      padding: 13px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .v86-who-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 13px;
      font-weight: 900;
    }
    .v86-who-row {
      width: 100%;
      min-height: 44px;
      padding: 8px 11px;
      border-radius: 12px;
      border: 1.5px solid var(--border, rgba(15, 23, 42, 0.08));
      background: var(--bg-elev, rgba(148, 163, 184, 0.08));
      color: inherit;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      cursor: pointer;
      font-family: inherit;
      text-align: right;
      touch-action: manipulation;
    }
    .v86-who-row.is-active {
      border-color: var(--indigo, #4f46e5);
      background: rgba(79, 70, 229, 0.12);
    }
    .v86-who-close-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 7px 11px;
      border-radius: 10px;
      background: rgba(79, 70, 229, 0.08);
      font-size: 12px;
      font-weight: 800;
    }
    .v86-who-divider {
      height: 1px;
      background: var(--border, rgba(148, 163, 184, 0.28));
      margin: 2px 0;
    }
    .v86-bal-total-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      margin-top: 6px;
      padding: 3px 10px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.2);
      font-size: 11.5px;
      font-weight: 800;
    }
    .v86-cash-subhead-btn {
      border: 1px solid rgba(13, 148, 136, 0.35);
      background: rgba(13, 148, 136, 0.14);
      color: var(--teal, #0f766e);
      border-radius: 10px;
      padding: 6px 10px;
      min-height: 36px;
      font-size: 11.5px;
      font-weight: 900;
      font-family: inherit;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
    }
    html.dark .v86-cash-subhead-btn {
      color: #5eead4;
      background: rgba(20, 184, 166, 0.2);
    }
    .v86-daytrip-banner {
      padding: 9px 11px;
      border-radius: 12px;
      background: rgba(14, 165, 233, 0.11);
      border: 1px solid rgba(14, 165, 233, 0.30);
      color: #0369a1;
      font-size: 11.5px;
      font-weight: 800;
      line-height: 1.4;
    }
    html.dark .v86-daytrip-banner {
      background: rgba(56, 189, 248, 0.16);
      border-color: rgba(56, 189, 248, 0.34);
      color: #7dd3fc;
    }
    .v87-vault-pin-bar {
      display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 9px 12px;
      border-radius: 14px; background: linear-gradient(135deg, rgba(79, 70, 229, 0.12), rgba(14, 165, 233, 0.10)), var(--card, #ffffff);
      border: 1.5px solid rgba(79, 70, 229, 0.28); box-shadow: 0 3px 10px rgba(15, 23, 42, 0.06);
    }
    html.dark .v87-vault-pin-bar { background: linear-gradient(135deg, rgba(99, 102, 241, 0.22), rgba(14, 165, 233, 0.16)), var(--card, #111a2e); border-color: rgba(129, 140, 248, 0.36); }
    .v87-tax-tip-bar { display: flex; flex-wrap: wrap; gap: 5px; padding: 6px 8px; border-radius: 11px; background: rgba(14, 165, 233, 0.09); border: 1px solid rgba(14, 165, 233, 0.26); align-items: center; }
    .v87-tax-tip-bar .mini-act { font-size: 11.5px; padding: 6px 9px; min-height: 34px; }
    .v87-vault-card { padding: 11px 12px; border-radius: 14px; border: 1.5px solid var(--border, rgba(15, 23, 42, 0.1)); background: var(--bg-elev, rgba(148, 163, 184, 0.08)); display: flex; flex-direction: column; gap: 6px; }
    .v87-vault-card.is-pinned { border-color: var(--indigo, #4f46e5); background: rgba(79, 70, 229, 0.08); }
    /* Upgrade #1 (v8.8.0): Hotel-Style Date Range Card & RTL Calendar Modal */
    .v88-date-card-wrap { display: flex; flex-direction: column; gap: 4px; }
    .v88-date-card {
      width: 100%; min-height: 46px; padding: 9px 12px; border-radius: 13px;
      border: 1.5px solid var(--border, rgba(15, 23, 42, 0.14));
      background: var(--bg-elev, rgba(148, 163, 184, 0.09));
      color: inherit; font-family: inherit; cursor: pointer;
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      text-align: right; touch-action: manipulation; transition: border-color 0.15s ease, background 0.15s ease;
    }
    .v88-date-card.has-dates {
      border-color: rgba(79, 70, 229, 0.36);
      background: rgba(79, 70, 229, 0.07);
    }
    html.dark .v88-date-card.has-dates {
      border-color: rgba(129, 140, 248, 0.42);
      background: rgba(99, 102, 241, 0.16);
    }
    .v88-date-card-main { display: inline-flex; align-items: center; gap: 7px; min-width: 0; flex: 1; }
    .v88-date-card-ico { font-size: 16px; flex-shrink: 0; }
    .v88-date-card-txt { font-size: 13.5px; font-weight: 900; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .v88-date-card-badge {
      flex-shrink: 0; font-size: 11px; font-weight: 900; padding: 3px 9px; border-radius: 999px;
      background: rgba(148, 163, 184, 0.18); color: var(--text-2, #475569); white-space: nowrap;
    }
    .v88-date-card-badge.is-set { background: rgba(79, 70, 229, 0.16); color: #4338ca; }
    html.dark .v88-date-card-badge { color: #cbd5e1; }
    html.dark .v88-date-card-badge.is-set { background: rgba(129, 140, 248, 0.28); color: #e0e7ff; }
    .v88-cal-bd, .v88-qa-bd {
      position: fixed; inset: 0; z-index: 985; background: rgba(8, 12, 24, 0.64);
      display: flex; align-items: flex-start; justify-content: center;
      padding: max(14px, env(safe-area-inset-top)) 10px 14px; direction: rtl;
    }
    .v88-cal-card, .v88-qa-card {
      width: 100%; max-width: 410px; max-height: calc(100dvh - max(24px, env(safe-area-inset-top)) - 16px);
      background: var(--card, #ffffff); color: var(--text-1, #0f172a);
      border-radius: 22px; border: 1px solid var(--border, rgba(15, 23, 42, 0.12));
      box-shadow: 0 20px 50px rgba(2, 6, 23, 0.42); overflow-x: hidden; overflow-y: auto; -webkit-overflow-scrolling: touch; overscroll-behavior: contain;
      display: flex; flex-direction: column;
    }
    html.dark .v88-cal-card, html.dark .v88-qa-card { background: #131d31; color: #f8fafc; border-color: rgba(148, 163, 184, 0.22); }
    .v88-cal-hdr, .v88-qa-hdr {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 12px 14px; border-bottom: 1px solid var(--border, rgba(15, 23, 42, 0.1));
      font-size: 15px; font-weight: 900;
    }
    .v88-cal-presets { display: flex; gap: 6px; padding: 9px 14px 4px; }
    .v88-cal-preset {
      flex: 1; min-height: 34px; border-radius: 10px;
      border: 1px solid var(--border, rgba(15, 23, 42, 0.12));
      background: var(--bg-elev, rgba(148, 163, 184, 0.1)); color: inherit;
      font-size: 12px; font-weight: 800; font-family: inherit; cursor: pointer; touch-action: manipulation;
    }
    .v88-cal-nav { display: flex; align-items: center; justify-content: space-between; padding: 6px 14px; }
    .v88-cal-nav-btn {
      width: 38px; height: 38px; border-radius: 11px; border: 1px solid var(--border, rgba(15, 23, 42, 0.12));
      background: var(--bg-elev, rgba(148, 163, 184, 0.12)); color: inherit;
      font-size: 18px; font-weight: 900; cursor: pointer; touch-action: manipulation;
      display: inline-flex; align-items: center; justify-content: center;
    }
    .v88-cal-month-lbl { font-size: 14.5px; font-weight: 900; }
    .v88-cal-dows {
      display: grid; grid-template-columns: repeat(7, minmax(0, 1fr));
      padding: 2px 10px 4px; text-align: center; font-size: 11px; font-weight: 800; color: var(--text-3, #94a3b8);
    }
    .v88-cal-grid {
      display: grid; grid-template-columns: repeat(7, minmax(0, 1fr));
      row-gap: 4px; padding: 2px 10px 8px;
    }
    .v88-cal-empty { height: 40px; }
    .v88-cal-day {
      height: 40px; min-width: 0; border: 0; background: transparent; color: inherit;
      font-size: 13.5px; font-weight: 800; font-family: inherit; cursor: pointer;
      border-radius: 10px; touch-action: manipulation; position: relative;
      display: inline-flex; align-items: center; justify-content: center;
    }
    .v88-cal-day.is-past { opacity: 0.48; }
    .v88-cal-day.is-today:not(.is-start):not(.is-end):not(.is-single) {
      box-shadow: inset 0 0 0 1.5px #4f46e5; color: #4f46e5;
    }
    html.dark .v88-cal-day.is-today:not(.is-start):not(.is-end):not(.is-single) { color: #a5b4fc; box-shadow: inset 0 0 0 1.5px #818cf8; }
    .v88-cal-day.is-in-range {
      background: rgba(79, 70, 229, 0.16); color: #312e81; border-radius: 0;
    }
    html.dark .v88-cal-day.is-in-range { background: rgba(99, 102, 241, 0.30); color: #e0e7ff; }
    .v88-cal-day.is-start {
      background: linear-gradient(135deg, #4f46e5, #6366f1); color: #ffffff !important; opacity: 1;
      border-radius: 0 12px 12px 0;
    }
    .v88-cal-day.is-end {
      background: linear-gradient(135deg, #4f46e5, #6366f1); color: #ffffff !important; opacity: 1;
      border-radius: 12px 0 0 12px;
    }
    .v88-cal-day.is-single {
      background: linear-gradient(135deg, #4f46e5, #0d9488); color: #ffffff !important; opacity: 1;
      border-radius: 12px;
    }
    .v88-cal-status {
      margin: 2px 14px 8px; padding: 7px 10px; border-radius: 10px; text-align: center;
      background: var(--bg-elev, rgba(148, 163, 184, 0.1)); font-size: 12px; font-weight: 800; color: var(--text-2, #475569);
    }
    .v88-cal-status.has-val { background: rgba(79, 70, 229, 0.10); color: #3730a3; }
    html.dark .v88-cal-status.has-val { background: rgba(99, 102, 241, 0.22); color: #e0e7ff; }
    .v88-cal-foot {
      display: flex; gap: 8px; padding: 10px 14px max(10px, env(safe-area-inset-bottom));
      border-top: 1px solid var(--border, rgba(15, 23, 42, 0.1));
    }
    /* Upgrade #2: Drive Auto-Sync Toggle */
    .v88-drive-toggle {
      display: flex; align-items: center; gap: 10px; padding: 9px 11px; border-radius: 13px;
      border: 1.5px solid rgba(16, 185, 129, 0.34); background: rgba(16, 185, 129, 0.09);
      cursor: pointer; touch-action: manipulation;
    }
    html.dark .v88-drive-toggle { background: rgba(16, 185, 129, 0.16); border-color: rgba(52, 211, 153, 0.36); }
    .v88-drive-toggle input { width: 19px; height: 19px; accent-color: #059669; flex-shrink: 0; }
    .v88-drive-toggle span { display: flex; flex-direction: column; gap: 1px; font-size: 12.5px; line-height: 1.3; }
    .v88-drive-toggle small { font-size: 10.5px; color: var(--text-2, #475569); font-weight: 700; }
    html.dark .v88-drive-toggle small { color: #cbd5e1; }
    /* Upgrade #3: Trip Quick Actions Modal */
    .v88-qa-body { padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; }
    .v88-qa-btn {
      width: 100%; min-height: 46px; padding: 10px 13px; border-radius: 13px;
      border: 1.5px solid var(--border, rgba(15, 23, 42, 0.1));
      background: var(--bg-elev, rgba(148, 163, 184, 0.09)); color: inherit;
      font-size: 13.5px; font-weight: 900; font-family: inherit; cursor: pointer;
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      touch-action: manipulation; text-align: right;
    }
    .v88-qa-btn.is-primary { border-color: rgba(79, 70, 229, 0.32); background: rgba(79, 70, 229, 0.10); color: #3730a3; }
    html.dark .v88-qa-btn.is-primary { color: #c7d2fe; background: rgba(99, 102, 241, 0.22); }
    .v88-qa-btn.is-emerald { border-color: rgba(5, 150, 105, 0.34); background: rgba(16, 185, 129, 0.11); color: #047857; }
    html.dark .v88-qa-btn.is-emerald { color: #6ee7b7; background: rgba(16, 185, 129, 0.22); }
    .v88-qa-btn.is-danger { border-color: rgba(225, 29, 72, 0.32); background: rgba(225, 29, 72, 0.10); color: #e11d48; }
    html.dark .v88-qa-btn.is-danger { color: #fda4af; background: rgba(225, 29, 72, 0.22); }
  `;
  document.head.appendChild(st);
}
function loadTripTitleHistory() {
try {
const arr = JSON.parse(localStorage.getItem(V82_TITLE_HIST_KEY) || '[]');
if (Array.isArray(arr)) return arr.filter(x => x && typeof x.t === 'string' && x.t.trim());
} catch {}
return [];
}
function recordTripTitleHistory(title = '', cat = 'food') {
const clean = String(title || '').trim();
if (!clean || clean.length < 2) return;
try {
const list = loadTripTitleHistory();
const key = clean.toLowerCase();
const idx = list.findIndex(x => String(x.t || '').trim().toLowerCase() === key);
if (idx >= 0) {
list[idx] = { t: clean, cat: cat || list[idx].cat || 'food', n: (Number(list[idx].n) || 1) + 1, ts: Date.now() };
} else {
list.unshift({ t: clean, cat: cat || 'food', n: 1, ts: Date.now() });
}
list.sort((a, b) => (b.n - a.n) || ((b.ts || 0) - (a.ts || 0)));
localStorage.setItem(V82_TITLE_HIST_KEY, JSON.stringify(list.slice(0, 80)));
} catch {}
}
function highlightMatchHtml(label = '', query = '') {
const q = String(query || '').trim();
if (!q) return esc(label);
const idx = label.toLowerCase().indexOf(q.toLowerCase());
if (idx < 0) return esc(label);
return `${esc(label.slice(0, idx))}<mark class="v82-hl">${esc(label.slice(idx, idx + q.length))}</mark>${esc(label.slice(idx + q.length))}`;
}
function injectTravelCss() {
if (typeof document === 'undefined') return;
if (window.__PD_TURBO_BUNDLE__) return;
const prev = document.getElementById('v82-travel-css');
if (prev) {
if (prev.getAttribute('data-ver') === V82_VERSION) return;
prev.remove();
}
const link = document.createElement('link');
link.id = 'v82-travel-css';
link.setAttribute('data-ver', V82_VERSION);
link.rel = 'stylesheet';
link.href = `./css/v82-travel-fix.css?v=${V82_VERSION}`;
document.head.appendChild(link);
}
function scheduleWarmOfflineCacheOnce() {
if (typeof caches === 'undefined' || typeof location === 'undefined' || window.__PD_TURBO_BUNDLE__) return;
try {
if (localStorage.getItem('ra_v83_warm_ver') === V82_VERSION) return;
} catch {}
const run = async () => {
try {
const keys = await caches.keys();
const appCacheName = keys.find(k => k.startsWith('pulse-duo-') && !k.startsWith('pulse-duo-media'));
if (!appCacheName) return;
const cache = await caches.open(appCacheName);
const urls = ['./js/engines.js', './js/v82-ios-guard.js', './js/v82-travel-ui.js', './css/v82-travel-fix.css'];
let okAll = 0;
for (const rel of urls) {
const abs = new URL(rel, location.href).href;
try {
const res = await fetch(abs, { cache: 'no-cache' });
if (res && res.status === 200) { await cache.put(abs, res.clone()); okAll++; }
} catch {}
}
if (okAll === urls.length) {
try { localStorage.setItem('ra_v83_warm_ver', V82_VERSION); } catch {}
}
} catch {}
};
setTimeout(() => {
if (typeof requestIdleCallback === 'function') requestIdleCallback(() => { run(); }, { timeout: 3000 });
else run();
}, 5000);
}
function parseNonNegativeAmount(raw = '') {
const s = String(raw ?? '').trim();
if (!s) return { empty: true, valid: false, value: 0 };
if (/^0+(?:[.,]0+)?$/.test(s)) return { empty: false, valid: true, value: 0 };
const ev = evalMathExpr(s);
if (ev.valid && ev.value >= 0) return { empty: false, valid: true, value: ev.value };
if (ev.isExpr && ev.value === 0 && !ev.hasTrailingOp && !/(?:חלוקה|לא תקין|תו)/.test(ev.error || '')) {
return { empty: false, valid: true, value: 0 };
}
return { empty: false, valid: false, value: 0, error: ev.error || '' };
}
function formatDateShortSlash(iso = '') {
const s = String(iso || '').trim();
const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
if (!m) return '';
return `${Number(m[3])}/${Number(m[2])}`;
}
function formatDeltaForUser(deltaAgorot, activeUser = 'ronen', compact = false) {
const d = Math.round(Number(deltaAgorot) || 0);
if (d === 0) return { text: compact ? 'מאוזן' : '₪0 (מאוזן)', cls: 'is-zero', btnCls: 'is-neutral', badgeCls: 'badge-emerald' };
const abs = formatILS(Math.abs(d));
const adiOwesRonen = d > 0;
if (activeUser === 'ronen') {
if (adiOwesRonen) {
return {
text: compact ? `עדי מחזירה לך ${abs}` : `עדי מחזירה לך ${abs}`,
cls: 'is-pos', btnCls: 'is-credit', badgeCls: 'badge-indigo'
};
}
return {
text: compact ? `אתה מחזיר לעדי ${abs}` : `אתה מחזיר לעדי ${abs}`,
cls: 'is-neg', btnCls: 'is-debt', badgeCls: 'badge-pink'
};
}
if (adiOwesRonen) {
return {
text: compact ? `את מחזירה לרונן ${abs}` : `את מחזירה לרונן ${abs}`,
cls: 'is-pos', btnCls: 'is-debt', badgeCls: 'badge-indigo'
};
}
return {
text: compact ? `רונן מחזיר לך ${abs}` : `רונן מחזיר לך ${abs}`,
cls: 'is-neg', btnCls: 'is-credit', badgeCls: 'badge-pink'
};
}
function getOwnerShortLabel(key, activeUser = 'ronen') {
if (key === 'joint') return '🏦 משותף';
if (key === activeUser) return `${USERS[key]?.avatar || ''} שלך`.trim();
return `${USERS[key]?.avatar || ''} ${USERS[key]?.name || key}`.trim();
}
function getPayerBtnLabel(key, activeUser = 'ronen') {
if (key === 'joint') return '🏦 משותף';
if (key === activeUser) return `${USERS[key]?.avatar || ''} אני`.trim();
return `${USERS[key]?.avatar || ''} ${USERS[key]?.name || key}`.trim();
}
function buildWalletChipsHtml(trip, sum, activeUser = 'ronen') {
const o = sum?.pool?.owners;
if (!o) return '';
const order = activeUser === 'adi' ? ['adi', 'ronen', 'joint'] : ['ronen', 'adi', 'joint'];
const chips = [];
for (const k of order) {
const rem = o[k]?.remainingCents || 0;
if (rem > 0) {
const cls = k === 'ronen' ? 'is-ronen' : k === 'adi' ? 'is-adi' : 'is-joint';
chips.push(`<span class="v82-cash-chip ${cls} mono">${getOwnerShortLabel(k, activeUser)} ${formatForeign(rem, trip.currency)}</span>`);
}
}
if (!chips.length) return '';
return `<div class="v82-cash-chips">${chips.join('')}</div>`;
}
function formatPoolOwnerSnippet(trip, sum, activeUser = 'ronen') {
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
function pickSmartCashPayer(sum, currentPayer, activeUser = 'ronen') {
const o = sum?.pool?.owners;
if (!o) return activeUser;
if (currentPayer && o[currentPayer]?.remainingCents > 0) return currentPayer;
const activeWallets = ['ronen', 'adi', 'joint'].filter(k => (o[k]?.remainingCents || 0) > 0);
if (activeWallets.length === 1) return activeWallets[0];
if ((o[activeUser]?.remainingCents || 0) > 0) return activeUser;
return activeWallets[0] || activeUser;
}
function encodeSplitForStorage(whoFor, paidBy, totalAg, customRonenAg = 0) {
const amt = Math.max(0, Math.round(Number(totalAg) || 0));
if (whoFor === 'both') {
const adi = Math.floor(amt / 2);
return { splitType: 'equal', ronenShareAgorot: amt - adi, adiShareAgorot: adi };
}
if (whoFor === 'ronen') {
if (paidBy === 'ronen') return { splitType: 'for_self', ronenShareAgorot: amt, adiShareAgorot: 0 };
if (paidBy === 'adi') return { splitType: 'for_other', ronenShareAgorot: amt, adiShareAgorot: 0 };
return { splitType: 'custom', ronenShareAgorot: amt, adiShareAgorot: 0 };
}
if (whoFor === 'adi') {
if (paidBy === 'adi') return { splitType: 'for_self', ronenShareAgorot: 0, adiShareAgorot: amt };
if (paidBy === 'ronen') return { splitType: 'for_other', ronenShareAgorot: 0, adiShareAgorot: amt };
return { splitType: 'custom', ronenShareAgorot: 0, adiShareAgorot: amt };
}
const r = Math.min(amt, Math.max(0, Math.round(Number(customRonenAg) || 0)));
return { splitType: 'custom', ronenShareAgorot: r, adiShareAgorot: amt - r };
}
function decodeWhoForFromEntry(entry) {
if (!entry) return 'both';
const split = entry.splitType || 'equal';
const pb = entry.paidBy || 'ronen';
if (split === 'equal') return 'both';
if (split === 'for_self') return pb === 'adi' ? 'adi' : 'ronen';
if (split === 'for_other') return pb === 'adi' ? 'ronen' : 'adi';
if (split === 'custom') {
const tot = Math.max(0, Math.round(Number(entry.amountAgorot) || 0));
const r = Math.max(0, Math.round(Number(entry.ronenShareAgorot) || 0));
if (tot > 0 && r === tot) return 'ronen';
if (tot > 0 && r === 0) return 'adi';
return 'custom';
}
return 'both';
}
function resolvePaymentMethod(trip, payMode, paidBy) {
if (payMode === 'cash') {
return trip?.cashMode === 'shared_pool' ? 'shared_pool' : 'personal_cash';
}
return paidBy === 'joint' ? 'joint_card' : 'personal_card';
}
function getDefaultCloseoutAction(sum) {
const o = sum?.pool?.owners;
if (!o) return 'owners';
const r = o.ronen?.remainingCents || 0;
const a = o.adi?.remainingCents || 0;
const j = o.joint?.remainingCents || 0;
if (r > 0 || a > 0) return 'owners';
return j > 0 ? 'joint' : 'owners';
}
function describeCloseoutDelta(deltaAgorot, activeUser = 'ronen') {
const d = Math.round(Number(deltaAgorot) || 0);
if (d === 0) return '₪0 פער';
return formatDeltaForUser(d, activeUser, true).text;
}
const V84_CUSTOM_CL_KEY = 'ra_v84_trip_cl_custom_v1';
const DEFAULT_CUSTOM_CL_ITEMS = [
{ key: 'cust_pills', title: 'כדורים ותרופות קבועות', offsetDays: -2, priority: 'high' }
];
function loadCustomTripChecklist() {
try {
const raw = JSON.parse(localStorage.getItem(V84_CUSTOM_CL_KEY) || 'null');
if (Array.isArray(raw)) return raw.filter(x => x && typeof x.title === 'string' && x.title.trim());
} catch {}
return DEFAULT_CUSTOM_CL_ITEMS.map(x => ({ ...x }));
}
function saveCustomTripChecklist(appRef, items) {
const clean = (items || []).filter(x => x && String(x.title || '').trim()).slice(0, 40).map(x => ({
key: String(x.key || uid('cust')),
title: String(x.title).trim().slice(0, 90),
offsetDays: Number.isFinite(Number(x.offsetDays)) ? Number(x.offsetDays) : -2,
priority: ['medium', 'high', 'urgent'].includes(x.priority) ? x.priority : 'medium'
}));
try { localStorage.setItem(V84_CUSTOM_CL_KEY, JSON.stringify(clean)); } catch {}
const base = appRef?.cloud?.base;
if (base) {
fetch(`${base}/trip_checklist_custom.json`, {
method: 'PUT',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify({ items: clean, updatedAt: new Date().toISOString() })
}).catch(() => {});
}
return clean;
}
async function syncCustomTripChecklistFromCloud(appRef) {
const base = appRef?.cloud?.base;
const now = Date.now();
if (!base || (now - (appRef._v84ClCloudSyncedAt || 0)) < 60000) return;
appRef._v84ClCloudSyncedAt = now;
try {
const clCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null; const clTmr = clCtrl ? setTimeout(() => clCtrl.abort(), 6000) : null; const res = await fetch(`${base}/trip_checklist_custom.json`, clCtrl ? { signal: clCtrl.signal } : {}).finally(() => { if (clTmr) clearTimeout(clTmr); });
if (!res || !res.ok) return;
const data = await res.json();
if (data && Array.isArray(data.items)) {
const prevStr = localStorage.getItem(V84_CUSTOM_CL_KEY) || '';
const nextStr = JSON.stringify(data.items);
if (nextStr !== prevStr) {
localStorage.setItem(V84_CUSTOM_CL_KEY, nextStr);
if (appRef.sheet === 'trip-checklist' && document.activeElement?.id !== 'v84-cl-new-title') {
appRef.renderSheet();
}
}
}
} catch {}
}
export function applyV82TravelUI(app) {
if (!app || app._v82TravelVersion === V82_VERSION) return;
app._v82TravelVersion = V82_VERSION;
app._v82TravelApplied = true;
app._v82TravelFilter = app._v82TravelFilter || 'all';
app._v86ExpSubTab = app._v86ExpSubTab || 'list';
app._v86DonutScope = app._v86DonutScope || 'all';
app._v86DonutCat = app._v86DonutCat || '';
app._v86BalFilter = app._v86BalFilter || '';
app._v82EditDraft = null;
app._v82ReconcileOwner = null;
injectTravelCss();
injectV86InlineCss();
scheduleWarmOfflineCacheOnce();
const reattachAllTripExpMeta = (targetApp) => {
const m = loadTripExpMetaMap();
if (!targetApp?.tripExpensesMap) return;
for (const [eid, e] of Object.entries(targetApp.tripExpensesMap)) {
if (!e) continue;
const saved = m[eid];
if (e.itineraryItemId || e.catManual) {
if (!saved || saved.itineraryItemId !== (e.itineraryItemId || '') || Boolean(saved.catManual) !== Boolean(e.catManual)) {
setTripExpMeta(eid, { itineraryItemId: e.itineraryItemId || '', catManual: Boolean(e.catManual) });
}
} else if (saved) {
if (saved.itineraryItemId) e.itineraryItemId = saved.itineraryItemId;
if (saved.catManual) e.catManual = true;
}
}
};
reattachAllTripExpMeta(app);
const reattachAllTripMeta = (targetApp) => {
const m = loadTripMetaMap();
if (!targetApp?.tripsMap) return;
for (const [tid, t] of Object.entries(targetApp.tripsMap)) {
if (!t) continue;
const saved = m[tid] || {};
const toStore = {}; let needStore = false;
for (const k of V87_EXT_TRIP_FIELDS) {
if (t[k] === undefined && saved[k] !== undefined) t[k] = saved[k];
else if (t[k] !== undefined && JSON.stringify(saved[k]) !== JSON.stringify(t[k])) { toStore[k] = t[k]; needStore = true; }
}
if (needStore) setTripMeta(tid, toStore);
}
};
reattachAllTripMeta(app);
const Proto = Object.getPrototypeOf(app);
const origSaveTripExpV86 = Proto.saveTripExpense;
if (typeof origSaveTripExpV86 === 'function' && !origSaveTripExpV86._v86MetaWrapped) {
const wrappedSaveTE = function (exp, ...rest) {
const eid = exp?.id;
const meta = (exp && (exp.itineraryItemId || exp.catManual))
? { itineraryItemId: exp.itineraryItemId || '', catManual: Boolean(exp.catManual) }
: (eid ? getTripExpMeta(eid) : null);
if (eid && meta) setTripExpMeta(eid, meta);
const out = origSaveTripExpV86.call(this, exp, ...rest);
const stored = eid ? this.tripExpensesMap?.[eid] : null;
if (stored && meta && (meta.itineraryItemId || meta.catManual)) {
if (meta.itineraryItemId) stored.itineraryItemId = meta.itineraryItemId;
if (meta.catManual) stored.catManual = true;
this.cloud?.atomicWrite?.('trip_expenses', stored.id, stored);
this.saveLocalImmediate?.(true);
}
return out;
};
wrappedSaveTE._v86MetaWrapped = true;
Proto.saveTripExpense = wrappedSaveTE;
}
const origSaveTripV86 = Proto.saveTrip;
if (typeof origSaveTripV86 === 'function' && !origSaveTripV86._v86TripMetaWrapped) {
const wrappedSaveTrip = function (trip, ...rest) {
const tid = trip?.id;
const prevMerged = tid ? { ...(getTripMeta(tid) || {}), ...(extractV87ExtTripMeta(this.tripsMap?.[tid]) || {}) } : {};
const mergedExt = { ...prevMerged };
if (trip && typeof trip === 'object') {
for (const k of V87_EXT_TRIP_FIELDS) {
if (Object.prototype.hasOwnProperty.call(trip, k)) mergedExt[k] = trip[k];
}
}
if (tid) setTripMeta(tid, mergedExt);
const out = origSaveTripV86.call(this, trip, ...rest);
const stored = tid ? this.tripsMap?.[tid] : null;
if (stored) {
let wroteExt = false;
for (const k of V87_EXT_TRIP_FIELDS) {
if (mergedExt[k] !== undefined && mergedExt[k] !== null && mergedExt[k] !== '' && mergedExt[k] !== false) {
if (Array.isArray(mergedExt[k]) && !mergedExt[k].length) continue;
if (typeof mergedExt[k] === 'object' && !Array.isArray(mergedExt[k]) && !Object.keys(mergedExt[k]).length) continue;
stored[k] = mergedExt[k]; wroteExt = true;
}
}
if (wroteExt) { this.cloud?.atomicWrite?.('trips', stored.id, stored); this.saveLocalImmediate?.(true); }
}
return out;
};
wrappedSaveTrip._v86TripMetaWrapped = true;
Proto.saveTrip = wrappedSaveTrip;
}
const origHydrateV86 = Proto.hydrateFromCloudRoot;
if (typeof origHydrateV86 === 'function' && !origHydrateV86._v86MetaWrapped) {
const wrappedHydrateTE = function (data, ...rest) {
if (data && data.trip_expenses && typeof data.trip_expenses === 'object') {
const m = loadTripExpMetaMap();
let changed = false;
const liveIds = new Set(Object.keys(data.trip_expenses));
for (const oldId of Object.keys(m)) {
if (!liveIds.has(oldId)) { delete m[oldId]; changed = true; }
}
for (const [eid, raw] of Object.entries(data.trip_expenses)) {
if (raw && typeof raw === 'object' && (raw.itineraryItemId || raw.catManual)) {
const entry = {};
if (raw.itineraryItemId) entry.itineraryItemId = String(raw.itineraryItemId).slice(0, 64);
if (raw.catManual) entry.catManual = true;
m[eid] = entry;
changed = true;
} else if (m[eid] && raw && typeof raw === 'object') {
delete m[eid];
changed = true;
}
}
if (changed) saveTripExpMetaMap();
}
if (data && data.trips && typeof data.trips === 'object') {
const tm = loadTripMetaMap();
let tChanged = false;
const liveTids = new Set(Object.keys(data.trips));
for (const oldTid of Object.keys(tm)) {
if (!liveTids.has(oldTid)) { delete tm[oldTid]; tChanged = true; }
}
for (const [tid, raw] of Object.entries(data.trips)) {
const ext = extractV87ExtTripMeta(raw);
if (ext) { if (JSON.stringify(tm[tid] || {}) !== JSON.stringify(ext)) { tm[tid] = ext; tChanged = true; } }
else if (tm[tid] && raw && typeof raw === 'object') { delete tm[tid]; tChanged = true; }
}
if (tChanged) saveTripMetaMap();
}
const out = origHydrateV86.call(this, data, ...rest);
reattachAllTripExpMeta(this);
reattachAllTripMeta(this);
return out;
};
wrappedHydrateTE._v86MetaWrapped = true;
Proto.hydrateFromCloudRoot = wrappedHydrateTE;
}
const origDeltaV86 = Proto.applyCloudStreamDelta;
if (typeof origDeltaV86 === 'function' && !origDeltaV86._v86MetaWrapped) {
const wrappedDeltaTE = function (p, data, isPatch) {
if (typeof p === 'string' && (p === '/' || p.startsWith('/trip_expenses'))) {
const m = loadTripExpMetaMap();
let changed = false;
const syncObj = (obj) => {
if (!obj || typeof obj !== 'object') return;
for (const [eid, raw] of Object.entries(obj)) {
if (raw === null) { if (m[eid]) { delete m[eid]; changed = true; } }
else if (raw && typeof raw === 'object' && (raw.itineraryItemId || raw.catManual)) {
const entry = {};
if (raw.itineraryItemId) entry.itineraryItemId = String(raw.itineraryItemId).slice(0, 64);
if (raw.catManual) entry.catManual = true;
m[eid] = entry;
changed = true;
}
}
};
if (p === '/' && data?.trip_expenses) syncObj(data.trip_expenses);
else if (p === '/trip_expenses' && data && typeof data === 'object') syncObj(data);
else if (p.startsWith('/trip_expenses/')) {
const parts = p.split('/').filter(Boolean);
const eid = parts[1];
if (eid && parts.length === 2) {
if (data === null) { if (m[eid]) { delete m[eid]; changed = true; } }
else if (data && typeof data === 'object' && (data.itineraryItemId || data.catManual)) {
const entry = {};
if (data.itineraryItemId) entry.itineraryItemId = String(data.itineraryItemId).slice(0, 64);
if (data.catManual) entry.catManual = true;
m[eid] = entry;
changed = true;
}
}
}
if (changed) saveTripExpMetaMap();
}
if (typeof p === 'string' && (p === '/' || p.startsWith('/trips'))) {
const tm = loadTripMetaMap();
let tChanged = false;
const syncTripsObj = (obj) => {
if (!obj || typeof obj !== 'object') return;
for (const [tid, raw] of Object.entries(obj)) {
if (raw === null) { if (tm[tid]) { delete tm[tid]; tChanged = true; } }
else { const ext = extractV87ExtTripMeta(raw); if (ext && JSON.stringify(tm[tid] || {}) !== JSON.stringify(ext)) { tm[tid] = ext; tChanged = true; } }
}
};
if (p === '/' && data?.trips) syncTripsObj(data.trips);
else if (p === '/trips' && data && typeof data === 'object') syncTripsObj(data);
else if (p.startsWith('/trips/')) {
const parts = p.split('/').filter(Boolean); const tid = parts[1];
if (tid && parts.length === 2) {
if (data === null) { if (tm[tid]) { delete tm[tid]; tChanged = true; } }
else { const ext = extractV87ExtTripMeta(data); if (ext && JSON.stringify(tm[tid] || {}) !== JSON.stringify(ext)) { tm[tid] = ext; tChanged = true; } }
} else if (tid && parts[2] === 'vault') {
if (!tm[tid]) tm[tid] = {};
if (parts.length === 3) {
if (data && typeof data === 'object' && Object.keys(data).length) tm[tid].vault = data;
else delete tm[tid].vault;
tChanged = true;
} else if (parts.length === 4) {
if (!tm[tid].vault || typeof tm[tid].vault !== 'object') tm[tid].vault = {};
if (data === null) delete tm[tid].vault[parts[3]]; else tm[tid].vault[parts[3]] = data;
if (!Object.keys(tm[tid].vault).length) delete tm[tid].vault;
tChanged = true;
}
if (this.tripsMap && this.tripsMap[tid]) {
if (tm[tid].vault) this.tripsMap[tid].vault = { ...tm[tid].vault };
else delete this.tripsMap[tid].vault;
}
}
}
if (tChanged) saveTripMetaMap();
}
const out = origDeltaV86.call(this, p, data, isPatch);
if (typeof p === 'string' && (p === '/' || p.startsWith('/trip_expenses'))) {
reattachAllTripExpMeta(this);
}
if (typeof p === 'string' && (p === '/' || p.startsWith('/trips'))) {
reattachAllTripMeta(this);
window.PulseItinerary?.refreshTile?.();
}
return out;
};
wrappedDeltaTE._v86MetaWrapped = true;
Proto.applyCloudStreamDelta = wrappedDeltaTE;
}
const ensureFreshFxOnTravel = () => {
try {
const today = todayISO(0);
if (app.fxCache?.fetchedAt !== today || app.fxCache?.source === 'fallback') {
app.refreshFxRates?.(false);
}
} catch {}
};
const syncVisibleVersionEverywhere = () => {
try {
window.PULSE_DUO_VERSION = V82_VERSION;
if (typeof document !== 'undefined' && document.title) {
if (/v\d+\.\d+\.\d+/.test(document.title)) {
document.title = document.title.replace(/v\d+\.\d+\.\d+/, `v${V82_VERSION}`);
} else {
document.title = `${document.title} v${V82_VERSION}`;
}
}
} catch {}
};
syncVisibleVersionEverywhere();
const syncSettingsVersionText = () => {
try {
const root = document.getElementById('sheet-root');
if (!root) return;
const tag = window.__PD_TURBO_BUNDLE__ ? `v${V82_VERSION} ⚡ Turbo` : `v${V82_VERSION}`;
const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
let node;
while ((node = walker.nextNode())) {
if (node.nodeValue && /v(?:6|7|8)\.\d+(?:\.\d+)?\b/.test(node.nodeValue)) {
node.nodeValue = node.nodeValue.replace(/v(?:6|7|8)\.\d+(?:\.\d+)?(?:\s*⚡\s*Turbo)?\b/g, tag);
}
}
} catch {}
};
const injectPeekHandle = () => {
const panel = document.querySelector('#peek-root .peek-card');
if (!panel || panel.querySelector('.v82-peek-handle')) return;
const h = document.createElement('div');
h.className = 'v82-peek-handle';
h.setAttribute('aria-hidden', 'true');
panel.insertBefore(h, panel.firstChild);
};
const getExpenseDraftRate = (trip, draft, sum) => {
const curr = draft.currency || trip.currency;
if (curr === 'ILS') return { rate: 1, tag: 'בשקלים', dateTag: '', isWallet: false, isManual: false };
const manual = parseFloat(draft.customRateStr || '0');
if (draft.payMode === 'credit' && manual > 0) {
return { rate: manual, tag: 'שער ידני', dateTag: '', isWallet: false, isManual: true };
}
if (draft.payMode === 'cash' && trip.cashMode === 'shared_pool' && curr === trip.currency) {
const wk = (draft.paidBy === 'ronen' || draft.paidBy === 'adi') ? draft.paidBy : 'joint';
const ow = sum?.pool?.owners?.[wk];
if (ow && ow.remainingCents > 0 && ow.weightedRate > 0) {
return { rate: ow.weightedRate, tag: 'שער טעינה', dateTag: '', isWallet: true, isManual: false };
}
}
const fx = FxEngine.getRate(app.fxCache, curr);
const dt = fx.date ? formatDateShortSlash(fx.date) : '';
return { rate: fx.rate, tag: fx.isFallback ? 'משוער' : 'יומי', dateTag: dt, isWallet: false, isManual: false };
};
const buildPaymentControlsHtml = (prefix, trip, draft, sum) => {
const isCash = draft.payMode === 'cash';
const isPoolMode = trip.cashMode === 'shared_pool';
const o = sum.pool.owners;
const hasJointCash = isPoolMode && (o.joint.remainingCents > 0 || draft.paidBy === 'joint');
const payerOrder = app.user === 'adi' ? ['adi', 'ronen'] : ['ronen', 'adi'];
const showJointBtn = !isCash || hasJointCash;
const payerBtns = showJointBtn ? [...payerOrder, 'joint'] : payerOrder;
const totalCashTag = isPoolMode
? `<span class="v82-pay-tab-sub mono">(${formatForeign(sum.pool.remainingCents, trip.currency)})</span>`
: '';
const payerHtml = payerBtns.map(k => {
const active = draft.paidBy === k;
const aCls = active ? (k === 'ronen' ? 'is-ronen-active' : k === 'adi' ? 'is-adi-active' : 'is-joint-active') : '';
let sub = '';
if (isCash && isPoolMode) {
const rem = o[k]?.remainingCents || 0;
sub = `<span class="vp-sub mono">${rem > 0 ? formatForeign(rem, trip.currency) : `${formatForeign(0, trip.currency)} (לא נטען)`}</span>`;
} else if (!isCash && k === 'joint') {
sub = `<span class="vp-sub">ללא החזר</span>`;
}
return `<button type="button" data-act="${prefix}-payer" data-val="${k}" tabindex="-1" class="v82-payer-btn ${aCls}"><span class="vp-main">${getPayerBtnLabel(k, app.user)}</span>${sub}</button>`;
}).join('');
return `
<div class="v82-pay-toggle" role="tablist" aria-label="אמצעי תשלום">
<button type="button" data-act="${prefix}-paymode" data-val="credit" tabindex="-1" class="v82-pay-tab ${!isCash ? 'is-credit-active' : ''}">💳 אשראי</button>
<button type="button" data-act="${prefix}-paymode" data-val="cash" tabindex="-1" class="v82-pay-tab ${isCash ? 'is-cash-active' : ''}">💵 מזומן ${totalCashTag}</button>
</div>
<div class="v82-payer-row ${payerBtns.length === 2 ? 'cols-2' : ''}">
${payerHtml}
</div>
`;
};
const buildInlineSplitHtml = (prefix, draft) => {
const isJointCard = draft.payMode !== 'cash' && draft.paidBy === 'joint';
if (isJointCard) return '';
const wf = draft.whoFor || 'both';
return `
<div class="v82-split-pills" role="group" aria-label="חלוקת ההוצאה">
<button type="button" data-act="${prefix}-whofor" data-val="both" tabindex="-1" class="v82-split-pill ${wf === 'both' ? 'is-active' : ''}">⚖️ חצי-חצי</button>
<button type="button" data-act="${prefix}-whofor" data-val="ronen" tabindex="-1" class="v82-split-pill ${wf === 'ronen' ? 'is-active' : ''}">👨🏻‍💻 רק רונן</button>
<button type="button" data-act="${prefix}-whofor" data-val="adi" tabindex="-1" class="v82-split-pill is-adi ${wf === 'adi' ? 'is-active' : ''}">👩🏻 רק עדי</button>
<button type="button" data-act="${prefix}-whofor" data-val="custom" tabindex="-1" class="v82-split-pill ${wf === 'custom' ? 'is-active' : ''}">✏️ ₪</button>
</div>
<div id="${prefix}-custom-wrap" class="v82-custom-drawer ${wf === 'custom' ? '' : 'hidden'}">
<div class="grid-2">
<label><span class="lbl">👨🏻‍💻 חלק רונן (₪)</span><input type="number" step="0.01" inputmode="decimal" id="${prefix}-custom-ronen" value="${esc(draft.customRonenStr || '')}" class="field field-sm mono" /></label>
<label><span class="lbl">👩🏻 חלק עדי (₪)</span><input type="number" step="0.01" inputmode="decimal" id="${prefix}-custom-adi" value="${esc(draft.customAdiStr || '')}" class="field field-sm mono" /></label>
</div>
<div id="${prefix}-custom-sum-hint" class="mono" style="font-size:11px;color:var(--text-2);font-weight:700"></div>
</div>
`;
};
const getTripTitleSuggestions = (queryStr = '', tripId = '') => {
const q = String(queryStr || '').trim().toLowerCase();
const map = new Map();
const upsert = (t, cat, score, learned) => {
const clean = String(t || '').trim();
if (!clean) return;
const key = clean.toLowerCase();
const prev = map.get(key);
if (!prev) {
map.set(key, { t: clean, cat: cat || inferTripCategory(clean, 'food'), score, learned });
} else {
prev.score += score;
if (learned) {
prev.learned = true;
if (cat) prev.cat = cat;
}
}
};
const allExps = Array.isArray(app.tripExpensesList) ? app.tripExpensesList : [];
for (const e of allExps) {
if (!e || e.entryType !== 'expense' || !e.title) continue;
const boost = e.tripId === tripId ? 24 : 12;
upsert(e.title, e.category || inferTripCategory(e.title, 'food'), boost, true);
}
for (const h of loadTripTitleHistory()) {
upsert(h.t, h.cat || inferTripCategory(h.t, 'food'), Math.min(40, (Number(h.n) || 1) * 8), true);
}
TRIP_TITLE_BANK.forEach((item, idx) => {
upsert(item.t, item.cat, Math.max(1, 14 - Math.floor(idx / 4)), false);
});
const out = [];
for (const item of map.values()) {
const low = item.t.toLowerCase();
if (!q) {
out.push({ ...item, rank: item.score + (item.learned ? 40 : 0) });
} else {
if (low === q) continue;
let matchBonus = 0;
if (low.startsWith(q)) matchBonus = 120;
else if (low.split(/[\s/,-]+/).some(w => w.startsWith(q))) matchBonus = 80;
else if (low.includes(q)) matchBonus = 40;
else continue;
out.push({ ...item, rank: matchBonus + item.score + (item.learned ? 25 : 0) });
}
}
out.sort((a, b) => b.rank - a.rank);
return out.slice(0, q ? 8 : 10);
};
const buildSuggestChipsHtml = (queryStr = '', tripId = '', targetDate = '', { itineraryOnly = false } = {}) => {
const q = String(queryStr || '').trim();
const allExps = Array.isArray(app.tripExpensesList) ? app.tripExpensesList : [];
const stopMatches = getRankedItineraryStopsForExpense(tripId, targetDate || todayISO(0), q, allExps);
const seenTitles = new Set();
const chips = [];
for (const sm of stopMatches) {
const st = sm.stop;
const low = String(st.title || '').trim().toLowerCase();
if (!low || seenTitles.has(low)) continue;
seenTitles.add(low);
const ico = (TRIP_CATEGORIES[sm.cat] || TRIP_CATEGORIES.other).icon;
const spentHtml = sm.spentBadge ? `<span class="v86-stop-spent-tag">${esc(sm.spentBadge)}</span>` : '';
const cls = `v82-suggest-chip is-itinerary${sm.spentBadge ? ' has-spent' : ''}`;
chips.push(`<button type="button" data-act="v82-te-suggest" data-val="${esc(st.title)}" data-cat="${esc(sm.cat)}" data-stop-id="${esc(st.id)}" data-stop-note="${esc(st.note || '')}" tabindex="-1" class="${cls}"><span>${ico}</span><span>${highlightMatchHtml(st.title, q)}</span>${spentHtml}</button>`);
}
if (!itineraryOnly) {
const items = getTripTitleSuggestions(q, tripId);
for (const it of items) {
const low = String(it.t || '').trim().toLowerCase();
if (!low || seenTitles.has(low)) continue;
seenTitles.add(low);
const ico = (TRIP_CATEGORIES[it.cat] || TRIP_CATEGORIES.other).icon;
const cls = it.learned ? 'v82-suggest-chip is-learned' : 'v82-suggest-chip';
chips.push(`<button type="button" data-act="v82-te-suggest" data-val="${esc(it.t)}" data-cat="${esc(it.cat)}" tabindex="-1" class="${cls}"><span>${ico}</span><span>${highlightMatchHtml(it.t, q)}</span></button>`);
}
}
return chips.slice(0, itineraryOnly ? 7 : 10).join('');
};
const syncTeLinkBar = () => {
const td = app.tripExpenseDraft;
const bar = document.getElementById('te-stop-link-bar');
if (!td || !bar) return;
if (td.itineraryItemId) {
const lbl = td.itineraryStopTitle || td.title || 'תחנה מהלו״ז';
bar.innerHTML = `<span class="truncate">🔗 מקושר ללו״ז: <strong>${esc(lbl)}</strong></span><button type="button" data-act="v82-te-unlink-stop" tabindex="-1" class="v86-link-unlink">✕ נתק</button>`;
bar.classList.remove('hidden');
} else {
bar.innerHTML = '';
bar.classList.add('hidden');
}
};
const refreshTeSuggestStrip = () => {
const td = app.tripExpenseDraft;
const strip = document.getElementById('te-suggest-strip');
if (!td || !strip) return;
if (td.calcExpanded || td.suggestDismissed) {
strip.classList.add('hidden');
return;
}
const hasTitle = Boolean(String(td.title || '').trim());
if (!td.titleFocused && (hasTitle || td.itineraryItemId)) {
strip.classList.add('hidden');
return;
}
const html = buildSuggestChipsHtml(td.title || '', td.tripId || '', td.date || todayISO(0), { itineraryOnly: !td.titleFocused });
strip.innerHTML = html;
strip.classList.toggle('hidden', !html);
};
const syncTeCatBadge = () => {
const td = app.tripExpenseDraft;
const badge = document.getElementById('te-cat-badge');
if (!td || !badge) return;
const cat = TRIP_CATEGORIES[td.category] || TRIP_CATEGORIES.food;
badge.textContent = cat.icon;
badge.title = `קטגוריה: ${cat.label} (לחץ לשינוי)`;
badge.classList.toggle('is-active', Boolean(td.catExpanded));
};
Proto.buildTravelHubView = function (trip, sum) {
ensureFreshFxOnTravel();
prefetchTripVaultMedia(this, trip);
const vaultItems = trip?.vault && typeof trip.vault === 'object' ? Object.values(trip.vault).filter(Boolean) : [];
const pinnedVault = vaultItems.find(v => v && v.pinned) || null;
const trips = this.tripsList;
const fxInfo = FxEngine.getRate(this.fxCache, trip.currency);
const balCopy = this.getPersonalBalanceCopy({ balanceAgorot: sum.balanceAgorot, openPersonal: sum.expenseOnly }, true);
const wTone = sum.balanceAgorot > 0 ? 'is-owed-ronen' : sum.balanceAgorot < 0 ? 'is-owed-adi' : '';
const openTripTasks = this.tasksList
.filter(t => t.category === 'trip' && !t.done && (!t.tripId || t.tripId === trip.id))
.sort((a, b) => ((a.dueDate || '9999-99-99') + (a.dueTime || '23:59')).localeCompare((b.dueDate || '9999-99-99') + (b.dueTime || '23:59')));
const nextTripTask = openTripTasks[0];
const budgetAgorot = Math.round((Number(trip.budgetILS) || 0) * 100);
const budgetPct = budgetAgorot > 0 ? Math.min(100, Math.round((sum.totalCostAgorot / budgetAgorot) * 100)) : 0;
const budgetOver = budgetAgorot > 0 && sum.totalCostAgorot > budgetAgorot;
const expSub = sum.dailyAvgAgorot > 0
? `📅 ${formatILS(sum.dailyAvgAgorot)} ליום${sum.preTripCostAgorot > 0 ? ` • מראש ${formatILS(sum.preTripCostAgorot)}` : ''}`
: (sum.expenseOnly.length ? `${sum.expenseOnly.length} הוצאות רשומות` : 'מוכן להוצאה הראשונה');
const avMode = this.activeVoice?.mode || '';
const statusLabel = trip.status === 'planning' ? '🗓️ מתוכנן • ' : trip.status === 'archived' ? '📦 ארכיון • ' : '';
const poolEmpty = sum.pool.remainingCents <= 0 && sum.pool.depositedCents === 0;
const poolSub = formatPoolOwnerSnippet(trip, sum, this.user);
const bb = sum.balanceBreakdown || {};
const balSub = sum.balanceAgorot === 0
? (sum.pool.remainingCents > 0 ? 'מזומן שלא נוצל לא יוצר חוב' : 'אין חובות פתוחים בטיול')
: [
bb.personalDirectAgorot ? `אשראי ${formatILS(Math.abs(bb.personalDirectAgorot))}` : '',
bb.poolUsageAgorot ? `מזומן ${formatILS(Math.abs(bb.poolUsageAgorot))}` : ''
].filter(Boolean).join(' • ') || 'רק על הוצאות שבוזבזו';
return `
<div id="travel-view-hub" class="v82-travel-wrap" data-key="travel-hub">
<section class="hub-greeting">
<div style="min-width:0;flex:1">
<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
<h1 class="truncate">✈️ ${esc(trip.name)}</h1>
${trips.length > 1 ? `<select id="trip-select-active" class="cat-select" style="padding:4px 8px;max-width:130px" aria-label="החלף טיול">${trips.map(tr => `<option value="${tr.id}" ${tr.id === trip.id ? 'selected' : ''}>${tr.itineraryOnly ? '🗺️ ' : (tr.status === 'active' ? '🟢 ' : tr.status === 'planning' ? '🗓️ ' : '📦 ')}${esc(tr.name)}</option>`).join('')}</select>` : ''}
</div>
<div style="display:flex;align-items:center;gap:5px;margin-top:5px;flex-wrap:wrap">
<button type="button" data-act="open-fx-converter" data-curr="${trip.currency}" class="travel-fx-chip mono">${statusLabel}1 ${getCurrSym(trip.currency)} = ₪${formatRateDisplay(fxInfo.rate)} ${fxInfo.date ? `• ${formatDateShortSlash(fxInfo.date)}` : ''} 💱</button>
<button type="button" data-act="refresh-fx" class="travel-fx-chip" style="padding:5px 7px" title="רענן שער יומי">🔄</button><span class="v82-ver-pill mono">v${V82_VERSION}</span>
</div>
</div>
<div style="display:flex;gap:5px;flex-shrink:0;align-items:center">
<button type="button" data-act="v87-open-vault" data-id="${trip.id}" class="btn-soft" style="padding:7px 8px;font-size:11px" title="כספת מידע אופליין">🔐 כספת${vaultItems.length ? ` (${vaultItems.length})` : ''}</button>
${trips.some(tr => tr && tr.status === 'archived') ? `<button type="button" data-act="v86-open-archive-picker" class="btn-soft" style="padding:7px 8px;font-size:11px" title="ארכיון טיולים">📦</button>` : ''}
<button type="button" data-act="open-trip-settings" data-id="${trip.id}" class="btn-soft" style="padding:7px 9px;font-size:11px">⚙️</button>
<button type="button" data-act="open-sheet" data-sheet="trip-create" class="btn-soft" style="padding:7px 9px;font-size:11px">+ טיול</button>
</div>
</section>
${this.buildTileVoiceBanner()}
${pinnedVault ? `
<section class="v87-vault-pin-bar">
<div style="min-width:0;flex:1;cursor:pointer" data-act="v87-open-vault" data-id="${trip.id}">
<div style="font-size:11px;font-weight:900;color:var(--indigo)">📌 ${esc(pinnedVault.title)}</div>
<div class="truncate mono" style="font-size:13px;font-weight:900;margin-top:1px">${esc(pinnedVault.copyValue || pinnedVault.notes || '')}</div>
</div>
${pinnedVault.copyValue ? `<button type="button" data-act="v87-vault-copy" data-val="${esc(pinnedVault.copyValue)}" class="btn-primary" style="padding:7px 10px;font-size:11.5px;flex-shrink:0">📋 העתק</button>` : `<button type="button" data-act="v87-open-vault" data-id="${trip.id}" class="btn-soft" style="padding:7px 10px;font-size:11.5px;flex-shrink:0">פתח</button>`}
</section>` : ''}
<section class="hub-grid">
<div class="hub-tile tile-travel" data-act="travel-view" data-view="expenses" data-peek="travel-expenses" role="button" tabindex="0">
<div class="hub-tile-top"><div class="hub-ico">✈️</div><span class="hub-tile-arrow">להוצאות ←</span></div>
<div><div class="hub-label">הוצאות הטיול</div><div class="hub-kpi mono">${formatILS(sum.totalCostAgorot)}</div><div class="hub-sub truncate" style="margin-top:4px">${esc(expSub)}</div></div>
<div class="hub-cta-row">
<button type="button" data-act="open-trip-expense" data-id="${trip.id}" class="hub-cta-btn">+ הוצאה</button>
<button type="button" data-act="tile-voice" data-vmode="tile-trip-expense" data-id="${trip.id}" class="hub-mic-btn ${avMode === 'tile-trip-expense' ? 'is-listening' : ''}">${avMode === 'tile-trip-expense' ? '⏹️' : '🎤'}</button>
</div>
</div>
<div class="hub-tile tile-wallet ${wTone}" data-act="travel-view" data-view="balance" data-peek="travel-balance" role="button" tabindex="0">
<div class="hub-tile-top"><div class="hub-ico">💸</div><span class="hub-tile-arrow">לפירוט ←</span></div>
<div><div class="hub-label">${esc(sum.balanceAgorot === 0 ? 'מאזן הטיול' : balCopy.label)}</div><div class="hub-kpi mono">${esc(balCopy.kpi)}</div><div class="hub-sub truncate" style="margin-top:4px">${esc(balSub)}</div></div>
${sum.balanceAgorot !== 0 ? `<button type="button" data-act="open-trip-settle" data-id="${trip.id}" class="hub-cta-btn">🤝 סגור חשבון</button>` : `<button type="button" data-act="wa-share-trip" data-id="${trip.id}" class="hub-cta-btn">📲 סיכום טיול</button>`}
</div>
${trip.cashMode === 'shared_pool' ? `
<div class="hub-tile tile-pool" data-act="travel-view" data-view="pool" data-peek="travel-pool" role="button" tabindex="0">
<div class="hub-tile-top"><div class="hub-ico">💵</div><span class="hub-tile-arrow">למזומן ←</span></div>
<div>
<div class="hub-label">מזומן זמין (${getCurrSym(trip.currency)})</div>
<div class="hub-kpi mono">${formatForeign(sum.pool.remainingCents, trip.currency)}</div>
<div class="hub-sub truncate mono" style="margin-top:4px">${esc(poolSub)}</div>
</div>
<div class="hub-cta-row">
${poolEmpty
? `<button type="button" data-act="open-trip-deposit" data-id="${trip.id}" class="hub-cta-btn">+ טען מזומן</button>`
: `<button type="button" data-act="open-trip-expense-pool" data-id="${trip.id}" class="hub-cta-btn">💵 במזומן</button>`}
<button type="button" data-act="tile-voice" data-vmode="tile-trip-pool" data-id="${trip.id}" class="hub-mic-btn ${avMode === 'tile-trip-pool' ? 'is-listening' : ''}">${avMode === 'tile-trip-pool' ? '⏹️' : '🎤'}</button>
</div>
</div>
` : `
<div class="hub-tile tile-pool" data-act="travel-view" data-view="pool" data-peek="travel-pool" role="button" tabindex="0">
<div class="hub-tile-top"><div class="hub-ico">👛</div><span class="hub-tile-arrow">לפירוט ←</span></div>
<div><div class="hub-label">מזומן אישי</div><div class="hub-kpi mono">${formatILS(sum.byMethod.personal_cash || 0)}</div><div class="hub-sub truncate" style="margin-top:4px">כל אחד משלם משלו (במאזן)</div></div>
<div class="hub-cta-row">
<button type="button" data-act="open-trip-expense-pcash" data-id="${trip.id}" class="hub-cta-btn">💵 מזומן</button>
<button type="button" data-act="tile-voice" data-vmode="tile-trip-pcash" data-id="${trip.id}" class="hub-mic-btn ${avMode === 'tile-trip-pcash' ? 'is-listening' : ''}">${avMode === 'tile-trip-pcash' ? '⏹️' : '🎤'}</button>
</div>
</div>
`}
<div class="hub-tile tile-tasks" data-act="travel-view" data-view="tasks" data-peek="travel-tasks" role="button" tabindex="0">
<div class="hub-tile-top"><div class="hub-ico">🧳</div><span class="hub-tile-arrow">למשימות ←</span></div>
<div><div class="hub-label">משימות לטיול</div><div class="hub-kpi mono">${openTripTasks.length ? `${openTripTasks.length} פתוחות` : 'הכל מוכן ✨'}</div><div class="hub-sub truncate" style="margin-top:4px">${nextTripTask ? `🔔 ${nextTripTask.dueDate ? formatShortHebDate(nextTripTask.dueDate) + ' • ' : ''}${esc(nextTripTask.title)}` : 'צ׳ק-אין, ביטוח, הזמנות וציוד'}</div></div>
<div class="hub-cta-row">
<button type="button" data-act="open-trip-task" class="hub-cta-btn">+ משימה</button>
<button type="button" data-act="tile-voice" data-vmode="tile-trip-task" data-id="${trip.id}" class="hub-mic-btn ${avMode === 'tile-trip-task' ? 'is-listening' : ''}">${avMode === 'tile-trip-task' ? '⏹️' : '🎤'}</button>
</div>
</div>
</section>
${budgetAgorot > 0 ? `<section class="travel-mini-budget"><div style="display:flex;justify-content:space-between;font-size:12px;font-weight:800"><span>🎯 תקציב יעד: ${formatILS(budgetAgorot)}</span><span class="mono" style="color:${budgetOver ? 'var(--rose)' : 'var(--teal)'}">${Math.round((sum.totalCostAgorot / budgetAgorot) * 100)}% ${budgetOver ? '(חריגה!)' : `(נשארו ${formatILS(budgetAgorot - sum.totalCostAgorot)})`}</span></div><div class="travel-mini-bar"><div class="travel-mini-fill ${budgetOver ? 'over' : ''}" style="width:${budgetPct}%"></div></div></section>` : ''}
<div id="v86-hub-top-tools" class="v86-top-tools-slot"></div>
<section class="travel-util-bar">
<button type="button" data-act="open-fx-converter" data-curr="${trip.currency}" class="travel-util-btn">💱 ממיר מט״ח</button>
${trip.status === 'archived' ? `<button type="button" data-act="v87-trip-replay" data-id="${trip.id}" class="travel-util-btn">📖 יומן מסע</button>` : ''}
<button type="button" data-act="open-trip-finish" data-id="${trip.id}" class="travel-util-btn is-finish">${trip.status === 'archived' ? '📊 סיכום טיול' : '🏁 סיים וסכם טיול'}</button>
</section>
</div>
`;
};
Proto.buildTravelExpensesSubView = function (trip, sum) {
const subTab = this._v86ExpSubTab === 'donut' ? 'donut' : 'list';
const flt = this._v82TravelFilter || 'all';
const legFlt = this._v87LegFilter || 'all';
const tripLegs = Array.isArray(trip.legs) ? trip.legs : [];
const activeLegObj = legFlt !== 'all' ? tripLegs.find(l => l && l.id === legFlt) || null : null;
const matchLeg = (e) => {
if (!activeLegObj) return true;
if (activeLegObj.startDate && e.date < activeLegObj.startDate) return false;
if (activeLegObj.endDate && e.date > activeLegObj.endDate) return false;
return true;
};
const legsBarHtml = tripLegs.length > 1 ? `<section class="v82-filter-strip"><button type="button" data-act="v87-leg-filter" data-val="all" class="v82-filter-pill ${legFlt === 'all' ? 'is-active' : ''}">🌍 כל המקטעים</button>${tripLegs.map(l => `<button type="button" data-act="v87-leg-filter" data-val="${esc(l.id)}" class="v82-filter-pill ${legFlt === l.id ? 'is-active' : ''}">📍 ${esc(l.name)}</button>`).join('')}</section>` : '';
const donutScope = this._v86DonutScope === 'ontrip' ? 'ontrip' : 'all';
const donutCat = this._v86DonutCat || '';

const cashPillHtml = trip.cashMode === 'shared_pool'
? `<button type="button" data-act="travel-view" data-view="pool" class="v86-cash-subhead-btn mono" title="מזומן בטיול">💵 ${formatForeign(sum.pool.remainingCents, trip.currency)}</button>`
: '';

let bodyHtml = '';
if (subTab === 'donut') {
const allOnly = (sum.expenseOnly || []).filter(e => e && e.entryType === 'expense' && matchLeg(e));
const onTripOnly = allOnly.filter(e => !(trip.startDate && e.date < trip.startDate));
const scopedExps = donutScope === 'ontrip' ? onTripOnly : allOnly;
const donutHtml = buildTripDonutChartHtml(scopedExps, sum, donutCat);
const catFiltered = donutCat
? scopedExps.filter(e => (TRIP_CATEGORIES[e.category] ? e.category : 'other') === donutCat)
: [];
const selCatObj = donutCat ? (TRIP_CATEGORIES[donutCat] || TRIP_CATEGORIES.other) : null;

bodyHtml = `
<section class="v82-filter-strip" style="justify-content:center">
<button type="button" data-act="v86-donut-scope" data-val="all" class="v82-filter-pill ${donutScope === 'all' ? 'is-active' : ''}">הכל (${allOnly.length})</button>
<button type="button" data-act="v86-donut-scope" data-val="ontrip" class="v82-filter-pill ${donutScope === 'ontrip' ? 'is-active' : ''}">🌍 שוטף בטיול (${onTripOnly.length})</button>
</section>
${donutHtml}
${selCatObj ? `
<section class="stack-sm" id="v86-donut-list">
<div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
<button type="button" data-act="v86-donut-cat" data-val="" class="v86-active-filter-chip">
<span>מציג: ${selCatObj.icon} ${esc(selCatObj.label)} • ${catFiltered.length} הוצאות</span>
<span>✕</span>
</button>
</div>
${catFiltered.length ? catFiltered.map(e => this.buildTripExpenseRow(e, sum)).join('') : `<div class="card empty-box"><strong>אין הוצאות בקטגוריה זו בטווח שנבחר</strong></div>`}
</section>
` : `<div style="text-align:center;font-size:11.5px;color:var(--text-2);font-weight:700">💡 גע בפרוסה בעוגה או בשורה למעלה כדי לסנן את ההוצאות שלה</div>`}
`;
} else {
const matchFilter = (e) => {
if (!matchLeg(e)) return false;
if (flt === 'card') return e.paymentMethod === 'personal_card';
if (flt === 'pool') return e.paymentMethod === 'shared_pool' || e.paymentMethod === 'personal_cash';
if (flt === 'joint') return e.paymentMethod === 'joint_card';
return true;
};
const filteredDays = sum.dayGroups
.map(dg => {
const items = dg.items.filter(matchFilter);
const total = items.reduce((s, x) => s + (sum.entryMeta?.get(x.id)?.effectiveCostAg ?? x.amountAgorot), 0);
const cleanLabel = String(dg.label || '').replace(/באיחור\s+/g, 'לפני ');
return { ...dg, label: cleanLabel, items, totalAgorot: total };
})
.filter(dg => dg.items.length > 0);
const filteredPre = sum.preTripItems.filter(matchFilter);
const filteredPreTotal = filteredPre.reduce((s, x) => s + (sum.entryMeta?.get(x.id)?.effectiveCostAg ?? x.amountAgorot), 0);

bodyHtml = `
<section class="grid-3">
<div class="card" style="padding:10px;text-align:center"><div style="font-size:11px;color:var(--text-2);font-weight:700">✈️ מראש</div><div class="mono" style="font-size:14px;font-weight:900;margin-top:2px">${formatILS(sum.preTripCostAgorot)}</div></div>
<div class="card" style="padding:10px;text-align:center"><div style="font-size:11px;color:var(--text-2);font-weight:700">🌍 שוטף</div><div class="mono" style="font-size:14px;font-weight:900;margin-top:2px">${formatILS(sum.onTripCostAgorot)}</div></div>
<div class="card" style="padding:10px;text-align:center"><div style="font-size:11px;color:var(--text-2);font-weight:700">📅 ליום</div><div class="mono" style="font-size:14px;font-weight:900;margin-top:2px;color:var(--teal)">${sum.dailyAvgAgorot > 0 ? formatILS(sum.dailyAvgAgorot) : '—'}</div></div>
</section>
<section class="v82-filter-strip">
<button type="button" data-act="v82-travel-filter" data-val="all" class="v82-filter-pill ${flt === 'all' ? 'is-active' : ''}">הכל (${sum.expenseOnly.length})</button>
<button type="button" data-act="v82-travel-filter" data-val="card" class="v82-filter-pill ${flt === 'card' ? 'is-active' : ''}">💳 אשראי</button>
<button type="button" data-act="v82-travel-filter" data-val="pool" class="v82-filter-pill ${flt === 'pool' ? 'is-active' : ''}">💵 מזומן</button>
<button type="button" data-act="v82-travel-filter" data-val="joint" class="v82-filter-pill ${flt === 'joint' ? 'is-active' : ''}">🏦 משותף</button>
</section>
<div class="stack-md">
${filteredDays.map(dg => `<section><div class="trip-day-head"><span>📅 ${esc(dg.label)}</span><span class="mono">${formatILS(dg.totalAgorot)}</span></div><div class="stack-sm">${dg.items.map(e => this.buildTripExpenseRow(e, sum)).join('')}</div></section>`).join('')}
${filteredPre.length ? `<section><div class="trip-day-head" style="color:var(--indigo)"><span>✈️ הזמנות ששולמו מראש (${filteredPre.length})</span><span class="mono">${formatILS(filteredPreTotal)}</span></div><div class="stack-sm">${filteredPre.map(e => this.buildTripExpenseRow(e, sum)).join('')}</div></section>` : ''}
${!filteredDays.length && !filteredPre.length ? `<div class="card empty-box"><div style="font-size:32px">✈️</div><strong>${sum.expenseOnly.length ? 'אין הוצאות בסינון שנבחר' : `עדיין אין הוצאות בטיול "${esc(trip.name)}"`}</strong></div>` : ''}
</div>
`;
}

return `
<div id="travel-view-expenses" class="v82-travel-wrap" data-key="travel-expenses">
<section class="travel-subhead">
<button type="button" data-act="travel-view" data-view="hub" class="travel-back-btn">→ ${esc(trip.name)}</button>
<strong style="font-size:15px">✈️ הוצאות הטיול</strong>
<div style="display:flex;gap:5px;align-items:center">
${cashPillHtml}
<button type="button" data-act="export-trip-csv" data-id="${trip.id}" class="btn-soft" style="padding:7px 8px;font-size:11.5px" title="ייצוא ל-Google Sheets">📊</button>
<button type="button" data-act="open-trip-expense" data-id="${trip.id}" class="btn-primary" style="padding:7px 11px;font-size:12px">+ הוצאה</button>
</div>
</section>
<div id="v86-exp-top-tools" class="v86-top-tools-slot"></div>
${legsBarHtml}
<nav class="v86-exp-seg" role="tablist" aria-label="תצוגת הוצאות">
<button type="button" data-act="v86-exp-tab" data-val="list" class="${subTab === 'list' ? 'is-active' : ''}">📋 הוצאות (${sum.expenseOnly.length})</button>
<button type="button" data-act="v86-exp-tab" data-val="donut" class="${subTab === 'donut' ? 'is-active' : ''}">🍩 חלוקה</button>
</nav>
${bodyHtml}
</div>
`;
};
Proto.buildTravelBalanceSubView = function (trip, sum) {
const heroCls = sum.balanceAgorot === 0 ? 'hero-balanced' : sum.balanceAgorot > 0 ? 'hero-ronen-owed' : 'hero-adi-owed';
const balCopy = this.getPersonalBalanceCopy({ balanceAgorot: sum.balanceAgorot, openPersonal: sum.expenseOnly }, true);
const wp = computeWhoPaidSummary(sum);
const balFlt = this._v86BalFilter || '';
const myKey = this.user === 'adi' ? 'adi' : 'ronen';
const otherKey = myKey === 'ronen' ? 'adi' : 'ronen';
const myPaidAg = myKey === 'ronen' ? wp.ronenPaidAg : wp.adiPaidAg;
const myShareAg = myKey === 'ronen' ? wp.ronenShareAg : wp.adiShareAg;
const otherPaidAg = otherKey === 'ronen' ? wp.ronenPaidAg : wp.adiPaidAg;
const myCount = myKey === 'ronen' ? wp.ronenCount : wp.adiCount;
const otherCount = otherKey === 'ronen' ? wp.ronenCount : wp.adiCount;
const csDir = formatDeltaForUser(wp.closeSettleAg, this.user);

const allRev = [...sum.entries].reverse();
let txList = [];
let filterLabel = '';
if (balFlt === 'ronen' || balFlt === 'adi') {
txList = allRev.filter(e => {
if (e.entryType === 'pool_deposit') return false;
if (e.entryType === 'expense' && e.paymentMethod === 'joint_card') return false;
return e.paidBy === balFlt || (e.entryType === 'expense' && e.paymentMethod === 'shared_pool' && sum.entryMeta?.get(e.id)?.walletKey === balFlt);
});
filterLabel = `${USERS[balFlt].avatar} ${USERS[balFlt].name}`;
} else if (balFlt === 'joint') {
txList = allRev.filter(e => e.entryType === 'expense' && e.paymentMethod === 'joint_card');
filterLabel = '🏦 אשראי משותף';
} else {
txList = allRev.filter(e => TravelFinanceEngine.entryDelta(e, sum) !== 0 || e.entryType === 'settlement');
}

const subheadRight = trip.cashMode === 'shared_pool'
? `<button type="button" data-act="travel-view" data-view="pool" class="v86-cash-subhead-btn mono" title="מזומן בטיול">💵 מזומן ${formatForeign(sum.pool.remainingCents, trip.currency)}</button>`
: `<button type="button" data-act="wa-share-trip" data-id="${trip.id}" class="btn-emerald" style="padding:7px 11px;font-size:12px">📲 סיכום</button>`;

return `
<div id="travel-view-balance" class="v82-travel-wrap" data-key="travel-balance">
<section class="travel-subhead">
<button type="button" data-act="travel-view" data-view="hub" class="travel-back-btn">→ ${esc(trip.name)}</button>
<strong style="font-size:15px">💸 מאזן הטיול</strong>
${subheadRight}
</section>
<section class="hero-wallet ${heroCls}">
<div>
<div style="font-size:13px;font-weight:800;opacity:.95">${esc(balCopy.headline)}</div>
<div class="mono" style="font-size:32px;font-weight:900;margin-top:2px;line-height:1.1">${sum.balanceAgorot === 0 ? '₪0' : formatILS(Math.abs(sum.balanceAgorot))}</div>
<div class="v86-bal-total-pill mono">✈️ סה״כ הטיול: ${formatILS(sum.totalCostAgorot)} (${sum.expenseOnly.length} הוצאות)</div>
</div>
<div class="grid-2">
${sum.balanceAgorot !== 0 ? `<button type="button" data-act="open-trip-settle" data-id="${trip.id}" style="background:rgba(255,255,255,0.22);color:#fff;padding:10px;border-radius:12px;font-size:12px;font-weight:800">🤝 סגור חשבון טיול</button>` : `<button type="button" data-act="open-trip-finish" data-id="${trip.id}" style="background:rgba(255,255,255,0.22);color:#fff;padding:10px;border-radius:12px;font-size:12px;font-weight:800">${trip.status === 'archived' ? '📊 סיכום טיול' : '🏁 סיים וסכם טיול'}</button>`}
<button type="button" data-act="wa-share-trip" data-id="${trip.id}" style="background:#10b981;color:#fff;padding:10px;border-radius:12px;font-size:12px;font-weight:800">📲 שלח סיכום לביט</button>
</div>
</section>
<section class="card v86-who-card">
<div class="v86-who-head">
<span>🧾 מי שילם עד עכשיו?</span>
<span style="font-size:10.5px;color:var(--text-3);font-weight:700">גע בשורה לסינון</span>
</div>
<button type="button" data-act="v86-bal-filter" data-val="${myKey}" class="v86-who-row ${balFlt === myKey ? 'is-active' : ''}">
<span><strong>${USERS[myKey].avatar} ${USERS[myKey].name} (${myKey === 'adi' ? 'את' : 'אתה'})</strong> <span style="font-size:11px;color:var(--text-3)">• ${myCount} הוצאות</span></span>
<strong class="mono">${formatILS(myPaidAg)}</strong>
</button>
<button type="button" data-act="v86-bal-filter" data-val="${otherKey}" class="v86-who-row ${balFlt === otherKey ? 'is-active' : ''}">
<span><strong>${USERS[otherKey].avatar} ${USERS[otherKey].name}</strong> <span style="font-size:11px;color:var(--text-3)">• ${otherCount} הוצאות</span></span>
<strong class="mono">${formatILS(otherPaidAg)}</strong>
</button>
${wp.closeSettleAg !== 0 ? `<div class="v82-eq-row" style="padding:2px 4px;font-size:11.5px"><span>🏁 העברות / סגירת עודף</span><span class="v82-eq-val mono ${csDir.cls}">${esc(csDir.text)}</span></div>` : ''}
<div class="v86-who-close-bar mono">
<span>חלקך: ${formatILS(myShareAg)}</span>
<span>|</span>
<span>שילמת: ${formatILS(myPaidAg)}</span>
</div>
${trip.cashMode === 'shared_pool' && sum.pool.remainingCents > 0 ? `<div style="font-size:11px;color:var(--text-3);font-weight:700">💡 מזומן שלא נוצל (${formatForeign(sum.pool.remainingCents, trip.currency)}) אינו נספר כחוב</div>` : ''}
<div class="v86-who-divider"></div>
<button type="button" data-act="v86-bal-filter" data-val="joint" class="v86-who-row ${balFlt === 'joint' ? 'is-active' : ''}">
<div>
<div><strong>🏦 אשראי משותף</strong> <span style="font-size:11px;color:var(--text-3)">• ${wp.jointCount} הוצאות</span></div>
<div style="font-size:10.5px;color:var(--text-3);font-weight:700">₪0 להתחשבנות (משותף)</div>
</div>
<strong class="mono">${formatILS(wp.jointPaidAg)}</strong>
</button>
</section>
<section class="stack-sm" id="v86-bal-tx-section">
${balFlt ? `
<div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
<button type="button" data-act="v86-bal-filter" data-val="" class="v86-active-filter-chip">
<span>מציג: ${esc(filterLabel)} • ${txList.length} ${txList.length === 1 ? 'תנועה' : 'תנועות'}</span>
<span>✕</span>
</button>
</div>
` : `<div class="group-head" style="color:var(--indigo)"><span>🧾 תנועות שמרכיבות את המאזן (${txList.length})</span></div>`}
${txList.length ? txList.map(e => this.buildTripExpenseRow(e, sum)).join('') : `<div class="card empty-box"><div style="font-size:30px">🤝</div><strong>${balFlt ? 'אין תנועות בסינון שנבחר' : 'הכל מאוזן!'}</strong>${!balFlt ? '<span style="font-size:12px;color:var(--text-2)">מזומן שנטען ייכנס למאזן רק אחרי שתשלמו ממנו בפועל.</span>' : ''}</div>`}
</section>
</div>
`;
};
Proto.buildTravelPoolSubView = function (trip, sum) {
if (trip.cashMode !== 'shared_pool') {
const cashList = sum.expenseOnly.filter(e => e.paymentMethod === 'personal_cash');
return `
<div id="travel-view-pool" class="v82-travel-wrap" data-key="travel-pool">
<section class="travel-subhead"><button type="button" data-act="travel-view" data-view="hub" class="travel-back-btn">→ ${esc(trip.name)}</button><strong style="font-size:15px">👛 מזומן אישי</strong><button type="button" data-act="open-trip-expense-pcash" data-id="${trip.id}" class="btn-primary" style="padding:7px 11px;font-size:12px;background:var(--amber)">+ במזומן</button></section>
<section class="card" style="padding:14px;display:flex;justify-content:space-between;align-items:center;gap:10px"><div><div style="font-size:12px;color:var(--text-2);font-weight:700">סה״כ הוצאות במזומן אישי</div><div class="mono" style="font-size:24px;font-weight:900;margin-top:2px">${formatILS(sum.byMethod.personal_cash || 0)}</div></div><button type="button" data-act="open-trip-settings" data-id="${trip.id}" class="btn-soft">⚙️ עבור למעקב מזומן</button></section>
<div class="stack-sm">${cashList.length ? cashList.map(e => this.buildTripExpenseRow(e, sum)).join('') : `<div class="card empty-box"><div style="font-size:30px">👛</div><strong>אין עדיין הוצאות במזומן אישי</strong></div>`}</div>
</div>
`;
}
const poolHistory = [...sum.entries].reverse().filter(e => e.entryType === 'pool_deposit' || e.entryType === 'pool_refund' || e.paymentMethod === 'shared_pool');
const o = sum.pool.owners;
const hasJoint = (o.joint.depositedCents > 0 || o.joint.remainingCents > 0);
const chipsHtml = buildWalletChipsHtml(trip, sum, this.user);
const buildOwnerCard = (key, cls) => {
const ow = o[key];
return `
<div class="v82-owner-card ${cls}">
<div class="v82-owner-head"><span>${getOwnerShortLabel(key, this.user)}</span><span class="mono" style="font-size:10px;opacity:.85">₪${formatRateDisplay(ow.weightedRate)}</span></div>
<div class="v82-owner-rem mono">${formatForeign(ow.remainingCents, trip.currency)}</div>
<div class="v82-owner-meta mono">נטען ${formatForeign(ow.depositedCents, trip.currency)} • נוצל ${formatForeign(ow.spentCents, trip.currency)}</div>
<div class="v82-owner-meta mono" style="color:var(--teal)">שווי נותר ≈ ${formatILS(ow.remainingAgorot)}</div>
</div>
`;
};
const overdraftNotices = ['ronen', 'adi', 'joint']
.filter(k => (o[k]?.overdraftCents || 0) > 0)
.map(k => `${getOwnerShortLabel(k, this.user)}: ${formatForeign(o[k].overdraftCents, trip.currency)} מעבר ליתרה שנטענה`);
return `
<div id="travel-view-pool" class="v82-travel-wrap" data-key="travel-pool">
<section class="travel-subhead">
<button type="button" data-act="travel-view" data-view="hub" class="travel-back-btn">→ ${esc(trip.name)}</button>
<strong style="font-size:15px">💵 מזומן בטיול</strong>
<button type="button" data-act="open-trip-expense-pool" data-id="${trip.id}" class="btn-primary" style="padding:7px 11px;font-size:12px;background:var(--teal, #0d9488)">+ במזומן</button>
</section>
<section class="trip-pool-bar">
<div class="trip-pool-top">
<div style="width:100%">
<div style="font-size:12px;font-weight:900;color:var(--teal)">💵 סה״כ מזומן זמין (${getCurrSym(trip.currency)})</div>
<div class="mono" style="font-size:27px;font-weight:900;margin-top:2px;line-height:1.15">${formatForeign(sum.pool.remainingCents, trip.currency)} <span style="font-size:13px;font-weight:700;color:var(--text-2)">מתוך ${formatForeign(sum.pool.depositedCents, trip.currency)}</span></div>
${chipsHtml}
<div style="font-size:11px;color:var(--text-2);margin-top:6px">שער טעינה משוקלל: <strong class="mono">₪${formatRateDisplay(sum.pool.weightedRate)}</strong> • שווי נותר: <strong class="mono">${formatILS(sum.pool.remainingAgorot)}</strong></div>
</div>
</div>
<div class="trip-pool-actions">
<button type="button" data-act="open-trip-deposit" data-id="${trip.id}" class="mini-act indigo" style="flex:1;justify-content:center;padding:9px">+ טען מזומן</button>
<button type="button" data-act="open-trip-reconcile" data-id="${trip.id}" class="mini-act" style="flex:1;justify-content:center;padding:9px">⚖️ ספירת מזומן</button>
${sum.pool.remainingCents > 0 ? `<button type="button" data-act="open-trip-closeout" data-id="${trip.id}" class="mini-act emerald" style="flex:1;justify-content:center;padding:9px">🏁 סגירת עודף</button>` : ''}
</div>
</section>
${overdraftNotices.length ? `<div class="v82-overdraft-warn">⚠️ שולם במזומן מעבר למה שנטען (${esc(overdraftNotices.join(' • '))}) — היתרה נשארה 0 והחוב חושב לפי שער היום. אפשר לטעון מזומן כדי לדייק את השער.</div>` : ''}
${sum.pool.depositedCents > 0 ? `
<details class="v82-wallet-details">
<summary><span>📊 פירוט ארנקים ושערי טעינה</span><span style="font-size:11px;opacity:.8">הצג ▾</span></summary>
<div class="v82-pool-owners-grid ${hasJoint ? 'has-joint' : ''}">
${buildOwnerCard(this.user === 'adi' ? 'adi' : 'ronen', this.user === 'adi' ? 'is-adi' : 'is-ronen')}
${buildOwnerCard(this.user === 'adi' ? 'ronen' : 'adi', this.user === 'adi' ? 'is-ronen' : 'is-adi')}
${hasJoint ? buildOwnerCard('joint', 'is-joint') : ''}
</div>
</details>
` : ''}
<div class="v82-pool-rule-banner">💡 טעינת מזומן לא יוצרת חוב — החוב נוצר רק כשמשלמים בפועל במזומן, ויורד ישירות מארנק מי ששילם לפי שער יום הטעינה.</div>
<section class="stack-sm">
<div class="group-head" style="color:var(--teal)"><span>📜 תנועות מזומן (${poolHistory.length})</span></div>
${poolHistory.length ? poolHistory.map(e => this.buildTripExpenseRow(e, sum)).join('') : `<div class="card empty-box"><div style="font-size:30px">💵</div><strong>עדיין לא נטען מזומן</strong><button type="button" data-act="open-trip-deposit" data-id="${trip.id}" class="btn-primary" style="margin-top:8px">+ טען מזומן לטיול</button></div>`}
</section>
</div>
`;
};
const origBuildTravelTasksSubView = Proto.buildTravelTasksSubView;
if (typeof origBuildTravelTasksSubView === 'function') {
Proto.buildTravelTasksSubView = function (trip) {
return `<div id="travel-view-tasks" class="v82-travel-wrap" data-key="travel-tasks">${origBuildTravelTasksSubView.call(this, trip)}</div>`;
};
}
const origBuildHubView = Proto.buildHubView;
if (typeof origBuildHubView === 'function' && !origBuildHubView._v822Wrapped) {
const wrappedHub = function (...args) {
let html = origBuildHubView.apply(this, args);
const actTrip = TravelFinanceEngine.getActiveExpenseTrip(this.tripsList);
if (actTrip && actTrip.cashMode === 'shared_pool' && typeof html === 'string' && html.includes('💵 בקופה ')) {
const tSum = TravelFinanceEngine.computeTripSummary(actTrip, this.tripExpensesList, this.fxCache);
const snip = formatPoolOwnerSnippet(actTrip, tSum, this.user);
const oldTxt = `💵 בקופה ${formatForeign(tSum.pool.remainingCents, actTrip.currency)}`;
const newTxt = tSum.pool.remainingCents > 0
? `💵 ${formatForeign(tSum.pool.remainingCents, actTrip.currency)} (${snip})`
: `💵 מזומן ${formatForeign(0, actTrip.currency)}`;
html = html.replace(oldTxt, newTxt);
}
return html;
};
wrappedHub._v822Wrapped = true;
Proto.buildHubView = wrappedHub;
}
const elevateLegacyTravelButtons = () => {
if (typeof document === 'undefined' || app.tab !== 'travel') return;
const main = document.getElementById('main-root');
if (!main) return;
const expSlot = document.getElementById('v86-exp-top-tools');
const hubSlot = document.getElementById('v86-hub-top-tools');
if (!expSlot && !hubSlot) return;
const allBtns = Array.from(main.querySelectorAll('button'));
for (const b of allBtns) {
if (expSlot?.contains(b) || hubSlot?.contains(b)) continue;
if (b.closest('.travel-subhead, .travel-util-bar, .hub-greeting, .hub-grid, .v86-exp-seg, .v82-filter-strip, .exp-row')) continue;
const txt = (b.textContent || '').trim();
if (expSlot && /(?:כרטיסי\s*טיול|באץ׳\s*קבלות|סריקת\s*קבלות|boarding)/i.test(txt)) {
expSlot.appendChild(b);
} else if (hubSlot && /(?:ארכיון\s*טיולים|כרטיסי\s*טיול|באץ׳\s*קבלות)/i.test(txt)) {
hubSlot.appendChild(b);
}
}
};
const fixDuplicateHomeNavLabel = () => {
if (typeof document === 'undefined') return;
const nav = document.getElementById('nav-root');
if (!nav) return;
const btns = Array.from(nav.querySelectorAll('button, [data-tab]'));
const homeLblBtns = btns.filter(b => /(?:^|\s)בית(?:\s|$)/.test((b.textContent || '').trim()));
if (homeLblBtns.length < 2) return;
for (const b of homeLblBtns) {
const tabAttr = b.dataset?.tab || b.getAttribute?.('data-val') || '';
const txt = (b.textContent || '').trim();
if (tabAttr === 'wallet' || txt.includes('💸') || txt.includes('💳')) {
const walker = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
let n;
while ((n = walker.nextNode())) {
if (n.nodeValue && n.nodeValue.includes('בית')) {
n.nodeValue = n.nodeValue.replace(/בית/g, 'ארנק');
}
}
}
}
};
const origRenderNavV86 = Proto.renderNav;
if (typeof origRenderNavV86 === 'function' && !origRenderNavV86._v86NavFixWrapped) {
const wrappedRenderNav = function (...args) {
const out = origRenderNavV86.apply(this, args);
fixDuplicateHomeNavLabel();
return out;
};
wrappedRenderNav._v86NavFixWrapped = true;
Proto.renderNav = wrappedRenderNav;
}
const origRenderMainNav = Proto.renderMain;
if (typeof origRenderMainNav === 'function' && !origRenderMainNav._v827ScrollReset) {
let prevTab = app.tab;
let prevTravelView = app.travelView;
const wrappedRenderMain = function (...args) {
const tabChanged = this.tab !== prevTab;
const travelSubChanged = this.tab === 'travel' && this.travelView !== prevTravelView;
prevTab = this.tab;
prevTravelView = this.travelView;
const out = origRenderMainNav.apply(this, args);
if ((tabChanged || travelSubChanged) && !document.body.classList.contains('modal-open') && window.scrollY > 0) {
try { window.scrollTo(0, 0); } catch {}
}
if (this.tab === 'travel') {
setTimeout(elevateLegacyTravelButtons, 0);
setTimeout(elevateLegacyTravelButtons, 80);
}
fixDuplicateHomeNavLabel();
return out;
};
wrappedRenderMain._v827ScrollReset = true;
Proto.renderMain = wrappedRenderMain;
}
fixDuplicateHomeNavLabel();
Proto.buildTripExpenseRow = function (e, sumOpt = null) {
const trip = this.tripsMap[e.tripId] || this.selectedTrip;
const sum = sumOpt || (trip ? TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache) : null);
const cat = TRIP_CATEGORIES[e.category] || TRIP_CATEGORIES.other;
const delta = TravelFinanceEngine.entryDelta(e, sum);
const meta = sum?.entryMeta?.get(e.id) || null;
const displayAgorot = meta?.effectiveCostAg ?? e.amountAgorot;
const displayRate = meta?.effectiveRate ?? e.rateUsed;
const payer = USERS[e.paidBy] || (e.paidBy === 'joint' ? { name: 'משותף', avatar: '🏦' } : USERS.ronen);
const payerDisplay = e.paidBy === this.user ? `${payer.avatar} אני` : `${payer.avatar} ${payer.name}`;
const dInfo = formatDeltaForUser(delta, this.user, true);
let icon = cat.icon, methodTag = '';
if (e.entryType === 'pool_deposit') {
icon = '📥';
const rd = e.rateDate ? ` • שער ${formatDateShortSlash(e.rateDate)}` : '';
methodTag = `טעינת מזומן • ${payerDisplay}${rd}`;
} else if (e.entryType === 'pool_refund') {
icon = '🏁';
const isOwners = meta?.keeper === 'owners' || (e.paidBy === 'joint' && (e.splitType === 'for_self' || String(e.notes || '').includes('pool_closeout:owners')));
methodTag = isOwners ? 'כל אחד נשאר עם המזומן שלו' : e.paidBy === 'joint' ? 'חלוקת עודף 50/50' : `עודף נשמר אצל ${payer.avatar} ${payer.name}`;
} else if (e.entryType === 'settlement') {
icon = '🤝';
methodTag = `העברת התחשבנות • ${payer.avatar} ${payer.name}`;
} else if (e.paymentMethod === 'shared_pool') {
methodTag = `💵 מזומן • ${payerDisplay}`;
} else if (e.paymentMethod === 'joint_card') {
methodTag = '🏦 אשראי משותף';
} else if (e.paymentMethod === 'personal_cash') {
methodTag = `💵 מזומן • ${payerDisplay}`;
} else {
methodTag = `💳 אשראי • ${payerDisplay}`;
}
const impact = e.entryType === 'settlement'
? `<span class="badge badge-emerald">🤝 סגירת חשבון</span>`
: e.entryType === 'pool_deposit'
? `<span class="badge badge-emerald">📥 בארנק • ללא חוב עד שימוש</span>`
: delta !== 0
? `<span class="badge ${dInfo.badgeCls}">${esc(dInfo.text)}</span>`
: e.entryType === 'pool_refund'
? `<span class="badge badge-emerald">✨ סגירה ללא פער</span>`
: e.paymentMethod === 'joint_card'
? `<span class="badge">🏦 אשראי משותף</span>`
: `<span class="badge">ללא החזר</span>`;
const fxSub = e.currency !== 'ILS'
? `<div class="mono" style="font-size:11px;color:var(--text-2);font-weight:700">${formatForeign(e.foreignCents, e.currency)} <span style="font-size:10px;color:var(--text-3)">(×${formatRateDisplay(displayRate)})</span></div>`
: '';
return `
<article class="card exp-row" data-id="${e.id}">
<div style="display:flex;align-items:center;gap:11px;min-width:0;flex:1;cursor:pointer" data-act="open-edit-trip-expense" data-id="${e.id}">
<div class="exp-icon">${icon}</div>
<div style="min-width:0;flex:1">
<div style="font-size:14px;font-weight:800" class="truncate">${esc(e.title)}</div>
<div style="font-size:11px;color:var(--text-2);margin-top:2px">${esc(formatTripRelativeDate(e.date))} • ${methodTag}</div>
<div style="margin-top:5px">${impact}</div>
</div>
</div>
<div style="text-align:left;flex-shrink:0;display:flex;flex-direction:column;align-items:flex-end;gap:3px">
<div class="mono" style="font-size:16px;font-weight:900">${formatILS(displayAgorot)}</div>
${fxSub}
<button type="button" data-act="del-trip-expense" data-id="${e.id}" style="font-size:13px;color:var(--text-3)" title="מחק">🗑️</button>
</div>
</article>
`;
};
const origOpenPeek = Proto.openPeek;
Proto.openPeek = function (key, opts = {}) {
const isTravelPeek = ['travel', 'travel-expenses', 'travel-balance', 'travel-pool', 'travel-tasks'].includes(key);
if (!isTravelPeek) {
const out = origOpenPeek.call(this, key, opts);
injectPeekHandle();
this._v82SyncViewport?.();
return out;
}
const root = document.getElementById('peek-root');
const trip = this.selectedTrip || this.activeTrip;
if (!root || !trip) return;
const tSum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
let title = '', sub = '', rows = [], fullLabel = 'פתח מלא ←', extraActions = '';
if (key === 'travel' || key === 'travel-expenses') {
title = `✈️ הוצאות ${trip.name} • ${formatILS(tSum.totalCostAgorot)}`;
sub = `${tSum.dailyAvgAgorot > 0 ? `ממוצע ${formatILS(tSum.dailyAvgAgorot)} ליום • ` : ''}גע בשורה לעריכה או החלק מטה`;
fullLabel = 'להוצאות הטיול ←';
rows = tSum.expenseOnly.slice(0, 7).map(e => {
const cat = TRIP_CATEGORIES[e.category] || TRIP_CATEGORIES.other;
const costAg = tSum.entryMeta?.get(e.id)?.effectiveCostAg ?? e.amountAgorot;
const orig = e.currency !== 'ILS' ? `${formatForeign(e.foreignCents, e.currency)} • ` : '';
const pmIco = e.paymentMethod === 'shared_pool' || e.paymentMethod === 'personal_cash' ? '💵' : e.paymentMethod === 'joint_card' ? '🏦' : '💳';
return `<div class="peek-item">
<div style="min-width:0;flex:1;cursor:pointer" data-act="peek-edit-trip-exp" data-id="${e.id}">
<div class="truncate" style="font-weight:700">${cat.icon} ${esc(e.title)}</div>
<div class="mono" style="font-size:11px;color:var(--text-2)">${pmIco} ${orig}${formatILS(costAg)}</div>
</div>
<button type="button" data-act="peek-del-trip-exp" data-id="${e.id}" class="peek-act-btn is-del" title="מחק">🗑️</button>
</div>`;
});
if (!rows.length) rows.push('<div style="text-align:center;font-size:13px;color:var(--text-2);padding:10px">עדיין אין הוצאות בטיול ✈️</div>');
} else if (key === 'travel-balance') {
const bal = this.getPersonalBalanceCopy({ balanceAgorot: tSum.balanceAgorot, openPersonal: tSum.expenseOnly }, true);
title = `💸 ${bal.label}: ${bal.kpi}`;
sub = 'רק תנועות שיצרו חוב בפועל • גע לעריכה';
fullLabel = 'לפירוט המאזן ←';
const impactRows = [...tSum.entries].reverse().filter(e => TravelFinanceEngine.entryDelta(e, tSum) !== 0).slice(0, 6);
rows = impactRows.map(e => {
const d = TravelFinanceEngine.entryDelta(e, tSum);
const di = formatDeltaForUser(d, this.user, true);
return `<div class="peek-item">
<span class="truncate" style="font-weight:700;flex:1;cursor:pointer" data-act="peek-edit-trip-exp" data-id="${e.id}">${esc(e.title)}</span>
<span class="badge ${di.badgeCls}" style="flex-shrink:0">${esc(di.text)}</span>
<button type="button" data-act="peek-del-trip-exp" data-id="${e.id}" class="peek-act-btn is-del" title="מחק">🗑️</button>
</div>`;
});
if (!rows.length) rows.push('<div style="text-align:center;font-size:13px;color:var(--text-2);padding:10px">חשבון הטיול מאוזן לגמרי ✨</div>');
} else if (key === 'travel-pool') {
fullLabel = 'לפירוט המזומן ←';
if (trip.cashMode === 'shared_pool') {
title = `💵 מזומן זמין: ${formatForeign(tSum.pool.remainingCents, trip.currency)}`;
sub = formatPoolOwnerSnippet(trip, tSum, this.user);
const poolRows = [...tSum.entries].reverse().filter(e => e.entryType === 'pool_deposit' || e.entryType === 'pool_refund' || e.paymentMethod === 'shared_pool').slice(0, 6);
rows = poolRows.map(e => {
const sign = e.entryType === 'pool_deposit' ? '+' : '-';
const col = e.entryType === 'pool_deposit' ? 'var(--emerald)' : 'var(--text-1)';
const av = USERS[e.paidBy]?.avatar || '🏦';
return `<div class="peek-item">
<span class="truncate" style="font-weight:700;flex:1;cursor:pointer" data-act="peek-edit-trip-exp" data-id="${e.id}">${av} ${esc(e.title)}</span>
<span class="mono" style="font-weight:900;color:${col};flex-shrink:0">${sign}${formatForeign(e.foreignCents, e.currency)}</span>
<button type="button" data-act="peek-del-trip-exp" data-id="${e.id}" class="peek-act-btn is-del" title="מחק">🗑️</button>
</div>`;
});
if (!rows.length) rows.push('<div style="text-align:center;font-size:13px;color:var(--text-2);padding:10px">עדיין לא נטען מזומן 💵</div>');
extraActions = `<div class="v82-peek-actions">
<button type="button" data-act="peek-trip-deposit" data-id="${trip.id}" class="v82-peek-btn is-primary">+ טען מזומן</button>
<button type="button" data-act="peek-trip-pool-exp" data-id="${trip.id}" class="v82-peek-btn is-teal">💵 הוצאה במזומן</button>
</div>`;
} else {
title = `👛 מזומן אישי בטיול: ${formatILS(tSum.byMethod.personal_cash || 0)}`;
sub = 'תנועות מזומן אחרונות • גע לעריכה';
rows = tSum.expenseOnly.filter(e => e.paymentMethod === 'personal_cash').slice(0, 6).map(e => `<div class="peek-item"><span class="truncate" style="font-weight:700;flex:1;cursor:pointer" data-act="peek-edit-trip-exp" data-id="${e.id}">${(USERS[e.paidBy] || USERS.ronen).avatar} ${esc(e.title)}</span><span class="mono" style="font-weight:900;flex-shrink:0">${formatForeign(e.foreignCents, e.currency)}</span><button type="button" data-act="peek-del-trip-exp" data-id="${e.id}" class="peek-act-btn is-del" title="מחק">🗑️</button></div>`);
if (!rows.length) rows.push('<div style="text-align:center;font-size:13px;color:var(--text-2);padding:10px">אין הוצאות מזומן אישי עדיין 👛</div>');
}
} else if (key === 'travel-tasks') {
const tripTasks = this.tasksList.filter(t => t.category === 'trip' && !t.done && (!t.tripId || t.tripId === trip.id)).sort((a, b) => ((a.dueDate || '9999-99-99') + (a.dueTime || '23:59')).localeCompare((b.dueDate || '9999-99-99') + (b.dueTime || '23:59')));
title = `🧳 משימות לטיול (${tripTasks.length} פתוחות)`;
sub = 'סמן ✓ או מחק 🗑️ • החלק מטה לסגירה';
fullLabel = 'למשימות הטיול ←';
rows = tripTasks.slice(0, 7).map(t => {
const own = USERS[t.assignee] || USERS.both;
const dt = t.dueDate ? `${formatShortHebDate(t.dueDate)}${t.dueTime ? ' ' + t.dueTime : ''}` : '';
return `<div class="peek-item">
<div style="min-width:0;flex:1">
<div class="truncate" style="font-weight:700">${t.priority === 'urgent' ? '🔥 ' : ''}${esc(t.title)}</div>
<div style="font-size:10px;color:var(--text-2)">${dt ? esc(dt) + ' • ' : ''}${own.avatar}</div>
</div>
<div class="peek-act-wrap">
<button type="button" data-act="peek-check-task" data-id="${t.id}" class="peek-act-btn is-check" title="סמן בוצע">✓</button>
<button type="button" data-act="peek-del-task" data-id="${t.id}" class="peek-act-btn is-del" title="מחק">🗑️</button>
</div>
</div>`;
});
if (!rows.length) rows.push('<div style="text-align:center;font-size:13px;color:var(--text-2);padding:10px">כל משימות הטיול הושלמו! ✈️✨</div>');
}
const wasOpen = this.peekActive;
this.peekActive = true;
this.peekKey = key;
if (!wasOpen) this.peekOpenedAt = Date.now();
if (!opts.silentVibrate && navigator.vibrate) try { navigator.vibrate(14); } catch {}
try { window.getSelection()?.removeAllRanges(); } catch {}
root.innerHTML = `
<div id="peek-backdrop" class="peek-backdrop">
<div class="peek-card">
<div class="v82-peek-handle" aria-hidden="true"></div>
<div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px">
<div style="min-width:0">
<div style="font-size:15px;font-weight:900">${esc(title)}</div>
<div style="font-size:11px;color:var(--text-3);margin-top:2px">${esc(sub)}</div>
</div>
<button type="button" data-act="close-peek" class="close-btn" style="width:30px;height:30px;font-size:13px;flex-shrink:0" aria-label="סגור">✕</button>
</div>
<div class="stack-sm">${rows.join('')}</div>
${extraActions}
<button type="button" data-act="peek-open-full" data-peek="${esc(key)}" class="btn-soft" style="width:100%;padding:10px;font-size:13px;font-weight:800;color:var(--indigo)">${esc(fullLabel)}</button>
</div>
</div>
`;
if (opts.restoreScroll) {
const card = root.querySelector('.peek-card');
if (card) card.scrollTop = opts.restoreScroll;
}
this.syncBodyScrollLock();
this._v82SyncViewport?.();
};
Proto.openTripExpenseSheet = function (tripId = '', overrides = {}) {
const trip = this.tripsMap[tripId] || this.selectedTrip;
if (!trip) {
this.sheet = 'trip-create';
this.renderSheet();
return;
}
this.currentTripId = trip.id;
const pendingStop = (typeof window !== 'undefined' && window.__PULSE_PENDING_STOP_EXP__ && (Date.now() - (window.__PULSE_PENDING_STOP_EXP__.ts || 0)) < 8000 && (!window.__PULSE_PENDING_STOP_EXP__.tripId || window.__PULSE_PENDING_STOP_EXP__.tripId === trip.id))
? window.__PULSE_PENDING_STOP_EXP__
: null;
if (pendingStop && typeof window !== 'undefined') window.__PULSE_PENDING_STOP_EXP__ = null;
const mergedOv = pendingStop ? { ...pendingStop, ...overrides } : overrides;
const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
const reqPm = mergedOv.paymentMethod || '';
const isCash = reqPm === 'shared_pool' || reqPm === 'personal_cash';
const defPayer = mergedOv.paidBy || (isCash ? pickSmartCashPayer(sum, this.user, this.user) : (reqPm === 'joint_card' ? 'joint' : this.user));
const payMode = isCash ? 'cash' : 'credit';
const initTitle = String(mergedOv.title || '').trim();
const initStopId = String(mergedOv.itineraryItemId || '').trim();
const stopCat = initStopId ? inferCategoryFromStop({ title: initTitle, note: mergedOv.note || '', placeType: mergedOv.placeType || '', color: mergedOv.color || '' }, this.tripExpensesList) : null;
const initCat = mergedOv.category || stopCat || inferTripCategory(initTitle, 'food', { expensesList: this.tripExpensesList, optionA: Boolean(initTitle) }) || 'food';
this.tripExpenseDraft = {
tripId: trip.id,
amountStr: mergedOv.amountStr || '',
title: initTitle,
itineraryItemId: initStopId,
itineraryStopTitle: initStopId ? initTitle : '',
itineraryStopNote: mergedOv.note || '',
currency: mergedOv.currency || (isCash ? trip.currency : getTripDefaultCurrency(trip)),
payMode,
paidBy: defPayer,
paymentMethod: resolvePaymentMethod(trip, payMode, defPayer),
whoFor: 'both',
splitType: 'equal',
calcExpanded: false,
metaExpanded: false,
catExpanded: false,
catManual: Boolean(mergedOv.category),
titleFocused: false,
suggestDismissed: Boolean(initStopId),
category: initCat,
date: mergedOv.date || todayISO(0),
customRateStr: '',
customRonenStr: '',
customAdiStr: ''
};
this.sheet = 'trip-expense';
this.renderSheet();
this.renderNav();
};
const installSheetOverrides = () => {
Proto.buildTripExpenseSheet = function () {
ensureFreshFxOnTravel();
const td = this.tripExpenseDraft, trip = this.tripsMap[td?.tripId] || this.selectedTrip;
if (!td || !trip) return '';
const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
if (!td.payMode) {
td.payMode = (td.paymentMethod === 'shared_pool' || td.paymentMethod === 'personal_cash') ? 'cash' : 'credit';
}
if (!td.whoFor) td.whoFor = decodeWhoForFromEntry(td);
const currs = Array.from(new Set([trip.currency, 'EUR', 'USD', 'GBP', 'ILS'].filter(c => TRIP_CURRENCIES[c])));
const catList = Object.values(TRIP_CATEGORIES);
const activeCat = TRIP_CATEGORIES[td.category] || TRIP_CATEGORIES.food;
const calcOpen = Boolean(td.calcExpanded);
const metaOpen = Boolean(td.metaExpanded);
const catOpen = Boolean(td.catExpanded);
const hasCustomMeta = Boolean((td.date && td.date !== todayISO(0)) || String(td.customRateStr || '').trim());
const metaBtnLabel = (td.date && td.date !== todayISO(0)) ? `📅 ${formatDateShortSlash(td.date)}` : '📅';
const hasTitle = Boolean(String(td.title || '').trim());
const canShowOnNumKbd = Boolean(!hasTitle && !td.itineraryItemId);
const sugHtml = buildSuggestChipsHtml(td.title || '', trip.id, td.date || todayISO(0), { itineraryOnly: !td.titleFocused });
const showSug = Boolean((td.titleFocused || canShowOnNumKbd) && !calcOpen && !td.suggestDismissed && sugHtml);
const hasLinkedStop = Boolean(td.itineraryItemId);
return `
<div class="v82-sheet-head">
<strong class="v82-head-title">✈️ ${esc(trip.name)}</strong>
<div id="te-fx-live" class="v82-head-pill mono"></div>
<button type="button" data-act="v82-te-toggle-meta" id="te-meta-toggle-btn" tabindex="-1" class="v82-head-icon-btn ${metaOpen || hasCustomMeta ? 'is-active' : ''}" title="תאריך ושער ידני">${metaBtnLabel}</button>
<button type="button" data-act="close-sheet" class="close-btn" style="width:28px;height:28px;font-size:12px;flex-shrink:0" aria-label="סגור">✕</button>
</div>
<form id="trip-expense-form" class="v82-flex-form">
<div class="v82-sheet-body">
<div id="te-smart-row" class="v82-smart-row ${calcOpen ? 'is-calc-open' : ''}">
<select id="te-currency" class="field field-sm mono v82-curr-select" aria-label="מטבע">
${currs.map(c => `<option value="${c}" ${td.currency === c ? 'selected' : ''}>${TRIP_CURRENCIES[c].sym}</option>`).join('')}
</select>
<input type="text" dir="ltr" inputmode="decimal" autocomplete="off" id="te-amount" value="${esc(td.amountStr)}" required placeholder="0" class="field mono v82-amt-input" aria-label="סכום" />
<div class="v82-title-wrap">
<button type="button" data-act="v82-te-toggle-cat" id="te-cat-badge" tabindex="-1" class="v82-cat-badge ${catOpen ? 'is-active' : ''}" title="קטגוריה: ${esc(activeCat.label)} (לחץ לשינוי)" aria-label="שנה קטגוריה">${activeCat.icon}</button>
<input type="text" id="te-title" value="${esc(td.title || '')}" autocomplete="off" placeholder="תיאור (אופ׳)" class="field field-sm v82-title-input" aria-label="תיאור" />
<button type="button" data-act="v82-te-clear-title" id="te-title-clear" tabindex="-1" class="v82-title-clear ${hasTitle ? '' : 'hidden'}" aria-label="נקה תיאור">✕</button>
</div>
<button type="button" data-act="v82-te-toggle-calc" id="te-calc-toggle-btn" tabindex="-1" class="v82-calc-toggle ${calcOpen ? 'is-active' : ''}" title="מחשבון וטיפים" aria-label="מחשבון וטיפים">🧮</button>
</div>
<div id="te-stop-link-bar" class="v86-link-bar ${hasLinkedStop ? '' : 'hidden'}">
${hasLinkedStop ? `<span class="truncate">🔗 מקושר ללו״ז: <strong>${esc(td.itineraryStopTitle || td.title || 'תחנה')}</strong></span><button type="button" data-act="v82-te-unlink-stop" tabindex="-1" class="v86-link-unlink">✕ נתק</button>` : ''}
</div>
<div id="te-suggest-strip" class="v82-suggest-strip no-scroll ${showSug ? '' : 'hidden'}">
${sugHtml}
</div>
<div id="te-cat-drawer" class="v82-cat-drawer ${catOpen ? '' : 'hidden'}">
<div class="v82-cat-strip no-scroll">
${catList.map(c => `<button type="button" data-act="te-cat" data-val="${c.id}" tabindex="-1" class="v82-cat-btn ${td.category === c.id ? 'is-active' : ''}"><span class="vc-ico">${c.icon}</span><span>${c.label}</span></button>`).join('')}
</div>
</div>
<div id="te-calc-drawer" class="v82-calc-drawer ${calcOpen ? '' : 'hidden'}">
<div class="calc-strip" role="group" aria-label="מחשבון מהיר">
<button type="button" data-calc-target="te" data-calc-op="+" tabindex="-1" class="calc-btn">+</button>
<button type="button" data-calc-target="te" data-calc-op="-" tabindex="-1" class="calc-btn">−</button>
<button type="button" data-calc-target="te" data-calc-op="*" tabindex="-1" class="calc-btn">×</button>
<button type="button" data-calc-target="te" data-calc-op="/" tabindex="-1" class="calc-btn">÷</button>
<button type="button" data-calc-target="te" data-calc-op="half" tabindex="-1" class="calc-btn">÷2</button>
<button type="button" data-calc-target="te" data-calc-op="eq" id="te-calc-eq" tabindex="-1" class="calc-btn">=</button>
</div>
<div id="te-tip-strip" class="v82-tip-strip">
<button type="button" tabindex="-1" data-act="te-tip" data-pct="10" class="mini-act">+10% טיפ</button>
<button type="button" tabindex="-1" data-act="te-tip" data-pct="15" class="mini-act">+15% טיפ</button>
<button type="button" tabindex="-1" data-act="te-tip" data-pct="18" class="mini-act">+18% טיפ</button>
</div>
<div id="te-us-tax-strip" class="v87-tax-tip-bar ${(evalMathExpr(td.amountStr).value > 0 && (td.currency === 'USD' || getActiveSalesTaxPct(trip, td.date) > 0) && (td.currency === 'USD' || Number(trip.salesTaxPct) > 0 || Number(TravelFinanceEngine.getActiveLegForDate?.(trip, td.date)?.salesTaxPct) > 0)) ? '' : 'hidden'}">
<span style="font-size:11px;font-weight:900;color:var(--indigo)">🇺🇸 Pre-Tax (<span id="te-us-tax-lbl">${getActiveSalesTaxPct(trip, td.date)}%</span>):</span>
<button type="button" tabindex="-1" data-act="v87-us-taxtip" data-tip="0" class="mini-act indigo">+Tax בלבד</button>
<button type="button" tabindex="-1" data-act="v87-us-taxtip" data-tip="15" class="mini-act">+Tax+15%</button>
<button type="button" tabindex="-1" data-act="v87-us-taxtip" data-tip="18" class="mini-act">+Tax+18%</button>
<button type="button" tabindex="-1" data-act="v87-us-taxtip" data-tip="20" class="mini-act">+Tax+20%</button>
<button type="button" tabindex="-1" data-act="v87-us-clothing" class="mini-act emerald">👕 0% ביגוד</button>
</div>
</div>
<div id="te-meta-drawer" class="v82-meta-drawer ${metaOpen ? '' : 'hidden'}">
<div class="grid-2">
<label><span class="lbl">תאריך</span><input type="date" id="te-date" value="${esc(td.date || todayISO(0))}" class="field field-sm" /></label>
<label><span class="lbl">שער ידני (אשראי)</span><input type="number" step="0.0001" inputmode="decimal" id="te-custom-rate" value="${esc(td.customRateStr || '')}" placeholder="אוטו׳ יומי" class="field field-sm mono" /></label>
</div>
</div>
<div id="te-payment-controls" class="v82-compact-stack">
${buildPaymentControlsHtml('v82-te', trip, td, sum)}
</div>
<div id="te-split-controls" class="v82-compact-stack">
${buildInlineSplitHtml('v82-te', td)}
</div>
</div>
<div class="v82-sheet-footer">
<button type="submit" id="te-submit-btn" class="v82-submit-btn is-neutral">✈️ שמור הוצאת טיול</button>
</div>
</form>
`;
};
Proto.updateTripExpenseLive = function () {
const td = this.tripExpenseDraft, trip = this.tripsMap[td?.tripId] || this.selectedTrip;
if (!td || !trip) return;
const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
const ev = evalMathExpr(td.amountStr), amt = ev.valid ? ev.value : 0;
const rInfo = getExpenseDraftRate(trip, td, sum);
const foreignCents = Math.round(amt * 100);
const agorot = Math.round(foreignCents * rInfo.rate);
document.getElementById('te-calc-eq')?.classList.toggle('is-eq', ev.isExpr && ev.valid);
document.getElementById('te-tip-strip')?.classList.toggle('hidden', !(amt > 0));
const showUsTax = Boolean(amt > 0 && (td.currency === 'USD' || Number(trip.salesTaxPct) > 0 || Number(TravelFinanceEngine.getActiveLegForDate?.(trip, td.date)?.salesTaxPct) > 0));
const usBar = document.getElementById('te-us-tax-strip'); if (usBar) usBar.classList.toggle('hidden', !showUsTax);
const usLbl = document.getElementById('te-us-tax-lbl'); if (usLbl) usLbl.textContent = `${getActiveSalesTaxPct(trip, td.date)}%`;
const isCashPool = td.payMode === 'cash' && trip.cashMode === 'shared_pool';
const wk = (td.paidBy === 'ronen' || td.paidBy === 'adi') ? td.paidBy : 'joint';
const walletRemCents = isCashPool ? (sum.pool.owners[wk]?.remainingCents || 0) : 0;
const dailyFxRate = td.currency === 'ILS' ? 1 : FxEngine.getRate(this.fxCache, td.currency).rate;
const pm = resolvePaymentMethod(trip, td.payMode, td.paidBy);
const probeBaseAg = (isCashPool && td.currency === trip.currency)
? Math.round(foreignCents * dailyFxRate)
: agorot;
const customRAg = Math.round((parseFloat(td.customRonenStr) || 0) * 100);
const enc0 = encodeSplitForStorage(td.whoFor || 'both', td.paidBy, probeBaseAg, customRAg);
const makeCand = (baseAg, encSplit) => normTripExpense({
tripId: trip.id,
entryType: 'expense',
title: td.title || 'בדיקה',
currency: td.currency,
foreignCents,
amountAgorot: baseAg,
rateUsed: (isCashPool && td.currency === trip.currency) ? dailyFxRate : rInfo.rate,
paymentMethod: pm,
paidBy: td.paidBy,
splitType: encSplit.splitType,
ronenShareAgorot: encSplit.ronenShareAgorot,
adiShareAgorot: encSplit.adiShareAgorot,
date: td.date || todayISO(0)
}, this.user);
let preview = TravelFinanceEngine.previewNextEntryDelta(trip, this.tripExpensesList, makeCand(probeBaseAg, enc0), this.fxCache);
const effAg = preview.effectiveCostAg || agorot;
this._v82TeEffAg = effAg;
const effILS = effAg / 100;
if (td.whoFor === 'custom' && effAg > 0 && effAg !== probeBaseAg) {
const encExact = encodeSplitForStorage('custom', td.paidBy, effAg, Math.min(effAg, Math.max(0, customRAg)));
const candExact = makeCand(probeBaseAg, encExact);
const scaledR = probeBaseAg > 0 ? Math.round((encExact.ronenShareAgorot * probeBaseAg) / effAg) : encExact.ronenShareAgorot;
candExact.ronenShareAgorot = Math.min(probeBaseAg, Math.max(0, scaledR));
candExact.adiShareAgorot = Math.max(0, probeBaseAg - candExact.ronenShareAgorot);
preview = TravelFinanceEngine.previewNextEntryDelta(trip, this.tripExpensesList, candExact, this.fxCache);
}
const delta = preview.delta;
const overCents = isCashPool ? (preview.meta?.overCents || 0) : 0;
const walletExceeds = isCashPool && overCents > 0 && amt > 0;
const remAfterCents = isCashPool ? (preview.poolAfter?.owners?.[wk]?.remainingCents ?? Math.max(0, walletRemCents - foreignCents)) : 0;
const perPersonAg = (delta !== 0 && td.whoFor === 'both') ? Math.abs(delta) : Math.floor(effAg / 2);
const dInfo = formatDeltaForUser(delta, this.user, true);
const fxEl = document.getElementById('te-fx-live');
if (fxEl) {
fxEl.classList.remove('calc-err', 'calc-warn', 'is-live');
if (ev.error && !ev.hasTrailingOp) {
fxEl.classList.add('calc-err');
fxEl.textContent = `⚠️ ${ev.error}`;
} else if (amt > 0) {
fxEl.classList.add(walletExceeds ? 'calc-warn' : 'is-live');
const sym = getCurrSym(td.currency);
const exprBit = ev.isExpr ? `<bdi dir="ltr">=${sym}${amt.toLocaleString('he-IL', { maximumFractionDigits: 2 })}</bdi> • ` : '';
const isEqualPersonal = td.whoFor === 'both' && !(td.payMode === 'credit' && td.paidBy === 'joint');
if (walletExceeds) {
fxEl.innerHTML = `⚠️ חריגה <bdi dir="ltr">${formatForeign(overCents, trip.currency)}</bdi> • ≈ ${formatILS(effAg)}`;
} else if (isCashPool) {
fxEl.innerHTML = `${exprBit}≈ ${formatILS(effAg)} • נשאר <bdi dir="ltr">${formatForeign(remAfterCents, trip.currency)}</bdi>`;
} else if (td.currency === 'ILS') {
fxEl.innerHTML = isEqualPersonal
? `${exprBit}${formatILS(effAg)} • ${formatILS(perPersonAg)} לאדם`
: `${exprBit}${formatILS(effAg)} (בשקלים)`;
} else if (isEqualPersonal) {
fxEl.innerHTML = `${exprBit}≈ ${formatILS(effAg)} • ${formatILS(perPersonAg)} לאדם`;
} else {
fxEl.innerHTML = `${exprBit}≈ ${formatILS(effAg)} • <bdi dir="ltr">×₪${formatRateDisplay(rInfo.rate)}</bdi>`;
}
} else {
if (td.currency === 'ILS') {
fxEl.textContent = 'בשקלים (₪)';
} else if (isCashPool) {
fxEl.innerHTML = `${rInfo.tag} <bdi dir="ltr">₪${formatRateDisplay(rInfo.rate)}</bdi> • יתרה <bdi dir="ltr">${formatForeign(walletRemCents, trip.currency)}</bdi>`;
} else {
const dtPart = rInfo.dateTag ? ` • <bdi dir="ltr">${rInfo.dateTag}</bdi>` : '';
fxEl.innerHTML = `<bdi dir="ltr">${getCurrSym(td.currency)}1 = ₪${formatRateDisplay(rInfo.rate)}</bdi>${dtPart}`;
}
}
}
if (td.whoFor === 'custom' && effILS > 0) {
const activeId = document.activeElement?.id;
if (activeId !== 'v82-te-custom-ronen' && activeId !== 'v82-te-custom-adi') {
let rVal = parseFloat(td.customRonenStr);
if (!Number.isFinite(rVal) || rVal < 0) rVal = +(effILS / 2).toFixed(2);
if (rVal > effILS) rVal = +effILS.toFixed(2);
td.customRonenStr = String(rVal);
td.customAdiStr = String(Math.max(0, +(effILS - rVal).toFixed(2)));
const rIn = document.getElementById('v82-te-custom-ronen');
const aIn = document.getElementById('v82-te-custom-adi');
if (rIn && rIn.value !== td.customRonenStr) rIn.value = td.customRonenStr;
if (aIn && aIn.value !== td.customAdiStr) aIn.value = td.customAdiStr;
}
const sumHint = document.getElementById('v82-te-custom-sum-hint');
if (sumHint) {
const rAg = Math.min(effAg, Math.max(0, Math.round((parseFloat(td.customRonenStr) || 0) * 100)));
sumHint.textContent = `רונן ${formatILS(rAg)} + עדי ${formatILS(effAg - rAg)} = ${formatILS(effAg)}`;
}
}
const subBtn = document.getElementById('te-submit-btn');
if (!subBtn) return;
subBtn.classList.remove('is-credit', 'is-debt', 'is-neutral');
if (effAg <= 0) {
subBtn.classList.add('is-neutral');
subBtn.textContent = td.payMode === 'cash' ? '💵 שמור הוצאה במזומן' : '✈️ שמור הוצאת טיול';
} else if (pm === 'joint_card') {
subBtn.classList.add('is-neutral');
subBtn.textContent = `🏦 שמור באשראי משותף (${formatILS(effAg)})`;
} else if (delta !== 0) {
subBtn.classList.add(dInfo.btnCls);
const prefix = td.payMode === 'cash' ? '💵 ממזומן' : '✈️ שמור';
subBtn.textContent = `${prefix} • ${dInfo.text}`;
} else {
subBtn.classList.add('is-neutral');
const prefix = td.payMode === 'cash' ? '💵 ממזומן' : '✈️ שמור';
subBtn.textContent = `${prefix} • ללא החזר (${formatILS(effAg)})`;
}
};
Proto.buildEditTripExpenseSheet = function () {
const e = this.editingTripExpense;
if (!e) return '';
const trip = this.tripsMap[e.tripId] || this.selectedTrip;
const isDeposit = e.entryType === 'pool_deposit';
const isRefund = e.entryType === 'pool_refund';
const isExpense = e.entryType === 'expense';
if (isExpense && trip) {
if (!this._v82EditDraft || this._v82EditDraft.id !== e.id) {
const payMode = (e.paymentMethod === 'shared_pool' || e.paymentMethod === 'personal_cash') ? 'cash' : 'credit';
const whoFor = decodeWhoForFromEntry(e);
const initSum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
const initEffAg = initSum.entryMeta?.get(e.id)?.effectiveCostAg ?? e.amountAgorot;
const hasStoredCustom = e.splitType === 'custom' && (e.ronenShareAgorot > 0 || e.adiShareAgorot > 0);
const initRonenAg = hasStoredCustom ? Math.min(initEffAg, e.ronenShareAgorot) : (initEffAg - Math.floor(initEffAg / 2));
const initAdiAg = Math.max(0, initEffAg - initRonenAg);
this._v82EditDraft = {
id: e.id,
payMode,
paidBy: e.paidBy || (e.paymentMethod === 'joint_card' ? 'joint' : this.user),
whoFor,
currency: e.currency,
customRonenStr: (initRonenAg / 100).toFixed(initRonenAg % 100 ? 2 : 0),
customAdiStr: (initAdiAg / 100).toFixed(initAdiAg % 100 ? 2 : 0)
};
}
const ed = this._v82EditDraft;
const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
return `
<div class="v82-sheet-head"><strong class="v82-head-title">✏️ עריכת הוצאת טיול</strong><button type="button" data-act="close-sheet" class="close-btn" style="width:28px;height:28px;font-size:12px">✕</button></div>
<form id="edit-trip-expense-form" class="v82-flex-form">
<div class="v82-sheet-body">
<div class="grid-3">
<label><span class="lbl">סכום (${getCurrSym(ed.currency)})</span><input type="text" dir="ltr" inputmode="decimal" id="ete-orig" required value="${(e.foreignCents / 100).toFixed(e.foreignCents % 100 ? 2 : 0)}" class="field field-sm mono" style="font-weight:800" /></label>
<label><span class="lbl">מטבע</span><select id="ete-curr" class="field field-sm">${Object.values(TRIP_CURRENCIES).map(c => `<option value="${c.code}" ${ed.currency === c.code ? 'selected' : ''}>${c.sym} ${c.code}</option>`).join('')}</select></label>
<label><span class="lbl">שער (₪)</span><input type="number" step="0.0001" inputmode="decimal" id="ete-rate" required value="${e.rateUsed}" class="field field-sm mono" /></label>
</div>
<div id="ete-live-preview" class="v82-fx-preview mono">
<span>שווי: <strong>${formatILS(e.amountAgorot)}</strong></span>
</div>
<div id="ete-payment-controls" class="v82-compact-stack">
${buildPaymentControlsHtml('v82-ete', trip, ed, sum)}
${buildInlineSplitHtml('v82-ete', ed)}
</div>
<div class="grid-2">
<label><span class="lbl">תיאור</span><input type="text" id="ete-title" required value="${esc(e.title)}" class="field field-sm" style="font-weight:700" /></label>
<label><span class="lbl">תאריך</span><input type="date" id="ete-date" value="${esc(e.date)}" class="field field-sm" /></label>
</div>
<label><span class="lbl">קטגוריה</span><select id="ete-cat" class="field field-sm">${Object.values(TRIP_CATEGORIES).map(c => `<option value="${c.id}" ${e.category === c.id ? 'selected' : ''}>${c.icon} ${c.label}</option>`).join('')}</select></label>
</div>
<div class="v82-sheet-footer"><div class="grid-2"><button type="button" data-act="close-sheet" class="btn-soft">ביטול</button><button type="submit" id="ete-submit-btn" class="v82-submit-btn is-neutral" style="padding:10px">💾 שמור שינויים</button></div></div>
</form>
`;
}
const isOwnersRet = isRefund && (e.paidBy === 'owners' || (e.paidBy === 'joint' && (e.splitType === 'for_self' || String(e.notes || '').includes('pool_closeout:owners'))));
return `
<div class="v82-sheet-head"><strong class="v82-head-title">✏️ עריכת ${isDeposit ? 'טעינת מזומן' : isRefund ? 'סגירת עודף' : 'העברת התחשבנות'}</strong><button type="button" data-act="close-sheet" class="close-btn" style="width:28px;height:28px;font-size:12px">✕</button></div>
<form id="edit-trip-expense-form" class="v82-flex-form"><div class="v82-sheet-body">
<div class="grid-3">
<label><span class="lbl">סכום (${getCurrSym(e.currency)})</span><input type="text" dir="ltr" inputmode="decimal" id="ete-orig" required value="${(e.foreignCents / 100).toFixed(e.foreignCents % 100 ? 2 : 0)}" class="field field-sm mono" style="font-weight:800" /></label>
<label><span class="lbl">מטבע</span><select id="ete-curr" class="field field-sm">${Object.values(TRIP_CURRENCIES).map(c => `<option value="${c.code}" ${e.currency === c.code ? 'selected' : ''}>${c.sym} ${c.code}</option>`).join('')}</select></label>
<label><span class="lbl">שער נעול (₪)</span><input type="number" step="0.0001" inputmode="decimal" id="ete-rate" required value="${e.rateUsed}" class="field field-sm mono" /></label>
</div>
<div id="ete-live-preview" class="v82-fx-preview mono">
<span>שווי נעול: <strong>${formatILS(e.amountAgorot)}</strong></span>
${e.rateDate ? `<span>שער ${formatDateShortSlash(e.rateDate)}</span>` : ''}
</div>
${isDeposit ? `
<label><span class="lbl">או עדכן עלות כוללת ב-₪ (מעדכן את השער הנעול)</span><input type="number" step="0.01" inputmode="decimal" id="ete-ils-total" value="${(e.amountAgorot / 100).toFixed(e.amountAgorot % 100 ? 2 : 0)}" class="field field-sm mono" /></label>
` : ''}
<div class="grid-2"><label><span class="lbl">תיאור</span><input type="text" id="ete-title" required value="${esc(e.title)}" class="field field-sm" style="font-weight:700" /></label><label><span class="lbl">תאריך</span><input type="date" id="ete-date" value="${esc(e.date)}" class="field field-sm" /></label></div>
${isRefund ? `
<div><span class="lbl">איך חולק העודף?</span><select id="ete-payer" class="field field-sm">
<option value="owners" ${isOwnersRet ? 'selected' : ''}>👤 כל אחד נשאר עם שלו (₪0 פער)</option>
<option value="joint" ${!isOwnersRet && e.paidBy === 'joint' ? 'selected' : ''}>🤝 חולק פיזית 50/50</option>
<option value="ronen" ${e.paidBy === 'ronen' ? 'selected' : ''}>👨🏻‍💻 נשמר אצל רונן</option>
<option value="adi" ${e.paidBy === 'adi' ? 'selected' : ''}>👩🏻 נשמר אצל עדי</option>
</select></div>
` : isDeposit ? `
<div><span class="lbl">של מי הארנק?</span><select id="ete-payer" class="field field-sm"><option value="ronen" ${e.paidBy === 'ronen' ? 'selected' : ''}>👨🏻‍💻 רונן</option><option value="adi" ${e.paidBy === 'adi' ? 'selected' : ''}>👩🏻 עדי</option><option value="joint" ${e.paidBy === 'joint' ? 'selected' : ''}>🏦 משותף</option></select></div>
` : `
<div><span class="lbl">מי העביר את התשלום?</span><select id="ete-payer" class="field field-sm"><option value="ronen" ${e.paidBy === 'ronen' ? 'selected' : ''}>👨🏻‍💻 רונן העביר לעדי</option><option value="adi" ${e.paidBy === 'adi' ? 'selected' : ''}>👩🏻 עדי העבירה לרונן</option></select></div>
`}
</div><div class="v82-sheet-footer"><div class="grid-2"><button type="button" data-act="close-sheet" class="btn-soft">ביטול</button><button type="submit" class="btn-emerald">💾 שמור שינויים</button></div></div>
</form>
`;
};
Proto.syncTripExpenseSheetUI = function () {
this._v82RefreshTeControls?.();
};
Proto.updateTripReconcilePreview = function () {
this._v82SyncReconcilePreview?.();
};
Proto.buildTripReconcileSheet = function () {
const trip = this.selectedTrip; if (!trip) return '';
const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
const o = sum.pool.owners;
if (!this._v82ReconcileOwner) {
this._v82ReconcileOwner = pickSmartCashPayer(sum, this.user, this.user);
}
const wk = this._v82ReconcileOwner;
const hasJoint = o.joint.depositedCents > 0 || o.joint.remainingCents > 0;
const order = this.user === 'adi' ? ['adi', 'ronen'] : ['ronen', 'adi'];
const wallets = hasJoint ? [...order, 'joint'] : order;
const recCents = o[wk]?.remainingCents || 0;
return `
<div class="v82-sheet-head"><strong class="v82-head-title">⚖️ ספירת מזומן (${esc(trip.name)})</strong><button type="button" data-act="close-sheet" class="close-btn" style="width:28px;height:28px;font-size:12px">✕</button></div>
<form id="trip-reconcile-form" class="v82-flex-form"><div class="v82-sheet-body">
<div>
<span class="lbl">איזה ארנק סופרים עכשיו?</span>
<div class="v82-payer-row ${wallets.length === 2 ? 'cols-2' : ''}">
${wallets.map(k => {
const act = wk === k;
const aCls = act ? (k === 'ronen' ? 'is-ronen-active' : k === 'adi' ? 'is-adi-active' : 'is-joint-active') : '';
return `<button type="button" data-act="v82-rec-owner" data-val="${k}" tabindex="-1" class="v82-payer-btn ${aCls}"><span class="vp-main">${getOwnerShortLabel(k, this.user)}</span><span class="vp-sub mono">רשום ${formatForeign(o[k].remainingCents, trip.currency)}</span></button>`;
}).join('')}
</div>
</div>
<div class="impact-box">
רשום כרגע ב-${getOwnerShortLabel(wk, this.user)}: <strong class="mono">${formatForeign(recCents, trip.currency)}</strong> (שער ₪${formatRateDisplay(o[wk].weightedRate)})
</div>
<div>
<span class="lbl">כמה מזומן יש בפועל ביד (${getCurrSym(trip.currency)})?</span>
<input type="text" dir="ltr" inputmode="decimal" autocomplete="off" id="tr-actual" required placeholder="${(recCents / 100).toFixed(recCents % 100 ? 2 : 0)}" class="field mono amount-input" />
</div>
<div id="tr-diff-preview" class="v82-fx-preview">הזן את הסכום שנספר בפועל כדי לראות את ההפרש</div>
</div><div class="v82-sheet-footer"><button type="submit" class="btn-teal" style="width:100%;padding:12px">⚖️ אשר יישור מזומן</button></div>
</form>
`;
};
Proto.buildTripCreateSheet = function () {
ensureFreshFxOnTravel();
const fx = FxEngine.getRate(this.fxCache, 'EUR');
const dateTag = fx.date ? formatDateShortSlash(fx.date) : formatDateShortSlash(todayISO(0));
const today = todayISO(0);
const edgeCfg = getEdgeAuthConfig(this);
const hasEdge = Boolean(edgeCfg.url && edgeCfg.token);
return `
<div class="v82-sheet-head"><strong class="v82-head-title" id="tc-head-title">✈️ פתיחת טיול חדש</strong><button type="button" data-act="close-sheet" class="close-btn" style="width:28px;height:28px;font-size:12px">✕</button></div>
<form id="trip-create-form" class="v82-flex-form"><div class="v82-sheet-body">
<div>
<span class="lbl">סוג הטיול</span>
<div class="seg-bar grid-cols-2">
<button type="button" data-act="tc-trip-mode" data-val="abroad" id="tc-kind-abroad" class="active-indigo">✈️ חו״ל (הוצאות + לו״ז)</button>
<button type="button" data-act="tc-trip-mode" data-val="daytrip" id="tc-kind-daytrip">🗺️ טיול יום בארץ (לו״ז בלבד)</button>
</div>
<input type="hidden" id="tc-itineraryOnly" value="0" />
</div>
<div id="tc-daytrip-info" class="v86-daytrip-banner hidden">
🗺️ <strong>טיול יום / יקבים בארץ (₪):</strong> פותח לו״ז מלא עם ניווט Waze ראשון — <strong>בלי לדרוס את מסך הבית ובלי למשוך הוצאות Apple Pay</strong>. תופיע קפסולת קפיצה מהירה בראש מסך הבית.
</div>
<div><span class="lbl" id="tc-name-lbl">לאן טסים? (שם הטיול)</span><input type="text" id="tc-name" required placeholder='למשל: "לרנקה", "ניו יורק", "אתונה"' class="field" style="font-weight:800" /></div>
${buildHotelDateCardHtml({ id: 'tc-date-card', act: 'v88-tc-pick-dates', startDate: '', endDate: '', label: '📅 תאריכי הטיול (הלוך וחזור)' })}
<input type="hidden" id="tc-startDate" value="" />
<input type="hidden" id="tc-endDate" value="" />
<input type="hidden" id="tc-day-start" value="${today}" />
<input type="hidden" id="tc-day-end" value="${today}" />
<div id="tc-abroad-section" class="stack-sm">
<div>
<span class="lbl">מטבע עיקרי בטיול (שער יומי ללא עמלה)</span>
<div class="grid-3" style="margin-bottom:6px"><button type="button" data-act="tc-curr-chip" data-val="EUR" class="payer-card active-ronen">€ יורו</button><button type="button" data-act="tc-curr-chip" data-val="USD" class="payer-card">$ דולר</button><button type="button" data-act="tc-curr-chip" data-val="GBP" class="payer-card">£ ליש״ט</button></div>
<select id="tc-currency" class="field field-sm">${Object.values(TRIP_CURRENCIES).filter(c => c.code !== 'ILS').map(c => `<option value="${c.code}" ${c.code === 'EUR' ? 'selected' : ''}>${c.sym} ${c.code} — ${c.label} (≈ ₪${formatRateDisplay(FxEngine.getRate(this.fxCache, c.code).rate)})</option>`).join('')}</select>
</div>
<div>
<span class="lbl">ניהול מזומן בטיול</span>
<div class="grid-2"><button type="button" data-act="tc-cash-mode" data-val="shared_pool" id="tc-mode-pool" class="split-card active"><span class="sc-title">💵 מעקב ארנקי מזומן</span><span class="sc-sub" style="font-size:10px">כל אחד עם שלו • שער יום הטעינה</span></button><button type="button" data-act="tc-cash-mode" data-val="personal_cash" id="tc-mode-personal" class="split-card"><span class="sc-title">👛 ללא טעינה מראש</span><span class="sc-sub" style="font-size:10px">רישום מזומן לפי שער יום ההוצאה</span></button></div>
<input type="hidden" id="tc-cashMode" value="shared_pool" />
</div>
<div id="tc-pool-init-box" class="exp-more-drawer">
<div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
<span style="font-size:12px;font-weight:800">💵 כמה מזומן כל אחד מביא היום?</span>
<button type="button" data-act="refresh-fx" class="mini-act indigo" style="font-size:10.5px;padding:3px 7px">🔄 רענן שער</button>
</div>
<div class="grid-3">
<label><span class="lbl">👨🏻‍💻 רונן מביא</span><input type="number" step="0.01" inputmode="decimal" id="tc-pool-ronen" placeholder="0" class="field field-sm mono" /></label>
<label><span class="lbl">👩🏻 עדי מביאה</span><input type="number" step="0.01" inputmode="decimal" id="tc-pool-adi" placeholder="0" class="field field-sm mono" /></label>
<label><span class="lbl">🏦 משותף</span><input type="number" step="0.01" inputmode="decimal" id="tc-pool-joint" placeholder="0" class="field field-sm mono" /></label>
</div>
<div class="grid-2">
<label><span class="lbl">שער טעינה (אופ׳ — יום ${dateTag})</span><input type="number" step="0.0001" inputmode="decimal" id="tc-pool-rate" placeholder="₪${formatRateDisplay(fx.rate)}" class="field field-sm mono" /></label>
<div class="v82-fx-preview" style="align-self:end;min-height:38px"><span id="tc-rate-hint" class="mono">₪${formatRateDisplay(fx.rate)}</span><span id="tc-pool-ils-live" class="mono" style="color:var(--teal)">₪0</span></div>
</div>
<div style="font-size:11px;color:var(--teal);font-weight:700">💡 הטעינה לא יוצרת חוב — השער ננעל להיום והחלוקה תחושב רק כשתשלמו במזומן.</div>
</div>
<details style="padding:10px 12px;border-radius:12px;background:var(--bg-elev);border:1px solid var(--border)"><summary style="font-size:12px;font-weight:800;cursor:pointer">🎯 תקציב יעד לטיול (אופציונלי)</summary><div class="stack-sm" style="margin-top:8px"><label><span class="lbl">תקציב יעד כולל ב-₪</span><input type="number" inputmode="decimal" id="tc-budgetILS" placeholder="למשל 5000" class="field field-sm mono" /></label></div></details>
</div>
<label class="v88-drive-toggle">
<input type="checkbox" id="tc-auto-drive" ${hasEdge ? 'checked' : ''} />
<span><strong>📊 צור וסנכרן אוטומטית בדרייב</strong><small>יוצר גיליון בתיקיית Pulse Duo / טיולים ומסנכרן דו-כיוונית בלי הגדרות</small></span>
</label>
<div><span class="lbl">סטטוס הטיול</span><div class="seg-bar grid-cols-2"><button type="button" data-act="tc-status" data-val="active" id="tc-st-active" class="active-indigo">🟢 פעיל</button><button type="button" data-act="tc-status" data-val="planning" id="tc-st-planning">🗓️ תכנון מראש</button></div><input type="hidden" id="tc-status-val" value="active" /></div>
</div><div class="v82-sheet-footer"><button type="submit" id="tc-submit-btn" class="btn-primary" style="width:100%;padding:12px;font-size:14px;background:linear-gradient(135deg,#0284c7,#0d9488)">✈️ פתח טיול</button></div>
</form>
`;
};
Proto.buildTripDepositSheet = function () {
ensureFreshFxOnTravel();
const trip = this.selectedTrip; if (!trip) return '';
const fx = FxEngine.getRate(this.fxCache, trip.currency);
const dateTag = fx.date ? formatDateShortSlash(fx.date) : formatDateShortSlash(todayISO(0));
return `
<div class="v82-sheet-head"><strong class="v82-head-title">💵 טעינת מזומן (${esc(trip.name)})</strong><button type="button" data-act="close-sheet" class="close-btn" style="width:28px;height:28px;font-size:12px">✕</button></div>
<form id="trip-deposit-form" class="v82-flex-form"><div class="v82-sheet-body">
<div>
<span class="lbl">כמה מזומן טוענים (${getCurrSym(trip.currency)})?</span>
<input type="text" dir="ltr" inputmode="decimal" autocomplete="off" id="td-amount" required placeholder="200" class="field mono amount-input" />
</div>
<div class="v82-fx-preview">
<span id="td-live-preview" class="mono">1 ${getCurrSym(trip.currency)} = <strong>₪${formatRateDisplay(fx.rate)}</strong> (${fx.isFallback ? 'שער משוער' : `שער ${dateTag}`})</span>
<button type="button" data-act="refresh-fx" class="mini-act indigo" style="font-size:10.5px;padding:3px 7px">🔄 רענן שער</button>
</div>
<div>
<span class="lbl">לארנק של מי נטען המזומן?</span>
<select id="td-payer" class="field field-sm">
<option value="ronen" ${this.user === 'ronen' ? 'selected' : ''}>👨🏻‍💻 רונן (שמור בארנק של רונן)</option>
<option value="adi" ${this.user === 'adi' ? 'selected' : ''}>👩🏻 עדי (שמור בארנק של עדי)</option>
<option value="joint">🏦 מזומן משותף</option>
</select>
</div>
<div class="grid-2">
<label><span class="lbl">עלות בפועל ב-₪ (אופ׳)</span><input type="number" step="0.01" inputmode="decimal" id="td-ils" placeholder="אוטו׳ לפי שער היום" class="field field-sm mono" /></label>
<label><span class="lbl">תאריך טעינה</span><input type="date" id="td-date" value="${todayISO(0)}" class="field field-sm" /></label>
</div>
<div class="v82-pool-rule-banner" style="padding:7px 10px;font-size:11px">💡 השער של יום הטעינה ננעל על הארנק הזה — לא נוצר חוב עד שמשלמים ממנו בפועל.</div>
</div><div class="v82-sheet-footer"><button type="submit" id="td-submit-btn" class="btn-teal" style="width:100%;padding:12px">💵 טען מזומן</button></div>
</form>
`;
};
Proto.buildTripCloseoutSheet = function () {
const trip = this.selectedTrip; if (!trip) return '';
const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
const proj = computeTripFinishProjection(trip, sum, 'owners', this.fxCache);
const defAction = getDefaultCloseoutAction(sum);
return `
<div class="sheet-head"><strong style="font-size:16px">🏁 סגירת עודף מזומן (${esc(trip.name)})</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div>
<div class="impact-box">
נשאר מזומן: <strong class="mono">${formatForeign(proj.remCents, trip.currency)}</strong> (≈ ${formatILS(proj.refundAgorot)})<br />
<span style="font-size:11px;opacity:.9">${esc(formatPoolOwnerSnippet(trip, sum, this.user))}</span>
</div>
<form id="trip-closeout-form" class="stack-md">
<div>
<span class="lbl">מה עשיתם עם העודף שנשאר?</span>
<select id="tco-keeper" class="field field-sm">
<option value="owners" ${defAction === 'owners' ? 'selected' : ''}>👤 כל אחד נשאר עם המזומן שלו (${describeCloseoutDelta(0, this.user)})</option>
<option value="joint" ${defAction === 'joint' ? 'selected' : ''}>🤝 חילקנו פיזית חצי-חצי (${describeCloseoutDelta(proj.jointSplitDelta, this.user)})</option>
<option value="ronen">👨🏻‍💻 רונן לקח הכל (${describeCloseoutDelta(proj.ronenKeepDelta, this.user)})</option>
<option value="adi">👩🏻 עדי לקחה הכל (${describeCloseoutDelta(proj.adiKeepDelta, this.user)})</option>
</select>
</div>
<button type="submit" class="btn-emerald" style="width:100%;padding:13px">✅ סגור יתרת מזומן</button>
</form>
`;
};
Proto.buildTripFinishSheet = function () {
const tf = this.tripFinishDraft, trip = this.tripsMap[tf?.tripId] || this.selectedTrip;
if (!tf || !trip) return '';
const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
const openTripTasks = this.tasksList.filter(t => t.category === 'trip' && !t.done && (!t.tripId || t.tripId === trip.id));
const hasPoolRem = sum.pool.remainingCents > 0;
const proj = computeTripFinishProjection(trip, sum, tf.poolAction, this.fxCache);
return `
<div class="sheet-head"><strong style="font-size:16px">🏁 סיום וסיכום טיול — ${esc(trip.name)}</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div>
<section class="finish-hero">
<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
<div><div style="font-size:12px;font-weight:800;opacity:.9">💰 סה״כ עלות הטיול</div><div class="mono" style="font-size:28px;font-weight:900;line-height:1.15;margin-top:2px">${formatILS(sum.totalCostAgorot)}</div><div style="font-size:11px;opacity:.9;margin-top:2px">${formatILS(Math.round(sum.totalCostAgorot / 2))} לאדם • ${sum.expenseOnly.length} הוצאות</div></div>
<span class="trip-fx-pill mono">${trip.status === 'archived' ? '📦 ארכיון' : '🟢 פעיל'}</span>
</div>
<div class="hero-stats" style="padding-top:8px"><div class="hero-stat-box">✈️ מראש<strong class="mono">${formatILS(sum.preTripCostAgorot)}</strong></div><div class="hero-stat-box">🌍 שוטף<strong class="mono">${formatILS(sum.onTripCostAgorot)}</strong></div><div class="hero-stat-box">📅 ליום<strong class="mono">${sum.dailyAvgAgorot > 0 ? formatILS(sum.dailyAvgAgorot) : '—'}</strong></div></div>
</section>
<form id="trip-finish-form" class="stack-sm">
${hasPoolRem ? `
<div class="finish-step">
<div class="finish-step-head"><span>1️⃣ סגירת עודף מזומן</span><span class="badge badge-today mono">${formatForeign(proj.remCents, trip.currency)}</span></div>
<div style="font-size:11px;color:var(--text-2);font-weight:700">${esc(formatPoolOwnerSnippet(trip, sum, this.user))}</div>
<select id="tf-pool-action" class="field field-sm">
<option value="owners" ${tf.poolAction === 'owners' ? 'selected' : ''}>👤 כל אחד נשאר עם המזומן שלו (${describeCloseoutDelta(0, this.user)})</option>
<option value="joint" ${tf.poolAction === 'joint' ? 'selected' : ''}>🤝 חילקנו פיזית חצי-חצי (${describeCloseoutDelta(proj.jointSplitDelta, this.user)})</option>
<option value="ronen" ${tf.poolAction === 'ronen' ? 'selected' : ''}>👨🏻‍💻 רונן לקח הכל (${describeCloseoutDelta(proj.ronenKeepDelta, this.user)})</option>
<option value="adi" ${tf.poolAction === 'adi' ? 'selected' : ''}>👩🏻 עדי לקחה הכל (${describeCloseoutDelta(proj.adiKeepDelta, this.user)})</option>
<option value="skip" ${tf.poolAction === 'skip' ? 'selected' : ''}>⏸️ אל תסגור כרגע</option>
</select>
</div>
` : ''}
<div class="finish-step">
<div class="finish-step-head"><span>${hasPoolRem ? '2️⃣' : '1️⃣'} מאזן סופי והתחשבנות</span><span id="tf-bal-badge" class="badge mono"></span></div>
<div id="tf-bal-desc" style="font-size:12px;font-weight:800"></div>
<label id="tf-settle-wrap" style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;color:var(--text-2);cursor:pointer"><input type="checkbox" id="tf-settle-now" ${tf.settleNow ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--emerald)" /><span id="tf-settle-lbl">רשום העברת סגירה ואפס מאזן</span></label>
</div>
<div class="finish-step">
${openTripTasks.length ? `<label style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;color:var(--text-2);cursor:pointer"><input type="checkbox" id="tf-close-tasks" ${tf.closeTasks ? 'checked' : ''} style="width:17px;height:17px;accent-color:var(--indigo)" /><span>✅ סמן גם ${openTripTasks.length} משימות טיול כהושלמו</span></label>` : ''}
<label style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;color:var(--text-2);cursor:pointer"><input type="checkbox" id="tf-archive-trip" ${tf.archiveTrip ? 'checked' : ''} style="width:17px;height:17px;accent-color:var(--indigo)" /><span>📦 העבר את הטיול לארכיון וחזור למסך הבית</span></label>
<label style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;color:var(--text-2);cursor:pointer"><input type="checkbox" id="tf-send-wa" ${tf.sendWa ? 'checked' : ''} style="width:17px;height:17px;accent-color:var(--emerald)" /><span>📲 פתח גם סיכום מלא ב-WhatsApp</span></label>
</div>
<button type="submit" id="tf-submit-btn" class="btn-emerald" style="width:100%;padding:14px;font-size:14px">🏁 סיים וסכם טיול</button>
</form>
<div class="grid-2"><button type="button" data-act="tf-copy-summary" class="btn-soft">📋 העתק סיכום</button><button type="button" data-act="tf-wa-summary" class="btn-soft" style="color:var(--emerald)">📲 שלח לוואטסאפ</button></div>
<button type="button" data-act="v87-trip-replay" data-id="${trip.id}" class="btn-soft" style="width:100%;margin-top:6px;color:var(--indigo);font-weight:900">📖 צור יומן מסע ל-Google Drive (Trip Replay)</button>
`;
};
Proto.syncTripFinishUI = function () {
const tf = this.tripFinishDraft, trip = this.tripsMap[tf?.tripId] || this.selectedTrip;
if (!tf || !trip) return;
const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
const proj = computeTripFinishProjection(trip, sum, tf.poolAction, this.fxCache);
const balCopy = this.getPersonalBalanceCopy({ balanceAgorot: proj.projectedBalance, openPersonal: sum.expenseOnly }, true);
const badge = document.getElementById('tf-bal-badge');
const desc = document.getElementById('tf-bal-desc');
const sWrap = document.getElementById('tf-settle-wrap');
const sLbl = document.getElementById('tf-settle-lbl');
const sChk = document.getElementById('tf-settle-now');
const subBtn = document.getElementById('tf-submit-btn');
if (badge) { badge.className = `badge mono ${proj.projectedBalance === 0 ? 'badge-emerald' : proj.projectedBalance > 0 ? 'badge-indigo' : 'badge-pink'}`; badge.textContent = proj.projectedBalance === 0 ? '₪0 מאוזנים' : formatILS(Math.abs(proj.projectedBalance)); }
if (desc) desc.textContent = proj.projectedBalance === 0 ? '✨ חשבון הטיול מאוזן לגמרי!' : `${balCopy.headline}: ${formatILS(Math.abs(proj.projectedBalance))}`;
if (sWrap) sWrap.classList.toggle('hidden', proj.projectedBalance === 0);
if (sLbl && proj.projectedBalance !== 0) sLbl.textContent = `🤝 רשום העברה של ${formatILS(Math.abs(proj.projectedBalance))} (${proj.projectedBalance > 0 ? 'עדי לרונן' : 'רונן לעדי'}) ואפס מאזן`;
if (sChk && proj.projectedBalance === 0) { sChk.checked = false; tf.settleNow = false; }
if (subBtn) {
const actions = [];
if (proj.remCents > 0 && tf.poolAction !== 'skip') actions.push('סגירת עודף');
if (proj.projectedBalance !== 0 && tf.settleNow) actions.push('איפוס מאזן');
if (tf.archiveTrip && trip.status !== 'archived') actions.push('ארכיון');
subBtn.textContent = actions.length ? `🏁 בצע סיום טיול (${actions.join(' + ')})` : '✅ סגור חלון סיכום';
}
};
Proto.composeTripSummaryText = function (trip) {
if (!trip) return '';
const base = this.getBaseAppUrl();
const secretParam = (localStorage.getItem('ra_v6_cloud_secret') || '').trim();
const linkParts = [];
if (this.cloudUrl) linkParts.push(`cloud=${encodeURIComponent(this.cloudUrl)}`);
if (secretParam) linkParts.push(`secret=${encodeURIComponent(secretParam)}`);
linkParts.push('tab=travel');
const link = `${base}?${linkParts.join('&')}`;
const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
const datesLine = trip.startDate ? `\n🗓️ תאריכים: ${trip.startDate.split('-').reverse().join('/')}${trip.endDate ? ' – ' + trip.endDate.split('-').reverse().join('/') : ''}` : '';
const budgetAgorot = Math.round((Number(trip.budgetILS) || 0) * 100);
const budgetLine = budgetAgorot > 0 ? `\n🎯 תקציב יעד: ${formatILS(budgetAgorot)} (${Math.round((sum.totalCostAgorot / budgetAgorot) * 100)}%)` : '';
const dayLine = sum.dailyAvgAgorot > 0 ? `\n📅 ממוצע ליום (${sum.activeDaysCount} ימים): ${formatILS(sum.dailyAvgAgorot)}` : '';
const poolLine = sum.pool.depositedCents > 0
? `\n💵 מזומן נותר: ${formatForeign(sum.pool.remainingCents, trip.currency)} מתוך ${formatForeign(sum.pool.depositedCents, trip.currency)} (${formatPoolOwnerSnippet(trip, sum, this.user)})`
: '';
const cats = Object.entries(sum.byCategory).sort((a, b) => b[1] - a[1]).map(([cid, v]) => {
const c = TRIP_CATEGORIES[cid] || TRIP_CATEGORIES.other;
return `• ${c.icon} ${c.label}: ${formatILS(v)} (${sum.totalCostAgorot > 0 ? Math.round((v / sum.totalCostAgorot) * 100) : 0}%)`;
}).join('\n');
return `✈️ *סיכום טיול — ${trip.name}*${trip.status === 'archived' ? ' (הסתיים ✅)' : ''}${datesLine}\n\n💰 *סה״כ עלות הטיול:* ${formatILS(sum.totalCostAgorot)} (${formatILS(Math.round(sum.totalCostAgorot / 2))} לאדם)\n• הזמנות מראש: ${formatILS(sum.preTripCostAgorot)}\n• שוטף בטיול: ${formatILS(sum.onTripCostAgorot)}${dayLine}${budgetLine}${poolLine}\n\n📊 *חלוקה לפי קטגוריות:*\n${cats || '• אין הוצאות עדיין'}\n\n🤝 *מאזן הטיול:* ${sum.direction.fullText}\n\n🔗 לפתיחה:\n${link}`;
};
Proto.buildTripChecklistSheet = function () {
syncCustomTripChecklistFromCloud(this);
const d = this.tripChecklistDraft, trip = this.tripsMap[d?.tripId] || this.selectedTrip;
if (!d || !trip) return '';
const customItems = loadCustomTripChecklist();
const customPack = { id: 'custom_personal', label: '⭐ שלנו', desc: 'פריטים קבועים שלכם (כדורים, ציוד אישי) — נשמר לכל טיול עתידי', items: customItems };
const allPacks = [...TRIP_CHECKLIST_TEMPLATES, customPack];
const existingSet = new Set(this.tasksList.filter(t => t.category === 'trip' && (!t.tripId || t.tripId === trip.id)).map(t => t.title.trim().toLowerCase()));
const pack = allPacks.find(p => p.id === d.packId) || allPacks[0];
const isCustom = pack.id === 'custom_personal';
const totalSelected = d.selectedKeys.size;
const packSelectable = pack.items.filter(it => !existingSet.has(it.title.trim().toLowerCase()));
const packSelectedCount = packSelectable.filter(it => d.selectedKeys.has(it.key)).length;
return `
<div class="sheet-head"><strong style="font-size:16px">📋 צ׳ק-ליסט טיסה — ${esc(trip.name)}</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div>
<div class="chip-strip no-scroll">${allPacks.map(pk => { const pkSel = pk.items.filter(it => d.selectedKeys.has(it.key)).length; return `<button type="button" data-act="cl-pack" data-val="${pk.id}" class="chip ${pk.id === pack.id ? 'active-indigo' : ''}">${pk.label}${pkSel ? ` (${pkSel})` : ''}</button>`; }).join('')}</div>
<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11px;color:var(--text-2)"><span>${esc(pack.desc)}</span><div style="display:flex;gap:5px;flex-shrink:0"><button type="button" data-act="cl-select-pack" class="mini-act indigo">✓ בחר הכל (${packSelectable.length})</button>${packSelectedCount ? `<button type="button" data-act="cl-clear-pack" class="mini-act">נקה</button>` : ''}</div></div>
${isCustom ? `<div class="v84-cl-add-row"><input type="text" id="v84-cl-new-title" placeholder="הוסף פריט קבוע (למשל: אקמול / כדורים)" class="field field-sm" style="flex:1;font-weight:700" /><button type="button" data-act="v84-cl-add-custom" class="btn-primary" style="padding:8px 12px;font-size:12px">+ שמור</button></div>` : ''}
<form id="trip-checklist-form" class="stack-sm">
<div class="stack-sm cl-scroll-list">
${pack.items.length ? pack.items.map(it => {
const exists = existingSet.has(it.title.trim().toLowerCase()), checked = !exists && d.selectedKeys.has(it.key), due = calcTripChecklistDueDate(trip, it.offsetDays);
return `<label class="cl-row ${exists ? 'is-exists' : (checked ? 'is-checked' : '')}"><input type="checkbox" data-cl-key="${esc(it.key)}" ${checked ? 'checked' : ''} ${exists ? 'disabled' : ''} /><div style="flex:1;min-width:0"><div style="font-size:13px;font-weight:800;line-height:1.3">${it.priority === 'urgent' ? '🔥 ' : it.priority === 'high' ? '⚡ ' : ''}${esc(it.title)}</div><div style="margin-top:3px;font-size:11px;color:var(--text-2)">${exists ? `<span class="badge badge-emerald">✓ כבר ברשימה</span>` : (due ? `<span class="badge">📅 ${esc(formatShortHebDate(due))}</span>` : 'ללא תאריך')}</div></div>${isCustom ? `<button type="button" data-act="v84-cl-del-custom" data-key="${esc(it.key)}" class="v84-cl-del-btn" title="הסר מהרשימה הקבועה">✕</button>` : ''}</label>`;
}).join('') : `<div style="text-align:center;font-size:12px;color:var(--text-2);padding:14px">הוסף למעלה פריטים קבועים שילוו אתכם לכל טיול ✈️</div>`}
</div>
<button type="submit" id="cl-submit-btn" class="btn-primary" style="width:100%;padding:13px;font-size:14px;margin-top:4px;${totalSelected === 0 ? 'opacity:.55' : ''}">${totalSelected > 0 ? `🧳 הוסף ${totalSelected} משימות ל-${esc(trip.name)}` : 'בחר לפחות משימה אחת להוספה'}</button>
</form>
`;
};
};
const wrapTripSettingsOverride = () => {
const origBuildTripSettings = Proto.buildTripSettingsSheet;
if (typeof origBuildTripSettings === 'function' && !origBuildTripSettings._v88Wrapped) {
const wrappedSettings = function (...args) {
if (this._v88SettingsTripId && this.tripsMap?.[this._v88SettingsTripId]) {
this.currentTripId = this._v88SettingsTripId;
}
let html = origBuildTripSettings.apply(this, args);
const trip = (this._v88SettingsTripId && this.tripsMap?.[this._v88SettingsTripId]) || this.selectedTrip;
if (!trip || typeof html !== 'string' || html.includes('v87-adv-trip-form')) return html;
const legs = Array.isArray(trip.legs) ? trip.legs : [];
const sheetUrl = trip.sheetUrl || (trip.sheetId ? `https://docs.google.com/spreadsheets/d/${trip.sheetId}/edit` : '');
const dateBlock = `<section class="card" style="padding:12px;margin-top:10px;display:flex;flex-direction:column;gap:8px">${buildHotelDateCardHtml({ id: 'ts-v88-date-card', act: 'v88-ts-pick-dates', startDate: trip.startDate || '', endDate: trip.endDate || '', label: '📅 שינוי תאריכים מהיר (בורר מלונות)' })}<div style="display:flex;gap:6px;flex-wrap:wrap">${sheetUrl ? `<button type="button" data-act="v88-open-drive-sheet" data-url="${esc(sheetUrl)}" class="btn-soft" style="flex:1;padding:8px 10px;font-size:12px;font-weight:900;color:var(--emerald)">📊 פתח גיליון בדרייב</button>` : `<button type="button" data-act="v88-create-drive-sheet" data-tid="${esc(trip.id)}" class="btn-soft" style="flex:1;padding:8px 10px;font-size:12px;font-weight:900;color:var(--indigo)">📊 צור וחבר גיליון בדרייב בלחיצה</button>`}</div></section>`;
const advHtml = `<section class="card" style="padding:12px;margin-top:10px;display:flex;flex-direction:column;gap:8px"><strong style="font-size:13.5px">⚙️ הגדרות מתקדמות לטיול (v${V82_VERSION})</strong><form id="v87-adv-trip-form" class="stack-sm"><label style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:800;cursor:pointer"><input type="checkbox" id="v87-set-brief" ${trip.morningBriefing ? 'checked' : ''} style="width:17px;height:17px" /><span>☀️ תדריך בוקר אוטומטי ב-08:30 (שעון מקומי)</span></label><div class="grid-2"><label><span class="lbl">אזור זמן</span><select id="v87-set-tz" class="field field-sm">${['Asia/Jerusalem', 'Asia/Nicosia', 'Europe/Athens', 'Europe/Rome', 'Europe/London', 'America/New_York', 'America/Los_Angeles'].map(tz => `<option value="${tz}" ${(trip.timezone || 'Asia/Jerusalem') === tz ? 'selected' : ''}>${tz}</option>`).join('')}</select></label><label><span class="lbl">מס קנייה (%)</span><input type="number" step="0.001" inputmode="decimal" id="v87-set-tax" value="${(trip.salesTaxPct !== undefined && trip.salesTaxPct !== null && trip.salesTaxPct !== '') ? esc(trip.salesTaxPct) : ''}" placeholder="8.875" class="field field-sm mono" /></label></div><div class="grid-2"><label><span class="lbl">עיר בסיס</span><input type="text" id="v87-set-city" value="${esc(trip.baseCity || '')}" placeholder="Larnaca / New York" class="field field-sm" /></label><label><span class="lbl">Google Sheet ID</span><input type="text" id="v87-set-sheet" value="${esc(trip.sheetId || '')}" placeholder="נוצר אוטומטית בדרייב" dir="ltr" class="field field-sm mono" /></label></div><label><span class="lbl">העדפות AI</span><input type="text" id="v87-set-prefs" value="${esc(trip.prefs || '')}" placeholder="קצב רגוע, ללא אגרה, בלי דגים..." class="field field-sm" /></label><button type="submit" class="btn-primary" style="width:100%;padding:9px;font-size:12.5px">💾 שמור הגדרות מתקדמות</button></form><div style="border-top:1px solid var(--border);padding-top:8px"><strong style="font-size:12.5px">🗺️ מקטעי טיול (${legs.length})</strong>${legs.map(l => `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:6px 8px;border-radius:10px;background:var(--bg-elev);font-size:12px;margin:4px 0"><span><strong>${esc(l.name)}</strong> (${esc(l.startDate || '')}–${esc(l.endDate || '')})${Number(l.salesTaxPct) > 0 ? ` • מס ${l.salesTaxPct}%` : ''}</span><button type="button" data-act="v87-del-leg" data-tid="${esc(trip.id)}" data-lid="${esc(l.id)}" class="mini-act">✕</button></div>`).join('')}<form id="v87-add-leg-form" style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:6px"><input type="text" id="vl-name" required placeholder="שם מקטע" class="field field-sm" /><input type="number" step="0.001" id="vl-tax" placeholder="מס % (8.875)" class="field field-sm mono" /><input type="date" id="vl-start" value="${esc(trip.startDate || todayISO(0))}" class="field field-sm" /><input type="date" id="vl-end" value="${esc(trip.endDate || todayISO(0))}" class="field field-sm" /><button type="submit" class="btn-soft" style="grid-column:1/-1;padding:7px;font-size:12px;font-weight:800">+ הוסף מקטע</button></form></div></section>`;
return html + dateBlock + advHtml;
};
wrappedSettings._v88Wrapped = true;
Proto.buildTripSettingsSheet = wrappedSettings;
}
};
installSheetOverrides();
wrapTripSettingsOverride();
Proto.buildTripVaultSheet = function () {
const trip = this.tripsMap[this._v87VaultTripId] || this.selectedTrip;
if (!trip) return '';
const vaultMap = (trip.vault && typeof trip.vault === 'object') ? trip.vault : {};
const items = Object.values(vaultMap).filter(Boolean).sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.updatedAt || 0) - (a.updatedAt || 0));
return `
<div class="v82-sheet-head"><strong class="v82-head-title">🔐 כספת טיול אופליין — ${esc(trip.name)}</strong><button type="button" data-act="close-sheet" class="close-btn" style="width:36px;height:36px;font-size:14px">✕</button></div>
<div class="v82-flex-form"><div class="v82-sheet-body">
<div style="font-size:11.5px;color:var(--text-2);font-weight:700">קודי כניסה לדירה, Wi-Fi, PNR טיסות וכתובות — נשמר מראש אופליין בשני האייפונים (ללא דרכונים/אשראי).</div>
<form id="v87-vault-add-form" class="card" style="padding:11px;display:flex;flex-direction:column;gap:7px">
<div class="grid-2">
<input type="text" id="vv-title" required placeholder="שם (למשל: קוד כניסה לדירה)" class="field field-sm" style="font-weight:800" />
<select id="vv-cat" class="field field-sm"><option value="code">🔑 קוד כניסה / Wi-Fi</option><option value="flight">✈️ PNR / טיסה</option><option value="hotel">🏨 מלון / כתובת</option><option value="other">📄 מידע חשוב</option></select>
</div>
<input type="text" dir="ltr" id="vv-copy" placeholder="ערך להעתקה מהירה (למשל: 4829# או סיסמת Wi-Fi)" class="field field-sm mono" />
<input type="text" id="vv-notes" placeholder="הערה נוספת (אופציונלי)" class="field field-sm" />
<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
<label style="display:inline-flex;align-items:center;gap:6px;font-size:11.5px;font-weight:800;cursor:pointer"><input type="checkbox" id="vv-pin" style="width:16px;height:16px" /><span>📌 הצמד לראש הטיול</span></label>
<label class="mini-act" style="cursor:pointer"><span id="vv-img-lbl">📷 צרף צילום מסך</span><input type="file" id="vv-img" accept="image/*" style="display:none" /></label>
<button type="submit" class="btn-primary" style="padding:7px 12px;font-size:12px">+ שמור בכספת</button>
</div>
</form>
<div class="stack-sm">
${items.length ? items.map(it => `<div class="v87-vault-card ${it.pinned ? 'is-pinned' : ''}"><div style="display:flex;align-items:center;justify-content:space-between;gap:6px"><strong style="font-size:13.5px">${it.pinned ? '📌 ' : ''}${esc(it.title)}</strong><div style="display:flex;gap:4px"><button type="button" data-act="v87-vault-pin" data-tid="${esc(trip.id)}" data-vid="${esc(it.id)}" class="mini-act ${it.pinned ? 'indigo' : ''}">${it.pinned ? '📌 מוצמד' : 'הצמד'}</button><button type="button" data-act="v87-vault-del" data-tid="${esc(trip.id)}" data-vid="${esc(it.id)}" class="mini-act">🗑️</button></div></div>${it.copyValue ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;background:var(--card,#fff);padding:6px 9px;border-radius:10px;border:1px solid var(--border)"><span class="mono" style="font-size:13px;font-weight:900;word-break:break-all"><bdi dir="ltr">${esc(it.copyValue)}</bdi></span><button type="button" data-act="v87-vault-copy" data-val="${esc(it.copyValue)}" class="btn-soft" style="padding:5px 9px;font-size:11px;flex-shrink:0">📋 העתק</button></div>` : ''}${it.notes ? `<div style="font-size:12px;color:var(--text-2)">${esc(it.notes)}</div>` : ''}${it.imageId ? `<button type="button" data-act="v87-vault-view-img" data-img="${esc(it.imageId)}" class="mini-act indigo" style="align-self:flex-start">🖼️ צפה בצילום מסך (אופליין)</button>` : ''}</div>`).join('') : `<div class="card empty-box"><div style="font-size:28px">🔐</div><strong>הכספת ריקה</strong></div>`}
</div>
</div></div>`;
};
const origEnsureSheets = Proto.ensureSheetsLoaded;
if (typeof origEnsureSheets === 'function') {
Proto.ensureSheetsLoaded = function (...args) {
return origEnsureSheets.apply(this, args).then(res => {
installSheetOverrides();
wrapTripSettingsOverride();
return res;
});
};
}
const origRenderSheet = Proto.renderSheet;
Proto.renderSheet = function (...args) {
if (this.sheet === 'trip-vault') {
const root = document.getElementById('sheet-root');
if (root) {
root.innerHTML = `<div id="sheet-backdrop" class="sheet-backdrop" data-act="close-sheet-bd"><div class="sheet-panel v82-flex-sheet">${this.buildTripVaultSheet()}</div></div>`;
this.syncBodyScrollLock?.(); this._v82SyncViewport?.(); return;
}
}
const out = origRenderSheet.apply(this, args);
if (this.sheet) {
document.querySelectorAll('#sheet-root .v82-sheet-handle').forEach(el => el.remove());
const sp = document.querySelector('#sheet-root .sheet-panel');
if (sp) {
const isFlexTravel = ['trip-expense', 'edit-trip-expense', 'trip-deposit', 'trip-reconcile', 'trip-create'].includes(this.sheet);
sp.classList.toggle('v82-flex-sheet', isFlexTravel);
}
this._v82SyncViewport?.();
setTimeout(() => this._v82SyncViewport?.(), 140);
setTimeout(() => this._v82SyncViewport?.(), 340);
if (this.sheet === 'trip-expense') this.updateTripExpenseLive?.();
else if (this.sheet === 'trip-deposit') this._v82SyncDepositPreview?.();
else if (this.sheet === 'trip-create') this._v82SyncCreatePoolPreview?.();
else if (this.sheet === 'edit-trip-expense') this._v82SyncEditTripPreview?.();
else if (this.sheet === 'trip-reconcile') this._v82SyncReconcilePreview?.();
else if (this.sheet === 'tools' || this.sheet === 'settings') syncSettingsVersionText();
else if ((this.sheet === 'quick-add' || this.sheet === 'edit-task') && !this._v84PhotoTasksApplied) ensurePhotoTasksLoaded(this).catch(() => {});
} else {
this._v82EditDraft = null;
this._v82ReconcileOwner = null;
this._v88SettingsTripId = '';
this._v82KbdHoldUntil = 0;
this._v82InputSwapUntil = 0;
this._v82TeEffAg = 0;
this._v82EteEffAg = 0;
this._v82RecoverViewport?.();
}
return out;
};
const v88InFlightSheetCreates = new Set();

app.openHotelDateRangeModal = openHotelDateRangeModal;

// Upgrade #2: Non-blocking 1-click Google Sheet creation & auto-link in `Pulse Duo / טיולים`
app.autoCreateTripDriveSheet = async function (tripOrId, { silent = false } = {}) {
const trip = (tripOrId && typeof tripOrId === 'object') ? tripOrId : app.tripsMap?.[tripOrId];
if (!trip || !trip.id) return { ok: false, error: 'missing_trip' };
if (trip.sheetId) {
const url = trip.sheetUrl || `https://docs.google.com/spreadsheets/d/${trip.sheetId}/edit`;
return { ok: true, sheetId: trip.sheetId, sheetUrl: url, created: false };
}
const edgeCfg = getEdgeAuthConfig(app);
if (!edgeCfg.url || !edgeCfg.token) {
if (!silent) app.toast?.('⚠️ הגדר Edge Worker כדי לחבר אוטומטית ל-Drive', 'amber');
return { ok: false, error: 'edge_not_configured' };
}
if (v88InFlightSheetCreates.has(trip.id)) return { ok: false, error: 'in_flight' };
v88InFlightSheetCreates.add(trip.id);
try {
if (!silent) app.toast?.('📊 יוצר גיליון Drive לטיול ברקע...', 'indigo');
const res = await edgePostJson(app, '/sheets/create-trip', {
tripId: trip.id,
tripName: trip.name || 'טיול',
startDate: trip.startDate || '',
endDate: trip.endDate || '',
prefs: trip.prefs || '',
items: getTripItineraryStopsSafe(trip.id),
persistToTrip: true
}, 20000);
if (res?.ok && res.sheetId) {
const liveTrip = app.tripsMap?.[trip.id] || trip;
const sheetUrl = res.sheetUrl || `https://docs.google.com/spreadsheets/d/${res.sheetId}/edit`;
app.saveTrip({ ...liveTrip, sheetId: res.sheetId, sheetUrl, autoSyncDrive: true }, '');
window.PulseItinerary?.onTripSheetLinked?.(trip.id, res.sheetId, sheetUrl);
if (app.sheet === 'trip-settings') app.renderSheet();
app.toast?.('📊 גיליון Drive חובר אוטומטית!', 'emerald', {
label: 'פתח בדרייב',
onClick: () => window.open(sheetUrl, '_blank', 'noopener,noreferrer')
});
return { ok: true, sheetId: res.sheetId, sheetUrl, created: Boolean(res.created) };
}
if (!silent) {
app.toast?.(`⚠️ לא הצלחתי ליצור גיליון Drive (${res?.error || 'נסה שוב מתוך הלו״ז'})`, 'amber');
}
return { ok: false, error: res?.error || 'create_failed' };
} finally {
v88InFlightSheetCreates.delete(trip.id);
}
};

// Upgrade #3: Instant Archive of a Day-Trip or Abroad Trip (0ms Home Capsule Cleanup + Undo)
app.archiveTripQuick = function (tripId) {
const trip = app.tripsMap?.[tripId];
if (!trip) return false;
const prevStatus = trip.status || 'active';
const updated = { ...trip, status: 'archived' };
app.saveTrip(updated, 'העביר/ה טיול לארכיון');
document.getElementById('pd-daytrip-capsule')?.remove();
window.PulseItinerary?.close?.();
if (app.tab === 'travel' && app.currentTripId === trip.id && !TravelFinanceEngine.getActiveExpenseTrip(app.tripsList)) {
app.tab = 'hub';
app.travelView = 'hub';
}
app.saveLocalImmediate?.(true);
app.renderAll?.();
window.PulseItinerary?.refreshTile?.();
FeedbackEngine.play('complete', app.settings.soundEnabled);
app.toast?.(`📦 הטיול "${trip.name}" הועבר לארכיון`, 'emerald', {
label: '↩️ בטל',
onClick: () => {
const cur = app.tripsMap?.[trip.id];
if (!cur) return;
app.saveTrip({ ...cur, status: prevStatus }, 'שחזר/ה טיול מארכיון');
app.saveLocalImmediate?.(true);
app.renderAll?.();
window.PulseItinerary?.refreshTile?.();
}
});
return true;
};

// Upgrade #3: Instant Cancel & Permanent Delete of Day-Trip or Trip (0ms Home Capsule Cleanup + Full RTDB/Meta/Itinerary Wipe)
app.deleteTripQuick = function (tripId, { skipConfirm = false } = {}) {
const trip = app.tripsMap?.[tripId];
if (!trip) return false;
const stopsCount = getTripItineraryStopsSafe(trip.id).length;
const msg = stopsCount > 0
? `לבטל ולמחוק לצמיתות את "${trip.name}" כולל ${stopsCount} תחנות בלו״ז?`
: `לבטל ולמחוק לצמיתות את הטיול "${trip.name}"?`;
if (!skipConfirm && !window.confirm(msg)) return false;

const tripName = trip.name || 'הטיול';
const wasItineraryOnly = Boolean(trip.itineraryOnly);
delete app.tripsMap[trip.id];
deleteTripMeta(trip.id);
app.cloud?.atomicWrite?.('trips', trip.id, null);
window.__PULSE_ITINERARY_STORE__?.deleteTripItinerary?.(trip.id);

// Remove Home Day-Trip capsule immediately in 0ms
document.getElementById('pd-daytrip-capsule')?.remove();
window.PulseItinerary?.close?.();

if (app.currentTripId === trip.id) {
const nextExp = TravelFinanceEngine.getActiveExpenseTrip(app.tripsList);
app.currentTripId = nextExp?.id || (app.tripsList?.[0]?.id || '');
}
if (app.tab === 'travel' && !TravelFinanceEngine.getActiveExpenseTrip(app.tripsList)) {
app.tab = 'hub';
app.travelView = 'hub';
}
try { localStorage.removeItem('ra_v83_boot_snap_v1'); } catch {}
app.sheet = null;
app.saveLocalImmediate?.(true);
app.renderAll?.();
window.PulseItinerary?.refreshTile?.();
FeedbackEngine.play('pop', app.settings.soundEnabled);
app.toast?.(`🗑️ ${wasItineraryOnly ? 'טיול היום' : 'הטיול'} "${tripName}" בוטל ונמחק`, 'dark');
return true;
};

// Upgrade #3: Unified Quick Actions Modal (reachable from Home Day-Trip Capsule ⚙️/Long-Press & Itinerary Header ⚙️)
app.openTripQuickActions = function (tripId) {
const trip = app.tripsMap?.[tripId] || app.selectedTrip;
if (!trip) return;
const prev = document.getElementById('pd-trip-quick-modal');
if (prev) prev.remove();

const rangeSum = computeTripRangeSummary(trip.startDate || '', trip.endDate || '');
const sheetUrl = trip.sheetUrl || (trip.sheetId ? `https://docs.google.com/spreadsheets/d/${trip.sheetId}/edit` : '');
const kindIcon = trip.itineraryOnly ? '🗺️' : '✈️';
const subMeta = rangeSum.days > 0 ? `${rangeSum.rangeLabel} • ${rangeSum.badge}` : (trip.itineraryOnly ? 'טיול יום בארץ' : 'טיול חו״ל');

const bd = document.createElement('div');
bd.id = 'pd-trip-quick-modal';
bd.className = 'v88-qa-bd';
bd.setAttribute('data-v82-flex-stage', '1');
bd.innerHTML = `
<div class="v88-qa-card" role="dialog" aria-modal="true">
<div class="v88-qa-hdr">
<div style="min-width:0;flex:1">
<div class="truncate">${kindIcon} ${esc(trip.name)}</div>
<div style="font-size:11.5px;font-weight:700;color:var(--text-2);margin-top:2px">${esc(subMeta)}</div>
</div>
<button type="button" id="v88-qa-close" class="close-btn" style="width:32px;height:32px;font-size:13px" aria-label="סגור">✕</button>
</div>
<div class="v88-qa-body">
<button type="button" id="v88-qa-dates" class="v88-qa-btn is-primary"><span>📅 שינוי תאריכים (בורר מלונות)</span><span style="font-size:11.5px;opacity:.85">${esc(rangeSum.badge)}</span></button>
<button type="button" id="v88-qa-settings" class="v88-qa-btn"><span>⚙️ הגדרות טיול מלאות</span><span>←</span></button>
${sheetUrl
? `<button type="button" id="v88-qa-drive" class="v88-qa-btn is-emerald"><span>📊 פתח גיליון בדרייב</span><span>↗</span></button>`
: `<button type="button" id="v88-qa-drive-create" class="v88-qa-btn is-emerald"><span>📊 צור וחבר גיליון בדרייב בלחיצה</span><span>+</span></button>`}
${trip.status !== 'archived' ? `<button type="button" id="v88-qa-archive" class="v88-qa-btn"><span>📦 סיים והעבר לארכיון</span><span>✓</span></button>` : ''}
<button type="button" id="v88-qa-delete" class="v88-qa-btn is-danger"><span>🗑️ בטל ומחק טיול</span><span>✕</span></button>
</div>
</div>
`;

const prevQaOv = document.body.style.overflow;
const qaLockedSelf = !document.body.classList.contains('modal-open') && !document.body.classList.contains('pd-it-open');
if (qaLockedSelf) document.body.style.overflow = 'hidden';
const onQaKey = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); closeQa(); } };
document.addEventListener('keydown', onQaKey, true);
const closeQa = () => { document.removeEventListener('keydown', onQaKey, true); if (qaLockedSelf) document.body.style.overflow = prevQaOv; bd.remove(); app._v82RecoverViewport?.(); };
const openedAt = Date.now();
bd.onclick = (e) => { if (e.target === bd && (Date.now() - openedAt) > 260) closeQa(); };
bd.querySelector('#v88-qa-close').onclick = closeQa;

bd.querySelector('#v88-qa-dates').onclick = () => {
closeQa();
openHotelDateRangeModal({
startDate: trip.startDate || '',
endDate: trip.endDate || '',
title: `📅 תאריכים — ${trip.name}`,
allowEmpty: !trip.itineraryOnly,
onApply: (ns, ne) => {
const live = app.tripsMap?.[trip.id] || trip;
const nextTripObj = { ...live, startDate: ns, endDate: ne };
app.saveTrip(nextTripObj, 'עדכן/ה תאריכי טיול');
app.renderAll?.();
window.PulseItinerary?.syncTripMeta?.(app.tripsMap?.[trip.id] || nextTripObj);
const s = computeTripRangeSummary(ns, ne);
app.toast?.(`📅 תאריכים עודכנו: ${s.rangeLabel} (${s.badge})`, 'emerald');
}
});
};

bd.querySelector('#v88-qa-settings').onclick = () => {
closeQa();
window.PulseItinerary?.close?.();
app._v88SettingsTripId = trip.id;
app.currentTripId = trip.id;
app.sheet = 'trip-settings';
app.renderSheet();
};

const drvOpen = bd.querySelector('#v88-qa-drive');
if (drvOpen) drvOpen.onclick = () => { closeQa(); window.open(sheetUrl, '_blank', 'noopener,noreferrer'); };
const drvCreate = bd.querySelector('#v88-qa-drive-create');
if (drvCreate) drvCreate.onclick = () => { closeQa(); app.autoCreateTripDriveSheet(trip.id); };

const archBtn = bd.querySelector('#v88-qa-archive');
if (archBtn) archBtn.onclick = () => { closeQa(); app.archiveTripQuick(trip.id); };

bd.querySelector('#v88-qa-delete').onclick = () => {
closeQa();
app.deleteTripQuick(trip.id);
};

document.body.appendChild(bd);
app._v82SyncViewport?.();
};

Proto.openTripFinish = function (tripId = '') {
const trip = this.tripsMap[tripId] || this.selectedTrip;
if (!trip) return;
this.currentTripId = trip.id;
const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
const hasPoolRem = sum.pool.remainingCents > 0;
this.tripFinishDraft = {
tripId: trip.id,
poolAction: hasPoolRem ? getDefaultCloseoutAction(sum) : 'skip',
settleNow: sum.balanceAgorot !== 0,
closeTasks: false,
archiveTrip: trip.status !== 'archived',
sendWa: false
};
this.sheet = 'trip-finish';
this.renderSheet();
this.renderNav();
};
Proto.exportTripCSV = function (tripOrId = '') {
const trip = (tripOrId && typeof tripOrId === 'object')
? tripOrId
: (this.tripsMap[tripOrId] || this.selectedTrip);
if (!trip) return;
const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
const csvEsc = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(?:\.\d+)?$/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
const header = ['תאריך', 'סוג', 'תיאור', 'קטגוריה', 'אמצעי תשלום', 'משלם/ארנק', 'סכום במט״ח', 'מטבע', 'שער נעול', 'סכום בש״ח', 'השפעה על מאזן (₪)'];
const lines = [header.map(csvEsc).join(',')];
for (const e of sum.entries) {
const delta = TravelFinanceEngine.entryDelta(e, sum);
const meta = sum.entryMeta?.get(e.id);
const effAg = meta?.effectiveCostAg ?? e.amountAgorot;
const effRate = meta?.effectiveRate ?? e.rateUsed;
const catLbl = (TRIP_CATEGORIES[e.category] || TRIP_CATEGORIES.other).label;
const typeLbl = e.entryType === 'pool_deposit' ? 'טעינת מזומן' : e.entryType === 'pool_refund' ? 'סגירת עודף' : e.entryType === 'settlement' ? 'העברת התחשבנות' : 'הוצאה';
const methLbl = (e.paymentMethod === 'shared_pool' || e.paymentMethod === 'personal_cash') ? 'מזומן' : e.paymentMethod === 'joint_card' ? 'אשראי משותף' : 'אשראי אישי';
const payerLbl = e.paidBy === 'ronen' ? 'רונן' : e.paidBy === 'adi' ? 'עדי' : 'משותף';
lines.push([
e.date, typeLbl, e.title, catLbl, methLbl, payerLbl,
(e.foreignCents / 100).toFixed(2), e.currency, effRate,
(effAg / 100).toFixed(2), (delta / 100).toFixed(2)
].map(csvEsc).join(','));
}
const csv = '\uFEFF' + lines.join('\r\n');
const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
const url = URL.createObjectURL(blob);
const a = document.createElement('a');
a.href = url;
a.download = `pulse-duo-trip-${trip.name.replace(/[^\w\u0590-\u05FF-]+/g, '_')}-${todayISO(0)}.csv`;
document.body.appendChild(a);
a.click();
setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
this.toast(`יוצא קובץ CSV ל-${trip.name} 📊`, 'emerald');
};
const origSaveVoiceTrip = Proto.saveVoiceTripExpenses;
if (typeof origSaveVoiceTrip === 'function') {
Proto.saveVoiceTripExpenses = function (trip, mode, items = [], fromAI = false) {
const beforeIds = new Set(Object.keys(this.tripExpensesMap || {}));
const res = origSaveVoiceTrip.call(this, trip, mode, items, fromAI);
if (res && trip) {
let added = Object.values(this.tripExpensesMap || {}).filter(x => x && x.tripId === trip.id && !beforeIds.has(x.id));
if (added.length && trip.cashMode === 'shared_pool') {
const preList = this.tripExpensesList.filter(x => x && beforeIds.has(x.id));
const preSum = TravelFinanceEngine.computeTripSummary(trip, preList, this.fxCache);
const jointEmpty = (preSum.pool.owners.joint.remainingCents || 0) <= 0;
const smartPayer = pickSmartCashPayer(preSum, this.user, this.user);
if (jointEmpty && smartPayer !== 'joint') {
let rewrote = false;
for (const x of added) {
if (x.entryType === 'expense' && x.paymentMethod === 'shared_pool' && x.paidBy === 'joint') {
const fixed = normTripExpense({ ...x, paidBy: smartPayer }, this.user);
this.tripExpensesMap[fixed.id] = fixed;
this.cloud?.atomicWrite?.('trip_expenses', fixed.id, fixed);
rewrote = true;
}
}
if (rewrote) {
this.saveLocalImmediate?.();
added = Object.values(this.tripExpensesMap || {}).filter(x => x && x.tripId === trip.id && !beforeIds.has(x.id));
}
}
}
const afterSum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
if (added.length) {
const totalDelta = added.reduce((s, x) => s + TravelFinanceEngine.entryDelta(x, afterSum), 0);
const totalEffAg = added.reduce((s, x) => s + (afterSum.entryMeta?.get(x.id)?.effectiveCostAg ?? x.amountAgorot), 0);
const dInfo = formatDeltaForUser(totalDelta, this.user, true);
const label = added.length === 1 ? added[0].title : `${added.length} הוצאות`;
const lastId = added[added.length - 1].id;
this.toast(
`${fromAI ? '✨ ' : ''}נשמר: ${label} (${formatILS(totalEffAg)}) • ${dInfo.text}`,
totalDelta === 0 ? 'emerald' : (dInfo.btnCls === 'is-debt' ? 'amber' : 'emerald'),
{ label: '✏️ ערוך', onClick: () => { const cur = this.tripExpensesMap[lastId]; if (cur) { this.editingTripExpense = JSON.parse(JSON.stringify(cur)); this.sheet = 'edit-trip-expense'; this.renderSheet(); } } }
);
}
this.renderMainPreservingFocus();
}
return res;
};
}
const syncTeMetaBtn = () => {
const td = app.tripExpenseDraft;
const mb = document.getElementById('te-meta-toggle-btn');
if (!td || !mb) return;
const isOtherDate = Boolean(td.date && td.date !== todayISO(0));
const hasCustomRate = Boolean(String(td.customRateStr || '').trim());
mb.textContent = isOtherDate ? `📅 ${formatDateShortSlash(td.date)}` : '📅';
mb.classList.toggle('is-active', Boolean(td.metaExpanded || isOtherDate || hasCustomRate));
};
app._v82RefreshTeControls = () => {
const td = app.tripExpenseDraft, trip = app.tripsMap[td?.tripId] || app.selectedTrip;
const host = document.getElementById('te-payment-controls');
if (!td || !trip || !host) return;
const sum = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache);
host.innerHTML = buildPaymentControlsHtml('v82-te', trip, td, sum);
const splitHost = document.getElementById('te-split-controls');
if (splitHost) {
const isJointCard = td.payMode !== 'cash' && td.paidBy === 'joint';
const hasCustomDom = Boolean(document.getElementById('v82-te-custom-ronen'));
if (!isJointCard && td.whoFor === 'custom' && hasCustomDom) {
splitHost.querySelectorAll('[data-act="v82-te-whofor"]').forEach(b => b.classList.toggle('is-active', b.dataset.val === 'custom'));
document.getElementById('v82-te-custom-wrap')?.classList.remove('hidden');
} else {
splitHost.innerHTML = buildInlineSplitHtml('v82-te', td);
}
}
app.updateTripExpenseLive?.();
};
app._v82RefreshEteControls = () => {
const ed = app._v82EditDraft, e = app.editingTripExpense;
const trip = app.tripsMap[e?.tripId] || app.selectedTrip;
const host = document.getElementById('ete-payment-controls');
if (!ed || !trip || !host) return;
const sum = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache);
host.innerHTML = buildPaymentControlsHtml('v82-ete', trip, ed, sum)
+ buildInlineSplitHtml('v82-ete', ed);
app._v82SyncEditTripPreview?.(false);
};
app._v82SyncDepositPreview = () => {
const trip = app.selectedTrip;
const prevEl = document.getElementById('td-live-preview');
const btn = document.getElementById('td-submit-btn');
if (!trip || !prevEl) return;
const fx = FxEngine.getRate(app.fxCache, trip.currency);
const ev = evalMathExpr(document.getElementById('td-amount')?.value || '');
const amt = ev.valid ? ev.value : 0;
const manualILS = parseFloat(document.getElementById('td-ils')?.value || '0') || 0;
const sym = getCurrSym(trip.currency);
const dateTag = fx.date ? formatDateShortSlash(fx.date) : formatDateShortSlash(todayISO(0));
if (amt > 0) {
const fc = Math.round(amt * 100);
const ag = manualILS > 0 ? Math.round(manualILS * 100) : Math.round(fc * fx.rate);
const effRate = fc > 0 ? ag / fc : fx.rate;
prevEl.innerHTML = `<strong>${formatForeign(fc, trip.currency)} ≈ ${formatILS(ag)}</strong> • שער נעול ₪${formatRateDisplay(effRate)} (${manualILS > 0 ? 'עלות ידנית' : `יום ${dateTag}`})`;
if (btn) btn.textContent = `💵 טען ${formatForeign(fc, trip.currency)} (${formatILS(ag)})`;
} else {
prevEl.innerHTML = `1 ${sym} = <strong>₪${formatRateDisplay(fx.rate)}</strong> (${fx.isFallback ? 'שער משוער' : `שער ${dateTag}`})`;
if (btn) btn.textContent = '💵 טען מזומן';
}
};
app._v82SyncCreatePoolPreview = () => {
const curr = document.getElementById('tc-currency')?.value || 'EUR';
const fx = FxEngine.getRate(app.fxCache, curr);
const manualRate = parseFloat(document.getElementById('tc-pool-rate')?.value || '0');
const rate = manualRate > 0 ? manualRate : fx.rate;
const r = Math.max(0, parseFloat(document.getElementById('tc-pool-ronen')?.value || '0') || 0);
const a = Math.max(0, parseFloat(document.getElementById('tc-pool-adi')?.value || '0') || 0);
const j = Math.max(0, parseFloat(document.getElementById('tc-pool-joint')?.value || '0') || 0);
const tot = r + a + j;
const rh = document.getElementById('tc-rate-hint');
const live = document.getElementById('tc-pool-ils-live');
if (rh) rh.textContent = `₪${formatRateDisplay(rate)}`;
if (live) live.textContent = tot > 0 ? `${formatForeign(Math.round(tot * 100), curr)} ≈ ${formatILS(Math.round(tot * rate * 100))}` : '₪0';
};
app._v82SyncEditTripPreview = (fromIls = false) => {
const origEl = document.getElementById('ete-orig');
const rateEl = document.getElementById('ete-rate');
const currEl = document.getElementById('ete-curr');
const ilsEl = document.getElementById('ete-ils-total');
const box = document.getElementById('ete-live-preview');
if (!origEl || !rateEl || !box) return;
const ev = evalMathExpr(origEl.value || '');
const orig = ev.valid ? ev.value : 0;
const curr = currEl?.value || 'EUR';
let rate = curr === 'ILS' ? 1 : (parseFloat(rateEl.value || '0') || 0);
if (fromIls && ilsEl && orig > 0 && curr !== 'ILS') {
const ilsVal = parseFloat(ilsEl.value || '0') || 0;
if (ilsVal > 0) {
rate = +(ilsVal / orig).toFixed(6);
rateEl.value = String(rate);
}
}
const ag = Math.round(orig * 100 * (rate || 1));
if (!fromIls && ilsEl && orig > 0 && rate > 0) {
ilsEl.value = (ag / 100).toFixed(ag % 100 ? 2 : 0);
}
const ed = app._v82EditDraft;
const e = app.editingTripExpense;
const subBtn = document.getElementById('ete-submit-btn');
let shownAg = ag;
let shownRate = rate;
let rateNote = '';
if (ed && e && e.entryType === 'expense' && subBtn) {
const trip = app.tripsMap[e.tripId] || app.selectedTrip;
const pm = resolvePaymentMethod(trip, ed.payMode, ed.paidBy);
const editDate = document.getElementById('ete-date')?.value || e.date || todayISO(0);
const dailyFxRate = curr === 'ILS' ? 1 : FxEngine.getRate(app.fxCache, curr).rate;
const probeBaseAg = (pm === 'shared_pool' && curr === trip.currency) ? Math.round(orig * 100 * dailyFxRate) : ag;
const probeRate = (pm === 'shared_pool' && curr === trip.currency) ? dailyFxRate : rate;
const customRAg = Math.round((parseFloat(ed.customRonenStr) || 0) * 100);
const enc0 = encodeSplitForStorage(ed.whoFor || 'both', ed.paidBy, probeBaseAg, customRAg);
const makeCand = (encSplit) => normTripExpense({
...e,
date: editDate,
currency: curr,
foreignCents: Math.round(orig * 100),
rateUsed: probeRate,
amountAgorot: probeBaseAg,
paymentMethod: pm,
paidBy: ed.paidBy,
splitType: encSplit.splitType,
ronenShareAgorot: encSplit.ronenShareAgorot,
adiShareAgorot: encSplit.adiShareAgorot
}, app.user);
let preview = TravelFinanceEngine.previewNextEntryDelta(trip, app.tripExpensesList, makeCand(enc0), app.fxCache);
if (pm === 'shared_pool' && orig > 0 && preview.effectiveCostAg > 0) {
shownAg = preview.effectiveCostAg;
shownRate = preview.meta?.effectiveRate || rate;
rateNote = (preview.meta?.overCents || 0) > 0 ? ' (טעינה+יומי)' : ' (שער טעינה)';
}
app._v82EteEffAg = shownAg;
if (ed.whoFor === 'custom' && shownAg > 0) {
const shownILS = shownAg / 100;
const activeId = document.activeElement?.id;
if (activeId !== 'v82-ete-custom-ronen' && activeId !== 'v82-ete-custom-adi') {
let rVal = parseFloat(ed.customRonenStr);
if (!Number.isFinite(rVal) || rVal < 0) rVal = +(shownILS / 2).toFixed(2);
if (rVal > shownILS) rVal = +shownILS.toFixed(2);
ed.customRonenStr = String(rVal);
ed.customAdiStr = String(Math.max(0, +(shownILS - rVal).toFixed(2)));
const rIn = document.getElementById('v82-ete-custom-ronen');
const aIn = document.getElementById('v82-ete-custom-adi');
if (rIn && rIn.value !== ed.customRonenStr) rIn.value = ed.customRonenStr;
if (aIn && aIn.value !== ed.customAdiStr) aIn.value = ed.customAdiStr;
}
const finalRAg = Math.min(shownAg, Math.max(0, Math.round((parseFloat(ed.customRonenStr) || 0) * 100)));
if (shownAg !== probeBaseAg) {
const scaledR = probeBaseAg > 0 ? Math.round((finalRAg * probeBaseAg) / shownAg) : finalRAg;
const encExact = { splitType: 'custom', ronenShareAgorot: Math.min(probeBaseAg, Math.max(0, scaledR)), adiShareAgorot: Math.max(0, probeBaseAg - Math.min(probeBaseAg, Math.max(0, scaledR))) };
preview = TravelFinanceEngine.previewNextEntryDelta(trip, app.tripExpensesList, makeCand(encExact), app.fxCache);
}
const sumHint = document.getElementById('v82-ete-custom-sum-hint');
if (sumHint) {
sumHint.textContent = `רונן ${formatILS(finalRAg)} + עדי ${formatILS(shownAg - finalRAg)} = ${formatILS(shownAg)}`;
}
}
const dInfo = formatDeltaForUser(preview.delta, app.user, true);
subBtn.classList.remove('is-credit', 'is-debt', 'is-neutral');
subBtn.classList.add(pm === 'joint_card' || preview.delta === 0 ? 'is-neutral' : dInfo.btnCls);
subBtn.textContent = preview.delta !== 0 ? `💾 שמור • ${dInfo.text}` : '💾 שמור שינויים';
}
box.innerHTML = orig > 0
? `<span>שווי: <strong>${formatILS(shownAg)}</strong></span><span>${formatForeign(Math.round(orig * 100), curr)} × ₪${formatRateDisplay(shownRate)}${rateNote}</span>`
: `<span>הזן סכום תקין</span>`;
};
app._v82SyncReconcilePreview = () => {
const trip = app.selectedTrip;
const box = document.getElementById('tr-diff-preview');
const inp = document.getElementById('tr-actual');
if (!trip || !box || !inp) return;
const sum = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache);
const wk = app._v82ReconcileOwner || app.user;
const ow = sum.pool.owners[wk];
const recCents = ow?.remainingCents || 0;
const parsed = parseNonNegativeAmount(inp.value || '');
if (parsed.empty) {
box.textContent = 'הזן את הסכום שנספר בפועל כדי לראות את ההפרש';
return;
}
if (!parsed.valid) {
box.textContent = '⚠️ הזן סכום תקין (0 ומעלה)';
return;
}
const ev = parsed;
const actCents = Math.round(ev.value * 100);
const diffCents = recCents - actCents;
const rate = ow?.weightedRate || sum.pool.weightedRate || FxEngine.getRate(app.fxCache, trip.currency).rate;
const diffAg = Math.round(Math.abs(diffCents) * rate);
if (diffCents === 0) {
box.innerHTML = `<strong style="color:var(--emerald)">✨ בול על השקל! אין הפרש בארנק</strong>`;
} else if (diffCents > 0) {
const cand = normTripExpense({
tripId: trip.id, entryType: 'expense', currency: trip.currency,
foreignCents: diffCents, rateUsed: rate, amountAgorot: diffAg,
paymentMethod: 'shared_pool', paidBy: wk, splitType: 'equal', date: todayISO(0)
}, app.user);
const prev = TravelFinanceEngine.previewNextEntryDelta(trip, app.tripExpensesList, cand, app.fxCache);
const dInfo = formatDeltaForUser(prev.delta, app.user, true);
box.innerHTML = `<span>חסר <strong>${formatForeign(diffCents, trip.currency)}</strong> (הוצאות קטנות במזומן)</span><span class="mono">${esc(dInfo.text)}</span>`;
} else {
box.innerHTML = `<span>עודף של <strong>+${formatForeign(Math.abs(diffCents), trip.currency)}</strong> — יתווסף לארנק ${getOwnerShortLabel(wk, app.user)}</span><span class="mono" style="color:var(--emerald)">₪0 חוב</span>`;
}
};
const origRefreshFx = Proto.refreshFxRates;
if (typeof origRefreshFx === 'function') {
Proto.refreshFxRates = async function (...args) {
const out = await origRefreshFx.apply(this, args);
if (this.sheet === 'trip-deposit') this._v82SyncDepositPreview?.();
else if (this.sheet === 'trip-create') this._v82SyncCreatePoolPreview?.();
else if (this.sheet === 'trip-expense') this.updateTripExpenseLive?.();
return out;
};
}
document.addEventListener('input', (e) => {
const id = e.target?.id;
if (id === 'te-amount' && app.tripExpenseDraft) {
app.tripExpenseDraft.amountStr = e.target.value;
app.updateTripExpenseLive?.();
} else if (id === 'te-title' && app.tripExpenseDraft) {
const td = app.tripExpenseDraft;
td.title = e.target.value;
td.suggestDismissed = false;
const trimmed = e.target.value.trim();
const hasTxt = Boolean(trimmed);
document.getElementById('te-title-clear')?.classList.toggle('hidden', !hasTxt);
if (td.itineraryItemId && trimmed.toLowerCase() !== String(td.itineraryStopTitle || '').trim().toLowerCase()) {
td.itineraryItemId = '';
td.itineraryStopTitle = '';
td.itineraryStopNote = '';
syncTeLinkBar();
}
if (!hasTxt) {
td.catManual = false;
td.category = 'food';
syncTeCatBadge();
document.querySelectorAll('#te-cat-drawer .v82-cat-btn').forEach(b => b.classList.toggle('is-active', b.dataset.val === 'food'));
} else if (!td.catManual) {
const guessed = inferTripCategory(trimmed, td.category || 'food', { expensesList: app.tripExpensesList, optionA: true });
if (guessed && guessed !== td.category) {
td.category = guessed;
syncTeCatBadge();
document.querySelectorAll('#te-cat-drawer .v82-cat-btn').forEach(b => b.classList.toggle('is-active', b.dataset.val === td.category));
}
}
refreshTeSuggestStrip();
} else if (id === 'te-custom-rate' && app.tripExpenseDraft) {
app.tripExpenseDraft.customRateStr = e.target.value;
syncTeMetaBtn();
app.updateTripExpenseLive?.();
} else if (id === 'v82-te-custom-ronen' && app.tripExpenseDraft) {
const td = app.tripExpenseDraft;
const trip = app.tripsMap[td.tripId] || app.selectedTrip;
const sum = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache);
const ev = evalMathExpr(td.amountStr);
const rInfo = getExpenseDraftRate(trip, td, sum);
const fallbackILS = ev.valid ? Math.round(ev.value * 100 * rInfo.rate) / 100 : 0;
const totalILS = app._v82TeEffAg > 0 ? (app._v82TeEffAg / 100) : fallbackILS;
td.customRonenStr = e.target.value;
const r = Math.min(totalILS, Math.max(0, parseFloat(e.target.value) || 0));
td.customAdiStr = String(Math.max(0, +(totalILS - r).toFixed(2)));
const aIn = document.getElementById('v82-te-custom-adi');
if (aIn) aIn.value = td.customAdiStr;
app.updateTripExpenseLive?.();
} else if (id === 'v82-te-custom-adi' && app.tripExpenseDraft) {
const td = app.tripExpenseDraft;
const trip = app.tripsMap[td.tripId] || app.selectedTrip;
const sum = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache);
const ev = evalMathExpr(td.amountStr);
const rInfo = getExpenseDraftRate(trip, td, sum);
const fallbackILS = ev.valid ? Math.round(ev.value * 100 * rInfo.rate) / 100 : 0;
const totalILS = app._v82TeEffAg > 0 ? (app._v82TeEffAg / 100) : fallbackILS;
td.customAdiStr = e.target.value;
const a = Math.min(totalILS, Math.max(0, parseFloat(e.target.value) || 0));
td.customRonenStr = String(Math.max(0, +(totalILS - a).toFixed(2)));
const rIn = document.getElementById('v82-te-custom-ronen');
if (rIn) rIn.value = td.customRonenStr;
app.updateTripExpenseLive?.();
} else if (id === 'v82-ete-custom-ronen' && app._v82EditDraft) {
const orig = evalMathExpr(document.getElementById('ete-orig')?.value || '');
const rate = parseFloat(document.getElementById('ete-rate')?.value || '1') || 1;
const fallbackILS = orig.valid ? Math.round(orig.value * 100 * rate) / 100 : 0;
const totILS = app._v82EteEffAg > 0 ? (app._v82EteEffAg / 100) : fallbackILS;
app._v82EditDraft.customRonenStr = e.target.value;
const r = Math.min(totILS, Math.max(0, parseFloat(e.target.value) || 0));
app._v82EditDraft.customAdiStr = String(Math.max(0, +(totILS - r).toFixed(2)));
const aIn = document.getElementById('v82-ete-custom-adi');
if (aIn) aIn.value = app._v82EditDraft.customAdiStr;
app._v82SyncEditTripPreview?.(false);
} else if (id === 'v82-ete-custom-adi' && app._v82EditDraft) {
const orig = evalMathExpr(document.getElementById('ete-orig')?.value || '');
const rate = parseFloat(document.getElementById('ete-rate')?.value || '1') || 1;
const fallbackILS = orig.valid ? Math.round(orig.value * 100 * rate) / 100 : 0;
const totILS = app._v82EteEffAg > 0 ? (app._v82EteEffAg / 100) : fallbackILS;
app._v82EditDraft.customAdiStr = e.target.value;
const a = Math.min(totILS, Math.max(0, parseFloat(e.target.value) || 0));
app._v82EditDraft.customRonenStr = String(Math.max(0, +(totILS - a).toFixed(2)));
const rIn = document.getElementById('v82-ete-custom-ronen');
if (rIn) rIn.value = app._v82EditDraft.customRonenStr;
app._v82SyncEditTripPreview?.(false);
} else if (id === 'td-amount' || id === 'td-ils') {
app._v82SyncDepositPreview?.();
} else if (id === 'tc-pool-ronen' || id === 'tc-pool-adi' || id === 'tc-pool-joint' || id === 'tc-pool-rate') {
app._v82SyncCreatePoolPreview?.();
} else if (id === 'ete-orig' || id === 'ete-rate') {
app._v82SyncEditTripPreview?.(false);
} else if (id === 'ete-ils-total') {
app._v82SyncEditTripPreview?.(true);
} else if (id === 'tr-actual') {
app._v82SyncReconcilePreview?.();
}
}, true);
document.addEventListener('change', (e) => {
const id = e.target?.id;
if (id === 'te-currency' && app.tripExpenseDraft) {
app.tripExpenseDraft.currency = e.target.value;
app.updateTripExpenseLive?.();
} else if (id === 'te-date' && app.tripExpenseDraft) {
app.tripExpenseDraft.date = e.target.value;
syncTeMetaBtn();
refreshTeSuggestStrip();
app.updateTripExpenseLive?.();
} else if (id === 'vv-img') {
const lbl = document.getElementById('vv-img-lbl');
const fName = e.target?.files?.[0]?.name || '';
if (lbl) lbl.textContent = fName ? `📷 ${fName.slice(0, 18)} ✓` : '📷 צרף צילום מסך';
} else if (id === 'ete-date' && app._v82EditDraft) {
app._v82SyncEditTripPreview?.(false);
} else if (id === 'trip-select-active') {
app._v86DonutCat = '';
app._v86BalFilter = '';
app._v82TravelFilter = 'all';
app._v87LegFilter = 'all';
} else if (id === 'tc-currency') {
setTimeout(() => app._v82SyncCreatePoolPreview?.(), 0);
} else if (id === 'ete-curr') {
if (app._v82EditDraft) app._v82EditDraft.currency = e.target.value;
const rateEl = document.getElementById('ete-rate');
if (rateEl) {
rateEl.value = e.target.value === 'ILS' ? '1' : String(FxEngine.getRate(app.fxCache, e.target.value).rate);
}
setTimeout(() => app._v82SyncEditTripPreview?.(false), 0);
}
}, true);
const KBD_LOCK_SELECTOR = [
'[data-act="v82-te-paymode"]',
'[data-act="v82-te-payer"]',
'[data-act="v82-te-whofor"]:not([data-val="custom"])',
'[data-act="v82-te-suggest"]',
'[data-act="v82-te-unlink-stop"]',
'[data-act="v82-te-clear-title"]',
'[data-act="v82-te-toggle-cat"]',
'[data-act="te-cat"]',
'[data-act="v82-te-toggle-calc"]',
'[data-act="v82-te-toggle-meta"]',
'[data-act="te-tip"]',
'[data-act="v87-us-taxtip"]',
'[data-act="v87-us-clothing"]',
'button.calc-btn'
].join(', ');
const TE_HOLDABLE_INPUTS = new Set(['te-amount', 'te-title', 'v82-te-custom-ronen', 'v82-te-custom-adi']);
let kbdHoldInputId = '';
let kbdHoldVerifyTimer = null;
let isRestoringKbdFocus = false;
let suggestBlurTimer = null;
let touchingSuggestStrip = false;
const cancelSuggestBlur = () => {
if (suggestBlurTimer) { clearTimeout(suggestBlurTimer); suggestBlurTimer = null; }
};
const armKbdHold = (inputId) => {
kbdHoldInputId = inputId;
app._v82KbdHoldUntil = Date.now() + 360;
if (kbdHoldVerifyTimer) clearTimeout(kbdHoldVerifyTimer);
kbdHoldVerifyTimer = setTimeout(() => {
kbdHoldVerifyTimer = null;
app._v82SyncViewport?.();
}, 395);
};
const restoreTeKbdFocusIfHeld = (overrideInputId = '') => {
const targetId = overrideInputId || kbdHoldInputId;
if (!targetId || app.sheet !== 'trip-expense') return;
const el = document.getElementById(targetId);
if (!el || el.offsetParent === null) return;
if (document.activeElement !== el) {
isRestoringKbdFocus = true;
try { el.focus({ preventScroll: true }); } catch { try { el.focus(); } catch {} }
isRestoringKbdFocus = false;
}
};
document.addEventListener('touchstart', (e) => {
const target = e.target;
if (target?.closest?.('#te-suggest-strip, [data-act="v82-te-clear-title"]')) {
touchingSuggestStrip = true;
cancelSuggestBlur();
} else {
touchingSuggestStrip = false;
}
if (app.sheet === 'trip-expense') {
if (target?.closest?.(KBD_LOCK_SELECTOR)) {
const ae = document.activeElement;
if (ae && TE_HOLDABLE_INPUTS.has(ae.id)) {
armKbdHold(ae.id);
if (ae.id === 'te-title') cancelSuggestBlur();
}
} else if (!target?.closest?.('input, textarea, label, #te-suggest-strip')) {
kbdHoldInputId = '';
app._v82KbdHoldUntil = 0;
}
}
}, { capture: true, passive: true });
document.addEventListener('touchend', () => {
if (touchingSuggestStrip) {
setTimeout(() => { touchingSuggestStrip = false; }, 260);
}
}, { capture: true, passive: true });
document.addEventListener('focusin', (e) => {
const id = e.target?.id;
if (app.sheet === 'trip-expense' && TE_HOLDABLE_INPUTS.has(id)) {
kbdHoldInputId = id;
}
if (id === 'te-title' && app.tripExpenseDraft) {
cancelSuggestBlur();
app.tripExpenseDraft.titleFocused = true;
if (!isRestoringKbdFocus) {
if (app.tripExpenseDraft.catExpanded) {
app.tripExpenseDraft.catExpanded = false;
document.getElementById('te-cat-drawer')?.classList.add('hidden');
syncTeCatBadge();
}
app.tripExpenseDraft.suggestDismissed = false;
refreshTeSuggestStrip();
}
} else if (app.sheet === 'trip-expense' && app.tripExpenseDraft && e.target?.closest?.('#sheet-root') && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '')) {
cancelSuggestBlur();
app.tripExpenseDraft.titleFocused = false;
if (id === 'te-amount' && !String(app.tripExpenseDraft.title || '').trim() && !app.tripExpenseDraft.itineraryItemId) {
refreshTeSuggestStrip();
} else {
document.getElementById('te-suggest-strip')?.classList.add('hidden');
}
}
}, true);
document.addEventListener('focusout', (e) => {
if (e.target?.id === 'te-title' && app.tripExpenseDraft) {
cancelSuggestBlur();
suggestBlurTimer = setTimeout(() => {
if (touchingSuggestStrip) return;
if (app._v82KbdHoldUntil && Date.now() < app._v82KbdHoldUntil) return;
if (document.activeElement?.id === 'te-title') return;
if (app.tripExpenseDraft) app.tripExpenseDraft.titleFocused = false;
refreshTeSuggestStrip();
}, 220);
}
}, true);
document.addEventListener('mousedown', (e) => {
if (app.sheet === 'trip-expense' && e.target?.closest?.(KBD_LOCK_SELECTOR)) {
const ae = document.activeElement;
if (ae && TE_HOLDABLE_INPUTS.has(ae.id)) {
armKbdHold(ae.id);
e.preventDefault();
if (ae.id === 'te-title') cancelSuggestBlur();
}
}
}, true);
document.addEventListener('keydown', (e) => {
if (e.key === 'Enter' && e.target?.id === 'v84-cl-new-title' && app.tripChecklistDraft) {
e.preventDefault();
e.stopImmediatePropagation();
document.querySelector('[data-act="v84-cl-add-custom"]')?.click();
}
}, true);
document.addEventListener('click', (e) => {
const btn = e.target?.closest?.('[data-act]');
if (!btn) return;
const act = btn.dataset.act;
if (act === 'v82-te-paymode' && app.tripExpenseDraft) {
e.preventDefault(); e.stopImmediatePropagation();
const td = app.tripExpenseDraft;
const trip = app.tripsMap[td.tripId] || app.selectedTrip;
const nextMode = btn.dataset.val === 'cash' ? 'cash' : 'credit';
td.payMode = nextMode;
if (nextMode === 'cash') {
const sum = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache);
td.paidBy = pickSmartCashPayer(sum, td.paidBy, app.user);
if (trip.cashMode === 'shared_pool' && td.currency !== trip.currency) {
td.currency = trip.currency;
const currSel = document.getElementById('te-currency');
if (currSel) currSel.value = trip.currency;
}
} else if (td.paidBy === 'joint' && trip.cashMode !== 'shared_pool') {
td.paidBy = app.user;
}
td.paymentMethod = resolvePaymentMethod(trip, td.payMode, td.paidBy);
app._v82RefreshTeControls();
restoreTeKbdFocusIfHeld();
return;
}
if (act === 'v82-te-payer' && app.tripExpenseDraft) {
e.preventDefault(); e.stopImmediatePropagation();
const td = app.tripExpenseDraft;
const trip = app.tripsMap[td.tripId] || app.selectedTrip;
td.paidBy = btn.dataset.val || app.user;
td.paymentMethod = resolvePaymentMethod(trip, td.payMode, td.paidBy);
app._v82RefreshTeControls();
restoreTeKbdFocusIfHeld();
return;
}
if (act === 'v82-te-toggle-calc' && app.tripExpenseDraft) {
e.preventDefault(); e.stopImmediatePropagation();
const td = app.tripExpenseDraft;
td.calcExpanded = !td.calcExpanded;
if (td.calcExpanded) {
td.metaExpanded = false;
td.catExpanded = false;
document.getElementById('te-meta-drawer')?.classList.add('hidden');
document.getElementById('te-cat-drawer')?.classList.add('hidden');
syncTeMetaBtn();
syncTeCatBadge();
}
document.getElementById('te-smart-row')?.classList.toggle('is-calc-open', td.calcExpanded);
document.getElementById('te-calc-drawer')?.classList.toggle('hidden', !td.calcExpanded);
document.getElementById('te-calc-toggle-btn')?.classList.toggle('is-active', td.calcExpanded);
if (td.calcExpanded) {
document.getElementById('te-suggest-strip')?.classList.add('hidden');
restoreTeKbdFocusIfHeld('te-amount');
} else {
restoreTeKbdFocusIfHeld();
}
app.updateTripExpenseLive?.();
return;
}
if (act === 'v82-te-toggle-meta' && app.tripExpenseDraft) {
e.preventDefault(); e.stopImmediatePropagation();
const td = app.tripExpenseDraft;
td.metaExpanded = !td.metaExpanded;
if (td.metaExpanded) {
td.suggestDismissed = true;
document.getElementById('te-suggest-strip')?.classList.add('hidden');
if (td.calcExpanded) {
td.calcExpanded = false;
document.getElementById('te-smart-row')?.classList.remove('is-calc-open');
document.getElementById('te-calc-drawer')?.classList.add('hidden');
document.getElementById('te-calc-toggle-btn')?.classList.remove('is-active');
}
if (td.catExpanded) {
td.catExpanded = false;
document.getElementById('te-cat-drawer')?.classList.add('hidden');
syncTeCatBadge();
}
}
document.getElementById('te-meta-drawer')?.classList.toggle('hidden', !td.metaExpanded);
syncTeMetaBtn();
restoreTeKbdFocusIfHeld();
return;
}
if (act === 'v82-te-toggle-cat' && app.tripExpenseDraft) {
e.preventDefault(); e.stopImmediatePropagation();
const td = app.tripExpenseDraft;
td.catExpanded = !td.catExpanded;
if (td.catExpanded) {
td.suggestDismissed = true;
document.getElementById('te-suggest-strip')?.classList.add('hidden');
if (td.metaExpanded) {
td.metaExpanded = false;
document.getElementById('te-meta-drawer')?.classList.add('hidden');
syncTeMetaBtn();
}
}
document.getElementById('te-cat-drawer')?.classList.toggle('hidden', !td.catExpanded);
syncTeCatBadge();
restoreTeKbdFocusIfHeld();
return;
}
if (act === 'v82-te-suggest' && app.tripExpenseDraft) {
e.preventDefault(); e.stopImmediatePropagation();
cancelSuggestBlur();
touchingSuggestStrip = false;
const td = app.tripExpenseDraft;
const val = btn.dataset.val || '';
const stopId = btn.dataset.stopId || '';
const stopNote = btn.dataset.stopNote || '';
const sugCat = btn.dataset.cat || inferTripCategory(val, null, { expensesList: app.tripExpensesList });
td.title = val;
td.itineraryItemId = stopId;
td.itineraryStopTitle = stopId ? val : '';
td.itineraryStopNote = stopId ? stopNote : '';
td.suggestDismissed = true;
if (sugCat && !td.catManual) {
td.category = sugCat;
syncTeCatBadge();
document.querySelectorAll('#te-cat-drawer .v82-cat-btn').forEach(b => b.classList.toggle('is-active', b.dataset.val === td.category));
}
const inp = document.getElementById('te-title');
if (inp) inp.value = val;
document.getElementById('te-title-clear')?.classList.toggle('hidden', !val);
document.getElementById('te-suggest-strip')?.classList.add('hidden');
syncTeLinkBar();
const keepTarget = (kbdHoldInputId === 'te-amount' || document.activeElement?.id === 'te-amount') ? 'te-amount' : 'te-title';
restoreTeKbdFocusIfHeld(keepTarget);
return;
}
if (act === 'v82-te-unlink-stop' && app.tripExpenseDraft) {
e.preventDefault(); e.stopImmediatePropagation();
const td = app.tripExpenseDraft;
td.itineraryItemId = '';
td.itineraryStopTitle = '';
td.itineraryStopNote = '';
syncTeLinkBar();
restoreTeKbdFocusIfHeld();
return;
}
if (act === 'v82-te-clear-title' && app.tripExpenseDraft) {
e.preventDefault(); e.stopImmediatePropagation();
cancelSuggestBlur();
const td = app.tripExpenseDraft;
td.title = '';
td.itineraryItemId = '';
td.itineraryStopTitle = '';
td.itineraryStopNote = '';
td.catManual = false;
td.category = 'food';
td.titleFocused = true;
td.suggestDismissed = false;
syncTeCatBadge();
syncTeLinkBar();
document.querySelectorAll('#te-cat-drawer .v82-cat-btn').forEach(b => b.classList.toggle('is-active', b.dataset.val === 'food'));
const inp = document.getElementById('te-title');
if (inp) { inp.value = ''; inp.focus({ preventScroll: true }); }
document.getElementById('te-title-clear')?.classList.add('hidden');
refreshTeSuggestStrip();
return;
}
if (act === 'v82-te-whofor' && app.tripExpenseDraft) {
e.preventDefault(); e.stopImmediatePropagation();
app.tripExpenseDraft.whoFor = btn.dataset.val || 'both';
app._v82RefreshTeControls();
if (app.tripExpenseDraft.whoFor === 'custom') {
kbdHoldInputId = '';
app._v82KbdHoldUntil = 0;
setTimeout(() => document.getElementById('v82-te-custom-ronen')?.focus(), 40);
} else {
restoreTeKbdFocusIfHeld();
}
return;
}
if (act === 'te-cat' && app.tripExpenseDraft) {
e.preventDefault(); e.stopImmediatePropagation();
const td = app.tripExpenseDraft;
td.category = btn.dataset.val || 'food';
td.catManual = true;
td.catExpanded = false;
document.querySelectorAll('#te-cat-drawer .v82-cat-btn').forEach(b => b.classList.toggle('is-active', b.dataset.val === td.category));
document.getElementById('te-cat-drawer')?.classList.add('hidden');
syncTeCatBadge();
app.updateTripExpenseLive?.();
restoreTeKbdFocusIfHeld();
return;
}
if (act === 'te-tip' && app.tripExpenseDraft) {
e.preventDefault(); e.stopImmediatePropagation();
const pct = Number(btn.dataset.pct) || 0;
const ev = evalMathExpr(app.tripExpenseDraft.amountStr);
if (ev.valid && ev.value > 0 && pct > 0) {
const next = +(ev.value * (1 + pct / 100)).toFixed(2);
app.tripExpenseDraft.amountStr = String(next);
const inp = document.getElementById('te-amount');
if (inp) inp.value = String(next);
app.updateTripExpenseLive?.();
}
restoreTeKbdFocusIfHeld('te-amount');
return;
}
if (act === 'v82-ete-paymode' && app._v82EditDraft) {
e.preventDefault(); e.stopImmediatePropagation();
const ed = app._v82EditDraft;
const eObj = app.editingTripExpense;
const trip = app.tripsMap[eObj?.tripId] || app.selectedTrip;
ed.payMode = btn.dataset.val === 'cash' ? 'cash' : 'credit';
if (ed.payMode === 'cash' && trip) {
const sum = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache);
if (ed.paidBy === 'joint' && (sum.pool.owners.joint.remainingCents || 0) <= 0) {
ed.paidBy = pickSmartCashPayer(sum, app.user, app.user);
}
if (trip.cashMode === 'shared_pool' && ed.currency !== trip.currency) {
ed.currency = trip.currency;
const currEl = document.getElementById('ete-curr');
if (currEl) currEl.value = trip.currency;
const rateEl = document.getElementById('ete-rate');
const wk = (ed.paidBy === 'ronen' || ed.paidBy === 'adi') ? ed.paidBy : 'joint';
const wRate = sum.pool.owners[wk]?.weightedRate || sum.pool.weightedRate || FxEngine.getRate(app.fxCache, trip.currency).rate;
if (rateEl && wRate > 0) rateEl.value = String(wRate);
}
}
app._v82RefreshEteControls();
return;
}
if (act === 'v82-ete-payer' && app._v82EditDraft) {
e.preventDefault(); e.stopImmediatePropagation();
app._v82EditDraft.paidBy = btn.dataset.val || app.user;
app._v82RefreshEteControls();
return;
}
if (act === 'v82-ete-whofor' && app._v82EditDraft) {
e.preventDefault(); e.stopImmediatePropagation();
const wf = btn.dataset.val || 'both';
app._v82EditDraft.whoFor = wf;
app._v82RefreshEteControls();
return;
}
if (act === 'v82-rec-owner') {
e.preventDefault(); e.stopImmediatePropagation();
app._v82ReconcileOwner = btn.dataset.val || app.user;
app.renderSheet();
return;
}
if (act === 'v82-travel-filter') {
e.preventDefault(); e.stopImmediatePropagation();
app._v82TravelFilter = btn.dataset.val || 'all';
app.renderMain();
return;
}
if (act === 'v86-exp-tab') {
e.preventDefault(); e.stopImmediatePropagation();
app._v86ExpSubTab = btn.dataset.val === 'donut' ? 'donut' : 'list';
app.renderMain();
return;
}
if (act === 'v86-donut-scope') {
e.preventDefault(); e.stopImmediatePropagation();
app._v86DonutScope = btn.dataset.val === 'ontrip' ? 'ontrip' : 'all';
app.renderMain();
return;
}
if (act === 'v86-donut-cat') {
e.preventDefault(); e.stopImmediatePropagation();
const nextCat = btn.dataset.val || '';
app._v86DonutCat = (nextCat && app._v86DonutCat === nextCat) ? '' : nextCat;
app.renderMain();
if (app._v86DonutCat) {
setTimeout(() => document.getElementById('v86-donut-list')?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' }), 40);
}
return;
}
if (act === 'v86-bal-filter') {
e.preventDefault(); e.stopImmediatePropagation();
const nextFlt = btn.dataset.val || '';
app._v86BalFilter = (nextFlt && app._v86BalFilter === nextFlt) ? '' : nextFlt;
app.renderMain();
if (app._v86BalFilter) {
setTimeout(() => document.getElementById('v86-bal-tx-section')?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' }), 40);
}
return;
}
if (act === 'v86-open-archive-picker') {
e.preventDefault(); e.stopImmediatePropagation();
const archived = (app.tripsList || []).filter(t => t && t.status === 'archived');
if (!archived.length) { app.toast?.('אין טיולים בארכיון עדיין 📦', 'indigo'); return; }
const sel = document.getElementById('trip-select-active');
if (sel && archived.length > 1) {
sel.focus();
app.toast?.(`בחר טיול מהארכיון (${archived.length} טיולים) 📦`, 'indigo');
return;
}
const target = archived[0];
app.currentTripId = target.id;
app.travelView = 'hub';
app.renderAll?.();
app.toast?.(`📦 מציג טיול מהארכיון: ${target.name}`, 'indigo');
return;
}
if (act === 'export-trip-csv') {
e.preventDefault(); e.stopImmediatePropagation();
app.exportTripCSV(btn.dataset.id || app.selectedTrip?.id);
return;
}
if (act === 'peek-edit-trip-exp') {
e.preventDefault(); e.stopImmediatePropagation();
const te = app.tripExpensesMap[btn.dataset.id];
if (!te) return;
app.closePeek({ keepScrollLock: true });
app.editingTripExpense = JSON.parse(JSON.stringify(te));
app._v82EditDraft = null;
app.sheet = 'edit-trip-expense';
app.renderSheet();
return;
}
if (act === 'peek-trip-deposit') {
e.preventDefault(); e.stopImmediatePropagation();
if (btn.dataset.id) app.currentTripId = btn.dataset.id;
app.closePeek({ keepScrollLock: true });
app.sheet = 'trip-deposit';
app.renderSheet();
return;
}
if (act === 'peek-trip-pool-exp') {
e.preventDefault(); e.stopImmediatePropagation();
const tr = app.tripsMap[btn.dataset.id] || app.selectedTrip;
app.closePeek({ keepScrollLock: true });
app.openTripExpenseSheet(tr?.id, { paymentMethod: 'shared_pool', currency: tr?.currency || 'EUR' });
return;
}
if (act === 'v84-cl-add-custom' && app.tripChecklistDraft) {
e.preventDefault(); e.stopImmediatePropagation();
const inp = document.getElementById('v84-cl-new-title');
const title = (inp?.value || '').trim();
if (!title) { app.toast?.('הקלד שם פריט קבוע', 'amber'); return; }
const list = loadCustomTripChecklist();
const newItem = { key: uid('cust'), title, offsetDays: -2, priority: 'medium' };
list.unshift(newItem);
saveCustomTripChecklist(app, list);
app.tripChecklistDraft.selectedKeys.add(newItem.key);
app.renderSheet();
app.toast?.(`נשמר בקבועים לכל הטיולים: ${title} ⭐`, 'emerald');
return;
}
if (act === 'v84-cl-del-custom' && app.tripChecklistDraft) {
e.preventDefault(); e.stopImmediatePropagation();
const k = btn.dataset.key || '';
const next = loadCustomTripChecklist().filter(x => x.key !== k);
saveCustomTripChecklist(app, next);
app.tripChecklistDraft.selectedKeys.delete(k);
app.renderSheet();
return;
}
if (act === 'cl-select-pack' && app.tripChecklistDraft && app.tripChecklistDraft.packId === 'custom_personal') {
e.preventDefault(); e.stopImmediatePropagation();
const trip = app.tripsMap[app.tripChecklistDraft.tripId] || app.selectedTrip;
const existingSet = new Set(app.tasksList.filter(t => t.category === 'trip' && (!t.tripId || t.tripId === trip?.id)).map(t => t.title.trim().toLowerCase()));
for (const it of loadCustomTripChecklist()) {
if (!existingSet.has(it.title.trim().toLowerCase())) app.tripChecklistDraft.selectedKeys.add(it.key);
}
app.renderSheet();
return;
}
if (act === 'cl-clear-pack' && app.tripChecklistDraft && app.tripChecklistDraft.packId === 'custom_personal') {
e.preventDefault(); e.stopImmediatePropagation();
for (const it of loadCustomTripChecklist()) app.tripChecklistDraft.selectedKeys.delete(it.key);
app.renderSheet();
return;
}
const syncCreateDateCardUI = (startIso = '', endIso = '') => {
const sum = computeTripRangeSummary(startIso, endIso);
const sIn = document.getElementById('tc-startDate');
const eIn = document.getElementById('tc-endDate');
const dsIn = document.getElementById('tc-day-start');
const deIn = document.getElementById('tc-day-end');
if (sIn) sIn.value = sum.start;
if (eIn) eIn.value = sum.end;
if (dsIn) dsIn.value = sum.start || todayISO(0);
if (deIn) deIn.value = sum.end || sum.start || todayISO(0);
const card = document.getElementById('tc-date-card');
const txt = document.getElementById('tc-date-card-txt');
const badge = document.getElementById('tc-date-card-badge');
if (card) card.classList.toggle('has-dates', sum.days > 0);
if (txt) txt.textContent = sum.rangeLabel;
if (badge) { badge.textContent = sum.badge; badge.classList.toggle('is-set', sum.days > 0); }
};
if (act === 'tc-trip-mode') {
e.preventDefault(); e.stopImmediatePropagation();
const isDay = btn.dataset.val === 'daytrip';
const hid = document.getElementById('tc-itineraryOnly');
if (hid) hid.value = isDay ? '1' : '0';
document.getElementById('tc-kind-abroad')?.classList.toggle('active-indigo', !isDay);
document.getElementById('tc-kind-daytrip')?.classList.toggle('active-indigo', isDay);
document.getElementById('tc-daytrip-info')?.classList.toggle('hidden', !isDay);
document.getElementById('tc-abroad-section')?.classList.toggle('hidden', isDay);
const headT = document.getElementById('tc-head-title');
if (headT) headT.textContent = isDay ? '🗺️ פתיחת טיול יום בארץ' : '✈️ פתיחת טיול חדש';
const nLbl = document.getElementById('tc-name-lbl');
if (nLbl) nLbl.textContent = isDay ? 'לאן יוצאים? (שם טיול היום)' : 'לאן טסים? (שם הטיול)';
const nInp = document.getElementById('tc-name');
if (nInp) nInp.placeholder = isDay ? 'למשל: "יקבים בגליל", "שבת ברמת הגולן", "זיכרון יעקב"' : 'למשל: "לרנקה", "ניו יורק", "אתונה"';
const subB = document.getElementById('tc-submit-btn');
if (subB) subB.textContent = isDay ? '🗺️ פתח לו״ז טיול יום' : '✈️ פתח טיול';
const curS = document.getElementById('tc-startDate')?.value || '';
const curE = document.getElementById('tc-endDate')?.value || '';
if (isDay && !curS) {
const td = todayISO(0);
syncCreateDateCardUI(td, td);
}
return;
}
if (act === 'v88-tc-pick-dates') {
e.preventDefault(); e.stopImmediatePropagation();
const isDay = document.getElementById('tc-itineraryOnly')?.value === '1';
const curS = document.getElementById('tc-startDate')?.value || (isDay ? todayISO(0) : '');
const curE = document.getElementById('tc-endDate')?.value || curS;
openHotelDateRangeModal({
startDate: curS,
endDate: curE,
title: isDay ? '📅 בחירת תאריך לטיול יום' : '📅 בחירת תאריכי הלוך וחזור',
allowEmpty: !isDay,
onApply: (ns, ne) => syncCreateDateCardUI(ns, ne)
});
return;
}
if (act === 'v88-ts-pick-dates') {
e.preventDefault(); e.stopImmediatePropagation();
const trip = (app._v88SettingsTripId && app.tripsMap?.[app._v88SettingsTripId]) || app.selectedTrip;
if (!trip) return;
openHotelDateRangeModal({
startDate: trip.startDate || '',
endDate: trip.endDate || '',
title: `📅 שינוי תאריכים — ${trip.name}`,
allowEmpty: !trip.itineraryOnly,
onApply: (ns, ne) => {
const live = app.tripsMap?.[trip.id] || trip;
const nextTripObj = { ...live, startDate: ns, endDate: ne };
app.saveTrip(nextTripObj, 'עדכן/ה תאריכי טיול');
app.renderSheet();
app.renderMainPreservingFocus?.();
window.PulseItinerary?.syncTripMeta?.(app.tripsMap?.[trip.id] || nextTripObj);
const sum = computeTripRangeSummary(ns, ne);
app.toast?.(`📅 תאריכים עודכנו: ${sum.rangeLabel} (${sum.badge})`, 'emerald');
}
});
return;
}
if (act === 'v88-open-drive-sheet') {
e.preventDefault(); e.stopImmediatePropagation();
const url = btn.dataset.url || '';
if (/^https:\/\//i.test(url)) window.open(url, '_blank', 'noopener,noreferrer');
return;
}
if (act === 'v88-create-drive-sheet') {
e.preventDefault(); e.stopImmediatePropagation();
const tid = btn.dataset.tid || app.selectedTrip?.id || '';
if (tid) app.autoCreateTripDriveSheet(tid);
return;
}
if (act === 'open-trip-settings') {
const tid = btn.dataset.id || '';
if (tid && app.tripsMap?.[tid]) {
app._v88SettingsTripId = tid;
app.currentTripId = tid;
}
}
if (act === 'close-sheet-bd' && e.target === btn) { e.preventDefault(); e.stopImmediatePropagation(); app.sheet = null; app.renderSheet(); return; }
if (act === 'v87-open-vault') { e.preventDefault(); e.stopImmediatePropagation(); app._v87VaultTripId = btn.dataset.id || app.selectedTrip?.id || ''; app.sheet = 'trip-vault'; app.renderSheet(); return; }
if (act === 'v87-vault-copy') { e.preventDefault(); e.stopImmediatePropagation(); const val = btn.dataset.val || ''; if (app.copyText) app.copyText(val); else navigator.clipboard?.writeText?.(val).then(() => app.toast?.('הועתק ללוח 📋', 'emerald')); return; }
if (act === 'v87-vault-pin') { e.preventDefault(); e.stopImmediatePropagation(); const trip = app.tripsMap[btn.dataset.tid] || app.selectedTrip; const vid = btn.dataset.vid || ''; if (!trip || !trip.vault?.[vid]) return; const nextVault = { ...trip.vault }; const willPin = !nextVault[vid].pinned; for (const k of Object.keys(nextVault)) { if (nextVault[k]) nextVault[k] = { ...nextVault[k], pinned: k === vid ? willPin : false }; } app.saveTrip({ ...trip, vault: nextVault }, ''); app.renderSheet(); app.renderMainPreservingFocus(); app.toast?.(willPin ? '📌 הוצמד לראש הטיול!' : 'בוטלה ההצמדה', 'indigo'); return; }
if (act === 'v87-vault-del') { e.preventDefault(); e.stopImmediatePropagation(); const trip = app.tripsMap[btn.dataset.tid] || app.selectedTrip; const vid = btn.dataset.vid || ''; if (!trip || !trip.vault?.[vid]) return; const deadImgId = trip.vault[vid]?.imageId || ''; const nextVault = { ...trip.vault }; delete nextVault[vid]; app.saveTrip({ ...trip, vault: nextVault }, ''); if (app.cloud?.base) { fetch(`${app.cloud.base}/trips/${encodeURIComponent(trip.id)}/vault/${encodeURIComponent(vid)}.json`, { method: 'DELETE' }).catch(() => {}); if (deadImgId) { const mUrl = `${app.cloud.base}_media/${encodeURIComponent(deadImgId)}.json`; fetch(mUrl, { method: 'DELETE' }).catch(() => {}); if (typeof caches !== 'undefined') caches.open(VAULT_MEDIA_CACHE_NAME).then((c) => c.delete(mUrl)).catch(() => {}); } } app.renderSheet(); app.renderMainPreservingFocus(); return; }
if (act === 'v87-vault-view-img') { e.preventDefault(); e.stopImmediatePropagation(); const imgId = btn.dataset.img || ''; const base = app.cloud?.base; if (!imgId || !base) return; const reqUrl = `${base}_media/${encodeURIComponent(imgId)}.json`; (async () => { let dataUrl = ''; try { if (typeof caches !== 'undefined') { const cache = await caches.open(VAULT_MEDIA_CACHE_NAME); const hit = await cache.match(reqUrl); if (hit) dataUrl = (await hit.json())?.dataUrl || ''; } if (!dataUrl) { const fCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null; const fTmr = fCtrl ? setTimeout(() => fCtrl.abort(), 8000) : null; const res = await fetch(reqUrl, fCtrl ? { signal: fCtrl.signal } : {}).finally(() => { if (fTmr) clearTimeout(fTmr); }); if (res && res.ok) { if (typeof caches !== 'undefined') { const cache = await caches.open(VAULT_MEDIA_CACHE_NAME); await cache.put(reqUrl, res.clone()); } dataUrl = (await res.json())?.dataUrl || ''; } } } catch {} if (!dataUrl || !/^data:image\/(?:jpeg|jpg|png|webp|gif);base64,/i.test(dataUrl)) { app.toast?.('צילום המסך לא זמין כרגע אופליין', 'amber'); return; } document.getElementById('pd-vault-lb')?.remove(); const lb = document.createElement('div'); lb.id = 'pd-vault-lb'; lb.setAttribute('data-v82-flex-stage', '1'); lb.style.cssText = 'position:fixed;inset:0;z-index:990;background:rgba(5,8,18,0.94);display:flex;align-items:center;justify-content:center;padding:max(20px,env(safe-area-inset-top)) 16px max(20px,env(safe-area-inset-bottom));overscroll-behavior:contain;touch-action:none;'; const closeBtn = document.createElement('button'); closeBtn.type = 'button'; closeBtn.setAttribute('aria-label', 'סגור תמונה'); closeBtn.textContent = '✕'; closeBtn.style.cssText = 'position:fixed;top:max(14px,env(safe-area-inset-top));left:14px;width:44px;height:44px;border-radius:50%;border:1px solid rgba(255,255,255,0.28);background:rgba(15,23,42,0.82);color:#fff;font-size:18px;font-weight:900;cursor:pointer;touch-action:manipulation;'; const imgEl = document.createElement('img'); imgEl.src = dataUrl; imgEl.style.cssText = 'max-width:100%;max-height:86dvh;border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,0.6)'; const prevLbOv = document.body.style.overflow; const lbLockedSelf = !document.body.classList.contains('modal-open') && !document.body.classList.contains('pd-it-open'); if (lbLockedSelf) document.body.style.overflow = 'hidden'; const onKey = (ev) => { if (ev.key === 'Escape') closeLb(); }; const closeLb = () => { document.removeEventListener('keydown', onKey, true); if (lbLockedSelf) document.body.style.overflow = prevLbOv; lb.remove(); app._v82RecoverViewport?.(); }; document.addEventListener('keydown', onKey, true); closeBtn.onclick = closeLb; lb.onclick = (ev) => { if (ev.target === lb) closeLb(); }; lb.appendChild(imgEl); lb.appendChild(closeBtn); document.body.appendChild(lb); })(); return; }
if (act === 'v87-us-taxtip' && app.tripExpenseDraft) { e.preventDefault(); e.stopImmediatePropagation(); const td = app.tripExpenseDraft; const trip = app.tripsMap[td.tripId] || app.selectedTrip; const ev = evalMathExpr(td.amountStr); if (ev.valid && ev.value > 0) { const taxPct = getActiveSalesTaxPct(trip, td.date); const tipPct = Number(btn.dataset.tip) || 0; const next = calcUsPreTaxTotal(ev.value, taxPct, tipPct); td.amountStr = String(next); const inp = document.getElementById('te-amount'); if (inp) inp.value = String(next); app.updateTripExpenseLive?.(); app.toast?.(`🇺🇸 Pre-Tax + ${taxPct}% מס${tipPct ? ` + ${tipPct}% טיפ` : ''} = $${next}`, 'indigo'); } restoreTeKbdFocusIfHeld('te-amount'); return; }
if (act === 'v87-us-clothing' && app.tripExpenseDraft) { e.preventDefault(); e.stopImmediatePropagation(); app.toast?.('👕 0% מס ביגוד (NYC מתחת ל-$110)', 'emerald'); restoreTeKbdFocusIfHeld('te-amount'); return; }
if (act === 'v87-leg-filter') { e.preventDefault(); e.stopImmediatePropagation(); app._v87LegFilter = btn.dataset.val || 'all'; app.renderMain(); return; }
if (act === 'v87-del-leg') { e.preventDefault(); e.stopImmediatePropagation(); const trip = app.tripsMap[btn.dataset.tid] || app.selectedTrip; const lid = btn.dataset.lid || ''; if (!trip) return; const nextLegs = (Array.isArray(trip.legs) ? trip.legs : []).filter(l => l && l.id !== lid); app.saveTrip({ ...trip, legs: nextLegs }, ''); app.renderSheet(); app.renderMainPreservingFocus(); return; }
if (act === 'v87-trip-replay') { e.preventDefault(); e.stopImmediatePropagation(); const trip = app.tripsMap[btn.dataset.id] || app.selectedTrip; if (!trip) return; const sum = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache); const itinerary = getTripItineraryStopsSafe(trip.id); app.toast?.('📖 יוצר יומן מסע ל-Google Drive...', 'indigo'); edgePostJson(app, '/sheets/trip-replay', { trip: { id: trip.id, name: trip.name, startDate: trip.startDate || '', endDate: trip.endDate || '', currency: trip.currency }, expenses: sum.expenseOnly, itinerary, summary: { totalIls: Math.round(sum.totalCostAgorot / 100) } }, 13000).then((res) => { if (res?.ok && typeof res.docUrl === 'string' && /^https:\/\//i.test(res.docUrl)) app.toast?.('✅ יומן מסע נוצר ב-Drive!', 'emerald', { label: 'פתח Doc', onClick: () => window.open(res.docUrl, '_blank', 'noopener,noreferrer') }); else { const fb = app.composeTripSummaryText(trip); if (app.copyText) app.copyText(fb); app.toast?.('📋 סיכום המסע הועתק (להפעלת Google Doc הגדר GAS_BRIDGE)', 'amber'); } }); return; }
if (act === 'tc-curr-chip') {
setTimeout(() => app._v82SyncCreatePoolPreview?.(), 0);
}
}, true);
document.addEventListener('submit', (e) => {
const form = e.target;
if (!form) return;
if (form.id === 'v87-vault-add-form') {
e.preventDefault(); e.stopImmediatePropagation();
if (app._v88VaultSubmitting) return;
const trip = app.tripsMap[app._v87VaultTripId] || app.selectedTrip; if (!trip) return;
const title = document.getElementById('vv-title')?.value.trim(); if (!title) return;
app._v88VaultSubmitting = true;
const subBtn = form.querySelector('button[type="submit"]'); if (subBtn) subBtn.disabled = true;
const cat = document.getElementById('vv-cat')?.value || 'code';
const copyValue = document.getElementById('vv-copy')?.value.trim() || '';
const notes = document.getElementById('vv-notes')?.value.trim() || '';
const pinned = Boolean(document.getElementById('vv-pin')?.checked);
const file = document.getElementById('vv-img')?.files?.[0] || null;
const vid = uid('vlt');
(async () => {
let imageId = '';
if (file && app.cloud?.base) {
try {
const dataUrl = await compressVaultImageFile(file);
imageId = `vltimg_${vid}`;
const reqUrl = `${app.cloud.base}_media/${encodeURIComponent(imageId)}.json`;
const bodyStr = JSON.stringify({ dataUrl, updatedAt: new Date().toISOString() });
const vCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
const vTmr = vCtrl ? setTimeout(() => vCtrl.abort(), 9000) : null;
try { await fetch(reqUrl, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: bodyStr, ...(vCtrl ? { signal: vCtrl.signal } : {}) }); } finally { if (vTmr) clearTimeout(vTmr); }
if (typeof caches !== 'undefined') { const cache = await caches.open(VAULT_MEDIA_CACHE_NAME); await cache.put(reqUrl, new Response(bodyStr, { headers: { 'Content-Type': 'application/json' } })); }
} catch {}
}
try {
const nextVault = { ...(trip.vault && typeof trip.vault === 'object' ? trip.vault : {}) };
if (pinned) { for (const k of Object.keys(nextVault)) { if (nextVault[k]) nextVault[k] = { ...nextVault[k], pinned: false }; } }
nextVault[vid] = { id: vid, title, category: cat, copyValue, notes, pinned, imageId, updatedAt: Date.now() };
app.saveTrip({ ...trip, vault: nextVault }, ''); app.renderSheet(); app.renderMainPreservingFocus(); app.toast?.(`🔐 נשמר בכספת האופליין: ${title}`, 'emerald');
} finally { app._v88VaultSubmitting = false; if (subBtn) subBtn.disabled = false; }
})(); return;
}
if (form.id === 'v87-adv-trip-form') {
e.preventDefault(); e.stopImmediatePropagation();
const trip = (app._v88SettingsTripId && app.tripsMap?.[app._v88SettingsTripId]) || app.selectedTrip; if (!trip) return;
const rawTaxStr = String(document.getElementById('v87-set-tax')?.value ?? '').trim();
const parsedTaxVal = rawTaxStr === '' ? '' : (Number.isFinite(parseFloat(rawTaxStr)) ? Math.max(0, parseFloat(rawTaxStr)) : '');
const rawSheetVal = String(document.getElementById('v87-set-sheet')?.value ?? '').trim();
const sheetM = rawSheetVal.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{15,100})/);
const cleanSheetId = sheetM ? sheetM[1] : rawSheetVal;
const cleanSheetUrl = cleanSheetId ? `https://docs.google.com/spreadsheets/d/${cleanSheetId}/edit` : '';
app.saveTrip({ ...trip, morningBriefing: Boolean(document.getElementById('v87-set-brief')?.checked), timezone: document.getElementById('v87-set-tz')?.value || 'Asia/Jerusalem', salesTaxPct: parsedTaxVal, baseCity: document.getElementById('v87-set-city')?.value.trim() || '', sheetId: cleanSheetId, sheetUrl: cleanSheetUrl, autoSyncDrive: Boolean(cleanSheetId || trip.autoSyncDrive), prefs: document.getElementById('v87-set-prefs')?.value.trim() || '' }, '');
if (cleanSheetId) window.PulseItinerary?.onTripSheetLinked?.(trip.id, cleanSheetId, cleanSheetUrl);
app.renderSheet();
app.toast?.('✅ הגדרות מתקדמות נשמרו לטיול!', 'emerald'); return;
}
if (form.id === 'v87-add-leg-form') {
e.preventDefault(); e.stopImmediatePropagation();
const trip = (app._v88SettingsTripId && app.tripsMap?.[app._v88SettingsTripId]) || app.selectedTrip; if (!trip) return;
const name = document.getElementById('vl-name')?.value.trim(); if (!name) return;
const startDate = document.getElementById('vl-start')?.value || '';
const endDate = document.getElementById('vl-end')?.value || startDate;
const salesTaxPct = parseFloat(document.getElementById('vl-tax')?.value || '0') || 0;
const nextLegs = [...(Array.isArray(trip.legs) ? trip.legs : []), { id: uid('leg'), name, startDate, endDate, salesTaxPct, timezone: trip.timezone || 'Asia/Jerusalem', baseCity: name }];
app.saveTrip({ ...trip, legs: nextLegs }, ''); app.renderSheet(); app.renderMainPreservingFocus(); app.toast?.(`🗺️ נוסף מקטע "${name}"`, 'emerald'); return;
}
if (form.id === 'trip-checklist-form' && app.tripChecklistDraft) {
const d = app.tripChecklistDraft, trip = app.tripsMap[d.tripId] || app.selectedTrip;
const customList = loadCustomTripChecklist();
const customSelected = customList.filter(it => d.selectedKeys.has(it.key));
if (trip && customSelected.length) {
const existingSet = new Set(app.tasksList.filter(t => t.category === 'trip' && (!t.tripId || t.tripId === trip.id)).map(t => t.title.trim().toLowerCase()));
const builtInKeys = new Set(TRIP_CHECKLIST_TEMPLATES.flatMap(p => p.items.map(i => i.key)));
const hasBuiltIn = Array.from(d.selectedKeys).some(k => builtInKeys.has(k));
let addedCustom = 0;
for (const it of customSelected) {
if (existingSet.has(it.title.trim().toLowerCase())) continue;
const due = calcTripChecklistDueDate(trip, it.offsetDays);
app.saveTask(normTask({ title: it.title, category: 'trip', tripId: trip.id, priority: it.priority || 'medium', dueDate: due || '', assignee: 'both' }, app.user), '');
addedCustom++;
d.selectedKeys.delete(it.key);
}
if (!hasBuiltIn) {
e.preventDefault(); e.stopImmediatePropagation();
app.sheet = null;
app.tripChecklistDraft = null;
app.renderSheet();
app.renderMainPreservingFocus();
if (addedCustom > 0) app.toast?.(`נוספו ${addedCustom} משימות קבועות ל-${trip.name} ⭐`, 'emerald');
return;
}
}
}
if (form.id === 'trip-expense-form' && app.tripExpenseDraft) {
e.preventDefault(); e.stopImmediatePropagation();
const td = app.tripExpenseDraft;
const trip = app.tripsMap[td.tripId] || app.selectedTrip;
if (!trip) return;
const rawAmtStr = document.getElementById('te-amount')?.value ?? td.amountStr;
const ev = evalMathExpr(rawAmtStr);
const amt = ev.valid ? ev.value : 0;
if (!(amt > 0)) { app.toast(ev.error || 'הזן סכום תקין גדול מ-0', 'rose'); return; }
const sumBefore = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache);
const rInfo = getExpenseDraftRate(trip, td, sumBefore);
const curr = td.currency || trip.currency;
const foreignCents = Math.round(amt * 100);
const pm = resolvePaymentMethod(trip, td.payMode, td.paidBy);
const date = document.getElementById('te-date')?.value || td.date || todayISO(0);
const dailyFxRate = curr === 'ILS' ? 1 : FxEngine.getRate(app.fxCache, curr).rate;
const isCashPoolTripCurr = pm === 'shared_pool' && curr === trip.currency;
const baseRate = isCashPoolTripCurr ? dailyFxRate : rInfo.rate;
let storedRate = baseRate;
let storedAgorot = Math.round(foreignCents * baseRate);
let effectiveForSplit = storedAgorot;
if (isCashPoolTripCurr) {
const probe = normTripExpense({
tripId: trip.id, entryType: 'expense', currency: curr, foreignCents,
rateUsed: dailyFxRate, amountAgorot: storedAgorot, paymentMethod: pm,
paidBy: td.paidBy, splitType: 'equal', date
}, app.user);
const pv = TravelFinanceEngine.previewNextEntryDelta(trip, app.tripExpensesList, probe, app.fxCache);
if (pv.effectiveCostAg > 0) {
effectiveForSplit = pv.effectiveCostAg;
if ((pv.meta?.overCents || 0) === 0) {
storedAgorot = pv.effectiveCostAg;
storedRate = pv.meta?.effectiveRate || rInfo.rate;
}
}
}
const customRAg = Math.round((parseFloat(td.customRonenStr) || 0) * 100);
let enc = encodeSplitForStorage(td.whoFor || 'both', td.paidBy, effectiveForSplit, customRAg);
if (td.whoFor === 'custom' && storedAgorot > 0 && effectiveForSplit > 0 && storedAgorot !== effectiveForSplit) {
const scaledR = Math.min(storedAgorot, Math.max(0, Math.round((enc.ronenShareAgorot * storedAgorot) / effectiveForSplit)));
enc = { splitType: 'custom', ronenShareAgorot: scaledR, adiShareAgorot: Math.max(0, storedAgorot - scaledR) };
}
const titleInput = (document.getElementById('te-title')?.value ?? td.title ?? '').trim();
const finalCatId = td.catManual
? (td.category || 'food')
: (titleInput
  ? (inferTripCategory(titleInput, td.category || 'food', { expensesList: app.tripExpensesList, optionA: true }) || 'other')
  : 'food');
const cat = TRIP_CATEGORIES[finalCatId] || TRIP_CATEGORIES.other;
if (titleInput) recordTripTitleHistory(titleInput, finalCatId);
const exp = normTripExpense({
tripId: trip.id,
entryType: 'expense',
title: titleInput || cat.label,
category: finalCatId,
currency: curr,
foreignCents,
rateUsed: storedRate,
rateDate: todayISO(0),
amountAgorot: storedAgorot,
paymentMethod: pm,
paidBy: td.paidBy,
splitType: pm === 'joint_card' ? 'equal' : enc.splitType,
ronenShareAgorot: enc.ronenShareAgorot,
adiShareAgorot: enc.adiShareAgorot,
date,
notes: td.itineraryStopNote ? String(td.itineraryStopNote).slice(0, 200) : '',
createdBy: app.user
}, app.user);
if (td.itineraryItemId) exp.itineraryItemId = td.itineraryItemId;
if (td.catManual) exp.catManual = true;
if (trip.lastCurrency !== exp.currency) {
app.saveTrip({ ...trip, lastCurrency: exp.currency }, '');
}
app.sheet = null;
app.tripExpenseDraft = null;
app.renderSheet();
app.saveTripExpense(exp, 'הוסיף/ה הוצאת טיול');
const sumAfter = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache);
const delta = TravelFinanceEngine.entryDelta(exp, sumAfter);
const effAg = sumAfter.entryMeta?.get(exp.id)?.effectiveCostAg ?? exp.amountAgorot;
const dInfo = formatDeltaForUser(delta, app.user, true);
FeedbackEngine.play('coin', app.settings.soundEnabled);
app.toast(
`${td.payMode === 'cash' ? '💵' : '✈️'} ${exp.title} (${formatILS(effAg)}) • ${pm === 'joint_card' ? 'אשראי משותף' : dInfo.text}`,
'emerald',
{ label: '↩️ בטל', onClick: () => app.deleteTripExpense(exp.id) }
);
if (finalCatId === 'other' && !td.catManual && titleInput && titleInput.length >= 3) {
edgePostJson(app, '/ai/refine-category', { expenseId: exp.id, title: titleInput, tripName: trip.name }, 4500).then((r) => {
if (r?.ok && r.catRefined && r.category && r.category !== 'other' && TRIP_CATEGORIES[r.category]) {
const live = app.tripExpensesMap?.[exp.id];
if (live && live.category === 'other' && !live.catManual) { live.category = r.category; live.catRefined = true; app.saveLocalImmediate?.(true); app.renderMainPreservingFocus?.(); }
}
}).catch(() => {});
}
return;
}
if (form.id === 'trip-reconcile-form') {
e.preventDefault(); e.stopImmediatePropagation();
const trip = app.selectedTrip;
if (!trip) return;
const ev = parseNonNegativeAmount(document.getElementById('tr-actual')?.value || '');
if (!ev.valid) { app.toast('הזן סכום תקין (0 ומעלה)', 'rose'); return; }
const sum = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache);
const wk = app._v82ReconcileOwner || app.user;
const ow = sum.pool.owners[wk];
const recCents = ow?.remainingCents || 0;
const actCents = Math.round(ev.value * 100);
const diffCents = recCents - actCents;
app.sheet = null;
app._v82ReconcileOwner = null;
app.renderSheet();
if (diffCents === 0) {
app.toast('הארנק מאוזן בול על האגורה! ✨', 'emerald');
return;
}
const rate = ow?.weightedRate || sum.pool.weightedRate || FxEngine.getRate(app.fxCache, trip.currency).rate;
const absCents = Math.abs(diffCents);
const agorot = Math.round(absCents * rate);
if (diffCents > 0) {
app.saveTripExpense(normTripExpense({
tripId: trip.id,
entryType: 'expense',
title: `יישור מזומן (${USERS[wk]?.name || 'משותף'})`,
category: 'other',
currency: trip.currency,
foreignCents: absCents,
rateUsed: rate,
rateDate: todayISO(0),
amountAgorot: agorot,
paymentMethod: 'shared_pool',
paidBy: wk,
splitType: 'equal',
date: todayISO(0),
createdBy: app.user
}, app.user), 'יישר/ה יתרת מזומן');
app.toast(`נוספה הוצאת יישור של ${formatForeign(absCents, trip.currency)} מ-${getOwnerShortLabel(wk, app.user)} ⚖️`, 'emerald');
} else {
app.saveTripExpense(normTripExpense({
tripId: trip.id,
entryType: 'pool_deposit',
title: `השלמת עודף מזומן (${USERS[wk]?.name || 'משותף'})`,
currency: trip.currency,
foreignCents: absCents,
rateUsed: rate,
rateDate: todayISO(0),
amountAgorot: agorot,
paymentMethod: wk === 'joint' ? 'joint_card' : 'personal_cash',
paidBy: wk,
date: todayISO(0),
createdBy: app.user
}, app.user), 'הוסיף/ה עודף מזומן בספירה');
app.toast(`נוספו +${formatForeign(absCents, trip.currency)} לארנק ${getOwnerShortLabel(wk, app.user)} (₪0 חוב) 💵`, 'emerald');
}
FeedbackEngine.play('complete', app.settings.soundEnabled);
return;
}
if (form.id === 'trip-create-form') {
e.preventDefault(); e.stopImmediatePropagation();
const name = document.getElementById('tc-name')?.value.trim();
if (!name) return;
const isItineraryOnly = document.getElementById('tc-itineraryOnly')?.value === '1';
const status = document.getElementById('tc-status-val')?.value || 'active';
const autoSyncDrive = Boolean(document.getElementById('tc-auto-drive')?.checked);
if (isItineraryOnly) {
const dayStart = document.getElementById('tc-startDate')?.value || document.getElementById('tc-day-start')?.value || todayISO(0);
const dayEndRaw = document.getElementById('tc-endDate')?.value || document.getElementById('tc-day-end')?.value || dayStart;
const dayEnd = dayEndRaw >= dayStart ? dayEndRaw : dayStart;
const trip = normTrip({
name,
currency: 'ILS',
lastCurrency: 'ILS',
cashMode: 'personal_cash',
status,
startDate: dayStart,
endDate: dayEnd,
budgetILS: 0,
createdBy: app.user
}, app.user);
trip.itineraryOnly = true;
trip.autoSyncDrive = autoSyncDrive;
app.sheet = null;
if (app.tab === 'travel' && !TravelFinanceEngine.getActiveExpenseTrip(app.tripsList)) {
app.tab = 'hub';
}
app.saveTrip(trip, 'פתח/ה טיול יום');
app.renderAll();
window.PulseItinerary?.refreshTile?.();
FeedbackEngine.play('complete', app.settings.soundEnabled);
app.toast(`🗺️ טיול יום "${trip.name}" נפתח${autoSyncDrive ? ' • מחבר ל-Drive ברקע...' : ''}`, 'emerald');
if (autoSyncDrive) {
app.autoCreateTripDriveSheet(trip, { silent: true }).catch(() => {});
}
setTimeout(() => window.PulseItinerary?.open?.({ trip: app.tripsMap?.[trip.id] || trip }), 80);
return;
}
const currency = document.getElementById('tc-currency')?.value || 'EUR';
const cashMode = document.getElementById('tc-cashMode')?.value || 'shared_pool';
const startDate = document.getElementById('tc-startDate')?.value || '';
const endDateRaw = document.getElementById('tc-endDate')?.value || startDate;
const endDate = (startDate && endDateRaw >= startDate) ? endDateRaw : startDate;
const budgetILS = Number(document.getElementById('tc-budgetILS')?.value) || 0;
const trip = normTrip({ name, currency, lastCurrency: currency, cashMode, status, startDate, endDate, budgetILS, createdBy: app.user }, app.user);
trip.itineraryOnly = false;
trip.autoSyncDrive = autoSyncDrive;
app.sheet = null;
app.tab = 'travel';
app.travelView = 'hub';
app.saveTrip(trip, 'פתח/ה טיול');
if (autoSyncDrive) {
app.autoCreateTripDriveSheet(trip, { silent: true }).catch(() => {});
}
if (cashMode === 'shared_pool') {
const fx = FxEngine.getRate(app.fxCache, currency);
const manualRate = parseFloat(document.getElementById('tc-pool-rate')?.value || '0');
const usedRate = manualRate > 0 ? manualRate : fx.rate;
const depDate = todayISO(0);
const rateDate = manualRate > 0 ? depDate : (fx.date || depDate);
for (const d of [
{ payer: 'ronen', val: parseFloat(document.getElementById('tc-pool-ronen')?.value || '0'), title: 'טעינת מזומן פתיחה (רונן)' },
{ payer: 'adi', val: parseFloat(document.getElementById('tc-pool-adi')?.value || '0'), title: 'טעינת מזומן פתיחה (עדי)' },
{ payer: 'joint', val: parseFloat(document.getElementById('tc-pool-joint')?.value || '0'), title: 'טעינת מזומן פתיחה (משותף)' }
]) {
if (d.val > 0) {
const fc = Math.round(d.val * 100);
app.saveTripExpense(normTripExpense({
tripId: trip.id,
entryType: 'pool_deposit',
title: d.title,
currency,
foreignCents: fc,
rateUsed: usedRate,
rateDate,
amountAgorot: Math.round(fc * usedRate),
paymentMethod: d.payer === 'joint' ? 'joint_card' : 'personal_cash',
paidBy: d.payer,
date: depDate,
createdBy: app.user
}, app.user), '');
}
}
}
app.renderAll();
FeedbackEngine.play('complete', app.settings.soundEnabled);
app.toast(`הטיול "${trip.name}" נפתח! ✈️`, 'emerald', { label: '📋 צ׳ק-ליסט?', onClick: () => app.openTripChecklist(trip.id) });
return;
}
if (form.id === 'trip-deposit-form') {
e.preventDefault(); e.stopImmediatePropagation();
const trip = app.selectedTrip;
if (!trip) return;
const ev = evalMathExpr(document.getElementById('td-amount')?.value || '');
const amt = ev.valid ? ev.value : 0;
if (!(amt > 0)) { app.toast(ev.error || 'הזן סכום מזומן תקין גדול מ-0', 'rose'); return; }
const payer = document.getElementById('td-payer')?.value || app.user;
const manualILS = parseFloat(document.getElementById('td-ils')?.value || '0') || 0;
const date = document.getElementById('td-date')?.value || todayISO(0);
const fx = FxEngine.getRate(app.fxCache, trip.currency);
const fc = Math.round(amt * 100);
const agorot = manualILS > 0 ? Math.round(manualILS * 100) : Math.round(fc * fx.rate);
const rateUsed = fc > 0 ? (agorot / fc) : fx.rate;
const rateDate = manualILS > 0 ? date : (fx.date || date);
app.sheet = null;
app.renderSheet();
app.saveTripExpense(normTripExpense({
tripId: trip.id,
entryType: 'pool_deposit',
title: `טעינת מזומן (${payer === 'joint' ? 'משותף' : USERS[payer].name})`,
currency: trip.currency,
foreignCents: fc,
rateUsed,
rateDate,
amountAgorot: agorot,
paymentMethod: payer === 'joint' ? 'joint_card' : 'personal_cash',
paidBy: payer,
date,
createdBy: app.user
}, app.user), 'טען/ה מזומן לטיול');
FeedbackEngine.play('coin', app.settings.soundEnabled);
app.toast(`נטענו ${formatForeign(fc, trip.currency)} לארנק ${getOwnerShortLabel(payer, app.user)} (שער ₪${formatRateDisplay(rateUsed)} • ללא חוב) 💵`, 'emerald');
return;
}
if (form.id === 'trip-closeout-form') {
e.preventDefault(); e.stopImmediatePropagation();
const trip = app.selectedTrip;
if (!trip) return;
const keeper = document.getElementById('tco-keeper')?.value || 'owners';
const sum = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache);
const rem = Math.max(0, sum.pool.remainingCents);
app.sheet = null;
app.renderSheet();
if (rem <= 0) return;
const rate = sum.pool.weightedRate || FxEngine.getRate(app.fxCache, trip.currency).rate;
const remAg = sum.pool.remainingAgorot > 0 ? sum.pool.remainingAgorot : Math.round(rem * rate);
const isOwners = keeper === 'owners';
app.saveTripExpense(normTripExpense({
tripId: trip.id,
entryType: 'pool_refund',
title: isOwners
? 'סגירת עודף מזומן (כל אחד נשאר עם שלו)'
: keeper === 'joint'
? 'סגירת עודף מזומן (חולק 50/50)'
: `סגירת עודף מזומן (נשמר אצל ${USERS[keeper].name})`,
currency: trip.currency,
foreignCents: rem,
rateUsed: rate,
rateDate: todayISO(0),
amountAgorot: remAg,
paymentMethod: 'shared_pool',
paidBy: isOwners ? 'joint' : keeper,
splitType: isOwners ? 'for_self' : 'equal',
notes: isOwners ? 'pool_closeout:owners' : '',
date: todayISO(0),
createdBy: app.user
}, app.user), 'סגר/ה עודף מזומן');
FeedbackEngine.play('complete', app.settings.soundEnabled);
app.toast('יתרת המזומן נסגרה והמאזן התעדכן! 🏁', 'emerald');
return;
}
if (form.id === 'trip-finish-form' && app.tripFinishDraft) {
e.preventDefault(); e.stopImmediatePropagation();
const tf = app.tripFinishDraft, trip = app.tripsMap[tf.tripId] || app.selectedTrip;
if (!trip) return;
let sum = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache), didChange = false;
if (sum.pool.remainingCents > 0 && tf.poolAction !== 'skip') {
const rem = Math.max(0, sum.pool.remainingCents);
const rate = sum.pool.weightedRate || FxEngine.getRate(app.fxCache, trip.currency).rate;
const remAg = sum.pool.remainingAgorot > 0 ? sum.pool.remainingAgorot : Math.round(rem * rate);
const keeper = ['owners', 'ronen', 'adi', 'joint'].includes(tf.poolAction) ? tf.poolAction : 'owners';
const isOwners = keeper === 'owners';
app.saveTripExpense(normTripExpense({
tripId: trip.id,
entryType: 'pool_refund',
title: isOwners
? 'סגירת עודף מזומן (כל אחד נשאר עם שלו)'
: keeper === 'joint'
? 'סגירת עודף מזומן (חולק 50/50)'
: `סגירת עודף מזומן (נשמר אצל ${USERS[keeper].name})`,
currency: trip.currency,
foreignCents: rem,
rateUsed: rate,
rateDate: todayISO(0),
amountAgorot: remAg,
paymentMethod: 'shared_pool',
paidBy: isOwners ? 'joint' : keeper,
splitType: isOwners ? 'for_self' : 'equal',
notes: isOwners ? 'pool_closeout:owners' : '',
date: todayISO(0),
createdBy: app.user
}, app.user), 'סגר/ה עודף מזומן בסיום טיול');
didChange = true;
sum = TravelFinanceEngine.computeTripSummary(trip, app.tripExpensesList, app.fxCache);
}
if (tf.settleNow && sum.balanceAgorot !== 0) {
const paidBy = sum.balanceAgorot > 0 ? 'adi' : 'ronen', absAg = Math.abs(sum.balanceAgorot);
app.saveTripExpense(normTripExpense({
tripId: trip.id,
entryType: 'settlement',
title: `העברת סגירת טיול (${USERS[paidBy].name} ← ${paidBy === 'adi' ? 'רונן' : 'עדי'})`,
currency: 'ILS',
foreignCents: absAg,
rateUsed: 1,
amountAgorot: absAg,
paymentMethod: 'personal_card',
paidBy,
splitType: 'settlement',
date: todayISO(0),
createdBy: app.user
}, app.user), 'סגר/ה חשבון טיול');
didChange = true;
}
if (tf.closeTasks) {
const nowIso = new Date().toISOString();
const openTripTasks = app.tasksList.filter(t => t.category === 'trip' && !t.done && (!t.tripId || t.tripId === trip.id));
for (const t of openTripTasks) {
const doneT = normTask({ ...t, done: true, completedAt: nowIso, completedBy: app.user, updatedAt: nowIso }, app.user);
app.tasksMap[doneT.id] = doneT;
app.cloud.atomicWrite('tasks', doneT.id, doneT);
}
if (openTripTasks.length) didChange = true;
}
let finalTrip = app.tripsMap[trip.id] || trip;
if (tf.archiveTrip && finalTrip.status !== 'archived') {
app.saveTrip({ ...finalTrip, status: 'archived' }, 'סיים/ה וארכב/ה טיול');
app.hubTiles.travel = false;
app.tab = app.startTab === 'travel' ? 'hub' : app.startTab;
app.travelView = 'hub';
finalTrip = app.tripsMap[trip.id] || { ...finalTrip, status: 'archived' };
didChange = true;
}
const shouldSendWa = Boolean(tf.sendWa);
app.sheet = null;
app.tripFinishDraft = null;
app.saveLocalImmediate();
app.renderAll();
if (didChange) {
FeedbackEngine.play('complete', app.settings.soundEnabled);
FeedbackEngine.confetti();
app.toast(`הטיול "${finalTrip.name}" סוכם ונסגר בהצלחה! 🏁✈️`, 'emerald');
}
if (shouldSendWa) window.open(`https://wa.me/?text=${encodeURIComponent(app.composeTripSummaryText(finalTrip))}`, '_blank');
return;
}
if (form.id === 'edit-trip-expense-form' && app.editingTripExpense) {
e.preventDefault(); e.stopImmediatePropagation();
const prev = app.editingTripExpense;
const trip = app.tripsMap[prev.tripId] || app.selectedTrip;
const ev = evalMathExpr(document.getElementById('ete-orig')?.value || '');
const orig = ev.valid ? ev.value : 0;
if (!(orig > 0)) { app.toast(ev.error || 'הזן סכום תקין גדול מ-0', 'rose'); return; }
const curr = document.getElementById('ete-curr')?.value || prev.currency;
const rate = curr === 'ILS' ? 1 : (parseFloat(document.getElementById('ete-rate')?.value || '0') || prev.rateUsed);
const fc = Math.round(orig * 100);
const agorot = Math.round(fc * rate);
let updated;
if (prev.entryType === 'expense' && app._v82EditDraft) {
const ed = app._v82EditDraft;
const pm = resolvePaymentMethod(trip, ed.payMode, ed.paidBy);
const editDate = document.getElementById('ete-date')?.value || prev.date;
const dailyFxRate = curr === 'ILS' ? 1 : FxEngine.getRate(app.fxCache, curr).rate;
let storedRate = rate;
let storedAg = agorot;
let effectiveForSplit = agorot;
if (pm === 'shared_pool' && trip && curr === trip.currency) {
const baseAg = Math.round(fc * dailyFxRate);
const probe = normTripExpense({
...prev,
date: editDate,
currency: curr,
foreignCents: fc,
rateUsed: dailyFxRate,
amountAgorot: baseAg,
paymentMethod: pm,
paidBy: ed.paidBy
}, app.user);
const pv = TravelFinanceEngine.previewNextEntryDelta(trip, app.tripExpensesList, probe, app.fxCache);
if (pv.effectiveCostAg > 0) {
effectiveForSplit = pv.effectiveCostAg;
if ((pv.meta?.overCents || 0) === 0) {
storedAg = pv.effectiveCostAg;
storedRate = pv.meta?.effectiveRate || rate;
} else {
storedAg = baseAg;
storedRate = dailyFxRate;
}
}
}
const customRAg = Math.round((parseFloat(ed.customRonenStr) || 0) * 100);
let enc = encodeSplitForStorage(ed.whoFor || 'both', ed.paidBy, effectiveForSplit, customRAg);
if (ed.whoFor === 'custom' && storedAg > 0 && effectiveForSplit > 0 && storedAg !== effectiveForSplit) {
const scaledR = Math.min(storedAg, Math.max(0, Math.round((enc.ronenShareAgorot * storedAg) / effectiveForSplit)));
enc = { splitType: 'custom', ronenShareAgorot: scaledR, adiShareAgorot: Math.max(0, storedAg - scaledR) };
}
updated = normTripExpense({
...prev,
createdAt: prev.createdAt,
title: document.getElementById('ete-title')?.value.trim() || prev.title,
date: editDate,
currency: curr,
foreignCents: fc,
rateUsed: storedRate,
amountAgorot: storedAg,
paymentMethod: pm,
paidBy: ed.paidBy,
splitType: pm === 'joint_card' ? 'equal' : enc.splitType,
ronenShareAgorot: enc.ronenShareAgorot,
adiShareAgorot: enc.adiShareAgorot,
category: document.getElementById('ete-cat')?.value || prev.category
}, app.user);
const prevStopId = prev.itineraryItemId || getTripExpMeta(prev.id)?.itineraryItemId || '';
if (prevStopId) updated.itineraryItemId = prevStopId;
const editedCat = document.getElementById('ete-cat')?.value || prev.category;
if (editedCat !== prev.category || prev.catManual || getTripExpMeta(prev.id)?.catManual) {
updated.catManual = true;
}
} else {
const rawPayer = document.getElementById('ete-payer')?.value || prev.paidBy;
const isOwnersRefund = prev.entryType === 'pool_refund' && rawPayer === 'owners';
const split = isOwnersRefund ? 'for_self' : (prev.entryType === 'pool_refund' ? 'equal' : prev.splitType);
const notes = isOwnersRefund ? 'pool_closeout:owners' : (prev.entryType === 'pool_refund' ? '' : prev.notes);
updated = normTripExpense({
...prev,
createdAt: prev.createdAt,
title: document.getElementById('ete-title')?.value.trim() || prev.title,
date: document.getElementById('ete-date')?.value || prev.date,
currency: curr,
foreignCents: fc,
rateUsed: rate,
amountAgorot: agorot,
paidBy: isOwnersRefund ? 'joint' : rawPayer,
splitType: split,
notes
}, app.user);
}
app.sheet = null;
app.editingTripExpense = null;
app._v82EditDraft = null;
app.renderSheet();
app.saveTripExpense(updated, 'ערך/ה תנועת טיול');
app.toast('תנועת הטיול עודכנה! ✏️', 'emerald');
}
}, true);
app.runV82TravelAudit = () => {
const checks = [];
const ok = (name, pass, detail = '') => checks.push({ name, pass: Boolean(pass), detail });
const mockTrip = normTrip({ id: '__audit_trip__', name: 'לרנקה בדיקה', currency: 'EUR', cashMode: 'shared_pool', startDate: '2026-12-18' });
const fx = { rates: { EUR: 4.0, ILS: 1 }, date: '2026-12-14', source: 'test' };
const depAdi = normTripExpense({ id: 'd1', tripId: mockTrip.id, entryType: 'pool_deposit', currency: 'EUR', foreignCents: 30000, rateUsed: 4.0, amountAgorot: 120000, paymentMethod: 'personal_cash', paidBy: 'adi', date: '2026-12-14' });
const depRonen = normTripExpense({ id: 'd2', tripId: mockTrip.id, entryType: 'pool_deposit', currency: 'EUR', foreignCents: 10000, rateUsed: 3.8, amountAgorot: 38000, paymentMethod: 'personal_cash', paidBy: 'ronen', date: '2026-12-14' });
const s1 = TravelFinanceEngine.computeTripSummary(mockTrip, [depAdi, depRonen], fx);
ok('T1_DepositsZeroPhantomDebt', s1.balanceAgorot === 0 && s1.pool.remainingCents === 40000 && s1.pool.owners.adi.remainingCents === 30000 && s1.pool.owners.ronen.remainingCents === 10000, `bal=${s1.balanceAgorot}`);
const exp1 = normTripExpense({ id: 'e1', tripId: mockTrip.id, entryType: 'expense', currency: 'EUR', foreignCents: 10000, rateUsed: 4.0, amountAgorot: 40000, paymentMethod: 'shared_pool', paidBy: 'adi', splitType: 'equal', date: '2026-12-18' });
const s2 = TravelFinanceEngine.computeTripSummary(mockTrip, [depAdi, depRonen, exp1], fx);
ok('T2_PerWalletDeductionAdiOnly', s2.balanceAgorot === -20000 && s2.pool.owners.adi.remainingCents === 20000 && s2.pool.owners.ronen.remainingCents === 10000, `bal=${s2.balanceAgorot} r=${s2.pool.owners.ronen.remainingCents} a=${s2.pool.owners.adi.remainingCents}`);
const exp2 = normTripExpense({ id: 'e2', tripId: mockTrip.id, entryType: 'expense', currency: 'EUR', foreignCents: 4000, rateUsed: 4.0, amountAgorot: 16000, paymentMethod: 'shared_pool', paidBy: 'adi', splitType: 'for_other', date: '2026-12-18' });
const s3 = TravelFinanceEngine.computeTripSummary(mockTrip, [depAdi, depRonen, exp1, exp2], fx);
ok('T3_AdiCashOnlyForRonen', s3.balanceAgorot === -36000 && s3.pool.owners.adi.remainingCents === 16000 && s3.pool.owners.ronen.remainingCents === 10000, `bal=${s3.balanceAgorot}`);
const exp3 = normTripExpense({ id: 'e3', tripId: mockTrip.id, entryType: 'expense', currency: 'EUR', foreignCents: 5000, rateUsed: 3.8, amountAgorot: 19000, paymentMethod: 'shared_pool', paidBy: 'ronen', splitType: 'equal', date: '2026-12-18' });
const s4 = TravelFinanceEngine.computeTripSummary(mockTrip, [depAdi, depRonen, exp1, exp2, exp3], fx);
ok('T4_RonenWalletLockedRate380', s4.balanceAgorot === -26500 && s4.pool.owners.ronen.remainingCents === 5000 && s4.pool.owners.adi.remainingCents === 16000, `bal=${s4.balanceAgorot}`);
const expOver = normTripExpense({ id: 'e4', tripId: mockTrip.id, entryType: 'expense', currency: 'EUR', foreignCents: 8000, rateUsed: 4.0, amountAgorot: 32000, paymentMethod: 'shared_pool', paidBy: 'ronen', splitType: 'equal', date: '2026-12-19' });
const s5 = TravelFinanceEngine.computeTripSummary(mockTrip, [depAdi, depRonen, exp1, exp2, exp3, expOver], fx);
ok('T5_OverdraftNoDesyncNoSteal', s5.pool.owners.adi.remainingCents === 16000 && s5.pool.owners.ronen.remainingCents === 0 && s5.pool.remainingCents === 16000 && s5.pool.owners.ronen.overdraftCents === 3000);
const refOwners = normTripExpense({ id: 'r1', tripId: mockTrip.id, entryType: 'pool_refund', currency: 'EUR', foreignCents: 21000, rateUsed: 4.0, amountAgorot: 84000, paymentMethod: 'shared_pool', paidBy: 'joint', splitType: 'for_self', notes: 'pool_closeout:owners', date: '2026-12-21' });
const s6 = TravelFinanceEngine.computeTripSummary(mockTrip, [depAdi, depRonen, exp1, exp2, exp3, refOwners], fx);
ok('T6_CloseoutOwnersZeroExtra', s6.balanceAgorot === -26500 && s6.pool.remainingCents === 0, `bal=${s6.balanceAgorot}`);
ok('T7_ZeroReconcileAndAll7Categories', parseNonNegativeAmount('0').valid && parseNonNegativeAmount('0').value === 0 && parseNonNegativeAmount('5-5').valid && parseNonNegativeAmount('5-5').value === 0 && Object.keys(TRIP_CATEGORIES).length === 7);
ok('T8_CssPopupAndAutoCategory', (Boolean(document.getElementById('v82-travel-css')) || Boolean(window.__PD_TURBO_BUNDLE__)) && Boolean(window.__v825PopupHardeningInstalled) && inferTripCategory('קפה הפוך') === 'coffee' && inferTripCategory('לקפה') === 'coffee' && inferTripCategory('בר') === 'coffee' && inferTripCategory('מברשת', 'other', { optionA: true }) === 'other' && inferTripCategory('מגזין', 'other', { optionA: true }) === 'other' && inferTripCategory('מונית לשדה') === 'transport' && inferTripCategory('טברנה בנמל') === 'food' && inferTripCategory('יקב אומודוס') === 'attractions' && inferTripCategory('Kaibi') === 'shopping' && inferTripCategory('סחורה לא מוכרת', 'food', { optionA: true }) === 'other');
ok('T9_Version880VisibleSync', window.PULSE_DUO_VERSION === '8.8.0');
const wpAudit = computeWhoPaidSummary(s5);
const wpExactMatch = (wpAudit.ronenPaidAg - wpAudit.ronenShareAg + wpAudit.closeSettleAg) === s5.balanceAgorot;
const relToday = formatTripRelativeDate(todayISO(0)) === 'היום';
const relPrev = formatTripRelativeDate(shiftISODateDays(todayISO(0), -3)) === 'לפני 3 ימים';
const relNoOverdue = !formatTripRelativeDate(shiftISODateDays(todayISO(0), -5)).includes('באיחור');
const donutHtmlTest = buildTripDonutChartHtml(s5.expenseOnly, s5, '');
ok('T10_Stage4DonutWhoPaidAndRelDate', wpExactMatch && relToday && relPrev && relNoOverdue && donutHtmlTest.includes('<circle') && !donutHtmlTest.includes('טעינת מזומן'), `wpDiff=${(wpAudit.ronenPaidAg - wpAudit.ronenShareAg + wpAudit.closeSettleAg) - s5.balanceAgorot}`);
const dayTripMock = { id: '__audit_day__', name: 'יקבים בגליל', currency: 'ILS', status: 'active', itineraryOnly: true };
const abroadTripMock = { id: '__audit_abroad__', name: 'לרנקה', currency: 'EUR', status: 'active', itineraryOnly: false };
const noHijack = TravelFinanceEngine.getActiveExpenseTrip([dayTripMock]) === null;
const picksAbroad = TravelFinanceEngine.getActiveExpenseTrip([dayTripMock, abroadTripMock])?.id === '__audit_abroad__';
const picksDay = TravelFinanceEngine.getActiveDayTrip([dayTripMock, abroadTripMock])?.id === '__audit_day__';
const noStartTrip = normTrip({ id: '__audit_nostart__', name: 'בדיקה', currency: 'EUR', cashMode: 'personal_cash', startDate: '' });
const oldExp = normTripExpense({ id: 'oe1', tripId: noStartTrip.id, entryType: 'expense', currency: 'EUR', foreignCents: 1000, rateUsed: 4, amountAgorot: 4000, paymentMethod: 'personal_card', paidBy: 'ronen', splitType: 'equal', date: shiftISODateDays(todayISO(0), -4) });
const sNoStart = TravelFinanceEngine.computeTripSummary(noStartTrip, [oldExp], fx);
const noOverdueDayHead = sNoStart.dayGroups.length === 1 && !sNoStart.dayGroups[0].label.includes('באיחור') && sNoStart.dayGroups[0].label.includes('לפני 4 ימים');
ok('T11_ItineraryOnlyAndNoOverdueDayGroup', noHijack && picksAbroad && picksDay && noOverdueDayHead, `lbl=${sNoStart.dayGroups[0]?.label || ''}`);
const nycMeal = calcUsPreTaxTotal(100, 8.875, 18);
const nycShop = calcUsPreTaxTotal(100, 8.875, 0);
const legTrip = { id: '__audit_leg__', name: 'ארה״ב', currency: 'USD', legs: [{ id: 'l1', name: 'ניו יורק', startDate: '2027-09-20', endDate: '2027-09-28', salesTaxPct: 8.875 }, { id: 'l2', name: 'קרוז', startDate: '2027-09-29', endDate: '2027-10-06', salesTaxPct: 0 }] };
const foundLeg = TravelFinanceEngine.getActiveLegForDate(legTrip, '2027-09-24');
const nycTax = getActiveSalesTaxPct(legTrip, '2027-09-24');
const cruiseTax = getActiveSalesTaxPct(legTrip, '2027-10-01');
ok('T12_StageV87UsTaxTipAndTripLegs', nycMeal === 126.88 && nycShop === 108.88 && foundLeg?.id === 'l1' && nycTax === 8.875 && cruiseTax === 0, `meal=${nycMeal} shop=${nycShop} nycTax=${nycTax} cruiseTax=${cruiseTax}`);
const drSingle = computeTripRangeSummary('2027-01-03', '2027-01-03');
const drMulti = computeTripRangeSummary('2027-01-03', '2027-01-06');
const drEmpty = computeTripRangeSummary('', '');
ok('T13_HotelDateRangePickerMath', drSingle.days === 1 && drSingle.badge === 'יום אחד' && drMulti.days === 4 && drMulti.nights === 3 && drMulti.badge.includes('4 ימים') && drMulti.badge.includes('3 לילות') && drEmpty.days === 0, `single=${drSingle.badge} multi=${drMulti.badge}`);
ok('T14_V88DriveSyncAndQuickActions', V87_EXT_TRIP_FIELDS.includes('sheetUrl') && V87_EXT_TRIP_FIELDS.includes('autoSyncDrive') && typeof app.autoCreateTripDriveSheet === 'function' && typeof app.openTripQuickActions === 'function' && typeof app.deleteTripQuick === 'function');
const passed = checks.filter(c => c.pass).length;
console.table(checks);
return { version: V82_VERSION, status: passed === checks.length ? 'PASS' : 'FAIL', score: `${passed}/${checks.length}`, checks };
};
if (app.tab === 'travel') {
app.renderMainPreservingFocus();
}
}
export const applyV82TravelFix = applyV82TravelUI;
