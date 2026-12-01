// Pulse Duo v6.1 — Hebrew NLP Engine & Multi-Provider Fast AI (Groq / Gemini / OpenRouter)
import {
  KEYS, USERS, CATEGORIES, PRIORITIES,
  GEMINI_FALLBACK_CANDIDATES, SHOPPING_STAPLES, SHOPPING_CATALOG,
  TRIP_CURRENCIES, TRIP_CATEGORIES, HEB_DOW_FULL,
  uid, todayISO, addDaysISO, timeToMin, minToTime,
  getCurrSym, getTripDefaultCurrency, stripLeadingShoppingQty,
  classifyMerchantCategory, normCalendarEvent
} from './constants.js';
import {
  FxEngine, FinanceEngine, TravelFinanceEngine, AlertEngine
} from './engines.js';

export const SEMANTIC_RULES = [
  { category: 'wedding', name: 'חתונה', keywords: ['רבנות', 'צהר', 'חופה', 'אולם', 'דיגיי', 'צלם', 'שמלה', 'חליפה', 'הזמנות', 'מוזמנים', 'טבעות', 'חתונה', 'כתובה'], wordKeywords: ['רב', 'לרב', 'הרב'] },
  { category: 'trip', name: 'טיולים', keywords: ['טיסה', 'מלון', 'צימר', 'לרנקה', 'קפריסין', 'ניו יורק', 'קרוז', 'יקב', 'טיול', 'דרכון', 'ביטוח נסיעות', 'השכרת רכב'] },
  { category: 'bills', name: 'חשבונות', keywords: ['ארנונה', 'מים', 'חשמל', 'מנוי', 'ביטול מנוי', 'לשלם', 'תשלום', 'מקדמה', 'ביט', 'פייבוקס', 'אשראי', 'בנק', 'ביטוח'] },
  { category: 'home', name: 'בית ומטבח', keywords: ['להכין', 'לבשל', 'לאפות', 'בישול', 'ארוחת', 'לנקות', 'ניקיון', 'לסדר', 'כביסה', 'כלים', 'שואב', 'mova', 'מובה', 'פילטר', 'שקיות אבק', 'תמי 4', 'תמי4', 'חשמלאי', 'לתקן', 'תיקון', 'רכב', 'קיה', 'סוזוקי', 'טסט', 'מנגל', 'על האש'] },
  { category: 'shopping', name: 'קניות', keywords: ['לקנות', 'קניות', 'סופר', 'קצביה', 'קצב', 'להזמין', 'אליאקספרס', 'אמזון', 'שופרסל', 'רמי לוי', 'ירקות', 'פירות', 'מצרכים', 'טורטיות'] }
];

export class NLPEngine {
  static sanitizeText(rawText = '') {
    return String(rawText || '')
      .replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
      .replace(/\u00A0/g, ' ');
  }

  static stripPetNameVocativeLead(rawText = '') {
    let s = this.sanitizeText(rawText).trim();
    s = s.replace(/^(?:היי\s+)?(?:מאמי\s+שלי|מאמי|אהבה\s+שלי|האהבה\s+שלי|יפה\s+שלי|היפה\s+שלי|חיים\s+שלי|נשמה\s+שלי|אהובתי|אהובי|נסיכה\s+שלי|נסיך\s+שלי|חתיך\s+שלי|בבקשה)[,.:;\s]+(?=(?:תזכיר|תזכירי|תזכרו|תרשום|תרשמי|תוסיף|תוסיפי|תכניס|תכניסי|תביא|תביאי|תקנה|תקני|צריכים|צריך|צריכה|חסר|חסרים|נגמר|נגמרו|אין|שכחנו))/i, '');
    return s.trim();
  }

  static normalizePetNames(rawText = '', activeUser = 'ronen') {
    let s = this.sanitizeText(rawText);
    if (!s) return { text: '', mentionedPartner: null };
    const other = activeUser === 'adi' ? 'ronen' : 'adi';
    const otherName = other === 'adi' ? 'עדי' : 'רונן';

    const FEM_RE = /(^|[\s,.:;!?–\-])(וש|ול|ומ|[ושלמ])?(יפה\s+שלי|היפה\s+שלי|אהובתי|אהובה\s+שלי|נסיכה\s+שלי|נסיכתי|מהממת\s+שלי|מתוקה\s+שלי)(?=[\s,.:;!?–\-]|$)/gi;
    const MASC_RE = /(^|[\s,.:;!?–\-])(וש|ול|ומ|[ושלמ])?(אהובי|אהוב\s+שלי|חתיך\s+שלי|נסיך\s+שלי|מתוק\s+שלי)(?=[\s,.:;!?–\-]|$)/gi;
    const NEUTRAL_RE = /(^|[\s,.:;!?–\-])(וש|ול|ומ|[ושלמ])?(מאמי\s+שלי|מאמי|אהבה\s+שלי|האהבה\s+שלי|חיים\s+שלי|החיים\s+שלי|נשמה\s+שלי|נשמתי|כפרה\s+שלי)(?=[\s,.:;!?–\-]|$)/gi;

    let mentionedPartner = null;
    const rep = (targetName, targetId) => (m, sep, pref = '') => {
      mentionedPartner = targetId;
      return `${sep}${pref}${targetName}`;
    };
    s = s.replace(FEM_RE, rep('עדי', 'adi'));
    s = s.replace(MASC_RE, rep('רונן', 'ronen'));
    s = s.replace(NEUTRAL_RE, rep(otherName, other));
    return { text: s, mentionedPartner };
  }

  static stripPetNameResidual(title = '') {
    return String(title || '')
      .replace(/(^|[\s,.:;!?–\-])(וש|ול|ומ|[ושלמ])?(מאמי\s+שלי|מאמי|אהבה\s+שלי|האהבה\s+שלי|חיים\s+שלי|נשמה\s+שלי|יפה\s+שלי|אהובתי|אהובי|נסיכה\s+שלי|נסיך\s+שלי|חתיך\s+שלי)(?=[\s,.:;!?–\-]|$)/gi, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  static matchesRule(lower, rule) {
    if (rule.keywords.some(k => lower.includes(k))) return true;
    if (rule.wordKeywords && rule.wordKeywords.length) {
      const words = lower.split(/[\s,.:;!?–\-/()"״׳]+/).filter(Boolean);
      if (rule.wordKeywords.some(w => words.includes(w))) return true;
    }
    return false;
  }

  static classifyCategory(rawText = '') {
    const lower = this.sanitizeText(rawText).toLowerCase();
    if (/(להכין|לבשל|לאפות|לחמם|להפשיר|לתבל|לנקות|לסדר|לשטוף|לתקן|כביסה|כלים)/.test(lower)) {
      if (this.matchesRule(lower, SEMANTIC_RULES[0])) return 'wedding';
      if (this.matchesRule(lower, SEMANTIC_RULES[1])) return 'trip';
      return 'home';
    }
    if (/(לקנות|קניות|בסופר|מהסופר|מהקצב|בקצביה|להביא מהסופר)/.test(lower)) return 'shopping';
    for (const rule of SEMANTIC_RULES) {
      if (this.matchesRule(lower, rule)) return rule.category;
    }
    return null;
  }

  static parseNumericToken(rawNum = '') {
    let numStr = String(rawNum || '').replace(/\s+/g, '');
    if (!numStr) return 0;
    if (numStr.includes(',') && numStr.includes('.')) {
      numStr = numStr.lastIndexOf(',') > numStr.lastIndexOf('.')
        ? numStr.replace(/\./g, '').replace(',', '.')
        : numStr.replace(/,/g, '');
    } else if (numStr.includes(',')) {
      const parts = numStr.split(',');
      numStr = (parts.length === 2 && parts[1].length <= 2) ? (parts[0] + '.' + parts[1]) : numStr.replace(/,/g, '');
    }
    const v = parseFloat(numStr);
    return Number.isFinite(v) && v > 0 ? Math.round((v + Number.EPSILON) * 100) / 100 : 0;
  }

  static convertHebrewNumberWords(rawText = '', { allowBareOne = false, allowHalf = true } = {}) {
    const original = this.sanitizeText(rawText);
    if (!original) return '';
    const UNITS = { 'אחד': 1, 'אחת': 1, 'שניים': 2, 'שתיים': 2, 'שני': 2, 'שתי': 2, 'שלוש': 3, 'שלושה': 3, 'שלושת': 3, 'ארבע': 4, 'ארבעה': 4, 'ארבעת': 4, 'חמש': 5, 'חמישה': 5, 'חמשת': 5, 'שש': 6, 'שישה': 6, 'ששת': 6, 'שבע': 7, 'שבעה': 7, 'שבעת': 7, 'שמונה': 8, 'שמונת': 8, 'תשע': 9, 'תשעה': 9, 'תשעת': 9 };
    const TENS_WORD = { 'עשר': 10, 'עשרה': 10, 'עשרת': 10 };
    const TENS = { 'עשרים': 20, 'שלושים': 30, 'ארבעים': 40, 'חמישים': 50, 'שישים': 60, 'שבעים': 70, 'שמונים': 80, 'תשעים': 90 };
    const HUNDREDS = { 'מאה': 100, 'מאתיים': 200 };
    const THOUSANDS = { 'אלף': 1000, 'אלפיים': 2000 };

    const classifyWord = (word, allowConj, allowPrep) => {
      const m = word.match(/^([.,:!?()"״׳]*)(.*?)([.,:!?()"״׳]*)$/);
      if (!m) return null;
      const leadP = m[1], core = m[2], trailP = m[3];
      if (!core) return null;
      const lookup = (w) => {
        if (Object.prototype.hasOwnProperty.call(UNITS, w)) return { kind: 'unit', val: UNITS[w] };
        if (Object.prototype.hasOwnProperty.call(TENS_WORD, w)) return { kind: 'ten_word', val: 10 };
        if (Object.prototype.hasOwnProperty.call(TENS, w)) return { kind: 'tens', val: TENS[w] };
        if (Object.prototype.hasOwnProperty.call(HUNDREDS, w)) return { kind: 'hundred', val: HUNDREDS[w] };
        if (w === 'מאות') return { kind: 'hundred_mult', val: 100 };
        if (Object.prototype.hasOwnProperty.call(THOUSANDS, w)) return { kind: 'thousand', val: THOUSANDS[w] };
        if (w === 'אלפים') return { kind: 'thousand_mult', val: 1000 };
        if (allowHalf && w === 'חצי') return { kind: 'half', val: 0.5 };
        return null;
      };
      let hit = lookup(core);
      if (hit) return { ...hit, prep: '', conj: false, leadP, trailP, raw: core };
      if (allowConj && /^ו-?/.test(core)) {
        const stripped = core.replace(/^ו-?/, '');
        hit = lookup(stripped);
        if (hit) return { ...hit, prep: '', conj: true, leadP, trailP, raw: stripped };
      }
      if (allowPrep && /^[בלכ]-?/.test(core)) {
        const prep = core[0], stripped = core.replace(/^[בלכ]-?/, '');
        if (stripped === 'אחד' || stripped === 'אחת' || stripped === 'חצי') return null;
        hit = lookup(stripped);
        if (hit && hit.kind !== 'hundred_mult' && hit.kind !== 'thousand_mult') return { ...hit, prep, conj: false, leadP, trailP, raw: stripped };
      }
      return null;
    };

    const tokens = original.split(/\s+/), out = [];
    const WEEKDAY_PREV = new Set(['יום', 'ביום', 'ליום', 'מיום', 'היום']);
    const CURR_NEXT_RE = /^(?:שקל|שקלים|ש"ח|ש״ח|שח|₪|יורו|אירו|€|דולר|דולרים|\$|ליש"ט|ליש״ט|פאונד|פאונדים|£|פרנק|פרנקים|פורינט|קורונה|קורונות|זלוטי|באט|ין|דירהם|לארי|לירה|לירות|ימים|שבועות|חודשים)[.,:!?]?$/i;

    let i = 0;
    while (i < tokens.length) {
      const prevWord = i > 0 ? tokens[i - 1].replace(/[.,:!?()"״׳]/g, '') : '';
      const nextWord = i + 1 < tokens.length ? tokens[i + 1].replace(/[.,:!?()"״׳]/g, '') : '';
      if (WEEKDAY_PREV.has(prevWord) || (tokens[i].replace(/[.,:!?]/g, '') === 'חצי' && nextWord === 'חינם')) {
        out.push(tokens[i]); i++; continue;
      }
      const digM = tokens[i].match(/^([בלכ]-?)?(\d[\d.,]*)([.,:!?]?)$/);
      if (digM && allowHalf && i + 1 < tokens.length && /^וחצי[.,:!?]?$/.test(tokens[i + 1])) {
        const baseNum = this.parseNumericToken(digM[2]);
        if (baseNum > 0) {
          const add = baseNum === 1000 ? 500 : (baseNum === 100 ? 50 : 0.5);
          out.push(`${digM[1] || ''}${baseNum + add}${tokens[i + 1].replace(/^וחצי/, '')}`);
          i += 2; continue;
        }
      }
      let first = classifyWord(tokens[i], false, true);
      if (!first && i + 1 < tokens.length) {
        const m12 = tokens[i].match(/^([.,:!?()"״׳]*)([בלכ]-?)?(שנים|שתים)$/);
        const nxt12 = classifyWord(tokens[i + 1], false, false);
        if (m12 && nxt12 && nxt12.kind === 'ten_word') {
          first = { kind: 'unit', val: 2, prep: m12[2] ? m12[2][0] : '', conj: false, leadP: m12[1], trailP: '', raw: m12[3] };
        }
      }
      if (!first || first.kind === 'hundred_mult' || first.kind === 'thousand_mult' || first.kind === 'half') {
        out.push(tokens[i]); i++; continue;
      }
      if (first.kind === 'unit' && first.val === 1 && !allowBareOne && !first.prep) {
        const peek2 = i + 1 < tokens.length ? classifyWord(tokens[i + 1], true, false) : null;
        if (!(peek2 && peek2.kind === 'ten_word') && !CURR_NEXT_RE.test(nextWord)) { out.push(tokens[i]); i++; continue; }
      }

      let total = 0, current = 0, lastRank = 99, consumed = 0, trailP = first.trailP, j = i, tok = first;
      while (tok) {
        if ((tok.kind === 'unit' || tok.raw === 'שנים' || tok.raw === 'שתים') && j + 1 < tokens.length) {
          const nxt = classifyWord(tokens[j + 1], false, false);
          if (nxt && nxt.kind === 'ten_word' && lastRank > 2) {
            current += 10 + (tok.raw === 'שנים' || tok.raw === 'שתים' ? 2 : tok.val);
            lastRank = 2; trailP = nxt.trailP; consumed += 2; j += 2;
            tok = j < tokens.length ? classifyWord(tokens[j], true, false) : null;
            continue;
          }
        }
        if (tok.kind === 'thousand') {
          if (current > 0 && current < 100 && tok.val === 1000 && lastRank >= 1 && total === 0) { total += current * 1000; current = 0; lastRank = 4; }
          else if (lastRank > 4) { total += tok.val; lastRank = 4; } else break;
        } else if (tok.kind === 'thousand_mult') {
          if (current > 0 && current < 1000 && total === 0) { total += current * 1000; current = 0; lastRank = 4; } else break;
        } else if (tok.kind === 'hundred') { if (lastRank > 3) { current += tok.val; lastRank = 3; } else break; }
        else if (tok.kind === 'hundred_mult') { if (current >= 2 && current <= 9 && lastRank === 1) { current *= 100; lastRank = 3; } else break; }
        else if (tok.kind === 'tens') { if (lastRank > 2) { current += tok.val; lastRank = 2; } else break; }
        else if (tok.kind === 'ten_word') { if (lastRank > 2) { current += 10; lastRank = 2; } else break; }
        else if (tok.kind === 'unit') { if (lastRank > 1) { current += tok.val; lastRank = 1; } else break; }
        else if (tok.kind === 'half' && tok.conj && consumed > 0 && lastRank > 0) {
          const soFar = total + current;
          current += soFar === 1000 ? 500 : (soFar === 100 ? 50 : 0.5);
          lastRank = 0; trailP = tok.trailP; consumed++; j++; break;
        } else break;

        trailP = tok.trailP; consumed++; j++;
        if (trailP) break;
        if (j < tokens.length) {
          const cleanNext = tokens[j].replace(/^ו-?/, '').replace(/[.,:!?]/g, '');
          if ((cleanNext === 'שנים' || cleanNext === 'שתים') && j + 1 < tokens.length) {
            const nxt2 = classifyWord(tokens[j + 1], false, false);
            if (nxt2 && nxt2.kind === 'ten_word') { tok = { kind: 'unit', val: 2, raw: cleanNext, prep: '', conj: /^ו/.test(tokens[j]), leadP: '', trailP: '' }; continue; }
          }
          tok = classifyWord(tokens[j], true, false);
        } else tok = null;
      }
      if (consumed === 0) { out.push(tokens[i]); i++; continue; }
      out.push(`${first.leadP}${first.prep ? first.prep + '-' : ''}${total + current}${trailP}`);
      i += consumed;
    }

    let res = out.join(' ');
    res = res.replace(/(?:^|\s)([בלכ]-?)?(שקל|יורו|אירו|דולר|פאונד)\s+אחד(?=\s|$|[,.:!?])/gi, (m, p1, c) => (m.startsWith(' ') ? ' ' : '') + (p1 || '') + `1 ${c}`);
    if (allowHalf) {
      res = res.replace(/(\d+(?:\.\d+)?)\s+(שקלים|שקל|ש"ח|ש״ח|שח|₪|יורו|אירו|€|דולרים|דולר|\$|פאונדים|פאונד|£)\s+וחצי(?=\s|$|[,.:!?])/gi, (_, n, c) => {
        const num = parseFloat(n); return Number.isFinite(num) ? `${num + 0.5} ${c}` : _;
      });
      res = res.replace(/(?:^|\s)([בלכ]-?)?(שקל|יורו|אירו|דולר|פאונד)\s+וחצי(?=\s|$|[,.:!?])/gi, (m, p1, c) => (m.startsWith(' ') ? ' ' : '') + (p1 || '') + `1.5 ${c}`);
    }
    return res;
  }

  static parseQuickTaskInput(rawText = '', activeUser = 'ronen') {
    const strippedLead = this.stripPetNameVocativeLead(rawText);
    const pet = this.normalizePetNames(strippedLead, activeUser);
    const original = pet.text.trim();
    let title = original;
    const p = { cleanTitle: '', dueDate: '', dueTime: '', assignee: null, priority: null, category: null, estimatedBudget: 0 };

    title = title.replace(/^(?:תזכיר\s+לי|תזכירי\s+לי|תזכרו\s+לי|תרשום\s+לי|תרשמי\s+לי|תרשום|תרשמי|להוסיף\s+משימה|הוסף\s+משימה|משימה\s+חדשה|משימה\s+ל(?:בית|טיול)?)\s*[:,.\-–]?\s*/i, '').trim();

    if (/@עדי(?=\s|$|[,.:!?])/.test(title)) { p.assignee = 'adi'; title = title.replace(/@עדי(?=\s|$|[,.:!?])/g, ''); }
    else if (/@רונן(?=\s|$|[,.:!?])/.test(title)) { p.assignee = 'ronen'; title = title.replace(/@רונן(?=\s|$|[,.:!?])/g, ''); }
    else if (/@משותף(?=\s|$|[,.:!?])/.test(title)) { p.assignee = 'both'; title = title.replace(/@משותף(?=\s|$|[,.:!?])/g, ''); }
    else if (/(?:^|\s)(?:עדי\s+(?:ת[א-ת]{2,}|צריכה|חייבת|רוצה|אחראית)|לעדי(?=\s|$|[,.:!?])|של\s+עדי(?=\s|$|[,.:!?])|אצל\s+עדי(?=\s|$|[,.:!?]))/.test(original)) p.assignee = 'adi';
    else if (/(?:^|\s)(?:רונן\s+(?:י[א-ת]{2,}|צריך|חייב|רוצה|אחראי)|לרונן(?=\s|$|[,.:!?])|של\s+רונן(?=\s|$|[,.:!?])|אצל\s+רונן(?=\s|$|[,.:!?]))/.test(original)) p.assignee = 'ronen';
    else if (/(?:^|\s)(?:אני\s+(?:רוצה|צריך|צריכה|חייב|חייבת|אעשה|אטפל|אקח|אדבר|אקבע|אכין|אנקה|אשטוף|אשלח|אבדוק|אזמין)|אצלי)(?=\s|$|[,.:!?])/.test(original)) p.assignee = activeUser === 'adi' ? 'adi' : 'ronen';
    else if (pet.mentionedPartner) p.assignee = pet.mentionedPartner;

    if (pet.mentionedPartner) {
      title = title.replace(/^(?:עדי|רונן)\s+(?=(?:ת[א-ת]{2,}|י[א-ת]{2,}|צריכה|צריך|חייבת|חייב))/, '').trim();
    }

    if (/(!דחוף|!!|דחוף!)/i.test(title)) { p.priority = 'urgent'; title = title.replace(/(!דחוף|!!|דחוף!)/gi, ''); }
    else if (/^דחוף[,:\-–\s]+|[\s,\-–]+דחוף$/i.test(title)) { p.priority = 'urgent'; title = title.replace(/^דחוף[,:\-–\s]+|[\s,\-–]+דחוף$/gi, ''); }
    else if (/(!חשוב|!גבוה)/i.test(title)) { p.priority = 'high'; title = title.replace(/(!חשוב|!גבוה)/gi, ''); }
    else if (/^חשוב[,:\-–\s]+|[\s,\-–]+חשוב$/i.test(title)) { p.priority = 'high'; title = title.replace(/^חשוב[,:\-–\s]+|[\s,\-–]+חשוב$/gi, ''); }

    const numOrig = this.convertHebrewNumberWords(original, { allowBareOne: false, allowHalf: true });
    const bm = numOrig.match(/(?:₪\s*(\d[\d.,]*))|(?:(\d[\d.,]*)\s*(?:₪|ש"ח|ש״ח|שח|שקלים|שקל)(?=\s|$|[,.:!?]))/i);
    if (bm) {
      p.estimatedBudget = Math.round(this.parseNumericToken(bm[1] || bm[2]));
      title = title.replace(/(?:₪\s*\d[\d.,]*)|(?:\d[\d.,]*\s*(?:₪|ש"ח|ש״ח|שח|שקלים|שקל)(?=\s|$|[,.:!?]))/i, '');
    }

    const SPOKEN_HOURS = { 'אחת': 1, 'שתיים': 2, 'שלוש': 3, 'ארבע': 4, 'חמש': 5, 'שש': 6, 'שבע': 7, 'שמונה': 8, 'תשע': 9, 'עשר': 10, 'אחת עשרה': 11, 'שתים עשרה': 12, 'שתיים עשרה': 12 };
    const applyPeriodToHour = (h, per) => {
      if (!per) return h;
      if (/(בערב|בלילה|אחה|אחר הצהריים)/.test(per) && h >= 1 && h <= 11) return h + 12;
      if (/(בצהריים|בצהרים)/.test(per) && h >= 1 && h <= 6) return h + 12;
      return h;
    };

    const tm = original.match(/(?:(?:עד|ב-?|בשעה|לשעה|שעה)\s*)?(\d{1,2}):(\d{2})/);
    if (tm) {
      const h = Number(tm[1]), m = Number(tm[2]);
      if (h >= 0 && h <= 23 && m >= 0 && m <= 59) p.dueTime = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    } else {
      const shRe = /(?:^|\s)(?:(?:עד|בשעה|לשעה)\s+|ב-?)(אחת\s+עשרה|שתים\s+עשרה|שתיים\s+עשרה|אחת|שתיים|שלוש|ארבע|חמש|שש|שבע|שמונה|תשע|עשר)(?:\s+(וחצי|ורבע|ושלושת\s+רבעי))?(?:\s+(בערב|בלילה|אחה["״]צ|אחר הצהריים|בצהריים|בצהרים|בבוקר))?(?=\s|$|[,.:!?–\-])/;
      const shm = original.match(shRe);
      const hebPeriodHour = original.match(/(?:עד|ב-?|בשעה|לשעה)?\s*(\d{1,2})(?:\s+(וחצי|ורבע))?\s+(בערב|בלילה|אחה["״]צ|אחר הצהריים|בצהריים|בצהרים|בבוקר)(?=\s|$|[,.:!?–\-])/);
      if (hebPeriodHour) {
        const h = applyPeriodToHour(Number(hebPeriodHour[1]), hebPeriodHour[3]);
        const mins = hebPeriodHour[2] === 'וחצי' ? 30 : hebPeriodHour[2] === 'ורבע' ? 15 : 0;
        if (h >= 0 && h <= 23) p.dueTime = `${String(h).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
      } else if (shm) {
        let h = SPOKEN_HOURS[shm[1].replace(/\s+/g, ' ')];
        if (h !== undefined) {
          h = applyPeriodToHour(h, shm[3] || '');
          const frac = shm[2] || '';
          const mins = frac === 'וחצי' ? 30 : frac === 'ורבע' ? 15 : /שלושת/.test(frac) ? 45 : 0;
          p.dueTime = `${String(h).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
        }
      } else {
        const hourOnly = original.match(/(?:^|\s)(?:(?:עד|בשעה|לשעה)\s+|ב-?\s*)(\d{1,2})(?:\s+(וחצי|ורבע))?(?!\s*(?:לחודש|לינואר|לפברואר|למרץ|לאפריל|למאי|ליוני|ליולי|לאוגוסט|לספטמבר|לאוקטובר|לנובמבר|לדצמבר|שקל|שקלים|ש"ח|ש״ח|שח|₪|יורו|אירו|דולר|דולרים|פאונד|פאונדים|%|אחוז|קילו|ק"ג|גרם|ליטר|[./]\d))(?=\s|$|[,.:!?–\-])/);
        if (hourOnly) {
          const h = Number(hourOnly[1]), mins = hourOnly[2] === 'וחצי' ? 30 : hourOnly[2] === 'ורבע' ? 15 : 0;
          if (h >= 0 && h <= 23) p.dueTime = `${String(h).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
        } else if (/(?:^|[\s,.:!?–\-])בבוקר(?=\s|$|[\s,.:!?–\-])/.test(original)) p.dueTime = '09:00';
        else if (/(?:^|[\s,.:!?–\-])(?:בצהריים|בצהרים)(?=\s|$|[\s,.:!?–\-])/.test(original)) p.dueTime = '13:00';
        else if (/(?:^|[\s,.:!?–\-])(?:אחה["״]צ|אחר הצהריים)(?=\s|$|[\s,.:!?–\-])/.test(original)) p.dueTime = '16:30';
        else if (/(?:^|[\s,.:!?–\-])בערב(?=\s|$|[\s,.:!?–\-])/.test(original)) p.dueTime = '19:00';
        else if (/(?:^|[\s,.:!?–\-])בלילה(?=\s|$|[\s,.:!?–\-])/.test(original)) p.dueTime = '21:30';
      }
    }

    const relDaysMatch = numOrig.match(/(?:^|[\s,.:!?–\-])ב?עוד\s+(\d{1,2})\s+ימים(?=\s|$|[,.:!?–\-])/);
    const dayOfMonthMatch = numOrig.match(/(?:^|\s)(?:עד\s+ה-?|ב-?ה?|ל-?ה?)\s*(\d{1,2})\s+לחודש(?=\s|$|[,.:!?–\-])/);

    if (/(?:^|[\s,.:!?–\-])[למוש]?מחרתיים(?=\s|$|[,.:!?–\-"״׳])/.test(original) || /(?:^|[\s,.:!?–\-])ב?עוד\s+יומיים(?=\s|$|[,.:!?–\-])/.test(original)) {
      p.dueDate = todayISO(2);
      title = title.replace(/^(?:משימה\s+(?:של\s+)?)?[למוש]?מחרתיים[,.:;\-–]?\s+|\s+(?:עד\s+|של\s+)?[למוש]?מחרתיים[,.:;\-–]?$/g, '');
    } else if (/(?:^|[\s,.:!?–\-])[למוש]?מחר(?=\s|$|[,.:!?–\-"״׳])/.test(original)) {
      p.dueDate = todayISO(1);
      title = title.replace(/^(?:משימה\s+(?:של\s+)?)?[למוש]?מחר[,.:;\-–]?\s+|\s+(?:עד\s+|של\s+)?[למוש]?מחר[,.:;\-–]?$/g, '');
    } else if (/(?:^|[\s,.:!?–\-])[למוש]?היום(?=\s|$|[,.:!?–\-"״׳])/.test(original)) {
      p.dueDate = todayISO(0);
      title = title.replace(/^(?:משימה\s+(?:של\s+)?)?[למוש]?היום[,.:;\-–]?\s+|\s+(?:עד\s+|של\s+)?[למוש]?היום[,.:;\-–]?$/g, '');
    } else if (relDaysMatch) {
      const nDays = Number(relDaysMatch[1]);
      if (nDays >= 1 && nDays <= 90) p.dueDate = todayISO(nDays);
    } else if (/(?:^|[\s,.:!?–\-])(?:ב?עוד\s+שבוע|[לב]?שבוע\s+הבא)(?=\s|$|[,.:!?–\-])/.test(original)) {
      p.dueDate = todayISO(7);
    } else if (/(?:^|[\s,.:!?–\-])(?:ב?חודש\s+הבא|ב?עוד\s+חודש)(?=\s|$|[,.:!?–\-])/.test(original)) {
      const now = new Date(), targetM = now.getMonth() + 1, targetY = now.getFullYear() + Math.floor(targetM / 12), moIdx = targetM % 12;
      p.dueDate = `${targetY}-${String(moIdx + 1).padStart(2, '0')}-${String(Math.min(now.getDate(), new Date(targetY, moIdx + 1, 0).getDate())).padStart(2, '0')}`;
    } else if (/(?:^|[\s,.:!?–\-])(?:ב?מוצאי\s+שבת|ב?מוצ["״]?ש)(?=\s|$|[,.:!?–\-])/.test(original)) {
      p.dueDate = todayISO((6 - new Date().getDay() + 7) % 7);
      if (!p.dueTime) p.dueTime = '20:00';
    } else if (/(?:^|[\s,.:!?–\-])(?:ב?סוף\s+השבוע|ב?סופ["״]?ש|שישי\s+הקרוב)(?=\s|$|[,.:!?–\-])/.test(original)) {
      p.dueDate = todayISO((5 - new Date().getDay() + 7) % 7 || 7);
    } else if (dayOfMonthMatch) {
      const dNum = Number(dayOfMonthMatch[1]);
      if (dNum >= 1 && dNum <= 31) {
        const now = new Date(); let y = now.getFullYear(), mo = now.getMonth();
        if (dNum < now.getDate()) { mo += 1; if (mo > 11) { mo = 0; y += 1; } }
        p.dueDate = `${y}-${String(mo + 1).padStart(2, '0')}-${String(Math.min(dNum, new Date(y, mo + 1, 0).getDate())).padStart(2, '0')}`;
      }
    } else {
      const dm = original.match(/(?:^|\s)(?:[בלמ]?יום\s+|[בלמ])?(ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)(?:\s+(הבא|הקרוב))?(?=\s|$|[,.:!?–\-])/);
      const hasExplicitDayCue = dm && (/(?:יום\s+|[בלמ](?:ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת))/.test(dm[0]) || Boolean(dm[2]));
      if (dm && hasExplicitDayCue) {
        const map = { 'ראשון': 0, 'שני': 1, 'שלישי': 2, 'רביעי': 3, 'חמישי': 4, 'שישי': 5, 'שבת': 6 };
        const cur = new Date().getDay(), target = map[dm[1]];
        let diff = (target - cur + 7) % 7;
        if (diff === 0) diff = 7;
        if (dm[2] === 'הבא' && target > cur) diff += 7;
        p.dueDate = todayISO(diff);
      } else {
        const em = original.match(/(?:^|\s|עד\s+|ל-?|ב-?)(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?(?=\s|$|[,.:!?–\-])/);
        if (em) {
          const d = Number(em[1]), mo = Number(em[2]), now = new Date();
          let y = em[3] ? Number(em[3]) : now.getFullYear();
          if (y < 100) y += 2000;
          if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12) {
            if (!em[3] && (now - new Date(y, mo - 1, d)) > 30 * 86400000) y += 1;
            p.dueDate = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
          }
        }
      }
    }

    if (p.dueTime && !p.dueDate) {
      const now = new Date(), [hh, mm] = p.dueTime.split(':').map(Number);
      p.dueDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm) > now ? todayISO(0) : todayISO(1);
    }

    p.category = this.classifyCategory(original);
    p.cleanTitle = this.stripPetNameResidual(title).replace(/\s{2,}/g, ' ').trim();
    return p;
  }

  static parseCalendarSpeech(rawText = '', activeUser = 'ronen', fallbackDate = todayISO(0)) {
    const strippedLead = this.stripPetNameVocativeLead(rawText);
    const pet = this.normalizePetNames(strippedLead, activeUser);
    const original = pet.text.trim();
    const tp = this.parseQuickTaskInput(original, activeUser);

    let date = tp.dueDate || fallbackDate || todayISO(0);
    let endDate = date;
    let startTime = tp.dueTime || '';
    let endTime = '';
    let allDay = !startTime;

    const trHM = original.match(/(?:מ-?|משעה\s*)?(\d{1,2}):(\d{2})\s*(?:עד|[-–])\s*(\d{1,2}):(\d{2})/);
    if (trHM) {
      const sH = Number(trHM[1]), sM = Number(trHM[2]), eH = Number(trHM[3]), eM = Number(trHM[4]);
      if (sH <= 23 && sM <= 59 && eH <= 23 && eM <= 59) {
        startTime = `${String(sH).padStart(2, '0')}:${String(sM).padStart(2, '0')}`;
        endTime = `${String(eH).padStart(2, '0')}:${String(eM).padStart(2, '0')}`;
        allDay = false;
      }
    } else {
      const trH = original.match(/(?:^|\s)מ-?\s*(\d{1,2})\s+עד\s+(\d{1,2})(?:\s+(בערב|בלילה|בבוקר|בצהריים))?(?=\s|$|[,.:!?])/);
      if (trH) {
        let sH = Number(trH[1]), eH = Number(trH[2]);
        if (/(בערב|בלילה)/.test(trH[3] || '')) {
          if (sH >= 1 && sH <= 11) sH += 12;
          if (eH >= 1 && eH <= 11) eH += 12;
        }
        if (sH <= 23 && eH <= 23 && eH > sH) {
          startTime = `${String(sH).padStart(2, '0')}:00`;
          endTime = `${String(eH).padStart(2, '0')}:00`;
          allDay = false;
        }
      }
    }

    if (/(?:^|\s)כל\s+היום(?=\s|$|[,.:!?])/.test(original)) { allDay = true; startTime = ''; endTime = ''; }

    const drFull = original.match(/(?:מ-?\s*)?(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?\s*(?:עד|[-–])\s*(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?/);
    if (drFull) {
      const now = new Date();
      let y1 = drFull[3] ? Number(drFull[3]) : now.getFullYear(); if (y1 < 100) y1 += 2000;
      let y2 = drFull[6] ? Number(drFull[6]) : y1; if (y2 < 100) y2 += 2000;
      const d1 = `${y1}-${String(Number(drFull[2])).padStart(2, '0')}-${String(Number(drFull[1])).padStart(2, '0')}`;
      const d2 = `${y2}-${String(Number(drFull[5])).padStart(2, '0')}-${String(Number(drFull[4])).padStart(2, '0')}`;
      if (d2 >= d1) { date = d1; endDate = d2; }
    } else {
      const drShort = original.match(/(?:מ-?\s*)?(\d{1,2})\s*[-–]\s*(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?/);
      if (drShort) {
        const now = new Date();
        let y = drShort[4] ? Number(drShort[4]) : now.getFullYear(); if (y < 100) y += 2000;
        const mo = String(Number(drShort[3])).padStart(2, '0');
        const d1 = `${y}-${mo}-${String(Number(drShort[1])).padStart(2, '0')}`;
        const d2 = `${y}-${mo}-${String(Number(drShort[2])).padStart(2, '0')}`;
        if (d2 >= d1) { date = d1; endDate = d2; }
      }
    }

    let who = 'both';
    if (/(?:שנינו|ביחד|משותף|שלנו|@משותף)/.test(original)) who = 'both';
    else if (tp.assignee) who = tp.assignee;
    else if (/(?:^|\s)(?:עדי|לעדי|של\s+עדי|אצל\s+עדי)(?=\s|$|[,.:!?])/.test(original)) who = 'adi';
    else if (/(?:^|\s)(?:רונן|לרונן|של\s+רונן|אצל\s+רונן)(?=\s|$|[,.:!?])/.test(original)) who = 'ronen';
    else if (/(?:^|\s)(?:אני|לי|שלי|אצלי)(?=\s|$|[,.:!?])/.test(original)) who = activeUser === 'adi' ? 'adi' : 'ronen';

    const low = original.toLowerCase();
    let category = 'other';
    if (/(רופא|שיניים|תור|מרפאה|בדיקה|בדיקת|פיזיותרפיה|קופת חולים|מכבי|כללית)/.test(low)) category = 'doctor';
    else if (/(עבודה|משמרת|חוזר מאוחר|חוזרת מאוחר|מאוחר|פגישה בעבודה|כנס|רפאל)/.test(low)) category = 'work';
    else if (/(מסעדה|הופעה|סרט|בר|יקב|יציאה|דייט|חברים|מסיבה|סטנדאפ|יום הולדת|חתונה)/.test(low)) category = 'social';
    else if (/(הורים|אמא|אבא|משפחה|ארוחת שישי|סבתא|סבא|חג)/.test(low)) category = 'family';
    else if (/(פגישה|טסט|מוסך|סידור|טכנאי|משלוח|תספורת|ציפורניים|קוסמטיקאית)/.test(low)) category = 'errand';

    let title = original
      .replace(/^(?:תקבע|תקבעי|תוסיף\s+ללוח|הוסף\s+ללוח|אירוע\s+חדש|תכניס\s+ליומן|תרשום\s+ביומן|ביומן)\s*[:,.\-–]?\s*/i, '')
      .replace(/(?:מ-?|משעה\s*)?\d{1,2}:\d{2}\s*(?:עד|[-–])\s*\d{1,2}:\d{2}/g, ' ')
      .replace(/(?:^|\s)(?:(?:עד|ב-?|בשעה|לשעה|שעה)\s*)?\d{1,2}:\d{2}(?=\s|$|[,.:!?])/g, ' ')
      .replace(/(?:^|\s)מ-?\s*\d{1,2}\s+עד\s+\d{1,2}(?:\s+(?:בערב|בלילה|בבוקר|בצהריים))?(?=\s|$|[,.:!?])/g, ' ')
      .replace(/(?:^|\s)(?:[בלמ]?יום\s+|[בלמ])?(?:ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)(?:\s+(?:הבא|הקרוב))?(?=\s|$|[,.:!?–\-])/g, ' ')
      .replace(/(?:^|\s)(?:היום|מחר|מחרתיים|כל\s+היום|שבוע\s+הבא|בסופ["״]?ש|במוצ["״]?ש)(?=\s|$|[,.:!?–\-])/g, ' ')
      .replace(/(?:^|\s)(?:מ-?\s*)?\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?(?:\s*(?:עד|[-–])\s*\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?)?(?=\s|$|[,.:!?])/g, ' ')
      .replace(/(?:^|\s)(?:@עדי|@רונן|@משותף)(?=\s|$|[,.:!?])/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();

    title = this.stripPetNameResidual(title);
    if (!title || title.length < 2) title = original;
    const sMin = timeToMin(startTime);
    if (!allDay && sMin !== null && !endTime) endTime = minToTime(Math.min(23 * 60 + 59, sMin + 60));

    return { kind: 'calendar', title, who, date, endDate, allDay, startTime: allDay ? '' : startTime, endTime: allDay ? '' : endTime, category };
  }

  static tokenize(text = '') {
    const stop = new Set(['את', 'של', 'על', 'עם', 'או', 'גם', 'כי', 'אם', 'לא', 'כן', 'זה', 'לי', 'לנו', 'צריך', 'לקנות', 'לעשות', 'לבדוק', 'להזמין', 'להכין', 'רונן', 'עדי', 'משותף', 'עד', 'מחר', 'היום']);
    return String(text || '').toLowerCase().replace(/[^\u0590-\u05FFa-z0-9\s]/g, ' ').trim().split(/\s+/).map(w => w.replace(/^[הובלמכש]/, '')).filter(w => w.length >= 2 && !stop.has(w));
  }

  static findParentMatch(inputText = '', tasks = []) {
    const raw = String(inputText || '').trim();
    if (raw.length < 3 || !tasks.length) return null;
    const open = tasks.filter(t => !t.done), candidates = open.length ? open : tasks;
    const clean = raw.replace(/^(>|תת:|\+)\s*/, '').trim(), lower = clean.toLowerCase(), tokens = this.tokenize(clean);
    let best = null, bestScore = 0, reason = '';
    for (const t of candidates) {
      if (t.title.trim().toLowerCase() === lower) continue;
      let score = 0, r = '';
      const tText = `${t.title} ${t.notes || ''}`.toLowerCase(), tTokens = this.tokenize(tText);
      for (const tok of tokens) {
        if (tTokens.some(tt => tt === tok || (tt.length >= 3 && tok.length >= 3 && (tt.includes(tok) || tok.includes(tt))))) { score += 35; r = `קשר למילה "${tok}"`; }
      }
      for (const cl of SEMANTIC_RULES) {
        if (this.matchesRule(lower, cl) && this.matchesRule(tText, cl)) { score += 40; r = `נושא "${cl.name}"`; }
      }
      if (score > bestScore) { bestScore = score; best = t; reason = r; }
    }
    return best && bestScore >= 45 ? { parentTask: best, cleanSubtaskTitle: clean, reason } : null;
  }

  static stripShoppingLead(text = '') {
    let s = this.sanitizeText(text).trim();
    s = s.replace(/^(?:היי\s+|מאמי\s+שלי\s+|מאמי\s+|אהבה\s+שלי\s+|יפה\s+שלי\s+|אהובתי\s+|אהובי\s+|חיים\s+שלי\s+|נשמה\s+שלי\s+|אהובה\s+|אחי\s+|בבקשה\s+)+/i, '').trim();
    s = s.replace(/^(?:אנחנו\s+|אני\s+)?(?:צריכים|צריכות|צריך|צריכה|חסרים|חסרות|חסר|חסרה|נגמרו|נגמר|נגמרה|אזל|אזלו|אין\s+לנו|אין|תביא|תביאי|תביאו|להביא|לקנות|תקנה|תקני|קנה|קני|תוסיף|תוסיפי|להוסיף|תרשום|תרשמי|רשום|תשים|תשימי|שים|תכניס|תכניסי|להכניס|שכחנו)\s+/i, '').trim();
    s = s.replace(/^(?:לנו\s+|לי\s+|לקנות\s+|להביא\s+|את\s+|גם\s+|עוד\s+|קצת\s+)+/i, '').trim();
    s = s.replace(/\s+(?:מהסופר|בסופר|מהקצב|בקצביה|לקניות|לרשימת הקניות|לרשימה)$/i, '').trim();
    return s;
  }

  static splitByKnownCatalog(chunk = '', knownSet = new Set()) {
    const clean = String(chunk || '').trim();
    if (!clean || !knownSet || !knownSet.size) return [clean];
    const lowFull = clean.toLowerCase();
    if (knownSet.has(lowFull)) return [clean];
    if (lowFull.startsWith('ה') && knownSet.has(lowFull.slice(1))) return [clean.slice(1)];
    const words = clean.split(/\s+/);
    if (words.length < 2 || words.length > 10 || /^\d/.test(words[0])) return [clean];
    const matchKnown = (phrase) => {
      const low = phrase.toLowerCase();
      if (knownSet.has(low)) return phrase;
      if (low.startsWith('ה') && low.length >= 3 && knownSet.has(low.slice(1))) return phrase.slice(1);
      return null;
    };
    const out = []; let idx = 0;
    while (idx < words.length) {
      let found = null, foundLen = 0;
      for (let len = Math.min(3, words.length - idx); len >= 1; len--) {
        const hit = matchKnown(words.slice(idx, idx + len).join(' '));
        if (hit) { found = hit; foundLen = len; break; }
      }
      if (!found) return [clean];
      out.push(found); idx += foundLen;
    }
    return out.length >= 2 ? out : [clean];
  }

  static extractShoppingItems(rawText = '', knownSet = new Set()) {
    const cleaned = this.stripShoppingLead(rawText);
    if (!cleaned) return [];
    const ROOT_VAV_RE = /^(?:וניל|ורוד|ורודה|ורודים|ורדים|ורד|וודקה|וויסקי|ויסקי|ויניגרט|וופל|וופלים|וופלות|ויטמין|ויטמינים|וזלין|וילון|וילונות|ויקטורי|וולט|ווים)(?=\s|$|[,.:!?])/;
    const stage1 = cleaned.split(/[,،\n]+/).map(x => x.trim()).filter(Boolean);
    const stage2 = [];
    for (const seg of stage1) {
      const words = seg.split(/\s+/); let buf = [];
      for (let i = 0; i < words.length; i++) {
        const w = words[i];
        if (i > 0 && /^ו-?(?=[א-ת]|\d)/.test(w) && !ROOT_VAV_RE.test(w)) {
          if (buf.length) stage2.push(buf.join(' '));
          buf = [w.replace(/^ו-?/, '')];
        } else buf.push(w);
      }
      if (buf.length) stage2.push(buf.join(' '));
    }
    const PROTECT_PREV_RE = /^(?:תמי|שלב|סוג|מספר|מידה|גודל|חבילת|מארז|שישיית|אריזת|קופסת|זוג|שלושיית|רביעיית)$/;
    const MEASURE_UNIT_RE = /^(?:%|אחוז|אחוזים|קילו|ק"ג|ק״ג|קג|גרם|ג׳|ליטר|ל׳|מ"ל|מ״ל|מל|יחידות|יח׳|חתיכות)$/;
    const HEB_COUNT_RE = /^(?:אחד|אחת|שני|שתי|שניים|שתיים|שלוש|שלושה|ארבע|ארבעה|חמש|חמישה|שש|שישה|שבע|שבעה|שמונה|תשע|תשעה|עשר|עשרה)$/;
    const stage3 = [];
    for (const seg of stage2) {
      const words = seg.split(/\s+/).filter(Boolean); let buf = [];
      for (let i = 0; i < words.length; i++) {
        const w = words[i], prevW = i > 0 ? words[i - 1] : '', nextW = i + 1 < words.length ? words[i + 1] : '', next2W = i + 2 < words.length ? words[i + 2] : '';
        let shouldSplit = false;
        if (i > 0 && buf.length > 0) {
          if (/^\d+(?:[.,]\d+)?$/.test(w)) {
            if (nextW && !PROTECT_PREV_RE.test(prevW) && !/^(?:%|אחוז|אחוזים)$/.test(nextW)) {
              if (MEASURE_UNIT_RE.test(nextW)) { if (next2W && !MEASURE_UNIT_RE.test(next2W)) shouldSplit = true; }
              else shouldSplit = true;
            }
          } else if (HEB_COUNT_RE.test(w) && nextW && !PROTECT_PREV_RE.test(prevW) && !MEASURE_UNIT_RE.test(nextW)) shouldSplit = true;
        }
        if (shouldSplit) { stage3.push(buf.join(' ')); buf = [w]; } else buf.push(w);
      }
      if (buf.length) stage3.push(buf.join(' '));
    }
    const finalItems = [];
    for (const part of stage3) {
      const cleanedPart = part.trim().replace(/^(?:גם\s+|עוד\s+|את\s+|קצת\s+)/i, '').trim();
      if (!cleanedPart) continue;
      for (let item of this.splitByKnownCatalog(cleanedPart, knownSet)) {
        item = item.trim(); if (!item) continue;
        if (item.startsWith('ה') && item.length >= 3 && knownSet.has(item.slice(1).toLowerCase())) item = item.slice(1);
        finalItems.push(item);
      }
    }
    return finalItems;
  }

  static parseExpenseSpeech(rawText = '', activeUser = 'ronen', mode = 'home', defaultCurrency = 'ILS', fxCache = null) {
    const pet = this.normalizePetNames(rawText, activeUser);
    const originalRaw = pet.text.trim();
    const original = this.convertHebrewNumberWords(originalRaw, { allowBareOne: false, allowHalf: true });
    const me = activeUser === 'adi' ? 'adi' : 'ronen';
    const other = me === 'ronen' ? 'adi' : 'ronen';

    const CURR_WORD_PATTERN = '(?:₪|€|\\$|£|ש"ח|ש״ח|שח|שקלים|שקל|יורו|אירו|דולרים|דולר|ליש"ט|ליש״ט|לירות\\s+שטרלינג|פאונדים|פאונד|פרנקים|פרנק|פורינטים|פורינט|קורונות|קורונה|זלוטים|זלוטי|באטים|באט|בהט|ינים|ין|דירהמים|דירהם|לארים|לארי|לירות|לירה)';
    const safeOrig = original.replace(/(^|\s)-([\d₪€$£])/g, '$1NEG_$2');
    const expMoneyRe = new RegExp(`(?:(?:^|\\s|ב-?)([₪€$£])\\s*(\\d[\\d.,]*))|(?:(?:^|\\s|ב-?)(\\d[\\d.,]*)\\s*(${CURR_WORD_PATTERN})(?=\\s|$|[,.:!?]))`, 'i');
    const expMoneyMatch = safeOrig.match(expMoneyRe);
    const maskedForBare = safeOrig.replace(/תמי\s*4/gi, 'תמי_X').replace(/כביש\s*6/gi, 'כביש_X').replace(/10\s*ביס/gi, 'X_ביס');
    const bPrefixedMatch = !expMoneyMatch ? maskedForBare.match(/(?:^|\s)ב-?\s*(\d[\d.,]*)(?=\s|$|[,.:!?])/) : null;
    const bareNumMatch = (!expMoneyMatch && !bPrefixedMatch) ? maskedForBare.match(/(?:^|\s)(\d[\d.,]*)(?=\s|$|[,.:!?])/) : null;

    let amount = 0, currency = defaultCurrency || 'ILS', matchedChunk = '';
    const mapCurrencyWord = (symRaw) => {
      const sym = String(symRaw || '').trim().toLowerCase();
      if (sym === '€' || sym === 'יורו' || sym === 'אירו') return 'EUR';
      if (sym === '$' || sym === 'דולר' || sym === 'דולרים') return 'USD';
      if (sym === '£' || sym.includes('ליש') || sym.includes('פאונד') || sym.includes('שטרלינג')) return 'GBP';
      if (sym.includes('פרנק')) return 'CHF'; if (sym.includes('פורינט')) return 'HUF';
      if (sym.includes('קורונ')) return 'CZK'; if (sym.includes('זלוטי')) return 'PLN';
      if (sym.includes('באט') || sym === 'בהט') return 'THB'; if (sym === 'ין' || sym === 'ינים') return 'JPY';
      if (sym.includes('דירהם')) return 'AED'; if (sym.includes('לארי')) return 'GEL';
      if (sym === 'לירה' || sym === 'לירות') return 'TRY';
      return 'ILS';
    };

    if (expMoneyMatch) {
      matchedChunk = expMoneyMatch[0];
      amount = this.parseNumericToken(expMoneyMatch[2] || expMoneyMatch[3] || '');
      currency = mapCurrencyWord(expMoneyMatch[1] || expMoneyMatch[4] || '');
    } else if (bPrefixedMatch) { matchedChunk = bPrefixedMatch[0]; amount = this.parseNumericToken(bPrefixedMatch[1]); }
    else if (bareNumMatch) { matchedChunk = bareNumMatch[0]; amount = this.parseNumericToken(bareNumMatch[1]); }

    let convertedNote = '';
    if (mode === 'home' && amount > 0 && !['ILS', 'EUR', 'USD'].includes(currency)) {
      const rate = FxEngine.getRate(fxCache, currency).rate, origSym = getCurrSym(currency), origAmt = amount;
      amount = Math.round((amount * rate + Number.EPSILON) * 100) / 100;
      convertedNote = `${origSym}${origAmt} → ₪${amount}`;
      currency = 'ILS';
    }

    const isToJointPhrase = mode === 'home' && /(?:למשותף|לחשבון\s+ה?משותף|להעברה\s+למשותף|להעביר\s+למשותף)/.test(original);
    const isJointTransferVerb = /(?:העברתי|העבירה|העביר|הפקדתי|הפקידה|הפקיד|שלחתי|שלחה|הכנסתי|הכניסה)(?=\s|$|[,.:!?])/.test(original);
    const isJoint = !isToJointPhrase && /(?:מהמשותף|באשראי\s+ה?משותף|ב?כרטיס\s+ה?משותף|מהכרטיס\s+ה?משותף|במשותף|משותפת)/.test(original);
    const isPoolHint = /(?:מהקופה|מהמעטפה|בקופה|קופת\s+ה?מזומן)/.test(original);
    const isCashHint = /(?:במזומן|ממזומן|מזומן)/.test(original);
    const isObligationVerb = /(?:צריך|צריכה|חייב|חייבת|תחזיר|יחזיר|להחזיר|לשלם|להעביר)/.test(original);
    const isPastTransferVerb = /(?:החזרתי|החזירה|החזיר|העברתי|העבירה|העביר|העברה|נתתי|נתנה|קיבלתי|קיבלה)/.test(original);
    const isDirectPayToPartner = !isObligationVerb && /(?:שילמתי\s+לעדי|שילמתי\s+לרונן|עדי\s+שילמה\s+לי|רונן\s+שילם\s+לי)/.test(original);
    const isForSelf = /(?:אישי\s+שלי|רק\s+עליי?|בשבילי|עבורי|לעצמי)/.test(original);

    let isSettlement = false, paymentMethod = isJoint ? 'joint_card' : 'personal', paidBy = me, splitType = 'equal', defaultDebtTitle = '';

    if (isToJointPhrase) {
      paymentMethod = 'personal';
      if (/(?:^|\s)(?:[וש]?עדי\s+(?:קיבלה|העבירה|הפקידה|צריכה|חייבת|מחזיקה|לקחה|שמה)|אצל\s+עדי|לעדי|@עדי)/.test(original)) paidBy = 'adi';
      else if (/(?:^|\s)(?:[וש]?רונן\s+(?:קיבל|העביר|הפקיד|צריך|חייב|מחזיק|לקח|שם)|אצל\s+רונן|לרונן|@רונן)/.test(original)) paidBy = 'ronen';
      else paidBy = me;
      if (!isObligationVerb && isJointTransferVerb && !/(?:קיבלתי|קיבלה|קיבל|נכנס|התקבל)/.test(original)) {
        splitType = 'joint_transfer'; defaultDebtTitle = 'הועבר לחשבון המשותף';
      } else {
        splitType = 'to_joint'; defaultDebtTitle = 'התקבל להעברה למשותף';
      }
    } else if (!isJoint) {
      if ((!isObligationVerb && isPastTransferVerb && /(?:לעדי|לרונן|מעדי|מרונן|\s+לי(?:\s|$|[,.:!?]))/.test(original)) || isDirectPayToPartner) {
        isSettlement = true;
        if (/מעדי/.test(original) || /עדי\s+(?:החזירה|העבירה|שילמה|נתנה)/.test(original)) paidBy = 'adi';
        else if (/מרונן/.test(original) || /רונן\s+(?:החזיר|העביר|שילם|נתן)/.test(original)) paidBy = 'ronen';
        else if (/לעדי/.test(original)) paidBy = 'ronen';
        else if (/לרונן/.test(original)) paidBy = 'adi';
        else if (/(?:קיבלתי|קיבלה)/.test(original)) paidBy = other;
        else paidBy = me;
        splitType = 'settlement';
      } else if ((/לעדי/.test(original) && /(?:צריך|צריכה|חייב|חייבת|להחזיר|להעביר|לשלם)/.test(original)) || (/רונן\s+(?:צריך|חייב)/.test(original) && /(?:להחזיר|לשלם|להעביר|לי)/.test(original))) {
        paidBy = 'adi'; splitType = 'for_other'; defaultDebtTitle = 'החזר לעדי';
      } else if ((/לרונן/.test(original) && /(?:צריך|צריכה|חייב|חייבת|להחזיר|להעביר|לשלם)/.test(original)) || (/עדי\s+(?:צריכה|חייבת)/.test(original) && /לרונן/.test(original))) {
        paidBy = 'ronen'; splitType = 'for_other'; defaultDebtTitle = 'החזר לרונן';
      } else if ((/עדי\s+(?:צריכה|חייבת)/.test(original) && /(?:להחזיר|לשלם|להעביר|לי)/.test(original)) || /שעדי\s+תחזיר/.test(original)) {
        paidBy = 'ronen'; splitType = 'for_other'; defaultDebtTitle = 'החזר מעדי';
      } else if ((/רונן\s+(?:צריך|חייב)/.test(original) && /(?:להחזיר|לשלם|להעביר|לי)/.test(original)) || /שרונן\s+יחזיר/.test(original)) {
        paidBy = 'adi'; splitType = 'for_other'; defaultDebtTitle = 'החזר מרונן';
      } else if (/(?:להחזיר\s+לי|חייב(?:ת)?\s+לי)/.test(original)) {
        paidBy = me; splitType = 'for_other'; defaultDebtTitle = `החזר מ${USERS[other].name}`;
      } else if (/(?:אני\s+)?(?:צריך|צריכה|חייב|חייבת)\s+להחזיר/.test(original)) {
        paidBy = other; splitType = 'for_other'; defaultDebtTitle = `החזר ל${USERS[other].name}`;
      } else if (/(?:הכל\s+על\s+עדי|100%\s+על\s+עדי|בשביל\s+עדי|עבור\s+עדי)/.test(original)) { paidBy = 'ronen'; splitType = 'for_other'; }
      else if (/(?:הכל\s+על\s+רונן|100%\s+על\s+רונן|בשביל\s+רונן|עבור\s+רונן)/.test(original)) { paidBy = 'adi'; splitType = 'for_other'; }
      else if (isForSelf) {
        if (/(?:^|\s)(?:ש?עדי\s+(?:שילמה|קנתה|שמה|הוציאה|סגרה|פינקה|גיהצה|הזמינה)|(?:מהכרטיס|בכרטיס|על\s+הכרטיס)\s+של\s+עדי|@עדי)/.test(original)) paidBy = 'adi';
        else if (/(?:^|\s)(?:ש?רונן\s+(?:שילם|קנה|שם|הוציא|סגר|פינק|גיהץ|הזמין)|(?:מהכרטיס|בכרטיס|על\s+הכרטיס)\s+של\s+רונן|@רונן)/.test(original)) paidBy = 'ronen';
        else paidBy = me;
        splitType = mode === 'trip' ? 'for_self' : 'custom_self';
      } else {
        if (/(?:^|\s)([וש]?עדי\s+(?:שילמה|קנתה|הזמינה|שמה|הוציאה|סגרה|פינקה|גיהצה|הכניסה|שילמה\s+על|ב-?\s*\d|\d|[₪€$£])|(?:מהכרטיס|בכרטיס|על\s+הכרטיס)\s+של\s+עדי|@עדי)/.test(original)) paidBy = 'adi';
        else if (/(?:^|\s)([וש]?רונן\s+(?:שילם|קנה|הזמין|שם|הוציא|סגר|פינק|גיהץ|הכניס|שילם\s+על|ב-?\s*\d|\d|[₪€$£])|(?:מהכרטיס|בכרטיס|על\s+הכרטיס)\s+של\s+רונן|@רונן)/.test(original)) paidBy = 'ronen';
        else paidBy = me;
        splitType = 'equal';
      }
    }

    let title = (matchedChunk ? original.replace(matchedChunk, ' ') : original)
      .replace(/(?:^|\s)(?:לחשבון\s+ה?משותף|להעברה\s+למשותף|להעביר\s+למשותף|למשותף|באשראי\s+ה?משותף|ב?כרטיס\s+ה?משותף|מהכרטיס\s+ה?משותף|מהמשותף|במשותף|משותפת|מהקופה|מהמעטפה|בקופה|קופת\s+ה?מזומן|במזומן|ממזומן|מזומן)(?=\s|$|[,.:!?])/gi, ' ')
      .replace(/(?:^|\s)(?:אישי\s+שלי|רק\s+עליי?|בשבילי|עבורי|לעצמי|בביט|בפייבוקס|בהעברה\s+בנקאית)(?=\s|$|[,.:!?])/gi, ' ')
      .replace(/(?:^|\s)(?:אני|ואני|אנחנו|רונן|עדי|שעדי|שרונן|ועדי|ורונן|ושעדי|ושרונן|לעדי|לרונן|מעדי|מרונן|לי|לנו|לה|לו|@עדי|@רונן)(?=\s|$|[,.:!?])/gi, ' ')
      .replace(/(?:^|\s)(?:צריך|צריכה|חייב|חייבת|להחזיר|תחזיר|יחזיר|להעביר|לשלם|שילמתי|שילמה|שילם|שולם|עלה|עלתה|הוצאתי|הוציאה|הוציא|קניתי|קנתה|קנה|שמתי|שמה|שם|שמנו|סגרתי|סגרה|סגר|פינקתי|פינקה|פינק|גיהצתי|גיהצה|גיהץ|החזרתי|החזירה|החזיר|העברתי|העבירה|העביר|העברה|הפקדתי|הפקידה|הפקיד|נתתי|נתנה|קיבלתי|קיבלה|קיבל|נכנס|התקבל|כבר|מהכרטיס\s+של|בכרטיס\s+של|הכל\s+על|100%\s+על|בשביל|עבור)(?=\s|$|[,.:!?])/gi, ' ')
      .replace(/(?:^|\s)(?:על|ב-?|ל-?|וגם|ועוד|גם|עוד)(?=\s|$)/gi, ' ')
      .replace(/[.,:!?]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
    title = this.stripPetNameResidual(title);

    const catMap = mode === 'trip' ? TRIP_CATEGORIES : CATEGORIES;
    const category = (splitType === 'to_joint' || splitType === 'joint_transfer') ? 'bills'
      : (classifyMerchantCategory(title || originalRaw, mode) || (mode === 'home' ? (this.classifyCategory(originalRaw) || (isSettlement || defaultDebtTitle ? 'bills' : 'other')) : 'other'));
    if (!title || title.length < 2) title = defaultDebtTitle || (isSettlement ? 'העברת התחשבנות' : (catMap[category]?.label || 'הוצאה'));

    return {
      kind: 'expense', isSettlement, isPoolHint, isCashHint, convertedNote,
      explicitCurrency: Boolean(expMoneyMatch),
      rawCurrency: expMoneyMatch ? mapCurrencyWord(expMoneyMatch[1] || expMoneyMatch[4] || '') : (defaultCurrency || 'ILS'),
      amount, amountStr: amount > 0 ? String(amount) : '', currency, title, category, paidBy, paymentMethod, splitType
    };
  }

  static parseMultipleExpensesSpeech(rawText = '', activeUser = 'ronen', mode = 'home', defaultCurrency = 'ILS', fxCache = null) {
    const pet = this.normalizePetNames(rawText, activeUser);
    const originalRaw = pet.text.trim();
    if (!originalRaw) return [];
    const converted = this.convertHebrewNumberWords(originalRaw, { allowBareOne: false, allowHalf: true });
    const hasDigit = (s) => /\d/.test(s);
    const CURR_ANY_RE = /(?:₪|€|\$|£|ש"ח|ש״ח|שח|שקלים|שקל|יורו|אירו|דולרים|דולר|ליש"ט|ליש״ט|פאונדים|פאונד|פרנקים|פרנק|פורינטים|פורינט|קורונות|קורונה|זלוטים|זלוטי|באטים|באט|ינים|ין|דירהמים|דירהם|לארים|לארי|לירות|לירה)(?=\s|$|[,.:!?])/i;
    const looksLikeStandaloneExpense = (s) => {
      const c = String(s || '').trim();
      if (!hasDigit(c)) return false;
      if (CURR_ANY_RE.test(c) || /(?:^|\s)ב-?\s*\d/.test(c) || /\d(?:[.,]\d+)?[.,:!?]?$/.test(c)) return true;
      if (/^(?:אני\s+|עדי\s+|רונן\s+)?(?:שילמתי|שילמה|שילם|שמתי|שמה|שם|הוצאתי|הוציאה|הוציא|סגרתי|סגרה|סגר|העברתי|העבירה|החזרתי|החזירה)\s+\d/.test(c)) return true;
      return /^(?:עדי|רונן)\s+\d/.test(c);
    };

    let protectedStr = converted;
    while (/(\d),(\d)/.test(protectedStr)) protectedStr = protectedStr.replace(/(\d),(\d)/g, '$1__NUMCOMMA__$2');
    const commaParts = protectedStr.split(/[;\n]+|(?:\s*[,،]\s*)/).map(s => s.replace(/__NUMCOMMA__/g, ',').trim()).filter(Boolean);
    let clauses = (commaParts.length >= 2 && commaParts.filter(hasDigit).length >= 2) ? commaParts : [converted];

    const strongSplitRegexes = [
      /\s+(?=ו-?(?:גם\s+)?(?:ש?עדי|ש?רונן|אני)(?=\s|$))/g,
      /\s+(?=(?:עדי|רונן)\s+(?:שילמה|שילם|שמה|שם|הוציאה|הוציא|קנתה|קנה|סגרה|סגר|פינקה|פינק|גיהצה|גיהץ|\d|[₪€$£]))/g,
      /\s+(?=ו-?(?:גם\s+)?(?:שילמתי|שילמה|שילם|שמתי|שמה|שם|הוצאתי|הוציאה|הוציא|קניתי|קנתה|קנה|עלה|עלתה|העברתי|העבירה|החזרתי|החזירה)(?=\s|$))/g
    ];
    for (const rx of strongSplitRegexes) {
      const next = [];
      for (const cl of clauses) {
        const parts = cl.split(rx).map(x => x.trim()).filter(Boolean);
        if (parts.length >= 2 && parts.every(hasDigit)) next.push(...parts); else next.push(cl);
      }
      clauses = next;
    }
    const softSplitRegexes = [
      /\s+(?=ו-?(?:גם\s+)?(?:עוד\s+)?(?:\d|[₪€$£]))/g,
      /\s+(?=ו-?(?:גם\s+)?[א-ת]{2,}(?:\s+[א-ת]{2,})?\s+(?:ב-?\s*)?(?:\d|[₪€$£]))/g
    ];
    for (const rx of softSplitRegexes) {
      const next = [];
      for (const cl of clauses) {
        const parts = cl.split(rx).map(x => x.trim()).filter(Boolean);
        if (parts.length >= 2 && looksLikeStandaloneExpense(parts[0]) && parts.slice(1).every(p => {
          const cp = p.replace(/^ו-?(?:גם\s+|עוד\s+)?/, '').trim();
          return looksLikeStandaloneExpense(cp) || (/^\d/.test(cp) && !/(?:^|\s)ב-?\s*\d/.test(cp));
        })) next.push(...parts); else next.push(cl);
      }
      clauses = next;
    }

    const cleanClauseLead = (cl) => cl
      .replace(/^ו-?(?:גם\s+)?(?:עוד\s+)?(?=(?:ש?עדי|ש?רונן|אני|שילמתי|שילמה|שילם|שמתי|שמה|שם|הוצאתי|הוציאה|הוציא|קניתי|קנתה|קנה|עלה|עלתה|העברתי|העבירה|החזרתי|החזירה|\d|[₪€$£]))/, '')
      .replace(/^ו-?(?:גם\s+)?(?=[א-ת]{2,}\s+(?:ב-?\s*)?(?:\d|[₪€$£]))/, '').trim();

    let results = clauses.map(cleanClauseLead).filter(Boolean)
      .map((cl, idx) => ({ cl, idx, parsed: this.parseExpenseSpeech(cl, activeUser, mode, defaultCurrency, fxCache) }))
      .filter(x => x.parsed && x.parsed.amount > 0);
    if (!results.length) return [this.parseExpenseSpeech(originalRaw, activeUser, mode, defaultCurrency, fxCache)];

    if (results.length >= 2) {
      const uniqueExplicitCurrs = [...new Set(results.filter(x => x.parsed.explicitCurrency).map(x => x.parsed.rawCurrency))];
      let lastSeenExplicit = '';
      results = results.map(item => {
        if (item.parsed.explicitCurrency) { lastSeenExplicit = item.parsed.rawCurrency; return item; }
        const inherited = lastSeenExplicit || (uniqueExplicitCurrs.length === 1 ? uniqueExplicitCurrs[0] : '');
        return (inherited && inherited !== defaultCurrency) ? { ...item, parsed: this.parseExpenseSpeech(item.cl, activeUser, mode, inherited, fxCache) } : item;
      });
    }
    const out = results.map(x => x.parsed);
    if (out.length >= 2) {
      const genericTitles = new Set(['הוצאה', 'כללי', 'אחר', 'הוצאת טיול']);
      const named = out.find(r => r.title && !genericTitles.has(r.title));
      if (named) {
        for (const r of out) {
          if (!r.title || genericTitles.has(r.title)) { r.title = named.title; if (r.category === 'other' && named.category !== 'other') r.category = named.category; }
        }
      }
    }
    return out;
  }

  static classifyOmniInput(rawText = '', { activeUser = 'ronen', shopHistory = [], shopStatsMap = {}, forcedMode = 'auto', fxCache = null } = {}) {
    const original = this.sanitizeText(rawText).trim();
    if (!original) return null;
    const knownSet = new Set();
    SHOPPING_CATALOG.forEach(x => knownSet.add(x.toLowerCase()));
    SHOPPING_STAPLES.forEach(x => knownSet.add(x.toLowerCase()));
    (shopHistory || []).forEach(x => { if (x) knownSet.add(String(x).trim().toLowerCase()); });
    Object.values(shopStatsMap || {}).forEach(st => { if (st?.title) knownSet.add(st.title.trim().toLowerCase()); });

    const isGroceryTerm = (term) => {
      const low = String(term || '').trim().toLowerCase(); if (!low) return false;
      const base = stripLeadingShoppingQty(low);
      if (knownSet.has(low) || knownSet.has(base) || (low.startsWith('ה') && knownSet.has(low.slice(1))) || (base.startsWith('ה') && knownSet.has(base.slice(1)))) return true;
      const words = base.split(/\s+/);
      return words.length <= 3 && words.some(w => knownSet.has(w) || (w.startsWith('ה') && knownSet.has(w.slice(1))));
    };

    const numConverted = this.convertHebrewNumberWords(original, { allowBareOne: false, allowHalf: true });
    const expMoneyMatch = numConverted.match(/(?:([₪€$£])\s*(\d[\d.,]*))|(?:(\d[\d.,]*)\s*(₪|€|\$|£|ש"ח|ש״ח|שח|שקלים|שקל|יורו|אירו|דולרים|דולר|פאונדים|פאונד)(?=\s|$|[,.:!?]))/i);
    const expVerbRe = /(?:שילמתי|שילמה|שילם|שולם|עלה|עלתה|שמתי|שמה|שם|שמנו|הוצאתי|הוציאה|הוציא|סגרה|סגר|פינקה|פינק|גיהצה|גיהץ|העברתי|העבירה|החזרתי|החזירה|קיבלתי|קיבלה|להחזיר|חייב|חייבת|קניתי|קנתה|קנה|חיוב|הוצאה|למשותף|ב-?\s*\d)/i;
    const bareMoneyVerbMatch = !expMoneyMatch && expVerbRe.test(numConverted) ? numConverted.match(/(?:^|\s|ב-?)(\d[\d.,]*)(?=\s|$|[,.:!?])/) : null;
    const tp = this.parseQuickTaskInput(original, activeUser);
    const buildTaskResult = () => {
      const title = tp.cleanTitle || original;
      const cleanedTaskTitle = title.replace(/^(?:אני\s+(?:רוצה|צריך|צריכה)|אנחנו\s+(?:רוצים|צריכים|צריכות)|צריך|צריכים)\s+(?=(?:ל[א-ת]{2,}))/i, '').replace(/\s{2,}/g, ' ').trim();
      return { kind: 'task', title: cleanedTaskTitle || title || original, dueDate: tp.dueDate, dueTime: tp.dueTime, assignee: tp.assignee || 'both', category: tp.category || 'home', priority: tp.priority || 'medium', estimatedBudget: tp.estimatedBudget || 0 };
    };

    if (forcedMode === 'shopping') { const items = this.extractShoppingItems(original, knownSet); return { kind: 'shopping', items: items.length ? items : [original] }; }
    if (forcedMode === 'expense') return this.parseExpenseSpeech(original, activeUser, 'home', 'ILS', fxCache);
    if (forcedMode === 'calendar') return this.parseCalendarSpeech(original, activeUser);
    if (forcedMode === 'task') return buildTaskResult();

    if ((expMoneyMatch && (expVerbRe.test(numConverted) || !tp.dueDate)) || bareMoneyVerbMatch) {
      const er = this.parseExpenseSpeech(original, activeUser, 'home', 'ILS', fxCache);
      if (er.amount > 0 && !/(?:להזמין|לקבוע|לתקן|לנקות|להכין|לבשל|חתונה|רבנות)/.test(original)) return er;
    }
    const hasPastExpenseVerb = /(?:^|\s)(?:שילמתי|שילמה|שילם|שולם|עלה|עלתה|שמתי|שמה|שם|שמנו|הוצאתי|הוציאה|הוציא|סגרה|סגר|פינקה|פינק|גיהצה|גיהץ|החזרתי|החזירה|העברתי|העבירה|קיבלתי|קיבלה|קניתי|קנתה|קנה)(?=\s|$|[,.:!?])/.test(original);
    if (hasPastExpenseVerb && !tp.dueDate && !tp.dueTime) return this.parseExpenseSpeech(original, activeUser, 'home', 'ILS', fxCache);

    const hasTaskActionVerb = /(?:לנקות|לסדר|להכין|לבשל|לאפות|לשטוף|לתקן|לשלם|לבטל|להתקשר|לדבר|לקבוע|לשלוח|לבדוק|לסגור|להחזיר|כביסה|כלים|טסט|מוסך|רופא|חתונה|רבנות|טיסה|ביטוח)/.test(original);
    const hasShopLead = /^(?:היי\s+|מאמי\s+|אהבה\s+שלי\s+|יפה\s+שלי\s+)?(?:אנחנו\s+|אני\s+)?(?:צריכים|צריכות|צריך|צריכה|חסרים|חסרות|חסר|חסרה|נגמרו|נגמר|נגמרה|אזל|אין\s+לנו|אין|תביא|תביאי|להביא|לקנות|תקנה|תקני|תוסיף|תוסיפי|תרשום|שים|שכחנו)\s+/i.test(original) || /(?:מהסופר|בסופר|מהקצב|בקצביה|לקניות|לרשימת הקניות)/.test(original);
    if (!hasPastExpenseVerb && !hasTaskActionVerb && !tp.dueDate && !tp.dueTime) {
      const candItems = this.extractShoppingItems(original, knownSet);
      if ((candItems.length > 0 && candItems.every(isGroceryTerm)) || (hasShopLead && (candItems.some(isGroceryTerm) || candItems.every(it => it.split(/\s+/).length <= 3)))) {
        return { kind: 'shopping', items: candItems };
      }
    }
    return buildTaskResult();
  }

  static parseWhatsApp(rawText = '', tasks = []) {
    const lines = String(rawText || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const headerRe = /^(?:\[?\d{1,2}[./-]\d{1,2}[./-]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?\]?\s*[-–]?\s*)([^:]+):\s*(.+)$/;
    const out = [];
    for (const line of lines) {
      let sender = '', content = line;
      const m = line.match(headerRe);
      if (m) { sender = m[1].trim(); content = m[2].trim(); }
      content = content.replace(/^[-*•✅⭕📌\d.)\]]+\s*/, '').trim();
      if (content.length < 2) continue;
      const activeFromSender = sender.includes('עדי') ? 'adi' : 'ronen';
      const p = this.parseQuickTaskInput(content, activeFromSender);
      let assignee = p.assignee || 'both';
      if (!p.assignee) {
        if (/\b(עדי|לעדי)\b/.test(content) || sender.includes('עדי')) assignee = 'adi';
        else if (/\b(רונן|לרונן)\b/.test(content) || sender.includes('רונן')) assignee = 'ronen';
      }
      const isExp = p.estimatedBudget > 0 && /(שילמתי|עלה|שולם|העברתי|קניתי|חיוב|אשראי|להחזיר|חצי|למשותף)/i.test(content);
      const pm = isExp ? null : this.findParentMatch(p.cleanTitle || content, tasks);
      out.push({
        tempId: uid('wa'), title: p.cleanTitle || content, assignee, category: p.category || 'other',
        priority: p.priority || 'medium', dueDate: p.dueDate, dueTime: p.dueTime, amount: p.estimatedBudget,
        paidBy: sender.includes('עדי') ? 'adi' : 'ronen',
        targetType: isExp ? 'expense' : (pm ? 'subtask' : 'new_task'),
        parentTaskId: pm ? pm.parentTask.id : (tasks.find(t => !t.done)?.id || ''),
        matchReason: isExp ? 'זוהה תשלום' : (pm ? pm.reason : '')
      });
    }
    return out;
  }
}

export class GeminiAIEngine {
  static discoveredCache = null;
  static ZERO_QUOTA_TTL_MS = 6 * 3600 * 1000;

  static buildPetNamePromptRule(activeUser = 'ronen') {
    const other = activeUser === 'adi' ? 'ronen' : 'adi';
    const otherHeb = other === 'adi' ? 'עדי' : 'רונן';
    return `זיהוי כינויי חיבה (חובה לנקות את הכינויים מהכותרת):
- כינויים נייטרליים ("מאמי", "מאמי שלי", "אהבה שלי", "חיים שלי", "נשמה שלי") מתייחסים לשותף/ה השני/ה: ${other} (${otherHeb}).
- כינויים נשיים ("יפה שלי", "אהובתי", "נסיכה שלי", "מהממת שלי") מתייחסים תמיד ל-adi (עדי).
- כינויים גבריים ("אהובי", "חתיך שלי", "נסיך שלי") מתייחסים תמיד ל-ronen (רונן).
- דוגמה: "שמתי 50 ואהבה שלי 100" (כשרונן מדבר) -> 2 הוצאות נפרדות: 50 על ronen ו-100 על adi, בלי "אהבה שלי" בכותרת.`;
  }

  static keyFingerprint(apiKey = '') { const s = String(apiKey || '').trim(); return s.length >= 6 ? s.slice(-6) : s; }
  static loadZeroQuotaStore(apiKey = '') {
    try {
      const raw = JSON.parse(localStorage.getItem(KEYS.GEMINI_ZERO_QUOTA) || 'null');
      const fp = this.keyFingerprint(apiKey);
      if (!raw || typeof raw !== 'object' || (fp && raw.fp && raw.fp !== fp)) return {};
      const now = Date.now(), map = raw.models && typeof raw.models === 'object' ? raw.models : {}, clean = {};
      for (const [id, ts] of Object.entries(map)) if (typeof ts === 'number' && (now - ts) < this.ZERO_QUOTA_TTL_MS) clean[id] = ts;
      return clean;
    } catch { return {}; }
  }
  static saveZeroQuotaStore(modelsMap = {}, apiKey = '') { try { localStorage.setItem(KEYS.GEMINI_ZERO_QUOTA, JSON.stringify({ fp: this.keyFingerprint(apiKey), models: modelsMap })); } catch {} }
  static isZeroQuota(id = '', apiKey = '') { return Boolean(id && this.loadZeroQuotaStore(apiKey)[id]); }
  static markZeroQuota(id = '', apiKey = '') { if (!id) return; const store = this.loadZeroQuotaStore(apiKey); store[id] = Date.now(); this.saveZeroQuotaStore(store, apiKey); }
  static clearZeroQuota() { try { localStorage.removeItem(KEYS.GEMINI_ZERO_QUOTA); } catch {} }

  static extractJSON(text = '') {
    const s = String(text || '').trim();
    if (!s) throw new Error('תגובה ריקה מהמודל');
    try { return JSON.parse(s); } catch {}
    const m = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (m) { try { return JSON.parse(m[1].trim()); } catch {} }
    const fb = s.indexOf('{'), lb = s.lastIndexOf('}');
    if (fb !== -1 && lb > fb) return JSON.parse(s.slice(fb, lb + 1));
    throw new Error('לא ניתן לפענח JSON מהמודל');
  }

  static loadStoredModels() { try { const arr = JSON.parse(localStorage.getItem(KEYS.GEMINI_MODELS) || 'null'); if (Array.isArray(arr) && arr.length) return arr; } catch {} return []; }
  static saveStoredModels(models = []) { try { if (Array.isArray(models) && models.length) localStorage.setItem(KEYS.GEMINI_MODELS, JSON.stringify(models.slice(0, 18))); } catch {} }

  static scoreModelId(id = '', apiKey = '') {
    const low = id.toLowerCase(); let score = 0;
    if (/^gemma-/.test(low)) {
      score -= 350; const gm = low.match(/gemma-(\d+)/); if (gm) score += Number(gm[1]) * 15;
      if (low.includes('27b')) score += 20; else if (low.includes('12b')) score += 15;
    } else {
      if (low.includes('flash') && !low.includes('lite')) score += 600;
      else if (low.includes('flash-lite')) score += 585;
      else if (low.includes('pro')) score += 150; else score += 200;
      const vm = low.match(/gemini-(\d+)(?:\.(\d+))?/);
      if (vm) { const maj = Number(vm[1]) || 0, min = Number(vm[2]) || 0; score += maj * 40 + min * 4; if (maj === 2 && min === 0) score -= 250; }
      else if (low === 'gemini-flash-latest') score += 130; else if (low === 'gemini-flash-lite-latest') score += 125;
    }
    if (/(preview|exp|beta|alpha)/.test(low)) score -= 90;
    if (/-\d{2}-\d{2}$|-\d{3}$/.test(low)) score -= 45;
    if (this.isZeroQuota(id, apiKey)) score -= 600;
    return score;
  }

  static async fetchAvailableModels(apiKey, force = false) {
    const cleanKey = String(apiKey || '').trim(); if (!cleanKey) return [];
    if (!force && this.discoveredCache && this.discoveredCache.key === cleanKey && this.discoveredCache.models.length) return this.discoveredCache.models;
    const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 10000);
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(cleanKey)}&pageSize=100`, { method: 'GET', signal: ctrl.signal });
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          let detail = ''; try { detail = (await res.json())?.error?.message || ''; } catch {}
          const authErr = new Error(detail || `HTTP ${res.status}`); authErr.status = res.status; authErr.rawMessage = detail; throw authErr;
        }
        return [];
      }
      const data = await res.json();
      const rawModels = Array.isArray(data?.models) ? data.models : [];
      const badRe = /(embedding|imagen|veo|tts|audio|live|robotics|computer-use|deep-research|aqa|vision|learnlm|nano|gemini-1\.|gemini-2\.0-flash-001$|gemini-2\.0-flash$)/i;
      const filtered = [], seen = new Set();
      for (const m of rawModels) {
        const methods = Array.isArray(m?.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
        if (!methods.includes('generateContent')) continue;
        const id = String(m?.name || '').replace(/^models\//, '').trim();
        if (!id || !/^(?:gemini|gemma)-/i.test(id) || badRe.test(id) || seen.has(id)) continue;
        seen.add(id);
        const disp = String(m?.displayName || id).trim();
        filtered.push({ id, label: disp === id ? id : `${disp} (${id})`, score: this.scoreModelId(id, cleanKey) });
      }
      filtered.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
      const cleanList = filtered.slice(0, 18).map(({ id, label }) => ({ id, label }));
      if (cleanList.length) { this.discoveredCache = { key: cleanKey, models: cleanList }; this.saveStoredModels(cleanList); }
      return cleanList;
    } catch (err) {
      if (err && (err.status === 401 || err.status === 403)) throw err;
      return [];
    } finally { clearTimeout(timer); }

  }

  static extractSuggestedModelsFromError(errMsg = '', excludeSet = new Set()) {
    const out = [];
    for (const m of String(errMsg || '').matchAll(/models\/((?:gemini|gemma)-[a-z0-9._-]+)/gi)) {
      const id = m[1].replace(/[.,;)]+$/, '');
      if (id && !excludeSet.has(id) && !out.includes(id)) out.push(id);
    }
    return out;
  }

  static isAuthError(err) { return Boolean(err && (err.status === 401 || err.status === 403 || /api[_\s-]?key.*(invalid|not valid|missing|expired)/i.test(String(err.message || '')))); }
  static isRetryableOnNextModel(err) {
    if (!err || this.isAuthError(err)) return false;
    if (err.status === 404 || err.status === 429 || err.status === 503) return true;
    const msg = String(err.message || '').toLowerCase();
    if (err.status === 400 && /(json mode|responsemimetype|not enabled|not supported|invalid model)/i.test(msg)) return true;
    return /(no longer available|not found|not supported|deprecated|unknown model|invalid model|quota|rate limit|resource_exhausted|overloaded)/i.test(msg);
  }

  static async callOnce(apiKey, model, prompt, timeoutMs = 15000, useJsonMime = true) {
    const cleanModel = String(model || '').replace(/^models\//, '').trim();
    const effectiveJsonMime = useJsonMime && !/^gemma-/i.test(cleanModel);
    const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const genCfg = { temperature: 0.15 };
      if (effectiveJsonMime) genCfg.responseMimeType = 'application/json';
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctrl.signal,
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: genCfg })
      });
      if (!res.ok) {
        let detail = ''; try { detail = (await res.json())?.error?.message || ''; } catch {}
        if (res.status === 400 && effectiveJsonMime && /(json mode|responsemimetype|mime)/i.test(detail)) {
          clearTimeout(timer); return await this.callOnce(apiKey, cleanModel, prompt, timeoutMs, false);
        }
        const err = new Error(detail || `HTTP ${res.status}`); err.status = res.status; err.model = cleanModel; err.rawMessage = detail;
        if (res.status === 429 && /limit:\s*0\b/i.test(detail)) this.markZeroQuota(cleanModel, apiKey);
        throw err;
      }
      const data = await res.json();
      const txt = (data?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('\n').trim();
      if (!txt) throw new Error('המודל לא החזיר טקסט');
      return { parsed: this.extractJSON(txt), modelUsed: cleanModel };
    } finally { clearTimeout(timer); }
  }

  static humanError(err) {
    if (!err) return 'שגיאה לא ידועה';
    if (err.name === 'AbortError') return 'פג זמן ההמתנה ל-Gemini — נסה שוב';
    const msg = String(err.rawMessage || err.message || '');
    if (this.isAuthError(err)) return 'מפתח ה-API אינו תקין או ללא הרשאה';
    if (err.status === 429) {
      const mdl = err.model ? ` (${err.model})` : '';
      if (/limit:\s*0\b/i.test(msg)) return `למודל${mdl} יש מכסת Free Tier של 0 בחשבון זה — נדרש מפתח AI Studio (AIzaSy) או Groq`;
      return `חריגה ממכסת הבקשות (429)${mdl} — ${msg ? msg.slice(0, 120) : 'המתן כמה שניות'}`;
    }
    return msg || 'שגיאת תקשורת מול Gemini';
  }

  static async generateJSON(apiKey, model, prompt, timeoutMs = 15000) {
    const cleanKey = String(apiKey || '').trim(); if (!cleanKey) throw new Error('חסר מפתח Gemini API');
    const tried = new Set(), triedLog = [], queue = [];
    const enqueue = (id) => {
      const c = String(id || '').replace(/^models\//, '').trim();
      if (!c || c === 'auto' || tried.has(c) || queue.includes(c) || this.isZeroQuota(c, cleanKey)) return;
      const baseAlias = c.replace(/-\d{2}-\d{2}$|-\d{3}$/, '');
      if (baseAlias !== c && queue.includes(baseAlias)) return;
      queue.push(c);
    };
    if (model && model !== 'auto') enqueue(model);
    const stored = this.discoveredCache?.key === cleanKey ? this.discoveredCache.models : this.loadStoredModels();
    let didLiveDiscovery = false;
    if (stored.length) stored.forEach(m => enqueue(m.id));
    else { didLiveDiscovery = true; (await this.fetchAvailableModels(cleanKey, false)).forEach(m => enqueue(m.id)); }
    GEMINI_FALLBACK_CANDIDATES.forEach(enqueue);

    let lastErr = null, firstQuotaErr = null, attempts = 0;
    while (queue.length && attempts < 15) {
      const candidate = queue.shift(); if (tried.has(candidate)) continue;
      tried.add(candidate); attempts++;
      try { return await this.callOnce(cleanKey, candidate, prompt, timeoutMs); }
      catch (err) {
        lastErr = err; triedLog.push(`${candidate} (${err.status || 'ERR'})`);
        if (err.status === 429 && !firstQuotaErr) firstQuotaErr = err;
        if (!this.isRetryableOnNextModel(err)) { err.triedLog = triedLog; throw err; }
        for (const h of this.extractSuggestedModelsFromError(err.message, tried).reverse()) {
          if (!queue.includes(h) && !this.isZeroQuota(h, cleanKey)) queue.unshift(h);
        }
        if (!didLiveDiscovery) {
          didLiveDiscovery = true;
          const live = await this.fetchAvailableModels(cleanKey, true);
          for (let i = live.length - 1; i >= 0; i--) {
            const lid = live[i].id;
            if (!tried.has(lid) && !queue.includes(lid) && !this.isZeroQuota(lid, cleanKey)) queue.unshift(lid);
          }
        }
      }
    }
    const finalErr = firstQuotaErr || lastErr || new Error('לא נמצא מודל Gemini זמין לחשבון זה');
    finalErr.triedLog = triedLog;
    throw finalErr;
  }

  static async testConnection(apiKey, preferredModel = 'auto') {
    const cleanKey = String(apiKey || '').trim(), isVertexExpressKey = /^AQ\./.test(cleanKey);
    this.clearZeroQuota(); let liveModels = [];
    try {
      liveModels = await this.fetchAvailableModels(cleanKey, true);
      let target = preferredModel || 'auto';
      if (liveModels.length && (target === 'auto' || !liveModels.some(m => m.id === target))) target = liveModels[0].id;
      const res = await this.generateJSON(cleanKey, target, 'Return strict JSON: {"ok": true}', 12000);
      return { ok: Boolean(res?.parsed?.ok), modelUsed: res.modelUsed, models: liveModels, error: '', detail: '', triedLog: [], isVertexExpressKey };
    } catch (err) {
      return { ok: false, modelUsed: err?.model || preferredModel, models: liveModels, error: this.humanError(err), detail: String(err?.rawMessage || err?.message || '').slice(0, 360), triedLog: Array.isArray(err?.triedLog) ? err.triedLog : [], isVertexExpressKey };
    }
  }

  static buildContextLines(tasks = [], trips = []) {
    const now = new Date();
    return {
      today: todayISO(0), tomorrow: todayISO(1), dayOfWeek: `יום ${HEB_DOW_FULL[now.getDay()]}`,
      openTasks: tasks.filter(t => !t.done).slice(0, 25).map(t => ({ id: t.id, title: t.title, category: t.category, dueDate: t.dueDate || '' })),
      trips: trips.filter(tr => tr.status !== 'archived').slice(0, 8).map(tr => ({ id: tr.id, name: tr.name, status: tr.status, startDate: tr.startDate || '', endDate: tr.endDate || '' }))
    };
  }

  static async smartParseText(apiKey, model, rawText, { tasks = [], trips = [], activeUser = 'ronen' } = {}) {
    const ctx = this.buildContextLines(tasks, trips);
    const prompt = `אתה מנוע פיענוח חכם בעברית לאפליקציית ניהול זוגית ("רונן" = ronen, "עדי" = adi, משותף = both).
היום: ${ctx.today} (${ctx.dayOfWeek}), מחר: ${ctx.tomorrow}. המשתמש הפעיל: ${activeUser}.
${this.buildPetNamePromptRule(activeUser)}
טיולים: ${JSON.stringify(ctx.trips)}. משימות פתוחות: ${JSON.stringify(ctx.openTasks)}.
נתח את הטקסט הבא ופרק לפריטים (task/subtask/expense/shopping):
---
${String(rawText || '').trim()}
---
החזר JSON בלבד: {"items":[{"type":"task"|"subtask"|"expense"|"shopping","title":"","dueDate":"","dueTime":"","category":"home"|"shopping"|"wedding"|"trip"|"bills"|"other","assignee":"ronen"|"adi"|"both","priority":"low"|"medium"|"high"|"urgent","amount":0,"paidBy":"ronen"|"adi","parentTaskId":"","reason":"עד 4 מילים"}]}`;
    const { parsed } = await this.generateJSON(apiKey, model, prompt, 16000);
    const items = Array.isArray(parsed?.items) ? parsed.items : [];
    return items.filter(it => it && String(it.title || '').trim()).map(it => ({
      type: ['task', 'subtask', 'expense', 'shopping'].includes(it.type) ? it.type : 'task',
      title: NLPEngine.stripPetNameResidual(String(it.title || '').trim()) || String(it.title || '').trim(),
      dueDate: /^\d{4}-\d{2}-\d{2}$/.test(String(it.dueDate || '')) ? String(it.dueDate) : '',
      dueTime: /^\d{2}:\d{2}$/.test(String(it.dueTime || '')) ? String(it.dueTime) : '',
      category: CATEGORIES[it.category] ? it.category : 'other',
      assignee: USERS[it.assignee] ? it.assignee : 'both',
      priority: PRIORITIES[it.priority] ? it.priority : 'medium',
      amount: Math.max(0, Number(it.amount) || 0),
      paidBy: it.paidBy === 'adi' ? 'adi' : 'ronen',
      parentTaskId: String(it.parentTaskId || ''),
      reason: String(it.reason || 'Gemini AI').trim().slice(0, 32)
    }));
  }
}


export const AI_PROVIDERS = {
  groq: {
    id: 'groq', name: 'Groq', badge: '⚡ הכי מהיר (~0.4 שנ׳)',
    url: 'https://console.groq.com/keys', urlLabel: 'הפק מפתח חינם ב-Groq ↗', placeholder: 'gsk_...',
    endpoint: 'https://api.groq.com/openai/v1/chat/completions', modelsEndpoint: 'https://api.groq.com/openai/v1/models',
    fallbackModels: ['llama-3.3-70b-versatile', 'openai/gpt-oss-120b', 'meta-llama/llama-4-scout-17b-16e-instruct', 'qwen/qwen3-32b', 'llama-3.1-8b-instant']
  },
  gemini: {
    id: 'gemini', name: 'Gemini', badge: '✨ חזק בעברית',
    url: 'https://aistudio.google.com/apikey', urlLabel: 'הפק מפתח ב-AI Studio ↗', placeholder: 'AIzaSy...', fallbackModels: GEMINI_FALLBACK_CANDIDATES
  },
  openrouter: {
    id: 'openrouter', name: 'OpenRouter', badge: '🌐 גיבוי חינמי',
    url: 'https://openrouter.ai/keys', urlLabel: 'הפק מפתח חינם ב-OpenRouter ↗', placeholder: 'sk-or-v1-...',
    endpoint: 'https://openrouter.ai/api/v1/chat/completions', modelsEndpoint: 'https://openrouter.ai/api/v1/models',
    fallbackModels: ['openrouter/free', 'meta-llama/llama-3.3-70b-instruct:free', 'qwen/qwen3-next-80b-a3b-instruct:free', 'google/gemma-3-27b-it:free', 'mistralai/mistral-small-3.1-24b-instruct:free']
  }
};

export class FastAIEngine {
  static detectProviderFromKey(key = '') {
    const k = String(key || '').trim();
    if (!k) return null;
    if (/^gsk_/i.test(k)) return 'groq';
    if (/^sk-or-/i.test(k)) return 'openrouter';
    if (/^(?:AIza|AQ\.)/.test(k)) return 'gemini';
    return null;
  }
  static loadStoredModelsMap() { try { const obj = JSON.parse(localStorage.getItem(KEYS.AI_MODELS_BY_PROV) || 'null'); if (obj && typeof obj === 'object') return obj; } catch {} return {}; }
  static saveStoredModelsFor(provider, list = []) { if (!provider || !Array.isArray(list) || !list.length) return; const map = this.loadStoredModelsMap(); map[provider] = list.slice(0, 18); try { localStorage.setItem(KEYS.AI_MODELS_BY_PROV, JSON.stringify(map)); } catch {} }
  static getStoredModelsFor(provider) {
    if (provider === 'gemini') return GeminiAIEngine.loadStoredModels();
    const map = this.loadStoredModelsMap();
    if (Array.isArray(map[provider]) && map[provider].length) return map[provider];
    return (AI_PROVIDERS[provider]?.fallbackModels || []).map(id => ({ id, label: id }));
  }
  static async fetchModels(provider, apiKey, force = false) {
    const cleanKey = String(apiKey || '').trim(); if (!cleanKey) return [];
    if (provider === 'gemini') return await GeminiAIEngine.fetchAvailableModels(cleanKey, force);
    const cfg = AI_PROVIDERS[provider]; if (!cfg?.modelsEndpoint) return [];
    const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 9000);
    try {
      const res = await fetch(cfg.modelsEndpoint, { method: 'GET', headers: { Authorization: `Bearer ${cleanKey}` }, signal: ctrl.signal });
      if (!res.ok) { if (res.status === 401 || res.status === 403) { const err = new Error(`HTTP ${res.status}`); err.status = res.status; throw err; } return this.getStoredModelsFor(provider); }
      const data = await res.json(), raw = Array.isArray(data?.data) ? data.data : [];
      let list = [];
      if (provider === 'groq') {
        const skipRe = /(whisper|guard|tts|playai|orpheus|embed|safeguard|prompt-guard)/i, seen = new Set();
        const scoreGroq = (id) => { const l = id.toLowerCase(); let sc = 0; if (l === 'llama-3.3-70b-versatile') sc += 900; else if (l.includes('gpt-oss-120b')) sc += 880; else if (l.includes('llama-4')) sc += 850; else if (l.includes('qwen3-32b')) sc += 820; else if (l.includes('70b')) sc += 780; else if (l.includes('8b-instant')) sc += 700; if (l.includes('compound')) sc -= 100; return sc; };
        for (const m of raw) { const id = String(m?.id || '').trim(); if (!id || skipRe.test(id) || seen.has(id)) continue; seen.add(id); list.push({ id, label: id, score: scoreGroq(id) }); }
        list.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
        list = list.slice(0, 16).map(({ id, label }) => ({ id, label }));
      } else if (provider === 'openrouter') {
        const seen = new Set(['openrouter/free']);
        list = [{ id: 'openrouter/free', label: 'openrouter/free (ראוטר חינמי אוטומטי)' }];
        for (const m of raw) { const id = String(m?.id || '').trim(); if (!id || !id.endsWith(':free') || seen.has(id) || /(vision|vl-|audio|embed|whisper)/i.test(id)) continue; seen.add(id); list.push({ id, label: id }); if (list.length >= 16) break; }
      }
      if (list.length) this.saveStoredModelsFor(provider, list);
      return list.length ? list : this.getStoredModelsFor(provider);
    } catch (err) { if (err && (err.status === 401 || err.status === 403)) throw err; return this.getStoredModelsFor(provider); }
    finally { clearTimeout(timer); }

  }
  static async callOpenAICompatOnce(provider, apiKey, model, prompt, timeoutMs = 8000, useJsonFormat = true) {
    const cfg = AI_PROVIDERS[provider], ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const headers = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` };
      if (provider === 'openrouter') { headers['HTTP-Referer'] = window.location.origin || 'https://tabakman2-rgb.github.io'; headers['X-Title'] = 'Pulse Duo'; }
      const body = { model, temperature: 0.1, messages: [{ role: 'system', content: 'You are a fast, precise Hebrew JSON parser for a couple task, calendar & expense app. Always respond with valid JSON only, no markdown, no explanations.' }, { role: 'user', content: prompt }] };
      if (useJsonFormat && !/gemma/i.test(model)) body.response_format = { type: 'json_object' };
      const res = await fetch(cfg.endpoint, { method: 'POST', headers, signal: ctrl.signal, body: JSON.stringify(body) });
      if (!res.ok) {
        let detail = ''; try { const ej = await res.json(); detail = ej?.error?.message || ej?.message || ''; } catch {}
        if (res.status === 400 && useJsonFormat && /(response_format|json_object|json mode|not supported)/i.test(detail)) { clearTimeout(timer); return await this.callOpenAICompatOnce(provider, apiKey, model, prompt, timeoutMs, false); }
        const err = new Error(detail || `HTTP ${res.status}`); err.status = res.status; err.model = model; err.provider = provider; err.rawMessage = detail; throw err;
      }
      const data = await res.json();
      let txt = String(data?.choices?.[0]?.message?.content || '').trim().replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
      if (!txt) throw new Error('המודל לא החזיר טקסט');
      return { parsed: GeminiAIEngine.extractJSON(txt), modelUsed: model, providerUsed: provider };
    } finally { clearTimeout(timer); }
  }
  static async generateJSONWithProvider(provider, apiKey, preferredModel, prompt, timeoutMs = 12000) {
    const cleanKey = String(apiKey || '').trim(); if (!cleanKey) throw new Error('חסר מפתח API');
    if (provider === 'gemini') return { ...(await GeminiAIEngine.generateJSON(cleanKey, preferredModel, prompt, timeoutMs)), providerUsed: 'gemini' };
    const cfg = AI_PROVIDERS[provider]; if (!cfg) throw new Error('ספק AI לא מוכר');
    const tried = new Set(), triedLog = [], queue = [];
    const enqueue = (id) => { const c = String(id || '').trim(); if (c && c !== 'auto' && !tried.has(c) && !queue.includes(c)) queue.push(c); };
    if (preferredModel && preferredModel !== 'auto') enqueue(preferredModel);
    (cfg.fallbackModels || []).forEach(enqueue);
    this.getStoredModelsFor(provider).forEach(m => enqueue(m.id));
    let lastErr = null, attempts = 0;
    while (queue.length && attempts < 6) {
      const candidate = queue.shift(); if (tried.has(candidate)) continue;
      tried.add(candidate); attempts++;
      try { return await this.callOpenAICompatOnce(provider, cleanKey, candidate, prompt, timeoutMs, true); }
      catch (err) { lastErr = err; triedLog.push(`${candidate} (${err.status || 'ERR'})`); if (err.name === 'AbortError' || err.status === 401 || err.status === 403) { err.triedLog = triedLog; throw err; } }
    }
    const finalErr = lastErr || new Error(`לא נמצא מודל זמין ב-${cfg.name}`); finalErr.triedLog = triedLog; throw finalErr;
  }
  static async generateJSON(config, prompt, timeoutMs = 12000) {
    const primary = config.provider || 'groq', keys = config.keys || {};
    const order = [primary, ...['groq', 'gemini', 'openrouter'].filter(p => p !== primary)].filter(p => Boolean((keys[p] || '').trim()));
    if (!order.length) throw new Error('לא הוגדר מפתח AI');
    let lastErr = null;
    for (const prov of order) {
      try { return await this.generateJSONWithProvider(prov, keys[prov], prov === primary ? (config.model || 'auto') : 'auto', prompt, timeoutMs); }
      catch (err) { lastErr = err; if (err.name === 'AbortError' && order.length === 1) throw err; }
    }
    throw lastErr || new Error('שגיאת AI');
  }
  static async testConnection(provider, apiKey, preferredModel = 'auto') {
    const cleanKey = String(apiKey || '').trim();
    if (provider === 'gemini') return await GeminiAIEngine.testConnection(cleanKey, preferredModel);
    let liveModels = [];
    try {
      liveModels = await this.fetchModels(provider, cleanKey, true);
      const target = (preferredModel && preferredModel !== 'auto' && liveModels.some(m => m.id === preferredModel)) ? preferredModel : (AI_PROVIDERS[provider]?.fallbackModels?.[0] || liveModels[0]?.id || 'auto');
      const res = await this.generateJSONWithProvider(provider, cleanKey, target, 'Return strict JSON: {"ok": true}', 10000);
      return { ok: Boolean(res?.parsed?.ok), modelUsed: res.modelUsed, models: liveModels, error: '', detail: '', triedLog: [], isVertexExpressKey: false };
    } catch (err) {
      return { ok: false, modelUsed: err?.model || preferredModel, models: liveModels, error: this.humanError(err), detail: String(err?.rawMessage || err?.message || '').slice(0, 360), triedLog: Array.isArray(err?.triedLog) ? err.triedLog : [], isVertexExpressKey: false };
    }
  }
  static humanError(err) {
    if (!err) return 'שגיאה לא ידועה';
    if (err.name === 'AbortError') return 'פג זמן ההמתנה ל-AI — נסה שוב';
    if (err.status === 401 || err.status === 403) return 'מפתח ה-API שגוי או לא מורשה';
    if (err.status === 429) return 'חריגה ממכסת הבקשות (429) — נסה שוב בעוד כמה שניות';
    return GeminiAIEngine.humanError(err);
  }

  static async analyzeVoiceAction(config, rawText, tileMode, { activeUser = 'ronen', trips = [], activeTrip = null } = {}) {
    const now = new Date(), today = todayISO(0), tomorrow = todayISO(1), otherUser = activeUser === 'adi' ? 'ronen' : 'adi';
    const isTripTile = ['tile-trip-expense', 'tile-trip-pool', 'tile-trip-pcash', 'tile-trip-task'].includes(tileMode);
    const defCurr = isTripTile && activeTrip ? (tileMode === 'tile-trip-pool' ? (activeTrip.currency || 'EUR') : getTripDefaultCurrency(activeTrip)) : 'ILS';

    const prompt = `אתה מנוע החלטה מהיר ומדויק בעברית לאפליקציה זוגית של רונן (ronen) ועדי (adi).
היום: ${today} (יום ${HEB_DOW_FULL[now.getDay()]}), מחר: ${tomorrow}.
הדובר (activeUser): ${activeUser}. השותף/ה: ${otherUser}. האריח (tileMode): ${tileMode}.
${activeTrip ? `טיול פעיל: "${activeTrip.name}", מטבע: ${defCurr}, מזומן: ${activeTrip.cashMode}.` : ''}
${GeminiAIEngine.buildPetNamePromptRule(activeUser)}
המשפט: "${String(rawText || '').trim()}"
החזר JSON בלבד:
{"kind":"expense"|"task"|"shopping"|"calendar","expenses":[{"amount":0,"currency":"${defCurr}","title":"","paidBy":"ronen"|"adi","paymentMethod":"personal"|"joint_card"|"shared_pool"|"personal_cash","splitType":"equal"|"for_other"|"for_self"|"settlement"|"to_joint"|"joint_transfer","category":"shopping"|"home"|"bills"|"wedding"|"trip"|"other"|"food"|"coffee"|"transport"|"attractions"|"stay"}],"tasks":[{"title":"","dueDate":"","dueTime":"","assignee":"ronen"|"adi"|"both","category":"home"|"shopping"|"wedding"|"trip"|"bills"|"other","priority":"low"|"medium"|"high"|"urgent","estimatedBudget":0}],"calendarEvents":[{"title":"","date":"YYYY-MM-DD","endDate":"","allDay":false,"startTime":"","endTime":"","who":"ronen"|"adi"|"both","category":"doctor"|"work"|"social"|"family"|"errand"|"other","location":""}],"shoppingItems":[]}
כללים: (1) ריבוי הוצאות -> פצל למערך expenses. (2) "למשותף" ("עדי קיבלה 1000 למשותף") -> splitType="to_joint", paidBy="adi"; "העברתי 1000 למשותף" -> splitType="joint_transfer". "מהמשותף"/"באשראי משותף" -> paymentMethod="joint_card". (3) tileMode=tile-cal -> kind="calendar".`;

    const { parsed, modelUsed, providerUsed } = await this.generateJSON(config, prompt, 4500);
    if (!parsed || typeof parsed !== 'object') return null;
    const kind = ['expense', 'task', 'shopping', 'calendar'].includes(parsed.kind) ? parsed.kind : null;
    if (!kind) return null;

    const validExpCats = isTripTile ? TRIP_CATEGORIES : CATEGORIES;
    const normOneExp = (rawE = {}) => {
      const rawAmt = Number(rawE.amount), amount = Number.isFinite(rawAmt) && rawAmt > 0 ? Math.round((rawAmt + Number.EPSILON) * 100) / 100 : 0;
      const curr = TRIP_CURRENCIES[String(rawE.currency || '').toUpperCase()] ? String(rawE.currency).toUpperCase() : defCurr;
      const paidBy = rawE.paidBy === 'adi' ? 'adi' : rawE.paidBy === 'ronen' ? 'ronen' : activeUser;
      const pmRaw = String(rawE.paymentMethod || 'personal');
      const paymentMethod = ['personal', 'joint_card', 'shared_pool', 'personal_cash'].includes(pmRaw) ? pmRaw : 'personal';
      const spRaw = String(rawE.splitType || 'equal');
      const splitType = ['equal', 'for_other', 'for_self', 'settlement', 'to_joint', 'joint_transfer'].includes(spRaw) ? spRaw : 'equal';
      const expCat = validExpCats[rawE.category] ? rawE.category : (classifyMerchantCategory(rawE.title || rawText, isTripTile ? 'trip' : 'home') || 'other');
      const cleanT = NLPEngine.stripPetNameResidual(String(rawE.title || '').trim());
      return {
        amount, currency: curr,
        title: cleanT || (splitType === 'settlement' ? 'העברת התחשבנות' : splitType === 'to_joint' ? 'התקבל להעברה למשותף' : splitType === 'joint_transfer' ? 'הועבר לחשבון המשותף' : (validExpCats[expCat]?.label || 'הוצאה')),
        paidBy, paymentMethod: (splitType === 'to_joint' || splitType === 'joint_transfer') ? 'personal' : paymentMethod,
        splitType, isSettlement: splitType === 'settlement', isPoolHint: paymentMethod === 'shared_pool', isCashHint: paymentMethod === 'personal_cash', category: expCat
      };
    };

    const rawExpList = Array.isArray(parsed.expenses) && parsed.expenses.length ? parsed.expenses : (parsed.expense ? [parsed.expense] : []);
    const expenses = rawExpList.map(normOneExp).filter(e => e.amount > 0);
    const normOneTask = (rawT = {}) => ({
      title: NLPEngine.stripPetNameResidual(String(rawT.title || '').trim()) || String(rawT.title || '').trim(),
      dueDate: /^\d{4}-\d{2}-\d{2}$/.test(String(rawT.dueDate || '')) ? String(rawT.dueDate) : '',
      dueTime: /^\d{2}:\d{2}$/.test(String(rawT.dueTime || '')) ? String(rawT.dueTime) : '',
      assignee: USERS[rawT.assignee] ? rawT.assignee : 'both',
      category: isTripTile ? 'trip' : (CATEGORIES[rawT.category] ? rawT.category : 'home'),
      priority: PRIORITIES[rawT.priority] ? rawT.priority : 'medium',
      estimatedBudget: Math.max(0, Math.round(Number(rawT.estimatedBudget) || 0))
    });
    const rawTaskList = Array.isArray(parsed.tasks) && parsed.tasks.length ? parsed.tasks : (parsed.task ? [parsed.task] : []);
    const tasks = rawTaskList.map(normOneTask).filter(t => t.title);
    const rawCalList = Array.isArray(parsed.calendarEvents) && parsed.calendarEvents.length ? parsed.calendarEvents : (parsed.calendarEvent ? [parsed.calendarEvent] : []);
    const calendarEvents = rawCalList.map(rawC => normCalendarEvent({
      title: NLPEngine.stripPetNameResidual(String(rawC?.title || '').trim()) || String(rawC?.title || '').trim(),
      date: rawC?.date, endDate: rawC?.endDate, allDay: rawC?.allDay, startTime: rawC?.startTime, endTime: rawC?.endTime,
      who: rawC?.who, category: rawC?.category, location: rawC?.location
    }, activeUser)).filter(c => c.title);
    const shoppingItems = Array.isArray(parsed.shoppingItems) ? parsed.shoppingItems.map(x => String(x || '').trim()).filter(Boolean) : [];
    return { kind, modelUsed, providerUsed, expenses, expense: expenses[0] || normOneExp({}), tasks, task: tasks[0] || normOneTask({ title: rawText }), calendarEvents, shoppingItems };
  }

  static async smartParseText(config, rawText, ctxArgs = {}) {
    if (config.provider === 'gemini' && !(config.keys?.groq || config.keys?.openrouter)) return await GeminiAIEngine.smartParseText(config.keys.gemini, config.model, rawText, ctxArgs);
    const ctx = GeminiAIEngine.buildContextLines(ctxArgs.tasks || [], ctxArgs.trips || []);
    const prompt = `מנוע פיענוח עברי לרונן (ronen) ועדי (adi). היום: ${ctx.today} (${ctx.dayOfWeek}), מחר: ${ctx.tomorrow}. דובר: ${ctxArgs.activeUser || 'ronen'}.
${GeminiAIEngine.buildPetNamePromptRule(ctxArgs.activeUser || 'ronen')}
טיולים: ${JSON.stringify(ctx.trips)}. משימות: ${JSON.stringify(ctx.openTasks)}.
טקסט: ${String(rawText || '').trim()}
החזר JSON: {"items":[{"type":"task"|"subtask"|"expense"|"shopping","title":"","dueDate":"","dueTime":"","category":"home"|"shopping"|"wedding"|"trip"|"bills"|"other","assignee":"ronen"|"adi"|"both","priority":"low"|"medium"|"high"|"urgent","amount":0,"paidBy":"ronen"|"adi","parentTaskId":"","reason":"עד 4 מילים"}]}`;
    const { parsed } = await this.generateJSON(config, prompt, 15000);
    return (Array.isArray(parsed?.items) ? parsed.items : []).filter(it => it && String(it.title || '').trim()).map(it => ({
      type: ['task', 'subtask', 'expense', 'shopping'].includes(it.type) ? it.type : 'task',
      title: NLPEngine.stripPetNameResidual(String(it.title || '').trim()) || String(it.title || '').trim(),
      dueDate: /^\d{4}-\d{2}-\d{2}$/.test(String(it.dueDate || '')) ? String(it.dueDate) : '',
      dueTime: /^\d{2}:\d{2}$/.test(String(it.dueTime || '')) ? String(it.dueTime) : '',
      category: CATEGORIES[it.category] ? it.category : 'other',
      assignee: USERS[it.assignee] ? it.assignee : 'both',
      priority: PRIORITIES[it.priority] ? it.priority : 'medium',
      amount: Math.max(0, Number(it.amount) || 0),
      paidBy: it.paidBy === 'adi' ? 'adi' : 'ronen',
      parentTaskId: String(it.parentTaskId || ''),
      reason: String(it.reason || 'AI').trim().slice(0, 32)
    }));
  }

  static async refineSingleTask(config, rawText, currentTask, ctxArgs = {}) {
    const ctx = GeminiAIEngine.buildContextLines(ctxArgs.tasks || [], ctxArgs.trips || []);
    const prompt = `טיוב שקט למשימה (רונן=ronen, עדי=adi). היום: ${ctx.today}. ${GeminiAIEngine.buildPetNamePromptRule(ctxArgs.activeUser || 'ronen')}
מקורי: "${String(rawText || '').trim()}". נוכחי: ${JSON.stringify({ title: currentTask.title, dueDate: currentTask.dueDate, dueTime: currentTask.dueTime, category: currentTask.category, assignee: currentTask.assignee, priority: currentTask.priority })}. ידני: ${JSON.stringify(ctxArgs.touched || {})}.
אם מדויק החזר {"improved":false}, אחרת {"improved":true,"title":"","dueDate":"","dueTime":"","category":"","assignee":"","priority":"","estimatedBudget":0,"summary":""}`;
    const { parsed } = await this.generateJSON(config, prompt, 10000);
    if (!parsed || !parsed.improved) return null;
    if (parsed.title) parsed.title = NLPEngine.stripPetNameResidual(parsed.title) || parsed.title;
    return parsed;
  }

  static async generateWeeklyBrief(config, args = {}) {
    const ctx = GeminiAIEngine.buildContextLines(args.tasks || [], args.trips || []);
    const fin = FinanceEngine.computeSummary(args.expenses || []);
    const openTasks = (args.tasks || []).filter(t => !t.done).slice(0, 40).map(t => ({ title: t.title, category: t.category, assignee: t.assignee, priority: t.priority, dueDate: t.dueDate || '', dueTime: t.dueTime || '', bucket: AlertEngine.classifyTask(t) }));
    const upcomingEvents = (args.events || []).filter(e => e.endDate >= ctx.today && e.date <= addDaysISO(ctx.today, 7)).slice(0, 15).map(e => ({ title: e.title, date: e.date, startTime: e.startTime, who: e.who }));
    const activeTrip = (args.trips || []).find(tr => tr.status === 'active') || null;
    let tripBrief = null;
    if (activeTrip) {
      const ts = TravelFinanceEngine.computeTripSummary(activeTrip, args.tripExpenses || [], args.fxCache);
      tripBrief = { name: activeTrip.name, totalILS: Math.round(ts.totalCostAgorot / 100), budgetILS: activeTrip.budgetILS || 0, balanceText: ts.direction.fullText };
    }
    const payload = { today: ctx.today, dayOfWeek: ctx.dayOfWeek, activeUser: args.activeUser || 'ronen', openTasksCount: openTasks.length, openTasks, upcomingEvents, shoppingOpenCount: (args.shopping || []).filter(s => !s.checked).length, homeFinance: { balanceText: fin.direction.fullText, thisMonthILS: Math.round(fin.thisMonthTotalAgorot / 100), owedToJointILS: Math.round(fin.owedToJointTotalAgorot / 100) }, activeTrip: tripBrief };
    const prompt = `עוזר זוגי תכליתי לרונן ועדי. מצב: ${JSON.stringify(payload)}. החזר JSON: {"headline":"עד 12 מילים","topPriorities":[{"title":"","why":"","urgency":"high"|"medium"}],"bottlenecks":[""],"financeInsight":"","coupleTip":""}`;
    const { parsed, modelUsed, providerUsed } = await this.generateJSON(config, prompt, 20000);
    return { generatedAt: new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }), modelUsed: `${AI_PROVIDERS[providerUsed]?.name || providerUsed} • ${modelUsed}`, headline: String(parsed?.headline || 'סיכום שבועי מוכן').trim(), topPriorities: Array.isArray(parsed?.topPriorities) ? parsed.topPriorities.slice(0, 4) : [], bottlenecks: Array.isArray(parsed?.bottlenecks) ? parsed.bottlenecks.slice(0, 4) : [], financeInsight: String(parsed?.financeInsight || '').trim(), coupleTip: String(parsed?.coupleTip || '').trim() };
  }
}
