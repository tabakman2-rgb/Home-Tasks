// Pulse Duo v7.4.1
import {
KEYS, USERS, isoFromDate, todayISO, addDaysISO, parseLocalDate, formatShortHebDate,
formatILS, esc, uid
} from './constants.js';
import { FeedbackEngine } from './engines.js';
import { GeminiAIEngine, AI_PROVIDERS } from './nlp-ai.js';
export function installLazyVouchersVision(app, deps) {
if (!app || app._v70LazyVouchersInstalled) return;
app._v70LazyVouchersInstalled = true;
const Proto = Object.getPrototypeOf(app);
const {
V65_VERSION, VOUCHERS_LS_KEY, PENDING_MEDIA_LS_KEY, MEDIA_CACHE_NAME,
VOUCHER_ARCHIVE_RETENTION_DAYS, normVoucher, buildV681FirebaseRules, fetchWithTimeout,
getVoucherPrimaryName, getVoucherDesc, getVoucherFullLabel, getVoucherMerchantKey,
getVoucherExpiryInfo
} = deps;
const splitIsoDateParts = (iso = '') => {
const s = String(iso || '').trim();
if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
return { y: s.slice(0, 4), m: s.slice(5, 7), d: s.slice(8, 10) };
}
return { y: '', m: '', d: '' };
};
const assembleSplitDate = (dayRaw = '', monthRaw = '', yearRaw = '') => {
const dStr = String(dayRaw || '').replace(/\D/g, '');
const mStr = String(monthRaw || '').replace(/\D/g, '');
const yStr = String(yearRaw || '').replace(/\D/g, '');
if (!dStr && !mStr && !yStr) return { ok: true, iso: '' };
if (!dStr || !mStr || !yStr) {
return { ok: false, error: 'מלא יום, חודש ושנה לתאריך התוקף (או השאר הכל ריק)' };
}
const d = parseInt(dStr, 10);
const m = parseInt(mStr, 10);
let y = parseInt(yStr, 10);
if (yStr.length === 2) y += 2000;
if (!Number.isFinite(d) || !Number.isFinite(m) || !Number.isFinite(y) || y < 2020 || y > 2099 || m < 1 || m > 12 || d < 1 || d > 31) {
return { ok: false, error: 'תאריך תוקף לא תקין — בדוק יום, חודש ושנה' };
}
const dt = new Date(y, m - 1, d);
if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) {
return { ok: false, error: `התאריך ${d}/${m}/${y} לא קיים בלוח השנה` };
}
return { ok: true, iso: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` };
};
const getAllSavedAIKeys = () => {
const keys = { ...(app.aiKeys || {}) };
try {
const ls = JSON.parse(localStorage.getItem(KEYS.AI_KEYS) || 'null');
if (ls && typeof ls === 'object') {
for (const p of ['gemini', 'groq', 'openrouter']) {
if (!keys[p] && ls[p]) keys[p] = String(ls[p]).trim();
}
}
if (!keys.gemini) {
const leg = localStorage.getItem(KEYS.GEMINI_KEY);
if (leg && leg.trim()) keys.gemini = leg.trim();
}
} catch {}
return {
gemini: String(keys.gemini || '').trim(),
groq: String(keys.groq || '').trim(),
openrouter: String(keys.openrouter || '').trim()
};
};
const HEB_MONTH_MAP = {
'ינואר': 1, 'ינו': 1, 'january': 1, 'jan': 1,
'פברואר': 2, 'פבר': 2, 'february': 2, 'feb': 2,
'מרץ': 3, 'מרס': 3, 'march': 3, 'mar': 3,
'אפריל': 4, 'אפר': 4, 'april': 4, 'apr': 4,
'מאי': 5, 'may': 5,
'יוני': 6, 'יונ': 6, 'june': 6, 'jun': 6,
'יולי': 7, 'יול': 7, 'july': 7, 'jul': 7,
'אוגוסט': 8, 'אוג': 8, 'august': 8, 'aug': 8,
'ספטמבר': 9, 'ספט': 9, 'september': 9, 'sep': 9, 'sept': 9,
'אוקטובר': 10, 'אוק': 10, 'october': 10, 'oct': 10,
'נובמבר': 11, 'נוב': 11, 'november': 11, 'nov': 11,
'דצמבר': 12, 'דצמ': 12, 'december': 12, 'dec': 12
};
const VOUCHER_CLUB_PLATFORMS = [
'ביחד בשבילך', 'מועדון טוב', 'הייטקזון', 'hitechzone', 'htzone',
'בהצדעה', 'מועדון חבר', 'הסתדרות המורים', 'אשמורת', 'הוט צרכנות',
'לאומי גודיז', 'goodies', 'פיס פלוס', 'פועלים וונדר', 'wonder',
'ישראכרט', 'כאל', 'cal', 'מקס', 'max', 'אמריקן אקספרס',
'נופשונית', 'אקסטרה', 'easy2give', 'הסתדרות', 'מועדון שלך', 'שלך'
];
const KNOWN_IL_MERCHANTS = [
'BuyMe', 'ביי מי', 'תו הזהב', 'Dream Card', 'דרים קארד', 'LoveCard', 'LoveGift', 'Multipass',
'ארומה', 'Aroma', 'רולדין', 'Roladin', 'גולף', 'Golf', 'פוקס', 'Fox', 'פוקס הום', 'Fox Home',
'קסטרו', 'Castro', 'זארה', 'Zara', 'טרמינל X', 'Terminal X', 'רנואר', 'Renuar', 'הודיז', 'Hoodies',
'אמריקן איגל', 'American Eagle', 'תמנון', 'שילב', 'ללין', 'Laline', 'סבון', 'Sabon',
'סופר פארם', 'Super-Pharm', 'Be', 'שופרסל', 'רמי לוי', 'יוחננוף', 'אושר עד', 'קרפור', 'Carrefour',
'ויקטורי', 'חצי חינם', 'טיב טעם', 'AM:PM', 'אלונית', 'מנטה', 'ילו', 'Yellow',
'וולט', 'Wolt', 'תן ביס', '10bis', 'סיבוס', 'Cibus',
'מקדונלדס', 'McDonald', 'בורגר ראנץ', 'BBB', 'מוזס', 'Moses', 'בלאק', 'Black',
'ג׳פניקה', 'גפניקה', 'Japanika', 'ריבר', 'River', 'ג׳ירף', 'Giraffe', 'מינה טומיי',
'דומינוס', 'Domino', 'פיצה האט', 'Pizza Hut', 'קפה גרג', 'גרג', 'קפה קפה', 'לנדוור', 'ארקפה', 'בנדיקט',
'גולדה', 'Golda', 'אניטה', 'רביבה וסיליה', 'לחמים', 'מאפה נאמן',
'איקאה', 'IKEA', 'הום סנטר', 'ACE', 'אייס', 'KSP', 'אייבורי', 'Ivory', 'באג', 'Bug',
'מחסני חשמל', 'שקם אלקטריק', 'א.ל.מ', 'המשביר', 'סטימצקי', 'צומת ספרים', 'מגנוליה', 'פנדורה',
'מגה ספורט', 'דקטלון', 'Decathlon', 'נייקי', 'Nike', 'אדידס', 'Adidas', 'פוט לוקר',
'סינמה סיטי', 'פלאנט', 'יס פלאנט', 'מובילנד', 'הוט סינמה', 'לב',
'ישרוטל', 'פתאל', 'דן', 'בראון', 'ספא'
];
const cleanVoucherTextNoise = (s = '') =>
String(s || '').replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
const lastDayOfMonth = (y, m) => new Date(y, m, 0).getDate();
const parseFlexibleIsraeliDate = (rawInput = '', allowShortMY = true) => {
const s = cleanVoucherTextNoise(rawInput);
if (!s) return '';
let m = s.match(/(?:^|\D)(20\d{2})[./-](\d{1,2})[./-](\d{1,2})(?:\D|$)/);
if (m) {
let [, y, mo, d] = m;
if (Number(mo) > 12 && Number(d) <= 12) [mo, d] = [d, mo];
const chk = assembleSplitDate(d, mo, y);
if (chk.ok && chk.iso) return chk.iso;
}
m = s.match(/(?:^|\D)(\d{1,2})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{2,4})(?:\D|$)/);
if (m) {
let [, d, mo, y] = m;
if (Number(mo) > 12 && Number(d) <= 12) [d, mo] = [mo, d];
const chk = assembleSplitDate(d, mo, y);
if (chk.ok && chk.iso) return chk.iso;
}
const low = s.toLowerCase();
for (const [monName, monNum] of Object.entries(HEB_MONTH_MAP)) {
if (!low.includes(monName)) continue;
const escMon = monName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const r1 = new RegExp(`(\\d{1,2})\\s*(?:ב)?${escMon}[׳'.,]*\\s*(20\\d{2}|\\d{2})`, 'i');
const r2 = new RegExp(`${escMon}[׳'.,]*\\s*(\\d{1,2})[,\\s]+(20\\d{2}|\\d{2})`, 'i');
const r3 = new RegExp(`(?:ב)?${escMon}[׳'.,]*\\s*(20\\d{2})`, 'i');
const m1 = low.match(r1);
if (m1) {
const chk = assembleSplitDate(m1[1], String(monNum), m1[2]);
if (chk.ok && chk.iso) return chk.iso;
}
const m2 = low.match(r2);
if (m2) {
const chk = assembleSplitDate(m2[1], String(monNum), m2[2]);
if (chk.ok && chk.iso) return chk.iso;
}
const m3 = low.match(r3);
if (m3) {
const yNum = Number(m3[1]);
const chk = assembleSplitDate(String(lastDayOfMonth(yNum, monNum)), String(monNum), String(yNum));
if (chk.ok && chk.iso) return chk.iso;
}
}
m = s.match(/(?:^|\D)(\d{1,2})\s*[./-]\s*(20\d{2})(?:\D|$)/) ||
(allowShortMY ? s.match(/(?:^|\D)(\d{1,2})\s*[./-]\s*(\d{2})(?!\s*(?:₪|ש["״]?ח|שקל))(?:\D|$)/) : s.match(/(?:^|\D)(\d{1,2})\s*[/\-]\s*(\d{2})(?!\s*(?:₪|ש["״]?ח|שקל))(?:\D|$)/));
if (m) {
const moNum = parseInt(m[1], 10);
let yNum = parseInt(m[2], 10);
if (m[2].length === 2) yNum += 2000;
if (moNum >= 1 && moNum <= 12 && yNum >= 2024 && yNum <= 2045) {
const chk = assembleSplitDate(String(lastDayOfMonth(yNum, moNum)), String(moNum), String(yNum));
if (chk.ok && chk.iso) return chk.iso;
}
}
return '';
};
const NON_EXPIRY_DATE_RE = /(תאריך\s*(?:רכישה|קני[הי]ה|הזמנה|הנפקה|הפקה|קבלה|חשבונית|שליחה|יצירה|עסקה|חיוב|תשלום|מימוש)|נרכש(?:ה)?\s*ב|נקנ(?:ה|תה)\s*ב|הוזמנ(?:ה)?\s*ב|הופק(?:ה)?\s*ב|הונפק(?:ה)?\s*ב|נוצר(?:ה)?\s*ב|נשלח(?:ה)?\s*ב|התקבל(?:ה)?\s*ב|מומש(?:ה)?\s*ב|ממומש(?:ה)?\s*ב|מועד\s*(?:רכישה|הזמנה|עסקה|חיוב|ביטול)|ניתן\s*לביטול|ביטול\s*(?:חינם|הזמנה|עסקה)?\s*עד|החזר\s*עד|purchase\s*date|order\s*date|bought\s*(?:on|at)|issued(?:\s*on)?|issue\s*date|invoice\s*date|receipt\s*date|sent\s*(?:on|at)|created\s*(?:on|at)|transaction\s*date|cancel(?:lation)?\s*(?:by|until|before)|refund\s*(?:by|until)|redeemed\s*on)/i;
const PURCHASE_OR_ISSUE_RE = /(תאריך\s*(?:רכישה|קני[הי]ה|הזמנה|הנפקה|הפקה|קבלה|חשבונית|עסקה|תשלום)|נרכש(?:ה)?\s*ב|נקנ(?:ה|תה)\s*ב|הוזמנ(?:ה)?\s*ב|הופק(?:ה)?\s*ב|הונפק(?:ה)?\s*ב|מועד\s*(?:רכישה|הזמנה|עסקה)|purchase\s*date|order\s*date|bought\s*(?:on|at)|issued(?:\s*on)?|issue\s*date|invoice\s*date|receipt\s*date)/i;
const CANCEL_DEADLINE_RE = /(ניתן\s*לביטול|ביטול\s*(?:חינם|הזמנה|עסקה)?\s*עד|מועד\s*ביטול|החזר\s*עד|cancel(?:lation)?\s*(?:by|until|before)|refund\s*(?:by|until))/i;
const START_ONLY_DATE_RE = /(?:(?:ב?תוקף|תקף|למימוש)\s*מ(?:\-|\s*תאריך|\s*\d)|החל\s*מ(?:\-|\s*תאריך|\s*\d)|valid\s*from|effective\s*from|starts?\s*(?:on|from))/i;
const NO_EXPIRY_RE = /(ללא\s*(?:הגבלת\s*)?(?:תוקף|זמן)|אין\s*(?:הגבלת\s*)?תוקף|לא\s*פג\s*תוקף|ללא\s*תאריך\s*תפוגה|no\s*expir|never\s*expires|unlimited\s*validity)/i;
const STRICT_EXPIRY_RE = /(?:(?:ב?תוקף|תקף)\s*(?:עד|למימוש\s*עד|[:\-])|תוקף\s*(?:השובר|הקופון|הכרטיס|הגיפט|מימוש)?\s*[:\-]|למימוש\s*עד|ניתן\s*למימוש\s*עד|עד\s*(?:ל?תאריך|ל?יום|ה?תאריך)|פג\s*תוקף|פג\s*ב|סיום\s*תוקף|מועד\s*פקיע|תפוגה|valid\s*(?:until|thru|through|to|by)|expir(?:es|y|ation)|exp\.?\s*[:\-]|use\s*by|redeem\s*by)/i;
const MONETARY_VOUCHER_RE = /(שווי(?:\s*השובר)?|גיפט\s*קארד|gift\s*card|תו\s*קני[הי]ה|תו\s*הזהב|dream\s*card|דרים\s*קארד|buyme\s*all|יתרה\s*למימוש|סכום\s*למימוש|למימוש\s*בסך|טעינה|שובר\s*כספי|שובר\s*בסך|שובר\s*בשווי|זכאות\s*למימוש\s*בסך|כרטיס\s*מתנה\s*בסך)/i;
const ITEM_VOUCHER_RE = /(שם\s*המוצר|כמות\s+סה["״]?כ|מארז|סופגניות|ארוחת\s*בוקר|ארוחה\s*זוגית|קפה\s*ומאפה|כרטיס(?:י|ים)?\s*(?:קולנוע|סרט|כניסה|הצגה|מופע)|עיסוי|ספא\s*זוגי|פופקורן|המבורגר|פיצה\s*משפחתית|מנה\s*עיקרית|שובר\s*מוצר|ביטול\s*הזמנה|פרטי\s*הזמנה)/i;
const addRelativeDurationToIso = (baseIso = '', amount = 0, unit = '') => {
if (!/^\d{4}-\d{2}-\d{2}$/.test(baseIso) || !(amount > 0)) return '';
const y0 = parseInt(baseIso.slice(0, 4), 10);
const m0 = parseInt(baseIso.slice(5, 7), 10);
const d0 = parseInt(baseIso.slice(8, 10), 10);
let y = y0, m = m0, d = d0;
if (unit === 'years') {
y += amount;
d = Math.min(d, lastDayOfMonth(y, m));
} else if (unit === 'months') {
const totalM = (y * 12 + (m - 1)) + amount;
y = Math.floor(totalM / 12);
m = (totalM % 12) + 1;
d = Math.min(d, lastDayOfMonth(y, m));
} else if (unit === 'weeks') {
return addDaysISO(baseIso, amount * 7);
} else if (unit === 'days') {
return addDaysISO(baseIso, amount);
} else {
return '';
}
if (y < 2024 || y > 2050) return '';
return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};
const parseRelativeValidityPeriod = (text = '', requireContext = true) => {
const s = cleanVoucherTextNoise(text);
if (!s) return null;
if (requireContext && !/(תוקף|בתוקף|תקף|למימוש|מיום\s*(?:ה?רכישה|ה?הנפקה|ה?הזמנה|ה?קני[הי]ה)|valid\s*for|expires?\s*(?:in|after)|from\s*(?:purchase|issue|order))/i.test(s)) {
return null;
}
const stripped = s.replace(/(?:ניתן\s*לביטול|ביטול\s*(?:עסקה|הזמנה)?|החזר)[^.,;\n]{0,45}/gi, ' ');
let m = stripped.match(/(?:ל\-?|למשך\s*|עד\s*|for\s*|in\s*|after\s*)?(\d{1,3})\s*(שנים|שנה|שנות|חודשים|חודש|שבועות|שבוע|ימים|יום|years?|yrs?|months?|mos?|weeks?|days?)\b/i);
if (m) {
const n = parseInt(m[1], 10);
const uRaw = m[2].toLowerCase();
let unit = '';
if (/^(שנ|year|yr)/.test(uRaw)) unit = 'years';
else if (/^(חוד|month|mo)/.test(uRaw)) unit = 'months';
else if (/^(שבוע|week)/.test(uRaw)) unit = 'weeks';
else if (/^(ימי|יום|day)/.test(uRaw)) unit = 'days';
const maxAllow = unit === 'years' ? 10 : unit === 'months' ? 120 : unit === 'weeks' ? 260 : 3650;
if (unit && n >= 1 && n <= maxAllow) {
return { amount: n, unit, label: `${n} ${m[2]}` };
}
}
if (/חצי\s*שנה/.test(stripped)) return { amount: 6, unit: 'months', label: 'חצי שנה' };
if (/שנתיים/.test(stripped)) return { amount: 2, unit: 'years', label: 'שנתיים' };
if (/(?:שנה\s*אחת|לשנה(?:\s|$|[.,])|תוקף\s*לשנה|one\s*year|1\s*year)/i.test(stripped)) return { amount: 1, unit: 'years', label: 'שנה' };
if (/חודשיים/.test(stripped)) return { amount: 2, unit: 'months', label: 'חודשיים' };
if (/(?:חודש\s*אחד|לחודש(?:\s|$|[.,])|one\s*month)/i.test(stripped)) return { amount: 1, unit: 'months', label: 'חודש' };
if (/שבועיים/.test(stripped)) return { amount: 2, unit: 'weeks', label: 'שבועיים' };
return null;
};
const extractExpiryDateFromClause = (rawClause = '') => {
const s = cleanVoucherTextNoise(rawClause);
if (!s || NO_EXPIRY_RE.test(s) || CANCEL_DEADLINE_RE.test(s)) return '';
const endKw = s.match(/(?:למימוש\s*עד|בתוקף\s*עד|תוקף\s*עד|עד\s*(?:ל?תאריך|ל?יום)?|valid\s*(?:until|thru|through|to|by)|use\s*by|redeem\s*by|until|thru|through)\s*[:\-]?\s*(.+)$/i);
if (endKw && endKw[1]) {
const dEnd = parseFlexibleIsraeliDate(endKw[1]);
if (dEnd) return dEnd;
}
const rangeM = s.match(/(\d{1,2}\s*[./-]\s*\d{1,2}\s*[./-]\s*\d{2,4})\s*[-–—]\s*(\d{1,2}\s*[./-]\s*\d{1,2}\s*[./-]\s*\d{2,4})/);
if (rangeM && rangeM[2]) {
const d2 = parseFlexibleIsraeliDate(rangeM[2]);
if (d2) return d2;
}
if (START_ONLY_DATE_RE.test(s)) return '';
if (NON_EXPIRY_DATE_RE.test(s) && !STRICT_EXPIRY_RE.test(s)) return '';
if (STRICT_EXPIRY_RE.test(s)) {
const idx = s.search(STRICT_EXPIRY_RE);
return parseFlexibleIsraeliDate(s.slice(Math.max(0, idx)));
}
return parseFlexibleIsraeliDate(s);
};
const extractNonExpiryDatesFromRawText = (rawText = '') => {
const lines = String(rawText || '').split(/\r?\n/).map(cleanVoucherTextNoise).filter(Boolean);
const nonExpiryDates = new Set();
let purchaseOrIssueDate = '';
for (let i = 0; i < lines.length; i++) {
const line = lines[i];
const isNonExp = NON_EXPIRY_DATE_RE.test(line) || (START_ONLY_DATE_RE.test(line) && !/(?:עד|until|thru|through)/i.test(line));
if (!isNonExp) continue;
const expIdx = line.search(STRICT_EXPIRY_RE);
const nonExpSlice = (expIdx > 0 && !CANCEL_DEADLINE_RE.test(line.slice(0, expIdx + 12)))
? line.slice(0, expIdx)
: line;
let d = parseFlexibleIsraeliDate(nonExpSlice, false);
if (!d && i + 1 < lines.length && !STRICT_EXPIRY_RE.test(lines[i + 1])) {
d = parseFlexibleIsraeliDate(lines[i + 1], false);
}
if (d) {
nonExpiryDates.add(d);
if (!purchaseOrIssueDate && PURCHASE_OR_ISSUE_RE.test(nonExpSlice)) {
purchaseOrIssueDate = d;
}
}
}
return { nonExpiryDates, purchaseOrIssueDate };
};
const rescueExpiryFromRawText = (rawText = '', knownPurchaseDate = '', relativeHint = '') => {
const lines = String(rawText || '').split(/\r?\n/).map(cleanVoucherTextNoise).filter(Boolean);
const { purchaseOrIssueDate } = extractNonExpiryDatesFromRawText(rawText);
const basePurchase = knownPurchaseDate || purchaseOrIssueDate;
for (let i = 0; i < lines.length; i++) {
const line = lines[i];
if (!STRICT_EXPIRY_RE.test(line)) continue;
if (CANCEL_DEADLINE_RE.test(line)) {
const cIdx = line.search(CANCEL_DEADLINE_RE);
const eIdx = line.search(STRICT_EXPIRY_RE);
if (Math.abs(cIdx - eIdx) < 22) continue;
}
const d1 = extractExpiryDateFromClause(line);
if (d1) return { expiryDate: d1, fromRelative: false, relativeLabel: '' };
if (i + 1 < lines.length && !NON_EXPIRY_DATE_RE.test(lines[i + 1]) && !CANCEL_DEADLINE_RE.test(lines[i + 1])) {
const dNext = extractExpiryDateFromClause(lines[i + 1]);
if (dNext) return { expiryDate: dNext, fromRelative: false, relativeLabel: '' };
}
}
const rel = parseRelativeValidityPeriod(relativeHint, false) || parseRelativeValidityPeriod(rawText, true);
if (rel && basePurchase) {
const calcIso = addRelativeDurationToIso(basePurchase, rel.amount, rel.unit);
if (calcIso) {
return { expiryDate: calcIso, fromRelative: true, relativeLabel: rel.label };
}
}
return { expiryDate: '', fromRelative: false, relativeLabel: rel ? rel.label : '' };
};
const isClubPlatformName = (name = '') => {
const low = cleanVoucherTextNoise(name).toLowerCase();
if (!low) return false;
return VOUCHER_CLUB_PLATFORMS.some(c => low === c.toLowerCase() || (low.includes(c.toLowerCase()) && low.length <= c.length + 6));
};
const rescueClubFromText = (text = '') => {
const low = cleanVoucherTextNoise(text).toLowerCase();
if (!low) return '';
for (const club of VOUCHER_CLUB_PLATFORMS) {
const cLow = club.toLowerCase();
if (cLow.length <= 3) {
if (new RegExp(`(?:^|[\\s\\-–—:/("'״])${cLow.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[\\s\\-–—:/)"'״,.])`, 'i').test(text)) {
return club;
}
} else if (low.includes(cLow)) {
return club;
}
}
return '';
};
const rescueMerchantFromText = (text = '') => {
const clean = cleanVoucherTextNoise(text);
if (!clean) return '';
const low = clean.toLowerCase();
for (const brand of KNOWN_IL_MERCHANTS) {
const bLow = brand.toLowerCase();
if (bLow.length <= 3) {
if (new RegExp(`(?:^|[\\s\\-–—:/("'״])${bLow.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|[\\s\\-–—:/)"'״,.])`, 'i').test(clean)) {
return brand;
}
} else if (low.includes(bLow)) {
return brand;
}
}
return '';
};
const rescueAmountFromRawText = (rawText = '') => {
const lines = String(rawText || '').split(/\r?\n/).map(cleanVoucherTextNoise).filter(Boolean);
const PAID_RE = /(שילמת|מחיר\s*מועדון|עלות\s*רכישה|במחיר|במקום\s*\d|סה["״]?כ|סך\s*הכל|לתשלום|מחיר\s*יחידה|total\s*paid|amount\s*paid)/i;
const VAL_RE = /(שווי|יתרה|מתנה|שובר|למימוש\s*בסך|ערך|גיפט|סכום\s*השובר)/i;
const found = [];
for (const line of lines) {
const isPaidOnly = PAID_RE.test(line) && !VAL_RE.test(line);
const matches = [...line.matchAll(/(?:₪\s*([\d,]+(?:\.\d{1,2})?)|([\d,]+(?:\.\d{1,2})?)\s*(?:₪|ש"ח|ש״ח|שח|שקלים|שקל))/g)];
for (const m of matches) {
const num = parseFloat((m[1] || m[2] || '').replace(/,/g, ''));
if (Number.isFinite(num) && num >= 5 && num <= 20000) {
found.push({ num, isPaidOnly, score: (VAL_RE.test(line) ? 3 : 1) - (isPaidOnly ? 2 : 0) });
}
}
}
if (!found.length) return { valueAmount: 0, paidAmount: 0 };
const valueCands = found.filter(x => !x.isPaidOnly).sort((a, b) => b.score - a.score || b.num - a.num);
const paidCands = found.filter(x => x.isPaidOnly).sort((a, b) => b.num - a.num);
const round2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
return {
valueAmount: valueCands.length ? round2(valueCands[0].num) : 0,
paidAmount: paidCands.length ? round2(paidCands[0].num) : 0
};
};
const isPhoneOrDateLike = (token = '') => {
const t = String(token || '').trim();
if (!t) return true;
if (/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(t)) return true;
if (/^20\d{2}[./-]\d{1,2}[./-]\d{1,2}$/.test(t)) return true;
const digits = t.replace(/\D/g, '');
if (/^05\d{8}$/.test(digits)) return true;
if (/^0[234789]\d{7,8}$/.test(digits)) return true;
if (/^9725\d{8}$/.test(digits)) return true;
if (/^1[789]00\d{6}$/.test(digits)) return true;
return false;
};
const rescueCodeFromRawText = (rawText = '') => {
const lines = String(rawText || '').split(/\r?\n/).map(cleanVoucherTextNoise).filter(Boolean);
const CODE_LABEL_RE = /(?:קוד(?:\s*(?:שובר|קופון|מימוש|מתנה))?|מספר\s*(?:שובר|קופון|כרטיס)|ברקוד|pin|code|voucher\s*#?)\s*[:#\-]?\s*([A-Z0-9][A-Z0-9\- ]{3,26})/i;
const LABEL_ONLY_RE = /^(?:קוד(?:\s*(?:שובר|קופון|מימוש|מתנה))?|מספר\s*(?:שובר|קופון|כרטיס)|ברקוד|pin|code|voucher\s*#?)\s*[:#\-]?$/i;
const NOISE_LINE_RE = /(טלפון|נייד|פקס|שירות\s*לקוחות|ח\.?פ\.?|ע\.?מ\.?|הזמנה|קבלה|חשבונית|phone|tel\b|support)/i;
for (let i = 0; i < lines.length; i++) {
const m = lines[i].match(CODE_LABEL_RE);
if (m && m[1]) {
const cleaned = m[1].trim().replace(/\s+/g, '');
if (/\d{4,}/.test(cleaned) && !isPhoneOrDateLike(cleaned)) {
return cleaned.slice(0, 40);
}
}
if (LABEL_ONLY_RE.test(lines[i]) && i + 1 < lines.length) {
const nextTok = lines[i + 1].replace(/\s+/g, '');
if (/^[A-Z0-9\-]{5,26}$/i.test(nextTok) && /\d{4,}/.test(nextTok) && !isPhoneOrDateLike(nextTok)) {
return nextTok.slice(0, 40);
}
}
}
for (const line of lines) {
if (NOISE_LINE_RE.test(line)) continue;
if (/(₪|ש"ח|ש״ח|שקל|https?:|www\.)/i.test(line)) continue;
const compact = line.replace(/\s+/g, '');
if (/^[A-Z0-9\-]{6,24}$/i.test(compact) && /\d{6,}/.test(compact) && !isPhoneOrDateLike(compact)) {
return compact.slice(0, 40);
}
}
return '';
};
const salvagePartialVoucherJSON = (txt = '') => {
const s = String(txt || '').trim();
if (!s || !s.includes('{')) return null;
const pickStr = (key) => {
const re = new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`, 'i');
const m = s.match(re);
if (!m) return '';
try { return JSON.parse(`"${m[1]}"`); } catch { return m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"'); }
};
const pickNum = (key) => {
const re = new RegExp(`"${key}"\\s*:\\s*"?(\\d+(?:\\.\\d{1,2})?)"?`, 'i');
const m = s.match(re);
return m ? parseFloat(m[1]) : 0;
};
const out = {
merchant: pickStr('merchant') || pickStr('business') || pickStr('store'),
platform: pickStr('platform') || pickStr('issuer'),
voucherKind: pickStr('voucherKind') || pickStr('kind'),
title: pickStr('title') || pickStr('description'),
initialAmount: pickNum('initialAmount') || pickNum('amount') || pickNum('value'),
remainingAmount: pickNum('remainingAmount') || pickNum('balance'),
paidAmount: pickNum('paidAmount') || pickNum('cost'),
code: pickStr('code') || pickStr('voucherCode') || pickStr('barcode'),
purchaseOrIssueDate: pickStr('purchaseOrIssueDate') || pickStr('purchaseDate') || pickStr('issueDate'),
purchaseOrIssueRaw: pickStr('purchaseOrIssueRaw'),
expiryRaw: pickStr('expiryRaw') || pickStr('validUntil'),
expiryDate: pickStr('expiryDate') || pickStr('expiry'),
relativeValidity: pickStr('relativeValidity'),
notes: pickStr('notes') || pickStr('terms'),
rawText: pickStr('rawText') || pickStr('expiryLine') || pickStr('text')
};
const hasAny = Boolean(out.merchant || out.platform || out.title || out.initialAmount || out.remainingAmount || out.paidAmount || out.code || out.expiryRaw || out.expiryDate || out.relativeValidity || out.rawText);
return hasAny ? out : null;
};
const parseVoucherFromFreeText = (rawText = '') => {
const cleanedBlock = String(rawText || '').trim();
if (!cleanedBlock) return null;
const lines = cleanedBlock.split(/\r?\n/).map(cleanVoucherTextNoise).filter(Boolean);
if (!lines.length) return null;
const platform = rescueClubFromText(cleanedBlock);
let merchant = rescueMerchantFromText(cleanedBlock);
const code = rescueCodeFromRawText(cleanedBlock);
const { purchaseOrIssueDate } = extractNonExpiryDatesFromRawText(cleanedBlock);
const expRes = rescueExpiryFromRawText(cleanedBlock, purchaseOrIssueDate, '');
const amtRes = rescueAmountFromRawText(cleanedBlock);
let initialAmount = amtRes.valueAmount;
const paidAmount = amtRes.paidAmount;
let remainingAmount = 0;
const remMatch = cleanedBlock.match(/(?:נותרו?|יתרה(?:\s*למימוש)?)\s*[:\-]?\s*₪?\s*([\d,]+(?:\.\d{1,2})?)\s*(?:₪|ש["״]?ח|שקל(?:ים)?)?\s*(?:מתוך\s*₪?\s*([\d,]+(?:\.\d{1,2})?))?/i);
if (remMatch) {
const rVal = parseFloat((remMatch[1] || '').replace(/,/g, ''));
const iVal = parseFloat((remMatch[2] || '').replace(/,/g, ''));
if (Number.isFinite(rVal) && rVal > 0) remainingAmount = rVal;
if (Number.isFinite(iVal) && iVal > 0) initialAmount = iVal;
}
const isMonetary = MONETARY_VOUCHER_RE.test(cleanedBlock) || remainingAmount > 0;
const isItem = !isMonetary && ITEM_VOUCHER_RE.test(cleanedBlock);
const voucherKind = isItem ? 'item' : (isMonetary ? 'monetary' : '');
const SKIP_LINE_RE = /^(?:https?:\/\/|www\.|בתוקף|תוקף|תאריך|נרכש|הוזמן|זמין\s*למימוש|ביטול\s*הזמנה|פרטי\s*הזמנה|שם\s*המוצר|כמות|סה["״]?כ|קוד|מספר|ברקוד|סכום|שווי|יתרה|טלפון|\d[\d\s./:\-₪]*$|LTE|5G|Wi-Fi)/i;
const goodLines = lines.filter(l => l.length >= 3 && l.length <= 75 && !SKIP_LINE_RE.test(l) && (!code || !l.includes(code)));
let title = '';
if (!merchant && goodLines.length) {
const nonClub = goodLines.find(l => !isClubPlatformName(l));
if (nonClub) merchant = nonClub.slice(0, 48);
}
for (const l of goodLines) {
if (merchant && l.toLowerCase() === merchant.toLowerCase()) continue;
if (platform && l.toLowerCase() === platform.toLowerCase()) continue;
if (STRICT_EXPIRY_RE.test(l) || NON_EXPIRY_DATE_RE.test(l)) continue;
title = l.slice(0, 80);
break;
}
return normalizeScannedVoucherJSON({
merchant,
platform,
voucherKind,
title,
initialAmount,
remainingAmount,
paidAmount,
code,
purchaseOrIssueDate,
expiryDate: expRes.expiryDate,
relativeValidity: expRes.relativeLabel,
rawText: cleanedBlock.slice(0, 1200)
});
};
const VOUCHER_GEMINI_SCHEMA = {
type: 'OBJECT',
properties: {
merchant: { type: 'STRING' },
platform: { type: 'STRING' },
voucherKind: { type: 'STRING', enum: ['monetary', 'item'] },
title: { type: 'STRING' },
initialAmount: { type: 'NUMBER' },
remainingAmount: { type: 'NUMBER' },
paidAmount: { type: 'NUMBER' },
code: { type: 'STRING' },
purchaseOrIssueDate: { type: 'STRING' },
purchaseOrIssueRaw: { type: 'STRING' },
expiryRaw: { type: 'STRING' },
expiryDate: { type: 'STRING' },
relativeValidity: { type: 'STRING' },
notes: { type: 'STRING' }
},
propertyOrdering: [
'merchant', 'voucherKind', 'title',
'initialAmount', 'remainingAmount', 'paidAmount',
'code', 'platform',
'purchaseOrIssueDate', 'purchaseOrIssueRaw',
'expiryRaw', 'expiryDate', 'relativeValidity', 'notes'
],
required: ['merchant', 'voucherKind']
};
const buildVoucherVisionPrompt = () => `Extract Israeli voucher as 1 compact JSON (no markdown, omit empty fields, values in Hebrew):
Keys: merchant, platform, voucherKind("monetary"|"item"), title, initialAmount, remainingAmount, paidAmount, code, purchaseOrIssueDate("YYYY-MM-DD"), purchaseOrIssueRaw, expiryRaw, expiryDate("YYYY-MM-DD"), relativeValidity, notes(<=80ch).
Rules:
1. merchant: store/chain without "רשת". Put club/issuer (ביחד בשבילך, הייטקזון, חבר, בהצדעה, מקס, מועדון טוב) in platform; multi-brand (BuyMe, תו הזהב, Dream Card) only if no single store.
2. Dates (DD/MM/YYYY! 03/12/26=2026-12-03; MM/YYYY=month end): purchase/order/issue/SMS dates ("תאריך רכישה","הוזמן ב") go ONLY in purchaseOrIssueDate+Raw, NEVER expiryDate. Ignore "זמין למימוש", cancel ("ניתן לביטול עד"), start ("תקף מ-"). Ranges: end date only. Fill expiryDate ONLY if explicit expiry ("בתוקף עד","למימוש עד","תוקף:","Valid until"), else "". Put relative ("5 שנים מיום הרכישה") in relativeValidity.
3. Amounts: voucherKind="item" for product/meal/ticket/order-table -> initialAmount=0, cost in paidAmount. voucherKind="monetary" for giftcard/credit -> initialAmount=redeemable value, remainingAmount=balance, paidAmount=cost.
4. code: barcode/coupon digits (no spaces). Never invent unseen data.`;
const buildVoucherPlainTextPrompt = () =>
`תמלל שורה-אחר-שורה רק את הטקסט שעל השובר שבתמונה: שם העסק, שם המוצר/תיאור השובר, סכום/שווי, קוד או מספר מתחת לברקוד, תאריך רכישה ותאריך תוקף אם קיים. דלג על שעת הטלפון וכפתורי הדפדפן. החזר טקסט פשוט בלבד ללא JSON וללא הסברים.`;
const normalizeScannedVoucherJSON = (raw = {}) => {
if (!raw || typeof raw !== 'object') return null;
const rawText = String(raw.rawText || raw.expiryLine || raw.text || '').trim().slice(0, 1400);
const platform = cleanVoucherTextNoise(raw.platform || raw.issuer || '').slice(0, 50);
let merchant = cleanVoucherTextNoise(raw.merchant || raw.business || raw.store || raw.brand || '').slice(0, 60);
let title = cleanVoucherTextNoise(raw.title || raw.description || '').slice(0, 90);
if (merchant) {
merchant = merchant.replace(/^רשת\s+/, '').trim();
const splitM = merchant.match(/^(.+?)\s*[-–—|:]\s*(.+)$/);
if (splitM && isClubPlatformName(splitM[1]) && splitM[2].trim().length >= 2) {
merchant = splitM[2].trim();
} else if (splitM) {
const knownLeft = rescueMerchantFromText(splitM[1]);
if (knownLeft && !isClubPlatformName(knownLeft)) {
merchant = knownLeft;
if (!title && splitM[2].trim().length >= 3) title = splitM[2].trim().slice(0, 90);
}
}
}
if (isClubPlatformName(merchant)) {
const fromTitle = rescueMerchantFromText(title);
const fromRaw = rescueMerchantFromText(rawText);
const better = fromTitle || fromRaw;
if (better && !isClubPlatformName(better)) {
merchant = better;
} else if (title && !isClubPlatformName(title) && title.length <= 34) {
merchant = title;
title = '';
}
}
if (!merchant) {
merchant = rescueMerchantFromText(title) || rescueMerchantFromText(rawText) || platform;
}
if (merchant && title && merchant.toLowerCase() === title.toLowerCase()) title = '';
const parseNum = (v) => {
const n = parseFloat(String(v ?? '').replace(/,/g, '').replace(/[^\d.]/g, ''));
return Number.isFinite(n) && n > 0 ? Math.round((n + Number.EPSILON) * 100) / 100 : 0;
};
const combinedText = `${merchant}\n${title}\n${rawText}`;
let initialAmount = parseNum(raw.initialAmount ?? raw.amount ?? raw.value);
let remainingAmount = parseNum(raw.remainingAmount ?? raw.balance);
let paidAmount = parseNum(raw.paidAmount ?? raw.cost);
const rawAmt = rawText ? rescueAmountFromRawText(rawText) : { valueAmount: 0, paidAmount: 0 };
if (paidAmount === 0 && rawAmt.paidAmount > 0) paidAmount = rawAmt.paidAmount;
const kindRaw = String(raw.voucherKind || raw.kind || '').trim().toLowerCase();
const hasMonetaryCue = MONETARY_VOUCHER_RE.test(combinedText) || (remainingAmount > 0 && remainingAmount !== paidAmount);
const hasOrderTableCue = /(שם\s*המוצר|כמות|ביטול\s*הזמנה|פרטי\s*הזמנה)/i.test(rawText) && /(סה["״]?כ|סך\s*הכל)/i.test(rawText);
const isItemVoucher = kindRaw === 'item'
|| (!hasMonetaryCue && hasOrderTableCue)
|| (kindRaw !== 'monetary' && !hasMonetaryCue && ITEM_VOUCHER_RE.test(combinedText));
if (isItemVoucher && !hasMonetaryCue) {
if (paidAmount === 0 && initialAmount > 0) paidAmount = initialAmount;
initialAmount = 0;
remainingAmount = 0;
} else {
if (initialAmount === 0 && remainingAmount === 0 && rawAmt.valueAmount > 0) {
initialAmount = rawAmt.valueAmount;
}
if (initialAmount > 0 && remainingAmount === 0) remainingAmount = initialAmount;
if (remainingAmount > 0 && initialAmount === 0) initialAmount = remainingAmount;
if (remainingAmount > initialAmount) initialAmount = remainingAmount;
}
const redeemedAmount = initialAmount > remainingAmount ? Math.round(((initialAmount - remainingAmount) + Number.EPSILON) * 100) / 100 : 0;
const { nonExpiryDates, purchaseOrIssueDate: rawPurchaseDate } = extractNonExpiryDatesFromRawText(rawText);
const aiPurchaseDate = parseFlexibleIsraeliDate(raw.purchaseOrIssueRaw || '', false)
|| parseFlexibleIsraeliDate(raw.purchaseOrIssueDate || raw.purchaseDate || raw.issueDate || '', false);
const purchaseDate = aiPurchaseDate || rawPurchaseDate;
if (aiPurchaseDate) nonExpiryDates.add(aiPurchaseDate);
const expiryRaw = cleanVoucherTextNoise(raw.expiryRaw || raw.validUntil || '');
const rawExpIso = cleanVoucherTextNoise(raw.expiryDate || raw.expiry || '');
const relativeValidity = cleanVoucherTextNoise(raw.relativeValidity || '');
const explicitlyNoExpiry = NO_EXPIRY_RE.test(expiryRaw) || (NO_EXPIRY_RE.test(rawText) && !STRICT_EXPIRY_RE.test(rawText));
let expiryDate = '';
let calcFromRelativeLabel = '';
if (!explicitlyNoExpiry) {
const parsedFromRaw = extractExpiryDateFromClause(expiryRaw);
const parsedFromIso = (!NON_EXPIRY_DATE_RE.test(expiryRaw) && !CANCEL_DEADLINE_RE.test(expiryRaw) && !START_ONLY_DATE_RE.test(expiryRaw))
? parseFlexibleIsraeliDate(rawExpIso)
: '';
const rawRescue = rescueExpiryFromRawText(rawText, purchaseDate, `${relativeValidity} ${expiryRaw}`.trim());
const explicitLineExp = rescueExpiryFromRawText(rawText, '', '').expiryDate;
let candidate = parsedFromRaw || parsedFromIso || '';
if (candidate && nonExpiryDates.has(candidate) && candidate !== explicitLineExp) {
candidate = '';
}
if (candidate && !explicitLineExp && nonExpiryDates.size > 0 && !STRICT_EXPIRY_RE.test(expiryRaw)) {
candidate = '';
}
if (candidate) {
expiryDate = candidate;
} else if (rawRescue.expiryDate) {
expiryDate = rawRescue.expiryDate;
if (rawRescue.fromRelative) calcFromRelativeLabel = rawRescue.relativeLabel;
} else {
const relOnly = parseRelativeValidityPeriod(`${relativeValidity} ${expiryRaw}`, false) || parseRelativeValidityPeriod(rawText, true);
if (relOnly && purchaseDate) {
const calcIso = addRelativeDurationToIso(purchaseDate, relOnly.amount, relOnly.unit);
if (calcIso) {
expiryDate = calcIso;
calcFromRelativeLabel = relOnly.label;
}
}
}
}
let code = cleanVoucherTextNoise(raw.code || raw.voucherCode || raw.barcode || '').replace(/\s+/g, '').slice(0, 80);
if (code && isPhoneOrDateLike(code)) code = '';
if (!code && rawText) {
code = rescueCodeFromRawText(rawText);
}
let notes = cleanVoucherTextNoise(raw.notes || raw.terms || '').slice(0, 200);
const appendNote = (chunk) => {
if (!chunk) return;
if (notes.toLowerCase().includes(chunk.toLowerCase())) return;
notes = notes ? `${notes} • ${chunk}`.slice(0, 200) : chunk.slice(0, 200);
};
if (platform && merchant && !merchant.toLowerCase().includes(platform.toLowerCase()) && !notes.toLowerCase().includes(platform.toLowerCase())) {
notes = notes ? `${platform} • ${notes}`.slice(0, 200) : `דרך ${platform}`;
}
if (isItemVoucher && paidAmount > 0 && !/(עלות|שילמת|₪)/.test(notes)) {
appendNote(`עלות רכישה: ₪${paidAmount}`);
}
if (explicitlyNoExpiry && !/ללא תוקף/.test(notes)) {
appendNote('ללא תוקף');
}
if (calcFromRelativeLabel && !/חושב מ/.test(notes)) {
appendNote(`תוקף חושב (${calcFromRelativeLabel})`);
}
const hasAny = Boolean(merchant || title || initialAmount > 0 || paidAmount > 0 || code || expiryDate || notes || rawText);
if (!hasAny) return null;
return { merchant, title, initialAmount, remainingAmount, redeemedAmount, paidAmount, voucherKind: isItemVoucher ? 'item' : 'monetary', code, expiryDate, expiryRaw, notes, rawText };
};
const VCH_MODEL_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const VCH_COOLDOWN_MS = 15 * 60 * 1000;
const vchKeyFingerprint = (key = '') => {
const s = String(key || '').trim();
let h = 5381;
for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
return `${s.slice(0, 3)}_${h.toString(36)}`;
};
const vchModelCacheKey = (provider, apiKey) => `ra_v710_vmodels_${provider}_${vchKeyFingerprint(apiKey)}`;
const vchWinnerKey = (provider, apiKey) => `ra_v710_vwin_${provider}_${vchKeyFingerprint(apiKey)}`;
const vchCooldownKey = (provider, apiKey) => `ra_v710_vcd_${provider}_${vchKeyFingerprint(apiKey)}`;
const readVisionModelCache = (provider, apiKey) => {
try {
const obj = JSON.parse(localStorage.getItem(vchModelCacheKey(provider, apiKey)) || 'null');
if (obj && Array.isArray(obj.models) && (Date.now() - (obj.ts || 0)) < VCH_MODEL_CACHE_TTL_MS) {
return obj;
}
} catch {}
return null;
};
const writeVisionModelCache = (provider, apiKey, models, extra = {}) => {
try {
localStorage.setItem(vchModelCacheKey(provider, apiKey), JSON.stringify({
ts: Date.now(),
models: Array.isArray(models) ? models.slice(0, 16) : [],
...extra
}));
} catch {}
};
const readStickyVisionWinner = (provider, apiKey) => {
try {
const obj = JSON.parse(localStorage.getItem(vchWinnerKey(provider, apiKey)) || 'null');
if (obj && obj.model && (Date.now() - (obj.ts || 0)) < VCH_MODEL_CACHE_TTL_MS) return String(obj.model);
} catch {}
return '';
};
const saveStickyVisionWinner = (provider, apiKey, model) => {
if (!model) return;
try { localStorage.setItem(vchWinnerKey(provider, apiKey), JSON.stringify({ model, ts: Date.now() })); } catch {}
};
const readVisionCooldownMap = (provider, apiKey) => {
try {
const raw = JSON.parse(localStorage.getItem(vchCooldownKey(provider, apiKey)) || 'null');
if (!raw || typeof raw !== 'object') return {};
const now = Date.now();
const out = {};
for (const [m, until] of Object.entries(raw)) {
if (Number(until) > now) out[m] = Number(until);
}
return out;
} catch { return {}; }
};
const markVisionModelCooldown = (provider, apiKey, model, ms = VCH_COOLDOWN_MS) => {
if (!model) return;
try {
const map = readVisionCooldownMap(provider, apiKey);
map[model] = Date.now() + ms;
localStorage.setItem(vchCooldownKey(provider, apiKey), JSON.stringify(map));
} catch {}
};
const scoreGeminiVisionModel = (id = '', preferStrong = false) => {
const c = String(id || '').replace(/^models\//, '').trim().toLowerCase();
if (!c || c === 'auto' || !c.startsWith('gemini-')) return -1;
if (/(gemma-|embedding|imagen|veo|tts|audio|live|aqa|bison|gecko|learnlm|robotics|computer-use|deep-research|nano-banana|-image\b|image-generation|gemini-1\.0|gemini-1\.5|vision-pro)/i.test(c)) return -1;
const isG4 = /^gemini-[4-9]/.test(c);
const isG35 = /^gemini-3\.[5-9]/.test(c);
const isG3 = /^gemini-3(\.\d+)?-/.test(c);
const isG25 = /^gemini-2\.5-/.test(c);
const isG20 = /^gemini-2\.0-/.test(c);
const isLite = c.includes('lite');
const isFlash = c.includes('flash');
const isPro = c.includes('-pro');
if (preferStrong) {
if (isG4 && isFlash && !isLite) return 110;
if (isG35 && isFlash && !isLite) return 106;
if (isG3 && isFlash && !isLite) return 102;
if (c === 'gemini-flash-latest') return 99;
if (isG4 && isLite) return 95;
if (isG35 && isLite) return 93;
if (isG3 && isLite) return 90;
if (c === 'gemini-flash-lite-latest') return 88;
if ((isG4 || isG3) && isPro) return 85;
if (c === 'gemini-pro-latest') return 82;
if (isG25 && isFlash && !isLite) return 76;
if (isG25 && isLite) return 72;
if (isG25 && isPro) return 68;
if (isG20 && isFlash) return 58;
if (isFlash) return 50;
return 25;
}
if (isG4 && isLite) return 110;
if (isG35 && isLite) return 106;
if (isG3 && isLite) return 102;
if (c === 'gemini-flash-lite-latest') return 100;
if (isG4 && isFlash) return 97;
if (isG35 && isFlash) return 95;
if (isG3 && isFlash) return 93;
if (c === 'gemini-flash-latest') return 91;
if (isG25 && isLite) return 76;
if (isG25 && isFlash) return 72;
if ((isG4 || isG3) && isPro) return 68;
if (c === 'gemini-pro-latest') return 64;
if (isG20 && isLite) return 58;
if (isG20 && isFlash) return 54;
if (isG25 && isPro) return 48;
if (isFlash) return 44;
return 25;
};
let _vchGeminiDiscInFlight = null;
const discoverGeminiVisionModels = async (apiKey, forceRefresh = false) => {
if (!forceRefresh) {
const cached = readVisionModelCache('gemini', apiKey);
if (cached && cached.models.length) {
return { models: cached.models, fromCache: true, liveOk: true };
}
if (_vchGeminiDiscInFlight) return _vchGeminiDiscInFlight;
}
const job = (async () => {
try {
const res = await fetchWithTimeout(
`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}&pageSize=100`,
{ method: 'GET' },
5500
);
if (!res.ok) {
let detail = '';
try { detail = (await res.json())?.error?.message || ''; } catch {}
if (res.status === 401 || res.status === 403) {
const authErr = new Error(detail || `HTTP ${res.status}`);
authErr.status = res.status;
throw authErr;
}
throw new Error(detail || `HTTP ${res.status}`);
}
const data = await res.json();
const rawModels = Array.isArray(data?.models) ? data.models : [];
const ranked = rawModels
.filter(m => Array.isArray(m?.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
.map(m => String(m?.name || '').replace(/^models\//, '').trim())
.map(id => ({ id, score: scoreGeminiVisionModel(id, false) }))
.filter(x => x.score > 0)
.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
const unique = [...new Set(ranked.map(x => x.id))];
if (unique.length) {
writeVisionModelCache('gemini', apiKey, unique);
return { models: unique, fromCache: false, liveOk: true };
}
} catch (err) {
if (err?.status === 401 || err?.status === 403) throw err;
}
const stored = (GeminiAIEngine.loadStoredModels?.() || [])
.map(x => String(x?.id || '').replace(/^models\//, '').trim())
.filter(id => scoreGeminiVisionModel(id, false) > 0);
const seed = ['gemini-flash-lite-latest', 'gemini-flash-latest', 'gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-flash'];
const merged = [...new Set([...seed, ...stored])].sort((a, b) => scoreGeminiVisionModel(b, false) - scoreGeminiVisionModel(a, false));
return { models: merged, fromCache: false, liveOk: false };
})();
if (!forceRefresh) {
_vchGeminiDiscInFlight = job;
job.finally(() => { if (_vchGeminiDiscInFlight === job) _vchGeminiDiscInFlight = null; });
}
return job;
};
const scoreGroqVisionModel = (id = '') => {
const c = String(id || '').trim().toLowerCase();
if (!c) return -1;
if (/(whisper|tts|playai|guard|embed|distil|orpheus|compound|allam|deepseek|qwq)/i.test(c)) return -1;
if (!/(llama-4|vision|llava|pixtral|qwen.*vl|\bvl\b|gemma-3|multimodal|maverick|scout|mistral-small-3)/i.test(c)) return -1;
if (c.includes('scout')) return 100;
if (c.includes('maverick')) return 96;
if (c.includes('llama-4')) return 92;
if (c.includes('vl')) return 86;
if (c.includes('pixtral') || c.includes('vision') || c.includes('multimodal')) return 78;
return 70;
};
let _vchGroqDiscInFlight = null;
const discoverGroqVisionModels = async (apiKey, forceRefresh = false) => {
if (!forceRefresh) {
const cached = readVisionModelCache('groq', apiKey);
if (cached) {
return { models: cached.models, fromCache: true, liveOk: true, noVisionModels: cached.models.length === 0 };
}
if (_vchGroqDiscInFlight) return _vchGroqDiscInFlight;
}
const job = (async () => {
try {
const res = await fetchWithTimeout(
'https://api.groq.com/openai/v1/models',
{ method: 'GET', headers: { Authorization: `Bearer ${apiKey}` } },
5500
);
if (!res.ok) {
let detail = '';
try { const ej = await res.json(); detail = ej?.error?.message || ej?.message || ''; } catch {}
if (res.status === 401 || res.status === 403) {
const authErr = new Error(detail || `HTTP ${res.status}`);
authErr.status = res.status;
throw authErr;
}
throw new Error(detail || `HTTP ${res.status}`);
}
const data = await res.json();
const rawModels = Array.isArray(data?.data) ? data.data : [];
const ranked = rawModels
.filter(m => m && m.active !== false && m.id)
.map(m => ({ id: String(m.id).trim(), score: scoreGroqVisionModel(m.id) }))
.filter(x => x.score > 0)
.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
const unique = [...new Set(ranked.map(x => x.id))];
if (unique.length) writeVisionModelCache('groq', apiKey, unique);
return { models: unique, fromCache: false, liveOk: true, noVisionModels: unique.length === 0 };
} catch (err) {
if (err?.status === 401 || err?.status === 403) throw err;
}
return {
models: ['meta-llama/llama-4-scout-17b-16e-instruct', 'meta-llama/llama-4-maverick-17b-16e-instruct'],
fromCache: false,
liveOk: false,
noVisionModels: false
};
})();
if (!forceRefresh) {
_vchGroqDiscInFlight = job;
job.finally(() => { if (_vchGroqDiscInFlight === job) _vchGroqDiscInFlight = null; });
}
return job;
};
const prewarmVoucherVision = () => {
try {
const keys = getAllSavedAIKeys();
if (keys.gemini && !readVisionModelCache('gemini', keys.gemini)) {
discoverGeminiVisionModels(keys.gemini, false).catch(() => {});
}
if (keys.groq && !readVisionModelCache('groq', keys.groq)) {
discoverGroqVisionModels(keys.groq, false).catch(() => {});
}
} catch {}
};
const shortVisionModelName = (id = '') =>
String(id || '')
.replace(/^models\//, '')
.replace(/^meta-llama\//i, '')
.replace(/^google\//i, '')
.replace(/-17b-16e-instruct/i, '')
.slice(0, 32);
const parseModelTextToVoucher = (txt = '') => {
const cleanTxt = String(txt || '').trim().replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
if (!cleanTxt) return null;
const direct = GeminiAIEngine.extractJSON(cleanTxt);
if (direct) {
const norm = normalizeScannedVoucherJSON(direct);
if (norm) return norm;
}
const salvaged = salvagePartialVoucherJSON(cleanTxt);
if (salvaged) {
const norm = normalizeScannedVoucherJSON(salvaged);
if (norm) return norm;
}
if (cleanTxt.length >= 6) {
return parseVoucherFromFreeText(cleanTxt);
}
return null;
};
const formatShortScanErr = (err) => {
if (!err) return 'err';
if (err.name === 'AbortError' || /abort|timeout/i.test(String(err.message || ''))) return 'timeout';
if (err.status === 400 && err.message && !/^HTTP\s*400$/i.test(String(err.message).trim())) {
return `HTTP 400 (${String(err.message).replace(/\s+/g, ' ').slice(0, 42)})`;
}
if (err.status) return `HTTP ${err.status}`;
return String(err.message || 'err').replace(/\s+/g, ' ').slice(0, 40);
};
const fetchVisionResilient = async (url, options, timeoutMs) => {
const t0 = Date.now();
try {
return await fetchWithTimeout(url, options, timeoutMs);
} catch (err) {
const elapsed = Date.now() - t0;
const isColdNetDrop = err && err.name !== 'AbortError' && elapsed < 2600 &&
(err instanceof TypeError || /load failed|failed to fetch|network/i.test(String(err.message || '')));
if (!isColdNetDrop) throw err;
await new Promise(r => setTimeout(r, 280));
return await fetchWithTimeout(url, options, timeoutMs);
}
};
const callGeminiVisionVoucher = async (apiKey, dataUrl, prompt, opts = {}) => {
const m = String(dataUrl || '').match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
if (!m) throw new Error('bad_image');
const mimeType = m[1], base64Data = m[2];
const preferStrong = Boolean(opts.preferStrong);
const reqTimeoutMs = preferStrong ? 14000 : 9500;
const disc = await discoverGeminiVisionModels(apiKey, Boolean(opts.forceRefresh));
const cooldowns = readVisionCooldownMap('gemini', apiKey);
const stickyWin = !preferStrong ? readStickyVisionWinner('gemini', apiKey) : '';
const rankedAll = [...disc.models].sort((a, b) => scoreGeminiVisionModel(b, preferStrong) - scoreGeminiVisionModel(a, preferStrong));
const healthy = [];
const cooled = [];
const seen = new Set();
const pushModel = (id) => {
const c = String(id || '').replace(/^models\//, '').trim();
if (!c || seen.has(c) || scoreGeminiVisionModel(c, preferStrong) <= 0 || GeminiAIEngine.isZeroQuota(c, apiKey)) return;
seen.add(c);
if (cooldowns[c]) cooled.push(c);
else healthy.push(c);
};
if (stickyWin && !cooldowns[stickyWin] && rankedAll.includes(stickyWin)) pushModel(stickyWin);
rankedAll.forEach(pushModel);
const queue = [...healthy, ...cooled];
if (!queue.length && rankedAll.length) {
rankedAll.slice(0, 2).forEach(c => { if (!queue.includes(c)) queue.push(c); });
}
if (!queue.length) throw new Error('no active Gemini models');
const tried = new Set();
let refreshedOn404 = !disc.fromCache;
let firstReachableModel = '';
const attemptLogs = [];
const executeGeminiReq = async (model, textPrompt, useSchema, useJsonMime, thinkMode) => {
const genCfg = { temperature: 0.05, maxOutputTokens: useJsonMime ? 1024 : 900 };
if (useJsonMime) genCfg.responseMimeType = 'application/json';
if (useJsonMime && useSchema) genCfg.responseSchema = VOUCHER_GEMINI_SCHEMA;
if (thinkMode === 'budget0' && /^gemini-2\.5/i.test(model)) {
genCfg.thinkingConfig = { thinkingBudget: 0 };
}
const res = await fetchVisionResilient(
`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
{
method: 'POST',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify({
contents: [{
role: 'user',
parts: [
{ inline_data: { mime_type: mimeType, data: base64Data } },
{ text: textPrompt }
]
}],
generationConfig: genCfg
})
},
reqTimeoutMs
);
if (!res.ok) {
let detail = '';
try { detail = (await res.json())?.error?.message || ''; } catch {}
if (res.status === 400 && thinkMode !== 'none') {
return await executeGeminiReq(model, textPrompt, useSchema, useJsonMime, 'none');
}
if (res.status === 400 && useSchema) {
return await executeGeminiReq(model, textPrompt, false, useJsonMime, 'none');
}
if (res.status === 400 && useJsonMime) {
return await executeGeminiReq(model, textPrompt, false, false, 'none');
}
const err = new Error(detail || `HTTP ${res.status}`);
err.status = res.status;
if (res.status === 429 && /limit:\s*0\b/i.test(detail)) GeminiAIEngine.markZeroQuota(model, apiKey);
throw err;
}
const data = await res.json();
const parts = (data?.candidates?.[0]?.content?.parts || []).filter(p => p && !p.thought && typeof p.text === 'string');
return parts.map(p => p.text).join('\n').trim();
};
let activeAttempts = 0;
let totalIters = 0;
while (activeAttempts < 4 && totalIters < 8 && queue.length) {
const model = queue.shift();
if (tried.has(model)) continue;
tried.add(model);
totalIters++;
const initThink = /^gemini-2\.5/i.test(model) ? 'budget0' : 'none';
try {
const txt = await executeGeminiReq(model, prompt, true, true, initThink);
activeAttempts++;
if (!firstReachableModel) firstReachableModel = model;
const clean = parseModelTextToVoucher(txt);
if (clean) {
if (!preferStrong) saveStickyVisionWinner('gemini', apiKey, model);
return { data: clean, providerLabel: 'Gemini', modelUsed: model, attemptLogs };
}
attemptLogs.push(`${shortVisionModelName(model)}: empty`);
} catch (err) {
const shortErr = formatShortScanErr(err);
attemptLogs.push(`${shortVisionModelName(model)}: ${shortErr}`);
if (err.status === 401 || err.status === 403) {
err.attemptLogs = attemptLogs;
throw err;
}
if (err.status === 404) {
markVisionModelCooldown('gemini', apiKey, model, 6 * 3600000);
if (!refreshedOn404) {
refreshedOn404 = true;
const fresh = await discoverGeminiVisionModels(apiKey, true);
const liveSorted = [...fresh.models].sort((a, b) => scoreGeminiVisionModel(b, preferStrong) - scoreGeminiVisionModel(a, preferStrong));
liveSorted.forEach(id => {
const c = String(id || '').replace(/^models\//, '').trim();
if (c && !tried.has(c) && !queue.includes(c)) queue.unshift(c);
});
}
continue;
}
activeAttempts++;
if (err.status === 429 || err.status === 503 || shortErr === 'timeout') {
markVisionModelCooldown('gemini', apiKey, model);
}
}
}
if (firstReachableModel) {
try {
const plainTxt = await executeGeminiReq(firstReachableModel, buildVoucherPlainTextPrompt(), false, false, 'none');
const cleanPlain = parseVoucherFromFreeText(plainTxt);
if (cleanPlain) {
attemptLogs.push(`${shortVisionModelName(firstReachableModel)}: plain-OCR ok`);
return { data: cleanPlain, providerLabel: 'Gemini (OCR)', modelUsed: firstReachableModel, attemptLogs };
}
} catch (err) {
attemptLogs.push(`${shortVisionModelName(firstReachableModel)}(plain): ${formatShortScanErr(err)}`);
}
}
const outErr = new Error(attemptLogs.join(', ') || 'Gemini Vision failed');
outErr.attemptLogs = attemptLogs;
throw outErr;
};
const callOpenAICompatVisionVoucher = async (provider, apiKey, dataUrl, prompt, opts = {}) => {
const cfg = AI_PROVIDERS[provider];
if (!cfg?.endpoint) throw new Error('no_endpoint');
const reqTimeoutMs = opts.preferStrong ? 14000 : 10000;
let models = [];
let refreshedOn404 = true;
if (provider === 'groq') {
const disc = await discoverGroqVisionModels(apiKey, Boolean(opts.forceRefresh));
if (disc.noVisionModels) {
const err = new Error('no active vision models');
err.attemptLogs = ['groq: no active vision models'];
throw err;
}
models = [...disc.models];
refreshedOn404 = !disc.fromCache;
} else {
models = [
'google/gemini-2.5-flash:free',
'google/gemini-2.0-flash-exp:free',
'meta-llama/llama-4-scout:free',
'qwen/qwen2.5-vl-72b-instruct:free',
'openrouter/free'
];
}
const cooldowns = readVisionCooldownMap(provider, apiKey);
const stickyWin = readStickyVisionWinner(provider, apiKey);
const healthy = [], cooled = [], seen = new Set();
const pushM = (id) => {
if (!id || seen.has(id)) return;
seen.add(id);
if (cooldowns[id]) cooled.push(id);
else healthy.push(id);
};
if (stickyWin && !cooldowns[stickyWin] && models.includes(stickyWin)) pushM(stickyWin);
models.forEach(pushM);
const queue = [...healthy, ...cooled];
const tried = new Set();
const attemptLogs = [];
let firstReachableModel = '';
const executeCompatReq = async (model, textPrompt, useJsonFmt) => {
const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` };
if (provider === 'openrouter') {
headers['HTTP-Referer'] = window.location.origin || 'https://tabakman2-rgb.github.io';
headers['X-Title'] = 'Pulse Duo';
}
const body = {
model,
temperature: 0.05,
max_tokens: 560,
messages: [{
role: 'user',
content: [
{ type: 'text', text: textPrompt },
{ type: 'image_url', image_url: { url: dataUrl } }
]
}]
};
if (useJsonFmt) body.response_format = { type: 'json_object' };
const res = await fetchVisionResilient(cfg.endpoint, { method: 'POST', headers, body: JSON.stringify(body) }, reqTimeoutMs);
if (!res.ok) {
let detail = '';
try { const ej = await res.json(); detail = ej?.error?.message || ej?.message || ''; } catch {}
if (res.status === 400 && useJsonFmt) {
return await executeCompatReq(model, textPrompt, false);
}
const err = new Error(detail || `HTTP ${res.status}`);
err.status = res.status;
throw err;
}
const data = await res.json();
return String(data?.choices?.[0]?.message?.content || '').trim();
};
for (let attempt = 0; attempt < 4 && queue.length; attempt++) {
const model = queue.shift();
if (!model || tried.has(model)) continue;
tried.add(model);
try {
const txt = await executeCompatReq(model, prompt, true);
if (!firstReachableModel) firstReachableModel = model;
const clean = parseModelTextToVoucher(txt);
if (clean) {
saveStickyVisionWinner(provider, apiKey, model);
return { data: clean, providerLabel: cfg.name, modelUsed: model, attemptLogs };
}
attemptLogs.push(`${shortVisionModelName(model)}: empty`);
} catch (err) {
const shortErr = formatShortScanErr(err);
attemptLogs.push(`${shortVisionModelName(model)}: ${shortErr}`);
if (err.status === 401 || err.status === 403) {
err.attemptLogs = attemptLogs;
throw err;
}
if (err.status === 429 || err.status === 503 || shortErr === 'timeout') {
markVisionModelCooldown(provider, apiKey, model);
}
if (provider === 'groq' && err.status === 404 && !refreshedOn404) {
refreshedOn404 = true;
const fresh = await discoverGroqVisionModels(apiKey, true);
fresh.models.forEach(m => { if (!tried.has(m) && !queue.includes(m)) queue.push(m); });
}
}
}
if (firstReachableModel) {
try {
const plainTxt = await executeCompatReq(firstReachableModel, buildVoucherPlainTextPrompt(), false);
const cleanPlain = parseVoucherFromFreeText(plainTxt);
if (cleanPlain) {
attemptLogs.push(`${shortVisionModelName(firstReachableModel)}: plain-OCR ok`);
return { data: cleanPlain, providerLabel: `${cfg.name} (OCR)`, modelUsed: firstReachableModel, attemptLogs };
}
} catch (err) {
attemptLogs.push(`${shortVisionModelName(firstReachableModel)}(plain): ${formatShortScanErr(err)}`);
}
}
const outErr = new Error(attemptLogs.join(', ') || `${cfg.name} Vision failed`);
outErr.attemptLogs = attemptLogs;
throw outErr;
};
const scanVoucherImageWithAI = async (dataUrl, opts = {}) => {
const keys = getAllSavedAIKeys();
const order = [];
if (keys.gemini) order.push({ provider: 'gemini', key: keys.gemini });
if (keys.groq) order.push({ provider: 'groq', key: keys.groq });
if (keys.openrouter) order.push({ provider: 'openrouter', key: keys.openrouter });
if (!order.length) return { status: 'no_key', data: null, providerLabel: '', modelUsed: '', fallbackNote: '', durationMs: 0 };
const tStart = Date.now();
const prompt = buildVoucherVisionPrompt();
const failedNotes = [];
for (const item of order) {
try {
const res = item.provider === 'gemini'
? await callGeminiVisionVoucher(item.key, dataUrl, prompt, opts)
: await callOpenAICompatVisionVoucher(item.provider, item.key, dataUrl, prompt, opts);
if (res?.data) {
const allNotes = [...failedNotes, ...(res.attemptLogs || [])].filter(Boolean);
return {
status: 'ok',
data: res.data,
providerLabel: res.providerLabel,
modelUsed: res.modelUsed || '',
fallbackNote: allNotes.join(' | '),
durationMs: Date.now() - tStart
};
}
failedNotes.push(`${item.provider}: empty`);
} catch (err) {
if (Array.isArray(err?.attemptLogs) && err.attemptLogs.length) {
failedNotes.push(`${item.provider}[${err.attemptLogs.slice(0, 4).join(', ')}]`);
} else {
failedNotes.push(`${item.provider}: ${formatShortScanErr(err)}`);
}
}
}
const errSummary = failedNotes.join(' | ') || 'שגיאת סריקה';
return {
status: 'error',
data: null,
error: errSummary,
providerLabel: '',
modelUsed: '',
fallbackNote: errSummary,
durationMs: Date.now() - tStart
};
};
const vchScanHashCache = new Map();
const computeScanImageHash = (dataUrl = '') => {
const s = String(dataUrl || '');
if (!s) return '';
const sample = s.slice(0, 24000) + '|' + s.slice(-8000) + '|' + s.length;
let h = 0x811c9dc5;
for (let i = 0; i < sample.length; i++) {
h ^= sample.charCodeAt(i);
h = Math.imul(h, 0x01000193) >>> 0;
}
return `${s.length}_${h.toString(36)}`;
};
const createStreamingVoucherJsonExtractor = () => {
let buffer = '';
const emitted = {};
const scanCompletedFields = (src) => {
const out = {};
const n = src.length;
let i = src.indexOf('{');
if (i === -1) return out;
i++;
const skipWs = () => {
while (i < n && (src[i] === ' ' || src[i] === '\n' || src[i] === '\r' || src[i] === '\t')) i++;
};
const readJsonString = () => {
if (i >= n || src[i] !== '"') return { done: false, val: '' };
const start = i;
i++;
while (i < n) {
const ch = src[i];
if (ch === '\\') { i += 2; continue; }
if (ch === '"') {
const lit = src.slice(start, i + 1);
i++;
try { return { done: true, val: JSON.parse(lit) }; } catch { return { done: true, val: lit.slice(1, -1) }; }
}
i++;
}
return { done: false, val: '' };
};
while (i < n) {
skipWs();
if (i >= n) break;
if (src[i] === ',') { i++; continue; }
if (src[i] === '}') break;
if (src[i] !== '"') break;
const kRes = readJsonString();
if (!kRes.done) break;
skipWs();
if (i >= n || src[i] !== ':') break;
i++;
skipWs();
if (i >= n) break;
const ch = src[i];
if (ch === '"') {
const vRes = readJsonString();
if (!vRes.done) break;
out[kRes.val] = vRes.val;
} else if (ch === '-' || (ch >= '0' && ch <= '9')) {
const start = i;
while (i < n && /[\d.eE+\-]/.test(src[i])) i++;
const rawNum = src.slice(start, i);
skipWs();
if (i >= n || (src[i] !== ',' && src[i] !== '}')) break;
const num = Number(rawNum);
if (Number.isFinite(num)) out[kRes.val] = num;
} else if (src.startsWith('true', i) || src.startsWith('false', i) || src.startsWith('null', i)) {
const tok = src.startsWith('true', i) ? 'true' : src.startsWith('false', i) ? 'false' : 'null';
i += tok.length;
skipWs();
if (i >= n || (src[i] !== ',' && src[i] !== '}')) break;
out[kRes.val] = tok === 'true' ? true : tok === 'false' ? false : null;
} else {
break;
}
}
return out;
};
return {
push(delta) {
if (!delta) return { changed: false, newlyCompleted: {}, snapshot: emitted };
buffer += delta;
const cleaned = buffer.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^```(?:json)?\s*/i, '');
const parsed = scanCompletedFields(cleaned);
const newlyCompleted = {};
let changed = false;
for (const [k, v] of Object.entries(parsed)) {
if (!(k in emitted)) {
emitted[k] = v;
newlyCompleted[k] = v;
changed = true;
}
}
return { changed, newlyCompleted, snapshot: { ...emitted } };
},
getFullText() { return buffer; },
getSnapshot() { return { ...emitted }; }
};
};
const scoreVoucherConfidence = (norm, rawMeta = {}) => {
const today = todayISO(0);
const scores = { merchant: 0, voucherKind: 0, amount: 1, code: 0, expiryDate: 0 };
const uncertainFields = [];
const reasons = [];
if (!norm) {
return { overall: 0, scores, uncertainFields: ['merchant', 'amount', 'code', 'expiryDate'], reasons: ['empty'], needsCrossCheck: true };
}
const mClean = String(norm.merchant || '').trim();
if (!mClean) { scores.merchant = 0; uncertainFields.push('merchant'); reasons.push('missing_merchant'); }
else if (isClubPlatformName(mClean)) { scores.merchant = 0.4; uncertainFields.push('merchant'); reasons.push('merchant_is_club'); }
else if (rescueMerchantFromText(mClean)) { scores.merchant = 0.98; }
else if (mClean.length >= 2 && mClean.length <= 36) { scores.merchant = 0.82; }
else { scores.merchant = 0.55; uncertainFields.push('merchant'); reasons.push('unusual_merchant'); }
const isMonetary = norm.voucherKind === 'monetary';
scores.voucherKind = (norm.voucherKind === 'monetary' || norm.voucherKind === 'item') ? 0.9 : 0.4;
if (isMonetary) {
if (norm.initialAmount >= 5 && norm.initialAmount <= 10000) {
const mentionsClub = Boolean(rescueClubFromText(`${norm.notes} ${norm.rawText}`));
if (mentionsClub && norm.paidAmount > 0 && norm.initialAmount === norm.paidAmount && norm.initialAmount % 10 !== 0) {
scores.amount = 0.55; uncertainFields.push('amount'); reasons.push('club_paid_eq_val');
} else { scores.amount = 0.92; }
} else { scores.amount = 0.3; uncertainFields.push('amount'); reasons.push('missing_amount'); }
}
const code = String(norm.code || '').trim();
if (!code) { scores.code = 0.35; uncertainFields.push('code'); reasons.push('missing_code'); }
else if (isPhoneOrDateLike(code) || code.length < 5) { scores.code = 0.25; uncertainFields.push('code'); reasons.push('suspect_code'); }
else if (/^\d{8,20}$/.test(code) || /^[A-Z0-9\-]{6,22}$/i.test(code)) { scores.code = 0.92; }
else { scores.code = 0.65; uncertainFields.push('code'); reasons.push('ambiguous_code'); }
const exp = String(norm.expiryDate || '').trim();
const hasNoExp = /ללא תוקף/i.test(`${norm.notes} ${norm.expiryRaw}`);
if (hasNoExp) { scores.expiryDate = 0.95; }
else if (exp) {
if (exp === today) { scores.expiryDate = 0.3; uncertainFields.push('expiryDate'); reasons.push('expiry_eq_today'); }
else if (exp < today) { scores.expiryDate = 0.55; uncertainFields.push('expiryDate'); reasons.push('expiry_past'); }
else if (STRICT_EXPIRY_RE.test(norm.expiryRaw || '')) { scores.expiryDate = 0.96; }
else { scores.expiryDate = 0.80; }
} else {
const likelyHasExp = Boolean(isMonetary || rescueClubFromText(`${norm.notes} ${norm.rawText}`));
scores.expiryDate = likelyHasExp ? 0.55 : 0.85;
if (likelyHasExp) { uncertainFields.push('expiryDate'); reasons.push('missing_expiry'); }
}
const overall = +((scores.merchant * 0.30) + (scores.amount * 0.25) + (scores.code * 0.25) + (scores.expiryDate * 0.20)).toFixed(2);
const needsCrossCheck = Boolean(
rawMeta.primaryProvider !== 'gemini' ||
scores.merchant < 0.7 || scores.code < 0.6 || scores.expiryDate < 0.6 || scores.amount < 0.6 || overall < 0.78
);
return { overall, scores, uncertainFields, reasons, needsCrossCheck };
};
const buildTargetedVerifyPrompt = (fields = []) => {
const fSet = new Set(fields);
const wanted = [];
const rules = [];
if (fSet.has('merchant')) {
wanted.push('merchant', 'platform');
rules.push('merchant: exact store/chain name in Hebrew (NOT consumer club like ביחד בשבילך/הייטקזון).');
}
if (fSet.has('amount')) {
wanted.push('voucherKind', 'initialAmount', 'remainingAmount', 'paidAmount');
rules.push('voucherKind: "monetary" or "item". initialAmount=redeemable value (0 for item), paidAmount=cost.');
}
if (fSet.has('code')) {
wanted.push('code');
rules.push('code: exact barcode/coupon digits or alphanumeric code (no spaces, never phone numbers/dates).');
}
if (fSet.has('expiryDate')) {
wanted.push('purchaseOrIssueDate', 'expiryRaw', 'expiryDate');
rules.push('Dates DD/MM/YYYY! Purchase/order date ONLY in purchaseOrIssueDate. Fill expiryDate ("YYYY-MM-DD") ONLY if explicit expiry ("בתוקף עד","למימוש עד","Valid until"), else "".');
}
if (!wanted.length) return buildVoucherVisionPrompt();
return `Read ONLY these fields from the Israeli voucher image and return 1 compact JSON (no markdown, omit unseen fields):\nKeys: ${wanted.join(', ')}.\n${rules.join('\n')}`;
};
const reconcileTwoVoucherResults = (geminiNorm, groqNorm) => {
if (geminiNorm && !groqNorm) return { merged: geminiNorm, verifiedFields: [], conflicts: {}, mode: 'gemini_only' };
if (!geminiNorm && groqNorm) return { merged: groqNorm, verifiedFields: [], conflicts: {}, mode: 'groq_only' };
if (!geminiNorm && !groqNorm) return { merged: null, verifiedFields: [], conflicts: {}, mode: 'none' };
const gScore = scoreVoucherConfidence(geminiNorm, { primaryProvider: 'gemini' });
const qScore = scoreVoucherConfidence(groqNorm, { primaryProvider: 'groq' });
const merged = { ...geminiNorm };
const verifiedFields = [];
const conflicts = {};
const normS = (s) => cleanVoucherTextNoise(String(s || '')).toLowerCase();
const gMer = geminiNorm.merchant || '', qMer = groqNorm.merchant || '';
if (gMer && qMer && (normS(gMer) === normS(qMer) || normS(gMer).includes(normS(qMer)) || normS(qMer).includes(normS(gMer)))) {
merged.merchant = gMer.length >= qMer.length ? gMer : qMer;
verifiedFields.push('merchant');
} else if (!gMer && qMer) {
merged.merchant = qMer;
} else if (gMer && qMer) {
if (isClubPlatformName(gMer) && !isClubPlatformName(qMer)) {
merged.merchant = qMer;
} else if (qScore.scores.merchant > gScore.scores.merchant + 0.25) {
merged.merchant = qMer;
conflicts.merchant = [{ value: qMer, source: 'Groq' }, { value: gMer, source: 'Gemini' }];
} else {
merged.merchant = gMer;
if (!isClubPlatformName(qMer) && qMer.length >= 2) {
conflicts.merchant = [{ value: gMer, source: 'Gemini' }, { value: qMer, source: 'Groq' }];
}
}
}
if (!merged.title && groqNorm.title) merged.title = groqNorm.title;
const gAmt = geminiNorm.initialAmount || 0, qAmt = groqNorm.initialAmount || 0;
if (gAmt > 0 && qAmt > 0 && Math.abs(gAmt - qAmt) < 0.01) {
verifiedFields.push('amount');
} else if (gAmt === 0 && qAmt > 0 && geminiNorm.voucherKind !== 'item') {
merged.initialAmount = qAmt;
merged.remainingAmount = groqNorm.remainingAmount || qAmt;
merged.redeemedAmount = groqNorm.redeemedAmount || 0;
merged.voucherKind = 'monetary';
} else if (gAmt > 0 && qAmt > 0 && Math.abs(gAmt - qAmt) >= 0.01) {
const prefGroq = qScore.scores.amount > gScore.scores.amount + 0.15;
if (prefGroq) {
merged.initialAmount = qAmt;
merged.remainingAmount = groqNorm.remainingAmount || qAmt;
}
conflicts.amount = prefGroq
? [{ value: String(qAmt), source: 'Groq', label: `₪${qAmt}` }, { value: String(gAmt), source: 'Gemini', label: `₪${gAmt}` }]
: [{ value: String(gAmt), source: 'Gemini', label: `₪${gAmt}` }, { value: String(qAmt), source: 'Groq', label: `₪${qAmt}` }];
}
const gCode = String(geminiNorm.code || '').replace(/\s+/g, '');
const qCode = String(groqNorm.code || '').replace(/\s+/g, '');
if (gCode && qCode && gCode.toUpperCase() === qCode.toUpperCase()) {
merged.code = gCode;
verifiedFields.push('code');
} else if (!gCode && qCode) {
merged.code = qCode;
} else if (gCode && qCode) {
const gOk = !isPhoneOrDateLike(gCode) && gCode.length >= 6;
const qOk = !isPhoneOrDateLike(qCode) && qCode.length >= 6;
if (!gOk && qOk) merged.code = qCode;
else if (gOk && !qOk) merged.code = gCode;
else {
merged.code = gCode;
conflicts.code = [{ value: gCode, source: 'Gemini' }, { value: qCode, source: 'Groq' }];
}
}
const gExp = geminiNorm.expiryDate || '', qExp = groqNorm.expiryDate || '';
const today = todayISO(0);
if (gExp && qExp && gExp === qExp) {
merged.expiryDate = gExp;
verifiedFields.push('expiryDate');
} else if (!gExp && qExp && qExp > today) {
merged.expiryDate = qExp;
merged.expiryRaw = groqNorm.expiryRaw || merged.expiryRaw;
} else if (gExp && qExp) {
const gFut = gExp > today, qFut = qExp > today;
if (!gFut && qFut) merged.expiryDate = qExp;
else if (gFut && !qFut) merged.expiryDate = gExp;
else {
merged.expiryDate = gExp;
conflicts.expiryDate = [
{ value: gExp, source: 'Gemini', label: formatShortHebDate(gExp) },
{ value: qExp, source: 'Groq', label: formatShortHebDate(qExp) }
];
}
}
if (!merged.notes && groqNorm.notes) merged.notes = groqNorm.notes;
return { merged, verifiedFields, conflicts, mode: 'consensus' };
};
const callGeminiVisionStream = async (apiKey, dataUrl, prompt, opts = {}) => {
const m = String(dataUrl || '').match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
if (!m) throw new Error('bad_image');
const mimeType = m[1], base64Data = m[2];
const preferStrong = Boolean(opts.preferStrong);
const ttftMs = preferStrong ? 8500 : 5200;
const stallMs = 3800;
const disc = await discoverGeminiVisionModels(apiKey, Boolean(opts.forceRefresh));
const cooldowns = readVisionCooldownMap('gemini', apiKey);
const stickyWin = !preferStrong ? readStickyVisionWinner('gemini', apiKey) : '';
const rankedAll = [...disc.models].sort((a, b) => scoreGeminiVisionModel(b, preferStrong) - scoreGeminiVisionModel(a, preferStrong));
const healthy = [], cooled = [], seen = new Set();
const pushM = (id) => {
const c = String(id || '').replace(/^models\//, '').trim();
if (!c || seen.has(c) || scoreGeminiVisionModel(c, preferStrong) <= 0 || GeminiAIEngine.isZeroQuota(c, apiKey)) return;
seen.add(c);
if (cooldowns[c]) cooled.push(c); else healthy.push(c);
};
if (stickyWin && !cooldowns[stickyWin] && rankedAll.includes(stickyWin)) pushM(stickyWin);
rankedAll.forEach(pushM);
const queue = [...healthy, ...cooled];
if (!queue.length && rankedAll.length) rankedAll.slice(0, 2).forEach(c => { if (!queue.includes(c)) queue.push(c); });
if (!queue.length) throw new Error('no active Gemini models');
const tried = new Set();
let refreshedOn404 = !disc.fromCache;
const attemptLogs = [];
const executeStream = async (model, textPrompt, useSchema, useJsonMime, thinkMode) => {
const genCfg = { temperature: 0.05, maxOutputTokens: useJsonMime ? 1024 : 900 };
if (useJsonMime) genCfg.responseMimeType = 'application/json';
if (useJsonMime && useSchema) genCfg.responseSchema = VOUCHER_GEMINI_SCHEMA;
if (thinkMode === 'budget0' && (/^gemini-2\.5/i.test(model) || /^gemini-[3-9]/i.test(model) || /flash-lite-latest/i.test(model))) {
genCfg.thinkingConfig = { thinkingBudget: 0 };
}
const ctrl = new AbortController();
const onExt = () => ctrl.abort(new Error('cancelled'));
if (opts.signal) {
if (opts.signal.aborted) throw new Error('cancelled');
opts.signal.addEventListener('abort', onExt, { once: true });
}
let timer = setTimeout(() => ctrl.abort(new Error('ttft_timeout')), ttftMs);
const bumpStall = () => {
clearTimeout(timer);
timer = setTimeout(() => ctrl.abort(new Error('stream_stall')), stallMs);
};
const extractor = createStreamingVoucherJsonExtractor();
let gotToken = false;
try {
opts.onStatus?.(`📡 Gemini (${shortVisionModelName(model)})...`);
const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;
const res = await fetch(url, {
method: 'POST',
headers: { 'Content-Type': 'application/json' },
signal: ctrl.signal,
body: JSON.stringify({
contents: [{ role: 'user', parts: [{ inline_data: { mime_type: mimeType, data: base64Data } }, { text: textPrompt }] }],
generationConfig: genCfg
})
});
if (!res.ok) {
let detail = '';
try { detail = (await res.json())?.error?.message || ''; } catch {}
clearTimeout(timer);
if (res.status === 400 && thinkMode !== 'none') return await executeStream(model, textPrompt, useSchema, useJsonMime, 'none');
if (res.status === 400 && useSchema) return await executeStream(model, textPrompt, false, useJsonMime, 'none');
if (res.status === 400 && useJsonMime) return await executeStream(model, textPrompt, false, false, 'none');
const err = new Error(detail || `HTTP ${res.status}`);
err.status = res.status;
if (res.status === 429 && /limit:\s*0\b/i.test(detail)) GeminiAIEngine.markZeroQuota(model, apiKey);
throw err;
}
if (!res.body || typeof res.body.getReader !== 'function') {
const fullTxt = await res.text();
return { fullTxt, partialSnap: extractor.getSnapshot() };
}
const reader = res.body.getReader();
const decoder = new TextDecoder('utf-8');
let sseBuf = '';
let acc = '';
while (true) {
const { value, done } = await reader.read();
if (done) break;
bumpStall();
sseBuf += decoder.decode(value, { stream: true });
const lines = sseBuf.split('\n');
sseBuf = lines.pop() || '';
for (const rawLine of lines) {
const line = rawLine.replace(/\r$/, '').trim();
if (!line.startsWith('data:')) continue;
const pStr = line.slice(5).trim();
if (!pStr || pStr === '[DONE]') continue;
try {
const obj = JSON.parse(pStr);
const parts = (obj?.candidates?.[0]?.content?.parts || []).filter(p => p && !p.thought && typeof p.text === 'string');
const delta = parts.map(p => p.text).join('');
if (delta) {
if (!gotToken) {
gotToken = true;
opts.onFirstToken?.('gemini', model);
}
acc += delta;
const ex = extractor.push(delta);
if (ex.changed) opts.onPartialFields?.(ex.snapshot, ex.newlyCompleted, 'gemini', model);
}
} catch {}
}
}
decoder.decode();
return { fullTxt: acc.trim(), partialSnap: extractor.getSnapshot() };
} catch (err) {
const snap = extractor.getSnapshot();
if (gotToken && Object.keys(snap).length >= 1 && !opts.signal?.aborted) {
return { fullTxt: extractor.getFullText(), partialSnap: snap, partialRecovered: true };
}
throw err;
} finally {
clearTimeout(timer);
if (opts.signal) opts.signal.removeEventListener('abort', onExt);
}
};
let activeAttempts = 0;
let totalIters = 0;
while (activeAttempts < 3 && totalIters < 6 && queue.length) {
if (opts.signal?.aborted) throw new Error('cancelled');
const model = queue.shift();
if (tried.has(model)) continue;
tried.add(model);
totalIters++;
try {
const out = await executeStream(model, prompt, true, true, 'budget0');
activeAttempts++;
const clean = parseModelTextToVoucher(out.fullTxt) || (Object.keys(out.partialSnap || {}).length ? normalizeScannedVoucherJSON(out.partialSnap) : null);
if (clean) {
if (!preferStrong) saveStickyVisionWinner('gemini', apiKey, model);
if (out.partialRecovered) attemptLogs.push(`${shortVisionModelName(model)}: partial-recovered`);
return { data: clean, provider: 'gemini', providerLabel: 'Gemini', modelUsed: model, attemptLogs };
}
attemptLogs.push(`${shortVisionModelName(model)}: empty`);
} catch (err) {
if (opts.signal?.aborted || err.message === 'cancelled') throw err;
const shortErr = formatShortScanErr(err);
attemptLogs.push(`${shortVisionModelName(model)}: ${shortErr}`);
if (err.status === 401 || err.status === 403) { err.attemptLogs = attemptLogs; throw err; }
if (err.status === 404) {
markVisionModelCooldown('gemini', apiKey, model, 6 * 3600000);
if (!refreshedOn404) {
refreshedOn404 = true;
const fresh = await discoverGeminiVisionModels(apiKey, true);
const liveSorted = [...fresh.models].sort((a, b) => scoreGeminiVisionModel(b, preferStrong) - scoreGeminiVisionModel(a, preferStrong));
liveSorted.forEach(id => {
const c = String(id || '').replace(/^models\//, '').trim();
if (c && !tried.has(c) && !queue.includes(c)) queue.unshift(c);
});
}
continue;
}
activeAttempts++;
if (err.status === 429 || err.status === 503 || shortErr === 'timeout' || err.message === 'ttft_timeout') {
markVisionModelCooldown('gemini', apiKey, model);
}
}
}
const outErr = new Error(attemptLogs.join(', ') || 'Gemini Vision failed');
outErr.attemptLogs = attemptLogs;
throw outErr;
};
const callOpenAICompatVisionStream = async (provider, apiKey, dataUrl, prompt, opts = {}) => {
const cfg = AI_PROVIDERS[provider];
if (!cfg?.endpoint) throw new Error('no_endpoint');
const ttftMs = opts.preferStrong ? 9000 : 5500;
const stallMs = 3800;
let models = [];
let refreshedOn404 = true;
if (provider === 'groq') {
const disc = await discoverGroqVisionModels(apiKey, Boolean(opts.forceRefresh));
if (disc.noVisionModels) {
const err = new Error('no active vision models');
err.attemptLogs = ['groq: no active vision models'];
throw err;
}
models = [...disc.models];
refreshedOn404 = !disc.fromCache;
} else {
models = ['google/gemini-2.5-flash:free', 'meta-llama/llama-4-scout:free', 'qwen/qwen2.5-vl-72b-instruct:free', 'openrouter/free'];
}
const cooldowns = readVisionCooldownMap(provider, apiKey);
const stickyWin = readStickyVisionWinner(provider, apiKey);
const healthy = [], cooled = [], seen = new Set();
const pushM = (id) => {
if (!id || seen.has(id)) return;
seen.add(id);
if (cooldowns[id]) cooled.push(id); else healthy.push(id);
};
if (stickyWin && !cooldowns[stickyWin] && models.includes(stickyWin)) pushM(stickyWin);
models.forEach(pushM);
const queue = [...healthy, ...cooled];
const tried = new Set();
const attemptLogs = [];
const executeStream = async (model, textPrompt, useJsonFmt) => {
const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` };
if (provider === 'openrouter') {
headers['HTTP-Referer'] = window.location.origin || 'https://tabakman2-rgb.github.io';
headers['X-Title'] = 'Pulse Duo';
}
const body = {
model,
temperature: 0.05,
max_tokens: opts.maxTokens || 520,
stream: true,
messages: [{
role: 'user',
content: [
{ type: 'text', text: textPrompt },
{ type: 'image_url', image_url: { url: dataUrl } }
]
}]
};
if (useJsonFmt) body.response_format = { type: 'json_object' };
const ctrl = new AbortController();
const onExt = () => ctrl.abort(new Error('cancelled'));
if (opts.signal) {
if (opts.signal.aborted) throw new Error('cancelled');
opts.signal.addEventListener('abort', onExt, { once: true });
}
let timer = setTimeout(() => ctrl.abort(new Error('ttft_timeout')), ttftMs);
const bumpStall = () => {
clearTimeout(timer);
timer = setTimeout(() => ctrl.abort(new Error('stream_stall')), stallMs);
};
const extractor = createStreamingVoucherJsonExtractor();
let gotToken = false;
try {
opts.onStatus?.(`⚡ ${cfg.name} (${shortVisionModelName(model)})...`);
const res = await fetch(cfg.endpoint, { method: 'POST', headers, signal: ctrl.signal, body: JSON.stringify(body) });
if (!res.ok) {
let detail = '';
try { const ej = await res.json(); detail = ej?.error?.message || ej?.message || ''; } catch {}
clearTimeout(timer);
if (res.status === 400 && useJsonFmt) return await executeStream(model, textPrompt, false);
const err = new Error(detail || `HTTP ${res.status}`);
err.status = res.status;
throw err;
}
if (!res.body || typeof res.body.getReader !== 'function') {
const fullTxt = await res.text();
return { fullTxt, partialSnap: extractor.getSnapshot() };
}
const reader = res.body.getReader();
const decoder = new TextDecoder('utf-8');
let sseBuf = '';
let acc = '';
while (true) {
const { value, done } = await reader.read();
if (done) break;
bumpStall();
sseBuf += decoder.decode(value, { stream: true });
const lines = sseBuf.split('\n');
sseBuf = lines.pop() || '';
for (const rawLine of lines) {
const line = rawLine.replace(/\r$/, '').trim();
if (!line.startsWith('data:')) continue;
const pStr = line.slice(5).trim();
if (!pStr || pStr === '[DONE]') continue;
try {
const obj = JSON.parse(pStr);
const delta = String(obj?.choices?.[0]?.delta?.content || '');
if (delta) {
if (!gotToken) {
gotToken = true;
opts.onFirstToken?.(provider, model);
}
acc += delta;
const ex = extractor.push(delta);
if (ex.changed) opts.onPartialFields?.(ex.snapshot, ex.newlyCompleted, provider, model);
}
} catch {}
}
}
decoder.decode();
return { fullTxt: acc.trim(), partialSnap: extractor.getSnapshot() };
} catch (err) {
const snap = extractor.getSnapshot();
if (gotToken && Object.keys(snap).length >= 1 && !opts.signal?.aborted) {
return { fullTxt: extractor.getFullText(), partialSnap: snap, partialRecovered: true };
}
throw err;
} finally {
clearTimeout(timer);
if (opts.signal) opts.signal.removeEventListener('abort', onExt);
}
};
for (let attempt = 0; attempt < 3 && queue.length; attempt++) {
if (opts.signal?.aborted) throw new Error('cancelled');
const model = queue.shift();
if (!model || tried.has(model)) continue;
tried.add(model);
try {
const out = await executeStream(model, prompt, true);
const clean = parseModelTextToVoucher(out.fullTxt) || (Object.keys(out.partialSnap || {}).length ? normalizeScannedVoucherJSON(out.partialSnap) : null);
if (clean) {
saveStickyVisionWinner(provider, apiKey, model);
return { data: clean, provider, providerLabel: cfg.name, modelUsed: model, attemptLogs };
}
attemptLogs.push(`${shortVisionModelName(model)}: empty`);
} catch (err) {
if (opts.signal?.aborted || err.message === 'cancelled') throw err;
const shortErr = formatShortScanErr(err);
attemptLogs.push(`${shortVisionModelName(model)}: ${shortErr}`);
if (err.status === 401 || err.status === 403) { err.attemptLogs = attemptLogs; throw err; }
if (err.status === 429 || err.status === 503 || shortErr === 'timeout' || err.message === 'ttft_timeout') {
markVisionModelCooldown(provider, apiKey, model);
}
if (provider === 'groq' && err.status === 404 && !refreshedOn404) {
refreshedOn404 = true;
const fresh = await discoverGroqVisionModels(apiKey, true);
fresh.models.forEach(m => { if (!tried.has(m) && !queue.includes(m)) queue.push(m); });
}
}
}
const outErr = new Error(attemptLogs.join(', ') || `${cfg.name} Vision failed`);
outErr.attemptLogs = attemptLogs;
throw outErr;
};
const scanVoucherImageStreamingAdaptive = async (dataUrl, opts = {}) => {
const keys = getAllSavedAIKeys();
const hasGem = Boolean(keys.gemini);
const hasGroq = Boolean(keys.groq);
const hasOr = Boolean(keys.openrouter);
let hasEdge = false;
try { hasEdge = Boolean((localStorage.getItem('ra_v72_edge_url') || '').trim()); } catch {}
if (!hasGem && !hasGroq && !hasOr && !hasEdge) {
return { status: 'no_key', data: null, providerLabel: '', modelUsed: '', fallbackNote: '', durationMs: 0 };
}
const imgHash = computeScanImageHash(dataUrl);
if (!opts.forceRefresh && !opts.preferStrong && imgHash && vchScanHashCache.has(imgHash)) {
const cached = vchScanHashCache.get(imgHash);
return { ...cached, fromCache: true, durationMs: 5 };
}
const tStart = Date.now();
const prompt = buildVoucherVisionPrompt();
const logs = [];
let liveOwner = ''; 
if (!opts.bypassEdge && hasEdge && !opts.signal?.aborted) {
let edgeUrl = '', edgeToken = '';
try {
edgeUrl = (localStorage.getItem('ra_v72_edge_url') || '').trim().replace(/\/$/, '');
edgeToken = (localStorage.getItem('ra_v72_edge_token') || '').trim();
} catch {}
if (edgeUrl) {
const dm = String(dataUrl || '').match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
if (dm) {
const edgeCtrl = new AbortController();
const edgeTimer = setTimeout(() => edgeCtrl.abort(new Error('edge_timeout')), 10500);
const onExtAbort = () => edgeCtrl.abort(new Error('cancelled'));
if (opts.signal) opts.signal.addEventListener('abort', onExtAbort, { once: true });
try {
opts.onStatus?.('🌐 סורק במהירות דרך שער Edge...');
const eRes = await fetch(`${edgeUrl}/ai/parallel-vision`, {
method: 'POST',
signal: edgeCtrl.signal,
headers: {
'Content-Type': 'application/json',
...(edgeToken ? { Authorization: `Bearer ${edgeToken}` } : {})
},
body: JSON.stringify({ mimeType: dm[1], base64Data: dm[2], prompt, multiVoucher: false, maxTokens: 560, budgetMs: 8200 })
});
if (eRes && eRes.ok) {
const eData = await eRes.json();
app._recordEdgeVisionTelemetry?.(eData);
const gNorm = eData.gemini?.parsed ? normalizeScannedVoucherJSON(eData.gemini.parsed) : null;
const qNorm = eData.groq?.parsed ? normalizeScannedVoucherJSON(eData.groq.parsed) : null;
const rec = reconcileTwoVoucherResults(gNorm, qNorm);
if (rec?.merged) {
opts.onPartialFields?.(rec.merged, rec.merged, 'edge', eData.colo || 'TLV');
const out = {
status: 'ok',
data: rec.merged,
providerLabel: (gNorm && qNorm) ? 'TLV Edge (Gemini+Groq)' : (gNorm ? 'TLV Edge (Gemini)' : 'TLV Edge (Groq)'),
modelUsed: eData.colo ? `${eData.colo}` : 'edge',
fallbackNote: '',
verifiedFields: rec.verifiedFields || [],
conflicts: rec.conflicts || {},
durationMs: Date.now() - tStart
};
if (imgHash) {
if (vchScanHashCache.size > 24) vchScanHashCache.delete(vchScanHashCache.keys().next().value);
vchScanHashCache.set(imgHash, out);
}
return out;
}
logs.push('edge: empty');
} else if (eRes) {
logs.push(`edge: HTTP ${eRes.status}`);
}
} catch (eErr) {
if (opts.signal?.aborted) {
return { status: 'cancelled', data: null, durationMs: Date.now() - tStart };
}
logs.push(`edge: ${formatShortScanErr(eErr)}`);
} finally {
clearTimeout(edgeTimer);
if (opts.signal) opts.signal.removeEventListener('abort', onExtAbort);
}
}
}
}
const makeCallbacks = (prov) => ({
signal: opts.signal,
forceRefresh: Boolean(opts.forceRefresh),
preferStrong: Boolean(opts.preferStrong),
onStatus: (msg) => { if (!liveOwner) opts.onStatus?.(msg); },
onFirstToken: (p, m) => {
if (!liveOwner) {
liveOwner = p;
opts.onStatus?.(`✨ מפענח חי (${p === 'gemini' ? 'Gemini' : p === 'groq' ? 'Groq' : 'AI'} • ${shortVisionModelName(m)})...`);
}
},
onPartialFields: (snap, newly, p, m) => {
if (liveOwner === p || !liveOwner) {
liveOwner = p;
opts.onPartialFields?.(snap, newly, p, m);
}
}
});
if (hasGem && hasGroq) {
const HEDGE_DELAY_MS = 2200;
let groqPromise = null;
let hedgeTimer = null;
let gemSettled = false;
let gemRes = null, gemErr = null;
let groqRes = null, groqErr = null;
const launchGroq = (reasonTag) => {
if (groqPromise || opts.signal?.aborted) return;
logs.push(`hedge:${reasonTag}`);
if (!liveOwner) opts.onStatus?.('⚡ Gemini מתעכב — מזניק Groq במקביל...');
groqPromise = callOpenAICompatVisionStream('groq', keys.groq, dataUrl, prompt, makeCallbacks('groq'))
.then(r => { groqRes = r; return r; })
.catch(e => { groqErr = e; logs.push(`groq[${(e?.attemptLogs || [formatShortScanErr(e)]).slice(0, 3).join(', ')}]`); return null; });
};
const gemPromise = callGeminiVisionStream(keys.gemini, dataUrl, prompt, makeCallbacks('gemini'))
.then(r => { gemSettled = true; gemRes = r; clearTimeout(hedgeTimer); return r; })
.catch(e => {
gemSettled = true; gemErr = e; clearTimeout(hedgeTimer);
logs.push(`gemini[${(e?.attemptLogs || [formatShortScanErr(e)]).slice(0, 3).join(', ')}]`);
if (!opts.signal?.aborted) launchGroq('gemini_fail');
return null;
});
hedgeTimer = setTimeout(() => {
if (!liveOwner && !gemSettled && !opts.signal?.aborted) {
launchGroq('2.2s_ttft');
}
}, HEDGE_DELAY_MS);
await gemPromise;
clearTimeout(hedgeTimer);
if (opts.signal?.aborted) {
return { status: 'cancelled', data: null, durationMs: Date.now() - tStart };
}
if (groqPromise) {
await Promise.race([groqPromise, new Promise(r => setTimeout(r, 3500))]);
}
if (gemRes?.data && !groqPromise) {
const conf = scoreVoucherConfidence(gemRes.data, { primaryProvider: 'gemini' });
if (conf.needsCrossCheck && conf.uncertainFields.length && !opts.signal?.aborted) {
const verifyPrompt = buildTargetedVerifyPrompt(conf.uncertainFields);
opts.onShadowVerifyStart?.(conf.uncertainFields);
callOpenAICompatVisionStream('groq', keys.groq, dataUrl, verifyPrompt, {
signal: opts.signal,
maxTokens: 200
}).then(qVerify => {
if (opts.signal?.aborted || !qVerify?.data) {
opts.onShadowVerifyDone?.(null);
return;
}
const rec = reconcileTwoVoucherResults(gemRes.data, qVerify.data);
opts.onShadowVerifyDone?.({
...rec,
secondProvider: 'Groq',
secondModel: qVerify.modelUsed || ''
});
}).catch(() => {
opts.onShadowVerifyDone?.(null);
});
}
const out = {
status: 'ok',
data: gemRes.data,
providerLabel: gemRes.providerLabel,
modelUsed: gemRes.modelUsed || '',
fallbackNote: [...logs, ...(gemRes.attemptLogs || [])].filter(Boolean).join(' | '),
verifiedFields: [],
conflicts: {},
durationMs: Date.now() - tStart
};
if (imgHash) {
if (vchScanHashCache.size > 24) vchScanHashCache.delete(vchScanHashCache.keys().next().value);
vchScanHashCache.set(imgHash, out);
}
return out;
}
if (gemRes?.data || groqRes?.data) {
const rec = reconcileTwoVoucherResults(gemRes?.data || null, groqRes?.data || null);
const provLbl = (gemRes?.data && groqRes?.data)
? 'Gemini + Groq'
: (gemRes?.data ? gemRes.providerLabel : groqRes.providerLabel);
const modLbl = (gemRes?.data && groqRes?.data)
? `${shortVisionModelName(gemRes.modelUsed)} + ${shortVisionModelName(groqRes.modelUsed)}`
: (gemRes?.modelUsed || groqRes?.modelUsed || '');
const out = {
status: 'ok',
data: rec.merged,
providerLabel: provLbl,
modelUsed: modLbl,
fallbackNote: [...logs, ...(gemRes?.attemptLogs || []), ...(groqRes?.attemptLogs || [])].filter(Boolean).join(' | '),
verifiedFields: rec.verifiedFields || [],
conflicts: rec.conflicts || {},
durationMs: Date.now() - tStart
};
if (imgHash) {
if (vchScanHashCache.size > 24) vchScanHashCache.delete(vchScanHashCache.keys().next().value);
vchScanHashCache.set(imgHash, out);
}
return out;
}
if (hasOr && !opts.signal?.aborted) {
try {
const orRes = await callOpenAICompatVisionStream('openrouter', keys.openrouter, dataUrl, prompt, makeCallbacks('openrouter'));
if (orRes?.data) {
return {
status: 'ok',
data: orRes.data,
providerLabel: orRes.providerLabel,
modelUsed: orRes.modelUsed || '',
fallbackNote: [...logs, ...(orRes.attemptLogs || [])].filter(Boolean).join(' | '),
verifiedFields: [],
conflicts: {},
durationMs: Date.now() - tStart
};
}
} catch (e) {
logs.push(`openrouter: ${formatShortScanErr(e)}`);
}
}
const errSummary = logs.join(' | ') || 'שגיאת סריקה';
return { status: 'error', data: null, error: errSummary, fallbackNote: errSummary, durationMs: Date.now() - tStart };
}
const singleOrder = [];
if (hasGem) singleOrder.push({ provider: 'gemini', key: keys.gemini });
if (hasGroq) singleOrder.push({ provider: 'groq', key: keys.groq });
if (hasOr) singleOrder.push({ provider: 'openrouter', key: keys.openrouter });
for (const item of singleOrder) {
if (opts.signal?.aborted) return { status: 'cancelled', data: null, durationMs: Date.now() - tStart };
try {
const res = item.provider === 'gemini'
? await callGeminiVisionStream(item.key, dataUrl, prompt, makeCallbacks('gemini'))
: await callOpenAICompatVisionStream(item.provider, item.key, dataUrl, prompt, makeCallbacks(item.provider));
if (res?.data) {
const out = {
status: 'ok',
data: res.data,
providerLabel: res.providerLabel,
modelUsed: res.modelUsed || '',
fallbackNote: [...logs, ...(res.attemptLogs || [])].filter(Boolean).join(' | '),
verifiedFields: [],
conflicts: {},
durationMs: Date.now() - tStart
};
if (imgHash) {
if (vchScanHashCache.size > 24) vchScanHashCache.delete(vchScanHashCache.keys().next().value);
vchScanHashCache.set(imgHash, out);
}
return out;
}
} catch (e) {
if (opts.signal?.aborted || e.message === 'cancelled') return { status: 'cancelled', data: null, durationMs: Date.now() - tStart };
logs.push(`${item.provider}[${(e?.attemptLogs || [formatShortScanErr(e)]).slice(0, 3).join(', ')}]`);
}
}
const errSummary = logs.join(' | ') || 'שגיאת סריקה';
return { status: 'error', data: null, error: errSummary, fallbackNote: errSummary, durationMs: Date.now() - tStart };
};
const mediaMemCache = new Map();
const loadPendingMediaSet = () => {
try {
const arr = JSON.parse(localStorage.getItem(PENDING_MEDIA_LS_KEY) || '[]');
return new Set(Array.isArray(arr) ? arr.filter(Boolean) : []);
} catch { return new Set(); }
};
const savePendingMediaSet = (set) => {
try { localStorage.setItem(PENDING_MEDIA_LS_KEY, JSON.stringify(Array.from(set))); } catch {}
};
const getMediaBaseUrl = () => (app.cloud && app.cloud.base) ? `${app.cloud.base}_media` : '';
const mediaCacheKey = (imageId) => `https://pulse-duo.local/media/${encodeURIComponent(imageId)}`;
const putMediaLocalCache = async (imageId, dataUrl) => {
if (!imageId || !dataUrl) return;
mediaMemCache.set(imageId, dataUrl);
if ('caches' in window) {
try {
const c = await caches.open(MEDIA_CACHE_NAME);
await c.put(mediaCacheKey(imageId), new Response(dataUrl, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } }));
} catch {}
}
};
const getMediaLocalCache = async (imageId) => {
if (!imageId) return '';
if (mediaMemCache.has(imageId)) return mediaMemCache.get(imageId);
if ('caches' in window) {
try {
const c = await caches.open(MEDIA_CACHE_NAME);
const res = await c.match(mediaCacheKey(imageId));
if (res) {
const txt = await res.text();
if (txt && txt.startsWith('data:image/')) {
mediaMemCache.set(imageId, txt);
return txt;
}
}
} catch {}
}
return '';
};
const removeMediaLocalCache = async (imageId) => {
if (!imageId) return;
mediaMemCache.delete(imageId);
const pset = loadPendingMediaSet();
if (pset.delete(imageId)) savePendingMediaSet(pset);
if ('caches' in window) {
try {
const c = await caches.open(MEDIA_CACHE_NAME);
await c.delete(mediaCacheKey(imageId));
} catch {}
}
};
const uploadMediaToCloud = async (imageId, dataUrl) => {
const mBase = getMediaBaseUrl();
if (!mBase || !imageId || !dataUrl) return { ok: false, auth: false };
try {
const res = await fetchWithTimeout(`${mBase}/${encodeURIComponent(imageId)}.json`, {
method: 'PUT',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify({ dataUrl, updatedAt: new Date().toISOString() })
}, 15000);
if (res.status === 401 || res.status === 403) {
app._vchMediaAuthBlocked = true;
const pset = loadPendingMediaSet();
pset.add(imageId);
savePendingMediaSet(pset);
return { ok: false, auth: true };
}
if (!res.ok) throw new Error(res.status);
app._vchMediaAuthBlocked = false;
const pset = loadPendingMediaSet();
if (pset.delete(imageId)) savePendingMediaSet(pset);
return { ok: true, auth: false };
} catch {
const pset = loadPendingMediaSet();
pset.add(imageId);
savePendingMediaSet(pset);
return { ok: false, auth: false };
}
};
const loadVoucherImage = async (imageId) => {
if (!imageId) return { dataUrl: '', error: '' };
const local = await getMediaLocalCache(imageId);
if (local) return { dataUrl: local, error: '' };
const mBase = getMediaBaseUrl();
if (!mBase) return { dataUrl: '', error: 'לא מחובר לענן Firebase' };
try {
const res = await fetchWithTimeout(`${mBase}/${encodeURIComponent(imageId)}.json`, {}, 12000);
if (res.status === 401 || res.status === 403) {
app._vchMediaAuthBlocked = true;
return { dataUrl: '', error: 'auth' };
}
if (!res.ok) return { dataUrl: '', error: `HTTP ${res.status}` };
const data = await res.json();
const url = typeof data === 'string' ? data : (data?.dataUrl || '');
if (!url || !url.startsWith('data:image/')) return { dataUrl: '', error: 'not_found' };
await putMediaLocalCache(imageId, url);
return { dataUrl: url, error: '' };
} catch {
return { dataUrl: '', error: 'offline' };
}
};
const deleteVoucherMedia = async (imageId) => {
if (!imageId) return;
const stillReferenced = Object.values(app.vouchersMap || {}).some(v => v && v.imageId === imageId);
if (stillReferenced) return;
await removeMediaLocalCache(imageId);
const mBase = getMediaBaseUrl();
if (!mBase) return;
try {
await fetchWithTimeout(`${mBase}/${encodeURIComponent(imageId)}.json`, { method: 'DELETE' }, 8000);
} catch {}
};
const getUsedVoucherDaysLeft = (v) => {
if (!v || !v.used) return VOUCHER_ARCHIVE_RETENTION_DAYS;
const ts = Date.parse(v.usedAt || v.updatedAt || v.createdAt || '');
if (!Number.isFinite(ts) || ts <= 0) return VOUCHER_ARCHIVE_RETENTION_DAYS;
const elapsedDays = Math.floor((Date.now() - ts) / 86400000);
return Math.max(0, VOUCHER_ARCHIVE_RETENTION_DAYS - elapsedDays);
};
let lastVoucherPruneTs = 0;
const pruneExpiredUsedVouchers = (force = false) => {
const now = Date.now();
if (!force && (now - lastVoucherPruneTs) < 3600000) return 0;
lastVoucherPruneTs = now;
const cutoffMs = VOUCHER_ARCHIVE_RETENTION_DAYS * 86400000;
const expired = Object.values(app.vouchersMap || {}).filter(v => {
if (!v || !v.used) return false;
const ts = Date.parse(v.usedAt || v.updatedAt || v.createdAt || '');
return Number.isFinite(ts) && ts > 0 && (now - ts) >= cutoffMs;
});
if (!expired.length) return 0;
for (const v of expired) {
delete app.vouchersMap[v.id];
app.cloud.atomicWrite('vouchers', v.id, null);
if (v.imageId) deleteVoucherMedia(v.imageId);
}
app.logAudit('ניקוי אוטומטי ארכיון שוברים', `${expired.length} שוברים (>${VOUCHER_ARCHIVE_RETENTION_DAYS} יום)`);
app.saveLocal('vouchers', 'audit');
if (app.tab === 'vouchers') app.renderMainPreservingFocus();
return expired.length;
};
const flushPendingVoucherMedia = async (silent = true) => {
const pset = loadPendingMediaSet();
if (!pset.size || !getMediaBaseUrl()) return 0;
let synced = 0;
for (const imgId of Array.from(pset)) {
const dataUrl = await getMediaLocalCache(imgId);
if (!dataUrl) {
pset.delete(imgId);
savePendingMediaSet(pset);
continue;
}
const r = await uploadMediaToCloud(imgId, dataUrl);
if (r.ok) synced++;
else if (r.auth) break;
}
if (!silent && synced > 0) {
app.toast(`☁️ ${synced} צילומי מסך של שוברים סונכרנו לענן!`, 'emerald');
}
if (synced > 0 && app.tab === 'vouchers') app.renderMainPreservingFocus();
return synced;
};
const detectBrightCardCrop = (img, origW, origH) => {
let c = null;
try {
const sampleMax = 144;
const sc = Math.min(1, sampleMax / Math.max(origW, origH));
const sw = Math.max(16, Math.round(origW * sc));
const sh = Math.max(16, Math.round(origH * sc));
c = document.createElement('canvas');
c.width = sw;
c.height = sh;
const ctx = c.getContext('2d', { willReadFrequently: true });
ctx.drawImage(img, 0, 0, sw, sh);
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
};
const loadImageSourceLowRam = async (file) => {
if (typeof createImageBitmap === 'function') {
try {
const bmp = await createImageBitmap(file);
return {
src: bmp,
w: bmp.width || 800,
h: bmp.height || 800,
release: () => { try { bmp.close?.(); } catch {} }
};
} catch {}
}
const objUrl = URL.createObjectURL(file);
try {
const img = await new Promise((resolve, reject) => {
const el = new Image();
el.decoding = 'async';
el.onload = () => resolve(el);
el.onerror = () => reject(new Error('decode_failed'));
el.src = objUrl;
});
return {
src: img,
w: img.naturalWidth || img.width || 800,
h: img.naturalHeight || img.height || 800,
release: () => { try { img.src = ''; URL.revokeObjectURL(objUrl); } catch {} }
};
} catch (err) {
try { URL.revokeObjectURL(objUrl); } catch {}
throw err;
}
};
const renderVoucherCanvasRegion = (imgSrc, sx, sy, sw, sh, maxDim, qHigh, qLow, maxLen, enhanceContrast = false) => {
const scale = Math.min(1, maxDim / Math.max(sw, sh));
const w = Math.max(1, Math.round(sw * scale));
const h = Math.max(1, Math.round(sh * scale));
const canvas = document.createElement('canvas');
canvas.width = w;
canvas.height = h;
try {
const ctx = canvas.getContext('2d');
ctx.imageSmoothingEnabled = true;
ctx.imageSmoothingQuality = 'high';
ctx.fillStyle = '#ffffff';
ctx.fillRect(0, 0, w, h);
if (enhanceContrast) { try { ctx.filter = 'contrast(1.08)'; } catch {} }
ctx.drawImage(imgSrc, sx, sy, sw, sh, 0, 0, w, h);
if (enhanceContrast) { try { ctx.filter = 'none'; } catch {} }
let url = canvas.toDataURL('image/jpeg', qHigh);
if (maxLen && url.length > maxLen) {
url = canvas.toDataURL('image/jpeg', qLow);
}
const kb = Math.max(1, Math.round((url.length * 0.75) / 1024));
return { url, w, h, kb };
} finally {
canvas.width = 0;
canvas.height = 0;
}
};
const compressVoucherImageMainThread = async (file, opts = {}) => {
if (!file) throw new Error('no_file');
const hdMode = Boolean(opts.hdMode);
const batchMode = Boolean(opts.batchMode) && !hdMode;
const loaded = await loadImageSourceLowRam(file);
try {
const origW = loaded.w;
const origH = loaded.h;
const cardBox = detectBrightCardCrop(loaded.src, origW, origH);
const storeRes = opts.scanOnly
? null
: renderVoucherCanvasRegion(loaded.src, 0, 0, origW, origH, 1280, 0.78, 0.66, 300000);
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
const scanRes = renderVoucherCanvasRegion(loaded.src, sx, sy, sw, sh, scanMaxDim, scanQHigh, scanQLow, scanMaxLen, true);
return {
dataUrl: storeRes ? storeRes.url : '',
scanDataUrl: scanRes.url,
scanKb: scanRes.kb,
scanDims: `${scanRes.w}×${scanRes.h}`,
hasBrightCrop: Boolean(cardBox),
width: storeRes ? storeRes.w : scanRes.w,
height: storeRes ? storeRes.h : scanRes.h,
kb: storeRes ? storeRes.kb : scanRes.kb
};
} finally {
loaded.release();
}
};
let _imgWorker = null;
let _imgWorkerSeq = 0;
let _imgWorkerFailed = false;
const _imgWorkerPending = new Map();
const getImgCompressWorker = () => {
if (_imgWorkerFailed || typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap !== 'function') {
return null;
}
if (_imgWorker) return _imgWorker;
try {
const wUrl = new URL('./img-compress-worker.js?v=7.4.1', import.meta.url);
const w = new Worker(wUrl);
w.onmessage = (ev) => {
const { id, ok, result, error } = ev.data || {};
const entry = _imgWorkerPending.get(id);
if (!entry) return;
_imgWorkerPending.delete(id);
clearTimeout(entry.timer);
if (ok && result) entry.resolve(result);
else entry.reject(new Error(error || 'worker_failed'));
};
w.onerror = () => {
_imgWorkerFailed = true;
for (const [, entry] of _imgWorkerPending) {
clearTimeout(entry.timer);
entry.reject(new Error('worker_crash'));
}
_imgWorkerPending.clear();
try { w.terminate(); } catch {}
_imgWorker = null;
};
_imgWorker = w;
return w;
} catch {
_imgWorkerFailed = true;
return null;
}
};
const compressVoucherImage = async (file, opts = {}) => {
if (!file) throw new Error('no_file');
const w = getImgCompressWorker();
if (w) {
try {
return await new Promise((resolve, reject) => {
const id = ++_imgWorkerSeq;
const timer = setTimeout(() => {
_imgWorkerPending.delete(id);
reject(new Error('worker_timeout'));
}, 9000);
_imgWorkerPending.set(id, { resolve, reject, timer });
w.postMessage({ id, file, opts });
});
} catch {
}
}
return compressVoucherImageMainThread(file, opts);
};
const captureVoucherFormDraftFromDOM = () => {
const d = app.voucherDraft;
if (!d) return;
const read = (id, cur) => {
const el = document.getElementById(id);
return el ? el.value : cur;
};
d.merchant = read('vch-merchant', d.merchant);
d.title = read('vch-title', d.title);
d.amountStr = read('vch-amount', d.amountStr);
d.redeemedStr = read('vch-redeemed', d.redeemedStr);
d.expDay = read('vch-exp-day', d.expDay);
d.expMonth = read('vch-exp-month', d.expMonth);
d.expYear = read('vch-exp-year', d.expYear);
d.code = read('vch-code', d.code);
d.notes = read('vch-notes', d.notes);
const tpEl = document.getElementById('vch-is-travel-pass');
if (tpEl) d.isTravelPass = Boolean(tpEl.checked);
d.pasteTextDraft = read('vch-paste-text-input', d.pasteTextDraft);
};
const updateVoucherFormRemainingPreview = () => {
const box = document.getElementById('vch-form-rem-preview');
if (!box) return;
const initVal = Math.max(0, parseFloat(document.getElementById('vch-amount')?.value || '0') || 0);
const redVal = Math.max(0, parseFloat(document.getElementById('vch-redeemed')?.value || '0') || 0);
if (initVal > 0 && redVal > 0) {
const remAg = Math.max(0, Math.round((initVal - redVal) * 100));
const redAg = Math.min(Math.round(initVal * 100), Math.round(redVal * 100));
box.classList.remove('hidden');
box.textContent = remAg > 0
? `💰 נותרו למימוש: ${formatILS(remAg)} (מומשו ${formatILS(redAg)} מתוך ${formatILS(Math.round(initVal * 100))})`
: `✅ יתרה ₪0 — השובר יישמר כנוצל במלואו`;
} else {
box.classList.add('hidden');
}
};
const updateVoucherBalanceLivePreview = () => {
const v = app.voucherBalanceId ? app.vouchersMap?.[app.voucherBalanceId] : null;
if (!v) return;
const curAg = v.amountAgorot || 0;
const rawNew = String(document.getElementById('vch-bal-new')?.value ?? '').trim();
const newNum = rawNew === '' ? NaN : Math.max(0, parseFloat(rawNew));
const nextAg = Number.isFinite(newNum) ? Math.round(newNum * 100) : curAg;
const diffAg = Math.max(0, curAg - nextAg);
const preview = document.getElementById('vch-bal-live-preview');
const btn = document.getElementById('vch-bal-submit-btn');
if (preview) {
if (diffAg > 0 && nextAg > 0) {
preview.textContent = `💸 מומש ${formatILS(diffAg)} ← נותרו ${formatILS(nextAg)} למימוש`;
preview.style.background = 'rgba(13,148,136,0.14)';
preview.style.color = 'var(--teal)';
} else if (nextAg === 0 && curAg > 0) {
preview.textContent = `✅ השובר מומש במלואו (${formatILS(curAg)}) — יעבור לשוברים שנוצלו`;
preview.style.background = 'var(--emerald-soft)';
preview.style.color = 'var(--emerald)';
} else {
preview.textContent = `יתרה נוכחית: ${formatILS(curAg)}${v.initialAmountAgorot > curAg ? ` (מתוך ${formatILS(v.initialAmountAgorot)})` : ''}`;
preview.style.background = '';
preview.style.color = '';
}
}
if (btn) {
if (nextAg === 0 && curAg > 0) btn.textContent = '✅ סמן שמומש במלואו (₪0)';
else if (diffAg > 0) btn.textContent = `💸 רשום מימוש ${formatILS(diffAg)} (נותרו ${formatILS(nextAg)})`;
else btn.textContent = `💾 שמור יתרה (${formatILS(nextAg)})`;
}
};
const applyParsedVoucherToDraft = (s, { overwriteExisting = false, providerLabel = 'AI', modelUsed = '', fallbackNote = '', modeTag = '', durationMs = 0 } = {}) => {
const d = app.voucherDraft;
if (!d || !s) return 0;
let filledCount = 0;
const setIf = (key, val) => {
if (!val) return;
if (overwriteExisting || !String(d[key] || '').trim()) {
d[key] = String(val);
filledCount++;
}
};
setIf('merchant', s.merchant);
setIf('title', s.title);
if (s.initialAmount > 0 && (overwriteExisting || !String(d.amountStr || '').trim())) {
d.amountStr = String(s.initialAmount);
filledCount++;
}
if (s.redeemedAmount > 0 && (overwriteExisting || !String(d.redeemedStr || '').trim())) {
d.redeemedStr = String(s.redeemedAmount);
filledCount++;
}
setIf('code', s.code);
setIf('notes', s.notes);
if (s.expiryDate && (overwriteExisting || (!d.expDay && !d.expMonth && !d.expYear))) {
const parts = splitIsoDateParts(s.expiryDate);
d.expDay = parts.d;
d.expMonth = parts.m;
d.expYear = parts.y;
filledCount++;
}
d.aiStatus = 'ok';
d.aiProvider = providerLabel || 'AI';
d.aiModel = shortVisionModelName(modelUsed || '');
d.aiDurationMs = Math.max(0, Math.round(Number(durationMs) || 0));
d.aiRawText = s.rawText || '';
d.aiFallbackNote = fallbackNote || '';
const secStr = d.aiDurationMs > 0 ? `${(d.aiDurationMs / 1000).toFixed(1)} שנ׳` : '';
const suffixParts = [d.aiProvider, d.aiModel, secStr, modeTag].filter(Boolean).join(' • ');
d.aiMessage = filledCount
? `✨ מולאו ${filledCount} שדות (${suffixParts}) — בדוק ואשר`
: `✨ נסרק (${suffixParts}) — השדות הקיימים נשמרו`;
FeedbackEngine.play('pop', app.settings.soundEnabled);
return filledCount;
};
let _vchActiveScanAbort = null;
let _vchElapsedTimer = null;
const stopActiveVoucherScan = (silent = false) => {
if (_vchElapsedTimer) { clearInterval(_vchElapsedTimer); _vchElapsedTimer = null; }
if (_vchActiveScanAbort) {
try { _vchActiveScanAbort.abort(new Error('cancelled')); } catch {}
_vchActiveScanAbort = null;
}
document.querySelectorAll('.vch-field-shimmer').forEach(el => el.classList.remove('vch-field-shimmer'));
if (!silent && app.voucherDraft && app.voucherDraft.aiStatus === 'scanning') {
app._vchScanSeq++;
app.voucherDraft.aiStatus = 'idle';
app.voucherDraft.aiMessage = '';
if (app.sheet === 'v681-voucher-form') app.renderSheet();
}
};
const setEmptyFieldsShimmer = (active) => {
const ids = ['vch-merchant', 'vch-title', 'vch-amount', 'vch-code', 'vch-exp-day', 'vch-exp-month', 'vch-exp-year', 'vch-notes'];
for (const id of ids) {
const el = document.getElementById(id);
if (!el) continue;
if (active && !String(el.value || '').trim()) el.classList.add('vch-field-shimmer');
else el.classList.remove('vch-field-shimmer');
}
};
const patchVoucherInputLive = (elId, draftKey, value, overwrite = false) => {
const d = app.voucherDraft;
if (!d || !value) return false;
if (d._userTouched && d._userTouched.has(draftKey)) return false;
if (!overwrite && String(d[draftKey] || '').trim()) return false;
if (String(d[draftKey] || '') === String(value)) return false;
d[draftKey] = String(value);
const el = document.getElementById(elId);
if (el) {
el.value = String(value);
el.classList.remove('vch-field-shimmer', 'vch-field-popped');
void el.offsetWidth;
el.classList.add('vch-field-popped');
}
return true;
};
const renderConflictPillsInDOM = (conflicts = {}) => {
const d = app.voucherDraft;
if (!d) return;
d.aiConflicts = conflicts || {};
const fields = ['merchant', 'amount', 'code', 'expiryDate'];
for (const f of fields) {
const box = document.getElementById(`vch-conflict-${f}`);
if (!box) continue;
const opts = conflicts[f];
const touchKey = f === 'expiryDate' ? 'expiry' : (f === 'amount' ? 'amountStr' : f);
if (!Array.isArray(opts) || opts.length < 2 || d._userTouched?.has(touchKey)) {
box.classList.add('hidden');
box.innerHTML = '';
continue;
}
box.classList.remove('hidden');
box.innerHTML = `<span>🔎 2 קריאות:</span>${opts.map(o => `<button type="button" data-act="v710-pick-conflict" data-field="${esc(f)}" data-val="${esc(o.value)}" class="vch-conflict-pick">${esc(o.source)}: ${esc(o.label || o.value)}</button>`).join('')}`;
}
};
const applyStreamingVoucherProgress = (partialRaw, overwriteExisting = false) => {
const d = app.voucherDraft;
if (!d || !partialRaw) return;
const hasKind = partialRaw.voucherKind === 'monetary' || partialRaw.voucherKind === 'item';
const safeRaw = hasKind ? partialRaw : { ...partialRaw, initialAmount: 0, remainingAmount: 0 };
const norm = normalizeScannedVoucherJSON(safeRaw);
if (!norm) return;
const found = [];
if (patchVoucherInputLive('vch-merchant', 'merchant', norm.merchant, overwriteExisting)) found.push('בית עסק');
if (patchVoucherInputLive('vch-title', 'title', norm.title, overwriteExisting)) found.push('תיאור');
if (hasKind && norm.initialAmount > 0 && patchVoucherInputLive('vch-amount', 'amountStr', String(norm.initialAmount), overwriteExisting)) found.push(`₪${norm.initialAmount}`);
if (hasKind && norm.redeemedAmount > 0) patchVoucherInputLive('vch-redeemed', 'redeemedStr', String(norm.redeemedAmount), overwriteExisting);
if (patchVoucherInputLive('vch-code', 'code', norm.code, overwriteExisting)) found.push('קוד');
if (norm.expiryDate && !d._userTouched?.has('expiry')) {
const canExp = overwriteExisting || (!d.expDay && !d.expMonth && !d.expYear);
if (canExp) {
const parts = splitIsoDateParts(norm.expiryDate);
d.expDay = parts.d; d.expMonth = parts.m; d.expYear = parts.y;
[['vch-exp-day', parts.d], ['vch-exp-month', parts.m], ['vch-exp-year', parts.y]].forEach(([id, val]) => {
const el = document.getElementById(id);
if (el) {
el.value = val;
el.classList.remove('vch-field-shimmer', 'vch-field-popped');
void el.offsetWidth;
el.classList.add('vch-field-popped');
}
});
found.push('תוקף');
}
}
if (patchVoucherInputLive('vch-notes', 'notes', norm.notes, overwriteExisting)) found.push('הערות');
if (found.length) {
updateVoucherFormRemainingPreview();
if (navigator.vibrate) try { navigator.vibrate(5); } catch {}
}
};
const runVoucherAIScanOnDraft = async (dataUrl, overwriteExisting = false, opts = {}) => {
if (!dataUrl || !app.voucherDraft) return;
stopActiveVoucherScan(true);
const seq = ++app._vchScanSeq;
const ctrl = new AbortController();
_vchActiveScanAbort = ctrl;
const d = app.voucherDraft;
d._userTouched = d._userTouched || new Set();
d.aiVerifiedFields = [];
d.aiConflicts = {};
d.aiStatus = 'scanning';
let liveStageMsg = opts.hdRetry
? '🔍 סורק שוב באיכות HD ובמודל חזק...'
: (opts.forceRefresh ? '🔄 מרענן מודלים חיים וסורק...' : '📡 מתחבר ל-Gemini בשידור חי...');
d.aiMessage = liveStageMsg;
if (!opts.skipPreRender && app.sheet === 'v681-voucher-form') app.renderSheet();
setEmptyFieldsShimmer(true);
const t0 = Date.now();
const updateTickerDom = () => {
const el = document.getElementById('vch-ai-live-text');
if (el) {
const sec = ((Date.now() - t0) / 1000).toFixed(1);
el.textContent = `${liveStageMsg} (${sec} שנ׳)`;
}
};
updateTickerDom();
_vchElapsedTimer = setInterval(updateTickerDom, 200);
const res = await scanVoucherImageStreamingAdaptive(dataUrl, {
forceRefresh: Boolean(opts.forceRefresh),
preferStrong: Boolean(opts.hdRetry),
signal: ctrl.signal,
onStatus: (msg) => {
if (seq !== app._vchScanSeq) return;
liveStageMsg = msg;
updateTickerDom();
},
onPartialFields: (snap) => {
if (seq !== app._vchScanSeq || app.sheet !== 'v681-voucher-form') return;
applyStreamingVoucherProgress(snap, overwriteExisting);
},
onShadowVerifyStart: (fields) => {
if (seq !== app._vchScanSeq || app.sheet !== 'v681-voucher-form') return;
const barEl = document.getElementById('vch-ai-live-text');
if (barEl) barEl.textContent = `🔎 מאמת ${fields.length === 1 ? 'שדה' : 'שדות'} עם Groq ברקע...`;
},
onShadowVerifyDone: (rec) => {
if (seq !== app._vchScanSeq || !app.voucherDraft || app.sheet !== 'v681-voucher-form') return;
if (!rec || !rec.merged) return;
const dr = app.voucherDraft;
applyStreamingVoucherProgress(rec.merged, false);
dr.aiVerifiedFields = rec.verifiedFields || [];
dr.aiConflicts = rec.conflicts || {};
renderConflictPillsInDOM(dr.aiConflicts);
const verCnt = dr.aiVerifiedFields.length;
const confCnt = Object.keys(dr.aiConflicts).length;
const barEl = document.getElementById('vch-ai-live-text');
if (barEl) {
if (confCnt > 0) barEl.textContent = `✨ Gemini + Groq • נמצאה אי-התאמה ב-${confCnt} שדות (בחר למטה)`;
else if (verCnt > 0) barEl.textContent = `✅ אומת ב-2 AI (${verCnt} שדות זהים)`;
}
}
});
if (_vchElapsedTimer) { clearInterval(_vchElapsedTimer); _vchElapsedTimer = null; }
if (_vchActiveScanAbort === ctrl) _vchActiveScanAbort = null;
setEmptyFieldsShimmer(false);
if (seq !== app._vchScanSeq || !app.voucherDraft) return;
if (res.status === 'cancelled') return;
captureVoucherFormDraftFromDOM();
if (res.status === 'ok' && res.data) {
d.aiVerifiedFields = res.verifiedFields || [];
d.aiConflicts = res.conflicts || {};
const verTag = d.aiVerifiedFields.length ? `✓ אומת (${d.aiVerifiedFields.length})` : '';
const modeTag = [opts.hdRetry ? 'HD' : (d.hasBrightCrop ? 'זום כרטיס' : ''), res.fromCache ? 'מטמון 0ms' : '', verTag].filter(Boolean).join(' • ');
const prevTouchedVals = {};
if (d._userTouched?.size) {
for (const k of d._userTouched) {
if (k === 'expiry') prevTouchedVals.expiry = [d.expDay, d.expMonth, d.expYear];
else prevTouchedVals[k] = d[k];
}
}
applyParsedVoucherToDraft(res.data, {
overwriteExisting,
providerLabel: res.providerLabel || 'AI',
modelUsed: res.modelUsed || '',
fallbackNote: res.fallbackNote || '',
modeTag,
durationMs: res.durationMs || 0
});
for (const [k, v] of Object.entries(prevTouchedVals)) {
if (k === 'expiry') [d.expDay, d.expMonth, d.expYear] = v;
else d[k] = v;
}
} else if (res.status === 'no_key') {
d.aiStatus = 'no_key';
d.aiDurationMs = 0;
d.aiRawText = '';
d.aiFallbackNote = '';
d.aiMessage = 'לסריקה אוטומטית של שוברים הגדר מפתח AI ב-⚙️ מתקדם (או הדבק טקסט למטה)';
} else {
d.aiStatus = 'error';
d.aiDurationMs = res.durationMs || 0;
d.aiRawText = '';
d.aiFallbackNote = res.error || '';
d.aiMessage = 'לא הצלחתי לפענח אוטומטית — אפשר לנסות שוב (HD), להדביק טקסט או למלא ידנית';
}
if (app.sheet === 'v681-voucher-form') {
app.renderSheet();
updateVoucherFormRemainingPreview();
renderConflictPillsInDOM(d.aiConflicts || {});
}
};
Proto.saveVoucher = function (rawVoucher, verb = 'עדכן/ה שובר') {
const clean = normVoucher({ ...rawVoucher, updatedAt: new Date().toISOString() }, this.user);
if (!this.vouchersMap) this.vouchersMap = {};
this.vouchersMap[clean.id] = clean;
this.renderMainPreservingFocus();
this.refreshPeekIfOpen();
if (verb) this.logAudit(verb, getVoucherFullLabel(clean));
this.saveLocal('vouchers', 'audit');
this.cloud.atomicWrite('vouchers', clean.id, clean);
return clean;
};
Proto.deleteVoucher = function (id, alsoDeleteMedia = true) {
const prev = this.vouchersMap?.[id];
if (!prev) return;
delete this.vouchersMap[id];
this.saveLocal('vouchers');
this.cloud.atomicWrite('vouchers', id, null);
this.renderMainPreservingFocus();
this.refreshPeekIfOpen();
let undone = false;
const mediaTimer = (alsoDeleteMedia && prev.imageId)
? setTimeout(() => { if (!undone) deleteVoucherMedia(prev.imageId); }, 7500)
: null;
this.toast(`🗑️ השובר "${getVoucherFullLabel(prev)}" נמחק`, 'dark', {
label: '↩️ בטל',
onClick: () => {
undone = true;
if (mediaTimer) clearTimeout(mediaTimer);
this.vouchersMap[prev.id] = prev;
this.saveLocal('vouchers');
this.cloud.atomicWrite('vouchers', prev.id, prev);
this.renderMainPreservingFocus();
this.refreshPeekIfOpen();
this.toast('השובר שוחזר ✨', 'emerald');
}
}, 7000);
};
Proto.toggleVoucherUsed = function (id) {
const v = this.vouchersMap?.[id];
if (!v) return;
const prev = { ...v };
const nextUsed = !v.used;
this.saveVoucher({ ...v, used: nextUsed, usedAt: nextUsed ? new Date().toISOString() : '' }, nextUsed ? 'סימן/ה שובר כנוצל' : 'החזיר/ה שובר לפעילים');
FeedbackEngine.play(nextUsed ? 'complete' : 'pop', this.settings.soundEnabled);
this.toast(nextUsed ? `✅ "${getVoucherFullLabel(v)}" סומן כנוצל` : `↺ "${getVoucherFullLabel(v)}" הוחזר לפעילים`, nextUsed ? 'emerald' : 'indigo', {
label: '↩️ בטל',
onClick: () => { this.saveVoucher(prev, ''); }
}, 6000);
};
Proto.buildVouchersView = function () {
const all = this.vouchersList;
const activeAll = all.filter(v => !v.used);
const usedAll = all.filter(v => v.used);
const merchantMap = new Map();
for (const v of activeAll) {
const mk = getVoucherMerchantKey(v);
if (!mk) continue;
const low = mk.toLowerCase();
const cur = merchantMap.get(low);
if (cur) cur.count++;
else merchantMap.set(low, { key: low, label: mk, count: 1 });
}
const merchants = Array.from(merchantMap.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'he'));
if (this.voucherFilterMerchant !== 'all' && !merchantMap.has(this.voucherFilterMerchant)) {
this.voucherFilterMerchant = 'all';
}
const q = (this.voucherSearch || '').trim().toLowerCase();
const expFilter = this.voucherFilterExpiry || 'all';
const merFilter = this.voucherFilterMerchant || 'all';
const sortMode = this.voucherSort || 'expiry';
const matchesSearch = (v) => !q || `${v.merchant} ${v.title} ${v.code} ${v.notes}`.toLowerCase().includes(q);
const matchesMerchant = (v) => merFilter === 'all' || getVoucherMerchantKey(v).toLowerCase() === merFilter;
const isTravelPassVoucher = (v) => Boolean(
v?.isTravelPass ||
/(?:טיסה|בורדינג|boarding|flight|רכבת|train|מלון|hotel|airbnb|יקב|winery|pass|כרטיס\s*עלייה|שכירת\s*רכב|shuttle|ferry)/i.test(`${v?.merchant || ''} ${v?.title || ''} ${v?.notes || ''}`)
);
const travelPassCnt = activeAll.filter(isTravelPassVoucher).length;
const matchesExpiry = (v) => {
if (expFilter === 'all') return true;
if (expFilter === 'travel_pass') return isTravelPassVoucher(v);
if (expFilter === 'has_img') return Boolean(v.imageId);
const info = getVoucherExpiryInfo(v.expiryDate);
if (expFilter === 'expiring') return info.status === 'expiring';
if (expFilter === 'expired') return info.status === 'expired';
if (expFilter === 'has_expiry') return Boolean(v.expiryDate);
return true;
};
const sortVouchers = (arr) => [...arr].sort((a, b) => {
if (sortMode === 'amount') {
if ((b.amountAgorot || 0) !== (a.amountAgorot || 0)) return (b.amountAgorot || 0) - (a.amountAgorot || 0);
} else if (sortMode === 'recent') {
return (b.updatedAt || '').localeCompare(a.updatedAt || '');
}
const ae = a.expiryDate || '9999-99-99', be = b.expiryDate || '9999-99-99';
if (ae !== be) return ae.localeCompare(be);
return (b.updatedAt || '').localeCompare(a.updatedAt || '');
});
const active = sortVouchers(activeAll.filter(v => matchesSearch(v) && matchesMerchant(v) && matchesExpiry(v)));
const used = usedAll.filter(v => matchesSearch(v) && matchesMerchant(v));
const totalValAg = activeAll.reduce((acc, v) => acc + (v.amountAgorot || 0), 0);
const filteredValAg = active.reduce((acc, v) => acc + (v.amountAgorot || 0), 0);
const expiringOnlyCnt = activeAll.filter(v => getVoucherExpiryInfo(v.expiryDate).status === 'expiring').length;
const expiredOnlyCnt = activeAll.filter(v => getVoucherExpiryInfo(v.expiryDate).status === 'expired').length;
const expiringCnt = expiringOnlyCnt + expiredOnlyCnt;
const pendingMediaCnt = loadPendingMediaSet().size;
const isFiltered = Boolean(q || expFilter !== 'all' || merFilter !== 'all');
const renderRow = (v) => {
const exp = getVoucherExpiryInfo(v.expiryDate);
const hasImg = Boolean(v.imageId);
const primary = getVoucherPrimaryName(v);
const desc = getVoucherDesc(v);
const initAg = Math.max(v.initialAmountAgorot || 0, v.amountAgorot || 0);
const usedAg = Math.max(0, initAg - (v.amountAgorot || 0));
const isPartial = !v.used && initAg > 0 && usedAg > 0 && v.amountAgorot > 0;
const remPct = initAg > 0 ? Math.max(4, Math.min(100, Math.round((v.amountAgorot / initAg) * 100))) : 100;
const valHtml = v.amountAgorot > 0
? `<div class="mono" style="font-size:15.5px;font-weight:900;color:${v.used ? 'var(--text-3)' : 'var(--indigo)'}">${formatILS(v.amountAgorot)}</div>${isPartial ? `<div class="mono" style="font-size:10px;color:var(--teal);font-weight:800">מומש ${formatILS(usedAg)} / ${formatILS(initAg)}</div>` : ''}`
: (initAg > 0 && v.used ? `<div class="mono" style="font-size:12px;color:var(--text-3);text-decoration:line-through">${formatILS(initAg)}</div>` : '');
const rowCls = v.used ? 'is-used' : (exp.status === 'expired' ? 'is-expired' : exp.status === 'expiring' ? 'is-expiring' : '');
return `
        <article class="card vch-row ${rowCls}">
          <div class="vch-row-main" data-act="v681-open-voucher" data-id="${esc(v.id)}" role="button" tabindex="0">
            <div class="vch-ico-badge ${hasImg ? 'has-img' : ''}" title="${hasImg ? 'יש צילום מסך — לחץ לפתיחה' : 'שובר מלל'}">${hasImg ? '🖼️' : '🎟️'}</div>
            <div style="min-width:0;flex:1">
              <div class="truncate vch-merchant-line" style="${v.used ? 'text-decoration:line-through;color:var(--text-3)' : ''}">${esc(primary)}</div>
              ${desc ? `<div class="truncate vch-desc-line">${esc(desc)}</div>` : ''}
              <div class="vch-row-meta">
                ${isTravelPassVoucher(v) ? '<span class="vch-pass-tag">✈️ כרטיס טיול</span>' : ''}
                ${hasImg ? '<span class="vch-img-tag">🖼️ צילום</span>' : ''}
                ${v.used ? (() => { const dl = getUsedVoucherDaysLeft(v); return `<span class="vch-prune-tag">${dl <= 1 ? '🧹 יימחק בקרוב' : `🧹 יימחק בעוד ${dl} ימים`}</span>`; })() : ''}
                ${exp.label ? `<span class="badge ${exp.status === 'expired' ? 'badge-overdue' : exp.status === 'expiring' ? 'badge-today' : ''}">${esc(exp.label)}</span>` : ''}
                ${v.code ? `<span class="mono" style="font-size:10.5px;opacity:.85" dir="ltr">${esc(v.code.slice(0, 18))}</span>` : ''}
                ${(!hasImg && !exp.label && !v.code && v.notes) ? `<span class="truncate">${esc(v.notes)}</span>` : ''}
              </div>
              ${isPartial ? `<div class="vch-progress" title="נותרו ${remPct}% למימוש"><div class="vch-progress-fill" style="width:${remPct}%"></div></div>` : ''}
            </div>
          </div>
          <div class="vch-row-side">
            ${valHtml}
            <div class="vch-row-acts">
              ${(!v.used && v.amountAgorot > 0) ? `<button type="button" data-act="v681-open-balance" data-id="${esc(v.id)}" class="vch-redeem-btn" title="רשום מימוש חלקי או עדכן יתרה">💸 מומש</button>` : ''}
              <button type="button" data-act="v681-edit-voucher" data-id="${esc(v.id)}" class="peek-act-btn" title="ערוך שובר">✏️</button>
              <button type="button" data-act="v681-toggle-voucher-used" data-id="${esc(v.id)}" class="peek-act-btn is-check" title="${v.used ? 'החזר לפעילים' : 'סמן נוצל'}">${v.used ? '↺' : '✓'}</button>
            </div>
          </div>
        </article>
      `;
};
const sortLabels = { expiry: '📅 תוקף קרוב', amount: '💰 יתרה גבוהה', recent: '🕒 חדש ביותר' };
return `
      <section class="vch-hero">
        <div class="vch-hero-top">
          <div style="min-width:0;flex:1">
            <div style="font-size:12px;font-weight:800;opacity:.92">🎟️ שוברים וצילומי מסך</div>
            <div class="mono" style="font-size:25px;font-weight:900;line-height:1.15;margin-top:2px">
              ${activeAll.length ? `${activeAll.length} פעילים${totalValAg > 0 ? ` • ${formatILS(totalValAg)}` : ''}` : 'אין שוברים עדיין ✨'}
            </div>
            <div style="font-size:11.5px;opacity:.90;margin-top:3px">
              ${expiringCnt ? `⚠️ ${expiringCnt} ${expiringCnt === 1 ? 'שובר עומד לפוג / פג' : 'שוברים עומדים לפוג / פגו'}` : 'צילום מסך נסרק אוטומטית עם AI ונפתח בגדול בקופה'}
            </div>
          </div>
          <button type="button" data-act="tab" data-tab="hub" class="vch-back-btn">→ בית</button>
        </div>
        <div class="vch-hero-actions">
          <button type="button" data-act="v681-open-add-voucher" class="vch-add-hero-btn">📷 הוסף שובר (AI)</button>
          <button type="button" data-act="v72-open-batch-vouchers" class="vch-batch-hero-btn">📚 באץ׳ שוברים</button>
        </div>
      </section>

      ${(pendingMediaCnt > 0 || this._vchMediaAuthBlocked) ? `
        <section class="vch-pending-banner">
          <div style="font-weight:900;color:var(--amber)">
            ${this._vchMediaAuthBlocked
? '🔒 צילום המסך נשמר בטלפון, אך Firebase חסם את נתיב המדיה (_media) — עדכן שורה אחת ב-Rules לסנכרון לעדי:'
: `⏳ ${pendingMediaCnt} צילומי מסך ממתינים להעלאה לענן`}
          </div>
          <div class="grid-2">
            <button type="button" data-act="v681-copy-media-rules" class="btn-primary" style="font-size:11.5px;padding:8px">📋 העתק Firebase Rules</button>
            <button type="button" data-act="v681-sync-pending-media" class="btn-soft" style="font-size:11.5px;padding:8px">☁️ נסה לסנכרן עכשיו</button>
          </div>
        </section>
      ` : ''}

      <section class="vch-controls-stack">
        <div class="vch-search-wrap">
          <input type="search" id="vch-search-input" value="${esc(this.voucherSearch)}" placeholder="🔍 חפש לפי בית עסק, תיאור, קוד או הערה..." class="field field-sm" autocomplete="off" />
          ${q ? '<button type="button" data-act="v683-vch-clear-search" class="vch-search-clear" title="נקה חיפוש">✕</button>' : ''}
        </div>

        <div class="vch-filter-row" aria-label="סינון לפי תוקף וצילום">
          <button type="button" data-act="v683-vch-filter-exp" data-val="all" class="vch-chip ${expFilter === 'all' ? 'is-active' : ''}">הכל <span class="vch-chip-cnt">${activeAll.length}</span></button>
          <button type="button" data-act="v683-vch-filter-exp" data-val="expiring" class="vch-chip ${expFilter === 'expiring' ? 'is-active' : ''}">⏳ עומד לפוג${expiringOnlyCnt ? ` <span class="vch-chip-cnt">${expiringOnlyCnt}</span>` : ''}</button>
          ${expiredOnlyCnt > 0 || expFilter === 'expired' ? `<button type="button" data-act="v683-vch-filter-exp" data-val="expired" class="vch-chip ${expFilter === 'expired' ? 'is-active' : ''}">⚠️ פג תוקף <span class="vch-chip-cnt">${expiredOnlyCnt}</span></button>` : ''}
          <button type="button" data-act="v683-vch-filter-exp" data-val="has_expiry" class="vch-chip ${expFilter === 'has_expiry' ? 'is-active' : ''}">📅 עם תוקף</button>
          <button type="button" data-act="v683-vch-filter-exp" data-val="travel_pass" class="vch-chip ${expFilter === 'travel_pass' ? 'is-active' : ''}">✈️ כרטיסי טיול${travelPassCnt ? ` <span class="vch-chip-cnt">${travelPassCnt}</span>` : ''}</button>
          <button type="button" data-act="v683-vch-filter-exp" data-val="has_img" class="vch-chip ${expFilter === 'has_img' ? 'is-active' : ''}">🖼️ עם צילום</button>
        </div>

        ${merchants.length >= 2 || merFilter !== 'all' ? `
          <div class="vch-filter-row" aria-label="סינון לפי בית עסק">
            <button type="button" data-act="v683-vch-filter-merchant" data-val="all" class="vch-chip is-merchant ${merFilter === 'all' ? 'is-active' : ''}">🏪 כל בתי העסק</button>
            ${merchants.map(m => `<button type="button" data-act="v683-vch-filter-merchant" data-val="${esc(m.key)}" class="vch-chip is-merchant ${merFilter === m.key ? 'is-active' : ''}">${esc(m.label)} <span class="vch-chip-cnt">${m.count}</span></button>`).join('')}
          </div>
        ` : ''}

        ${activeAll.length > 0 ? `
          <div class="vch-sort-row">
            <span>${isFiltered ? `מוצגים ${active.length} מתוך ${activeAll.length}${filteredValAg > 0 ? ` (${formatILS(filteredValAg)})` : ''}` : `סה״כ ${activeAll.length} שוברים פעילים`}</span>
            <div style="display:flex;align-items:center;gap:6px">
              ${isFiltered ? '<button type="button" data-act="v683-vch-reset-filters" class="mini-act rose">✕ נקה סינון</button>' : ''}
              <button type="button" data-act="v683-vch-cycle-sort" class="mini-act indigo" title="החלף סדר מיון">מיון: ${sortLabels[sortMode] || sortLabels.expiry}</button>
            </div>
          </div>
        ` : ''}
      </section>

      <section class="stack-sm">
        ${active.length ? active.map(renderRow).join('') : `
          <div class="card empty-box">
            <div style="font-size:34px">🎟️</div>
            <strong style="font-size:15px">${isFiltered ? 'לא נמצאו שוברים תואמים לסינון' : 'האוסף מוכן לשובר הראשון!'}</strong>
            <span style="font-size:12px;color:var(--text-2);line-height:1.45">${isFiltered ? 'נסה לשנות מילת חיפוש או לנקות את הסינון.' : 'בחר צילום מסך מהגלריה — ה-AI יזהה בית עסק, סכום, קוד ותוקף אוטומטית, ובקופה נגיעה אחת פותחת אותו בגדול.'}</span>
            ${isFiltered
? '<button type="button" data-act="v683-vch-reset-filters" class="btn-soft" style="margin-top:8px">✕ נקה סינון</button>'
: '<button type="button" data-act="v681-open-add-voucher" class="btn-primary" style="margin-top:8px">📷 הוסף שובר עכשיו</button>'}
          </div>
        `}
      </section>

      ${used.length ? `
        <section style="margin-top:4px">
          <div class="vch-used-bar">
            <button type="button" data-act="v681-toggle-used-vouchers" style="font-size:12px;font-weight:800;color:var(--text-3);display:flex;align-items:center;gap:6px">
              <span>${this.showUsedVouchers ? '▾' : '◂'}</span>
              <span>✅ שוברים שנוצלו (${used.length})</span>
            </button>
            ${this.showUsedVouchers ? `<button type="button" data-act="v684-clear-used-vouchers" class="mini-act rose" title="מחק את כל השוברים המנוצלים והתמונות שלהם">🧹 נקה ארכיון (${usedAll.length})</button>` : ''}
          </div>
          ${this.showUsedVouchers ? `<div class="vch-prune-note">🧹 שוברים שנוצלו (כולל צילום המסך בענן) נמחקים אוטומטית אחרי ${VOUCHER_ARCHIVE_RETENTION_DAYS} יום.</div><div class="stack-sm">${used.map(renderRow).join('')}</div>` : ''}
        </section>
      ` : ''}
    `;
};
Proto.openVoucherFormSheet = function (voucherId = null) {
this.stopVoiceRecognition(true);
const existing = voucherId ? this.vouchersMap?.[voucherId] : null;
this.editingVoucherId = existing ? existing.id : null;
const expParts = splitIsoDateParts(existing?.expiryDate || '');
const initAg = existing ? Math.max(existing.initialAmountAgorot || 0, existing.amountAgorot || 0) : 0;
const redAg = existing ? Math.max(0, initAg - (existing.amountAgorot || 0)) : 0;
const baseExtra = {
newImageDataUrl: '',
scanImageDataUrl: '',
scanKb: 0,
scanDims: '',
hasBrightCrop: false,
hdRetryUsed: false,
_rawFile: null,
newImageKb: 0,
removeExistingImage: false,
aiStatus: 'idle',
aiMessage: '',
aiProvider: '',
aiModel: '',
aiDurationMs: 0,
aiRawText: '',
aiFallbackNote: '',
showTextPaste: false,
pasteTextDraft: ''
};
prewarmVoucherVision();
this.voucherDraft = existing ? {
merchant: existing.merchant || existing.title || '',
title: existing.merchant ? (existing.title || '') : '',
amountStr: initAg > 0 ? String(+(initAg / 100).toFixed(2)) : '',
redeemedStr: redAg > 0 ? String(+(redAg / 100).toFixed(2)) : '',
expDay: expParts.d,
expMonth: expParts.m,
expYear: expParts.y,
code: existing.code || '',
notes: existing.notes || '',
isTravelPass: Boolean(existing.isTravelPass),
imageId: existing.imageId || '',
...baseExtra
} : {
merchant: '',
title: '',
amountStr: '',
redeemedStr: '',
expDay: '',
expMonth: '',
expYear: '',
code: '',
notes: '',
isTravelPass: this.voucherFilterExpiry === 'travel_pass',
imageId: '',
...baseExtra
};
this.sheet = 'v681-voucher-form';
this.renderSheet();
this.renderNav();
updateVoucherFormRemainingPreview();
if (existing && existing.imageId) {
loadVoucherImage(existing.imageId).then(r => {
const imgEl = document.getElementById('vch-form-existing-img');
if (imgEl && r.dataUrl) {
imgEl.src = r.dataUrl;
imgEl.classList.remove('hidden');
if (this.voucherDraft && !this.voucherDraft.existingImageDataUrl) {
this.voucherDraft.existingImageDataUrl = r.dataUrl;
}
}
});
}
};
Proto.buildVoucherFormSheet = function () {
const d = this.voucherDraft;
if (!d) return '';
const isEdit = Boolean(this.editingVoucherId);
const hasNewImg = Boolean(d.newImageDataUrl);
const hasExistingImg = Boolean(d.imageId && !d.removeExistingImage && !hasNewImg);
const hasDateVal = Boolean(d.expDay || d.expMonth || d.expYear);
const canClipPaste = Boolean(navigator.clipboard && typeof navigator.clipboard.read === 'function');
const uniqueMerchants = [...new Set(this.vouchersList.map(v => getVoucherMerchantKey(v)).filter(Boolean))].slice(0, 30);
const retryLabel = d._rawFile ? '🔍 נסה שוב (HD)' : '🔄 נסה שוב';
const rescanLabel = d._rawFile ? '🔍 סרוק HD' : '🔄 סרוק שוב';
const aiBarHtml = d.aiStatus === 'scanning' ? `
      <div class="vch-ai-bar">
        <span id="vch-ai-live-text">⚡ ${esc(d.aiMessage || 'AI סורק שובר...')}</span>
        <button type="button" data-act="v710-stop-scan" class="mini-act rose" style="flex-shrink:0">⏹️ עצור</button>
      </div>
    ` : d.aiStatus === 'ok' ? `
      <div class="vch-ai-bar is-ok">
        <span id="vch-ai-live-text">${esc(d.aiMessage)}</span>
        <button type="button" data-act="v683-vch-rescan-ai" class="mini-act indigo" style="flex-shrink:0">${rescanLabel}</button>
      </div>
    ` : d.aiStatus === 'error' ? `
      <div class="vch-ai-bar is-warn">
        <span>⚠️ ${esc(d.aiMessage)}</span>
        <button type="button" data-act="v683-vch-rescan-ai" class="mini-act indigo" style="flex-shrink:0">${retryLabel}</button>
      </div>
    ` : d.aiStatus === 'no_key' ? `
      <div class="vch-ai-bar is-warn"><span>💡 ${esc(d.aiMessage)}</span></div>
    ` : (hasNewImg || hasExistingImg) ? `
      <div class="vch-ai-bar">
        <span>✨ רוצה שה-AI ימלא פרטים מהצילום?</span>
        <button type="button" data-act="v683-vch-rescan-ai" class="mini-act indigo" style="flex-shrink:0">✨ סרוק עם AI</button>
      </div>
    ` : '';
const diagDurTxt = d.aiDurationMs > 0 ? `${(d.aiDurationMs / 1000).toFixed(1)} שנ׳` : '';
const diagImgTxt = d.scanKb > 0 ? `${d.scanKb}KB${d.scanDims ? ` (${d.scanDims})` : ''}` : '';
const showAiDiag = Boolean(d.aiStatus === 'ok' || d.aiStatus === 'error' || d.aiRawText || d.aiFallbackNote);
const aiDiagHtml = showAiDiag ? `
      <details class="vch-ai-diag" ${d.aiStatus === 'error' ? 'open' : ''}>
        <summary>
          <span>🔎 פרטי סריקת AI</span>
          <span style="font-size:10px;opacity:.82">${esc([d.aiProvider, d.aiModel, diagDurTxt].filter(Boolean).join(' • '))}${d.aiFallbackNote ? ' • ⚠️ פירוט' : ''}</span>
        </summary>
        <div class="vch-ai-diag-body">
          <div class="vch-ai-diag-stats">
            <span>${esc([d.aiProvider ? `${d.aiProvider}${d.aiModel ? ` (${d.aiModel})` : ''}` : 'ללא ספק פעיל', diagDurTxt ? `⏱️ ${diagDurTxt}` : '', diagImgTxt ? `🖼️ ${diagImgTxt}` : ''].filter(Boolean).join(' • '))}</span>
            <button type="button" data-act="v687-vch-copy-diag" class="mini-act" style="flex-shrink:0">📋 העתק</button>
          </div>
          ${d.aiFallbackNote ? `<div class="vch-ai-diag-err">${esc(d.aiFallbackNote)}</div>` : ''}
          ${d.aiRawText ? `<pre class="vch-ai-diag-pre">${esc(d.aiRawText)}</pre>` : ''}
        </div>
      </details>
    ` : '';
const textPasteSection = d.showTextPaste ? `
      <div class="vch-text-paste-box">
        <span style="font-size:11.5px;font-weight:900;color:var(--indigo)">📝 הדבק טקסט שובר (SMS / וואטסאפ / העתקת טקסט מתמונה באייפון)</span>
        <textarea id="vch-paste-text-input" class="vch-text-paste-area" placeholder="הדבק כאן את הודעת השובר או טקסט שהעתקת מהתמונה...">${esc(d.pasteTextDraft || '')}</textarea>
        <div class="vch-text-paste-actions">
          <button type="button" data-act="v687-vch-close-text-paste" class="mini-act rose">✕ סגור</button>
          <button type="button" data-act="v687-vch-parse-text" class="mini-act indigo" style="padding:5px 12px">✨ פענח ומלא שדות (אופליין)</button>
        </div>
      </div>
    ` : `
      <div class="vch-text-paste-bar">
        <button type="button" data-act="v687-vch-toggle-text-paste" class="vch-text-paste-trigger">📝 או הדבק טקסט שובר (SMS / וואטסאפ / טקסט מתמונה — אופליין)</button>
      </div>
    `;
const photoSection = (hasNewImg ? `
      <div class="vch-preview-wrap">
        <img src="${d.newImageDataUrl}" alt="תצוגה מקדימה" class="vch-preview-img" />
        <div class="vch-preview-bar">
          <span style="color:var(--emerald)">✓ צילום נדחס (${d.newImageKb}KB)${d.hasBrightCrop ? ' • 🎯 זום כרטיס' : ''}</span>
          <div style="display:flex;gap:5px">
            <label class="mini-act indigo" style="cursor:pointer">🔄 החלף<input type="file" id="vch-photo-input" accept="image/*" class="hidden" /></label>
            <button type="button" data-act="v681-vch-clear-photo" class="mini-act rose">✕ הסר</button>
          </div>
        </div>
        ${aiBarHtml}${aiDiagHtml}
      </div>
    ` : hasExistingImg ? `
      <div class="vch-preview-wrap">
        <img id="vch-form-existing-img" src="${d.existingImageDataUrl || ''}" alt="צילום שובר קיים" class="vch-preview-img ${d.existingImageDataUrl ? '' : 'hidden'}" />
        <div class="vch-preview-bar">
          <span style="color:var(--indigo)">🖼️ קיים צילום מסך מצורף</span>
          <div style="display:flex;gap:5px">
            <label class="mini-act indigo" style="cursor:pointer">🔄 החלף<input type="file" id="vch-photo-input" accept="image/*" class="hidden" /></label>
            <button type="button" data-act="v681-vch-clear-photo" class="mini-act rose">✕ הסר</button>
          </div>
        </div>
        ${aiBarHtml}${aiDiagHtml}
      </div>
    ` : `
      <div class="vch-photo-actions">
        <label class="vch-photo-drop">
          <span style="font-size:28px;line-height:1">📷</span>
          <strong style="font-size:13.5px;color:var(--indigo)">בחר צילום מסך מהגלריה</strong>
          <span style="font-size:11px;color:var(--text-2)">ה-AI ימלא אוטומטית בית עסק, סכום, קוד ותוקף • נדחס ל-~90KB</span>
          <input type="file" id="vch-photo-input" accept="image/*" class="hidden" />
        </label>
        ${canClipPaste ? '<button type="button" data-act="v683-vch-paste-photo" class="vch-paste-btn">📋 או הדבק צילום מסך מהלוח</button>' : ''}
      </div>
    `) + textPasteSection;
return `
      <div class="sheet-head">
        <strong style="font-size:16px">${isEdit ? '✏️ עריכת שובר' : '🎟️ הוספת שובר חדש'}</strong>
        <button type="button" data-act="close-sheet" class="close-btn">✕</button>
      </div>
      <form id="v681-voucher-form" class="stack-sm">
        ${photoSection}

        <div class="grid-2">
          <label>
            <span class="lbl">בית עסק *</span>
            <input type="text" id="vch-merchant" list="vch-merchants-list" required value="${esc(d.merchant)}" placeholder='BuyMe / ארומה / גולף' class="field field-sm" style="font-weight:900" autocomplete="off" />
          </label>
          <label>
            <span class="lbl">תיאור השובר (אופ׳)</span>
            <input type="text" id="vch-title" value="${esc(d.title)}" placeholder='מסעדות שף / ארוחת בוקר' class="field field-sm" autocomplete="off" />
          </label>
        </div>
        <div id="vch-conflict-merchant" class="vch-conflict-box hidden"></div>
        <datalist id="vch-merchants-list">
          ${uniqueMerchants.map(m => `<option value="${esc(m)}"></option>`).join('')}
        </datalist>

        <div class="grid-2">
          <label><span class="lbl">שווי השובר (₪)</span><input type="number" step="0.01" min="0" inputmode="decimal" id="vch-amount" value="${esc(d.amountStr)}" placeholder="למשל: 200" class="field field-sm mono" style="font-weight:900" /></label>
          <label><span class="lbl">כבר מומש (₪) (אופ׳)</span><input type="number" step="0.01" min="0" inputmode="decimal" id="vch-redeemed" value="${esc(d.redeemedStr)}" placeholder="0" class="field field-sm mono" style="font-weight:800" /></label>
        </div>
        <div id="vch-conflict-amount" class="vch-conflict-box hidden"></div>
        <div id="vch-form-rem-preview" class="vch-form-rem-preview hidden"></div>

        <div>
          <span class="lbl">תאריך תוקף (ידני או ממולא ע״י AI)</span>
          <div class="vch-date-split">
            <label><span class="lbl" style="font-size:10px;text-align:center">יום</span><input type="text" inputmode="numeric" maxlength="2" id="vch-exp-day" value="${esc(d.expDay)}" placeholder="31" class="field field-sm mono" autocomplete="off" /></label>
            <label><span class="lbl" style="font-size:10px;text-align:center">חודש</span><input type="text" inputmode="numeric" maxlength="2" id="vch-exp-month" value="${esc(d.expMonth)}" placeholder="12" class="field field-sm mono" autocomplete="off" /></label>
            <label><span class="lbl" style="font-size:10px;text-align:center">שנה</span><input type="text" inputmode="numeric" maxlength="4" id="vch-exp-year" value="${esc(d.expYear)}" placeholder="2026" class="field field-sm mono" autocomplete="off" /></label>
            ${hasDateVal ? '<button type="button" data-act="v683-vch-clear-date" class="vch-date-clear-btn" title="נקה תאריך">✕</button>' : '<span></span>'}
          </div>
        </div>

        <div id="vch-conflict-expiryDate" class="vch-conflict-box hidden"></div>
        <div class="grid-2">
          <label><span class="lbl">קוד שובר (אופ׳)</span><input type="text" id="vch-code" value="${esc(d.code)}" placeholder="להעתקה מהירה" class="field field-sm mono" dir="ltr" autocomplete="off" /></label>
          <label><span class="lbl">הערות / תנאים (אופ׳)</span><input type="text" id="vch-notes" value="${esc(d.notes)}" placeholder="סניפים / אמצע שבוע..." class="field field-sm" autocomplete="off" /></label>
        </div>

        <label class="v67-ce-rec-box" style="margin-top:2px">
          <input type="checkbox" id="vch-is-travel-pass" ${d.isTravelPass ? 'checked' : ''} style="width:17px;height:17px;accent-color:#0284c7;flex-shrink:0" />
          <span>✈️ שמור ככרטיס טיול (Boarding Pass / רכבת / מלון — זמין אופליין בטיסה)</span>
        </label>

        <div id="vch-conflict-code" class="vch-conflict-box hidden"></div>
        <button type="submit" id="vch-submit-btn" class="btn-primary" style="width:100%;padding:13px;font-size:14px;background:linear-gradient(135deg,#7c3aed,#4f46e5)">
          ${isEdit ? '💾 שמור שינויים' : '🎟️ שמור שובר'}
        </button>

        ${isEdit ? `
          <button type="button" data-act="v681-del-voucher" data-id="${esc(this.editingVoucherId)}" class="btn-soft" style="width:100%;color:var(--rose)">🗑️ מחק שובר</button>
        ` : ''}
      </form>
    `;
};
Proto.buildVoucherDetailSheet = function () {
const v = this.vouchersMap?.[this.activeVoucherDetailId];
if (!v) return '';
const exp = getVoucherExpiryInfo(v.expiryDate);
const primary = getVoucherPrimaryName(v);
const desc = getVoucherDesc(v);
const initAg = Math.max(v.initialAmountAgorot || 0, v.amountAgorot || 0);
const usedAg = Math.max(0, initAg - (v.amountAgorot || 0));
return `
      <div class="sheet-head">
        <strong style="font-size:16px">🎟️ ${esc(primary)}</strong>
        <button type="button" data-act="close-sheet" class="close-btn">✕</button>
      </div>
      ${desc ? `<div style="font-size:13px;font-weight:800;color:var(--text-2)">${esc(desc)}</div>` : ''}
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        ${v.amountAgorot > 0 ? `<span class="badge badge-indigo mono" style="font-size:13px;padding:4px 10px">נותרו: ${formatILS(v.amountAgorot)}</span>` : ''}
        ${usedAg > 0 ? `<span class="badge badge-emerald mono" style="font-size:11.5px;padding:3px 9px">מומש ${formatILS(usedAg)} מתוך ${formatILS(initAg)}</span>` : ''}
        ${exp.label ? `<span class="badge ${exp.status === 'expired' ? 'badge-overdue' : exp.status === 'expiring' ? 'badge-today' : ''}">${esc(exp.label)}</span>` : ''}
        ${v.used ? '<span class="badge badge-emerald">✅ נוצל</span>' : ''}
      </div>
      ${v.code ? `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;border-radius:12px;background:var(--bg-elev);border:1px solid var(--border)">
          <span class="mono" dir="ltr" style="font-size:15px;font-weight:900;letter-spacing:0.5px">${esc(v.code)}</span>
          <button type="button" data-act="copy-val" data-val="${esc(v.code)}" class="mini-act indigo">📋 העתק קוד</button>
        </div>
      ` : ''}
      ${v.notes ? `<div style="font-size:13px;color:var(--text-2);white-space:pre-wrap;line-height:1.5;padding:8px 10px;border-radius:11px;background:var(--bg-elev)">📝 ${esc(v.notes)}</div>` : ''}

      <label class="vch-photo-drop" style="padding:13px 12px">
        <span style="font-size:22px;line-height:1">📷</span>
        <strong style="font-size:13px;color:var(--indigo)">צרף צילום מסך לשובר זה</strong>
        <span style="font-size:11px;color:var(--text-2)">יישמר וייפתח אוטומטית בלחיצה הבאה על השורה</span>
        <input type="file" id="vch-attach-photo-input" data-id="${esc(v.id)}" accept="image/*" class="hidden" />
      </label>

      <div class="grid-2">
        <button type="button" data-act="v681-open-balance" data-id="${esc(v.id)}" class="btn-teal">💸 מומש חלקית / יתרה</button>
        <button type="button" data-act="v681-edit-voucher" data-id="${esc(v.id)}" class="btn-soft">✏️ ערוך פרטים</button>
      </div>
      <div class="grid-2">
        <button type="button" data-act="v681-toggle-voucher-used" data-id="${esc(v.id)}" class="btn-emerald">${v.used ? '↺ החזר לפעילים' : '✅ סמן כנוצל'}</button>
        <button type="button" data-act="v681-del-voucher" data-id="${esc(v.id)}" class="btn-soft" style="color:var(--rose)">🗑️ מחק</button>
      </div>
    `;
};
Proto.buildVoucherBalanceSheet = function () {
const v = this.vouchersMap?.[this.voucherBalanceId];
if (!v) return '';
const curAg = v.amountAgorot || 0;
const initAg = Math.max(v.initialAmountAgorot || 0, curAg);
const prevUsedAg = Math.max(0, initAg - curAg);
const curStr = +(curAg / 100).toFixed(2);
const presets = [20, 50, 100, 150, 200].filter(n => n * 100 < curAg);
const hist = Array.isArray(v.redemptions) ? [...v.redemptions].reverse().slice(0, 5) : [];
return `
      <div class="sheet-head">
        <strong style="font-size:16px">💸 מימוש חלקי — ${esc(getVoucherPrimaryName(v))}</strong>
        <button type="button" data-act="close-sheet" class="close-btn">✕</button>
      </div>
      <div id="vch-bal-live-preview" class="impact-box">
        יתרה נוכחית: <strong class="mono">${formatILS(curAg)}</strong>${prevUsedAg > 0 ? ` (מומשו ${formatILS(prevUsedAg)} מתוך ${formatILS(initAg)})` : ''}
      </div>
      <form id="v681-voucher-bal-form" class="stack-sm">
        ${curAg > 0 ? `
          <div>
            <span class="lbl">כמה מומש עכשיו? (₪) — יורד אוטומטית מהיתרה</span>
            <input type="number" step="0.01" min="0" inputmode="decimal" id="vch-bal-spent" placeholder="למשל: 60" class="field mono" style="font-weight:900;font-size:18px" />
          </div>
          <div class="vch-bal-presets">
            ${presets.map(n => `<button type="button" data-act="v683-bal-preset" data-val="${n}" class="vch-bal-preset-btn">−₪${n}</button>`).join('')}
            <button type="button" data-act="v683-bal-preset" data-val="${curStr}" class="vch-bal-preset-btn is-all">✅ מומש הכל (${formatILS(curAg)})</button>
          </div>
          <div style="text-align:center;font-size:11px;font-weight:800;color:var(--text-3)">— או הזן ישירות יתרה שנותרה —</div>
        ` : ''}
        <label><span class="lbl">יתרה חדשה שנותרה בשובר (₪)</span>
          <input type="number" step="0.01" min="0" inputmode="decimal" id="vch-bal-new" value="${curStr}" class="field mono" style="font-weight:900" />
        </label>
        <button type="submit" id="vch-bal-submit-btn" class="btn-emerald" style="width:100%;padding:13px;font-size:14px">💾 שמור יתרה מעודכנת</button>
      </form>
      ${hist.length ? `
        <div class="stack-sm" style="margin-top:4px">
          <span class="lbl">היסטוריית מימושים (${hist.length})</span>
          ${hist.map(h => `
            <div class="peek-item" style="padding:7px 10px">
              <span style="font-size:12px;font-weight:700">${USERS[h.by]?.avatar || ''} מומש חלקית • ${esc(formatShortHebDate(String(h.at || '').slice(0, 10)))}</span>
              <strong class="mono" style="color:var(--teal)">−${formatILS(h.amountAgorot)}</strong>
            </div>
          `).join('')}
        </div>
      ` : ''}
    `;
};
Proto.openVoucherLightbox = function (voucherId) {
const v = this.vouchersMap?.[voucherId];
if (!v) return;
if (!v.imageId) {
this.activeVoucherDetailId = v.id;
this.sheet = 'v681-voucher-detail';
this.renderSheet();
this.renderNav();
return;
}
this.activeVoucherLightboxId = v.id;
this.voucherLightboxZoom = false;
this.sheet = 'v681-voucher-lightbox';
this.renderSheet();
this.renderNav();
loadVoucherImage(v.imageId).then(({ dataUrl, error }) => {
if (this.sheet !== 'v681-voucher-lightbox' || this.activeVoucherLightboxId !== v.id) return;
const stage = document.getElementById('vch-lb-stage');
if (!stage) return;
if (dataUrl) {
stage.innerHTML = `<img id="vch-lb-img" src="${dataUrl}" data-act="v681-lb-toggle-zoom" alt="${esc(getVoucherFullLabel(v))}" class="vch-lb-img" />`;
} else if (error === 'auth') {
stage.innerHTML = `
          <div class="vch-lb-status">
            <div style="font-size:32px">🔒</div>
            <div>Firebase חסם את קריאת צילום המסך (_media).</div>
            <div style="font-size:11.5px;opacity:.85">עדכן את ה-Rules ב-Firebase Console פעם אחת בלבד:</div>
            <button type="button" data-act="v681-copy-media-rules" class="btn-primary" style="padding:10px 16px">📋 העתק Firebase Rules המעודכנים</button>
          </div>
        `;
} else {
stage.innerHTML = `
          <div class="vch-lb-status">
            <div style="font-size:30px">⚠️</div>
            <div>לא הצלחתי לטעון את צילום המסך (${error === 'offline' ? 'אין קליטה' : 'לא נמצא בענן'}).</div>
            <button type="button" data-act="v681-edit-voucher" data-id="${esc(v.id)}" class="btn-primary" style="padding:9px 14px">📷 צרף מחדש צילום מסך</button>
          </div>
        `;
}
});
};
Proto.buildVoucherLightboxHTML = function () {
const v = this.vouchersMap?.[this.activeVoucherLightboxId];
if (!v) return '';
const exp = getVoucherExpiryInfo(v.expiryDate);
const primary = getVoucherPrimaryName(v);
const desc = getVoucherDesc(v);
const initAg = Math.max(v.initialAmountAgorot || 0, v.amountAgorot || 0);
const usedAg = Math.max(0, initAg - (v.amountAgorot || 0));
return `
      <div id="vch-lightbox-backdrop" class="vch-lightbox-backdrop">
        <div class="vch-lb-top">
          <div style="min-width:0;flex:1">
            <div class="truncate" style="font-size:15.5px;font-weight:900">🎟️ ${esc(primary)}${desc ? ` • ${esc(desc)}` : ''}</div>
            <div style="font-size:11.5px;color:#cbd5e1;margin-top:1px">
              ${v.amountAgorot > 0 ? `נותרו: <strong class="mono" style="color:#ffffff">${formatILS(v.amountAgorot)}</strong>${usedAg > 0 ? ` (מומש ${formatILS(usedAg)})` : ''}` : 'גע בתמונה להגדלה (זום לברקוד)'}
              ${exp.label ? ` • ${esc(exp.label)}` : ''}
            </div>
          </div>
          <button type="button" data-act="close-sheet" class="close-btn" style="background:rgba(255,255,255,0.16);color:#ffffff">✕</button>
        </div>

        ${v.code ? `
          <div class="vch-lb-code-bar">
            <span class="mono truncate" dir="ltr">קוד: ${esc(v.code)}</span>
            <button type="button" data-act="copy-val" data-val="${esc(v.code)}" class="mini-act indigo" style="flex-shrink:0">📋 העתק</button>
          </div>
        ` : ''}

        <div id="vch-lb-stage" class="vch-lb-stage">
          <div class="vch-lb-status">
            <div style="font-size:28px">⏳</div>
            <div>טוען צילום מסך...</div>
          </div>
        </div>

        <div class="vch-lb-bottom">
          <button type="button" data-act="v681-open-balance" data-id="${esc(v.id)}" class="vch-lb-btn"><span>💸</span><span>מומש חלקית</span></button>
          <button type="button" data-act="v681-edit-voucher" data-id="${esc(v.id)}" class="vch-lb-btn"><span>✏️</span><span>ערוך</span></button>
          <button type="button" data-act="v681-lb-mark-used" data-id="${esc(v.id)}" class="vch-lb-btn is-emerald"><span>${v.used ? '↺' : '✅'}</span><span>${v.used ? 'החזר' : 'נוצל'}</span></button>
          <button type="button" data-act="v681-del-voucher" data-id="${esc(v.id)}" class="vch-lb-btn is-rose"><span>🗑️</span><span>מחק</span></button>
        </div>
      </div>
    `;
};
const prevRenderSheetV681 = Proto.renderSheet;
Proto.renderSheet = function (...args) {
const root = document.getElementById('sheet-root');
if (this.sheet === 'v681-voucher-lightbox') {
if (root) root.innerHTML = this.buildVoucherLightboxHTML();
this.syncBodyScrollLock();
document.documentElement.classList.remove('is-peeking-hold');
return;
}
if (this.sheet === 'v681-voucher-form') {
if (root) root.innerHTML = `<div id="sheet-backdrop" class="sheet-backdrop"><div class="sheet-panel">${this.buildVoucherFormSheet()}</div></div>`;
this.syncBodyScrollLock();
document.documentElement.classList.remove('is-peeking-hold');
updateVoucherFormRemainingPreview();
return;
}
if (this.sheet === 'v681-voucher-detail') {
if (root) root.innerHTML = `<div id="sheet-backdrop" class="sheet-backdrop"><div class="sheet-panel">${this.buildVoucherDetailSheet()}</div></div>`;
this.syncBodyScrollLock();
document.documentElement.classList.remove('is-peeking-hold');
return;
}
if (this.sheet === 'v681-voucher-balance') {
if (root) root.innerHTML = `<div id="sheet-backdrop" class="sheet-backdrop"><div class="sheet-panel">${this.buildVoucherBalanceSheet()}</div></div>`;
this.syncBodyScrollLock();
document.documentElement.classList.remove('is-peeking-hold');
updateVoucherBalanceLivePreview();
setTimeout(() => { try { document.getElementById('vch-bal-spent')?.focus() || document.getElementById('vch-bal-new')?.focus(); } catch {} }, 40);
return;
}
return prevRenderSheetV681.apply(this, args);
};
document.addEventListener('click', (e) => {
const btn = e.target?.closest?.('[data-act]');
if (!btn) return;
const act = btn.dataset.act;
if (act === 'v684-clear-used-vouchers') {
e.preventDefault(); e.stopImmediatePropagation();
const usedList = app.vouchersList.filter(v => v.used);
if (!usedList.length) return;
const backups = usedList.map(v => JSON.parse(JSON.stringify(v)));
for (const v of backups) {
delete app.vouchersMap[v.id];
app.cloud.atomicWrite('vouchers', v.id, null);
}
app.showUsedVouchers = false;
app.logAudit('ניקה/תה ארכיון שוברים', `${backups.length} שוברים`);
app.saveLocal('vouchers', 'audit');
app.renderMainPreservingFocus();
app.refreshPeekIfOpen();
let undone = false;
const mediaTimer = setTimeout(() => {
if (undone) return;
for (const v of backups) {
if (v.imageId) deleteVoucherMedia(v.imageId);
}
}, 7500);
app.toast(`🧹 נוקו ${backups.length} שוברים מהארכיון (כולל צילומי מסך)`, 'emerald', {
label: '↩️ בטל',
onClick: () => {
undone = true;
clearTimeout(mediaTimer);
for (const v of backups) {
app.vouchersMap[v.id] = v;
app.cloud.atomicWrite('vouchers', v.id, v);
}
app.saveLocal('vouchers');
app.renderMainPreservingFocus();
app.toast('ארכיון השוברים שוחזר ✨', 'indigo');
}
}, 7000);
return;
}
if (act === 'v710-stop-scan') {
e.preventDefault(); e.stopImmediatePropagation();
stopActiveVoucherScan(false);
app.toast('הסריקה נעצרה — השדות שזוהו נשמרו', 'indigo');
return;
}
if (act === 'v710-pick-conflict' && app.voucherDraft) {
e.preventDefault(); e.stopImmediatePropagation();
const field = btn.dataset.field;
const val = btn.dataset.val || '';
const d = app.voucherDraft;
d._userTouched = d._userTouched || new Set();
if (field === 'merchant') {
d.merchant = val; d._userTouched.add('merchant');
const el = document.getElementById('vch-merchant'); if (el) el.value = val;
} else if (field === 'amount') {
d.amountStr = val; d._userTouched.add('amountStr');
const el = document.getElementById('vch-amount'); if (el) el.value = val;
updateVoucherFormRemainingPreview();
} else if (field === 'code') {
d.code = val; d._userTouched.add('code');
const el = document.getElementById('vch-code'); if (el) el.value = val;
} else if (field === 'expiryDate') {
const parts = splitIsoDateParts(val);
d.expDay = parts.d; d.expMonth = parts.m; d.expYear = parts.y;
d._userTouched.add('expiry');
const dEl = document.getElementById('vch-exp-day'); if (dEl) dEl.value = parts.d;
const mEl = document.getElementById('vch-exp-month'); if (mEl) mEl.value = parts.m;
const yEl = document.getElementById('vch-exp-year'); if (yEl) yEl.value = parts.y;
}
if (d.aiConflicts) delete d.aiConflicts[field];
renderConflictPillsInDOM(d.aiConflicts || {});
FeedbackEngine.play('pop', app.settings.soundEnabled);
return;
}
if (act === 'v683-vch-clear-search') {
e.preventDefault(); e.stopImmediatePropagation();
app.voucherSearch = '';
app.renderMain();
return;
}
if (act === 'v683-vch-filter-exp') {
e.preventDefault(); e.stopImmediatePropagation();
app.voucherFilterExpiry = btn.dataset.val || 'all';
app.renderMain();
return;
}
if (act === 'v683-vch-filter-merchant') {
e.preventDefault(); e.stopImmediatePropagation();
app.voucherFilterMerchant = btn.dataset.val || 'all';
app.renderMain();
return;
}
if (act === 'v683-vch-cycle-sort') {
e.preventDefault(); e.stopImmediatePropagation();
const order = ['expiry', 'amount', 'recent'];
const curIdx = order.indexOf(app.voucherSort || 'expiry');
app.voucherSort = order[(curIdx + 1) % order.length];
app.renderMain();
return;
}
if (act === 'v683-vch-reset-filters') {
e.preventDefault(); e.stopImmediatePropagation();
app.voucherSearch = '';
app.voucherFilterExpiry = 'all';
app.voucherFilterMerchant = 'all';
app.renderMain();
return;
}
if (act === 'v683-vch-clear-date' && app.voucherDraft) {
e.preventDefault(); e.stopImmediatePropagation();
captureVoucherFormDraftFromDOM();
app.voucherDraft.expDay = '';
app.voucherDraft.expMonth = '';
app.voucherDraft.expYear = '';
app.renderSheet();
return;
}
if (act === 'v683-vch-rescan-ai' && app.voucherDraft) {
e.preventDefault(); e.stopImmediatePropagation();
captureVoucherFormDraftFromDOM();
const d = app.voucherDraft;
(async () => {
let src = d.scanImageDataUrl || d.newImageDataUrl || d.existingImageDataUrl || '';
const useHd = Boolean(d._rawFile);
if (useHd) {
try {
d.aiStatus = 'scanning';
d.aiMessage = '🔍 מכין גרסת HD וסורק במודל חזק...';
if (app.sheet === 'v681-voucher-form') app.renderSheet();
const hdComp = await compressVoucherImage(d._rawFile, { hdMode: true, scanOnly: true, ignoreCrop: Boolean(d.hdRetryUsed) });
d.hdRetryUsed = !d.hdRetryUsed;
d.scanImageDataUrl = hdComp.scanDataUrl;
d.scanKb = hdComp.scanKb;
d.scanDims = hdComp.scanDims;
src = hdComp.scanDataUrl;
} catch {}
}
if (src) {
runVoucherAIScanOnDraft(src, true, { forceRefresh: true, hdRetry: true, skipPreRender: useHd });
} else if (d.imageId) {
loadVoucherImage(d.imageId).then(r => {
if (r.dataUrl && app.voucherDraft) {
app.voucherDraft.existingImageDataUrl = r.dataUrl;
runVoucherAIScanOnDraft(r.dataUrl, true, { forceRefresh: true, hdRetry: true });
} else {
app.toast('לא ניתן לטעון את התמונה לסריקה', 'amber');
}
});
}
})();
return;
}
if (act === 'v687-vch-copy-diag' && app.voucherDraft) {
e.preventDefault(); e.stopImmediatePropagation();
const d = app.voucherDraft;
const payload = [
`Pulse Duo v${V65_VERSION} Vision Diag`,
d.aiProvider ? `Provider: ${d.aiProvider}${d.aiModel ? ` (${d.aiModel})` : ''}` : '',
d.aiDurationMs > 0 ? `Duration: ${(d.aiDurationMs / 1000).toFixed(2)}s` : '',
d.scanKb > 0 ? `ScanImg: ${d.scanKb}KB (${d.scanDims || ''})${d.hasBrightCrop ? ' [bright-crop]' : ''}` : '',
d.aiFallbackNote ? `Log: ${d.aiFallbackNote}` : '',
d.aiRawText ? `OCR:\n${d.aiRawText}` : ''
].filter(Boolean).join('\n');
const doneCopy = () => app.toast('📋 הדיאגנוסטיקה הועתקה ללוח', 'emerald');
if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
navigator.clipboard.writeText(payload).then(doneCopy).catch(() => {
try {
const ta = document.createElement('textarea');
ta.value = payload;
ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
document.body.appendChild(ta);
ta.select();
document.execCommand('copy');
ta.remove();
doneCopy();
} catch { app.toast('לא ניתן להעתיק אוטומטית', 'amber'); }
});
} else {
try {
const ta = document.createElement('textarea');
ta.value = payload;
ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
document.body.appendChild(ta);
ta.select();
document.execCommand('copy');
ta.remove();
doneCopy();
} catch { app.toast('לא ניתן להעתיק אוטומטית', 'amber'); }
}
return;
}
if (act === 'v687-vch-toggle-text-paste' && app.voucherDraft) {
e.preventDefault(); e.stopImmediatePropagation();
captureVoucherFormDraftFromDOM();
app.voucherDraft.showTextPaste = true;
app.renderSheet();
const focusBox = () => {
const ta = document.getElementById('vch-paste-text-input');
if (ta) ta.focus();
};
if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
navigator.clipboard.readText().then(txt => {
const clean = String(txt || '').trim();
if (clean && clean.length >= 6 && app.voucherDraft && app.voucherDraft.showTextPaste && !app.voucherDraft.pasteTextDraft) {
app.voucherDraft.pasteTextDraft = clean.slice(0, 1500);
const ta = document.getElementById('vch-paste-text-input');
if (ta) ta.value = app.voucherDraft.pasteTextDraft;
}
focusBox();
}).catch(focusBox);
} else {
setTimeout(focusBox, 40);
}
return;
}
if (act === 'v687-vch-close-text-paste' && app.voucherDraft) {
e.preventDefault(); e.stopImmediatePropagation();
captureVoucherFormDraftFromDOM();
app.voucherDraft.showTextPaste = false;
app.renderSheet();
return;
}
if (act === 'v687-vch-parse-text' && app.voucherDraft) {
e.preventDefault(); e.stopImmediatePropagation();
captureVoucherFormDraftFromDOM();
const ta = document.getElementById('vch-paste-text-input');
const rawTxt = String(ta?.value || app.voucherDraft.pasteTextDraft || '').trim();
if (!rawTxt) {
app.toast('הדבק קודם את טקסט השובר בתיבה', 'amber');
return;
}
const parsed = parseVoucherFromFreeText(rawTxt);
if (!parsed) {
app.toast('לא זוהו פרטי שובר בטקסט — נסה להדביק הודעה מלאה יותר', 'amber');
return;
}
app.voucherDraft.pasteTextDraft = rawTxt;
app.voucherDraft.showTextPaste = false;
const cnt = applyParsedVoucherToDraft(parsed, {
overwriteExisting: true,
providerLabel: 'פיענוח מקומי',
modelUsed: 'אופליין',
fallbackNote: ''
});
app.renderSheet();
updateVoucherFormRemainingPreview();
app.toast(cnt ? `✨ מולאו ${cnt} שדות מטקסט השובר (אופליין)` : 'הטקסט נקרא — השלם פרטים חסרים', 'emerald');
return;
}
if (act === 'v683-vch-paste-photo' && app.voucherDraft) {
e.preventDefault(); e.stopImmediatePropagation();
captureVoucherFormDraftFromDOM();
(async () => {
try {
if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
app.toast('הדפדפן לא תומך בהדבקת תמונה מהלוח — בחר מהגלריה', 'amber');
return;
}
const items = await navigator.clipboard.read();
let imgBlob = null;
for (const it of items) {
const imgType = it.types.find(t => t.startsWith('image/'));
if (imgType) { imgBlob = await it.getType(imgType); break; }
}
if (!imgBlob) {
app.toast('אין צילום מסך בלוח ההעתקה — העתק תמונה קודם או בחר מהגלריה', 'amber');
return;
}
const comp = await compressVoucherImage(imgBlob);
const d = app.voucherDraft;
d.newImageDataUrl = comp.dataUrl;
d.scanImageDataUrl = comp.scanDataUrl || comp.dataUrl;
d.scanKb = comp.scanKb || comp.kb;
d.scanDims = comp.scanDims || '';
d.hasBrightCrop = Boolean(comp.hasBrightCrop);
d.hdRetryUsed = false;
d._rawFile = imgBlob;
d.newImageKb = comp.kb;
d.removeExistingImage = false;
d.aiStatus = 'scanning';
d.aiDurationMs = 0;
d.aiRawText = '';
d.aiFallbackNote = '';
d.aiMessage = '⚡ AI סורק את השובר...';
app.renderSheet();
app.toast(`📋 צילום הודבק (${comp.kb}KB) — סורק...`, 'emerald');
runVoucherAIScanOnDraft(d.scanImageDataUrl, false, { skipPreRender: true });
} catch {
app.toast('אין הרשאה לקרוא מהלוח — בחר מהגלריה', 'amber');
}
})();
return;
}
if (act === 'v683-bal-preset' && app.voucherBalanceId) {
e.preventDefault(); e.stopImmediatePropagation();
const v = app.vouchersMap?.[app.voucherBalanceId];
if (!v) return;
const spent = Math.max(0, parseFloat(btn.dataset.val || '0') || 0);
const spIn = document.getElementById('vch-bal-spent');
const nwIn = document.getElementById('vch-bal-new');
if (spIn) spIn.value = String(spent);
if (nwIn) nwIn.value = String(Math.max(0, +((v.amountAgorot / 100) - spent).toFixed(2)));
updateVoucherBalanceLivePreview();
FeedbackEngine.play('pop', app.settings.soundEnabled);
return;
}
if (act === 'v683-peek-redeem-voucher') {
e.preventDefault(); e.stopImmediatePropagation();
const id = btn.dataset.id;
app.closePeek();
if (id && app.vouchersMap?.[id]) {
app.voucherBalanceId = id;
app.sheet = 'v681-voucher-balance';
app.renderSheet();
app.renderNav();
}
return;
}
if (act === 'v681-open-add-voucher') {
e.preventDefault(); e.stopImmediatePropagation();
app.openVoucherFormSheet(null);
return;
}
if (act === 'v681-open-voucher') {
e.preventDefault(); e.stopImmediatePropagation();
const id = btn.dataset.id;
if (id) app.openVoucherLightbox(id);
return;
}
if (act === 'v681-peek-open-voucher') {
e.preventDefault(); e.stopImmediatePropagation();
const id = btn.dataset.id;
app.closePeek();
if (id) app.openVoucherLightbox(id);
return;
}
if (act === 'v681-peek-to-vouchers') {
e.preventDefault(); e.stopImmediatePropagation();
app.closePeek();
app.userNavigated = true;
app.tab = 'vouchers';
app.renderHeader();
app.renderMain();
app.renderNav();
window.scrollTo(0, 0);
return;
}
if (act === 'v681-edit-voucher') {
e.preventDefault(); e.stopImmediatePropagation();
const id = btn.dataset.id;
if (id) app.openVoucherFormSheet(id);
return;
}
if (act === 'v681-open-balance') {
e.preventDefault(); e.stopImmediatePropagation();
const id = btn.dataset.id;
if (!id || !app.vouchersMap?.[id]) return;
app.voucherBalanceId = id;
app.sheet = 'v681-voucher-balance';
app.renderSheet();
app.renderNav();
return;
}
if (act === 'v681-toggle-voucher-used') {
e.preventDefault(); e.stopImmediatePropagation();
const id = btn.dataset.id;
if (!id) return;
app.toggleVoucherUsed(id);
if (app.sheet === 'v681-voucher-detail') {
app.sheet = null;
app.renderSheet();
app.renderNav();
}
return;
}
if (act === 'v681-lb-mark-used') {
e.preventDefault(); e.stopImmediatePropagation();
const id = btn.dataset.id;
if (!id) return;
app.sheet = null;
app.renderSheet();
app.renderNav();
app.toggleVoucherUsed(id);
return;
}
if (act === 'v681-del-voucher') {
e.preventDefault(); e.stopImmediatePropagation();
const id = btn.dataset.id;
if (!id) return;
app.sheet = null;
app.editingVoucherId = null;
app.voucherDraft = null;
app.activeVoucherLightboxId = null;
app.renderSheet();
app.renderNav();
app.deleteVoucher(id, true);
return;
}
if (act === 'v681-vch-clear-photo' && app.voucherDraft) {
e.preventDefault(); e.stopImmediatePropagation();
stopActiveVoucherScan(true);
app._vchScanSeq++;
captureVoucherFormDraftFromDOM();
app.voucherDraft.newImageDataUrl = '';
app.voucherDraft.scanImageDataUrl = '';
app.voucherDraft.scanKb = 0;
app.voucherDraft.scanDims = '';
app.voucherDraft.hasBrightCrop = false;
app.voucherDraft.hdRetryUsed = false;
app.voucherDraft._rawFile = null;
app.voucherDraft.newImageKb = 0;
app.voucherDraft.existingImageDataUrl = '';
app.voucherDraft.removeExistingImage = true;
app.voucherDraft.aiStatus = 'idle';
app.voucherDraft.aiMessage = '';
app.voucherDraft.aiProvider = '';
app.voucherDraft.aiModel = '';
app.voucherDraft.aiDurationMs = 0;
app.voucherDraft.aiRawText = '';
app.voucherDraft.aiFallbackNote = '';
app.renderSheet();
return;
}
if (act === 'v681-lb-toggle-zoom') {
e.preventDefault(); e.stopImmediatePropagation();
const img = document.getElementById('vch-lb-img');
if (img) {
app.voucherLightboxZoom = !app.voucherLightboxZoom;
img.classList.toggle('is-zoomed', app.voucherLightboxZoom);
}
return;
}
if (act === 'v681-toggle-used-vouchers') {
e.preventDefault(); e.stopImmediatePropagation();
app.showUsedVouchers = !app.showUsedVouchers;
app.renderMain();
return;
}
if (act === 'v681-sync-pending-media') {
e.preventDefault(); e.stopImmediatePropagation();
app.toast('מסנכרן צילומי מסך לענן... ☁️', 'indigo');
flushPendingVoucherMedia(false).then(cnt => {
if (cnt === 0) {
if (app._vchMediaAuthBlocked) {
app.toast('🔒 Firebase עדיין חוסם את _media — הדבק את ה-Rules ב-Firebase Console ולחץ Publish', 'rose', null, 7000);
} else {
app.toast('כל צילומי המסך כבר מסונכרנים ✨', 'emerald');
}
}
if (app.tab === 'vouchers') app.renderMainPreservingFocus();
});
return;
}
}, true);
document.addEventListener('input', (e) => {
const el = e.target;
if (app.voucherDraft && el?.id) {
const touchMap = {
'vch-merchant': 'merchant', 'vch-title': 'title', 'vch-amount': 'amountStr',
'vch-redeemed': 'redeemedStr', 'vch-code': 'code', 'vch-notes': 'notes',
'vch-exp-day': 'expiry', 'vch-exp-month': 'expiry', 'vch-exp-year': 'expiry'
};
const tk = touchMap[el.id];
if (tk) {
app.voucherDraft._userTouched = app.voucherDraft._userTouched || new Set();
app.voucherDraft._userTouched.add(tk);
el.classList.remove('vch-field-shimmer');
}
}
if (el?.id === 'vch-search-input') {
app.voucherSearch = el.value;
app.renderMainPreservingFocus();
return;
}
if (el?.id === 'vch-exp-day') {
const clean = el.value.replace(/\D/g, '').slice(0, 2);
if (el.value !== clean) el.value = clean;
if (clean.length === 2) {
const dNum = parseInt(clean, 10);
if (dNum >= 1 && dNum <= 31) document.getElementById('vch-exp-month')?.focus();
}
return;
}
if (el?.id === 'vch-exp-month') {
const clean = el.value.replace(/\D/g, '').slice(0, 2);
if (el.value !== clean) el.value = clean;
if (clean.length === 2) {
const mNum = parseInt(clean, 10);
if (mNum >= 1 && mNum <= 12) document.getElementById('vch-exp-year')?.focus();
}
return;
}
if (el?.id === 'vch-exp-year') {
const clean = el.value.replace(/\D/g, '').slice(0, 4);
if (el.value !== clean) el.value = clean;
return;
}
if (el?.id === 'vch-amount' || el?.id === 'vch-redeemed') {
updateVoucherFormRemainingPreview();
return;
}
if (el?.id === 'vch-bal-spent' && app.voucherBalanceId) {
const v = app.vouchersMap?.[app.voucherBalanceId];
const newIn = document.getElementById('vch-bal-new');
if (v && newIn) {
const spent = Math.max(0, parseFloat(el.value) || 0);
const rem = Math.max(0, +((v.amountAgorot / 100) - spent).toFixed(2));
newIn.value = String(rem);
}
updateVoucherBalanceLivePreview();
return;
}
if (el?.id === 'vch-bal-new' && app.voucherBalanceId) {
const v = app.vouchersMap?.[app.voucherBalanceId];
const spIn = document.getElementById('vch-bal-spent');
if (v && spIn) {
const nw = parseFloat(el.value);
if (Number.isFinite(nw) && nw >= 0 && nw <= (v.amountAgorot / 100)) {
const sp = +((v.amountAgorot / 100) - nw).toFixed(2);
spIn.value = sp > 0 ? String(sp) : '';
} else {
spIn.value = '';
}
}
updateVoucherBalanceLivePreview();
return;
}
});
document.addEventListener('change', async (e) => {
const el = e.target;
if (el?.id === 'vch-photo-input' && el.files?.[0] && app.voucherDraft) {
const file = el.files[0];
captureVoucherFormDraftFromDOM();
try {
const comp = await compressVoucherImage(file);
const d = app.voucherDraft;
if (!d) return;
d.newImageDataUrl = comp.dataUrl;
d.scanImageDataUrl = comp.scanDataUrl || comp.dataUrl;
d.scanKb = comp.scanKb || comp.kb;
d.scanDims = comp.scanDims || '';
d.hasBrightCrop = Boolean(comp.hasBrightCrop);
d.hdRetryUsed = false;
d._rawFile = file;
d.newImageKb = comp.kb;
d.removeExistingImage = false;
d.aiStatus = 'scanning';
d.aiDurationMs = 0;
d.aiRawText = '';
d.aiFallbackNote = '';
d.aiMessage = '⚡ AI סורק את השובר...';
app.renderSheet();
app.toast(`📷 צילום נטען (${comp.kb}KB) — סורק...`, 'emerald');
runVoucherAIScanOnDraft(d.scanImageDataUrl, false, { skipPreRender: true });
} catch {
app.toast('לא הצלחתי לקרוא את התמונה — נסה תמונה אחרת', 'rose');
}
return;
}
if (el?.id === 'vch-attach-photo-input' && el.files?.[0]) {
const vid = el.dataset.id;
const v = vid ? app.vouchersMap?.[vid] : null;
if (!v) return;
try {
const comp = await compressVoucherImage(el.files[0]);
const newImgId = uid('img');
await putMediaLocalCache(newImgId, comp.dataUrl);
const upRes = await uploadMediaToCloud(newImgId, comp.dataUrl);
app.saveVoucher({ ...v, imageId: newImgId }, 'צירף/ה צילום מסך לשובר');
FeedbackEngine.play('complete', app.settings.soundEnabled);
app.openVoucherLightbox(v.id);
if (upRes.auth) {
app.toast('📷 נשמר בטלפון! עדכן Firebase Rules (_media) לסנכרון לעדי', 'amber', null, 7500);
} else {
app.toast(`📷 צילום מסך צורף (${comp.kb}KB) וסונכרן!`, 'emerald');
}
} catch {
app.toast('שגיאה בעיבוד התמונה', 'rose');
}
return;
}
});
document.addEventListener('submit', async (e) => {
const form = e.target;
if (form?.id === 'v681-voucher-form' && app.voucherDraft) {
e.preventDefault();
e.stopImmediatePropagation();
const merchant = (document.getElementById('vch-merchant')?.value || '').trim();
const title = (document.getElementById('vch-title')?.value || '').trim();
if (!merchant && !title) {
app.toast('הזן שם בית עסק לשובר', 'amber');
document.getElementById('vch-merchant')?.focus();
return;
}
const dateRes = assembleSplitDate(
document.getElementById('vch-exp-day')?.value,
document.getElementById('vch-exp-month')?.value,
document.getElementById('vch-exp-year')?.value
);
if (!dateRes.ok) {
app.toast(dateRes.error, 'amber');
return;
}
const expiryDate = dateRes.iso;
const initNum = Math.max(0, parseFloat(document.getElementById('vch-amount')?.value || '0') || 0);
const redNum = Math.max(0, parseFloat(document.getElementById('vch-redeemed')?.value || '0') || 0);
const initialAmountAgorot = Math.round(initNum * 100);
const redeemedAgorot = Math.min(initialAmountAgorot, Math.round(redNum * 100));
const amountAgorot = Math.max(0, initialAmountAgorot - redeemedAgorot);
const autoMarkUsed = initialAmountAgorot > 0 && amountAgorot === 0;
const code = (document.getElementById('vch-code')?.value || '').trim();
const notes = (document.getElementById('vch-notes')?.value || '').trim();
const existing = app.editingVoucherId ? app.vouchersMap?.[app.editingVoucherId] : null;
const d = app.voucherDraft;
let finalImageId = existing ? (existing.imageId || '') : '';
let oldImageToDelete = '';
let uploadAuthWarn = false;
const subBtn = document.getElementById('vch-submit-btn');
if (subBtn) { subBtn.disabled = true; subBtn.textContent = '⏳ שומר...'; }
if (d.newImageDataUrl) {
if (finalImageId) oldImageToDelete = finalImageId;
finalImageId = uid('img');
await putMediaLocalCache(finalImageId, d.newImageDataUrl);
const upRes = await uploadMediaToCloud(finalImageId, d.newImageDataUrl);
if (upRes.auth) uploadAuthWarn = true;
} else if (d.removeExistingImage && finalImageId) {
oldImageToDelete = finalImageId;
finalImageId = '';
}
const saved = app.saveVoucher({
...(existing || {}),
merchant,
title,
amountAgorot,
initialAmountAgorot,
expiryDate,
code,
notes,
isTravelPass: Boolean(document.getElementById('vch-is-travel-pass')?.checked),
imageId: finalImageId,
used: autoMarkUsed ? true : (existing ? existing.used : false),
usedAt: autoMarkUsed ? new Date().toISOString() : (existing ? existing.usedAt : '')
}, existing ? 'ערך/ה שובר' : 'הוסיף/ה שובר');
if (oldImageToDelete) deleteVoucherMedia(oldImageToDelete);
stopActiveVoucherScan(true);
app._vchScanSeq++;
app.sheet = null;
app.editingVoucherId = null;
app.voucherDraft = null;
app.renderSheet();
app.renderNav();
FeedbackEngine.play('complete', app.settings.soundEnabled);
const label = getVoucherFullLabel(saved);
if (uploadAuthWarn) {
app.toast(`🎟️ "${label}" נשמר! יש לעדכן Firebase Rules (_media) לסנכרון התמונה לעדי`, 'amber', {
label: '📋 העתק Rules',
onClick: () => app.copyText(buildV681FirebaseRules(app.cloudSecret))
}, 8500);
} else {
app.toast(`🎟️ ${existing ? 'עודכן' : 'נשמר'}: "${label}"${finalImageId ? ' 🖼️' : ''}`, 'emerald');
}
return;
}
if (form?.id === 'v681-voucher-bal-form' && app.voucherBalanceId) {
e.preventDefault();
e.stopImmediatePropagation();
const v = app.vouchersMap?.[app.voucherBalanceId];
if (!v) return;
const rawNew = String(document.getElementById('vch-bal-new')?.value ?? '').trim();
if (rawNew === '' || !Number.isFinite(parseFloat(rawNew))) {
app.toast('הזן יתרה תקינה (או 0 לאיפוס השובר)', 'amber');
return;
}
const prevCopy = JSON.parse(JSON.stringify(v));
const newVal = Math.max(0, parseFloat(rawNew));
const nextAg = Math.round(newVal * 100);
const spentAg = Math.max(0, (v.amountAgorot || 0) - nextAg);
const markUsed = nextAg === 0 && (v.amountAgorot || 0) > 0;
const nextRedemptions = Array.isArray(v.redemptions) ? [...v.redemptions] : [];
if (spentAg > 0) {
nextRedemptions.push({
amountAgorot: spentAg,
at: new Date().toISOString(),
by: app.user === 'adi' ? 'adi' : 'ronen'
});
}
app.saveVoucher({
...v,
amountAgorot: nextAg,
initialAmountAgorot: Math.max(v.initialAmountAgorot || 0, v.amountAgorot || 0, nextAg),
redemptions: nextRedemptions.slice(-25),
used: markUsed ? true : (nextAg > 0 ? false : v.used),
usedAt: markUsed ? new Date().toISOString() : (nextAg > 0 ? '' : v.usedAt)
}, spentAg > 0 ? `מימוש חלקי (${formatILS(spentAg)})` : 'עדכן/ה יתרת שובר');
app.sheet = null;
app.voucherBalanceId = null;
app.renderSheet();
app.renderNav();
FeedbackEngine.play('complete', app.settings.soundEnabled);
const label = getVoucherPrimaryName(v);
const msg = markUsed
? `✅ היתרה התאפסה — "${label}" סומן כנוצל!`
: spentAg > 0
? `💸 מומשו ${formatILS(spentAg)} מ-"${label}" — נותרו ${formatILS(nextAg)}`
: `💰 יתרת "${label}" עודכנה ל-${formatILS(nextAg)}`;
app.toast(msg, 'emerald', {
label: '↩️ בטל',
onClick: () => { app.saveVoucher(prevCopy, ''); }
}, 6500);
return;
}
}, true);
app._v70LazyVouchersApi = {
pruneExpiredUsedVouchers,
flushPendingVoucherMedia,
compressVoucherImage,
deleteVoucherMedia,
workerSupported: typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined',
streamingEnabled: true,
hedgedRaceEnabled: true,
createStreamingVoucherJsonExtractor,
scoreVoucherConfidence,
reconcileTwoVoucherResults
};
}
