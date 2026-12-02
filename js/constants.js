// Pulse Duo v6.1 — Constants, Helpers & Normalizers

export const KEYS = {
  USER: 'ra_user_v2',
  CLOUD: 'ra_cloud_url_v2',
  THEME: 'ra_theme_v2',
  LEGACY_TASKS: 'ra_tasks_v2',
  TASKS: 'ra_v4_tasks',
  EXPENSES: 'ra_v4_expenses',
  AUDIT: 'ra_v4_audit',
  QUEUE: 'ra_v4_offline_queue',
  SETTINGS: 'ra_v4_settings',
  NOTIFIED: 'ra_v4_notified_map',
  MIGRATED_LOCAL: 'ra_v4_migrated_local',
  START_TAB: 'ra_v5_start_tab',
  HUB_TILES: 'ra_v5_hub_tiles',
  SHOPPING: 'ra_v4_shopping',
  SHOP_HISTORY: 'ra_v5_shop_history',
  TRIPS: 'ra_v5_trips',
  TRIP_EXPENSES: 'ra_v5_trip_expenses',
  FX_CACHE: 'ra_v5_fx_cache',
  SHOP_STATS: 'ra_v5_shop_stats',
  GEMINI_KEY: 'ra_v5_gemini_key',
  GEMINI_MODELS: 'ra_v5_gemini_models',
  GEMINI_ZERO_QUOTA: 'ra_v5_gemini_zero_quota',
  SHOP_GROUP_BY_AISLE: 'ra_v5_shop_aisle',
  AI_PROVIDER: 'ra_v5_ai_provider',
  AI_KEYS: 'ra_v5_ai_keys',
  AI_MODELS_BY_PROV: 'ra_v5_ai_models_map',
  SHOP_MODE: 'ra_v5_shop_mode',
  VISUALS: 'ra_v6_visuals',
  EVENTS: 'ra_v6_events',
  WORK_SCHEDULE: 'ra_v6_work_schedule',
  CAL_OPTS: 'ra_v6_cal_opts'
};

export const USERS = {
  ronen: { id: 'ronen', name: 'רונן', avatar: '👨🏻‍💻' },
  adi:   { id: 'adi',   name: 'עדי',  avatar: '👩🏻' },
  both:  { id: 'both',  name: 'משותף', avatar: '💑' }
};

export const CATEGORIES = {
  home:     { id: 'home',     label: 'בית',     icon: '🏠', color: '#3b82f6' },
  shopping: { id: 'shopping', label: 'קניות',   icon: '🛒', color: '#f59e0b' },
  wedding:  { id: 'wedding',  label: 'חתונה',   icon: '💍', color: '#ec4899' },
  trip:     { id: 'trip',     label: 'טיול',    icon: '✈️', color: '#10b981' },
  bills:    { id: 'bills',    label: 'חשבונות', icon: '🧾', color: '#8b5cf6' },
  other:    { id: 'other',    label: 'כללי',    icon: '✨', color: '#64748b' }
};

export const EXPENSE_PRESETS = [
  { label: '🛒 סופר',    title: 'קניות בסופר',     category: 'shopping' },
  { label: '🥩 קצביה',   title: 'בשר מהקצביה',     category: 'shopping' },
  { label: '🍽️ מסעדה',   title: 'מסעדה / אוכל בחוץ', category: 'other' },
  { label: '⛽ דלק',     title: 'דלק',             category: 'bills' },
  { label: '🏠 בית',     title: 'קנייה לבית',      category: 'home' },
  { label: '💍 חתונה',   title: 'תשלום לחתונה',    category: 'wedding' }
];

export const PRIORITIES = {
  urgent: { id: 'urgent', label: 'דחוף',   icon: '🔥', weight: 4 },
  high:   { id: 'high',   label: 'גבוהה',  icon: '⚡', weight: 3 },
  medium: { id: 'medium', label: 'רגילה',  icon: '📌', weight: 2 },
  low:    { id: 'low',    label: 'נמוכה',  icon: '🌱', weight: 1 }
};

export const DEFAULT_SETTINGS = {
  soundEnabled: true,
  ntfyTopic: '',
  ntfyOnAssign: true,
  ntfyOnExpense: true,
  ntfyOnShopping: true,
  alertLeadDays: 1,
  rates: { ILS: 1, EUR: 4.0, USD: 3.7 },
  aiModel: 'auto',
  aiAutoRefine: true,
  aiSmartDecide: true
};

export const BG_THEMES = [
  { id: 'classic', label: 'קלאסי',  icon: '⬜', swatch: 'linear-gradient(135deg,#f3f5fa,#dbe4f0)' },
  { id: 'sunrise', label: 'זריחה',  icon: '🌅', swatch: 'linear-gradient(135deg,#fff0db,#fbcfe8,#bfdbfe)' },
  { id: 'beach',   label: 'חוף',    icon: '🏖️', swatch: 'linear-gradient(135deg,#bae6fd,#99f6e4,#fef3c7)' },
  { id: 'forest',  label: 'יער',    icon: '🌲', swatch: 'linear-gradient(135deg,#bbf7d0,#a7f3d0,#cbd5e1)' },
  { id: 'sunset',  label: 'שקיעה',  icon: '🌇', swatch: 'linear-gradient(135deg,#fed7aa,#f9a8d4,#c7d2fe)' },
  { id: 'night',   label: 'לילה',   icon: '🌌', swatch: 'linear-gradient(135deg,#0f172a,#1e1b4b,#1e3a8a)' }
];

export const DEFAULT_VISUALS = {
  bg: 'classic',
  autoDayNight: false,
  dayBg: 'beach',
  animateBg: true,
  darkCalendar: true
};

export const DEFAULT_GEMINI_MODELS = [
  { id: 'auto', label: '✨ אוטומטי — המודל המהיר העדכני ביותר (מומלץ)' }
];
export const GEMINI_FALLBACK_CANDIDATES = [
  'gemini-flash-latest',
  'gemini-flash-lite-latest',
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-3.8-flash',
  'gemini-3.5-flash',
  'gemini-3.0-flash',
  'gemini-3-flash',
  'gemini-2.0-flash-lite'
];

export const FIREBASE_RECOMMENDED_RULES = JSON.stringify({
  rules: {
    '.read': false,
    '.write': false,
    ronen_adi_v4: {
      '.read': true,
      '.write': true
    }
  }
}, null, 2);

export const DEFAULT_HUB_TILES = {
  tasks: true,
  shopping: true,
  wallet: true,
  radar: true,
  wa: false,
  travel: false,
  calendar: true
};

export const SHOPPING_ICON_OPTIONS = ['🛒', '🥩', '🥛', '🥬', '🫓', '🥚', '🫙', '🍷', '☕', '🧼', '🍫', '🏠'];

export const SHOPPING_STAPLES = [
  'חלב', 'טורטיות', 'ביצים', 'חזה עוף', 'בשר לקצביה',
  'עגבניות', 'מלפפונים', 'בצל', 'גבינה צהובה', 'לחם', 'נייר טואלט', 'שמן זית'
];

export const SHOPPING_CATALOG = [
  'עגבניות', 'עגבניות שרי', 'מלפפונים', 'בצל', 'בצל סגול', 'בצל ירוק', 'שום',
  'תפוחי אדמה', 'בטטה', 'גזר', 'פלפל אדום', 'פלפל צהוב', 'פלפל חריף', 'גמבה',
  'כרוב לבן', 'כרוב סגול', 'חסה', 'קישואים', 'חציל', 'ברוקולי', 'כרובית',
  'פטריות', 'תרד', 'פטרוזיליה', 'כוסברה', 'נענע', 'שמיר', 'לימון', 'אבוקדו',
  'בננות', 'תפוחים', 'תפוזים', 'ענבים', 'תותים', 'אבטיח', 'מלון', 'מנגו', 'אפרסקים', 'אגסים',
  'חזה עוף', 'פרגיות', 'שוקיים עוף', 'כנפיים עוף', 'שניצל עוף', 'אנטריקוט', 'אסאדו',
  'בשר טחון', 'קבב', 'המבורגר', 'צלעות טלה', 'סינטה', 'פילה בקר', 'נתח קצבים',
  'נקניקיות', 'פסטרמה', 'כבד עוף', 'פחמים למנגל', 'בשר לקצביה',
  'חלב', 'חלב 3%', 'חלב 1%', 'חלב שקדים', 'ביצים', 'ביצים L', 'גבינה צהובה',
  'גבינה לבנה', 'קוטג׳', 'שמנת מתוקה', 'שמנת חמוצה', 'שמנת לבישול', 'יוגורט',
  'חמאה', 'לבנה', 'מוצרלה', 'פרמזן', 'גבינת שמנת', 'בולגרית', 'צפתית', 'מעדן',
  'טורטיות', 'לחם', 'לחם מלא', 'לחמניות', 'לחמניות המבורגר', 'פיתות', 'בגט', 'חלה', 'פירורי לחם',
  'אורז', 'אורז בסמטי', 'פסטה', 'פתיתים', 'קוסקוס', 'נודלס', 'אטריות אורז',
  'קמח', 'סוכר', 'מלח', 'פלפל שחור', 'פפריקה', 'כמון', 'שמן זית', 'שמן קנולה', 'שמן שומשום',
  'רוטב סויה', 'רוטב טריאקי', 'רוטב צ׳ילי מתוק', 'סרירצ׳ה', 'קרם קוקוס', 'חומץ', 'חומץ אורז',
  'קטשופ', 'מיונז', 'חרדל', 'טחינה', 'חומוס', 'מטבוחה', 'פסטו', 'רסק עגבניות', 'עגבניות מרוסקות',
  'תירס שימורים', 'זיתים', 'מלפפונים חמוצים', 'שעועית', 'עדשים', 'דבש', 'סילאן', 'ריבה', 'חמאת בוטנים', 'שוקולד למריחה',
  'מים מינרליים', 'סודה', 'קולה', 'קולה זירו', 'ספרייט', 'בירה', 'יין אדום', 'יין לבן',
  'קפה שחור', 'נס קפה', 'קפסולות קפה', 'תה', 'שוקולד', 'עוגיות', 'עוגה',
  'במבה', 'ביסלי', 'תפוצ׳יפס', 'פיצוחים', 'בוטנים', 'שקדים', 'גלידה',
  'נייר טואלט', 'נייר סופג', 'מגבונים', 'שקיות אשפה', 'שקיות סנדוויץ׳', 'נייר אפייה',
  'נייר כסף', 'ניילון נצמד', 'סבון כלים', 'טבליות למדיח', 'אבקת כביסה', 'ג׳ל כביסה',
  'מרכך כביסה', 'אקונומיקה', 'נוזל רצפות', 'חומר לחלונות', 'ספוג כלים', 'מטליות',
  'שמפו', 'מרכך שיער', 'סבון גוף', 'משחת שיניים', 'מברשת שיניים', 'דאודורנט', 'מקלות אוזניים'
];

export function getShoppingSuggestions(rawInput = '', historyArr = [], openLowerSet = new Set()) {
  const seg = String(rawInput || '').split(/[,،]/).pop().trim();
  if (!seg) return [];
  const q = seg.toLowerCase();
  const qStem = q.length >= 3 && /[התים]$/.test(q) ? q.slice(0, -1) : '';

  const histSet = new Set((historyArr || []).map(x => String(x || '').trim().toLowerCase()).filter(Boolean));
  const seen = new Set();
  const pool = [];
  for (const item of [...(historyArr || []), ...SHOPPING_CATALOG]) {
    const clean = String(item || '').trim();
    if (!clean) continue;
    const low = clean.toLowerCase();
    if (seen.has(low)) continue;
    seen.add(low);
    pool.push(clean);
  }

  const scored = [];
  for (const title of pool) {
    const low = title.toLowerCase();
    const words = low.split(/\s+/);
    let score = 0;

    if (low === q) score = 120;
    else if (low.startsWith(q)) score = 100;
    else if (words.some(w => w.startsWith(q))) score = 82;
    else if (qStem && (low.startsWith(qStem) || words.some(w => w.startsWith(qStem)))) score = 74;
    else if (low.includes(q)) score = 55;
    else continue;

    if (histSet.has(low)) score += 12;
    const inList = openLowerSet.has(low);
    if (inList) score -= 28;

    scored.push({
      title,
      icon: guessShoppingIcon(title),
      inList,
      isHistory: histSet.has(low),
      score
    });
  }

  scored.sort((a, b) => b.score - a.score || a.title.length - b.title.length);
  return scored.slice(0, 7);
}

export function highlightMatchHTML(title, rawQuery) {
  const q = String(rawQuery || '').split(/[,،]/).pop().trim();
  if (!q) return esc(title);
  const low = title.toLowerCase();
  let idx = low.indexOf(q.toLowerCase());
  let len = q.length;
  if (idx === -1 && q.length >= 3 && /[התים]$/.test(q)) {
    const stem = q.slice(0, -1).toLowerCase();
    idx = low.indexOf(stem);
    len = stem.length;
  }
  if (idx === -1) return esc(title);
  return `${esc(title.slice(0, idx))}<span class="shop-suggest-match">${esc(title.slice(idx, idx + len))}</span>${esc(title.slice(idx + len))}`;
}

// -------------------------------------------------------------------------
// מודול התחשבנות חו״ל — מטבעות, קטגוריות, שערי מט״ח ומנוע קופה
// -------------------------------------------------------------------------
export const TRIP_CURRENCIES = {
  EUR: { code: 'EUR', sym: '€',   label: 'יורו',      fallback: 4.00 },
  USD: { code: 'USD', sym: '$',   label: 'דולר',      fallback: 3.70 },
  GBP: { code: 'GBP', sym: '£',   label: 'ליש״ט',     fallback: 4.70 },
  ILS: { code: 'ILS', sym: '₪',   label: 'שקל',       fallback: 1.00 },
  CHF: { code: 'CHF', sym: 'CHF', label: 'פרנק',      fallback: 4.25 },
  HUF: { code: 'HUF', sym: 'Ft',  label: 'פורינט',    fallback: 0.010 },
  CZK: { code: 'CZK', sym: 'Kč',  label: 'קורונה',    fallback: 0.16 },
  PLN: { code: 'PLN', sym: 'zł',  label: 'זלוטי',     fallback: 0.93 },
  THB: { code: 'THB', sym: '฿',   label: 'באט',       fallback: 0.11 },
  JPY: { code: 'JPY', sym: '¥',   label: 'ין',        fallback: 0.025 },
  AED: { code: 'AED', sym: 'AED', label: 'דירהם',     fallback: 1.01 },
  GEL: { code: 'GEL', sym: '₾',   label: 'לארי',      fallback: 1.35 },
  TRY: { code: 'TRY', sym: '₺',   label: 'לירה',      fallback: 0.10 },
  CAD: { code: 'CAD', sym: 'C$',  label: 'דולר קנדי', fallback: 2.65 },
  AUD: { code: 'AUD', sym: 'A$',  label: 'דולר אוסט׳', fallback: 2.40 }
};

export const TRIP_CATEGORIES = {
  food:        { id: 'food',        label: 'אוכל',        icon: '🍽️', color: '#f97316' },
  coffee:      { id: 'coffee',      label: 'קפה ונשנוש',  icon: '☕', color: '#d97706' },
  transport:   { id: 'transport',   label: 'נסיעות',      icon: '🚕', color: '#3b82f6' },
  attractions: { id: 'attractions', label: 'אטרקציות',    icon: '🎟️', color: '#8b5cf6' },
  shopping:    { id: 'shopping',    label: 'שופינג',      icon: '🛍️', color: '#ec4899' },
  stay:        { id: 'stay',        label: 'מלון וטיסות', icon: '🏨', color: '#0ea5e9' },
  other:       { id: 'other',       label: 'אחר',         icon: '✨', color: '#64748b' }
};

export const TRIP_EXPENSE_PRESETS = [
  { label: '🍽️ אוכל',      title: 'מסעדה / אוכל',    category: 'food' },
  { label: '☕ קפה',       title: 'קפה / נשנוש',     category: 'coffee' },
  { label: '🚕 נסיעות',    title: 'מונית / תחבורה',  category: 'transport' },
  { label: '🎟️ אטרקציה',   title: 'אטרקציה / כרטיסים', category: 'attractions' },
  { label: '🛍️ שופינג',    title: 'קניות / שופינג',  category: 'shopping' },
  { label: '🏨 מלון/טיסה', title: 'מלון / טיסה',     category: 'stay' }
];

export const TRIP_CHECKLIST_TEMPLATES = [
  {
    id: 'preflight',
    label: '✈️ לפני טיסה',
    desc: 'מסמכים, ביטוח, צ׳ק-אין וגלישה',
    items: [
      { key: 'pf_passports', title: 'דרכונים בתוקף (מעל 6 חודשים) + צילום בטלפון', offsetDays: -14, priority: 'high', assignee: 'both' },
      { key: 'pf_insurance', title: 'ביטוח נסיעות לחו״ל (בריאות + כבודה)', offsetDays: -7, priority: 'high', assignee: 'both' },
      { key: 'pf_esim', title: 'חבילת גלישה / eSIM לשני הטלפונים', offsetDays: -3, priority: 'medium', assignee: 'both' },
      { key: 'pf_airport_transfer', title: 'הסעה / חניה לנתב״ג או העברה מהשדה', offsetDays: -3, priority: 'medium', assignee: 'both' },
      { key: 'pf_cash_cards', title: 'משיכת מזומן במט״ח + בדיקת כרטיסי אשראי', offsetDays: -2, priority: 'medium', assignee: 'both' },
      { key: 'pf_bookings_offline', title: 'שמירת אישורי טיסות, מלון ורכב זמינים באופליין', offsetDays: -2, priority: 'medium', assignee: 'both' },
      { key: 'pf_checkin', title: 'צ׳ק-אין אונליין והורדת כרטיסי עלייה למטוס', offsetDays: -1, priority: 'urgent', assignee: 'both' },
      { key: 'pf_offline_maps', title: 'הורדת מפות אופליין ב-Google Maps ליעד', offsetDays: -1, priority: 'low', assignee: 'both' }
    ]
  },
  {
    id: 'packing',
    label: '🧳 אריזה וציוד',
    desc: 'מטענים, מתאם, תרופות ושקילה',
    items: [
      { key: 'pk_adapter', title: 'מתאם שקע לחו״ל לפי היעד (למשל Type G לקפריסין/בריטניה)', offsetDays: -2, priority: 'medium', assignee: 'both' },
      { key: 'pk_clothes', title: 'בגדים תואמים לתחזית מזג האוויר + נעליים נוחות', offsetDays: -2, priority: 'medium', assignee: 'both' },
      { key: 'pk_chargers', title: 'מטענים, כבלים ומטען נייד (Power Bank) בתיק יד', offsetDays: -1, priority: 'high', assignee: 'both' },
      { key: 'pk_meds', title: 'תרופות בסיסיות, משככי כאבים ופלסטרים', offsetDays: -1, priority: 'medium', assignee: 'both' },
      { key: 'pk_sun', title: 'משקפי שמש + קרם הגנה', offsetDays: -1, priority: 'low', assignee: 'both' },
      { key: 'pk_daypack', title: 'תיק גב לטיולי יום + שקית כביסה', offsetDays: -1, priority: 'low', assignee: 'both' },
      { key: 'pk_weigh', title: 'שקילת מזוודות לפני יציאה (בדיקת מגבלת משקל)', offsetDays: -1, priority: 'medium', assignee: 'both' }
    ]
  },
  {
    id: 'car',
    label: '🚗 השכרת רכב',
    desc: 'רישיונות, פיקדון ואביזרי רכב',
    items: [
      { key: 'car_license', title: 'רישיון נהיגה ישראלי + רישיון בינלאומי', offsetDays: -7, priority: 'high', assignee: 'both' },
      { key: 'car_policy', title: 'בדיקת ביטול השתתפות עצמית ונהלי כבישי אגרה', offsetDays: -3, priority: 'medium', assignee: 'both' },
      { key: 'car_cc', title: 'כרטיס אשראי פיזי על שם הנהג לפיקדון השכרה', offsetDays: -2, priority: 'high', assignee: 'both' },
      { key: 'car_mount', title: 'מחזיק טלפון לרכב + כבל הטענה (USB-A / USB-C)', offsetDays: -1, priority: 'low', assignee: 'both' }
    ]
  },
  {
    id: 'home',
    label: '🏠 סגירת הבית',
    desc: 'מקרר, חשמל, אשפה ומפתח',
    items: [
      { key: 'hm_key', title: 'העברת מפתח / עדכון משפחה למקרה חירום', offsetDays: -2, priority: 'low', assignee: 'both' },
      { key: 'hm_trash', title: 'הורדת אשפה וריקון מזון מתקלקל מהמקרר', offsetDays: 0, priority: 'medium', assignee: 'both' },
      { key: 'hm_shutters', title: 'סגירת תריסים, חלונות, דוד וברז גז', offsetDays: 0, priority: 'high', assignee: 'both' },
      { key: 'hm_plugs', title: 'ניתוק מכשירי חשמל מיותרים והשקיית עציצים', offsetDays: 0, priority: 'low', assignee: 'both' }
    ]
  }
];

export function calcTripChecklistDueDate(trip, offsetDays) {
  if (!trip?.startDate || offsetDays === null || offsetDays === undefined) return '';
  const today = todayISO(0);
  if (trip.startDate < today) return '';
  const d = parseLocalDate(trip.startDate);
  if (!d) return '';
  d.setDate(d.getDate() + Number(offsetDays));
  const target = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return target < today ? today : target;
}

export function getFxQuickAmounts(rate) {
  const r = Number(rate) || 1;
  if (r < 0.05) return [500, 1000, 2000, 5000, 10000];
  if (r < 0.25) return [100, 200, 500, 1000, 2000];
  if (r < 1.5) return [20, 50, 100, 200, 500];
  return [10, 20, 50, 100, 200];
}

export function formatCalcNum(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return '';
  const r = Math.round((n + Number.EPSILON) * 100) / 100;
  return String(r);
}


export function getTripDefaultCurrency(trip) {
  if (!trip) return 'EUR';
  const base = TRIP_CURRENCIES[trip.currency] ? trip.currency : 'EUR';
  const last = TRIP_CURRENCIES[trip.lastCurrency] ? trip.lastCurrency : '';
  if (base !== 'ILS' && last === 'ILS') return base;
  return last || base;
}

export function getCurrSym(code = 'EUR') {
  return (TRIP_CURRENCIES[code] || TRIP_CURRENCIES.EUR).sym;
}

export function formatForeign(cents, code = 'EUR') {
  const sym = getCurrSym(code);
  const abs = Math.abs(Math.round(cents || 0));
  const hasFrac = abs % 100 !== 0;
  const num = (abs / 100).toLocaleString('he-IL', {
    minimumFractionDigits: hasFrac ? 2 : 0,
    maximumFractionDigits: 2
  });
  const sign = cents < 0 ? '-' : '';
  return sym.length > 1 ? `${sign}${num} ${sym}` : `${sign}${sym}${num}`;
}

export function formatRateDisplay(rate) {
  const r = Number(rate) || 0;
  if (r <= 0) return '0';
  if (r < 0.1) return r.toFixed(4);
  if (r < 1) return r.toFixed(3);
  return r.toFixed(2);
}

export function normTrip(raw = {}, actor = 'ronen') {
  const currency = TRIP_CURRENCIES[raw.currency] ? raw.currency : 'EUR';
  const lastCurrency = TRIP_CURRENCIES[raw.lastCurrency] ? raw.lastCurrency : currency;
  const cashMode = raw.cashMode === 'shared_pool' ? 'shared_pool' : 'personal_cash';
  const status = ['active', 'planning', 'archived'].includes(raw.status) ? raw.status : 'active';
  return {
    id: raw.id || uid('trip'),
    name: String(raw.name || 'טיול חדש').trim(),
    currency,
    lastCurrency,
    startDate: raw.startDate || '',
    endDate: raw.endDate || '',
    budgetILS: Math.max(0, Number(raw.budgetILS) || 0),
    cashMode,
    status,
    createdBy: USERS[raw.createdBy] ? raw.createdBy : actor,
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString()
  };
}

export function normTripExpense(raw = {}, actor = 'ronen') {
  const entryType = ['expense', 'pool_deposit', 'pool_refund', 'settlement'].includes(raw.entryType) ? raw.entryType : 'expense';
  const currency = TRIP_CURRENCIES[raw.currency] ? raw.currency : 'EUR';
  const rateUsed = currency === 'ILS' ? 1 : (Number(raw.rateUsed) > 0 ? Number(raw.rateUsed) : (TRIP_CURRENCIES[currency]?.fallback || 1));

  let foreignCents = Math.max(0, Math.round(Number(raw.foreignCents ?? (Number(raw.originalAmount || 0) * 100)) || 0));
  let amountAgorot = Math.max(0, Math.round(Number(raw.amountAgorot ?? Math.round(foreignCents * rateUsed)) || 0));
  if (foreignCents === 0 && amountAgorot > 0 && rateUsed > 0) {
    foreignCents = Math.round(amountAgorot / rateUsed);
  }

  const paymentMethod = ['personal_card', 'personal_cash', 'joint_card', 'shared_pool'].includes(raw.paymentMethod)
    ? raw.paymentMethod : 'personal_card';
  const paidBy = ['ronen', 'adi', 'joint'].includes(raw.paidBy)
    ? raw.paidBy : (actor === 'adi' ? 'adi' : 'ronen');
  const splitType = ['equal', 'for_other', 'for_self', 'custom', 'settlement'].includes(raw.splitType)
    ? raw.splitType : (entryType === 'settlement' ? 'settlement' : 'equal');

  let ronenShareAgorot = 0;
  let adiShareAgorot = 0;

  if (entryType === 'expense') {
    if (splitType === 'equal') {
      adiShareAgorot = Math.floor(amountAgorot / 2);
      ronenShareAgorot = amountAgorot - adiShareAgorot;
    } else if (splitType === 'for_other') {
      if (paidBy === 'ronen') adiShareAgorot = amountAgorot;
      else if (paidBy === 'adi') ronenShareAgorot = amountAgorot;
    } else if (splitType === 'for_self') {
      if (paidBy === 'ronen') ronenShareAgorot = amountAgorot;
      else if (paidBy === 'adi') adiShareAgorot = amountAgorot;
    } else if (splitType === 'custom') {
      ronenShareAgorot = Math.min(amountAgorot, Math.max(0, Math.round(Number(raw.ronenShareAgorot) || 0)));
      adiShareAgorot = amountAgorot - ronenShareAgorot;
    }
  }

  return {
    id: raw.id || uid('texp'),
    tripId: String(raw.tripId || ''),
    entryType,
    title: String(raw.title || (entryType === 'pool_deposit' ? 'הפקדה לקופת מזומן' : entryType === 'pool_refund' ? 'סגירת עודף מזומן' : entryType === 'settlement' ? 'העברת התחשבנות טיול' : 'הוצאת טיול')).trim(),
    category: TRIP_CATEGORIES[raw.category] ? raw.category : 'other',
    originalAmount: +(foreignCents / 100).toFixed(2),
    foreignCents,
    currency,
    rateUsed: +rateUsed.toFixed(6),
    rateDate: raw.rateDate || todayISO(0),
    amountAgorot,
    paymentMethod,
    paidBy,
    splitType,
    ronenShareAgorot,
    adiShareAgorot,
    date: raw.date || todayISO(0),
    notes: String(raw.notes || '').trim(),
    imageId: String(raw.imageId || ''),
    createdBy: raw.createdBy === 'adi' ? 'adi' : 'ronen',
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString()
  };
}

// -------------------------------------------------------------------------
// מנוע שערי מט״ח יומי (Dual-Source נקי ללא עמלות + מטמון אופליין)
// -------------------------------------------------------------------------

export function guessShoppingIcon(title = '') {
  const s = String(title || '').toLowerCase();
  if (/(בשר|אנטריקוט|אסאדו|סטייק|קצב|טחון|עוף|חזה עוף|שניצל|פרגית|קבב|המבורגר|נקניק|פסטרמה|כנפיים|צלעות)/.test(s)) return '🥩';
  if (/(חלב|גבינה|יוגורט|קוטג|שמנת|חמאה|לבנה|מעדן|מוצרלה|פרמזן)/.test(s)) return '🥛';
  if (/(ביצ)/.test(s)) return '🥚';
  if (/(טורטי|לחם|פיתה|לחמני|בגט|חלה|פסטה|אורז|קמח|פתיתים|נודלס)/.test(s)) return '🫓';
  if (/(עגבני|מלפפון|בצל|שום|תפוח אדמה|תפו"א|בטטה|חסה|כרוב|פלפל|גזר|ירק|פרי|פירות|בננה|תפוח|אבוקדו|לימון|פטרוזיליה|כוסברה|נענע|תות|ענבים)/.test(s)) return '🥬';
  if (/(יין|בירה|אלכוהול|וודקה|ויסקי|ערק|קאווה)/.test(s)) return '🍷';
  if (/(קפה|נס |קפסול|תה|אספרסו)/.test(s)) return '☕';
  if (/(נייר|מגבונ|סבון|שמפו|מרכך|אבקת כביסה|כביסה|מדיח|שקיות|אשפה|אקונומיקה|משחת שיניים|דאודורנט|פארם|ספוג|מטליות|ניקיון)/.test(s)) return '🧼';
  if (/(שמן|סויה|טריאקי|רוטב|קטשופ|מיונז|חרדל|טחינה|חומוס|מטבוחה|תבלין|מלח|פפריקה|פסטו|רסק|שימורים|תירס|זיתים|חמוצים|דבש)/.test(s)) return '🫙';
  if (/(שוקולד|חטיף|במבה|ביסלי|עוגי|גלידה|פיצוחים|גומי|מתוק|עוגה)/.test(s)) return '🍫';
  return '🛒';
}

export const SHOPPING_AISLES = [
  { id: 'produce',  label: 'ירקות ופירות',        icon: '🥬' },
  { id: 'meat',     label: 'בשר, עוף וקצביה',     icon: '🥩' },
  { id: 'dairy',    label: 'חלב, גבינות וביצים',  icon: '🥛' },
  { id: 'bakery',   label: 'לחם, טורטיות ומאפים', icon: '🫓' },
  { id: 'pantry',   label: 'מזווה, יבשים ורטבים', icon: '🫙' },
  { id: 'drinks',   label: 'שתייה, קפה ונשנושים', icon: '🍷' },
  { id: 'cleaning', label: 'ניקיון, בית ופארם',   icon: '🧼' },
  { id: 'other',    label: 'כללי',                icon: '🛒' }
];

export function classifyShoppingAisle(title = '', icon = '') {
  const s = String(title || '').toLowerCase();
  if (/(פסטה|אורז|קמח|סוכר|פתיתים|קוסקוס|נודלס|אטריות|פירורי לחם|שימורים|עדשים|שעועית|רסק|שמן|סויה|טריאקי|רוטב|קטשופ|מיונז|חרדל|טחינה|חומוס|מטבוחה|תבלין|מלח|פפריקה|כמון|פסטו|תירס|זיתים|חמוצים|דבש|סילאן|ריבה|חמאת בוטנים|קרם קוקוס|חומץ)/.test(s)) return 'pantry';
  if (/(מים|סודה|קולה|ספרייט|מיץ|שתייה|בירה|יין|אלכוהול|וודקה|ויסקי|ערק|קאווה|קפה|נס |קפסול|תה|אספרסו|שוקולד|חטיף|במבה|ביסלי|תפוצ|עוגי|גלידה|פיצוחים|בוטנים|שקדים|גומי|מתוק|עוגה)/.test(s)) return 'drinks';
  if (/(בשר|אנטריקוט|אסאדו|סטייק|קצב|טחון|עוף|חזה עוף|שניצל|פרגית|קבב|המבורגר|נקניק|פסטרמה|כנפיים|צלעות|סינטה|פילה|כבד|פחמים)/.test(s)) return 'meat';
  if (/(חלב|גבינה|יוגורט|קוטג|שמנת|חמאה|לבנה|מעדן|מוצרלה|פרמזן|בולגרית|צפתית|ביצ)/.test(s)) return 'dairy';
  if (/(טורטי|לחם|פיתה|לחמני|בגט|חלה|מאפה)/.test(s)) return 'bakery';
  if (/(עגבני|מלפפון|בצל|שום|תפוח אדמה|תפו"א|תפוחי אדמה|בטטה|חסה|כרוב|פלפל|גמבה|גזר|קישוא|חציל|ברוקולי|כרובית|פטריות|תרד|ירק|פרי|פירות|בננה|בננות|תפוח|תפוז|אבוקדו|לימון|פטרוזיליה|כוסברה|נענע|שמיר|תות|ענבים|אבטיח|מלון|מנגו|אפרסק|אגס)/.test(s)) return 'produce';
  if (/(נייר|מגבונ|סבון|שמפו|מרכך|כביסה|מדיח|שקיות|אשפה|אקונומיקה|רצפות|חלונות|משחת שיניים|מברשת שיניים|דאודורנט|מקלות אוזניים|פארם|ספוג|מטליות|ניקיון|ניילון נצמד)/.test(s)) return 'cleaning';
  const ic = icon || guessShoppingIcon(title);
  if (ic === '🥬') return 'produce';
  if (ic === '🥩') return 'meat';
  if (ic === '🥛' || ic === '🥚') return 'dairy';
  if (ic === '🫓') return 'bakery';
  if (ic === '🫙') return 'pantry';
  if (ic === '🍷' || ic === '☕' || ic === '🍫') return 'drinks';
  if (ic === '🧼' || ic === '🏠') return 'cleaning';
  return 'other';
}

export function normShoppingItem(raw = {}, actor = 'ronen') {
  const title = String(raw.title || '').trim();
  return {
    id: raw.id || uid('shop'),
    title: title || 'פריט',
    icon: raw.icon && String(raw.icon).trim() ? String(raw.icon).trim() : guessShoppingIcon(title),
    checked: Boolean(raw.checked || raw.done),
    countedInStats: Boolean(raw.countedInStats),
    addedBy: USERS[raw.addedBy] ? raw.addedBy : actor,
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString()
  };
}

export function stripLeadingShoppingQty(title = '') {
  let s = String(title || '').trim();
  if (!s) return '';
  const mNum = s.match(/^\d+(?:[.,]\d+)?\s*(?:(?:קילו|ק"ג|ק״ג|קג|גרם|ליטר|מ"ל|מ״ל|מל|חבילות|חבילת|אריזות|אריזת|בקבוקי|בקבוקים|בקבוק|קרטוני|קרטון|קופסאות|קופסת|שקיות|שקית|יחידות|מארז|מארזי)\s+)?(.+)$/);
  if (mNum && mNum[1].trim().length >= 2) s = mNum[1].trim();
  else {
    const mHeb = s.match(/^(?:אחד|אחת|שני|שתי|שניים|שתיים|שלוש|שלושה|ארבע|ארבעה|חמש|חמישה|שש|שישה|שבע|שבעה|שמונה|תשע|תשעה|עשר|עשרה|חצי\s+קילו|קילו)\s+(?:(?:קילו|ק"ג|ק״ג|ליטר|חבילות|חבילת|אריזות|בקבוקי|קרטוני|קופסאות|שקיות|יחידות)\s+)?(.+)$/);
    if (mHeb && mHeb[1].trim().length >= 2) s = mHeb[1].trim();
  }
  return s;
}

export function makeShopStatId(title = '') {
  const clean = String(title || '').trim().toLowerCase().replace(/\s+/g, ' ');
  let h = 2166136261;
  for (let i = 0; i < clean.length; i++) {
    h ^= clean.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 'st_' + (h >>> 0).toString(36);
}

export function normShopStat(raw = {}, keyFallback = '') {
  const title = String(raw.title || '').trim();
  const id = raw.id || keyFallback || makeShopStatId(title || 'item');
  return {
    id,
    title: title || 'פריט',
    icon: raw.icon && String(raw.icon).trim() ? String(raw.icon).trim() : guessShoppingIcon(title),
    count: Math.max(0, Math.round(Number(raw.count) || 0)),
    lastBoughtAt: raw.lastBoughtAt || raw.updatedAt || new Date().toISOString(),
    hidden: Boolean(raw.hidden),
    updatedAt: raw.updatedAt || new Date().toISOString()
  };
}

export function rankSmartRegulars(statsMap = {}, excludeLowerSet = new Set(), nowMs = Date.now(), minCount = 1) {
  const list = [];
  for (const st of Object.values(statsMap || {})) {
    if (!st || st.hidden || !st.title || (st.count || 0) < minCount) continue;
    const low = st.title.trim().toLowerCase();
    const base = stripLeadingShoppingQty(low);
    if (excludeLowerSet.has(low) || (base && excludeLowerSet.has(base))) continue;
    const ts = Date.parse(st.lastBoughtAt || st.updatedAt || '') || 0;
    const ageDays = ts > 0 ? Math.max(0, (nowMs - ts) / 86400000) : 999;
    const recencyBonus = ageDays <= 7 ? 26 : ageDays <= 21 ? 16 : ageDays <= 60 ? 8 : 2;
    const score = Math.min(st.count, 25) * 18 + recencyBonus;
    list.push({ ...st, score, ts });
  }
  list.sort((a, b) => b.score - a.score || b.ts - a.ts || a.title.localeCompare(b.title, 'he'));
  return list.slice(0, 14);
}

export function parseAutoExpenseAmount(rawAmount = '', explicitCurr = '') {
  const raw = String(rawAmount ?? '').trim();
  let currency = String(explicitCurr || '').trim().toUpperCase();
  if (currency && !TRIP_CURRENCIES[currency]) currency = '';

  if (!currency && raw) {
    const up = raw.toUpperCase();
    if (/[₪]|ש["״]?ח|ILS/.test(raw)) currency = 'ILS';
    else if (/€|EUR/.test(up)) currency = 'EUR';
    else if (/C\$|CAD/.test(up)) currency = 'CAD';
    else if (/A\$|AUD/.test(up)) currency = 'AUD';
    else if (/\$|USD/.test(up)) currency = 'USD';
    else if (/£|GBP/.test(up)) currency = 'GBP';
    else if (/CHF/.test(up)) currency = 'CHF';
    else if (/HUF|FT\b/.test(up)) currency = 'HUF';
    else if (/CZK|KČ/.test(up)) currency = 'CZK';
    else if (/PLN|ZŁ/.test(up)) currency = 'PLN';
    else if (/฿|THB/.test(up)) currency = 'THB';
    else if (/¥|JPY/.test(up)) currency = 'JPY';
    else if (/AED/.test(up)) currency = 'AED';
    else if (/₾|GEL/.test(up)) currency = 'GEL';
    else if (/₺|TRY/.test(up)) currency = 'TRY';
  }

  const m = raw.match(/(\d[\d\s.,]*\d|\d)/);
  let amount = 0;
  if (m) {
    let numStr = m[1].replace(/\s+/g, '');
    if (numStr.includes(',') && numStr.includes('.')) {
      if (numStr.lastIndexOf(',') > numStr.lastIndexOf('.')) {
        numStr = numStr.replace(/\./g, '').replace(',', '.');
      } else {
        numStr = numStr.replace(/,/g, '');
      }
    } else if (numStr.includes(',')) {
      const parts = numStr.split(',');
      if (parts.length === 2 && parts[1].length <= 2) {
        numStr = parts[0] + '.' + parts[1];
      } else {
        numStr = numStr.replace(/,/g, '');
      }
    }
    const parsed = parseFloat(numStr);
    if (Number.isFinite(parsed) && parsed > 0) {
      amount = Math.round((parsed + Number.EPSILON) * 100) / 100;
    }
  }

  return { amount, amountStr: amount > 0 ? String(amount) : '', currency };
}

export function classifyMerchantCategory(merchant = '', mode = 'home') {
  const s = String(merchant || '').toLowerCase();
  if (!s) return mode === 'trip' ? 'food' : 'shopping';

  if (mode === 'trip') {
    if (/(starbucks|costa|nero|coffee|cafe|bakery|zorbas|pandora|gelato|ice cream|pastry|espresso|קפה|מאפיה|גלידה|קונדיטוריה)/.test(s)) return 'coffee';
    if (/(hotel|leonardo|hilton|marriott|booking|airbnb|hostel|resort|el al|elal|wizz|ryanair|aegean|israir|arkia|flight|מלון|טיסה|לינה)/.test(s)) return 'stay';
    if (/(zara|h&m|mango|nike|adidas|pull&bear|bershka|sephora|jumbo|mall|duty free|supermarket|lidl|alphamega|sclavenitis|carrefour|pharmacy|סופר|פארם|קניון|שופינג)/.test(s)) return 'shopping';
    if (/(uber|bolt|freenow|taxi|cab|metro|bus|train|trenitalia|italo|petrol|shell|eko|parking|sixt|hertz|avis|budget|europcar|rent a car|מונית|תחבורה|דלק|חניה|רכבת)/.test(s)) return 'transport';
    if (/(museum|ticket|tour|winery|vineyard|park|zoo|aquarium|cinema|theater|viator|getyourguide|מוזיאון|כרטיס|יקב|אטרקציה|סיור)/.test(s)) return 'attractions';
    if (/(restaurant|bistro|taverna|grill|steak|burger|pizza|sushi|bar|pub|wolt|foody|mcdonald|kfc|meat|masada|מסעדה|טברנה|אוכל|בר|שווארמה|פלאפל)/.test(s)) return 'food';
    return 'other';
  }

  if (/(סופר[- ]?פארם|super-?pharm|איקאה|ikea|אייס|ace|הום סנטר|מקס סטוק|פוקס הום|גולף אנד קו|כתר|זול סטוק|פארם|טמבור|ksp|ivory|אייבורי|bug|באג|pharmacy)/.test(s)) return 'home';
  if (/(אולם|גן אירועים|צלם|דיגיי|שמלה|חליפה|טבעות|רבנות|צהר|חתונה|פרחים|מגנטים)/.test(s)) return 'wedding';
  if (/(אל על|el al|elal|israir|arkia|wizz|ryanair|booking|airbnb|expedia|duty free|james richardson|hotel|מלון|צימר|נתב״ג|נתבג)/.test(s)) return 'trip';
  if (/(שופרסל|shufersal|רמי לוי|rami levy|יוחננוף|ויקטורי|אושר עד|חצי חינם|am:pm|ampm|טיב טעם|קשת טעמים|סופר|קצב|קצביה|מעדניה|מרקט|ירקן|butcher|supermarket|lidl|carrefour|alphamega|שוק)/.test(s)) return 'shopping';
  if (/(סונול|sonol|דור אלון|dor alon|פז|paz|דלק|delek|טן|ten|תדלוק|פנגו|pango|סלופארק|cellopark|כביש 6|ארנונה|חשמל|מים|ביטוח|פרטנר|סלקום|פלאפון|בזק|הוט|yes|רכבת|אגד|רב קו|fuel|petrol|parking)/.test(s)) return 'bills';
  return 'other';
}

export function parseCardHint(cardRaw = '', fallbackUser = 'ronen') {
  const s = String(cardRaw || '').toLowerCase();
  const me = fallbackUser === 'adi' ? 'adi' : 'ronen';
  if (!s) return { isJoint: false, isCash: false, paidBy: me };
  const isJoint = /(משותף|משותפת|joint|shared)/.test(s);
  const isCash = /(מזומן|cash)/.test(s);
  let paidBy = me;
  if (/(עדי|adi)/.test(s)) paidBy = 'adi';
  else if (/(רונן|ronen)/.test(s)) paidBy = 'ronen';
  return { isJoint, isCash, paidBy };
}

export const uid = (p = 'id') => `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
export const esc = (s = '') => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const safeUrl = (u = '') => /^https?:\/\//i.test(String(u || '').trim()) ? String(u).trim() : '';

export function isStandaloneMode() {
  return Boolean(window.navigator.standalone) || window.matchMedia('(display-mode: standalone)').matches;
}

export function isoFromDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function todayISO(offsetDays = 0) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + offsetDays);
  return isoFromDate(d);
}

export function addDaysISO(baseIso, offsetDays = 0) {
  const d = parseLocalDate(baseIso) || new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + offsetDays);
  return isoFromDate(d);
}

export function parseLocalDate(isoStr, timeStr = '') {
  if (!isoStr || !/^\d{4}-\d{2}-\d{2}$/.test(isoStr)) return null;
  const [y, m, d] = isoStr.split('-').map(Number);
  if (timeStr && /^\d{2}:\d{2}$/.test(timeStr)) {
    const [hh, mm] = timeStr.split(':').map(Number);
    return new Date(y, m - 1, d, hh, mm, 0, 0);
  }
  return new Date(y, m - 1, d, 23, 59, 0, 0);
}

export function formatRelativeHebTime(ts) {
  const n = Number(ts) || 0;
  if (!n) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - n) / 1000));
  if (diffSec < 60) return 'עכשיו';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `לפני ${mins} דק׳`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return hrs === 1 ? 'לפני שעה' : `לפני ${hrs} שע׳`;
  const days = Math.floor(hrs / 24);
  return days === 1 ? 'אתמול' : `לפני ${days} ימים`;
}

export function formatShortHebDate(isoStr) {
  if (!isoStr) return '';
  const d = parseLocalDate(isoStr);
  if (!d) return isoStr;
  const t0 = parseLocalDate(todayISO(0));
  const diff = Math.round((d - t0) / 86400000);
  if (diff === 0) return 'היום';
  if (diff === 1) return 'מחר';
  if (diff === -1) return 'אתמול';
  if (diff < -1) return `באיחור ${Math.abs(diff)} ימים`;
  if (diff <= 6) return `יום ${['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'][d.getDay()]}`;
  return `${d.getDate()}/${d.getMonth() + 1}`;
}

export function evalMathExpr(rawInput = '') {
  let s = String(rawInput ?? '').trim();
  if (!s) return { value: 0, isExpr: false, valid: false, error: '', hasTrailingOp: false };

  s = s.replace(/[₪€$£\s]+/g, '')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/[−–]/g, '-');

  s = s.replace(/\d[\d.,]*\d|\d/g, (tok) => {
    if (!tok.includes(',')) return tok;
    if (tok.includes('.')) {
      return tok.lastIndexOf(',') > tok.lastIndexOf('.')
        ? tok.replace(/\./g, '').replace(',', '.')
        : tok.replace(/,/g, '');
    }
    if (/^\d{1,3}(?:,\d{3})+$/.test(tok)) return tok.replace(/,/g, '');
    const parts = tok.split(',');
    if (parts.length === 2 && parts[1].length <= 2) return parts[0] + '.' + parts[1];
    return tok.replace(/,/g, '');
  });

  if (!s) return { value: 0, isExpr: false, valid: false, error: '', hasTrailingOp: false };

  const isExpr = /[+\-*/]/.test(s.replace(/^-/, ''));
  const hasTrailingOp = /[+\-*/]$/.test(s);

  if (!/^[0-9.+\-*/]+$/.test(s)) {
    return { value: 0, isExpr, valid: false, error: 'תו לא חוקי בסכום', hasTrailingOp };
  }

  const trimmed = s.replace(/[+\-*/]+$/, '');
  if (!trimmed) return { value: 0, isExpr, valid: false, error: '', hasTrailingOp };

  const tokens = [];
  let numBuf = '';
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if ((ch >= '0' && ch <= '9') || ch === '.') {
      numBuf += ch;
    } else if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      if (numBuf === '' && ch === '-' && (tokens.length === 0 || typeof tokens[tokens.length - 1] === 'string')) {
        numBuf = '-';
      } else {
        if (numBuf === '' || numBuf === '-' || numBuf === '.' || numBuf === '-.') {
          return { value: 0, isExpr, valid: false, error: 'ביטוי לא תקין', hasTrailingOp };
        }
        if (numBuf.split('.').length > 2) {
          return { value: 0, isExpr, valid: false, error: 'פורמט מספר לא תקין', hasTrailingOp };
        }
        const parsedNum = Number(numBuf);
        if (!Number.isFinite(parsedNum)) {
          return { value: 0, isExpr, valid: false, error: 'מספר לא תקין', hasTrailingOp };
        }
        tokens.push(parsedNum);
        tokens.push(ch);
        numBuf = '';
      }
    }
  }

  if (numBuf !== '') {
    if (numBuf === '-' || numBuf === '.' || numBuf === '-.' || numBuf.split('.').length > 2) {
      return { value: 0, isExpr, valid: false, error: numBuf === '.' ? '' : 'פורמט מספר לא תקין', hasTrailingOp };
    }
    const parsedNum = Number(numBuf);
    if (!Number.isFinite(parsedNum)) {
      return { value: 0, isExpr, valid: false, error: 'מספר לא תקין', hasTrailingOp };
    }
    tokens.push(parsedNum);
  } else if (tokens.length > 0 && typeof tokens[tokens.length - 1] === 'string') {
    tokens.pop();
  }

  if (!tokens.length) return { value: 0, isExpr, valid: false, error: '', hasTrailingOp };

  const pass1 = [tokens[0]];
  for (let i = 1; i < tokens.length; i += 2) {
    const op = tokens[i];
    const rhs = tokens[i + 1];
    if (rhs === undefined) break;
    if (op === '*') {
      pass1[pass1.length - 1] = pass1[pass1.length - 1] * rhs;
    } else if (op === '/') {
      if (rhs === 0) return { value: 0, isExpr, valid: false, error: 'לא ניתן לחלק ב-0', hasTrailingOp };
      pass1[pass1.length - 1] = pass1[pass1.length - 1] / rhs;
    } else {
      pass1.push(op, rhs);
    }
  }

  let acc = pass1[0];
  for (let i = 1; i < pass1.length; i += 2) {
    const op = pass1[i];
    const rhs = pass1[i + 1];
    if (rhs === undefined) break;
    if (op === '+') acc += rhs;
    else if (op === '-') acc -= rhs;
  }

  if (!Number.isFinite(acc)) return { value: 0, isExpr, valid: false, error: 'חישוב לא תקין', hasTrailingOp };

  const rounded = Math.round((acc + (acc >= 0 ? Number.EPSILON : -Number.EPSILON)) * 100) / 100;
  if (rounded <= 0) {
    return { value: rounded, isExpr, valid: false, error: isExpr ? `תוצאה ${rounded} (חייב להיות גדול מ-0)` : '', hasTrailingOp };
  }
  return { value: rounded, isExpr, valid: true, error: '', hasTrailingOp };
}

export function applyCalcAction(rawStr, op) {
  const s = String(rawStr ?? '').trim();
  if (op === 'half') {
    const ev = evalMathExpr(s);
    if (!ev.valid) return s;
    return String(Math.round(((ev.value / 2) + Number.EPSILON) * 100) / 100);
  }
  if (op === 'eq') {
    const ev = evalMathExpr(s);
    if (!ev.valid) return s;
    return String(ev.value);
  }
  const cleaned = s.replace(/[+\-*/×÷−–\s]+$/, '');
  if (!cleaned) return '';
  const visualOp = op === '*' ? '×' : op === '/' ? '÷' : op === '-' ? '−' : '+';
  return cleaned + visualOp;
}

export function formatILS(agorot, showSign = false) {
  const abs = Math.abs(Math.round(agorot || 0));
  const val = (abs / 100).toLocaleString('he-IL', {
    minimumFractionDigits: abs % 100 ? 2 : 0,
    maximumFractionDigits: 2
  });
  const sign = showSign ? (agorot > 0 ? '+' : agorot < 0 ? '-' : '') : (agorot < 0 ? '-' : '');
  return `${sign}₪${val}`;
}

export function normTask(raw = {}, actor = 'ronen') {
  const done = Boolean(raw.done || raw.status === 'done');
  return {
    id: raw.id || uid('t'),
    title: String(raw.title || 'משימה חדשה').trim(),
    category: CATEGORIES[raw.category] ? raw.category : 'other',
    assignee: USERS[raw.assignee] ? raw.assignee : 'both',
    priority: PRIORITIES[raw.priority] ? raw.priority : 'medium',
    done,
    pinned: Boolean(raw.pinned),
    dueDate: raw.dueDate || '',
    dueTime: raw.dueTime || '',
    remindLead: raw.remindLead !== undefined ? Number(raw.remindLead) : 1,
    estimatedBudget: Number(raw.estimatedBudget) || 0,
    notes: String(raw.notes || '').trim(),
    link: String(raw.link || '').trim(),
    reaction: raw.reaction || '',
    subtasks: Array.isArray(raw.subtasks)
      ? raw.subtasks.map(s => ({ id: s.id || uid('s'), title: String(s.title || '').trim(), done: Boolean(s.done) })).filter(s => s.title)
      : [],
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
    tripId: String(raw.tripId || ''),
    completedAt: done ? (raw.completedAt || raw.updatedAt || new Date().toISOString()) : null,
    completedBy: done ? (raw.completedBy || actor) : null
  };
}

export function normExpense(raw = {}) {
  const amountAgorot = Math.max(0, Math.round(Number(raw.amountAgorot ?? (Number(raw.amount || 0) * 100)) || 0));
  const paymentMethod = raw.paymentMethod === 'joint_card' ? 'joint_card' : 'personal';
  const paidBy = raw.paidBy === 'adi' ? 'adi' : 'ronen';
  const splitType = ['equal', 'for_other', 'custom', 'settlement', 'to_joint', 'joint_transfer'].includes(raw.splitType)
    ? raw.splitType : 'equal';

  let ronenShareAgorot = 0;
  let adiShareAgorot = 0;

  if (splitType === 'equal') {
    adiShareAgorot = Math.floor(amountAgorot / 2);
    ronenShareAgorot = amountAgorot - adiShareAgorot;
  } else if (splitType === 'for_other') {
    if (paidBy === 'ronen') adiShareAgorot = amountAgorot;
    else ronenShareAgorot = amountAgorot;
  } else if (splitType === 'custom') {
    ronenShareAgorot = Math.min(amountAgorot, Math.max(0, Math.round(Number(raw.ronenShareAgorot) || 0)));
    adiShareAgorot = amountAgorot - ronenShareAgorot;
  }

  const defaultTitle = splitType === 'to_joint'
    ? 'התקבל להעברה למשותף'
    : splitType === 'joint_transfer'
    ? 'הועבר לחשבון המשותף'
    : splitType === 'settlement'
    ? 'העברת התחשבנות'
    : 'הוצאה';

  return {
    id: raw.id || uid('exp'),
    title: String(raw.title || defaultTitle).trim(),
    amountAgorot,
    originalAmount: Number(raw.originalAmount) || (amountAgorot / 100),
    currency: ['ILS', 'EUR', 'USD'].includes(raw.currency) ? raw.currency : 'ILS',
    rateUsed: Number(raw.rateUsed) || 1,
    paymentMethod: (splitType === 'to_joint' || splitType === 'joint_transfer') ? 'personal' : paymentMethod,
    paidBy,
    splitType,
    ronenShareAgorot,
    adiShareAgorot,
    category: CATEGORIES[raw.category] ? raw.category : 'other',
    date: raw.date || todayISO(0),
    linkedTaskId: raw.linkedTaskId || '',
    notes: String(raw.notes || '').trim(),
    createdBy: raw.createdBy === 'adi' ? 'adi' : 'ronen',
    updatedAt: raw.updatedAt || new Date().toISOString()
  };
}


export const CAL_START_MIN = 360;  // 06:00
export const CAL_END_MIN = 1410;   // 23:30
export const CAL_SPAN_MIN = CAL_END_MIN - CAL_START_MIN;
export const CAL_ANCHORS = [
  { label: '08:00', short: '08', min: 480 },
  { label: '12:00', short: '12', min: 720 },
  { label: '17:00', short: '17', min: 1020 }
];
export const HEB_DOW_SHORT = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
export const HEB_DOW_FULL = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
export const HEB_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];

export const CAL_CATEGORIES = {
  doctor: { id: 'doctor', label: 'רופא / תור',    icon: '🩺' },
  work:   { id: 'work',   label: 'עבודה / מאוחר', icon: '💼' },
  social: { id: 'social', label: 'יציאה / חברים', icon: '🥂' },
  family: { id: 'family', label: 'משפחה',         icon: '🏡' },
  errand: { id: 'errand', label: 'סידור / פגישה', icon: '📌' },
  other:  { id: 'other',  label: 'כללי',          icon: '✨' }
};

export const DEFAULT_WORK_SCHEDULES = {
  ronen: {
    id: 'ronen',
    enabled: true,
    days: {
      0: [{ start: '08:00', end: '17:00' }],
      1: [{ start: '08:00', end: '17:00' }],
      2: [{ start: '08:00', end: '17:00' }],
      3: [{ start: '08:00', end: '17:00' }],
      4: [{ start: '08:00', end: '17:00' }],
      5: [],
      6: []
    }
  },
  adi: {
    id: 'adi',
    enabled: true,
    days: {
      0: [{ start: '08:00', end: '16:00' }],
      1: [{ start: '08:00', end: '16:00' }],
      2: [{ start: '08:00', end: '16:00' }],
      3: [{ start: '08:00', end: '16:00' }],
      4: [{ start: '08:00', end: '16:00' }],
      5: [],
      6: []
    }
  }
};

export function timeToMin(hhmm = '') {
  const m = String(hhmm || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  if (h < 0 || h > 23 || mi < 0 || mi > 59) return null;
  return h * 60 + mi;
}

export function minToTime(mins) {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(mins)));
  return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
}

export function normCalendarEvent(raw = {}, actor = 'ronen') {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.date || '')) ? String(raw.date) : todayISO(0);
  const endDate = (/^\d{4}-\d{2}-\d{2}$/.test(String(raw.endDate || '')) && String(raw.endDate) >= date)
    ? String(raw.endDate) : date;
  const startTime = /^\d{2}:\d{2}$/.test(String(raw.startTime || '')) ? String(raw.startTime) : '';
  const rawEnd = /^\d{2}:\d{2}$/.test(String(raw.endTime || '')) ? String(raw.endTime) : '';
  const allDay = raw.allDay !== undefined ? Boolean(raw.allDay) : !startTime;
  const sMin = timeToMin(startTime);
  const eMin = timeToMin(rawEnd);
  const endTime = (!allDay && sMin !== null)
    ? (eMin !== null && eMin > sMin ? rawEnd : minToTime(Math.min(23 * 60 + 59, sMin + 60)))
    : '';

  return {
    id: raw.id || uid('ev'),
    title: String(raw.title || 'אירוע חדש').trim(),
    who: USERS[raw.who] ? raw.who : 'both',
    date,
    endDate,
    allDay,
    startTime: allDay ? '' : startTime,
    endTime: allDay ? '' : endTime,
    category: CAL_CATEGORIES[raw.category] ? raw.category : 'other',
    location: String(raw.location || '').trim(),
    notes: String(raw.notes || '').trim(),
    createdBy: USERS[raw.createdBy] ? raw.createdBy : actor,
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString()
  };
}

export function normWorkSchedule(raw = {}, partnerId = 'ronen') {
  const def = DEFAULT_WORK_SCHEDULES[partnerId] || DEFAULT_WORK_SCHEDULES.ronen;
  const days = {};
  for (let d = 0; d < 7; d++) {
    const src = raw?.days?.[d] ?? raw?.days?.[String(d)];
    if (Array.isArray(src)) {
      days[d] = src
        .map(b => ({
          start: /^\d{2}:\d{2}$/.test(String(b?.start || '')) ? String(b.start) : '',
          end: /^\d{2}:\d{2}$/.test(String(b?.end || '')) ? String(b.end) : ''
        }))
        .filter(b => {
          const sm = timeToMin(b.start), em = timeToMin(b.end);
          return sm !== null && em !== null && em > sm;
        })
        .slice(0, 3);
    } else {
      days[d] = (def.days[d] || []).map(b => ({ ...b }));
    }
  }
  return {
    id: partnerId,
    enabled: raw?.enabled !== undefined ? Boolean(raw.enabled) : true,
    days,
    updatedAt: raw?.updatedAt || new Date().toISOString()
  };
}
