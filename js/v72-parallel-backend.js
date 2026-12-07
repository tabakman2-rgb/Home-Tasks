// Pulse Duo v7.5.1
import {
KEYS, USERS, CATEGORIES, PRIORITIES, TRIP_CURRENCIES, TRIP_CATEGORIES,
HEB_DOW_FULL, todayISO, addDaysISO, getTripDefaultCurrency,
classifyMerchantCategory, esc
} from './constants.js';
import { CloudSyncEngine } from './engines.js';
import { NLPEngine, GeminiAIEngine, FastAIEngine, AI_PROVIDERS } from './nlp-ai.js';
import {
encodeWorkScheduleForWire,
encodeSharedScheduleForWire,
safeNormCalendarEvent,
safeNormTask
} from './v65-hardening.js?v=7.5.1';
export const V72_VERSION = '7.5.1';
const TELEMETRY_LS_KEY = 'ra_v72_ai_telemetry';
const CB_LS_KEY = 'ra_v72_circuit_breakers';
const EDGE_URL_LS_KEY = 'ra_v72_edge_url';
const EDGE_TOKEN_LS_KEY = 'ra_v72_edge_token';
const SNAPSHOT_TS_KEY = 'ra_v65_last_snapshot_day';
const ARCHIVE_TS_KEY = 'ra_v72_last_archive_day';
const SEED_IDS = new Set(['welcome_rabbi', 'welcome_tami4']);
const DEFERRED_COMMIT_MS = 1100;
const CB_FAILURE_THRESHOLD = 2;
const CB_COOLDOWN_MS = 3 * 60 * 1000;
const ARCHIVE_TASK_DAYS = 30;
const LAZY_AUDIT_COOLDOWN_MS = 20000;
const DEFAULT_PRIORITY = PRIORITIES?.medium ? 'medium' : (PRIORITIES?.normal ? 'normal' : 'medium');
const STATIC_SYS_VOICE = [
'You are a deterministic, ultra-fast Hebrew parser for Pulse Duo (couple: ronen = רונן, adi = עדי, both = משותף).',
'Return STRICT valid JSON only. Zero markdown, zero prose, zero reasoning.',
'Pet-name normalization rules (ALWAYS strip pet names from clean title):',
'- Feminine ("יפה שלי","אהובתי","נסיכה שלי","מהממת שלי") -> adi.',
'- Masculine ("אהובי","חתיך שלי","נסיך שלי") -> ronen.',
'- Neutral ("מאמי","מאמי שלי","אהבה שלי","חיים שלי","נשמה שלי") -> otherUser provided in user context.',
'Domain rules:',
'1) Multiple expenses in one sentence -> split into expenses[] array.',
'2) "למשותף" ("קיבלה 1000 למשותף") -> splitType:"to_joint"; "העברתי 1000 למשותף" -> splitType:"joint_transfer".',
'3) "מהמשותף" / "באשראי משותף" -> paymentMethod:"joint_card".',
'4) tileMode="tile-cal" -> kind:"calendar".',
'5) Strip time words like "בערב","הערב","בבוקר" from task titles once dueTime is extracted.',
'6) Output schema: {"kind":"expense"|"task"|"shopping"|"calendar","expenses":[{"amount":0,"currency":"ILS","title":"","paidBy":"ronen"|"adi","paymentMethod":"personal"|"joint_card"|"shared_pool"|"personal_cash","splitType":"equal"|"for_other"|"for_self"|"settlement"|"to_joint"|"joint_transfer","category":"shopping"|"home"|"bills"|"wedding"|"trip"|"other"|"food"|"coffee"|"transport"|"attractions"|"stay"}],"tasks":[{"title":"","dueDate":"YYYY-MM-DD","dueTime":"HH:MM","assignee":"ronen"|"adi"|"both","category":"home"|"shopping"|"wedding"|"trip"|"bills"|"other","priority":"low"|"medium"|"high"|"urgent","estimatedBudget":0}],"calendarEvents":[{"title":"","date":"YYYY-MM-DD","endDate":"YYYY-MM-DD","allDay":false,"startTime":"HH:MM","endTime":"HH:MM","who":"ronen"|"adi"|"both","category":"doctor"|"work"|"social"|"family"|"errand"|"other","location":""}],"shoppingItems":[]}'
].join('\n');
const STATIC_SYS_REFINE = [
'You are a silent Hebrew task refiner & splitter for Pulse Duo (ronen = רונן, adi = עדי, both = משותף).',
'Return STRICT valid JSON only. Zero markdown, zero prose.',
'Rules:',
'1) Respect manually touched fields in "touched" — never override them.',
'2) Strip pet names ("מאמי","אהבה שלי","יפה שלי","אהובי") and redundant time words ("בערב","הערב","מחר") from titles.',
'3) Keep Hebrew compound nouns together ("חומרי יצירה","ביטוח רכב","ניקוי הספה" = 1 item).',
'4) If the input clearly contains 2+ independent tasks (even without commas), return {"improved":true,"split":true,"tasks":[{...}]} where shared dueDate/dueTime is inherited.',
'5) If the current parsed task is already accurate and single, return {"improved":false}.',
'6) Single improved schema: {"improved":true,"split":false,"title":"","dueDate":"","dueTime":"","category":"home"|"shopping"|"wedding"|"trip"|"bills"|"other","assignee":"ronen"|"adi"|"both","priority":"low"|"medium"|"high"|"urgent","estimatedBudget":0,"summary":"עד 4 מילים"}'
].join('\n');
const STATIC_SYS_SMART_PARSE = [
'You are a Hebrew multi-item extractor (WhatsApp/notes) for Pulse Duo (ronen = רונן, adi = עדי, both = משותף).',
'Return STRICT valid JSON only. Zero markdown, zero prose.',
'Extract tasks, subtasks (matched to openTasks parentTaskId when clearly related), expenses, or shopping items.',
'Strip pet names from titles. Output schema:',
'{"items":[{"type":"task"|"subtask"|"expense"|"shopping","title":"","dueDate":"","dueTime":"","category":"home"|"shopping"|"wedding"|"trip"|"bills"|"other","assignee":"ronen"|"adi"|"both","priority":"low"|"medium"|"high"|"urgent","amount":0,"paidBy":"ronen"|"adi","parentTaskId":"","reason":"עד 4 מילים"}]}'
].join('\n');
const STATIC_SYS_BRIEF = [
'You are a concise, practical Hebrew couple assistant for Ronen & Adi (Pulse Duo).',
'Return STRICT valid JSON only: {"headline":"עד 12 מילים","topPriorities":[{"title":"","why":"","urgency":"high"|"medium"}],"bottlenecks":[""],"financeInsight":"","coupleTip":""}'
].join('\n');
const STATIC_SYS_GENERIC_JSON = 'You are a deterministic, ultra-fast Hebrew JSON parser for Pulse Duo (Ronen & Adi). Respond with STRICT valid JSON only, zero markdown, zero reasoning.';
export function getAllSavedAIKeys(app) {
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
export function hasOnlySeedTasksLocal(tasksMap = {}) {
const entries = Object.entries(tasksMap || {}).filter(([, v]) => Boolean(v));
if (!entries.length) return true;
return entries.every(([k, t]) => {
const tid = String(t?.id || k || '');
return SEED_IDS.has(tid) || /^seed_/i.test(tid);
});
}
async function fetchWithTimeout(url, options = {}, ms = 9000, externalSignal = null) {
const ctrl = new AbortController();
let timedOut = false;
const timer = setTimeout(() => {
timedOut = true;
ctrl.abort();
}, ms);
let onExtAbort = null;
if (externalSignal) {
if (externalSignal.aborted) {
clearTimeout(timer);
const e = new Error('Aborted');
e.name = 'AbortError';
e.isExternalAbort = true;
throw e;
}
onExtAbort = () => ctrl.abort();
externalSignal.addEventListener('abort', onExtAbort, { once: true });
}
try {
return await fetch(url, { ...options, signal: ctrl.signal });
} catch (err) {
if (timedOut) {
const te = new Error(`Timeout after ${ms}ms`);
te.name = 'TimeoutError';
te.isTimeout = true;
throw te;
}
if (externalSignal?.aborted && err) {
err.isExternalAbort = true;
}
throw err;
} finally {
clearTimeout(timer);
if (externalSignal && onExtAbort) {
externalSignal.removeEventListener('abort', onExtAbort);
}
}
}
export class ProviderCircuitBreaker {
constructor() {
this.state = this._load();
}
_load() {
try {
const raw = JSON.parse(localStorage.getItem(CB_LS_KEY) || 'null');
if (raw && typeof raw === 'object') return raw;
} catch {}
return {};
}
_save() {
try { localStorage.setItem(CB_LS_KEY, JSON.stringify(this.state)); } catch {}
}
_entry(provider) {
if (!this.state[provider]) {
this.state[provider] = { failures: 0, openUntil: 0, lastError: '' };
}
return this.state[provider];
}
canRequest(provider) {
const e = this._entry(provider);
if (!e.openUntil) return true;
return Date.now() >= e.openUntil;
}
getStatus(provider) {
const e = this._entry(provider);
if (!e.openUntil) return 'CLOSED';
return Date.now() >= e.openUntil ? 'HALF-OPEN' : 'OPEN';
}
recordSuccess(provider) {
const e = this._entry(provider);
if (e.failures || e.openUntil) {
e.failures = 0;
e.openUntil = 0;
e.lastError = '';
this._save();
}
}
recordFailure(provider, err) {
if (err?.isExternalAbort) return;
const e = this._entry(provider);
const status = err?.status || 0;
if (status === 401 || status === 403) {
e.failures = CB_FAILURE_THRESHOLD;
e.openUntil = Date.now() + CB_COOLDOWN_MS;
e.lastError = `HTTP ${status}`;
this._save();
return;
}
e.failures = (e.failures || 0) + 1;
e.lastError = String(err?.isTimeout ? 'TIMEOUT' : (err?.message || err?.name || 'ERR')).slice(0, 80);
if (e.failures >= CB_FAILURE_THRESHOLD) {
e.openUntil = Date.now() + CB_COOLDOWN_MS;
}
this._save();
}
reset(provider = null) {
if (provider) delete this.state[provider];
else this.state = {};
this._save();
}
}
export class AITelemetryStore {
constructor() {
this.data = this._load();
}
_default() {
return {
v: V72_VERSION,
parallelRuns: 0,
gateSkips: 0,
agreements: 0,
disagreements: 0,
edgeCalls: 0,
deferredCommits: 0,
fieldPatches: 0,
providers: {
groq: { ok: 0, err: 0, latencies: [] },
gemini: { ok: 0, err: 0, latencies: [] },
openrouter: { ok: 0, err: 0, latencies: [] }
}
};
}
_load() {
try {
const raw = JSON.parse(localStorage.getItem(TELEMETRY_LS_KEY) || 'null');
if (raw && typeof raw === 'object' && raw.providers) {
return { ...this._default(), ...raw };
}
} catch {}
return this._default();
}
_save() {
try { localStorage.setItem(TELEMETRY_LS_KEY, JSON.stringify(this.data)); } catch {}
}
recordProvider(provider, ok, ms) {
const p = this.data.providers[provider] || (this.data.providers[provider] = { ok: 0, err: 0, latencies: [] });
if (ok) {
p.ok++;
if (Number.isFinite(ms) && ms > 0) {
p.latencies.push(Math.round(ms));
if (p.latencies.length > 30) p.latencies.shift();
}
} else {
p.err++;
}
this._save();
}
recordComparison(agreed) {
this.data.parallelRuns++;
if (agreed) this.data.agreements++;
else this.data.disagreements++;
this._save();
}
recordGateSkip() {
this.data.gateSkips++;
this._save();
}
recordEdgeCall() {
this.data.edgeCalls++;
this._save();
}
recordDeferredCommit() {
this.data.deferredCommits = (this.data.deferredCommits || 0) + 1;
this._save();
}
recordFieldPatch() {
this.data.fieldPatches = (this.data.fieldPatches || 0) + 1;
this._save();
}
percentile(provider, q = 0.5) {
const arr = (this.data.providers[provider]?.latencies || []).slice().sort((a, b) => a - b);
if (!arr.length) return 0;
const idx = Math.min(arr.length - 1, Math.floor((arr.length - 1) * q));
return arr[idx];
}
summary() {
const total = this.data.agreements + this.data.disagreements;
return {
parallelRuns: this.data.parallelRuns,
gateSkips: this.data.gateSkips,
edgeCalls: this.data.edgeCalls,
deferredCommits: this.data.deferredCommits || 0,
fieldPatches: this.data.fieldPatches || 0,
agreementPct: total ? Math.round((this.data.agreements / total) * 100) : 100,
groqP50: this.percentile('groq', 0.5),
groqP95: this.percentile('groq', 0.95),
geminiP50: this.percentile('gemini', 0.5),
geminiP95: this.percentile('gemini', 0.95)
};
}
}
export function computeLocalTaskConfidence(rawText = '', parsed = null, source = 'typed') {
const s = NLPEngine.sanitizeText(rawText).trim();
if (!s) return { score: 100, anchors: {}, skipAI: true };
const p = parsed || NLPEngine.parseQuickTaskInput(s, 'ronen');
const anchors = {
explicitAssignee: /@(?:עדי|רונן|משותף)/.test(s),
explicitPriority: /(?:!דחוף|!!|!חשוב|!גבוה)/.test(s),
explicitTime: /\b\d{1,2}:\d{2}\b/.test(s),
explicitDate: /\b\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?\b/.test(s) || /(?:^|\s)ל?(?:היום|מחר|מחרתיים)(?=\s|$|[,.!?])/.test(s),
explicitBudget: /(?:₪\s*\d|\d\s*(?:₪|ש"ח|ש״ח|שח|שקלים|שקל))/.test(s)
};
if (source === 'voice' || source === 'whatsapp') {
return { score: 50, anchors, skipAI: false };
}
let score = 95;
const words = s.split(/\s+/).filter(Boolean);
const cleanContentWords = String(p?.title || s).trim().split(/\s+/).filter(Boolean);
if (cleanContentWords.length >= 4) score -= 20;
if (words.length >= 7) score -= 22;
if (/(?:וגם|ועוד|ואז|אחר כך|ואחרי זה|[,،;])/.test(s)) score -= 35;
if (/(?:בעוד\s+שבועיים|בעוד\s+חודש|השבוע\s+הבא|סוף\s+החודש|לפני\s+ה|אחרי\s+ה)/.test(s)) score -= 28;
if (/(?:ההוא|ההיא|מאמי|אהבה שלי|יפה שלי|אהובי)/.test(s)) score -= 18;
if (!anchors.explicitTime && /(?:^|\s)(?:בערב|הערב|לערב|בבוקר|הבוקר|בצהריים|בלילה|הלילה)(?=\s|$|[,.!?])/.test(s) && words.length >= 4) score -= 15;
if (/(?:אולי|תארגני|תארגן|תדאגי|תדאג|נעבור על|לסגור עם)/.test(s)) score -= 25;
const clamped = Math.max(0, Math.min(100, score));
return { score: clamped, anchors, skipAI: clamped >= 90 };
}
function normStr(v) {
return String(v || '').trim().toLowerCase();
}
export function sanitizeAITaskFields(raw = {}) {
if (!raw || typeof raw !== 'object') return null;
const out = {};
if (typeof raw.title === 'string' && raw.title.trim()) {
out.title = NLPEngine.stripPetNameResidual(raw.title.trim()).slice(0, 140);
}
if (/^\d{4}-\d{2}-\d{2}$/.test(String(raw.dueDate || ''))) {
out.dueDate = String(raw.dueDate);
}
if (/^\d{2}:\d{2}$/.test(String(raw.dueTime || ''))) {
out.dueTime = String(raw.dueTime);
}
if (USERS[raw.assignee]) {
out.assignee = raw.assignee;
}
if (CATEGORIES[raw.category]) {
out.category = raw.category;
}
if (PRIORITIES[raw.priority]) {
out.priority = raw.priority;
} else if (raw.priority === 'normal' && PRIORITIES?.medium) {
out.priority = 'medium';
} else if (raw.priority === 'medium' && PRIORITIES?.normal) {
out.priority = 'normal';
}
if (Number.isFinite(Number(raw.estimatedBudget)) && Number(raw.estimatedBudget) > 0) {
out.estimatedBudget = Math.round(Number(raw.estimatedBudget));
}
if (raw.split && Array.isArray(raw.tasks) && raw.tasks.length >= 2) {
const cleanTasks = raw.tasks
.map(t => sanitizeAITaskFields(t))
.filter(t => t && t.title && t.title.length >= 2)
.slice(0, 8);
if (cleanTasks.length >= 2) {
out.split = true;
out.tasks = cleanTasks;
}
}
if (typeof raw.summary === 'string') {
out.summary = raw.summary.trim().slice(0, 32);
}
return out;
}
export function arbitrateTaskResults({ rawText = '', local = {}, groq = null, gemini = null, touched = {}, anchors = {} }) {
const gClean = groq ? sanitizeAITaskFields(groq) : null;
const mClean = gemini ? sanitizeAITaskFields(gemini) : null;
const candidates = [];
if (gClean) candidates.push({ src: 'groq', weight: 1.0, val: gClean });
if (mClean) candidates.push({ src: 'gemini', weight: 1.3, val: mClean });
if (!candidates.length) {
return { merged: local, agreed: true, conflicts: [], splitSuggested: null, sources: ['local'] };
}
if (candidates.length === 1) {
const only = candidates[0];
return {
merged: applyAnchorsAndTouched(local, only.val, touched, anchors),
agreed: true,
conflicts: [],
splitSuggested: only.val?.split && Array.isArray(only.val.tasks) && only.val.tasks.length >= 2 ? only.val.tasks : null,
sources: [only.src]
};
}
const g = gClean;
const m = mClean;
const conflicts = [];
const merged = { ...local };
const gSplit = Boolean(g.split && Array.isArray(g.tasks) && g.tasks.length >= 2);
const mSplit = Boolean(m.split && Array.isArray(m.tasks) && m.tasks.length >= 2);
let splitSuggested = null;
if (gSplit && mSplit) {
return {
merged: { ...local, split: true, tasks: m.tasks },
agreed: true,
conflicts: [],
splitSuggested: null,
autoSplit: true,
sources: ['groq', 'gemini']
};
} else if (gSplit !== mSplit) {
splitSuggested = mSplit ? m.tasks : g.tasks;
conflicts.push({ field: 'split', groq: gSplit ? g.tasks.length : 1, gemini: mSplit ? m.tasks.length : 1 });
}
const pickField = (field, isAnchorLocked, preferGeminiOnTie = true) => {
if (touched[field] || isAnchorLocked) {
merged[field] = local[field];
return true;
}
const lv = local[field] ?? '';
const gv = g[field] ?? '';
const mv = m[field] ?? '';
if (normStr(gv) === normStr(mv)) {
if (gv !== '' && gv !== null && gv !== undefined) merged[field] = gv;
return true;
}
if (lv !== '' && normStr(lv) === normStr(gv)) { merged[field] = gv; return true; }
if (lv !== '' && normStr(lv) === normStr(mv)) { merged[field] = mv; return true; }
conflicts.push({ field, groq: gv, gemini: mv });
merged[field] = preferGeminiOnTie ? (mv || gv || lv) : (gv || mv || lv);
return false;
};
let allAgreed = conflicts.length === 0;
allAgreed = pickField('dueDate', anchors.explicitDate, true) && allAgreed;
allAgreed = pickField('dueTime', anchors.explicitTime, true) && allAgreed;
allAgreed = pickField('assignee', anchors.explicitAssignee, true) && allAgreed;
allAgreed = pickField('priority', anchors.explicitPriority, true) && allAgreed;
allAgreed = pickField('category', false, true) && allAgreed;
if (!touched.title) {
merged.title = m.title || g.title || local.title || rawText;
}
if (!touched.estimatedBudget && !anchors.explicitBudget) {
const gb = Number(g.estimatedBudget) || 0;
const mb = Number(m.estimatedBudget) || 0;
if (gb === mb) merged.estimatedBudget = gb;
else if (mb > 0 && gb === 0) merged.estimatedBudget = mb;
else if (gb > 0 && mb === 0) merged.estimatedBudget = gb;
else {
conflicts.push({ field: 'estimatedBudget', groq: gb, gemini: mb });
merged.estimatedBudget = mb;
allAgreed = false;
}
}
return { merged, agreed: allAgreed, conflicts, splitSuggested, autoSplit: false, sources: ['groq', 'gemini'] };
}
function applyAnchorsAndTouched(local, aiVal, touched = {}, anchors = {}) {
const clean = sanitizeAITaskFields(aiVal);
if (!clean) return local;
const out = { ...local };
const allow = (field, locked) => !touched[field] && !locked && clean[field] !== undefined && clean[field] !== '';
if (allow('title', false)) out.title = clean.title || out.title;
if (allow('dueDate', anchors.explicitDate)) out.dueDate = clean.dueDate;
if (allow('dueTime', anchors.explicitTime)) out.dueTime = clean.dueTime;
if (allow('assignee', anchors.explicitAssignee)) out.assignee = clean.assignee;
if (allow('priority', anchors.explicitPriority)) out.priority = clean.priority;
if (allow('category', false)) out.category = clean.category;
if (!touched.estimatedBudget && !anchors.explicitBudget && Number(clean.estimatedBudget) > 0) {
out.estimatedBudget = clean.estimatedBudget;
}
return out;
}
export function arbitrateVoiceActions(groqRes, geminiRes) {
if (!groqRes && !geminiRes) return null;
if (groqRes && !geminiRes) return { result: groqRes, agreed: true, conflicts: [], sources: ['groq'] };
if (geminiRes && !groqRes) return { result: geminiRes, agreed: true, conflicts: [], sources: ['gemini'] };
const conflicts = [];
if (groqRes.kind !== geminiRes.kind) {
conflicts.push({ field: 'kind', groq: groqRes.kind, gemini: geminiRes.kind });
return {
result: { ...geminiRes, _aiSources: ['groq', 'gemini'], _aiConflicts: conflicts },
agreed: false,
conflicts,
sources: ['groq', 'gemini']
};
}
const kind = geminiRes.kind;
if (kind === 'expense') {
const gExps = groqRes.expenses || [];
const mExps = geminiRes.expenses || [];
if (gExps.length !== mExps.length) {
conflicts.push({ field: 'expenseCount', groq: gExps.length, gemini: mExps.length });
} else if (gExps.length > 0) {
for (let i = 0; i < gExps.length; i++) {
if (Math.abs((gExps[i].amount || 0) - (mExps[i].amount || 0)) > 0.5) {
conflicts.push({ field: `amount[${i}]`, groq: gExps[i].amount, gemini: mExps[i].amount });
}
if (gExps[i].paidBy !== mExps[i].paidBy) {
conflicts.push({ field: `paidBy[${i}]`, groq: gExps[i].paidBy, gemini: mExps[i].paidBy });
}
if (gExps[i].splitType !== mExps[i].splitType) {
conflicts.push({ field: `splitType[${i}]`, groq: gExps[i].splitType, gemini: mExps[i].splitType });
}
}
}
return {
result: {
...geminiRes,
modelUsed: `${groqRes.modelUsed} + ${geminiRes.modelUsed}`,
providerUsed: 'parallel',
_aiSources: ['groq', 'gemini'],
_aiConflicts: conflicts
},
agreed: conflicts.length === 0,
conflicts,
sources: ['groq', 'gemini']
};
}
if (kind === 'calendar') {
const gCal = groqRes.calendarEvents?.[0];
const mCal = geminiRes.calendarEvents?.[0];
if (gCal && mCal) {
if (gCal.date !== mCal.date) conflicts.push({ field: 'date', groq: gCal.date, gemini: mCal.date });
if (gCal.startTime !== mCal.startTime) conflicts.push({ field: 'startTime', groq: gCal.startTime, gemini: mCal.startTime });
if (gCal.who !== mCal.who) conflicts.push({ field: 'who', groq: gCal.who, gemini: mCal.who });
}
return {
result: { ...geminiRes, providerUsed: 'parallel', _aiSources: ['groq', 'gemini'], _aiConflicts: conflicts },
agreed: conflicts.length === 0,
conflicts,
sources: ['groq', 'gemini']
};
}
if (kind === 'task') {
const gT = groqRes.tasks?.[0];
const mT = geminiRes.tasks?.[0];
if (gT && mT) {
if (gT.dueDate !== mT.dueDate) conflicts.push({ field: 'dueDate', groq: gT.dueDate, gemini: mT.dueDate });
if (gT.assignee !== mT.assignee) conflicts.push({ field: 'assignee', groq: gT.assignee, gemini: mT.assignee });
}
}
return {
result: { ...geminiRes, providerUsed: 'parallel', _aiSources: ['groq', 'gemini'], _aiConflicts: conflicts },
agreed: conflicts.length === 0,
conflicts,
sources: ['groq', 'gemini']
};
}
export function buildV72FirebaseRules(secret = '') {
const cleanSecret = String(secret || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
const rootKey = cleanSecret ? `ronen_adi_v4_${cleanSecret}` : 'ronen_adi_v4';
const rulesObj = {
rules: {
'.read': false,
'.write': false,
[rootKey]: {
'.read': true,
'.write': 'newData.exists()',
tasks: {
'.indexOn': ['updatedAt', 'dueDate'],
'$id': {
'.validate': '!newData.exists() || (newData.hasChild("title") && newData.child("title").isString() && newData.child("title").val().length < 2000)'
}
},
expenses: { '.indexOn': ['updatedAt', 'date'] },
shopping: { '.indexOn': ['updatedAt'] },
events: { '.indexOn': ['updatedAt', 'date'] },
vouchers: { '.indexOn': ['updatedAt', 'expiryDate'] },
trips: { '.indexOn': ['updatedAt', 'status'] },
trip_expenses: { '.indexOn': ['updatedAt', 'tripId'] }
},
[`${rootKey}_media`]: { '.read': true, '.write': true },
[`${rootKey}_snapshots`]: { '.read': true, '.write': true },
[`${rootKey}_audit`]: { '.read': true, '.write': true },
[`${rootKey}_archive`]: { '.read': true, '.write': true }
}
};
return JSON.stringify(rulesObj, null, 2);
}
export function applyV72Upgrade(app) {
if (!app || app._v72Applied) return;
app._v72Applied = true;
const cb = new ProviderCircuitBreaker();
const telemetry = new AITelemetryStore();
app._v72CircuitBreaker = cb;
app._v72Telemetry = telemetry;
app._v72ArchiveCache = null;
app._recordEdgeVisionTelemetry = (data) => {
if (!data || typeof data !== 'object') return;
telemetry.recordEdgeCall();
if (data.groq?.latencyMs) telemetry.recordProvider('groq', true, data.groq.latencyMs);
if (data.gemini?.latencyMs) telemetry.recordProvider('gemini', true, data.gemini.latencyMs);
};
const getEdgeConfig = () => {
try {
const url = (localStorage.getItem(EDGE_URL_LS_KEY) || '').trim().replace(/\/$/, '');
const token = (localStorage.getItem(EDGE_TOKEN_LS_KEY) || '').trim();
return url ? { url, token } : null;
} catch { return null; }
};
app.getEdgeGateway = getEdgeConfig;
app.setEdgeGateway = (url = '', token = '') => {
try {
const clean = String(url || '').trim().replace(/\/$/, '');
if (clean) localStorage.setItem(EDGE_URL_LS_KEY, clean);
else localStorage.removeItem(EDGE_URL_LS_KEY);
if (token) localStorage.setItem(EDGE_TOKEN_LS_KEY, String(token).trim());
else localStorage.removeItem(EDGE_TOKEN_LS_KEY);
} catch {}
};
if (typeof FastAIEngine.hasAnyKey === 'function') {
const origHasAnyKey = FastAIEngine.hasAnyKey.bind(FastAIEngine);
FastAIEngine.hasAnyKey = function (cfg) {
if (getEdgeConfig()) return true;
return origHasAnyKey(cfg);
};
}
const Proto = Object.getPrototypeOf(app);
if (typeof Proto.hasAIKey === 'function') {
const origAppHasAI = Proto.hasAIKey;
Proto.hasAIKey = function (...args) {
if (getEdgeConfig()) return true;
return origAppHasAI.apply(this, args);
};
}
GeminiAIEngine.callOnce = async function (
apiKey,
model,
prompt,
timeoutMs = 8000,
useJsonMime = true,
opts = {}
) {
const cleanModel = String(model || '').replace(/^models\//, '').trim();
const isGemma = /^gemma-/i.test(cleanModel);
const effectiveJsonMime = useJsonMime && !isGemma;
const isThinkingCapable = /gemini-(?:2\.5|3)/i.test(cleanModel);
const systemText = String(opts.systemPrompt || '').trim();
const maxOutputTokens = Number(opts.maxTokens) || 512;
const genCfg = {
temperature: 0.1,
maxOutputTokens
};
if (effectiveJsonMime) genCfg.responseMimeType = 'application/json';
if (isThinkingCapable && !opts.allowThinking) {
genCfg.thinkingConfig = { thinkingBudget: 0 };
}
const bodyObj = {
contents: [{ role: 'user', parts: [{ text: isGemma && systemText ? `${systemText}\n\n${prompt}` : prompt }] }],
generationConfig: genCfg
};
if (systemText && !isGemma) {
bodyObj.systemInstruction = { parts: [{ text: systemText }] };
}
const res = await fetchWithTimeout(
`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(apiKey)}`,
{
method: 'POST',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify(bodyObj)
},
timeoutMs,
opts.signal || null
);
if (!res.ok) {
let detail = '';
try { detail = (await res.json())?.error?.message || ''; } catch {}
if (res.status === 400 && isThinkingCapable && !opts._retriedNoThink && /thinking/i.test(detail)) {
return await this.callOnce(apiKey, cleanModel, prompt, timeoutMs, effectiveJsonMime, { ...opts, allowThinking: true, _retriedNoThink: true });
}
if (res.status === 400 && effectiveJsonMime && /(json mode|responsemimetype|mime)/i.test(detail)) {
return await this.callOnce(apiKey, cleanModel, prompt, timeoutMs, false, opts);
}
const err = new Error(detail || `HTTP ${res.status}`);
err.status = res.status;
err.model = cleanModel;
err.rawMessage = detail;
if (res.status === 429 && /limit:\s*0\b/i.test(detail)) this.markZeroQuota(cleanModel, apiKey);
throw err;
}
const data = await res.json();
const parts = data?.candidates?.[0]?.content?.parts || [];
const txt = parts.filter(p => !p.thought).map(p => p.text || '').join('\n').trim();
if (!txt) throw new Error('המודל לא החזיר טקסט');
const parsed = this.extractJSON(txt);
if (!parsed || typeof parsed !== 'object') {
throw new Error('invalid_json_response');
}
return { parsed, modelUsed: cleanModel };
};
const origGemGenJSON = GeminiAIEngine.generateJSON.bind(GeminiAIEngine);
GeminiAIEngine.generateJSON = async function (apiKey, model, prompt, timeoutMs = 8000, opts = {}) {
if (!opts || (!opts.systemPrompt && !opts.signal && !opts.maxTokens)) {
return origGemGenJSON(apiKey, model, prompt, timeoutMs);
}
const cleanKey = String(apiKey || '').trim();
if (!cleanKey) throw new Error('חסר מפתח Gemini API');
const tried = new Set();
const queue = [];
const enqueue = (id) => {
const c = String(id || '').replace(/^models\//, '').trim();
if (!c || c === 'auto' || tried.has(c) || queue.includes(c) || this.isZeroQuota(c, cleanKey)) return;
queue.push(c);
};
if (model && model !== 'auto') enqueue(model);
const stored = this.discoveredCache?.key === cleanKey ? this.discoveredCache.models : this.loadStoredModels();
(Array.isArray(stored) ? stored : []).forEach(m => enqueue(m?.id));
(AI_PROVIDERS.gemini?.fallbackModels || []).forEach(enqueue);
const totalBudget = Math.max(2500, Number(timeoutMs) || 5500);
const deadline = Date.now() + totalBudget;
let lastErr = null;
for (let attempts = 0; queue.length && attempts < 4; attempts++) {
const remaining = deadline - Date.now();
if (remaining < 900) break;
const candidate = queue.shift();
tried.add(candidate);
try {
return await this.callOnce(cleanKey, candidate, prompt, Math.max(1200, remaining), true, opts);
} catch (err) {
lastErr = err;
if (err.isExternalAbort || err.status === 401 || err.status === 403) throw err;
if (!err.isTimeout && err.message !== 'invalid_json_response' && !this.isRetryableOnNextModel(err)) throw err;
}
}
throw lastErr || new Error('לא נמצא מודל Gemini זמין');
};
FastAIEngine.callOpenAICompatOnce = async function (
provider,
apiKey,
model,
prompt,
timeoutMs = 5500,
useJsonFormat = true,
opts = {}
) {
const cfg = AI_PROVIDERS[provider];
const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` };
if (provider === 'openrouter') {
headers['HTTP-Referer'] = (typeof window !== 'undefined' && window.location?.origin) || 'https://tabakman2-rgb.github.io';
headers['X-Title'] = 'Pulse Duo';
}
const systemContent = String(opts.systemPrompt || STATIC_SYS_GENERIC_JSON);
const body = {
model,
temperature: 0.1,
max_tokens: Number(opts.maxTokens) || 450,
messages: [
{ role: 'system', content: systemContent },
{ role: 'user', content: prompt }
]
};
if (useJsonFormat && !/gemma/i.test(model)) body.response_format = { type: 'json_object' };
const res = await fetchWithTimeout(cfg.endpoint, {
method: 'POST',
headers,
body: JSON.stringify(body)
}, timeoutMs, opts.signal || null);
if (!res.ok) {
let detail = '';
try { const ej = await res.json(); detail = ej?.error?.message || ej?.message || ''; } catch {}
if (res.status === 400 && useJsonFormat && /(response_format|json_object|json mode|not supported)/i.test(detail)) {
return await this.callOpenAICompatOnce(provider, apiKey, model, prompt, timeoutMs, false, opts);
}
const err = new Error(detail || `HTTP ${res.status}`);
err.status = res.status;
err.model = model;
err.provider = provider;
err.rawMessage = detail;
throw err;
}
const data = await res.json();
const txt = String(data?.choices?.[0]?.message?.content || '').trim().replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
if (!txt) throw new Error('המודל לא החזיר טקסט');
const parsed = GeminiAIEngine.extractJSON(txt);
if (!parsed || typeof parsed !== 'object') {
throw new Error('invalid_json_response');
}
return { parsed, modelUsed: model, providerUsed: provider };
};
FastAIEngine.callProviderGuarded = async function (provider, config, userPrompt, opts = {}) {
const fallbackKeys = getAllSavedAIKeys(app);
const key = String(config?.keys?.[provider] || (provider === 'gemini' ? config?.geminiKey : '') || fallbackKeys[provider] || '').trim();
if (!key) throw new Error(`missing_key_${provider}`);
if (!cb.canRequest(provider)) {
const err = new Error(`circuit_open_${provider}`);
err.circuitOpen = true;
throw err;
}
const t0 = performance.now();
const totalBudget = opts.timeoutMs || (provider === 'groq' ? 3800 : 5000);
const deadline = Date.now() + totalBudget;
const preferredModel = provider === config?.provider ? (config.model || config.modelsMap?.[provider] || 'auto') : (config?.modelsMap?.[provider] || 'auto');
try {
let res;
if (provider === 'gemini') {
res = { ...(await GeminiAIEngine.generateJSON(key, preferredModel, userPrompt, totalBudget, opts)), providerUsed: 'gemini' };
} else {
const cfg = AI_PROVIDERS[provider];
const models = [];
if (preferredModel && preferredModel !== 'auto') models.push(preferredModel);
(cfg?.fallbackModels || []).forEach(m => { if (!models.includes(m)) models.push(m); });
let lastErr = null;
for (const mdl of models.slice(0, 3)) {
const remaining = deadline - Date.now();
if (remaining < 900) break;
try {
res = await this.callOpenAICompatOnce(provider, key, mdl, userPrompt, Math.max(1200, remaining), true, opts);
break;
} catch (e) {
lastErr = e;
if (e.isExternalAbort || e.status === 401 || e.status === 403) throw e;
}
}
if (!res) throw lastErr || new Error(`no_model_${provider}`);
}
const dt = performance.now() - t0;
cb.recordSuccess(provider);
telemetry.recordProvider(provider, true, dt);
return { ...res, latencyMs: Math.round(dt) };
} catch (err) {
if (!err?.isExternalAbort && (err?.isTimeout || err?.name !== 'AbortError')) {
cb.recordFailure(provider, err);
telemetry.recordProvider(provider, false, 0);
}
throw err;
}
};
FastAIEngine.runParallelDual = async function (config, systemPrompt, userPrompt, opts = {}) {
const edge = getEdgeConfig();
if (edge && !opts.bypassEdge) {
try {
const t0 = performance.now();
const res = await fetchWithTimeout(`${edge.url}/ai/parallel-text`, {
method: 'POST',
headers: {
'Content-Type': 'application/json',
...(edge.token ? { Authorization: `Bearer ${edge.token}` } : {})
},
body: JSON.stringify({
systemPrompt,
userPrompt,
maxTokens: opts.maxTokens || 420,
raceFirst: Boolean(opts.raceFirst),
consensusGraceMs: Number(opts.consensusGraceMs) || 650,
budgetMs: Number(opts.budgetMs) || Math.min(8000, Math.max(2500, (opts.timeoutMs || 5200) - 600))
})
}, opts.timeoutMs || 5200, opts.signal || null);
if (res.ok) {
const data = await res.json();
telemetry.recordEdgeCall();
if (data.groq?.latencyMs) telemetry.recordProvider('groq', true, data.groq.latencyMs);
if (data.gemini?.latencyMs) telemetry.recordProvider('gemini', true, data.gemini.latencyMs);
const first = data.first || data.groq || data.gemini || null;
if (first && typeof opts.onFirst === 'function') {
try { opts.onFirst(first); } catch {}
}
return {
groq: data.groq || null,
gemini: data.gemini || null,
first,
viaEdge: true,
totalMs: Math.round(performance.now() - t0)
};
}
} catch (e) {
if (e?.isExternalAbort) throw e;
}
}
const saved = getAllSavedAIKeys(app);
const mergedKeys = {
groq: String(config?.keys?.groq || saved.groq || '').trim(),
gemini: String(config?.keys?.gemini || config?.geminiKey || saved.gemini || '').trim(),
openrouter: String(config?.keys?.openrouter || saved.openrouter || '').trim()
};
const mergedCfg = { ...(config || {}), keys: mergedKeys };
const providers = [];
if (mergedKeys.groq && cb.canRequest('groq')) providers.push('groq');
if (mergedKeys.gemini && cb.canRequest('gemini')) providers.push('gemini');
if (!providers.length && mergedKeys.openrouter && cb.canRequest('openrouter')) providers.push('openrouter');
if (!providers.length) throw new Error('אין ספק AI זמין כרגע');
let firstResolved = null;
const onFirst = typeof opts.onFirst === 'function' ? opts.onFirst : null;
const byProv = { groq: null, gemini: null, openrouter: null };
let firstErr = null;
const groupCtrl = new AbortController();
const onExtAbort = () => groupCtrl.abort();
if (opts.signal) {
if (opts.signal.aborted) groupCtrl.abort();
else opts.signal.addEventListener('abort', onExtAbort, { once: true });
}
const graceMs = opts.raceFirst ? 0 : Math.min(2000, Math.max(250, Number(opts.consensusGraceMs) || 650));
await new Promise((resolve) => {
let done = false;
let settledCnt = 0;
let graceTimer = null;
const finish = () => {
if (done) return;
done = true;
if (graceTimer) clearTimeout(graceTimer);
if (!opts.signal?.aborted) { try { groupCtrl.abort(); } catch {} }
resolve();
};
for (const prov of providers) {
this.callProviderGuarded(prov, mergedCfg, userPrompt, {
systemPrompt,
maxTokens: opts.maxTokens || 420,
timeoutMs: opts.timeoutMs || (prov === 'groq' ? 3800 : 5000),
signal: groupCtrl.signal
}).then(res => {
if (done) return;
byProv[prov] = res;
if (!firstResolved) {
firstResolved = res;
if (onFirst) { try { onFirst(res); } catch {} }
}
settledCnt++;
if (settledCnt >= providers.length || opts.raceFirst) { finish(); return; }
if (!graceTimer) graceTimer = setTimeout(finish, graceMs);
}).catch(err => {
if (done) return;
if (!firstErr) firstErr = err;
settledCnt++;
if (settledCnt >= providers.length) finish();
});
}
});
if (opts.signal) opts.signal.removeEventListener('abort', onExtAbort);
if (opts.signal?.aborted) {
const ae = new Error('Aborted');
ae.name = 'AbortError';
ae.isExternalAbort = true;
throw ae;
}
if (!byProv.groq && !byProv.gemini && !byProv.openrouter) {
throw firstErr || new Error('שגיאת AI מקבילית');
}
return {
groq: byProv.groq || byProv.openrouter,
gemini: byProv.gemini,
first: firstResolved,
viaEdge: false
};
};
FastAIEngine.call = async function (promptText, cfg = {}) {
const dual = await this.runParallelDual(
cfg,
STATIC_SYS_GENERIC_JSON,
String(promptText || ''),
{ maxTokens: Number(cfg.maxTokens) || 480, timeoutMs: Number(cfg.timeoutMs) || 5500 }
);
const gP = dual.groq?.parsed || null;
const mP = dual.gemini?.parsed || null;
let chosen = mP || gP;
let splitSuggested = null;
if (gP && mP) {
const agreed = gP.action === mP.action;
telemetry.recordComparison(agreed);
if (gP.action === 'split' && mP.action === 'split') {
chosen = mP;
} else if (gP.action !== mP.action) {
const splitObj = gP.action === 'split' ? gP : (mP.action === 'split' ? mP : null);
if (splitObj && Array.isArray(splitObj.tasks) && splitObj.tasks.length >= 2) {
splitSuggested = splitObj.tasks;
}
chosen = gP.action === 'single' ? gP : (mP.action === 'single' ? mP : mP);
}
}
return {
text: JSON.stringify(chosen || {}),
parsed: chosen,
splitSuggested,
providerUsed: (gP && mP) ? 'parallel' : (dual.first?.providerUsed || 'parallel'),
modelUsed: dual.first?.modelUsed || 'parallel'
};
};
FastAIEngine.call._v72Parallel = true;
const activeControllers = new Map();
const nextSlotSignal = (slot) => {
const prev = activeControllers.get(slot);
if (prev) prev.abort();
const ctrl = new AbortController();
activeControllers.set(slot, ctrl);
return ctrl.signal;
};
const normVoicePayload = (parsed, rawText, tileMode, activeUser, defCurr, isTripTile) => {
if (!parsed || typeof parsed !== 'object') return null;
const kind = ['expense', 'task', 'shopping', 'calendar'].includes(parsed.kind) ? parsed.kind : null;
if (!kind) return null;
const validExpCats = isTripTile ? TRIP_CATEGORIES : CATEGORIES;
const normOneExp = (rawE = {}) => {
const rawAmt = Number(rawE.amount);
const amount = Number.isFinite(rawAmt) && rawAmt > 0 ? Math.round((rawAmt + Number.EPSILON) * 100) / 100 : 0;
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
title: cleanT || (splitType === 'settlement' ? 'העברת התחשבנות' : splitType === 'to_joint' ? 'כסף להעברה למשותף' : splitType === 'joint_transfer' ? 'הועבר לחשבון המשותף' : (validExpCats[expCat]?.label || 'הוצאה')),
paidBy,
paymentMethod: (splitType === 'to_joint' || splitType === 'joint_transfer') ? 'personal' : paymentMethod,
splitType,
isSettlement: splitType === 'settlement',
isPoolHint: paymentMethod === 'shared_pool',
isCashHint: paymentMethod === 'personal_cash',
category: expCat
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
priority: PRIORITIES[rawT.priority] ? rawT.priority : DEFAULT_PRIORITY,
estimatedBudget: Math.max(0, Math.round(Number(rawT.estimatedBudget) || 0))
});
const rawTaskList = Array.isArray(parsed.tasks) && parsed.tasks.length ? parsed.tasks : (parsed.task ? [parsed.task] : []);
const tasks = rawTaskList.map(normOneTask).filter(t => t.title);
const rawCalList = Array.isArray(parsed.calendarEvents) && parsed.calendarEvents.length ? parsed.calendarEvents : (parsed.calendarEvent ? [parsed.calendarEvent] : []);
const calendarEvents = rawCalList.map(rawC => safeNormCalendarEvent({
title: NLPEngine.stripPetNameResidual(String(rawC?.title || '').trim()) || String(rawC?.title || '').trim(),
date: rawC?.date, endDate: rawC?.endDate, allDay: rawC?.allDay, startTime: rawC?.startTime, endTime: rawC?.endTime,
who: rawC?.who, category: rawC?.category, location: rawC?.location
}, activeUser)).filter(c => c.title);
const shoppingItems = Array.isArray(parsed.shoppingItems) ? parsed.shoppingItems.map(x => String(x || '').trim()).filter(Boolean) : [];
return { kind, expenses, expense: expenses[0] || normOneExp({}), tasks, task: tasks[0] || normOneTask({ title: rawText }), calendarEvents, shoppingItems };
};
let _v73PreviewTimer = null;
const hideVoicePreviewPill = () => {
if (_v73PreviewTimer) { clearTimeout(_v73PreviewTimer); _v73PreviewTimer = null; }
if (typeof document !== 'undefined') document.getElementById('v73-voice-preview')?.remove();
};
const showVoicePreviewPill = (text, isConflict = false, ttlMs = 3200) => {
if (typeof document === 'undefined' || !text) return;
hideVoicePreviewPill();
const el = document.createElement('div');
el.id = 'v73-voice-preview';
el.className = `v73-voice-preview-pill${isConflict ? ' is-conflict' : ''}`;
el.textContent = text;
el.addEventListener('click', hideVoicePreviewPill);
document.body.appendChild(el);
_v73PreviewTimer = setTimeout(hideVoicePreviewPill, ttlMs);
};
const formatVoicePreviewLabel = (norm) => {
if (!norm) return '';
if (norm.kind === 'expense' && norm.expenses?.length) {
const e0 = norm.expenses[0];
return `⚡ זוהה: ${e0.title} (${e0.amount} ${e0.currency}) • מאמת...`;
}
if (norm.kind === 'calendar' && norm.calendarEvents?.length) {
const c0 = norm.calendarEvents[0];
return `⚡ אירוע: ${c0.title} ${c0.startTime || ''} • מאמת...`;
}
if (norm.kind === 'shopping' && norm.shoppingItems?.length) {
return `⚡ קניות: ${norm.shoppingItems.slice(0, 3).join(', ')} • מאמת...`;
}
if (norm.kind === 'task' && norm.tasks?.length) {
return `⚡ משימה: ${norm.tasks[0].title} • מאמת...`;
}
return '';
};
FastAIEngine.analyzeVoiceAction = async function (config, rawText, tileMode, { activeUser = 'ronen', activeTrip = null, onFastPreview = null } = {}) {
const now = new Date();
const today = todayISO(0);
const tomorrow = todayISO(1);
const otherUser = activeUser === 'adi' ? 'ronen' : 'adi';
const isTripTile = ['tile-trip-expense', 'tile-trip-pool', 'tile-trip-pcash', 'tile-trip-task'].includes(tileMode);
const defCurr = isTripTile && activeTrip ? (tileMode === 'tile-trip-pool' ? (activeTrip.currency || 'EUR') : getTripDefaultCurrency(activeTrip)) : 'ILS';
const userPrompt = JSON.stringify({
today,
tomorrow,
dayOfWeek: `יום ${HEB_DOW_FULL[now.getDay()]}`,
activeUser,
otherUser,
tileMode,
defaultCurrency: defCurr,
activeTrip: activeTrip ? { name: activeTrip.name, currency: defCurr, cashMode: activeTrip.cashMode } : null,
text: String(rawText || '').trim()
});
const signal = nextSlotSignal('voice');
let dual;
try {
dual = await this.runParallelDual(config, STATIC_SYS_VOICE, userPrompt, {
maxTokens: 380,
timeoutMs: 4200,
signal,
onFirst: (first) => {
const norm = normVoicePayload(first.parsed, rawText, tileMode, activeUser, defCurr, isTripTile);
if (!norm) return;
const lbl = formatVoicePreviewLabel(norm);
if (lbl) showVoicePreviewPill(lbl, false, 3500);
if (typeof onFastPreview === 'function') {
onFastPreview({ ...norm, modelUsed: first.modelUsed, providerUsed: first.providerUsed });
}
}
});
} finally {
hideVoicePreviewPill();
}
const gNorm = dual.groq ? normVoicePayload(dual.groq.parsed, rawText, tileMode, activeUser, defCurr, isTripTile) : null;
const mNorm = dual.gemini ? normVoicePayload(dual.gemini.parsed, rawText, tileMode, activeUser, defCurr, isTripTile) : null;
if (gNorm && dual.groq) { gNorm.modelUsed = dual.groq.modelUsed; gNorm.providerUsed = dual.groq.providerUsed; }
if (mNorm && dual.gemini) { mNorm.modelUsed = dual.gemini.modelUsed; mNorm.providerUsed = dual.gemini.providerUsed; }
const arb = arbitrateVoiceActions(gNorm, mNorm);
if (!arb || !arb.result) return null;
if (gNorm && mNorm) {
telemetry.recordComparison(arb.agreed);
if (!arb.agreed && arb.conflicts?.length) {
const c0 = arb.conflicts[0];
showVoicePreviewPill(`⚠️ AI זיהה אי-התאמה (${c0.field}: ${c0.groq} מול ${c0.gemini}) — שווה להציץ`, true, 4800);
}
}
return arb.result;
};
FastAIEngine.refineSingleTask = async function (config, rawText, currentTask, ctxArgs = {}) {
const localCheck = computeLocalTaskConfidence(rawText, currentTask, ctxArgs.source || 'typed');
if (localCheck.skipAI && !ctxArgs.forceAI) {
telemetry.recordGateSkip();
return null;
}
const ctx = GeminiAIEngine.buildContextLines(ctxArgs.tasks || [], ctxArgs.trips || []);
const activeUser = ctxArgs.activeUser || 'ronen';
const userPrompt = JSON.stringify({
today: ctx.today,
tomorrow: ctx.tomorrow,
dayOfWeek: ctx.dayOfWeek,
activeUser,
otherUser: activeUser === 'adi' ? 'ronen' : 'adi',
rawText: String(rawText || '').trim(),
current: {
title: currentTask.title,
dueDate: currentTask.dueDate,
dueTime: currentTask.dueTime,
category: currentTask.category,
assignee: currentTask.assignee,
priority: currentTask.priority,
estimatedBudget: currentTask.estimatedBudget || 0
},
touched: ctxArgs.touched || {}
});
const signal = nextSlotSignal(`refine:${currentTask.id || 'single'}`);
const dual = await this.runParallelDual(config, STATIC_SYS_REFINE, userPrompt, {
maxTokens: 320,
timeoutMs: 3800,
signal
});
const gVal = dual.groq?.parsed?.improved ? dual.groq.parsed : null;
const mVal = dual.gemini?.parsed?.improved ? dual.gemini.parsed : null;
if (!gVal && !mVal) {
if (dual.groq && dual.gemini) telemetry.recordComparison(true);
return null;
}
const arb = arbitrateTaskResults({
rawText,
local: currentTask,
groq: gVal,
gemini: mVal,
touched: ctxArgs.touched || {},
anchors: localCheck.anchors
});
if (dual.groq && dual.gemini) telemetry.recordComparison(arb.agreed);
return {
improved: true,
...arb.merged,
_aiAgreed: arb.agreed,
_aiConflicts: arb.conflicts,
_splitSuggested: arb.splitSuggested,
_autoSplit: Boolean(arb.autoSplit),
summary: (mVal?.summary || gVal?.summary || 'טיוב מקבילי').slice(0, 32)
};
};
FastAIEngine.refineOrSplitTask = FastAIEngine.refineSingleTask;
FastAIEngine.smartParseText = async function (config, rawText, ctxArgs = {}) {
const ctx = GeminiAIEngine.buildContextLines(ctxArgs.tasks || [], ctxArgs.trips || []);
const activeUser = ctxArgs.activeUser || 'ronen';
const userPrompt = JSON.stringify({
today: ctx.today,
tomorrow: ctx.tomorrow,
dayOfWeek: ctx.dayOfWeek,
activeUser,
otherUser: activeUser === 'adi' ? 'ronen' : 'adi',
trips: ctx.trips,
activeTrip: app?.activeTrip ? { id: app.activeTrip.id, name: app.activeTrip.name, currency: app.activeTrip.currency } : null,
openTasks: ctx.openTasks,
text: String(rawText || '').trim()
});
const signal = nextSlotSignal('smartParse');
const dual = await this.runParallelDual(config, STATIC_SYS_SMART_PARSE, userPrompt, {
maxTokens: 700,
timeoutMs: 9500,
signal
});
const bestParsed = dual.gemini?.parsed || dual.groq?.parsed || {};
const items = Array.isArray(bestParsed.items) ? bestParsed.items : [];
const normItem = (it) => ({
type: ['task', 'subtask', 'expense', 'shopping'].includes(it.type) ? it.type : 'task',
title: NLPEngine.stripPetNameResidual(String(it.title || '').trim()) || String(it.title || '').trim(),
dueDate: /^\d{4}-\d{2}-\d{2}$/.test(String(it.dueDate || '')) ? String(it.dueDate) : '',
dueTime: /^\d{2}:\d{2}$/.test(String(it.dueTime || '')) ? String(it.dueTime) : '',
category: CATEGORIES[it.category] ? it.category : 'other',
assignee: USERS[it.assignee] ? it.assignee : 'both',
priority: PRIORITIES[it.priority] ? it.priority : DEFAULT_PRIORITY,
amount: Math.max(0, Number(it.amount) || 0),
paidBy: it.paidBy === 'adi' ? 'adi' : 'ronen',
parentTaskId: String(it.parentTaskId || ''),
reason: String(it.reason || 'Parallel AI').trim().slice(0, 32)
});
if (dual.groq && dual.gemini) {
const gCnt = Array.isArray(dual.groq.parsed?.items) ? dual.groq.parsed.items.length : 0;
telemetry.recordComparison(gCnt === items.length);
}
return items.filter(it => it && String(it.title || '').trim()).map(normItem);
};
const origWeeklyBrief = FastAIEngine.generateWeeklyBrief.bind(FastAIEngine);
FastAIEngine.generateWeeklyBrief = async function (config, args = {}) {
const edge = getEdgeConfig();
const saved = getAllSavedAIKeys(app);
const keys = { groq: config?.keys?.groq || saved.groq, gemini: config?.keys?.gemini || saved.gemini };
const providers = ['groq', 'gemini'].filter(p => (keys[p] || '').trim() && cb.canRequest(p));
if (!edge && providers.length < 2) return origWeeklyBrief(config, args);
const ctx = GeminiAIEngine.buildContextLines(args.tasks || [], args.trips || []);
const openTasks = (args.tasks || []).filter(t => !t.done).slice(0, 35).map(t => ({
title: t.title, category: t.category, assignee: t.assignee, priority: t.priority, dueDate: t.dueDate || ''
}));
const upcomingEvents = (args.events || []).filter(e => e.endDate >= ctx.today && e.date <= addDaysISO(ctx.today, 7)).slice(0, 15).map(e => ({
title: e.title, date: e.date, startTime: e.startTime, who: e.who
}));
const userPrompt = JSON.stringify({
today: ctx.today,
dayOfWeek: ctx.dayOfWeek,
activeUser: args.activeUser || 'ronen',
openTasksCount: openTasks.length,
openTasks,
upcomingEvents,
shoppingOpenCount: (args.shopping || []).filter(s => !s.checked).length,
activeTrip: app?.activeTrip ? { name: app.activeTrip.name, currency: app.activeTrip.currency, startDate: app.activeTrip.startDate, endDate: app.activeTrip.endDate } : null
});
if (edge) {
try {
const eRes = await fetchWithTimeout(`${edge.url}/ai/parallel-text`, {
method: 'POST',
headers: {
'Content-Type': 'application/json',
...(edge.token ? { Authorization: `Bearer ${edge.token}` } : {})
},
body: JSON.stringify({ systemPrompt: STATIC_SYS_BRIEF, userPrompt, maxTokens: 650, raceFirst: true, budgetMs: 8000 })
}, 9500);
if (eRes.ok) {
const eData = await eRes.json();
telemetry.recordEdgeCall();
if (eData.groq?.latencyMs) telemetry.recordProvider('groq', true, eData.groq.latencyMs);
if (eData.gemini?.latencyMs) telemetry.recordProvider('gemini', true, eData.gemini.latencyMs);
const win = eData.first || eData.groq || eData.gemini;
if (win?.parsed) {
const parsed = win.parsed;
return {
generatedAt: new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }),
modelUsed: `Edge (${eData.colo || 'OK'}) • ${win.modelUsed || win.providerUsed || 'AI'} (⚡ ${eData.edgeTotalMs || win.latencyMs || 0}ms)`,
headline: String(parsed.headline || 'סיכום שבועי מוכן').trim(),
topPriorities: Array.isArray(parsed.topPriorities) ? parsed.topPriorities.slice(0, 4) : [],
bottlenecks: Array.isArray(parsed.bottlenecks) ? parsed.bottlenecks.slice(0, 4) : [],
financeInsight: String(parsed.financeInsight || '').trim(),
coupleTip: String(parsed.coupleTip || '').trim()
};
}
}
} catch {}
if (providers.length < 2) return origWeeklyBrief(config, args);
}
const raceCtrl = new AbortController();
try {
const winner = await Promise.any(
providers.map(prov =>
this.callProviderGuarded(prov, { ...(config || {}), keys }, userPrompt, {
systemPrompt: STATIC_SYS_BRIEF,
maxTokens: 650,
timeoutMs: 12000,
signal: raceCtrl.signal
})
)
);
raceCtrl.abort();
const parsed = winner.parsed || {};
return {
generatedAt: new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }),
modelUsed: `${AI_PROVIDERS[winner.providerUsed]?.name || winner.providerUsed} • ${winner.modelUsed} (⚡ ${winner.latencyMs}ms)`,
headline: String(parsed.headline || 'סיכום שבועי מוכן').trim(),
topPriorities: Array.isArray(parsed.topPriorities) ? parsed.topPriorities.slice(0, 4) : [],
bottlenecks: Array.isArray(parsed.bottlenecks) ? parsed.bottlenecks.slice(0, 4) : [],
financeInsight: String(parsed.financeInsight || '').trim(),
coupleTip: String(parsed.coupleTip || '').trim()
};
} catch {
raceCtrl.abort();
return origWeeklyBrief(config, args);
}
};
const cloud = app.cloud;
if (cloud) {
cloud._deferredMap = new Map();
cloud._dirtyFieldLocks = new Map();
cloud._lastAuditFetchTs = 0;
app.markFieldUserDirty = (col, id, field) => {
const k = `${col}/${id}`;
let set = cloud._dirtyFieldLocks.get(k);
if (!set) { set = new Set(); cloud._dirtyFieldLocks.set(k, set); }
set.add(field);
if (cloud._deferredMap.has(k)) cloud.flushDeferredKey(k, false);
};
app.isFieldUserDirty = (col, id, field) => {
return Boolean(cloud._dirtyFieldLocks.get(`${col}/${id}`)?.has(field));
};
const origProtoAtomicWrite = CloudSyncEngine.prototype.atomicWrite;
CloudSyncEngine.prototype.atomicWrite = function (col, id, data) {
if (col && id && this._deferredMap?.has(`${col}/${id}`)) {
this.cancelDeferredKey(col, id);
}
return origProtoAtomicWrite.call(this, col, id, data);
};
CloudSyncEngine.prototype.flushAuditBatch = async function (useKeepalive = false) {
if (this._auditTimer) { clearTimeout(this._auditTimer); this._auditTimer = null; }
const batch = this._auditBuf || {};
const keys = Object.keys(batch);
if (!keys.length || !this.base || this.app.cloudStatus === 'auth_error') return 0;
this._auditBuf = {};
const bodyStr = JSON.stringify(batch);
try {
const opts = { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: bodyStr };
if (useKeepalive && bodyStr.length < 48000) opts.keepalive = true;
const url = `${this.base}_audit.json`;
const res = useKeepalive ? await fetch(url, opts) : await fetchWithTimeout(url, opts, 6000);
if (res && res.ok) {
if (app._v70Stats) app._v70Stats.auditBatchesFlushed++;
return keys.length;
}
} catch {}
return 0;
};
CloudSyncEngine.prototype.loadLazyAudit = async function (force = false) {
if (!this.base || this.app.cloudStatus === 'auth_error') return this.app.auditMap || {};
const now = Date.now();
if (!force && (now - (this._lastAuditFetchTs || 0)) < LAZY_AUDIT_COOLDOWN_MS) {
return this.app.auditMap || {};
}
this._lastAuditFetchTs = now;
try {
const res = await fetchWithTimeout(`${this.base}_audit.json`, {}, 6000);
if (res && res.ok) {
const data = await res.json();
if (data && typeof data === 'object') {
const allEntries = Object.entries(data)
.filter(([, v]) => v && typeof v === 'object')
.sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0));
if (allEntries.length > 80) {
const prunePatch = {};
for (const [k] of allEntries.slice(60)) prunePatch[k] = null;
fetchWithTimeout(`${this.base}_audit.json`, {
method: 'PATCH',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify(prunePatch)
}, 6000).catch(() => {});
}
const merged = { ...(this.app.auditMap || {}), ...data };
const sorted = Object.entries(merged)
.filter(([, v]) => v && typeof v === 'object')
.sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0))
.slice(0, 60);
const nextAudit = {};
for (const [k, v] of sorted) nextAudit[k] = v;
this.app.auditMap = nextAudit;
return nextAudit;
}
}
} catch {}
return this.app.auditMap || {};
};
CloudSyncEngine.prototype.buildWireSafeSnapshotPayload = function () {
const ws = this.app.workSchedules || {};
return {
version: V72_VERSION,
savedAt: new Date().toISOString(),
savedBy: this.app.user || 'ronen',
tasks: this.app.tasksMap || {},
expenses: this.app.expensesMap || {},
shopping: this.app.shoppingMap || {},
shop_stats: this.app.shopStatsMap || {},
trips: this.app.tripsMap || {},
trip_expenses: this.app.tripExpensesMap || {},
events: this.app.eventsMap || {},
vouchers: this.app.vouchersMap || {},
work_schedule: {
ronen: ws.ronen ? encodeWorkScheduleForWire(ws.ronen, 'ronen') : {},
adi: ws.adi ? encodeWorkScheduleForWire(ws.adi, 'adi') : {},
shared: ws.shared ? encodeSharedScheduleForWire(ws.shared) : {}
}
};
};
CloudSyncEngine.prototype.maybeWriteDailySnapshot = async function () {
if (!this.base || this.app.cloudStatus !== 'online') return;
const today = todayISO(0);
try { if (localStorage.getItem(SNAPSHOT_TS_KEY) === today) return; } catch {}
const totalCount =
Object.keys(this.app.tasksMap || {}).length +
Object.keys(this.app.expensesMap || {}).length +
Object.keys(this.app.shoppingMap || {}).length +
Object.keys(this.app.eventsMap || {}).length +
Object.keys(this.app.tripsMap || {}).length;
if (totalCount === 0 || (hasOnlySeedTasksLocal(this.app.tasksMap) && totalCount <= 2)) return;
const snapBase = `${this.base}_snapshots`;
try {
const prevRes = await fetchWithTimeout(`${snapBase}/latest.json`, {}, 6000);
if (prevRes && prevRes.ok) {
const prevSnap = await prevRes.json();
if (prevSnap && typeof prevSnap === 'object' && String(prevSnap.savedAt || '').slice(0, 10) !== today) {
await fetchWithTimeout(`${snapBase}/prev.json`, {
method: 'PUT',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify(prevSnap)
}, 8000);
}
}
const payload = this.buildWireSafeSnapshotPayload();
const putRes = await fetchWithTimeout(`${snapBase}/latest.json`, {
method: 'PUT',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify(payload)
}, 10000);
if (putRes && putRes.ok) {
try { localStorage.setItem(SNAPSHOT_TS_KEY, today); } catch {}
if (app._v70Stats) app._v70Stats.rollingSnapshotsWritten++;
if (this.app._v72SawLegacyHotKeys) {
let auditMigratedOk = true;
const existingAudit = this.app.auditMap || {};
if (Object.keys(existingAudit).length > 0) {
auditMigratedOk = false;
try {
const migAudRes = await fetchWithTimeout(`${this.base}_audit.json`, {
method: 'PATCH',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify(existingAudit)
}, 7000);
if (migAudRes && migAudRes.ok) auditMigratedOk = true;
} catch {}
}
const cleanPatch = auditMigratedOk ? { snapshots: null, audit: null } : { snapshots: null };
const cleanRes = await fetchWithTimeout(`${this.base}.json`, {
method: 'PATCH',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify(cleanPatch)
}, 7000);
if (cleanRes && cleanRes.ok && auditMigratedOk) {
this.app._v72SawLegacyHotKeys = false;
}
}
}
} catch {}
};
CloudSyncEngine.prototype.computeHotColdArchiveDiff = function (today = todayISO(0)) {
const taskCutoff = addDaysISO(today, -ARCHIVE_TASK_DAYS);
const archivePatch = {};
const hotDeletePatch = {};
const prunedIds = { tasks: [], trips: [], trip_expenses: [] };
let count = 0;
for (const [id, t] of Object.entries(this.app.tasksMap || {})) {
if (!t || !t.done) continue;
const stamp = String(t.completedAt || t.updatedAt || '').slice(0, 10);
if (stamp && stamp < taskCutoff) {
archivePatch[`tasks/${id}`] = t;
hotDeletePatch[`tasks/${id}`] = null;
prunedIds.tasks.push(id);
count++;
}
}
const archivedTripIds = new Set();
for (const [id, tr] of Object.entries(this.app.tripsMap || {})) {
if (tr && tr.status === 'archived' && !tr._keepHot) {
archivedTripIds.add(id);
archivePatch[`trips/${id}`] = tr;
hotDeletePatch[`trips/${id}`] = null;
prunedIds.trips.push(id);
count++;
}
}
if (archivedTripIds.size) {
for (const [eid, te] of Object.entries(this.app.tripExpensesMap || {})) {
if (te && archivedTripIds.has(te.tripId)) {
archivePatch[`trip_expenses/${eid}`] = te;
hotDeletePatch[`trip_expenses/${eid}`] = null;
prunedIds.trip_expenses.push(eid);
count++;
}
}
}
return { archivePatch, hotDeletePatch, prunedIds, count };
};
CloudSyncEngine.prototype.runHotColdArchive = async function (force = false) {
if (!this.base || this.app.cloudStatus !== 'online') return { archived: 0 };
const today = todayISO(0);
try { if (!force && localStorage.getItem(ARCHIVE_TS_KEY) === today) return { archived: 0 }; } catch {}
const { archivePatch, hotDeletePatch, prunedIds, count } = this.computeHotColdArchiveDiff(today);
if (!count) {
try { localStorage.setItem(ARCHIVE_TS_KEY, today); } catch {}
return { archived: 0 };
}
try {
const archRes = await fetchWithTimeout(`${this.base}_archive.json`, {
method: 'PATCH',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify(archivePatch)
}, 10000);
if (!archRes || !archRes.ok) return { archived: 0, error: 'archive_write_failed' };
const delRes = await fetchWithTimeout(`${this.base}.json`, {
method: 'PATCH',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify(hotDeletePatch)
}, 10000);
if (delRes && delRes.ok) {
const dirtyCols = [];
if (prunedIds.tasks.length) {
prunedIds.tasks.forEach(id => delete this.app.tasksMap[id]);
dirtyCols.push('tasks');
}
if (prunedIds.trips.length) {
prunedIds.trips.forEach(id => delete this.app.tripsMap[id]);
dirtyCols.push('trips');
}
if (prunedIds.trip_expenses.length) {
prunedIds.trip_expenses.forEach(id => delete this.app.tripExpensesMap[id]);
dirtyCols.push('trip_expenses');
}
if (dirtyCols.length) {
this.app.saveLocal?.(...dirtyCols);
this.app.renderMainPreservingFocus?.();
}
try { localStorage.setItem(ARCHIVE_TS_KEY, today); } catch {}
return { archived: count };
}
} catch {}
return { archived: 0 };
};
CloudSyncEngine.prototype.loadCloudArchive = async function (col = '') {
if (!this.base) return {};
const url = col ? `${this.base}_archive/${encodeURIComponent(col)}.json` : `${this.base}_archive.json`;
try {
const res = await fetchWithTimeout(url, {}, 8000);
if (res && res.ok) return (await res.json()) || {};
} catch {}
return {};
};
CloudSyncEngine.prototype.deferredWrite = function (col, id, data, delayMs = DEFERRED_COMMIT_MS) {
const key = `${col}/${id}`;
const existing = this._deferredMap.get(key);
if (existing && existing.timer) clearTimeout(existing.timer);
const timer = setTimeout(() => this.flushDeferredKey(key, false), delayMs);
this._deferredMap.set(key, { col, id, data, timer });
telemetry.recordDeferredCommit();
return Promise.resolve(true);
};
CloudSyncEngine.prototype.cancelDeferredKey = function (col, id) {
const key = `${col}/${id}`;
const existing = this._deferredMap.get(key);
if (existing) {
if (existing.timer) clearTimeout(existing.timer);
this._deferredMap.delete(key);
return true;
}
return false;
};
CloudSyncEngine.prototype.flushDeferredKey = function (key, useKeepalive = false) {
const entry = this._deferredMap.get(key);
if (!entry) return Promise.resolve(false);
if (entry.timer) clearTimeout(entry.timer);
this._deferredMap.delete(key);
let latestData = entry.data;
if (entry.col === 'tasks') {
const live = this.app?.tasksMap?.[entry.id];
if (!live) return Promise.resolve(false);
latestData = live;
}
const p = origProtoAtomicWrite.call(this, entry.col, entry.id, latestData);
if (useKeepalive && this.flushCoalescedWrites) this.flushCoalescedWrites(true);
return p;
};
CloudSyncEngine.prototype.flushAllDeferred = function (useKeepalive = false) {
const keys = Array.from(this._deferredMap.keys());
keys.forEach(k => this.flushDeferredKey(k, useKeepalive));
};
CloudSyncEngine.prototype.atomicPatch = async function (col, id, partialFields = {}) {
if (!this.base || !col || !id || !partialFields || !Object.keys(partialFields).length) {
return { ok: false, reason: 'invalid_args' };
}
if (this.app.cloudStatus === 'auth_error') {
return { ok: false, reason: 'auth_error' };
}
const key = `${col}/${id}`;
const body = { ...partialFields, updatedAt: partialFields.updatedAt || new Date().toISOString() };
this.markLocalWrite?.(col, id, body.updatedAt);
if (this.inFlightWrites) {
this.inFlightWrites.set(key, { col, id, data: this.app?.tasksMap?.[id] || body, ts: Date.now() });
}
try {
const res = await fetchWithTimeout(`${this.base}/${encodeURIComponent(col)}/${encodeURIComponent(id)}.json`, {
method: 'PATCH',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify(body)
}, 8500);
if (this.isAuthStatus?.(res.status)) {
let realAuthFail = false;
try {
const probe = await fetchWithTimeout(`${this.base}.json?shallow=true`, {}, 4500);
if (probe && this.isAuthStatus?.(probe.status)) realAuthFail = true;
} catch {}
if (realAuthFail) {
this.handleAuthFailure?.();
return { ok: false, reason: 'auth_error' };
}
return { ok: false, reason: 'validation_rejected' };
}
if (res && res.ok) {
telemetry.recordFieldPatch();
return { ok: true, reason: '' };
}
return { ok: false, reason: 'http_error' };
} catch {
return { ok: false, reason: 'network_error' };
} finally {
if (this.inFlightWrites) this.inFlightWrites.delete(key);
}
};
const prevSaveTaskV72 = Proto.saveTask;
if (typeof prevSaveTaskV72 === 'function') {
Proto.saveTask = function (task, verb = 'עדכן/ה משימה') {
const prev = task?.id ? this.tasksMap?.[task.id] : null;
const keys = getAllSavedAIKeys(this);
const hasAi = Boolean(keys.groq || keys.gemini || keys.openrouter || getEdgeConfig());
if (prev && verb === 'טיוב חכם (AI)' && !cloud._deferredMap.has(`tasks/${prev.id}`) && cloud.base) {
const diff = {};
for (const f of ['title', 'category', 'dueDate', 'dueTime', 'assignee', 'priority', 'estimatedBudget']) {
if (task[f] !== undefined && task[f] !== prev[f] && !app.isFieldUserDirty('tasks', prev.id, f)) {
diff[f] = task[f];
}
}
if (Object.keys(diff).length) {
const nowIso = new Date().toISOString();
const merged = { ...prev, ...diff, updatedAt: nowIso };
this.tasksMap[prev.id] = merged;
this.saveLocal('tasks');
this.renderMainPreservingFocus();
this.refreshPeekIfOpen();
cloud.atomicPatch('tasks', prev.id, { ...diff, updatedAt: nowIso }).then(res => {
if (!res?.ok && res?.reason !== 'validation_rejected' && res?.reason !== 'auth_error' && this.tasksMap?.[prev.id]) {
cloud.atomicWrite('tasks', prev.id, this.tasksMap[prev.id]);
}
});
return;
}
}
const isBrandNewAmbiguous = !prev && hasAi && verb !== 'הוסיף/ה משימה (פיצול)' && task?.title &&
!computeLocalTaskConfidence(task.title, task, 'typed').skipAI;
if (isBrandNewAmbiguous && cloud.base) {
const hadOwn = Object.prototype.hasOwnProperty.call(cloud, 'atomicWrite');
const origAtomic = cloud.atomicWrite;
cloud.atomicWrite = function (c, id, data) {
if (c === 'tasks' && data && data.id) {
return cloud.deferredWrite(c, id, data, DEFERRED_COMMIT_MS);
}
return origProtoAtomicWrite.call(this, c, id, data);
};
try {
return prevSaveTaskV72.call(this, task, verb);
} finally {
if (hadOwn) cloud.atomicWrite = origAtomic;
else delete cloud.atomicWrite;
}
}
if (task?.id && cloud._deferredMap.has(`tasks/${task.id}`)) {
cloud.cancelDeferredKey('tasks', task.id);
}
return prevSaveTaskV72.call(this, task, verb);
};
}
const prevBgRefineV72 = Proto.runBackgroundTaskRefine;
if (typeof prevBgRefineV72 === 'function') {
Proto.runBackgroundTaskRefine = async function (taskId, rawText, touched = {}) {
const keys = getAllSavedAIKeys(this);
const hasAi = Boolean(keys.groq || keys.gemini || keys.openrouter || getEdgeConfig());
const task = this.tasksMap?.[taskId];
if (!task || !hasAi) {
cloud.flushDeferredKey(`tasks/${taskId}`, false);
return prevBgRefineV72.call(this, taskId, rawText, touched);
}
const gate = computeLocalTaskConfidence(rawText || task.title, task, 'typed');
if (gate.skipAI && Object.keys(touched || {}).length === 0) {
telemetry.recordGateSkip();
cloud.flushDeferredKey(`tasks/${taskId}`, false);
return;
}
try {
return await prevBgRefineV72.call(this, taskId, rawText, touched);
} finally {
cloud.flushDeferredKey(`tasks/${taskId}`, false);
}
};
}
const flushDeferredOnExit = () => cloud.flushAllDeferred(true);
if (typeof window !== 'undefined') {
window.addEventListener('pagehide', flushDeferredOnExit);
}
if (typeof document !== 'undefined') {
document.addEventListener('visibilitychange', () => {
if (document.visibilityState === 'hidden') flushDeferredOnExit();
});
}
const auditSig = (m = {}) => {
const vals = Object.values(m || {});
let maxTs = 0;
for (const v of vals) { if (v?.ts > maxTs) maxTs = v.ts; }
return `${vals.length}:${maxTs}`;
};
const refreshAuditIfNeeded = (force = false) => {
if (!cloud.base) return;
const prevSig = auditSig(app.auditMap);
cloud.loadLazyAudit(force).then((nextMap) => {
if (auditSig(nextMap) !== prevSig && (app.sheet === 'audit' || app.sheet === 'tools')) {
app.renderSheet();
}
}).catch(() => {});
};
const prevRenderSheetV72 = Proto.renderSheet;
if (typeof prevRenderSheetV72 === 'function') {
Proto.renderSheet = function (...args) {
if (this.sheet === 'v72-cloud-archive') {
const root = document.getElementById('sheet-root');
if (root) {
root.innerHTML = `<div id="sheet-backdrop" class="sheet-backdrop"><div class="sheet-panel">${this.buildV72ArchiveSheet()}</div></div>`;
}
this.syncBodyScrollLock();
document.documentElement.classList.remove('is-peeking-hold');
return;
}
const out = prevRenderSheetV72.apply(this, args);
if ((this.sheet === 'audit' || (this.sheet === 'tools' && this.toolsTab === 'advanced')) && cloud.base) {
refreshAuditIfNeeded(false);
}
return out;
};
}
Proto.buildV72ArchiveSheet = function () {
const data = this._v72ArchiveCache;
const tasks = data?.tasks ? Object.values(data.tasks).filter(Boolean) : [];
const trips = data?.trips ? Object.values(data.trips).filter(Boolean) : [];
return `
        <div class="sheet-head">
          <strong style="font-size:16px">📦 ארכיון ענן קר (_archive)</strong>
          <button type="button" data-act="close-sheet" class="close-btn">✕</button>
        </div>
        <div style="font-size:12px;color:var(--text-2);line-height:1.45">
          משימות שהושלמו מעל ${ARCHIVE_TASK_DAYS} יום וטיולים בארכיון נשמרים כאן כדי לשמור על חיבור SSE זריז. הוצאות הבית <strong>לעולם אינן</strong> מועברות לארכיון כדי לשמור על מאזן זוגי מדויק.
        </div>
        ${!data ? '<div style="text-align:center;padding:20px;color:var(--text-2);font-weight:800">⏳ טוען ארכיון מ-Firebase...</div>' : `
          <div class="stack-sm">
            <span class="lbl">✅ משימות בארכיון (${tasks.length}${tasks.length > 25 ? ' — מוצגות 25 אחרונות' : ''})</span>
            ${tasks.length ? tasks.slice(0, 25).map(t => `
              <div class="peek-item">
                <div style="min-width:0;flex:1">
                  <div class="truncate" style="font-weight:800">${esc(t.title)}</div>
                  <div style="font-size:11px;color:var(--text-2)">${esc(String(t.completedAt || t.updatedAt || '').slice(0, 10))}</div>
                </div>
                <button type="button" data-act="v72-restore-arch-task" data-id="${esc(t.id)}" class="mini-act indigo">↺ שחזר</button>
              </div>
            `).join('') : '<div style="font-size:12px;color:var(--text-3);padding:4px">אין משימות בארכיון כרגע.</div>'}
          </div>
          <div class="stack-sm">
            <span class="lbl">✈️ טיולים בארכיון (${trips.length})</span>
            ${trips.length ? trips.slice(0, 15).map(tr => `
              <div class="peek-item">
                <div style="min-width:0;flex:1">
                  <div class="truncate" style="font-weight:800">✈️ ${esc(tr.name || 'טיול')}</div>
                  <div style="font-size:11px;color:var(--text-2)">${esc(tr.startDate || '')}${tr.endDate ? ` – ${esc(tr.endDate)}` : ''}</div>
                </div>
                <button type="button" data-act="v72-restore-arch-trip" data-id="${esc(tr.id)}" class="mini-act indigo">↺ שחזר</button>
              </div>
            `).join('') : '<div style="font-size:12px;color:var(--text-3);padding:4px">אין טיולים בארכיון כרגע.</div>'}
          </div>
        `}
        <button type="button" data-act="v72-run-archive" class="btn-soft" style="width:100%;padding:10px;font-weight:800">🧹 הפעל ארכוב קר עכשיו</button>
      `;
};
setTimeout(() => {
if (app.cloudStatus === 'online') cloud.runHotColdArchive(false).catch(() => {});
}, 12000);
const prevBuildTools = Proto.buildToolsSheet;
if (typeof prevBuildTools === 'function') {
Proto.buildToolsSheet = function (...args) {
let html = prevBuildTools.apply(this, args);
if (this.toolsTab === 'advanced') {
const s = telemetry.summary();
const edge = getEdgeConfig();
const edgeTag = edge ? '🟢 Edge' : '⚪ Direct';
const strip = `<div class="dev-status-strip" style="margin-top:4px;font-size:10.5px;opacity:.92"><span>🚀 v${V72_VERSION} ${edgeTag}</span><span>•</span><span>Groq p50: ${s.groqP50}ms</span><span>•</span><span>Gemini p50: ${s.geminiP50}ms</span><span>•</span><span>הסכמה: ${s.agreementPct}%</span><span>•</span><span>Gate Skips: ${s.gateSkips}</span></div>`;
const cbPill = (prov, label) => {
const st = cb.getStatus(prov);
const isOpen = st === 'OPEN';
const stHeb = isOpen ? '🔴 מושהה' : (st === 'HALF-OPEN' ? '🟡 בדיקה' : '🟢 תקין');
return `<span class="v72-cb-pill ${isOpen ? 'is-open' : 'is-ok'}" title="Circuit Breaker: ${st}">${label}: ${stHeb}</span>`;
};
const edgeAccordion = `
            <details class="acc-box" ${edge ? 'open' : ''}>
              <summary>🌐 שער Cloudflare Edge, בקרת AI וארכיון (v7.5.1) <span class="v73-edge-badge ${edge ? 'is-on' : ''}">${edge ? '🟢 פעיל' : '⚪ Direct'}</span></summary>
              <div class="acc-body">
                <div style="font-size:11.5px;color:var(--text-2);line-height:1.45">
                  חיבור אופציונלי ל-Cloudflare Worker בתל אביב (~15ms): מאיץ AI מקבילי, סריקת שוברים מרוכזת ו-Apple Pay Webhook בלי לחשוף מפתחות בדפדפן.
                </div>
                <label>
                  <span class="lbl">כתובת Worker URL</span>
                  <input type="url" id="v72-edge-url" dir="ltr" value="${esc(edge?.url || '')}" placeholder="https://pulse-duo-edge.yourname.workers.dev" class="field field-sm mono" autocomplete="off" />
                </label>
                <label>
                  <span class="lbl">סיסמת גישה (PULSE_EDGE_TOKEN)</span>
                  <input type="password" id="v72-edge-token" dir="ltr" value="${esc(edge?.token || '')}" placeholder="הדבק את הטוקן מ-Cloudflare" class="field field-sm mono" autocomplete="off" />
                </label>
                <div class="grid-2">
                  <button type="button" data-act="v72-save-edge" class="btn-primary" style="font-size:12px;padding:9px">💾 שמור ובדוק (/health)</button>
                  <button type="button" data-act="v72-clear-edge" class="btn-soft" style="font-size:12px;padding:9px">📱 נתק (חזור ל-Direct)</button>
                </div>
                <button type="button" data-act="v74-copy-ical" class="btn-soft" style="font-size:12px;padding:8px;width:100%">📅 העתק קישור מנוי ליומן האייפון (.ics)</button>
                <div class="v72-edge-cb-row">
                  ${cbPill('groq', 'Groq')}
                  ${cbPill('gemini', 'Gemini')}
                  ${cbPill('openrouter', 'OpenRouter')}
                  <button type="button" data-act="v72-reset-cb" class="mini-act indigo" style="margin-inline-start:auto">🔄 אפס מפסקים</button>
                </div>
                <div class="grid-2">
                  <button type="button" data-act="v72-view-archive" class="btn-soft" style="font-size:12px;padding:9px">📦 צפה בארכיון ענן</button>
                  <button type="button" data-act="v72-run-archive" class="btn-soft" style="font-size:12px;padding:9px">🧹 הרץ ארכוב קר</button>
                </div>
              </div>
            </details>
          `;
html = html.replace('<div class="tool-grid">', `${strip}${edgeAccordion}<div class="tool-grid">`);
}
return html;
};
}
if (typeof document !== 'undefined' && !window._v72ClickBound) {
window._v72ClickBound = true;
document.addEventListener('click', (ev) => {
const btn = ev.target?.closest?.('[data-act]');
if (!btn) return;
const act = btn.dataset.act;
if (act === 'toggle-tools-audit' || (act === 'tools-tab' && btn.dataset.val === 'advanced')) {
refreshAuditIfNeeded(true);
return;
}
if (act === 'v72-open-batch-vouchers') {
ev.preventDefault();
ev.stopImmediatePropagation();
app.openBatchVoucherScanner();
return;
}
if (act === 'v73-open-batch-receipts') {
ev.preventDefault();
ev.stopImmediatePropagation();
app.openBatchTravelReceiptsScanner();
return;
}
if (act === 'v73-open-travel-passes') {
ev.preventDefault();
ev.stopPropagation();
app.userNavigated = true;
app.voucherFilterExpiry = 'travel_pass';
app.tab = 'vouchers';
app.renderHeader?.();
app.renderMain?.();
app.renderNav?.();
return;
}
if (act === 'v72-save-edge') {
ev.preventDefault();
ev.stopImmediatePropagation();
const url = (document.getElementById('v72-edge-url')?.value || '').trim().replace(/\/$/, '');
const token = (document.getElementById('v72-edge-token')?.value || '').trim();
if (!url || !/^https?:\/\//i.test(url)) {
app.toast?.('הזן כתובת Worker תקינה (https://...)', 'amber');
return;
}
app.setEdgeGateway(url, token);
app.toast?.('⏳ בודק חיבור וטוקן מול שער Cloudflare Edge...', 'indigo');
fetchWithTimeout(`${url}/health`, {
headers: token ? { Authorization: `Bearer ${token}` } : {}
}, 6000)
.then(async (res) => {
if (!res.ok) throw new Error(`HTTP ${res.status}`);
const data = await res.json();
app.renderSheet?.();
if (data.authValid === false) {
app.toast?.(`⚠️ השער זמין (${data.colo || 'OK'}), אך PULSE_EDGE_TOKEN שגוי! בדוק את הסיסמה`, 'rose', null, 7500);
} else {
app.toast?.(`🌐 מחובר ומאומת לשער Edge (${data.colo || 'OK'} • v${data.version || V72_VERSION})!`, 'emerald');
}
})
.catch(() => {
app.renderSheet?.();
app.toast?.('⚠️ נשמר, אך בדיקת /health נכשלה — ודא שה-Worker פרוס', 'amber');
});
return;
}
if (act === 'v72-clear-edge') {
ev.preventDefault();
ev.stopImmediatePropagation();
app.setEdgeGateway('', '');
app.renderSheet?.();
app.toast?.('📱 שער Edge נותק — האפליקציה עובדת ב-Client-Direct', 'indigo');
return;
}
if (act === 'v72-reset-cb') {
ev.preventDefault();
ev.stopImmediatePropagation();
cb.reset();
app.renderSheet?.();
app.toast?.('🔄 כל מפסקי ה-AI אופסו למצב תקין', 'emerald');
return;
}
if (act === 'v72-run-archive') {
ev.preventDefault();
ev.stopImmediatePropagation();
app.toast?.('🧹 מריץ ארכוב קר למשימות ישנות וטיולים בארכיון...', 'indigo');
cloud.runHotColdArchive(true).then(res => {
if (res?.archived > 0) {
app.toast?.(`📦 הועברו ${res.archived} פריטים לארכיון הענן (_archive)`, 'emerald');
} else if (res?.error) {
app.toast?.('⚠️ שגיאה בכתיבה ל-_archive — ודא ש-Firebase Rules מעודכנים', 'rose');
} else {
app.toast?.('✨ אין פריטים ישנים להעברה כרגע (המסד כבר רזה)', 'emerald');
}
});
return;
}
if (act === 'v72-view-archive') {
ev.preventDefault();
ev.stopImmediatePropagation();
app._v72ArchiveCache = null;
app.sheet = 'v72-cloud-archive';
app.renderSheet();
cloud.loadCloudArchive('').then(data => {
app._v72ArchiveCache = data || {};
if (app.sheet === 'v72-cloud-archive') app.renderSheet();
}).catch(() => {
app._v72ArchiveCache = {};
if (app.sheet === 'v72-cloud-archive') app.renderSheet();
});
return;
}
if (act === 'v72-restore-arch-task') {
ev.preventDefault();
ev.stopImmediatePropagation();
const tid = btn.dataset.id;
const t = app._v72ArchiveCache?.tasks?.[tid];
if (!tid || !t) return;
const restored = safeNormTask({ ...t, id: tid, done: false, updatedAt: new Date().toISOString() }, app.user);
app.tasksMap[restored.id] = restored;
app.logAudit?.('שחזר/ה משימה מהארכיון', restored.title);
app.saveLocal('tasks', 'audit');
cloud.atomicWrite('tasks', restored.id, restored);
if (cloud.base) {
fetchWithTimeout(`${cloud.base}_archive/tasks/${encodeURIComponent(tid)}.json`, { method: 'DELETE' }, 7000).catch(() => {});
}
delete app._v72ArchiveCache.tasks[tid];
app.renderSheet();
app.renderMainPreservingFocus?.();
app.toast?.(`↺ המשימה "${restored.title}" שוחזרה מהארכיון`, 'emerald');
return;
}
if (act === 'v72-restore-arch-trip') {
ev.preventDefault();
ev.stopImmediatePropagation();
const trId = btn.dataset.id;
const tr = app._v72ArchiveCache?.trips?.[trId];
if (!trId || !tr) return;
const nowIso = new Date().toISOString();
const restoredTrip = { ...tr, id: trId, _keepHot: true, updatedAt: nowIso };
app.tripsMap[trId] = restoredTrip;
cloud.atomicWrite('trips', trId, restoredTrip);
const archExps = app._v72ArchiveCache?.trip_expenses || {};
const delPatch = { [`trips/${trId}`]: null };
let expCount = 0;
for (const [eid, te] of Object.entries(archExps)) {
if (te && te.tripId === trId) {
app.tripExpensesMap[eid] = te;
cloud.atomicWrite('trip_expenses', eid, te);
delPatch[`trip_expenses/${eid}`] = null;
delete archExps[eid];
expCount++;
}
}
app.logAudit?.('שחזר/ה טיול מהארכיון', `${restoredTrip.name || 'טיול'} (${expCount} הוצאות)`);
app.saveLocal('trips', 'trip_expenses', 'audit');
if (cloud.base) {
fetchWithTimeout(`${cloud.base}_archive.json`, {
method: 'PATCH',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify(delPatch)
}, 8000).catch(() => {});
}
delete app._v72ArchiveCache.trips[trId];
app.renderSheet();
app.renderHeader?.();
app.renderMainPreservingFocus?.();
app.toast?.(`↺ הטיול "${restoredTrip.name || 'טיול'}" שוחזר (${expCount} הוצאות)`, 'emerald');
return;
}
}, true);
}
}
app.openBatchVoucherScanner = async () => {
try {
const mod = await import('./v72-batch-vouchers.js?v=7.5.1');
return mod.openBatchVoucherModal(app);
} catch (err) {
app.toast?.('שגיאה בטעינת סורק באץ׳ השוברים', 'rose');
console.error('[v7.3 batch-vouchers]', err);
}
};
app.openBatchTravelReceiptsScanner = async () => {
try {
const mod = await import('./v72-batch-vouchers.js?v=7.5.1');
return mod.openBatchTravelReceiptsModal(app);
} catch (err) {
app.toast?.('שגיאה בטעינת סורק קבלות חו״ל', 'rose');
console.error('[v7.3 travel-receipts]', err);
}
};
app.getV72Rules = () => buildV72FirebaseRules(app.cloudSecret || '');
app.runV72SmokeAudit = async () => {
const checks = [];
const assert = (name, ok, detail = '') => checks.push({ name, pass: Boolean(ok), detail });
const g1 = computeLocalTaskConfidence('למחר ב-19:00 להכין אוכל @עדי', null, 'typed');
assert('V72_1_ConfidenceGateSkip', g1.skipAI && g1.anchors.explicitDate && g1.anchors.explicitTime && g1.anchors.explicitAssignee, `score=${g1.score}`);
const g2 = computeLocalTaskConfidence('מאמי תארגני שנעבור על החוזה וגם להזמין שקיות ברביעי בעוד שבועיים', null, 'typed');
assert('V72_2_ConfidenceGateParallel', !g2.skipAI && g2.score < 90, `score=${g2.score}`);
const arb1 = arbitrateTaskResults({
rawText: 'מחר ב-19:00 @עדי',
local: { title: 'לדבר עם הרב', dueTime: '19:00', assignee: 'adi', category: 'wedding' },
groq: { title: 'לדבר עם הרב', dueTime: '20:00', assignee: 'ronen', category: 'invalid_cat' },
gemini: { title: 'לדבר עם הרב', dueTime: '21:00', assignee: 'both', category: 'wedding' },
anchors: { explicitTime: true, explicitAssignee: true }
});
assert('V72_3_AnchorLockAndEnumGuard', arb1.merged.dueTime === '19:00' && arb1.merged.assignee === 'adi' && arb1.merged.category === 'wedding', 'anchors & enums safe');
const arb2 = arbitrateTaskResults({
rawText: 'לדבר עם הצלם ולהזמין מובה',
local: { title: 'לדבר עם הצלם ולהזמין מובה' },
groq: { split: false, title: 'לדבר עם הצלם ולהזמין מובה' },
gemini: { split: true, tasks: [{ title: 'לדבר עם הצלם' }, { title: 'להזמין מובה' }] }
});
assert('V72_4_SplitConflictSafeChip', !arb2.autoSplit && Array.isArray(arb2.splitSuggested) && arb2.splitSuggested.length === 2, 'split chip queued');
const tmpCb = new ProviderCircuitBreaker();
tmpCb.reset('__test__');
tmpCb.recordFailure('__test__', { status: 429, message: 'rate limit' });
tmpCb.recordFailure('__test__', { status: 429, message: 'rate limit' });
const opened = !tmpCb.canRequest('__test__') && tmpCb.getStatus('__test__') === 'OPEN';
tmpCb.reset('__test__');
assert('V72_5_CircuitBreakerTrip', opened, '2x429 trips OPEN');
let rulesOk = false;
try {
const r = JSON.parse(buildV72FirebaseRules('a'.repeat(40)));
const expectedKey = `ronen_adi_v4_${'a'.repeat(32)}`;
rulesOk = Boolean(
r.rules[expectedKey] &&
r.rules[`${expectedKey}_media`] &&
r.rules[`${expectedKey}_snapshots`] &&
r.rules[`${expectedKey}_audit`] &&
r.rules[`${expectedKey}_archive`] &&
r.rules[expectedKey]['.write'] === 'newData.exists()'
);
} catch {}
assert('V72_6_HardenedRulesAll5Paths', rulesOk, '5 sibling roots + 32-char secret + non-null guard');
const snapPayload = cloud?.buildWireSafeSnapshotPayload ? cloud.buildWireSafeSnapshotPayload() : null;
const snapWireOk = Boolean(snapPayload && snapPayload.work_schedule && typeof snapPayload.work_schedule === 'object');
assert('V72_7_ParallelCallAndWireSnapshot', Boolean(FastAIEngine.call?._v72Parallel) && snapWireOk, 'FastAIEngine.call parallel + wire snapshot');
let archiveSafe = false;
if (cloud?.computeHotColdArchiveDiff) {
const diff = cloud.computeHotColdArchiveDiff(todayISO(0));
const touchesExpenses = Object.keys(diff.hotDeletePatch || {}).some(k => k.startsWith('expenses/'));
archiveSafe = !touchesExpenses && Array.isArray(diff.prunedIds?.tasks);
}
assert('V72_8_ExpensesArchiveImmune', archiveSafe, 'home expenses immune + local prune list ready');
let batchPass = false;
let batchDetail = 'failed';
try {
const bm = await import('./v72-batch-vouchers.js?v=7.5.1');
const bt = bm.runBatchVoucherSelfTest(app);
batchPass = bt.pass;
batchDetail = `count=${bt.count} club=${bt.clubFixed} exp=${bt.dateRescued} dup=${bt.dupCaught} distinctTickets=${bt.distinctCodesKept}`;
} catch (e) {
batchDetail = String(e?.message || 'import_err');
}
assert('V72_9_BatchVouchersAndKeysReady', batchPass, batchDetail);
let swOk = true;
let cacheList = [];
if (typeof window !== 'undefined' && 'caches' in window) {
cacheList = await caches.keys();
swOk = cacheList.some(k => k.includes('7.5.1'));
}
assert('V72_10_SwCacheV732Active', swOk, cacheList.join(', '));
const seedCheck = hasOnlySeedTasksLocal({ welcome_rabbi: { id: 'welcome_rabbi' }, welcome_tami4: { id: 'welcome_tami4' } }) &&
!hasOnlySeedTasksLocal({ welcome_rabbi: { id: 'welcome_rabbi' }, t_real: { id: 't_real' } });
assert('V72_11_RealSeedGuardVerified', seedCheck, 'welcome_rabbi & welcome_tami4 guarded');
const wiredOk = typeof app.setEdgeGateway === 'function' &&
typeof app.getEdgeGateway === 'function' &&
typeof cloud?.deferredWrite === 'function' &&
typeof cloud?.atomicPatch === 'function';
assert('V72_12_EdgeUiAndDeferredPatchWired', wiredOk, 'Edge UI + deferredWrite + atomicPatch active');
const g3 = computeLocalTaskConfidence('בערב חומרי יצירה שוקו סופגניות', null, 'typed');
assert('V72_13_CommaFreeListNotSkipped', !g3.skipAI && g3.score < 90, `score=${g3.score}`);
const tmpCb2 = new ProviderCircuitBreaker();
tmpCb2.reset('__to__');
tmpCb2.recordFailure('__to__', { isExternalAbort: true, name: 'AbortError' });
tmpCb2.recordFailure('__to__', { isExternalAbort: true, name: 'AbortError' });
const extSafe = tmpCb2.getStatus('__to__') === 'CLOSED';
tmpCb2.recordFailure('__to__', { isTimeout: true, name: 'TimeoutError' });
tmpCb2.recordFailure('__to__', { isTimeout: true, name: 'TimeoutError' });
const timeoutTrips = tmpCb2.getStatus('__to__') === 'OPEN';
tmpCb2.reset('__to__');
assert('V72_14_TimeoutTripsCircuitBreaker', extSafe && timeoutTrips, 'extAbort=CLOSED, 2xTimeout=OPEN');
let recPass = false;
let recDetail = 'failed';
try {
const bm = await import('./v72-batch-vouchers.js?v=7.5.1');
const rt = bm.runBatchTravelReceiptSelfTest();
recPass = rt.pass;
recDetail = `receipts=${rt.count} eu1250=${rt.euroThousandsOk} us1250=${rt.usThousandsOk}`;
} catch (e) { recDetail = String(e?.message || 'err'); }
assert('V73_15_TravelReceiptBatchSelfTest', recPass, recDetail);
assert('V73_16_TravelSuperchargeHooksWired', typeof app.openBatchTravelReceiptsScanner === 'function', 'receipt scanner ready');
assert('V73_17_VoiceFastPreviewReady', typeof showVoicePreviewPill === 'function' && typeof hideVoicePreviewPill === 'function', 'preview pill + finally cleanup ready');
assert('V73_18_SheetDragDismissBound', typeof window === 'undefined' || Boolean(window._v73SheetDragBound), 'pull-to-dismiss active');
assert('V73_19_ArchiveAndTravelPassReady', typeof app.buildV72ArchiveSheet === 'function' && typeof app.buildHomeView === 'function', 'archive + home bar wired');
assert('V73_20_VersionV732Synced', V72_VERSION === '7.5.1', `v=${V72_VERSION}`);
let amtEdgeOk = false;
let expiryLineOk = false;
try {
const bm = await import('./v72-batch-vouchers.js?v=7.5.1');
amtEdgeOk = bm.parseReceiptAmount('1.250,50') === 1250.5 &&
bm.parseReceiptAmount('1,250.50') === 1250.5 &&
bm.parseReceiptAmount('48,50') === 48.5 &&
bm.parseReceiptAmount('1,250') === 1250 &&
bm.parseReceiptAmount('€ 0') === 0;
const exArr = bm.normalizeVoucherArray({ vouchers: [{ merchant: 'קפה גרג', amount: 100, code: 'AB1234', expiryDate: '' }], expiryLine: 'בתוקף עד 31/12/2027' });
expiryLineOk = exArr[0]?.expiryDate === '2027-12-31' && bm.EDGE_BATCH_CONCURRENCY === 3;
} catch {}
assert('V73_21_IntlAmountParserEdgeCases', amtEdgeOk, '1.250,50 & 1,250.50 & 48,50 & 1,250 OK');
let wkOk = false;
try {
const html = app.buildWeeklySummarySheet ? app.buildWeeklySummarySheet() : '';
wkOk = Boolean(html) && !html.includes('NaN');
} catch {}
assert('V73_22_WeeklySummaryNaNImmune', wkOk, '0 NaN in summary sheet');
let hubBatchOk = false;
try {
const hubHtml = app.buildHubView ? app.buildHubView() : '';
hubBatchOk = Boolean(
typeof app._recordEdgeVisionTelemetry === 'function' &&
expiryLineOk &&
(app.hubTiles?.vouchers === false || (hubHtml.includes('v72-open-batch-vouchers') && hubHtml.includes('v731-cta-split')))
);
} catch {}
assert('V731_23_HomeTileBatchAndFastEdgeReady', hubBatchOk, 'home batch tile + expiryLine + edge telemetry ready');
let v732HardeningOk = false;
try {
const bm2 = await import('./v72-batch-vouchers.js?v=7.5.1');
const euSingleThousands = bm2.parseReceiptAmount('1.250') === 1250 && bm2.parseReceiptAmount('15.000') === 15000 && bm2.parseReceiptAmount('0.125') === 0.13;
const vchCommaAmt = bm2.normalizeVoucherCandidate({ merchant: 'גרג', amount: '150,50' }).amountAgorot === 15050;
v732HardeningOk = Boolean(euSingleThousands && vchCommaAmt);
} catch {}
assert('V732_24_HardeningFixesVerified', v732HardeningOk, 'EU single-dot thousands (1.250/15.000) + voucher comma amount OK');
const passed = checks.filter(c => c.pass).length;
const summary = {
version: V72_VERSION,
status: passed === checks.length ? 'PASS' : 'FAIL',
score: `${passed}/${checks.length}`,
checks,
telemetry: telemetry.summary()
};
console.table(checks);
return summary;
};
app.runV73SmokeAudit = app.runV72SmokeAudit;
}
