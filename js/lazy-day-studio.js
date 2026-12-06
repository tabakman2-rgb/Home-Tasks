// Pulse Duo v7.3.0
import {
USERS, HEB_MONTHS, HEB_DOW_FULL, HEB_DOW_SHORT, CAL_CATEGORIES,
isoFromDate, todayISO, addDaysISO, parseLocalDate, formatShortHebDate, timeToMin, minToTime,
esc, uid
} from './constants.js';
import { CalendarEngine } from './calendar.js';
import { FeedbackEngine } from './engines.js';
export function installLazyDayStudio(app, deps) {
if (!app || app._v70LazyDayStudioInstalled) return;
app._v70LazyDayStudioInstalled = true;
const Proto = Object.getPrototypeOf(app);
const {
HEB_MONTHS_SHORT, V67_START_MIN, V67_END_MIN, V67_SPAN_MIN, V67_PX_PER_HR, V67_HOURS,
V671_SHARED_PRESETS, decodeWorkSchedule, decodeSharedSchedule,
getNextFridayISO, isAlternateFridayWorking, computeDayFreeWindows,
makeVirtualSharedEvent, getVirtualSharedEventsForDates, getSmartSharedDefaultSlot,
openCalEventSafely, pushUndo
} = deps;
const SH_HOURS = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22];
const normalizeMergeShifts = (intervals) => {
const clean = (intervals || [])
.map(it => {
const s = Math.max(360, Math.round(it[0]));
const e = Math.min(1410, Math.round(it[1]));
const lbl = String(it[2] || '').trim().slice(0, 40);
return [s, e, lbl];
})
.filter(([s, e]) => e > s)
.sort((a, b) => a[0] - b[0]);
const merged = [];
for (const [s, e, lbl] of clean) {
if (!merged.length || s > merged[merged.length - 1][1]) {
merged.push([s, e, lbl]);
} else {
merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], e);
if (!merged[merged.length - 1][2] && lbl) merged[merged.length - 1][2] = lbl;
}
}
return merged.slice(0, 6).map(([s, e, lbl]) => {
const obj = { start: minToTime(s), end: minToTime(e) };
if (lbl) obj.label = lbl;
return obj;
});
};
const shiftsToIntervals = (shifts = []) =>
(shifts || [])
.map(b => [timeToMin(b?.start), timeToMin(b?.end), String(b?.label || '').trim().slice(0, 40)])
.filter(([s, e]) => s !== null && e !== null && e > s);
const getHourSlotState = (shifts = [], hour) => {
const sH = hour * 60, eH = (hour + 1) * 60;
let covered = 0;
for (const [s, e] of shiftsToIntervals(shifts)) {
const ov = Math.min(e, eH) - Math.max(s, sH);
if (ov > 0) covered += ov;
}
if (covered >= 59) return 'on';
if (covered > 0) return 'partial';
return 'off';
};
const applyHourSlotToggle = (shifts = [], hour, turnOn) => {
const sH = hour * 60, eH = (hour + 1) * 60;
const intervals = shiftsToIntervals(shifts);
if (turnOn) {
intervals.push([sH, eH]);
return normalizeMergeShifts(intervals);
}
const out = [];
for (const [s, e] of intervals) {
if (e <= sH || s >= eH) {
out.push([s, e]);
} else {
if (s < sH) out.push([s, sH]);
if (e > eH) out.push([eH, e]);
}
}
return normalizeMergeShifts(out);
};
const splitShiftAtIdx = (shifts = [], idx) => {
const b = shifts[idx];
if (!b) return shifts;
const s = timeToMin(b.start), e = timeToMin(b.end);
if (s === null || e === null || (e - s) < 90) return shifts;
const dur = e - s;
const gap = dur >= 120 ? 60 : 30;
const mid = (s + e) / 2;
const snapUnit = dur >= 180 ? 60 : 30;
let bStart = Math.round((mid - gap / 2) / snapUnit) * snapUnit;
bStart = Math.max(s + 30, Math.min(e - gap - 30, bStart));
const bEnd = bStart + gap;
const lbl = String(b.label || '').trim();
const mk = (st, en) => lbl ? { start: minToTime(st), end: minToTime(en), label: lbl } : { start: minToTime(st), end: minToTime(en) };
const next = [
...shifts.slice(0, idx),
mk(s, bStart),
mk(bEnd, e),
...shifts.slice(idx + 1)
];
return normalizeMergeShifts(shiftsToIntervals(next));
};
const nudgeShiftAtIdx = (shifts = [], idx, field, deltaMin) => {
const b = shifts[idx];
if (!b) return shifts;
let s = timeToMin(b.start), e = timeToMin(b.end);
if (s === null || e === null) return shifts;
if (field === 'start') s = Math.max(360, Math.min(e - 30, s + deltaMin));
else e = Math.max(s + 30, Math.min(1410, e + deltaMin));
const next = shifts.map((x, i) => i === idx ? { ...x, start: minToTime(s), end: minToTime(e) } : x);
return normalizeMergeShifts(shiftsToIntervals(next));
};
const formatShiftSummaryPill = (shifts = []) => {
const ivs = shiftsToIntervals(shifts);
if (!ivs.length) return '🏖️ חופש';
const totalMin = ivs.reduce((acc, [s, e]) => acc + (e - s), 0);
const hrs = +(totalMin / 60).toFixed(1);
const hrsTxt = hrs === 1 ? 'שעה אחת' : `${hrs} שע׳`;
return ivs.length > 1 ? `${hrsTxt} • ${ivs.length} מקטעים` : hrsTxt;
};
const renderHourGridHTML = (scope, partnerId, dowOrDate, shifts = []) => `
    <div class="sh-bar-wrap">
      <div class="sh-bar-hint">
        <span>גע או החלק על שעות כדי להוסיף / להוריד (גם שעה אחת)</span>
        <span class="mono" dir="ltr">07–22</span>
      </div>
      <div class="shift-hour-grid" data-sh-scope="${esc(scope)}" data-sh-partner="${esc(partnerId)}" data-sh-key="${esc(String(dowOrDate))}">
        ${SH_HOURS.map(h => {
const st = getHourSlotState(shifts, h);
const cls = st === 'on' ? 'is-on' : st === 'partial' ? 'is-partial' : '';
return `<button type="button" class="sh-cell p-${partnerId} ${cls}" data-sh-hour="${h}" title="${String(h).padStart(2, '0')}:00–${String(h + 1).padStart(2, '0')}:00">${String(h).padStart(2, '0')}</button>`;
}).join('')}
      </div>
    </div>
  `;
const renderDsoShiftRowsHTML = (p, shifts = []) => {
if (!shifts.length) {
return '<div style="font-size:12px;color:var(--emerald);font-weight:800;padding:4px 2px">🏖️ חופש (אין פס עבודה ביום זה)</div>';
}
return shifts.map((sh, idx) => {
const s = timeToMin(sh.start), e = timeToMin(sh.end);
const canSplit = s !== null && e !== null && (e - s) >= 90 && shifts.length < 6;
return `
        <div style="display:flex;flex-direction:column;gap:2px">
          <div class="v65-shift-row">
            <input type="time" data-dso-partner="${p}" data-dso-idx="${idx}" data-dso-field="start" value="${esc(sh.start)}" class="field field-sm mono" />
            <span style="font-size:11px;color:var(--text-3);font-weight:800">עד</span>
            <input type="time" data-dso-partner="${p}" data-dso-idx="${idx}" data-dso-field="end" value="${esc(sh.end)}" class="field field-sm mono" />
            ${canSplit ? `<button type="button" data-act="v65-dso-split" data-partner="${p}" data-idx="${idx}" class="mini-act indigo" title="פצל עם הפסקת שעה באמצע">✂️</button>` : '<span></span>'}
            <button type="button" data-act="dso-del-shift" data-partner="${p}" data-idx="${idx}" class="mini-act rose" title="מחק מקטע">✕</button>
          </div>
          <div class="v65-nudge-bar">
            <div class="v65-nudge-grp">
              <button type="button" data-act="v65-dso-nudge" data-partner="${p}" data-idx="${idx}" data-field="start" data-delta="-30" class="v65-nudge-btn">−30׳</button>
              <button type="button" data-act="v65-dso-nudge" data-partner="${p}" data-idx="${idx}" data-field="start" data-delta="30" class="v65-nudge-btn">+30׳</button>
            </div>
            <div class="v65-nudge-grp">
              <button type="button" data-act="v65-dso-nudge" data-partner="${p}" data-idx="${idx}" data-field="end" data-delta="-30" class="v65-nudge-btn">−30׳</button>
              <button type="button" data-act="v65-dso-nudge" data-partner="${p}" data-idx="${idx}" data-field="end" data-delta="30" class="v65-nudge-btn">+30׳</button>
            </div>
          </div>
        </div>
      `;
}).join('');
};
Proto.buildDayShiftOverrideSheet = function () {
const dt = this.dayShiftOverrideDate;
const dObj = parseLocalDate(dt) || new Date();
const label = `יום ${HEB_DOW_FULL[dObj.getDay()]} • ${dObj.getDate()}/${dObj.getMonth() + 1} (${formatShortHebDate(dt)})`;
const renderPartner = (p, title) => {
const cur = this.dayShiftOverrideDraft[p];
return `
        <div class="ws-day-card" id="v65-dso-card-${p}">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
              <strong style="font-size:13px">${title}</strong>
              <span id="v65-dso-sum-${p}" class="sh-total-pill p-${p}">${esc(formatShiftSummaryPill(cur.shifts))}</span>
              <span id="v65-dso-tag-${p}">${cur.isCustom ? '<span class="shift-override-badge">חריגה ליום זה</span>' : '<span style="font-size:10.5px;color:var(--text-3);font-weight:700">(שגרה)</span>'}</span>
            </div>
            <div style="display:flex;gap:4px">
              <button type="button" data-act="dso-set-off" data-partner="${p}" class="mini-act">🏖️ חופש</button>
              ${cur.shifts.length < 6 ? `<button type="button" data-act="v65-dso-add" data-partner="${p}" class="mini-act indigo">+ שעה</button>` : ''}
              ${cur.isCustom ? `<button type="button" data-act="dso-reset" data-partner="${p}" class="mini-act">↺ שגרה</button>` : ''}
            </div>
          </div>
          ${renderHourGridHTML('dso', p, dt, cur.shifts)}
          <div id="v65-dso-rows-${p}" class="stack-sm" style="margin-top:2px">
            ${renderDsoShiftRowsHTML(p, cur.shifts)}
          </div>
        </div>
      `;
};
return `
      <div class="sheet-head">
        <strong style="font-size:15px">🕒 שינוי ופיצול יום עבודה</strong>
        <button type="button" data-act="close-sheet" class="close-btn">✕</button>
      </div>
      <div style="font-size:12px;color:var(--text-2);line-height:1.45">
        <strong>${esc(label)}</strong> — לחיצה על שעה מפעילה או מפצלת אותה מיד (רק לתאריך הזה).
      </div>
      <div class="stack-sm">
        ${renderPartner('adi', '🩷 עדי')}
        ${renderPartner('ronen', '🔵 רונן')}
      </div>
      <button type="button" data-act="v65-dso-save" class="btn-emerald" style="width:100%;padding:13px;font-size:14px">💾 שמור משמרת ליום זה</button>
    `;
};
const buildV65WorkScheduleSheet = function () {
const p = this.workScheduleTab === 'ronen' ? 'ronen' : 'adi';
const sched = this.workScheduleDraft[p];
return `
      <div class="sheet-head">
        <strong style="font-size:16px">🕒 שעות עבודה ופסי LED בלוח</strong>
        <button type="button" data-act="close-sheet" class="close-btn">✕</button>
      </div>
      <div style="font-size:12px;color:var(--text-2);line-height:1.45">
        גע או החלק על השעות בכל יום כדי לבנות שגרה או לפצל משמרות — גם לשעה אחת.
      </div>
      <div class="seg-bar grid-cols-2">
        <button type="button" data-act="ws-tab" data-val="adi" class="${p === 'adi' ? 'active-indigo' : ''}">🩷 עדי</button>
        <button type="button" data-act="ws-tab" data-val="ronen" class="${p === 'ronen' ? 'active-indigo' : ''}">🔵 רונן</button>
      </div>
      <button type="button" data-act="ws-toggle-enabled" class="switch-row">
        <div style="text-align:right">
          <div style="font-size:12px;font-weight:800">הצג פס LED לשעות של ${USERS[p].name}</div>
          <div style="font-size:10px;color:var(--text-2)">ניתן להסתיר זמנית בלי למחוק את השעות</div>
        </div>
        <span class="toggle-pill ${sched.enabled ? 'on' : ''}"></span>
      </button>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
        <span class="lbl" style="margin:0">ימים א׳–ש׳ (עד 6 מקטעים ליום)</span>
        <button type="button" data-act="ws-copy-sun" class="mini-act indigo">📋 העתק א׳ ← ב׳–ה׳</button>
      </div>
      <div class="stack-sm">
        ${[0, 1, 2, 3, 4, 5, 6].map(dow => {
const shifts = sched.days[dow] || [];
return `
            <div class="ws-day-card">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
                <div style="display:flex;align-items:center;gap:6px">
                  <strong style="font-size:12.5px">יום ${HEB_DOW_FULL[dow]}</strong>
                  <span id="v65-ws-sum-${dow}" class="sh-total-pill p-${p}">${esc(formatShiftSummaryPill(shifts))}</span>
                </div>
                <div style="display:flex;gap:4px">
                  ${shifts.length ? `<button type="button" data-act="v65-ws-clear-day" data-dow="${dow}" class="mini-act">🏖️ חופש</button>` : ''}
                  ${shifts.length < 6 ? `<button type="button" data-act="ws-add-shift" data-dow="${dow}" class="mini-act indigo">+ משמרת</button>` : ''}
                </div>
              </div>
              ${renderHourGridHTML('ws', p, dow, shifts)}
              <div id="v65-ws-rows-${dow}" class="stack-sm">
                ${shifts.map((sh, idx) => {
const s = timeToMin(sh.start), e = timeToMin(sh.end);
const canSplit = s !== null && e !== null && (e - s) >= 90 && shifts.length < 6;
return `
                    <div class="v65-shift-row">
                      <input type="time" data-ws-dow="${dow}" data-ws-idx="${idx}" data-ws-field="start" value="${esc(sh.start)}" class="field field-sm mono" />
                      <span style="font-size:11px;color:var(--text-3);font-weight:800">עד</span>
                      <input type="time" data-ws-dow="${dow}" data-ws-idx="${idx}" data-ws-field="end" value="${esc(sh.end)}" class="field field-sm mono" />
                      ${canSplit ? `<button type="button" data-act="v65-ws-split" data-dow="${dow}" data-idx="${idx}" class="mini-act indigo" title="פצל באמצע">✂️</button>` : '<span></span>'}
                      <button type="button" data-act="ws-del-shift" data-dow="${dow}" data-idx="${idx}" class="mini-act rose" title="הסר משמרת">✕</button>
                    </div>
                  `;
}).join('')}
              </div>
            </div>
          `;
}).join('')}
      </div>
      <button type="button" data-act="ws-save" class="btn-emerald" style="width:100%;padding:13px;font-size:14px">💾 שמור שעות עבודה וסנכרן</button>
    `;
};
const syncShiftGridUIInPlace = (scope, partnerId, key, shifts) => {
const grid = document.querySelector(`.shift-hour-grid[data-sh-scope="${scope}"][data-sh-partner="${partnerId}"][data-sh-key="${key}"]`);
if (grid) {
grid.querySelectorAll('.sh-cell[data-sh-hour]').forEach(cell => {
const h = Number(cell.dataset.shHour);
const st = getHourSlotState(shifts, h);
cell.classList.toggle('is-on', st === 'on');
cell.classList.toggle('is-partial', st === 'partial');
});
}
if (scope === 'dso') {
const sumEl = document.getElementById(`v65-dso-sum-${partnerId}`);
if (sumEl) sumEl.textContent = formatShiftSummaryPill(shifts);
const tagEl = document.getElementById(`v65-dso-tag-${partnerId}`);
if (tagEl) tagEl.innerHTML = '<span class="shift-override-badge">חריגה ליום זה</span>';
const rowsEl = document.getElementById(`v65-dso-rows-${partnerId}`);
if (rowsEl) rowsEl.innerHTML = renderDsoShiftRowsHTML(partnerId, shifts);
} else if (scope === 'ws') {
const dow = Number(key);
const sumEl = document.getElementById(`v65-ws-sum-${dow}`);
if (sumEl) sumEl.textContent = formatShiftSummaryPill(shifts);
const rowsEl = document.getElementById(`v65-ws-rows-${dow}`);
if (rowsEl) {
rowsEl.innerHTML = shifts.map((sh, idx) => {
const s = timeToMin(sh.start), e = timeToMin(sh.end);
const canSplit = s !== null && e !== null && (e - s) >= 90 && shifts.length < 6;
return `
            <div class="v65-shift-row">
              <input type="time" data-ws-dow="${dow}" data-ws-idx="${idx}" data-ws-field="start" value="${esc(sh.start)}" class="field field-sm mono" />
              <span style="font-size:11px;color:var(--text-3);font-weight:800">עד</span>
              <input type="time" data-ws-dow="${dow}" data-ws-idx="${idx}" data-ws-field="end" value="${esc(sh.end)}" class="field field-sm mono" />
              ${canSplit ? `<button type="button" data-act="v65-ws-split" data-dow="${dow}" data-idx="${idx}" class="mini-act indigo" title="פצל באמצע">✂️</button>` : '<span></span>'}
              <button type="button" data-act="ws-del-shift" data-dow="${dow}" data-idx="${idx}" class="mini-act rose" title="הסר משמרת">✕</button>
            </div>
          `;
}).join('');
}
}
};
let paintState = null;
const applyPaintCell = (cell) => {
if (!paintState || !cell) return;
const grid = cell.closest('.shift-hour-grid');
if (!grid || grid !== paintState.grid) return;
const h = Number(cell.dataset.shHour);
if (!Number.isFinite(h) || paintState.visited.has(h)) return;
paintState.visited.add(h);
const { scope, partnerId, key, turnOn } = paintState;
if (scope === 'dso' && app.dayShiftOverrideDraft?.[partnerId]) {
const next = applyHourSlotToggle(app.dayShiftOverrideDraft[partnerId].shifts, h, turnOn);
app.dayShiftOverrideDraft[partnerId].shifts = next;
app.dayShiftOverrideDraft[partnerId].isCustom = true;
syncShiftGridUIInPlace('dso', partnerId, key, next);
if (navigator.vibrate) try { navigator.vibrate(5); } catch {}
} else if (scope === 'ws' && app.workScheduleDraft?.[partnerId]) {
const dow = Number(key);
const cur = app.workScheduleDraft[partnerId].days[dow] || [];
const next = applyHourSlotToggle(cur, h, turnOn);
app.workScheduleDraft[partnerId].days[dow] = next;
if (dow === 5) {
if (next.length && app.workScheduleDraft[partnerId].fridayMode === 'off') app.workScheduleDraft[partnerId].fridayMode = 'every';
else if (!next.length) app.workScheduleDraft[partnerId].fridayMode = 'off';
}
syncShiftGridUIInPlace('ws', partnerId, key, next);
if (navigator.vibrate) try { navigator.vibrate(5); } catch {}
}
};
document.addEventListener('touchmove', (e) => {
if (paintState && paintState.painting) e.preventDefault();
}, { passive: false });
document.addEventListener('pointerdown', (e) => {
const cell = e.target?.closest?.('.sh-cell[data-sh-hour]');
if (!cell) return;
const grid = cell.closest('.shift-hour-grid');
if (!grid) return;
const isTouch = e.pointerType === 'touch';
const isLit = cell.classList.contains('is-on') || cell.classList.contains('is-partial');
paintState = {
grid,
startCell: cell,
scope: grid.dataset.shScope,
partnerId: grid.dataset.shPartner,
key: grid.dataset.shKey,
turnOn: !isLit,
visited: new Set(),
startX: e.clientX,
startY: e.clientY,
painting: !isTouch
};
if (!isTouch) {
e.preventDefault();
applyPaintCell(cell);
}
});
document.addEventListener('pointermove', (e) => {
if (!paintState) return;
if (!paintState.painting) {
const dx = Math.abs(e.clientX - paintState.startX);
const dy = Math.abs(e.clientY - paintState.startY);
if (dy > 8 && dy >= dx) {
paintState = null; 
return;
}
if (dx > 10 && dx > dy * 1.2) {
paintState.painting = true;
applyPaintCell(paintState.startCell);
} else {
return;
}
}
const el = document.elementFromPoint(e.clientX, e.clientY);
const cell = el?.closest?.('.sh-cell[data-sh-hour]');
if (cell) applyPaintCell(cell);
});
const endPaint = (cancelled = false) => {
if (!paintState) return;
const st = paintState;
if (!cancelled && !st.painting && st.startCell) {
applyPaintCell(st.startCell);
}
paintState = null;
};
document.addEventListener('pointerup', () => endPaint(false));
document.addEventListener('pointercancel', () => endPaint(true));
document.addEventListener('change', (e) => {
const el = e.target;
if (el?.dataset?.dsoPartner && app.dayShiftOverrideDraft?.[el.dataset.dsoPartner]) {
const p = el.dataset.dsoPartner === 'ronen' ? 'ronen' : 'adi';
setTimeout(() => {
if (app.dayShiftOverrideDraft?.[p]) {
syncShiftGridUIInPlace('dso', p, app.dayShiftOverrideDate, app.dayShiftOverrideDraft[p].shifts);
}
}, 0);
} else if (el?.dataset?.wsDow !== undefined && app.workScheduleDraft) {
const p = app.workScheduleTab === 'ronen' ? 'ronen' : 'adi';
const dow = Number(el.dataset.wsDow);
setTimeout(() => {
if (app.workScheduleDraft?.[p]?.days?.[dow]) {
syncShiftGridUIInPlace('ws', p, String(dow), app.workScheduleDraft[p].days[dow]);
}
}, 0);
}
});
document.addEventListener('click', (e) => {
const btn = e.target?.closest?.('[data-act]');
if (!btn) return;
const act = btn.dataset.act;
if (act === 'v65-dso-split' && app.dayShiftOverrideDraft) {
e.preventDefault(); e.stopImmediatePropagation();
const p = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
const idx = Number(btn.dataset.idx);
const next = splitShiftAtIdx(app.dayShiftOverrideDraft[p].shifts, idx);
app.dayShiftOverrideDraft[p].shifts = next;
app.dayShiftOverrideDraft[p].isCustom = true;
app.renderSheet();
return;
}
if (act === 'v65-dso-nudge' && app.dayShiftOverrideDraft) {
e.preventDefault(); e.stopImmediatePropagation();
const p = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
const idx = Number(btn.dataset.idx);
const field = btn.dataset.field === 'start' ? 'start' : 'end';
const delta = Number(btn.dataset.delta) || 0;
const next = nudgeShiftAtIdx(app.dayShiftOverrideDraft[p].shifts, idx, field, delta);
app.dayShiftOverrideDraft[p].shifts = next;
app.dayShiftOverrideDraft[p].isCustom = true;
syncShiftGridUIInPlace('dso', p, app.dayShiftOverrideDate, next);
return;
}
if (act === 'v65-dso-add' && app.dayShiftOverrideDraft) {
e.preventDefault(); e.stopImmediatePropagation();
const p = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
const cur = app.dayShiftOverrideDraft[p];
if (cur.shifts.length < 6) {
const ivs = shiftsToIntervals(cur.shifts);
const lastEnd = ivs.length ? ivs[ivs.length - 1][1] : 960;
const startM = Math.min(1320, ivs.length ? lastEnd + 60 : 480);
cur.shifts.push({ start: minToTime(startM), end: minToTime(Math.min(1380, startM + 60)) });
cur.isCustom = true;
app.renderSheet();
}
return;
}
if (act === 'v65-dso-save' && app.dayShiftOverrideDraft && app.dayShiftOverrideDate) {
e.preventDefault(); e.stopImmediatePropagation();
const dt = app.dayShiftOverrideDate;
for (const p of ['ronen', 'adi']) {
const sched = decodeWorkSchedule(app.workSchedules[p], p);
const nextOvr = { ...(sched.overrides || {}) };
if (app.dayShiftOverrideDraft[p].isCustom) {
nextOvr[dt] = normalizeMergeShifts(shiftsToIntervals(app.dayShiftOverrideDraft[p].shifts));
} else {
delete nextOvr[dt];
}
app.saveWorkSchedule(p, { ...sched, overrides: nextOvr });
}
app.sheet = null;
app.dayShiftOverrideDraft = null;
app.renderSheet();
app.renderNav();
FeedbackEngine.play('complete', app.settings.soundEnabled);
app.toast(`🕒 משמרת ${formatShortHebDate(dt)} עודכנה וסונכרנה!`, 'emerald');
return;
}
if (act === 'v65-ws-split' && app.workScheduleDraft) {
e.preventDefault(); e.stopImmediatePropagation();
const p = app.workScheduleTab === 'ronen' ? 'ronen' : 'adi';
const dow = Number(btn.dataset.dow), idx = Number(btn.dataset.idx);
app.workScheduleDraft[p].days[dow] = splitShiftAtIdx(app.workScheduleDraft[p].days[dow] || [], idx);
app.renderSheet();
return;
}
if (act === 'v65-ws-clear-day' && app.workScheduleDraft) {
e.preventDefault(); e.stopImmediatePropagation();
const p = app.workScheduleTab === 'ronen' ? 'ronen' : 'adi';
const dow = Number(btn.dataset.dow);
app.workScheduleDraft[p].days[dow] = [];
if (dow === 5) app.workScheduleDraft[p].fridayMode = 'off';
app.renderSheet();
return;
}
}, true);
const biteShiftAtMinute = (shifts = [], idx, tapMin) => {
const b = shifts[idx];
if (!b) return null;
const s = timeToMin(b.start), e = timeToMin(b.end);
if (s === null || e === null || (e - s) < 90) return null;
const dur = e - s;
const gap = dur >= 150 ? 60 : 30;
const snap = gap === 60 ? 60 : 30;
let bStart = Math.floor(tapMin / snap) * snap;
bStart = Math.max(s + 30, Math.min(e - gap - 30, bStart));
const bEnd = bStart + gap;
if (bStart <= s || bEnd >= e) return null;
const lbl = String(b.label || '').trim();
const mk = (st, en) => lbl ? { start: minToTime(st), end: minToTime(en), label: lbl } : { start: minToTime(st), end: minToTime(en) };
const next = [
...shifts.slice(0, idx),
mk(s, bStart),
mk(bEnd, e),
...shifts.slice(idx + 1)
];
return normalizeMergeShifts(shiftsToIntervals(next));
};
const commitPartnerDayShifts = (dateIso, partnerId, nextShifts, toastMsg = '', recordUndo = true) => {
const sched = decodeWorkSchedule(app.workSchedules[partnerId], partnerId);
if (recordUndo) {
const prevCopy = JSON.parse(JSON.stringify(sched));
pushUndo({
label: `שינוי משמרת ${USERS[partnerId].name}`,
restore: () => app.saveWorkSchedule(partnerId, prevCopy)
});
}
const cleanShifts = normalizeMergeShifts(shiftsToIntervals(nextShifts));
const nextOvr = { ...(sched.overrides || {}), [dateIso]: cleanShifts };
app.saveWorkSchedule(partnerId, { ...sched, overrides: nextOvr });
if (toastMsg) app.toast(toastMsg, 'emerald');
};
const v67MinToPct = (mins) => {
const c = Math.max(V67_START_MIN, Math.min(V67_END_MIN, mins));
return +(((c - V67_START_MIN) / V67_SPAN_MIN) * 100).toFixed(3);
};
const formatTileDuration = (sMin, eMin) => {
const hrs = +((eMin - sMin) / 60).toFixed(1);
return hrs === 1 ? 'שעה אחת' : `${hrs} שע׳`;
};
const findLiveDragConflict = (dragObj, ns, ne) => {
const dt = dragObj.dateIso;
const dObj = parseLocalDate(dt) || new Date();
const dow = dObj.getDay();
if (dragObj.kind === 'shift') {
const p = dragObj.partnerId;
for (const ev of app.eventsList) {
if (!CalendarEngine.occursOnDate(ev, dt) || ev.allDay || !ev.startTime) continue;
if (ev.who !== 'both' && ev.who !== p) continue;
const es = timeToMin(ev.startTime);
if (es === null) continue;
const rawEe = timeToMin(ev.endTime) ?? (es + 60);
const ee = rawEe <= es ? 1440 : Math.max(es + 30, rawEe);
if (ns < ee && es < ne) return ev.title;
}
if (CalendarEngine.getEffectiveSharedBlocks) {
for (const sb of CalendarEngine.getEffectiveSharedBlocks(app.workSchedules?.shared, dow, dt)) {
const bs = timeToMin(sb.start), be = timeToMin(sb.end);
if (bs !== null && be !== null && ns < be && bs < ne) return `🟣 ${sb.title}`;
}
}
return '';
}
const who = dragObj.evWho || 'both';
for (const ev of app.eventsList) {
if (ev.id === dragObj.evId || !CalendarEngine.occursOnDate(ev, dt) || ev.allDay || !ev.startTime) continue;
if (!CalendarEngine.participantsOverlap(who, ev.who)) continue;
const es = timeToMin(ev.startTime);
if (es === null) continue;
const rawEe = timeToMin(ev.endTime) ?? (es + 60);
const ee = rawEe <= es ? 1440 : Math.max(es + 30, rawEe);
if (ns < ee && es < ne) return ev.title;
}
const partners = who === 'both' ? ['ronen', 'adi'] : [who];
for (const p of partners) {
for (const b of CalendarEngine.getEffectiveDayShifts(app.workSchedules[p], dow, dt)) {
const bs = timeToMin(b.start), be = timeToMin(b.end);
if (bs !== null && be !== null && ns < be && bs < ne) {
return `עבודה ${USERS[p].name}`;
}
}
}
return '';
};
const buildV66WorkScheduleSheet = function () {
let html = buildV65WorkScheduleSheet.call(this);
const p = this.workScheduleTab === 'ronen' ? 'ronen' : 'adi';
const sched = this.workScheduleDraft[p];
const friShifts = sched.days[5] || [];
const fm = sched.fridayMode || (friShifts.length ? 'every' : 'off');
const nextFri = getNextFridayISO(todayISO(0));
const anchor = sched.fridayAnchor || nextFri;
const nextFriWorks = isAlternateFridayWorking(nextFri, anchor);
const friHoursLbl = friShifts.length ? friShifts.map(s => `${s.start}–${s.end}`).join(', ') : '08:00–13:00';
const partnerVerb = p === 'adi' ? 'עובדת' : 'עובד';
const fridayCard = `
      <div class="v66-friday-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
          <strong style="font-size:13px">🗓️ עבודה בימי שישי (${USERS[p].name})</strong>
          <span class="badge ${fm === 'off' ? '' : 'badge-indigo'}">${fm === 'off' ? 'חופש' : fm === 'every' ? 'כל שישי' : 'לסירוגין'}</span>
        </div>
        <div class="seg-bar grid-cols-3">
          <button type="button" data-act="v66-ws-friday-mode" data-val="off" class="${fm === 'off' ? 'active-indigo' : ''}">🏖️ חופש</button>
          <button type="button" data-act="v66-ws-friday-mode" data-val="every" class="${fm === 'every' ? 'active-indigo' : ''}">💼 כל שישי</button>
          <button type="button" data-act="v66-ws-friday-mode" data-val="alternate" class="${fm === 'alternate' ? 'active-indigo' : ''}">🔁 לסירוגין</button>
        </div>
        ${fm === 'alternate' ? `
          <div class="v66-friday-alt-row">
            <span>השישי הקרוב (${formatShortHebDate(nextFri)} • ${nextFri.slice(8)}/${Number(nextFri.slice(5, 7))}): <strong style="color:${nextFriWorks ? 'var(--indigo)' : 'var(--emerald)'}">${nextFriWorks ? `${partnerVerb} (${friHoursLbl})` : 'חופש 🏖️'}</strong></span>
            <button type="button" data-act="v66-ws-friday-flip" class="mini-act indigo" style="flex-shrink:0">⇄ החלף</button>
          </div>
        ` : fm === 'every' ? `
          <div style="font-size:11px;color:var(--text-2);font-weight:700">שעות שישי פעילות: <span class="mono" style="color:var(--text-1)">${esc(friHoursLbl)}</span> (ניתן לערוך למטה או בגרירה בלוח)</div>
        ` : `
          <div style="font-size:11px;color:var(--text-2)">אפשר גם להדליק עבודה לשישי בודד ישירות בלוח היום.</div>
        `}
      </div>
    `;
return html.replace('<div style="display:flex;justify-content:space-between;align-items:center;gap:6px">', `${fridayCard}<div style="display:flex;justify-content:space-between;align-items:center;gap:6px">`);
};
Proto.buildV67DayStrip = function (visibleEvents, trips, visibleTasks) {
const days = CalendarEngine.getWeekDays(this.calAnchorDate);
const selIso = this.calSelectedDate;
return `
      <div class="v67-daystrip-wrap" id="cal-swipe-area">
        <button type="button" data-act="cal-nav" data-dir="-1" class="v67-strip-nav" title="שבוע קודם">›</button>
        <div class="v67-daystrip">
          ${days.map(d => {
const aShifts = CalendarEngine.getEffectiveDayShifts(this.workSchedules.adi, d.dow, d.iso);
const rShifts = CalendarEngine.getEffectiveDayShifts(this.workSchedules.ronen, d.dow, d.iso);
const hasOvr = Boolean(
(this.workSchedules?.adi?.overrides && Object.prototype.hasOwnProperty.call(this.workSchedules.adi.overrides, d.iso)) ||
(this.workSchedules?.ronen?.overrides && Object.prototype.hasOwnProperty.call(this.workSchedules.ronen.overrides, d.iso))
);
const dayEvs = visibleEvents.filter(ev => CalendarEngine.occursOnDate(ev, d.iso));
const hasTrip = CalendarEngine.tripsOnDate(trips, d.iso).length > 0;
const hasTask = visibleTasks.some(t => t.dueDate === d.iso);
const dots = [];
if (hasTrip) dots.push('<span class="v67-ds-evdot who-trip"></span>');
if (dayEvs.some(e => e.who === 'both')) dots.push('<span class="v67-ds-evdot who-both"></span>');
if (dayEvs.some(e => e.who === 'adi')) dots.push('<span class="v67-ds-evdot who-adi"></span>');
if (dayEvs.some(e => e.who === 'ronen')) dots.push('<span class="v67-ds-evdot who-ronen"></span>');
if (hasTask && dots.length < 3) dots.push('<span class="v67-ds-evdot who-task"></span>');
return `
              <button type="button" data-act="v67-pick-day" data-date="${d.iso}" class="v67-ds-btn ${d.isToday ? 'is-today' : ''} ${selIso === d.iso ? 'is-selected' : ''}">
                ${hasOvr ? '<span class="v67-ds-ovr-dot" title="יום מותאם"></span>' : ''}
                <span class="v67-ds-dow">${d.dowShort}</span>
                <span class="v67-ds-num mono">${d.dayNum}</span>
                <span class="v67-ds-bars">
                  <span class="v67-ds-bar-row">${aShifts.length ? aShifts.slice(0, 3).map(() => '<span class="v67-ds-seg p-adi"></span>').join('') : ''}</span>
                  <span class="v67-ds-bar-row">${rShifts.length ? rShifts.slice(0, 3).map(() => '<span class="v67-ds-seg p-ronen"></span>').join('') : ''}</span>
                </span>
                <span class="v67-ds-dots">${dots.slice(0, 3).join('')}</span>
              </button>
            `;
}).join('')}
        </div>
        <button type="button" data-act="cal-nav" data-dir="1" class="v67-strip-nav" title="שבוע הבא">‹</button>
      </div>
    `;
};
Proto.buildV67DayStudio = function (dateIso, visibleEvents, trips, visibleTasks) {
const dObj = parseLocalDate(dateIso) || new Date();
const dow = dObj.getDay();
const isFriday = dow === 5;
const isToday = dateIso === todayISO(0);
const dayTitle = `יום ${HEB_DOW_FULL[dow]} ${dObj.getDate()}/${dObj.getMonth() + 1}${isToday ? ' (היום)' : ''}`;
const aSched = this.workSchedules.adi || decodeWorkSchedule({}, 'adi');
const rSched = this.workSchedules.ronen || decodeWorkSchedule({}, 'ronen');
const aShifts = CalendarEngine.getEffectiveDayShifts(aSched, dow, dateIso);
const rShifts = CalendarEngine.getEffectiveDayShifts(rSched, dow, dateIso);
const aHasOvr = Boolean(aSched.overrides && Object.prototype.hasOwnProperty.call(aSched.overrides, dateIso));
const rHasOvr = Boolean(rSched.overrides && Object.prototype.hasOwnProperty.call(rSched.overrides, dateIso));
const anyOvr = aHasOvr || rHasOvr;
const freeWins = computeDayFreeWindows(dateIso, this.workSchedules, this.eventsList, trips, 30);
const dayTrips = CalendarEngine.tripsOnDate(trips, dateIso);
const dayEvs = visibleEvents.filter(ev => CalendarEngine.occursOnDate(ev, dateIso));
const dayTasks = visibleTasks.filter(t => t.dueDate === dateIso);
const allDayPills = [];
for (const tr of dayTrips) {
allDayPills.push(`<button type="button" data-act="open-trip-view" data-id="${tr.id}" class="hub-cal-chip who-trip">✈️ ${esc(tr.name)}</button>`);
}
const timedEvs = [];
for (const ev of dayEvs) {
if (ev.allDay || !ev.startTime) {
allDayPills.push(`<button type="button" data-act="open-cal-event" data-id="${ev.id}" class="hub-cal-chip who-${ev.who}">📅 ${esc(ev.title)}</button>`);
continue;
}
const sm = timeToMin(ev.startTime);
const rawEm = timeToMin(ev.endTime) ?? (sm !== null ? sm + 60 : null);
const isPastMidnight = sm !== null && rawEm !== null && rawEm <= sm;
if (ev.date === dateIso) {
timedEvs.push({
ev,
startMin: sm,
endMin: isPastMidnight ? V67_END_MIN : Math.max(sm + 30, rawEm),
isPastMidnight,
rawEndTime: ev.endTime || minToTime(sm + 60)
});
} else if (ev.endDate > ev.date && !isPastMidnight) {
allDayPills.push(`<button type="button" data-act="open-cal-event" data-id="${ev.id}" class="hub-cal-chip who-${ev.who}">📅 ${esc(ev.title)}</button>`);
}
}
const timedTasks = [];
for (const t of dayTasks) {
if (!t.dueTime) {
allDayPills.push(`<button type="button" data-act="open-edit-task" data-id="${t.id}" class="hub-cal-chip who-task">📌 ${esc(t.title)}</button>`);
} else {
const sm = timeToMin(t.dueTime);
if (sm !== null) timedTasks.push({ task: t, startMin: sm, endMin: sm + 45 });
}
}
const now = new Date();
const nowMin = now.getHours() * 60 + now.getMinutes();
const showNow = isToday && nowMin >= V67_START_MIN && nowMin <= V67_END_MIN;
const nowPct = showNow ? v67MinToPct(nowMin) : 0;
const renderLaneShifts = (p, shifts) => {
if (!shifts.length) {
return `<div class="v67-lane-empty"><span>🏖️ חופש</span><span style="font-size:10px;opacity:.85">גע בכל שעה להוספת אירוע • החזק וגרור לבחירת משך</span></div>`;
}
return shifts.map((sh, idx) => {
const sm = timeToMin(sh.start), em = timeToMin(sh.end);
if (sm === null || em === null || em <= sm) return '';
const top = v67MinToPct(sm);
const bot = v67MinToPct(em);
const h = Math.max(4.6, +(bot - top).toFixed(3));
const durMin = em - sm;
const isCompact = durMin <= 60;
const canSplit = durMin >= 90 && shifts.length < 6;
return `
          <div class="v67-shift-tile p-${p} ${isCompact ? 'is-compact' : ''}"
               data-v67-shift="1"
               data-partner="${p}"
               data-date="${esc(dateIso)}"
               data-idx="${idx}"
               data-start="${sm}"
               data-end="${em}"
               style="top:${top}%;height:${h}%">
            <div class="v67-handle v67-handle-top" data-v67-handle="top" title="גרור לשינוי שעת התחלה"></div>
            <div class="v67-tile-acts">
              <button type="button" data-act="v675-edit-shift" data-partner="${p}" data-date="${esc(dateIso)}" data-idx="${idx}" class="v67-tile-btn" title="הוסף מלל או ערוך בלוק">✏️</button>
              ${canSplit ? `<button type="button" data-act="v67-split-shift" data-partner="${p}" data-date="${esc(dateIso)}" data-idx="${idx}" class="v67-tile-btn" title="פצל משמרת באמצע">✂️</button>` : ''}
              <button type="button" data-act="v67-del-shift" data-partner="${p}" data-date="${esc(dateIso)}" data-idx="${idx}" class="v67-tile-btn" title="מחק משמרת">✕</button>
            </div>
            ${sh.label ? `<div class="v67-tile-label">${esc(sh.label)}</div>` : ''}
            <div class="v67-tile-time" dir="ltr">${esc(sh.start)}–${esc(sh.end)}</div>
            <div class="v67-tile-dur">${esc(formatTileDuration(sm, em))}</div>
            <div class="v67-handle v67-handle-bot" data-v67-handle="bot" title="גרור לשינוי שעת סיום"></div>
          </div>
        `;
}).join('');
};
const layoutV67OverlapColumns = (rawItems) => {
const sorted = [...rawItems].sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);
const placed = [];
let cluster = [];
let clusterEnd = -1;
const flushCluster = () => {
if (!cluster.length) return;
const colEnds = [];
for (const it of cluster) {
let col = colEnds.findIndex(endM => endM <= it.startMin);
if (col === -1) { col = colEnds.length; colEnds.push(it.endMin); }
else colEnds[col] = it.endMin;
it._col = col;
}
const total = Math.max(1, colEnds.length);
for (const it of cluster) {
it._cols = total;
placed.push(it);
}
cluster = [];
clusterEnd = -1;
};
for (const it of sorted) {
if (cluster.length && it.startMin >= clusterEnd) flushCluster();
cluster.push(it);
clusterEnd = Math.max(clusterEnd, it.endMin);
}
flushCluster();
return placed;
};
const renderEvOverlayGroup = (slotCls, items) => {
if (!items.length) return '';
const laidOut = layoutV67OverlapColumns(items);
const tiles = laidOut.map(it => {
const top = v67MinToPct(it.startMin);
const bot = v67MinToPct(it.endMin);
const h = Math.max(4.8, +(bot - top).toFixed(3));
const durMin = Math.max(30, it.endMin - it.startMin);
const isCompact = durMin <= 45;
const horizStyle = it._cols > 1
? `right:calc(${((it._col / it._cols) * 100).toFixed(2)}% + 4px);width:calc(${(100 / it._cols).toFixed(2)}% - 8px);left:auto;`
: '';
if (it.task) {
const t = it.task;
return `
            <button type="button" data-act="open-edit-task" data-id="${t.id}" class="v67-ev-tile who-task ${isCompact ? 'is-compact' : ''}" style="top:${top}%;height:${h}%;${horizStyle}text-align:right">
              <div class="v67-ev-title">📌 ${esc(t.title)}</div>
              <div class="v67-ev-meta mono" dir="ltr">${esc(t.dueTime)}</div>
            </button>
          `;
}
const ev = it.ev;
const cat = CAL_CATEGORIES[ev.category] || CAL_CATEGORIES.other;
const tmStr = it.isPastMidnight ? `${ev.startTime}–${it.rawEndTime} (+1)` : `${ev.startTime}–${it.rawEndTime}`;
const sideHandlesHtml = ev.who === 'adi'
? `<div class="v67-side-handle is-left is-expand" data-v67-handle="expand-both" title="גרור שמאלה להרחבה לזוגי (שנינו)"></div>`
: ev.who === 'ronen'
? `<div class="v67-side-handle is-right is-expand" data-v67-handle="expand-both" title="גרור ימינה להרחבה לזוגי (שנינו)"></div>`
: `<div class="v67-side-handle is-left" data-v67-handle="shrink-to-adi" title="גרור פנימה לצמצום לעדי בלבד"></div>
             <div class="v67-side-handle is-right" data-v67-handle="shrink-to-ronen" title="גרור פנימה לצמצום לרונן בלבד"></div>`;
const couplePillHtml = (ev.who === 'adi' || ev.who === 'ronen') && it._cols === 1
? `<button type="button" data-act="v673-ev-make-couple" data-ev-id="${esc(ev.id)}" class="v67-ev-couple-btn" title="הרחב לזוגי (גם שלי וגם שלה)">↔️ זוגי</button>`
: '';
return `
          <div class="v67-ev-tile who-${ev.who} ${isCompact ? 'is-compact' : ''}"
               data-v67-ev="1"
               data-ev-id="${esc(ev.id)}"
               data-ev-who="${esc(ev.who)}"
               data-date="${esc(dateIso)}"
               data-start="${it.startMin}"
               data-end="${it.endMin}"
               data-midnight="${it.isPastMidnight ? '1' : '0'}"
               data-raw-end="${esc(it.rawEndTime)}"
               style="top:${top}%;height:${h}%;${horizStyle}">
            <div class="v67-handle v67-handle-top" data-v67-handle="top" title="גרור לשינוי שעת התחלה"></div>
            ${sideHandlesHtml}
            <div class="v67-ev-head">
              <div class="v67-ev-title">${cat.icon} ${esc(ev.title)}</div>
              ${couplePillHtml}
            </div>
            <div class="v67-ev-meta mono" dir="ltr">${esc(tmStr)}${ev.location ? ` • ${esc(ev.location)}` : ''}</div>
            ${!it.isPastMidnight ? `<div class="v67-handle v67-handle-bot" data-v67-handle="bot" title="גרור לשינוי משך האירוע"></div>` : ''}
          </div>
        `;
}).join('');
return `<div class="v67-ev-slot ${slotCls}">${tiles}</div>`;
};
const evBoth = [
...timedEvs.filter(x => x.ev.who === 'both'),
...timedTasks.filter(x => x.task.assignee === 'both')
];
const evAdi = [
...timedEvs.filter(x => x.ev.who === 'adi'),
...timedTasks.filter(x => x.task.assignee === 'adi')
];
const evRonen = [
...timedEvs.filter(x => x.ev.who === 'ronen'),
...timedTasks.filter(x => x.task.assignee === 'ronen')
];
const hLinesHtml = V67_HOURS.map((h, i) => {
const top = v67MinToPct(h * 60);
const isMajor = (h === 8 || h === 12 || h === 17 || h === 20);
const half = i < V67_HOURS.length - 1
? `<div class="v67-hline-half" style="top:${v67MinToPct(h * 60 + 30)}%"></div>`
: '';
return `<div class="v67-hline ${isMajor ? 'is-major' : ''}" style="top:${top}%"></div>${half}`;
}).join('');
const axisHtml = V67_HOURS.map((h, i) => {
const top = v67MinToPct(h * 60);
const cls = i === 0 ? 'is-first' : i === V67_HOURS.length - 1 ? 'is-last' : '';
return `<span class="v67-axis-lbl mono ${cls}" style="top:${top}%">${String(h).padStart(2, '0')}</span>`;
}).join('');
const freeRailsHtml = freeWins.map(([fs, fe]) => {
const top = v67MinToPct(fs);
const h = Math.max(1.2, +(v67MinToPct(fe) - top).toFixed(3));
return `<div class="v67-free-rail" style="top:${top}%;height:${h}%" title="פנויים ביחד ${minToTime(fs)}–${minToTime(fe)}"></div>`;
}).join('');
const friQuickHtml = isFriday ? `
      <button type="button" data-act="v67-fri-quick" data-partner="adi" data-date="${esc(dateIso)}" class="exp-chip-btn is-adi ${aShifts.length ? 'is-active' : ''}">
        💼 עדי שישי ${aShifts.length ? '✓' : '(08–13)'}
      </button>
      <button type="button" data-act="v67-fri-quick" data-partner="ronen" data-date="${esc(dateIso)}" class="exp-chip-btn is-ronen ${rShifts.length ? 'is-active-ronen' : ''}">
        💼 רונן שישי ${rShifts.length ? '✓' : '(08–13)'}
      </button>
    ` : '';
const weekDays = CalendarEngine.getWeekDays(dateIso).filter(d => d.iso !== dateIso);
const copyTrayHtml = this._v67CopyOpen ? `
      <div class="v67-copy-tray">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
          <strong style="font-size:12px;color:var(--cal-text-1,var(--text-1))">📋 העתק את סידור היום לימים נוספים:</strong>
          <button type="button" data-act="v67-toggle-copy" style="font-size:12px;font-weight:900;color:var(--cal-text-3,var(--text-3))">✕</button>
        </div>
        <div class="seg-bar grid-cols-3">
          <button type="button" data-act="v67-copy-who" data-val="adi" class="${this._v67CopyWho === 'adi' ? 'active-indigo' : ''}">🩷 עדי</button>
          <button type="button" data-act="v67-copy-who" data-val="ronen" class="${this._v67CopyWho === 'ronen' ? 'active-indigo' : ''}">🔵 רונן</button>
          <button type="button" data-act="v67-copy-who" data-val="both" class="${this._v67CopyWho === 'both' ? 'active-indigo' : ''}">שנינו</button>
        </div>
        <div class="v67-copy-days-grid">
          ${weekDays.map(d => `
            <button type="button" data-act="v67-copy-day" data-date="${d.iso}" class="v67-copy-day-btn ${this._v67CopyTargets.has(d.iso) ? 'is-picked' : ''}">
              <span>${d.dowShort}</span>
              <span class="mono" style="font-size:10px;opacity:.85">${d.dayNum}/${d.month + 1}</span>
            </button>
          `).join('')}
        </div>
        <button type="button" data-act="v67-copy-apply" data-date="${esc(dateIso)}" class="btn-emerald" style="width:100%;padding:8px;font-size:12px;${this._v67CopyTargets.size ? '' : 'opacity:.5'}" ${this._v67CopyTargets.size ? '' : 'disabled'}>
          ✓ העתק ל-${this._v67CopyTargets.size || 0} ימים נבחרים
        </button>
      </div>
    ` : '';
return `
      <div class="v67-day-studio" data-v67-date="${esc(dateIso)}">
        <div class="v67-day-head">
          <div class="v67-day-nav">
            <button type="button" data-act="v67-day-step" data-dir="-1" class="v67-step-btn" title="יום קודם">›</button>
            <strong style="font-size:14px;color:var(--cal-text-1,var(--text-1))">${esc(dayTitle)}</strong>
            <button type="button" data-act="v67-day-step" data-dir="1" class="v67-step-btn" title="יום הבא">‹</button>
            ${anyOvr ? '<span class="shift-override-badge">מותאם</span>' : '<span style="font-size:10.5px;font-weight:700;color:var(--cal-text-3,var(--text-3))">(שגרה)</span>'}
          </div>
          <button type="button" data-act="open-cal-event" data-date="${esc(dateIso)}" class="exp-chip-btn is-indigo">+ אירוע</button>
        </div>

        <div class="v67-free-banner ${freeWins.length ? '' : 'is-busy'}">
          ${freeWins.length
? `<span>✨ פנויים ביחד:</span>${freeWins.map(([s, e]) => `<button type="button" data-act="pick-free-slot" data-date="${esc(dateIso)}" data-start="${minToTime(s)}" data-end="${minToTime(Math.min(e, s + 120))}" class="v67-free-chip" title="קבע אירוע משותף בחלון זה">${minToTime(s)}–${minToTime(e)}</button>`).join('')}`
: '<span>🔒 אין חלון פנוי משותף בין 07:00 ל-23:00</span>'}
        </div>

        ${allDayPills.length ? `<div class="v67-allday-strip">${allDayPills.join('')}</div>` : ''}

        <div class="v67-tools-row">
          ${friQuickHtml}
          ${this._v67UndoStack.length ? `<button type="button" data-act="v67-undo" class="exp-chip-btn is-undo">↩️ בטל (${this._v67UndoStack.length})</button>` : ''}
          <button type="button" data-act="v67-toggle-copy" class="exp-chip-btn ${this._v67CopyOpen ? 'is-indigo' : ''}">📋 העתק ליום</button>
          ${anyOvr ? `<button type="button" data-act="v67-reset-day" data-date="${esc(dateIso)}" class="exp-chip-btn">↺ שגרה</button>` : ''}
          <button type="button" data-act="v67-save-routine" data-date="${esc(dateIso)}" class="exp-chip-btn" title="שמור כיום ${HEB_DOW_FULL[dow]} קבוע">📌 קבע ליום ${HEB_DOW_FULL[dow]}</button>
        </div>

        ${copyTrayHtml}

        <div id="v66-drag-hud" class="exp-drag-hud hidden mono"></div>

        <div style="font-size:10px;font-weight:700;color:var(--cal-text-3,var(--text-3))">
          ✨ גע בכל שעה להוספת אירוע • החזק וגרור לבחירת משך ורוחב (זוגי) • ✏️/✂️ לעריכת משמרת
        </div>

        <div class="v67-lanes-head">
          <div style="font-size:9.5px;font-weight:800;color:var(--cal-text-3,var(--text-3));text-align:center">פנוי</div>
          <div class="exp-lane-hdr p-adi">
            <button type="button" data-act="v673-lane-new-event" data-partner="adi" data-date="${esc(dateIso)}" class="exp-lane-hdr-title-btn" title="לחץ להוספת אירוע לעדי">
              <strong>🩷 עדי</strong>
              <span>${esc(formatShiftSummaryPill(aShifts))}</span>
            </button>
            <div style="display:flex;gap:3px">
              <button type="button" data-act="v67-add-hour" data-partner="adi" data-date="${esc(dateIso)}" class="exp-lane-mini" title="הוסף שעה לעדי">+</button>
              ${aShifts.length ? `<button type="button" data-act="v67-day-off" data-partner="adi" data-date="${esc(dateIso)}" class="exp-lane-mini" title="חופש לעדי">🏖️</button>` : ''}
            </div>
          </div>
          <div class="exp-lane-hdr p-ronen">
            <button type="button" data-act="v673-lane-new-event" data-partner="ronen" data-date="${esc(dateIso)}" class="exp-lane-hdr-title-btn" title="לחץ להוספת אירוע לרונן">
              <strong>🔵 רונן</strong>
              <span>${esc(formatShiftSummaryPill(rShifts))}</span>
            </button>
            <div style="display:flex;gap:3px">
              <button type="button" data-act="v67-add-hour" data-partner="ronen" data-date="${esc(dateIso)}" class="exp-lane-mini" title="הוסף שעה לרונן">+</button>
              ${rShifts.length ? `<button type="button" data-act="v67-day-off" data-partner="ronen" data-date="${esc(dateIso)}" class="exp-lane-mini" title="חופש לרונן">🏖️</button>` : ''}
            </div>
          </div>
        </div>

        <div class="v67-scroll-viewport" id="v67-scroll-box" data-date="${esc(dateIso)}">
          <div class="v67-canvas" id="v67-canvas" data-date="${esc(dateIso)}">
            <div class="v67-hlines">
              ${hLinesHtml}
              ${showNow ? `<div class="v67-now-line" style="top:${nowPct}%"></div>` : ''}
            </div>
            <div class="v67-axis">
              ${freeRailsHtml}
              ${axisHtml}
            </div>
            <div class="v67-lane-body p-adi" data-v67-lane="adi" data-date="${esc(dateIso)}">
              ${renderLaneShifts('adi', aShifts)}
            </div>
            <div class="v67-lane-body p-ronen" data-v67-lane="ronen" data-date="${esc(dateIso)}">
              ${renderLaneShifts('ronen', rShifts)}
            </div>
            <div class="v67-events-overlay">
              ${renderEvOverlayGroup('span-both', evBoth)}
              ${renderEvOverlayGroup('lane-adi', evAdi)}
              ${renderEvOverlayGroup('lane-ronen', evRonen)}
            </div>
          </div>
        </div>
      </div>
    `;
};
Proto.buildCalendarView = function () {
const surfCls = this.calSurfaceClass;
const mode = ['day', 'week', 'month'].includes(this.calViewMode) ? this.calViewMode : 'day';
const selDate = this.calSelectedDate || todayISO(0);
const anchorDate = parseLocalDate(mode === 'day' ? selDate : this.calAnchorDate) || new Date();
const today = todayISO(0);
const curWeekSun = CalendarEngine.getWeekStartISO(today);
const viewWeekSun = CalendarEngine.getWeekStartISO(this.calAnchorDate);
const isCurrentPeriod = mode === 'day'
? selDate === today
: mode === 'week'
? viewWeekSun === curWeekSun
: (anchorDate.getFullYear() === new Date().getFullYear() && anchorDate.getMonth() === new Date().getMonth());
const whoFilter = this.calOpts.who || 'all';
const filterWho = (who) => {
if (whoFilter === 'all') return true;
if (whoFilter === 'both') return who === 'both';
return who === whoFilter || who === 'both';
};
const visibleEvents = this.eventsList.filter(ev => filterWho(ev.who));
const visibleTasks = this.calOpts.showTasks
? this.tasksList.filter(t => !t.done && t.dueDate && filterWho(t.assignee))
: [];
const trips = this.tripsList.filter(tr => tr.status !== 'archived' && tr.startDate);
const avMode = this.activeVoice?.mode || '';
const days = CalendarEngine.getWeekDays(this.calAnchorDate);
const d0 = days[0], d6 = days[6];
const headerLabel = mode === 'month'
? `${HEB_MONTHS[anchorDate.getMonth()]} ${anchorDate.getFullYear()}`
: (d0.month === d6.month
? `${HEB_MONTHS[d0.month]} ${d0.year}`
: `${HEB_MONTHS_SHORT[d0.month]}–${HEB_MONTHS_SHORT[d6.month]} ${d6.year}`);
const savedWs = this.workSchedules;
let bodyHtml = '';
let belowCardHtml = '';
try {
if (mode === 'day') {
bodyHtml = `${this.buildV67DayStrip(visibleEvents, trips, visibleTasks)}${this.buildV67DayStudio(selDate, visibleEvents, trips, visibleTasks)}`;
} else if (mode === 'week') {
this.workSchedules = this.getEffectiveWorkSchedulesForWeek(this.calAnchorDate);
bodyHtml = this.buildCalendarWeekGrid(visibleEvents, trips, visibleTasks, whoFilter, { compact: false });
} else {
bodyHtml = this.buildCalendarMonthGrid(anchorDate.getFullYear(), anchorDate.getMonth(), visibleEvents, trips, visibleTasks);
const cells = CalendarEngine.getMonthGrid(anchorDate.getFullYear(), anchorDate.getMonth());
for (const c of cells) {
const cd = parseLocalDate(c.iso);
if (cd && cd.getDay() === 5) {
const worksFri =
CalendarEngine.getEffectiveDayShifts(savedWs.adi, 5, c.iso).length > 0 ||
CalendarEngine.getEffectiveDayShifts(savedWs.ronen, 5, c.iso).length > 0;
if (worksFri) {
bodyHtml = bodyHtml.replace(
`data-date="${c.iso}" class="cal-month-cell `,
`data-date="${c.iso}" class="cal-month-cell has-fri-work `
);
}
}
}
const dObj = parseLocalDate(selDate) || new Date();
const dow = dObj.getDay();
const eff = {};
for (const p of ['ronen', 'adi']) {
const src = savedWs[p] || decodeWorkSchedule({}, p);
eff[p] = { ...src, days: { ...(src.days || {}), [dow]: CalendarEngine.getEffectiveDayShifts(src, dow, selDate) } };
}
this.workSchedules = eff;
belowCardHtml = this.buildCalendarDayDetailCard(selDate, visibleEvents, trips, visibleTasks)
.replace(
`<button type="button" data-act="open-day-shift-override" data-date="${esc(selDate)}"`,
`<button type="button" data-act="v67-open-day" data-date="${esc(selDate)}" class="mini-act indigo">⤢ פתח יום</button><button type="button" data-act="open-day-shift-override" data-date="${esc(selDate)}"`
);
}
} finally {
this.workSchedules = savedWs;
}
return `
      ${this.buildTileVoiceBanner()}
      <section class="v67-cal-head">
        <strong class="v67-cal-title-btn truncate">🗓️ ${esc(headerLabel)}</strong>
        <div class="v67-mode-seg" role="tablist" aria-label="מצב תצוגת לוח">
          <button type="button" data-act="v67-cal-mode" data-val="day" class="${mode === 'day' ? 'is-active' : ''}">יום</button>
          <button type="button" data-act="v67-cal-mode" data-val="week" class="${mode === 'week' ? 'is-active' : ''}">שבוע</button>
          <button type="button" data-act="v67-cal-mode" data-val="month" class="${mode === 'month' ? 'is-active' : ''}">חודש</button>
        </div>
        <div class="v67-cal-icons">
          <button type="button" data-act="open-free-slots" class="icon-btn" title="מתי שניכם פנויים?" style="color:var(--emerald);border-color:rgba(16,185,129,0.35)">✨</button>
          <button type="button" data-act="open-work-schedule" class="icon-btn" title="שגרה שבועית ושישי">🕒</button>
          <button type="button" data-act="tile-voice" data-vmode="tile-cal" class="icon-btn ${avMode === 'tile-cal' ? 'is-listening' : ''}" title="הקרא אירוע">${avMode === 'tile-cal' ? '⏹️' : '🎤'}</button>
        </div>
      </section>

      <section class="v67-cal-controls">
        <div class="v67-who-bar">
          <button type="button" data-act="cal-filter-who" data-val="all" class="v67-who-pill ${whoFilter === 'all' ? 'is-active' : ''}">הכל</button>
          <button type="button" data-act="cal-filter-who" data-val="adi" class="v67-who-pill ${whoFilter === 'adi' ? 'is-active' : ''}">🩷 עדי</button>
          <button type="button" data-act="cal-filter-who" data-val="ronen" class="v67-who-pill ${whoFilter === 'ronen' ? 'is-active' : ''}">🔵 רונן</button>
          <button type="button" data-act="cal-filter-who" data-val="both" class="v67-who-pill ${whoFilter === 'both' ? 'is-active' : ''}">🟣 שנינו</button>
        </div>
        <div style="display:flex;align-items:center;gap:4px">
          ${!isCurrentPeriod ? `<button type="button" data-act="cal-today" class="mini-act indigo">↩️ היום</button>` : ''}
          ${mode !== 'day' ? `
            <button type="button" data-act="cal-nav" data-dir="-1" class="v67-step-btn" title="קודם">›</button>
            <button type="button" data-act="cal-nav" data-dir="1" class="v67-step-btn" title="הבא">‹</button>
          ` : ''}
          <button type="button" data-act="cal-toggle-tasks" class="v67-who-pill ${this.calOpts.showTasks ? 'is-active' : ''}" title="הצג משימות בלוח">📌</button>
        </div>
      </section>

      <section ${mode !== 'day' ? 'id="cal-swipe-area"' : ''} class="card cal-shell ${surfCls}">
        ${bodyHtml}
      </section>

      ${belowCardHtml}
    `;
};
Proto.buildV675ShiftEditSheet = function () {
const d = this._v675ShiftEdit;
if (!d) return '';
const pName = d.partnerId === 'adi' ? '🩷 עדי' : '🔵 רונן';
const dObj = parseLocalDate(d.dateIso) || new Date();
const dateLbl = `יום ${HEB_DOW_FULL[dObj.getDay()]} ${dObj.getDate()}/${dObj.getMonth() + 1}`;
return `
      <div class="sheet-head">
        <strong style="font-size:16px">✏️ עריכת בלוק (${pName})</strong>
        <button type="button" data-act="close-sheet" class="close-btn">✕</button>
      </div>
      <div style="font-size:12px;color:var(--text-2);font-weight:700">${esc(dateLbl)} — הוסף מלל לבלוק או הפוך אותו לאירוע בלוח</div>
      <form id="v675-shift-edit-form" class="stack-sm">
        <div>
          <span class="lbl">מלל / כותרת על הבלוק</span>
          <input type="text" id="v675-sh-label" value="${esc(d.label || '')}" placeholder='למשל: "עבודה מהבית", "רפאל", "פגישה"...' class="field" style="font-weight:800" autocomplete="off" />
        </div>
        <div class="grid-2">
          <label><span class="lbl">שעת התחלה</span><input type="time" id="v675-sh-start" value="${esc(d.start)}" required class="field field-sm mono" /></label>
          <label><span class="lbl">שעת סיום</span><input type="time" id="v675-sh-end" value="${esc(d.end)}" required class="field field-sm mono" /></label>
        </div>
        <button type="submit" class="btn-emerald" style="width:100%;padding:13px;font-size:14px">💾 שמור מלל ושעות</button>
        <div class="grid-2">
          <button type="button" data-act="v675-shift-to-event" class="btn-primary" style="font-size:12px;padding:10px">📅 אירוע חדש בשעות אלו</button>
          <button type="button" data-act="v675-shift-edit-del" class="btn-soft" style="color:var(--rose);font-size:12px;padding:10px">🗑️ מחק בלוק</button>
        </div>
      </form>
    `;
};
const origRenderSheetV675 = Proto.renderSheet;
Proto.renderSheet = function (...args) {
if (this.sheet === 'v675-shift-edit' && this._v675ShiftEdit) {
const root = document.getElementById('sheet-root');
if (root) {
root.innerHTML = `<div id="sheet-backdrop" class="sheet-backdrop"><div class="sheet-panel">${this.buildV675ShiftEditSheet()}</div></div>`;
}
this.syncBodyScrollLock();
document.documentElement.classList.remove('is-peeking-hold');
setTimeout(() => { try { document.getElementById('v675-sh-label')?.focus(); } catch {} }, 30);
return;
}
return origRenderSheetV675.apply(this, args);
};
const origSyncClockV675 = Proto.syncLiveSkyAndClock;
if (origSyncClockV675) {
Proto.syncLiveSkyAndClock = function (...args) {
const out = origSyncClockV675.apply(this, args);
try {
const line = document.querySelector('.v67-now-line');
if (line) {
const now = new Date();
const mins = now.getHours() * 60 + now.getMinutes();
if (mins >= V67_START_MIN && mins <= V67_END_MIN) {
line.style.display = '';
line.style.top = `${v67MinToPct(mins)}%`;
} else {
line.style.display = 'none';
}
}
} catch {}
return out;
};
}
const origRenderMain = Proto.renderMain;
Proto.renderMain = function (...args) {
if (this.tab === 'calendar' && !this._sheetsLoaded && this.ensureSheetsLoaded) {
this.ensureSheetsLoaded().catch(() => {});
}
const prevScroll = document.getElementById('v67-scroll-box');
if (prevScroll) {
this._v67DayScrollTop = prevScroll.scrollTop;
this._v67DayScrollDate = prevScroll.dataset.date || '';
}
const out = origRenderMain.apply(this, args);
if (this.tab === 'calendar' && this.calViewMode === 'day') {
requestAnimationFrame(() => {
const box = document.getElementById('v67-scroll-box');
if (!box) return;
const dt = box.dataset.date || '';
if (this._v67DayScrollDate === dt && this._v67DayScrollTop !== null) {
box.scrollTop = this._v67DayScrollTop;
} else {
let targetPx = V67_PX_PER_HR; 
if (dt === todayISO(0)) {
const hr = new Date().getHours();
if (hr >= 10 && hr <= 21) targetPx = Math.max(0, (hr - 9) * V67_PX_PER_HR);
}
box.scrollTop = targetPx;
this._v67DayScrollTop = box.scrollTop;
this._v67DayScrollDate = dt;
}
});
}
return out;
};
Proto.navigateCalendar = function (dir = 1) {
this._v67CopyOpen = false;
this._v67CopyTargets.clear();
if (this.tab === 'hub' || this.calViewMode === 'week' || this.calViewMode === 'day') {
this.calAnchorDate = addDaysISO(this.calAnchorDate, dir * 7);
if (this.calViewMode === 'day' && this.tab === 'calendar') {
this.calSelectedDate = addDaysISO(this.calSelectedDate || todayISO(0), dir * 7);
this.calAnchorDate = this.calSelectedDate;
} else {
const weekSun = CalendarEngine.getWeekStartISO(this.calAnchorDate);
const curWeekSun = CalendarEngine.getWeekStartISO(todayISO(0));
this.calSelectedDate = weekSun === curWeekSun ? todayISO(0) : weekSun;
}
} else {
const d = parseLocalDate(this.calAnchorDate) || new Date();
const next = new Date(d.getFullYear(), d.getMonth() + dir, 1, 12, 0, 0, 0);
this.calAnchorDate = isoFromDate(next);
this.calSelectedDate = this.calAnchorDate;
}
this.renderMain();
};
let v67Drag = null;
let v67HoldTimer = null;
let v67LastSnap = '';
let v67LaneTap = null;
let v67LaneGhostTimer = null;
let v67LaneHoldTimer = null;
let v67LaneSlotEl = null;
let v67LaneGhostEl = null;
let v67DrawAutoScroll = null;
let v67LastShiftTap = null;
app._v67SheetGuardUntil = 0;
const snap30 = (mins) => Math.round(mins / 30) * 30;
const V67_HOLD_MS = 210;
const V67_LANE_LONG_MS = 260;
const setV67ScrollLock = (locked) => {
const box = document.getElementById('v67-scroll-box');
if (box) box.classList.toggle('is-drag-locked', Boolean(locked));
document.body.classList.toggle('v67-dragging', Boolean(locked));
};
const clearV67HoldTimer = () => {
if (v67HoldTimer) {
clearTimeout(v67HoldTimer);
v67HoldTimer = null;
}
};
const stopV67DrawAutoScroll = () => {
if (v67DrawAutoScroll) {
clearInterval(v67DrawAutoScroll);
v67DrawAutoScroll = null;
}
};
const clearV67LaneHold = () => {
stopV67DrawAutoScroll();
if (v67LaneGhostTimer) { clearTimeout(v67LaneGhostTimer); v67LaneGhostTimer = null; }
if (v67LaneHoldTimer) { clearTimeout(v67LaneHoldTimer); v67LaneHoldTimer = null; }
if (v67LaneSlotEl) {
try { v67LaneSlotEl.remove(); } catch {}
v67LaneSlotEl = null;
}
if (v67LaneGhostEl) {
try { v67LaneGhostEl.remove(); } catch {}
v67LaneGhostEl = null;
}
};
const ensureV67DrawGhost = (partnerId, startMin, endMin, armed = false) => {
const overlay = document.querySelector('#v67-canvas .v67-events-overlay');
if (!overlay) return null;
if (!v67LaneSlotEl || !v67LaneSlotEl.isConnected) {
const slot = document.createElement('div');
slot.className = `v67-ev-slot lane-${partnerId} v67-draw-slot`;
const ghost = document.createElement('div');
ghost.className = `v67-lane-ghost p-${partnerId}${armed ? ' is-armed' : ''}`;
slot.appendChild(ghost);
overlay.appendChild(slot);
v67LaneSlotEl = slot;
v67LaneGhostEl = ghost;
}
const top = v67MinToPct(startMin);
const bot = v67MinToPct(endMin);
const h = Math.max(4.8, +(bot - top).toFixed(3));
v67LaneGhostEl.style.top = `${top}%`;
v67LaneGhostEl.style.height = `${h}%`;
return v67LaneGhostEl;
};
const renderV67DrawState = (st) => {
if (!st || !st.armed) return;
const who = st.isBoth ? 'both' : st.partnerId;
const ghost = ensureV67DrawGhost(st.partnerId, st.startMin, st.endMin, true);
if (!ghost || !v67LaneSlotEl) return;
v67LaneSlotEl.className = `v67-ev-slot ${st.isBoth ? 'span-both' : `lane-${st.partnerId}`} v67-draw-slot`;
const durMin = st.endMin - st.startMin;
const conf = findLiveDragConflict({ kind: 'event', evId: '', evWho: who, dateIso: st.dateIso }, st.startMin, st.endMin);
ghost.className = `v67-lane-ghost is-armed p-${who}${durMin <= 45 ? ' is-compact' : ''}${conf ? ' is-conflict' : ''}`;
const pLbl = who === 'both' ? '🟣 שנינו (זוגי)' : who === 'adi' ? '🩷 עדי' : '🔵 רונן';
const tmStr = `${minToTime(st.startMin)}–${minToTime(st.endMin)}`;
const durStr = formatTileDuration(st.startMin, st.endMin);
if (!ghost._v67Parts) {
ghost.innerHTML = '<div class="v67-lane-ghost-lbl"></div><div class="v67-lane-ghost-time" dir="ltr"></div><div class="v67-lane-ghost-sub"></div>';
ghost._v67Parts = {
lbl: ghost.children[0],
time: ghost.children[1],
sub: ghost.children[2]
};
}
ghost._v67Parts.lbl.textContent = pLbl;
ghost._v67Parts.time.textContent = tmStr;
ghost._v67Parts.sub.textContent = `${durStr} • ${st.isBoth ? 'זוגי ✓' : '↔️ משוך לצד לזוגי'}`;
showV67Hud(`✨ ${pLbl} ${tmStr} (${durStr}) • שחרר למילוי`, conf);
};
const cacheV67DrawGeometry = (st) => {
const canvas = document.getElementById('v67-canvas');
if (!canvas) return;
const cRect = canvas.getBoundingClientRect();
st.cTop = cRect.top;
st.cHeight = Math.max(200, cRect.height);
const startLaneEl = canvas.querySelector(`[data-v67-lane="${st.partnerId}"]`);
const otherId = st.partnerId === 'adi' ? 'ronen' : 'adi';
const otherLaneEl = canvas.querySelector(`[data-v67-lane="${otherId}"]`);
if (startLaneEl && otherLaneEl) {
st.sRect = startLaneEl.getBoundingClientRect();
st.oRect = otherLaneEl.getBoundingClientRect();
}
const box = document.getElementById('v67-scroll-box');
if (box) st.boxRect = box.getBoundingClientRect();
};
const updateV67DrawFromPointer = (st, refreshTop = false) => {
if (!st || !st.armed) return;
if (refreshTop || !st.cHeight) cacheV67DrawGeometry(st);
if (!st.cHeight || st.cHeight <= 0) return;
const dy = st.curClientY - st.y;
if (!st.vertMoved && Math.abs(dy) >= 12) st.vertMoved = true;
let ns = st.startMin, ne = st.endMin;
if (st.vertMoved) {
const ratio = Math.max(0, Math.min(1, (st.curClientY - st.cTop) / st.cHeight));
const rawMin = V67_START_MIN + ratio * V67_SPAN_MIN;
const snapped = snap30(rawMin);
if (rawMin >= st.anchorMin) {
ns = st.anchorMin;
ne = Math.max(st.anchorMin + 30, Math.min(V67_END_MIN, snapped));
} else {
ns = Math.max(V67_START_MIN, Math.min(st.anchorMin - 30, snapped));
ne = Math.min(V67_END_MIN, Math.max(st.anchorMin, ns + 30));
}
}
let nextBoth = st.isBoth;
if (st.sRect && st.oRect) {
const otherIsLeft = st.oRect.left < st.sRect.left;
const dxTowardOther = otherIsLeft ? (st.x - st.curClientX) : (st.curClientX - st.x);
if (!st.isBoth) {
const crossed = otherIsLeft ? (st.curClientX <= st.oRect.right + 4) : (st.curClientX >= st.oRect.left - 4);
if (crossed || dxTowardOther >= 48) nextBoth = true;
} else {
const backInside = otherIsLeft ? (st.curClientX >= st.sRect.left + 16) : (st.curClientX <= st.sRect.right - 16);
if (backInside && dxTowardOther < 24) nextBoth = false;
}
}
const timeChanged = ns !== st.startMin || ne !== st.endMin;
const widthChanged = nextBoth !== st.isBoth;
if (!timeChanged && !widthChanged) return;
st.startMin = ns;
st.endMin = ne;
st.isBoth = nextBoth;
renderV67DrawState(st);
if (widthChanged) {
if (navigator.vibrate) try { navigator.vibrate(12); } catch {}
} else if (timeChanged) {
if (navigator.vibrate) try { navigator.vibrate(4); } catch {}
}
};
const updateEventPartnerWho = (evId, nextWho, toastMsg) => {
const ev = app.eventsMap[evId];
if (!ev || ev.who === nextWho) return;
const prevEv = JSON.parse(JSON.stringify(ev));
pushUndo({
label: nextWho === 'both' ? `הרחבת "${ev.title}" לזוגי` : `שינוי "${ev.title}" ל${USERS[nextWho]?.name || ''}`,
restore: () => app.saveEvent(prevEv, 'ביטול שינוי משתתפים באירוע')
});
app.saveEvent({ ...ev, who: nextWho }, nextWho === 'both' ? 'הרחיב/ה אירוע לזוגי' : 'עדכן/ה משתתף באירוע');
FeedbackEngine.play('pop', app.settings.soundEnabled);
if (toastMsg) app.toast(toastMsg, 'indigo');
};
const showV67Hud = (label, conflictTxt = '') => {
const hud = document.getElementById('v66-drag-hud');
if (!hud) return;
if (!label) {
hud.classList.add('hidden');
hud.classList.remove('is-conflict');
return;
}
hud.textContent = conflictTxt ? `⚠️ חופף ל: ${conflictTxt} • ${label}` : label;
hud.classList.toggle('is-conflict', Boolean(conflictTxt));
hud.classList.remove('hidden');
};
const armV67Drag = (st) => {
if (!st || st.armed) return;
st.armed = true;
st.startY = st.curClientY;
st.startX = st.curClientX;
st.tile.classList.add('is-dragging');
st._tEl = st.tile.querySelector('.v67-tile-time');
st._dEl = st.tile.querySelector('.v67-tile-dur');
st._mEl = st.tile.querySelector('.v67-ev-meta');
setV67ScrollLock(true);
try { st.tile.setPointerCapture(st.pointerId); } catch {}
if (st.mode === 'expand-both') {
showV67Hud('↔️ משוך לצד השני להרחבה לזוגי (שנינו)');
} else if (st.mode === 'shrink-to-adi' || st.mode === 'shrink-to-ronen') {
showV67Hud(st.mode === 'shrink-to-adi' ? '↔️ משוך פנימה לצמצום לעדי בלבד' : '↔️ משוך פנימה לצמצום לרונן בלבד');
} else {
const conf = findLiveDragConflict(st, st.origS, st.origE);
st.tile.classList.toggle('is-conflict', Boolean(conf));
if (st.kind === 'shift') {
const pLbl = st.partnerId === 'adi' ? '🩷 עדי' : '🔵 רונן';
showV67Hud(`↕️ ${pLbl} ${minToTime(st.origS)}–${minToTime(st.origE)} (${formatTileDuration(st.origS, st.origE)})`, conf);
} else {
showV67Hud(`↕️ 📅 ${minToTime(st.origS)}–${minToTime(st.origE)} (${formatTileDuration(st.origS, st.origE)})`, conf);
}
}
if (navigator.vibrate) try { navigator.vibrate(14); } catch {}
};
document.addEventListener('touchstart', (e) => {
if (e.target?.closest?.('.v67-day-studio')) e.stopPropagation();
}, true);
document.addEventListener('touchmove', (e) => {
if ((v67Drag && v67Drag.armed) || (v67LaneTap && v67LaneTap.armed)) {
e.preventDefault();
}
}, { passive: false });
document.addEventListener('mousedown', (e) => {
if (e.target?.closest?.('#v67-canvas')) e.stopPropagation();
}, true);
document.addEventListener('pointerdown', (e) => {
if (app.sheet || app.peekActive) return;
if (e.target?.closest?.('.v67-tile-btn, .v67-shared-skip-btn, .v67-ev-couple-btn')) return;
const shTile = e.target?.closest?.('[data-v67-shift="1"]');
if (shTile) {
const canvas = document.getElementById('v67-canvas');
if (!canvas) return;
const handle = e.target?.closest?.('[data-v67-handle]');
const mode = handle ? handle.dataset.v67Handle : 'move';
const isTouch = e.pointerType === 'touch';
const instantArm = !isTouch || mode !== 'move';
const box = document.getElementById('v67-scroll-box');
const origS = Number(shTile.dataset.start);
const origE = Number(shTile.dataset.end);
const rect = canvas.getBoundingClientRect();
clearV67HoldTimer();
clearV67LaneHold();
v67Drag = {
kind: 'shift',
tile: shTile,
pointerId: e.pointerId,
partnerId: shTile.dataset.partner === 'ronen' ? 'ronen' : 'adi',
dateIso: shTile.dataset.date,
idx: Number(shTile.dataset.idx),
mode,
startX: e.clientX,
startY: e.clientY,
curClientX: e.clientX,
curClientY: e.clientY,
startScrollTop: box ? box.scrollTop : 0,
startWinY: window.scrollY || 0,
canvasTop: rect.top,
canvasH: Math.max(200, rect.height),
origS,
origE,
curS: origS,
curE: origE,
armed: false,
moved: false
};
v67LastSnap = `${origS}-${origE}`;
if (instantArm) {
e.preventDefault();
e.stopPropagation();
armV67Drag(v67Drag);
} else {
const ref = v67Drag;
v67HoldTimer = setTimeout(() => {
v67HoldTimer = null;
if (v67Drag !== ref) return;
const b = document.getElementById('v67-scroll-box');
if ((b && Math.abs(b.scrollTop - ref.startScrollTop) > 3) || Math.abs((window.scrollY || 0) - ref.startWinY) > 3) {
v67Drag = null;
return;
}
armV67Drag(ref);
}, V67_HOLD_MS);
}
return;
}
const evTile = e.target?.closest?.('[data-v67-ev="1"]');
if (evTile) {
const canvas = document.getElementById('v67-canvas');
if (!canvas) return;
const handle = e.target?.closest?.('[data-v67-handle]');
const mode = handle ? handle.dataset.v67Handle : 'move';
const isTouch = e.pointerType === 'touch';
const isHorizontal = mode === 'expand-both' || mode === 'shrink-to-adi' || mode === 'shrink-to-ronen';
const instantArm = !isTouch || mode !== 'move';
const box = document.getElementById('v67-scroll-box');
const origS = Number(evTile.dataset.start);
const origE = Number(evTile.dataset.end);
const rect = canvas.getBoundingClientRect();
const slotW = evTile.parentElement ? evTile.parentElement.getBoundingClientRect().width : 150;
const laneW = evTile.dataset.evWho === 'both' ? Math.max(80, slotW / 2) : Math.max(80, slotW);
clearV67HoldTimer();
clearV67LaneHold();
v67Drag = {
kind: 'event',
tile: evTile,
pointerId: e.pointerId,
evId: evTile.dataset.evId,
evWho: evTile.dataset.evWho || 'both',
dateIso: evTile.dataset.date,
isMidnight: evTile.dataset.midnight === '1',
rawEndTime: evTile.dataset.rawEnd || '',
mode,
isHorizontal,
laneW,
willExpandCouple: false,
shrinkTarget: '',
startX: e.clientX,
startY: e.clientY,
curClientX: e.clientX,
curClientY: e.clientY,
startScrollTop: box ? box.scrollTop : 0,
startWinY: window.scrollY || 0,
canvasH: Math.max(200, rect.height),
origS,
origE,
curS: origS,
curE: origE,
armed: false,
moved: false
};
v67LastSnap = `${origS}-${origE}`;
if (instantArm) {
e.preventDefault();
e.stopPropagation();
if (mode !== 'move') armV67Drag(v67Drag);
else {
v67Drag.armed = true;
try { evTile.setPointerCapture(e.pointerId); } catch {}
}
} else {
const ref = v67Drag;
v67HoldTimer = setTimeout(() => {
v67HoldTimer = null;
if (v67Drag !== ref) return;
const b = document.getElementById('v67-scroll-box');
if ((b && Math.abs(b.scrollTop - ref.startScrollTop) > 3) || Math.abs((window.scrollY || 0) - ref.startWinY) > 3) {
v67Drag = null;
return;
}
armV67Drag(ref);
}, V67_HOLD_MS);
}
return;
}
const lane = e.target?.closest?.('[data-v67-lane]');
if (lane) {
clearV67LaneHold();
const box = document.getElementById('v67-scroll-box');
const partnerId = lane.dataset.v67Lane === 'ronen' ? 'ronen' : 'adi';
const dateIso = lane.dataset.date;
const rect = lane.getBoundingClientRect();
const ratio = rect.height > 0 ? Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)) : 0.3;
const rawMin = V67_START_MIN + ratio * V67_SPAN_MIN;
const snappedStart = Math.max(V67_START_MIN, Math.min(V67_END_MIN - 30, Math.floor(rawMin / 30) * 30));
const snappedEnd = Math.min(V67_END_MIN, snappedStart + 60);
const tapRef = {
lane,
pointerId: e.pointerId,
partnerId,
dateIso,
x: e.clientX,
y: e.clientY,
curClientX: e.clientX,
curClientY: e.clientY,
anchorMin: snappedStart,
startMin: snappedStart,
endMin: snappedEnd,
isBoth: false,
vertMoved: false,
armed: false,
scrollTop: box ? box.scrollTop : 0,
winY: window.scrollY || 0,
ts: Date.now()
};
v67LaneTap = tapRef;
v67LaneGhostTimer = setTimeout(() => {
v67LaneGhostTimer = null;
if (v67LaneTap !== tapRef || tapRef.armed) return;
const b = document.getElementById('v67-scroll-box');
if ((b && Math.abs(b.scrollTop - tapRef.scrollTop) > 3) || Math.abs((window.scrollY || 0) - tapRef.winY) > 3) {
clearV67LaneHold();
v67LaneTap = null;
return;
}
const ghost = ensureV67DrawGhost(partnerId, snappedStart, snappedEnd, false);
if (ghost) {
ghost._v67Parts = null;
const pLbl = partnerId === 'adi' ? '🩷 עדי' : '🔵 רונן';
ghost.innerHTML = `<div class="v67-lane-ghost-lbl">${pLbl} • ${minToTime(snappedStart)}–${minToTime(snappedEnd)}</div><div class="v67-lane-ghost-bar"></div>`;
}
}, 80);
v67LaneHoldTimer = setTimeout(() => {
v67LaneHoldTimer = null;
if (v67LaneTap !== tapRef) return;
const b = document.getElementById('v67-scroll-box');
if ((b && Math.abs(b.scrollTop - tapRef.scrollTop) > 3) || Math.abs((window.scrollY || 0) - tapRef.winY) > 3) {
clearV67LaneHold();
v67LaneTap = null;
return;
}
tapRef.armed = true;
setV67ScrollLock(true);
cacheV67DrawGeometry(tapRef);
try { lane.setPointerCapture(tapRef.pointerId); } catch {}
if (navigator.vibrate) try { navigator.vibrate(14); } catch {}
renderV67DrawState(tapRef);
}, V67_LANE_LONG_MS);
}
});
document.addEventListener('pointermove', (e) => {
if (v67LaneTap) {
if (!v67LaneTap.armed) {
if (Math.abs(e.clientX - v67LaneTap.x) > 14 || Math.abs(e.clientY - v67LaneTap.y) > 14) {
clearV67LaneHold();
v67LaneTap = null;
}
} else {
e.preventDefault();
v67LaneTap.curClientX = e.clientX;
v67LaneTap.curClientY = e.clientY;
updateV67DrawFromPointer(v67LaneTap);
const bRect = v67LaneTap.boxRect;
if (bRect) {
let dir = 0;
if (e.clientY > bRect.bottom - 36) dir = 1;
else if (e.clientY < bRect.top + 36) dir = -1;
if (dir !== 0) {
if (!v67DrawAutoScroll) {
v67DrawAutoScroll = setInterval(() => {
if (!v67LaneTap || !v67LaneTap.armed) { stopV67DrawAutoScroll(); return; }
const bx = document.getElementById('v67-scroll-box');
if (!bx) { stopV67DrawAutoScroll(); return; }
const br = v67LaneTap.boxRect || bx.getBoundingClientRect();
let d = 0;
if (v67LaneTap.curClientY > br.bottom - 36) d = 1;
else if (v67LaneTap.curClientY < br.top + 36) d = -1;
if (d === 0) { stopV67DrawAutoScroll(); return; }
const prevTop = bx.scrollTop;
bx.scrollTop = prevTop + d * 8;
if (bx.scrollTop !== prevTop) updateV67DrawFromPointer(v67LaneTap, true);
}, 28);
}
} else {
stopV67DrawAutoScroll();
}
}
return;
}
}
if (!v67Drag) return;
v67Drag.curClientX = e.clientX;
v67Drag.curClientY = e.clientY;
if (!v67Drag.armed) {
const dx = Math.abs(e.clientX - v67Drag.startX);
const dy = Math.abs(e.clientY - v67Drag.startY);
if (dx > 12 || dy > 12) {
clearV67HoldTimer();
v67Drag = null;
}
return;
}
e.preventDefault();
if (v67Drag.kind === 'event' && v67Drag.isHorizontal) {
const dx = e.clientX - v67Drag.startX;
if (!v67Drag.moved && Math.abs(dx) >= 5) {
v67Drag.moved = true;
v67Drag.tile.classList.add('is-dragging');
}
if (!v67Drag.moved) return;
if (v67Drag.mode === 'expand-both') {
const pull = v67Drag.evWho === 'adi' ? Math.max(0, -dx) : Math.max(0, dx);
const clamped = Math.min(v67Drag.laneW + 10, pull);
if (v67Drag.evWho === 'adi') v67Drag.tile.style.left = `${6 - clamped}px`;
else v67Drag.tile.style.right = `${6 - clamped}px`;
const hit = pull >= 34;
if (hit !== v67Drag.willExpandCouple) {
v67Drag.willExpandCouple = hit;
if (navigator.vibrate) try { navigator.vibrate(hit ? 10 : 4); } catch {}
}
v67Drag.tile.classList.toggle('is-expanding-couple', hit);
showV67Hud(hit ? '🟣 שחרר להרחבה לזוגי (גם שלי וגם שלה)!' : '↔️ המשך למשוך לצד השני להרחבה לזוגי');
} else if (v67Drag.mode === 'shrink-to-adi') {
const pull = Math.max(0, dx);
const clamped = Math.min(v67Drag.laneW + 6, pull);
v67Drag.tile.style.left = `${6 + clamped}px`;
const hit = pull >= 40;
const nextT = hit ? 'adi' : '';
if (nextT !== v67Drag.shrinkTarget) {
v67Drag.shrinkTarget = nextT;
if (navigator.vibrate) try { navigator.vibrate(hit ? 10 : 4); } catch {}
}
v67Drag.tile.classList.toggle('is-shrinking-single', hit);
showV67Hud(hit ? '🩷 שחרר לצמצום לעדי בלבד' : '↔️ משוך פנימה לצמצום לעדי בלבד');
} else if (v67Drag.mode === 'shrink-to-ronen') {
const pull = Math.max(0, -dx);
const clamped = Math.min(v67Drag.laneW + 6, pull);
v67Drag.tile.style.right = `${6 + clamped}px`;
const hit = pull >= 40;
const nextT = hit ? 'ronen' : '';
if (nextT !== v67Drag.shrinkTarget) {
v67Drag.shrinkTarget = nextT;
if (navigator.vibrate) try { navigator.vibrate(hit ? 10 : 4); } catch {}
}
v67Drag.tile.classList.toggle('is-shrinking-single', hit);
showV67Hud(hit ? '🔵 שחרר לצמצום לרונן בלבד' : '↔️ משוך פנימה לצמצום לרונן בלבד');
}
return;
}
const dy = e.clientY - v67Drag.startY;
if (!v67Drag.moved && Math.abs(dy) >= 5) {
v67Drag.moved = true;
v67Drag.tile.classList.add('is-dragging');
}
if (!v67Drag.moved) return;
const deltaMin = (dy / v67Drag.canvasH) * V67_SPAN_MIN;
let ns = v67Drag.origS, ne = v67Drag.origE;
if (v67Drag.mode === 'move') {
const dur = v67Drag.origE - v67Drag.origS;
ns = snap30(v67Drag.origS + deltaMin);
ns = Math.max(V67_START_MIN, Math.min(V67_END_MIN - dur, ns));
ne = ns + dur;
} else if (v67Drag.mode === 'top') {
ns = snap30(v67Drag.origS + deltaMin);
ns = Math.max(V67_START_MIN, Math.min(v67Drag.origE - 30, ns));
} else if (v67Drag.mode === 'bot') {
ne = snap30(v67Drag.origE + deltaMin);
ne = Math.max(v67Drag.origS + 30, Math.min(V67_END_MIN, ne));
}
const snapKey = `${ns}-${ne}`;
if (snapKey === v67LastSnap && ns === v67Drag.curS && ne === v67Drag.curE) return;
v67LastSnap = snapKey;
v67Drag.curS = ns;
v67Drag.curE = ne;
const top = v67MinToPct(ns);
const bot = v67MinToPct(ne);
const h = Math.max(4.6, +(bot - top).toFixed(3));
v67Drag.tile.style.top = `${top}%`;
v67Drag.tile.style.height = `${h}%`;
const conf = findLiveDragConflict(v67Drag, ns, ne);
v67Drag.tile.classList.toggle('is-conflict', Boolean(conf));
if (v67Drag.kind === 'shift') {
v67Drag.tile.classList.toggle('is-compact', (ne - ns) <= 60);
const tEl = v67Drag._tEl || v67Drag.tile.querySelector('.v67-tile-time');
if (tEl) tEl.textContent = `${minToTime(ns)}–${minToTime(ne)}`;
const dEl = v67Drag._dEl || v67Drag.tile.querySelector('.v67-tile-dur');
if (dEl) dEl.textContent = formatTileDuration(ns, ne);
const pLbl = v67Drag.partnerId === 'adi' ? '🩷 עדי' : '🔵 רונן';
showV67Hud(`↕️ ${pLbl} ${minToTime(ns)}–${minToTime(ne)} (${formatTileDuration(ns, ne)})`, conf);
} else {
const mEl = v67Drag._mEl || v67Drag.tile.querySelector('.v67-ev-meta');
const endLbl = v67Drag.isMidnight && v67Drag.rawEndTime ? `${v67Drag.rawEndTime} (+1)` : minToTime(ne);
if (mEl) mEl.textContent = `${minToTime(ns)}–${endLbl}`;
showV67Hud(`↕️ 📅 ${minToTime(ns)}–${endLbl}${v67Drag.isMidnight ? '' : ` (${formatTileDuration(ns, ne)})`}`, conf);
}
if (navigator.vibrate) try { navigator.vibrate(4); } catch {}
});
const finishV67Drag = (e, cancelled = false) => {
if (v67Drag?.tile && v67Drag.pointerId !== undefined) {
try { v67Drag.tile.releasePointerCapture(v67Drag.pointerId); } catch {}
}
if (v67LaneTap?.lane && v67LaneTap.pointerId !== undefined) {
try { v67LaneTap.lane.releasePointerCapture(v67LaneTap.pointerId); } catch {}
}
clearV67HoldTimer();
clearV67LaneHold();
setV67ScrollLock(false);
const bd = document.getElementById('sheet-backdrop');
if (bd && bd.classList.contains('is-finger-down')) {
setTimeout(() => bd.classList.remove('is-finger-down'), 80);
}
if (v67Drag) {
const st = v67Drag;
v67Drag = null;
st.tile.classList.remove('is-dragging', 'is-conflict', 'is-expanding-couple', 'is-shrinking-single');
if (st.isHorizontal) {
st.tile.style.left = '';
st.tile.style.right = '';
}
showV67Hud('');
if (st.kind === 'shift') {
if (!cancelled && st.armed && st.moved && (st.curS !== st.origS || st.curE !== st.origE)) {
const dObj = parseLocalDate(st.dateIso) || new Date();
const sched = decodeWorkSchedule(app.workSchedules[st.partnerId], st.partnerId);
const curShifts = CalendarEngine.getEffectiveDayShifts(sched, dObj.getDay(), st.dateIso).map(b => ({ ...b }));
if (curShifts[st.idx]) {
curShifts[st.idx] = { ...curShifts[st.idx], start: minToTime(st.curS), end: minToTime(st.curE) };
commitPartnerDayShifts(st.dateIso, st.partnerId, curShifts);
FeedbackEngine.play('pop', app.settings.soundEnabled);
}
return;
}
if (!cancelled && !st.moved && st.mode === 'move' && e) {
const box = document.getElementById('v67-scroll-box');
const scrolled = (box && Math.abs(box.scrollTop - st.startScrollTop) > 6) || Math.abs((window.scrollY || 0) - st.startWinY) > 6;
if (!scrolled) {
const canvas = document.getElementById('v67-canvas');
const rect = canvas ? canvas.getBoundingClientRect() : null;
const ratio = rect && rect.height > 0 ? Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)) : 0.35;
const rawMin = V67_START_MIN + ratio * V67_SPAN_MIN;
const startM = Math.max(V67_START_MIN, Math.min(V67_END_MIN - 60, Math.floor(rawMin / 30) * 30));
const endM = Math.min(V67_END_MIN, startM + 60);
openCalEventSafely({
date: st.dateIso,
endDate: st.dateIso,
who: st.partnerId,
allDay: false,
startTime: minToTime(startM),
endTime: minToTime(endM),
_lockDrawnTime: true
});
FeedbackEngine.play('pop', app.settings.soundEnabled);
}
} else if (cancelled && st.armed && st.moved) {
app.renderMainPreservingFocus();
}
return;
}
if (st.kind === 'event') {
if (st.isHorizontal) {
if (!cancelled && st.mode === 'expand-both' && (st.willExpandCouple || !st.moved)) {
updateEventPartnerWho(st.evId, 'both', '🟣 האירוע הורחב לזוגי (גם שלי וגם שלה)!');
} else if (!cancelled && (st.mode === 'shrink-to-adi' || st.mode === 'shrink-to-ronen') && st.shrinkTarget) {
const lbl = st.shrinkTarget === 'adi' ? '🩷 עדי בלבד' : '🔵 רונן בלבד';
updateEventPartnerWho(st.evId, st.shrinkTarget, `האירוע צומצם ל${lbl}`);
}
return;
}
if (!cancelled && !st.moved && st.mode === 'move') {
const box = document.getElementById('v67-scroll-box');
const scrolled = (box && Math.abs(box.scrollTop - st.startScrollTop) > 4) || Math.abs((window.scrollY || 0) - st.startWinY) > 4;
if (!scrolled) openCalEventSafely({ id: st.evId });
return;
}
if (!cancelled && st.armed && st.moved && (st.curS !== st.origS || st.curE !== st.origE)) {
const ev = app.eventsMap[st.evId];
if (ev) {
const prevEv = JSON.parse(JSON.stringify(ev));
pushUndo({
label: `הזזת "${ev.title}"`,
restore: () => app.saveEvent(prevEv, 'ביטול הזזת אירוע')
});
const nextEv = {
...ev,
startTime: minToTime(st.curS),
endTime: st.isMidnight ? ev.endTime : minToTime(st.curE),
endDate: st.isMidnight ? ev.endDate : ev.date
};
app.saveEvent(nextEv, 'הזיז/ה שעת אירוע');
FeedbackEngine.play('pop', app.settings.soundEnabled);
}
} else if (cancelled && st.armed && st.moved) {
app.renderMainPreservingFocus();
}
return;
}
}
if (v67LaneTap && v67LaneTap.armed) {
const lt = v67LaneTap;
v67LaneTap = null;
showV67Hud('');
if (!cancelled) {
const who = lt.isBoth ? 'both' : lt.partnerId;
openCalEventSafely({
date: lt.dateIso,
endDate: lt.dateIso,
who,
allDay: false,
startTime: minToTime(lt.startMin),
endTime: minToTime(lt.endMin),
_lockDrawnTime: true
});
FeedbackEngine.play('pop', app.settings.soundEnabled);
}
return;
}
if (!cancelled && v67LaneTap) {
const lt = v67LaneTap;
v67LaneTap = null;
const box = document.getElementById('v67-scroll-box');
if ((box && Math.abs(box.scrollTop - lt.scrollTop) > 6) || Math.abs((window.scrollY || 0) - lt.winY) > 6) return;
openCalEventSafely({
date: lt.dateIso,
endDate: lt.dateIso,
who: lt.partnerId,
allDay: false,
startTime: minToTime(lt.startMin),
endTime: minToTime(lt.endMin),
_lockDrawnTime: true
});
FeedbackEngine.play('pop', app.settings.soundEnabled);
} else {
v67LaneTap = null;
}
};
document.addEventListener('pointerup', (e) => finishV67Drag(e, false));
document.addEventListener('pointercancel', (e) => finishV67Drag(e, true));
document.addEventListener('click', (e) => {
const dayCol = e.target?.closest?.('.cal-day-col[data-date]');
if (dayCol && !e.target?.closest?.('.cal-ev-block, button')) {
const dt = dayCol.dataset.date;
if (dt) {
e.preventDefault();
e.stopImmediatePropagation();
app.userNavigated = true;
app.tab = 'calendar';
app.calViewMode = 'day';
app.calSelectedDate = dt;
app.calAnchorDate = dt;
app._v67CopyOpen = false;
app.renderHeader();
app.renderMain();
app.renderNav();
window.scrollTo(0, 0);
return;
}
}
const dayHd = e.target?.closest?.('.cal-day-hd[data-date]');
if (dayHd && app.tab === 'calendar' && app.calViewMode === 'week') {
const dt = dayHd.dataset.date;
if (dt) {
e.preventDefault();
e.stopImmediatePropagation();
app.calViewMode = 'day';
app.calSelectedDate = dt;
app.calAnchorDate = dt;
app.renderMain();
return;
}
}
const mCell = e.target?.closest?.('.cal-month-cell[data-date]');
if (mCell && app.tab === 'calendar' && app.calViewMode === 'month') {
const dt = mCell.dataset.date;
if (dt && dt === app.calSelectedDate) {
e.preventDefault();
e.stopImmediatePropagation();
app.calViewMode = 'day';
app.calAnchorDate = dt;
app.renderMain();
return;
}
}
const btn = e.target?.closest?.('[data-act]');
if (!btn) return;
const act = btn.dataset.act;
if (act === 'v67-cal-mode') {
e.preventDefault(); e.stopImmediatePropagation();
const val = ['day', 'week', 'month'].includes(btn.dataset.val) ? btn.dataset.val : 'day';
app.calViewMode = val;
app._v67CopyOpen = false;
if (val === 'day' && !app.calSelectedDate) app.calSelectedDate = todayISO(0);
if (val === 'day') app.calAnchorDate = app.calSelectedDate;
app.renderMain();
return;
}
if (act === 'v67-open-day') {
e.preventDefault(); e.stopImmediatePropagation();
const dt = btn.dataset.date || app.calSelectedDate || todayISO(0);
app.userNavigated = true;
app.tab = 'calendar';
app.calViewMode = 'day';
app.calSelectedDate = dt;
app.calAnchorDate = dt;
app._v67CopyOpen = false;
app.renderHeader();
app.renderMain();
app.renderNav();
window.scrollTo(0, 0);
return;
}
if (act === 'v67-pick-day') {
e.preventDefault(); e.stopImmediatePropagation();
const dt = btn.dataset.date;
if (!dt) return;
app.calSelectedDate = dt;
app.calAnchorDate = dt;
app._v67CopyOpen = false;
app._v67CopyTargets.clear();
app.renderMain();
return;
}
if (act === 'v67-day-step') {
e.preventDefault(); e.stopImmediatePropagation();
const dir = Number(btn.dataset.dir) || 1;
const next = addDaysISO(app.calSelectedDate || todayISO(0), dir);
app.calSelectedDate = next;
app.calAnchorDate = next;
app._v67CopyOpen = false;
app._v67CopyTargets.clear();
app.renderMain();
return;
}
if (act === 'v67-split-shift') {
e.preventDefault(); e.stopImmediatePropagation();
const p = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
const dt = btn.dataset.date;
const idx = Number(btn.dataset.idx);
const dObj = parseLocalDate(dt) || new Date();
const sched = decodeWorkSchedule(app.workSchedules[p], p);
const cur = CalendarEngine.getEffectiveDayShifts(sched, dObj.getDay(), dt).map(b => ({ ...b }));
commitPartnerDayShifts(dt, p, splitShiftAtIdx(cur, idx));
FeedbackEngine.play('pop', app.settings.soundEnabled);
return;
}
if (act === 'v67-del-shift') {
e.preventDefault(); e.stopImmediatePropagation();
const p = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
const dt = btn.dataset.date;
const idx = Number(btn.dataset.idx);
const dObj = parseLocalDate(dt) || new Date();
const sched = decodeWorkSchedule(app.workSchedules[p], p);
const cur = CalendarEngine.getEffectiveDayShifts(sched, dObj.getDay(), dt).map(b => ({ ...b }));
cur.splice(idx, 1);
commitPartnerDayShifts(dt, p, cur, `המקטע הוסר (${USERS[p].name})`);
return;
}
if (act === 'v67-day-off') {
e.preventDefault(); e.stopImmediatePropagation();
const p = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
const dt = btn.dataset.date;
commitPartnerDayShifts(dt, p, [], `🏖️ הוגדר חופש ל${USERS[p].name}`);
return;
}
if (act === 'v67-add-hour') {
e.preventDefault(); e.stopImmediatePropagation();
const p = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
const dt = btn.dataset.date;
const dObj = parseLocalDate(dt) || new Date();
const dow = dObj.getDay();
const sched = decodeWorkSchedule(app.workSchedules[p], p);
const cur = CalendarEngine.getEffectiveDayShifts(sched, dow, dt).map(b => ({ ...b }));
if (cur.length < 6) {
if (!cur.length) {
cur.push(dow === 5 ? { start: '08:00', end: '13:00' } : { start: '08:00', end: '09:00' });
} else {
const ivs = shiftsToIntervals(cur);
const lastEnd = ivs[ivs.length - 1][1];
const sM = Math.min(1320, lastEnd + 60);
cur.push({ start: minToTime(sM), end: minToTime(Math.min(V67_END_MIN, sM + 60)) });
}
commitPartnerDayShifts(dt, p, cur);
FeedbackEngine.play('pop', app.settings.soundEnabled);
}
return;
}
if (act === 'v67-fri-quick') {
e.preventDefault(); e.stopImmediatePropagation();
const p = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
const dt = btn.dataset.date;
const sched = decodeWorkSchedule(app.workSchedules[p], p);
const cur = CalendarEngine.getEffectiveDayShifts(sched, 5, dt);
if (cur.length) {
commitPartnerDayShifts(dt, p, [], `🏖️ ${USERS[p].name} בחופש בשישי זה`);
} else {
const friTpl = (sched.days?.[5] && sched.days[5].length) ? sched.days[5] : [{ start: '08:00', end: '13:00' }];
commitPartnerDayShifts(dt, p, friTpl, `💼 נוספה עבודה בשישי ל${USERS[p].name}`);
}
FeedbackEngine.play('complete', app.settings.soundEnabled);
return;
}
if (act === 'v67-reset-day') {
e.preventDefault(); e.stopImmediatePropagation();
const dt = btn.dataset.date;
const snaps = {
ronen: JSON.parse(JSON.stringify(decodeWorkSchedule(app.workSchedules.ronen, 'ronen'))),
adi: JSON.parse(JSON.stringify(decodeWorkSchedule(app.workSchedules.adi, 'adi')))
};
pushUndo({
label: 'איפוס לשגרה',
restore: () => {
app.saveWorkSchedule('ronen', snaps.ronen);
app.saveWorkSchedule('adi', snaps.adi);
}
});
for (const p of ['ronen', 'adi']) {
const sched = decodeWorkSchedule(app.workSchedules[p], p);
if (sched.overrides && Object.prototype.hasOwnProperty.call(sched.overrides, dt)) {
const nextOvr = { ...sched.overrides };
delete nextOvr[dt];
app.saveWorkSchedule(p, { ...sched, overrides: nextOvr });
}
}
app.toast(`↺ ${formatShortHebDate(dt)} הוחזר לשגרה`, 'indigo');
return;
}
if (act === 'v67-save-routine') {
e.preventDefault(); e.stopImmediatePropagation();
const dt = btn.dataset.date;
const dObj = parseLocalDate(dt) || new Date();
const dow = dObj.getDay();
const snaps = {
ronen: JSON.parse(JSON.stringify(decodeWorkSchedule(app.workSchedules.ronen, 'ronen'))),
adi: JSON.parse(JSON.stringify(decodeWorkSchedule(app.workSchedules.adi, 'adi')))
};
pushUndo({
label: `שמירת שגרת יום ${HEB_DOW_FULL[dow]}`,
restore: () => {
app.saveWorkSchedule('ronen', snaps.ronen);
app.saveWorkSchedule('adi', snaps.adi);
}
});
for (const p of ['ronen', 'adi']) {
const sched = decodeWorkSchedule(app.workSchedules[p], p);
const eff = CalendarEngine.getEffectiveDayShifts(sched, dow, dt).map(b => ({ ...b }));
const nextDays = { ...(sched.days || {}), [dow]: eff };
const nextOvr = { ...(sched.overrides || {}) };
delete nextOvr[dt];
const extra = dow === 5 ? { fridayMode: eff.length ? (sched.fridayMode === 'alternate' ? 'alternate' : 'every') : 'off' } : {};
app.saveWorkSchedule(p, { ...sched, days: nextDays, overrides: nextOvr, ...extra });
}
FeedbackEngine.play('complete', app.settings.soundEnabled);
app.toast(`📌 נשמר כשגרה הקבועה של יום ${HEB_DOW_FULL[dow]}!`, 'emerald');
return;
}
if (act === 'v67-undo') {
e.preventDefault(); e.stopImmediatePropagation();
const item = app._v67UndoStack.pop();
if (item && typeof item.restore === 'function') {
item.restore();
FeedbackEngine.play('pop', app.settings.soundEnabled);
app.toast(`↩️ בוטל: ${item.label}`, 'indigo');
}
return;
}
if (act === 'v67-toggle-copy') {
e.preventDefault(); e.stopImmediatePropagation();
app._v67CopyOpen = !app._v67CopyOpen;
if (!app._v67CopyOpen) app._v67CopyTargets.clear();
app.renderMain();
return;
}
if (act === 'v67-copy-who') {
e.preventDefault(); e.stopImmediatePropagation();
app._v67CopyWho = ['adi', 'ronen', 'both'].includes(btn.dataset.val) ? btn.dataset.val : 'adi';
app.renderMain();
return;
}
if (act === 'v67-copy-day') {
e.preventDefault(); e.stopImmediatePropagation();
const dt = btn.dataset.date;
if (dt) {
if (app._v67CopyTargets.has(dt)) app._v67CopyTargets.delete(dt);
else app._v67CopyTargets.add(dt);
app.renderMain();
}
return;
}
if (act === 'v67-copy-apply') {
e.preventDefault(); e.stopImmediatePropagation();
const srcDate = btn.dataset.date;
const targets = Array.from(app._v67CopyTargets);
if (!srcDate || !targets.length) return;
const dObj = parseLocalDate(srcDate) || new Date();
const dow = dObj.getDay();
const partners = app._v67CopyWho === 'both' ? ['adi', 'ronen'] : [app._v67CopyWho];
const snaps = {};
for (const p of partners) snaps[p] = JSON.parse(JSON.stringify(decodeWorkSchedule(app.workSchedules[p], p)));
pushUndo({
label: `העתקה ל-${targets.length} ימים`,
restore: () => {
for (const p of partners) app.saveWorkSchedule(p, snaps[p]);
}
});
for (const p of partners) {
const sched = decodeWorkSchedule(app.workSchedules[p], p);
const srcShifts = CalendarEngine.getEffectiveDayShifts(sched, dow, srcDate).map(b => ({ ...b }));
const nextOvr = { ...(sched.overrides || {}) };
for (const tDate of targets) nextOvr[tDate] = srcShifts.map(b => ({ ...b }));
app.saveWorkSchedule(p, { ...sched, overrides: nextOvr });
}
app._v67CopyOpen = false;
app._v67CopyTargets.clear();
app.renderMain();
FeedbackEngine.play('complete', app.settings.soundEnabled);
app.toast(`📋 הסידור הועתק ל-${targets.length} ימים!`, 'emerald');
return;
}
if (act === 'ws-add-shift' && app.workScheduleDraft) {
e.preventDefault(); e.stopImmediatePropagation();
const p = app.workScheduleTab === 'ronen' ? 'ronen' : 'adi';
const dow = Number(btn.dataset.dow);
const arr = app.workScheduleDraft[p].days[dow] || [];
if (arr.length < 6) {
if (arr.length === 0) {
arr.push(dow === 5 ? { start: '08:00', end: '13:00' } : { start: '08:00', end: '16:00' });
} else {
const ivs = shiftsToIntervals(arr);
const lastEnd = ivs.length ? ivs[ivs.length - 1][1] : 960;
const sM = Math.min(1320, lastEnd + 60);
arr.push({ start: minToTime(sM), end: minToTime(Math.min(V67_END_MIN, sM + 60)) });
}
app.workScheduleDraft[p].days[dow] = arr;
if (dow === 5 && app.workScheduleDraft[p].fridayMode === 'off') {
app.workScheduleDraft[p].fridayMode = 'every';
}
app.renderSheet();
}
return;
}
if (act === 'v66-ws-friday-mode' && app.workScheduleDraft) {
e.preventDefault(); e.stopImmediatePropagation();
const p = app.workScheduleTab === 'ronen' ? 'ronen' : 'adi';
const mode = ['off', 'every', 'alternate'].includes(btn.dataset.val) ? btn.dataset.val : 'off';
const sched = app.workScheduleDraft[p];
sched.fridayMode = mode;
if (mode === 'off') {
sched.days[5] = [];
} else {
if (!sched.days[5] || !sched.days[5].length) {
sched.days[5] = [{ start: '08:00', end: '13:00' }];
}
if (mode === 'alternate' && !sched.fridayAnchor) {
sched.fridayAnchor = getNextFridayISO(todayISO(0));
}
}
app.renderSheet();
return;
}
if (act === 'v66-ws-friday-flip' && app.workScheduleDraft) {
e.preventDefault(); e.stopImmediatePropagation();
const p = app.workScheduleTab === 'ronen' ? 'ronen' : 'adi';
const sched = app.workScheduleDraft[p];
const nextFri = getNextFridayISO(todayISO(0));
const curAnchor = sched.fridayAnchor || nextFri;
const curWorks = isAlternateFridayWorking(nextFri, curAnchor);
sched.fridayAnchor = curWorks ? addDaysISO(nextFri, 7) : nextFri;
app.renderSheet();
return;
}
}, true);
const buildV671WorkScheduleSheet = function () {
const tab = this.workScheduleTab === 'ronen' ? 'ronen' : this.workScheduleTab === 'shared' ? 'shared' : 'adi';
if (tab !== 'shared') {
let html = buildV66WorkScheduleSheet.call(this);
html = html.replace('🕒 שעות עבודה ופסי LED בלוח', '🕒 משמרות ולוז משותף קבוע');
html = html.replace(
`<div class="seg-bar grid-cols-2">
        <button type="button" data-act="ws-tab" data-val="adi" class="${tab === 'adi' ? 'active-indigo' : ''}">🩷 עדי</button>
        <button type="button" data-act="ws-tab" data-val="ronen" class="${tab === 'ronen' ? 'active-indigo' : ''}">🔵 רונן</button>
      </div>`,
`<div class="seg-bar grid-cols-3">
        <button type="button" data-act="ws-tab" data-val="adi" class="${tab === 'adi' ? 'active-indigo' : ''}">🩷 עדי</button>
        <button type="button" data-act="ws-tab" data-val="ronen" class="${tab === 'ronen' ? 'active-indigo' : ''}">🔵 רונן</button>
        <button type="button" data-act="ws-tab" data-val="shared" class="">🟣 לוז משותף</button>
      </div>`
);
return html;
}
const sh = this.workScheduleDraft.shared || decodeSharedSchedule({});
this.workScheduleDraft.shared = sh;
return `
      <div class="sheet-head">
        <strong style="font-size:16px">🟣 לוז משותף קבוע (שבועי)</strong>
        <button type="button" data-act="close-sheet" class="close-btn">✕</button>
      </div>
      <div style="font-size:12px;color:var(--text-2);line-height:1.45">
        פעילויות קבועות של שניכם (אימון, ארוחת שישי, פילאטיס, ערב זוגי) — מופיעות אוטומטית בכל שבוע לרוחב שני המסלולים ונלקחות בחשבון ב-<strong>✨ פנויים ביחד</strong>.
      </div>
      <div class="seg-bar grid-cols-3">
        <button type="button" data-act="ws-tab" data-val="adi">🩷 עדי</button>
        <button type="button" data-act="ws-tab" data-val="ronen">🔵 רונן</button>
        <button type="button" data-act="ws-tab" data-val="shared" class="active-indigo">🟣 לוז משותף</button>
      </div>
      <button type="button" data-act="v671-sh-toggle-enabled" class="switch-row">
        <div style="text-align:right">
          <div style="font-size:12px;font-weight:800">הצג לוז משותף קבוע בלוח השנה</div>
          <div style="font-size:10px;color:var(--text-2)">ניתן לכבות זמנית בלי למחוק את הפעילויות</div>
        </div>
        <span class="toggle-pill ${sh.enabled ? 'on' : ''}"></span>
      </button>
      <div class="v67-shared-routine-card">
        <div style="font-size:11.5px;font-weight:800;color:var(--indigo)">⚡ תבניות מהירות (מוסיף ליום הנבחר או לחץ "+ לוז משותף" בכל יום):</div>
        <div class="chip-strip no-scroll">
          ${V671_SHARED_PRESETS.map((pr, idx) => `<button type="button" data-act="v671-sh-preset" data-idx="${idx}" class="chip">${pr.icon} ${esc(pr.title)}</button>`).join('')}
        </div>
      </div>
      <div class="stack-sm">
        ${[0, 1, 2, 3, 4, 5, 6].map(dow => {
const items = sh.days[dow] || [];
return `
            <div class="ws-day-card">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
                <strong style="font-size:12.5px">יום ${HEB_DOW_FULL[dow]} ${items.length ? `<span class="badge badge-indigo">${items.length}</span>` : '<span style="color:var(--text-3);font-weight:700;font-size:11px">(אין קבוע)</span>'}</strong>
                ${items.length < 8 ? `<button type="button" data-act="v671-sh-add" data-dow="${dow}" class="mini-act indigo">+ לוז משותף</button>` : ''}
              </div>
              ${items.map((b, idx) => `
                <div class="v67-shared-row">
                  <div class="v67-shared-row-top">
                    <span style="font-size:15px">${esc(b.icon || '🟣')}</span>
                    <input type="text" data-sh-dow="${dow}" data-sh-idx="${idx}" data-sh-field="title" value="${esc(b.title)}" placeholder="שם הפעילות (למשל אימון משותף)" class="field field-sm" style="flex:1;font-weight:800" />
                    <button type="button" data-act="v671-sh-del" data-dow="${dow}" data-idx="${idx}" class="mini-act rose" title="הסר">✕</button>
                  </div>
                  <div class="v67-shared-row-times">
                    <input type="time" data-sh-dow="${dow}" data-sh-idx="${idx}" data-sh-field="start" value="${esc(b.start)}" class="field field-sm mono" />
                    <span style="font-size:11px;color:var(--text-3);font-weight:800">עד</span>
                    <input type="time" data-sh-dow="${dow}" data-sh-idx="${idx}" data-sh-field="end" value="${esc(b.end)}" class="field field-sm mono" />
                  </div>
                </div>
              `).join('')}
            </div>
          `;
}).join('')}
      </div>
      <button type="button" data-act="ws-save" class="btn-emerald" style="width:100%;padding:13px;font-size:14px">💾 שמור משמרות ולוז משותף</button>
    `;
};
const prevBuildV67DayStrip = Proto.buildV67DayStrip;
Proto.buildV67DayStrip = function (visibleEvents, trips, visibleTasks) {
const days = CalendarEngine.getWeekDays(this.calAnchorDate);
const virtualShared = getVirtualSharedEventsForDates(days.map(d => d.iso));
return prevBuildV67DayStrip.call(this, [...visibleEvents, ...virtualShared], trips, visibleTasks);
};
const prevBuildV67DayStudio = Proto.buildV67DayStudio;
Proto.buildV67DayStudio = function (dateIso, visibleEvents, trips, visibleTasks) {
const dObj = parseLocalDate(dateIso) || new Date();
const dow = dObj.getDay();
const shBlocks = CalendarEngine.getEffectiveSharedBlocks(this.workSchedules?.shared, dow, dateIso);
const shEvents = shBlocks.map(b => makeVirtualSharedEvent(b, dateIso));
let html = prevBuildV67DayStudio.call(this, dateIso, visibleEvents, trips, visibleTasks);
html = html.replace(
`<button type="button" data-act="open-cal-event" data-date="${esc(dateIso)}" class="exp-chip-btn is-indigo">+ אירוע</button>`,
`<button type="button" data-act="v671-add-shared" data-date="${esc(dateIso)}" class="v67-btn-shared">+ 🟣 לוז משותף</button>`
);
html = html.replace(
'<button type="button" data-act="v67-toggle-copy"',
'<button type="button" data-act="v671-open-shared-sched" class="exp-chip-btn is-indigo">🟣 לוז קבוע</button><button type="button" data-act="v67-toggle-copy"'
);
if (shBlocks.length) {
const allTrips = this.tripsList.filter(tr => tr.status !== 'archived' && tr.startDate);
const freeWins = computeDayFreeWindows(dateIso, this.workSchedules, [...this.eventsList, ...shEvents], allTrips, 30);
const freeBannerInner = freeWins.length
? `<span>✨ פנויים ביחד:</span>${freeWins.map(([s, e]) => `<button type="button" data-act="pick-free-slot" data-date="${esc(dateIso)}" data-start="${minToTime(s)}" data-end="${minToTime(Math.min(e, s + 120))}" class="v67-free-chip" title="קבע אירוע משותף בחלון זה">${minToTime(s)}–${minToTime(e)}</button>`).join('')}`
: '<span>🔒 אין חלון פנוי משותף בין 07:00 ל-23:00</span>';
html = html.replace(
/<div class="v67-free-banner[^"]*">[\s\S]*?<\/div>/,
`<div class="v67-free-banner ${freeWins.length ? '' : 'is-busy'}">${freeBannerInner}</div>`
);
const freeRailsHtml = freeWins.map(([fs, fe]) => {
const top = v67MinToPct(fs);
const h = Math.max(1.2, +(v67MinToPct(fe) - top).toFixed(3));
return `<div class="v67-free-rail" style="top:${top}%;height:${h}%" title="פנויים ביחד ${minToTime(fs)}–${minToTime(fe)}"></div>`;
}).join('');
html = html.replace(/(<div class="v67-axis">)[\s\S]*?(<span class="v67-axis-lbl)/, `$1\n              ${freeRailsHtml}\n              $2`);
const shTilesHtml = shBlocks.map(b => {
const sm = timeToMin(b.start), em = timeToMin(b.end);
if (sm === null || em === null || em <= sm) return '';
const top = v67MinToPct(sm);
const bot = v67MinToPct(em);
const h = Math.max(5.0, +(bot - top).toFixed(3));
return `
          <div class="v67-ev-tile who-both is-shared-routine"
               data-act="v671-open-shared-sched"
               style="top:${top}%;height:${h}%"
               title="לוז משותף קבוע — לחץ לעריכה">
            <button type="button" data-act="v671-skip-shared-day" data-date="${esc(dateIso)}" data-id="${esc(b.id)}" class="v67-shared-skip-btn" title="בטל ליום זה בלבד">✕</button>
            <div class="v67-ev-title">🔁 ${esc(b.icon || '🟣')} ${esc(b.title)}</div>
            <div class="v67-ev-meta mono" dir="ltr">${esc(b.start)}–${esc(b.end)} • לוז משותף קבוע</div>
          </div>
        `;
}).join('');
html = html.replace(
'<div class="v67-events-overlay">',
`<div class="v67-events-overlay"><div class="v67-ev-slot span-both">${shTilesHtml}</div>`
);
}
return html;
};
const prevBuildCalViewV67 = Proto.buildCalendarView;
Proto.buildCalendarView = function () {
const mode = ['day', 'week', 'month'].includes(this.calViewMode) ? this.calViewMode : 'day';
let html = prevBuildCalViewV67.call(this);
if (mode !== 'day') {
const selDt = this.calSelectedDate || todayISO(0);
html = html.replace(
`<button type="button" data-act="cal-toggle-tasks"`,
`<button type="button" data-act="v671-add-shared" data-date="${esc(selDt)}" class="v67-btn-shared" style="padding:4px 8px;font-size:11px">+ 🟣 לוז משותף</button><button type="button" data-act="cal-toggle-tasks"`
);
}
return html;
};
const prevBuildCalWeekGrid = Proto.buildCalendarWeekGrid;
Proto.buildCalendarWeekGrid = function (visibleEvents, trips, visibleTasks, whoFilter, opts = {}) {
const days = CalendarEngine.getWeekDays(this.calAnchorDate);
const virtualShared = getVirtualSharedEventsForDates(days.map(d => d.iso));
return prevBuildCalWeekGrid.call(this, [...visibleEvents, ...virtualShared], trips, visibleTasks, whoFilter, opts);
};
const prevBuildCalMonthGrid = Proto.buildCalendarMonthGrid;
Proto.buildCalendarMonthGrid = function (year, month, visibleEvents, trips, visibleTasks) {
const cells = CalendarEngine.getMonthGrid(year, month);
const virtualShared = getVirtualSharedEventsForDates(cells.map(c => c.iso));
return prevBuildCalMonthGrid.call(this, year, month, [...visibleEvents, ...virtualShared], trips, visibleTasks);
};
const prevBuildCalDayCard = Proto.buildCalendarDayDetailCard;
Proto.buildCalendarDayDetailCard = function (dateIso, visibleEvents, trips, visibleTasks) {
const virtualShared = getVirtualSharedEventsForDates([dateIso]);
return prevBuildCalDayCard.call(this, dateIso, [...visibleEvents, ...virtualShared], trips, visibleTasks);
};
app._v70BuildWorkScheduleSheet = buildV671WorkScheduleSheet;
Proto.buildWorkScheduleSheet = buildV671WorkScheduleSheet;
document.addEventListener('input', (e) => {
const el = e.target;
if (el?.dataset?.shDow !== undefined && app.workScheduleDraft?.shared) {
const dow = Number(el.dataset.shDow), idx = Number(el.dataset.shIdx), f = el.dataset.shField;
const item = app.workScheduleDraft.shared.days?.[dow]?.[idx];
if (item && f) item[f] = el.value;
}
}, true);
document.addEventListener('change', (e) => {
const el = e.target;
if (el?.dataset?.shDow !== undefined && app.workScheduleDraft?.shared) {
const dow = Number(el.dataset.shDow), idx = Number(el.dataset.shIdx), f = el.dataset.shField;
const item = app.workScheduleDraft.shared.days?.[dow]?.[idx];
if (item && f) item[f] = el.value;
}
});
document.addEventListener('submit', (e) => {
const form = e.target;
if (form?.id === 'v675-shift-edit-form' && app._v675ShiftEdit) {
e.preventDefault();
e.stopImmediatePropagation();
const d = app._v675ShiftEdit;
const label = (document.getElementById('v675-sh-label')?.value || '').trim().slice(0, 40);
const start = document.getElementById('v675-sh-start')?.value || d.start;
const end = document.getElementById('v675-sh-end')?.value || d.end;
const sm = timeToMin(start), em = timeToMin(end);
if (sm === null || em === null || em <= sm) {
app.toast('שעת הסיום צריכה להיות אחרי שעת ההתחלה', 'amber');
return;
}
const dObj = parseLocalDate(d.dateIso) || new Date();
const sched = decodeWorkSchedule(app.workSchedules[d.partnerId], d.partnerId);
const cur = CalendarEngine.getEffectiveDayShifts(sched, dObj.getDay(), d.dateIso).map(b => ({ ...b }));
if (cur[d.idx]) {
cur[d.idx] = label ? { start, end, label } : { start, end };
commitPartnerDayShifts(d.dateIso, d.partnerId, cur, label ? `💾 נשמר: "${label}"` : '💾 שעות הבלוק עודכנו');
}
app.sheet = null;
app._v675ShiftEdit = null;
app.renderSheet();
app.renderNav();
FeedbackEngine.play('complete', app.settings.soundEnabled);
return;
}
}, true);
document.addEventListener('click', (e) => {
const btn = e.target?.closest?.('[data-act]');
if (!btn) return;
const act = btn.dataset.act;
if (act === 'v671-skip-shared-day') {
e.preventDefault(); e.stopImmediatePropagation();
const dt = btn.dataset.date;
const bid = btn.dataset.id;
if (!dt || !bid) return;
const dObj = parseLocalDate(dt) || new Date();
const sh = decodeSharedSchedule(app.workSchedules.shared);
const prevSh = JSON.parse(JSON.stringify(sh));
pushUndo({
label: 'ביטול לוז משותף ליום זה',
restore: () => app.saveWorkSchedule('shared', prevSh)
});
const curList = CalendarEngine.getEffectiveSharedBlocks(sh, dObj.getDay(), dt);
const nextList = curList.filter(b => b.id !== bid);
const nextOvr = { ...(sh.overrides || {}), [dt]: nextList };
app.saveWorkSchedule('shared', { ...sh, overrides: nextOvr });
FeedbackEngine.play('pop', app.settings.soundEnabled);
app.toast(`בוטל ליום ${formatShortHebDate(dt)} בלבד (הקבוע נשמר)`, 'indigo');
return;
}
if (act === 'close-sheet' && app._v67SheetGuardUntil && Date.now() < app._v67SheetGuardUntil) {
e.preventDefault();
e.stopImmediatePropagation();
return;
}
if (act === 'v675-edit-shift') {
e.preventDefault(); e.stopImmediatePropagation();
const p = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
const dt = btn.dataset.date || app.calSelectedDate || todayISO(0);
const idx = Number(btn.dataset.idx);
const dObj = parseLocalDate(dt) || new Date();
const sched = decodeWorkSchedule(app.workSchedules[p], p);
const cur = CalendarEngine.getEffectiveDayShifts(sched, dObj.getDay(), dt);
const sh = cur[idx];
if (!sh) return;
app._v675ShiftEdit = { partnerId: p, dateIso: dt, idx, start: sh.start, end: sh.end, label: sh.label || '' };
app._sheetOpenedAt = Date.now();
app._v67SheetGuardUntil = Date.now() + 420;
app.sheet = 'v675-shift-edit';
app.renderSheet();
app.renderNav();
return;
}
if (act === 'v675-shift-to-event' && app._v675ShiftEdit) {
e.preventDefault(); e.stopImmediatePropagation();
const d = app._v675ShiftEdit;
const title = (document.getElementById('v675-sh-label')?.value || d.label || '').trim();
const start = document.getElementById('v675-sh-start')?.value || d.start;
const end = document.getElementById('v675-sh-end')?.value || d.end;
app._v675ShiftEdit = null;
openCalEventSafely({
date: d.dateIso,
endDate: d.dateIso,
who: d.partnerId,
title,
allDay: false,
startTime: start,
endTime: end,
_lockDrawnTime: true
});
return;
}
if (act === 'v675-shift-edit-del' && app._v675ShiftEdit) {
e.preventDefault(); e.stopImmediatePropagation();
const d = app._v675ShiftEdit;
const dObj = parseLocalDate(d.dateIso) || new Date();
const sched = decodeWorkSchedule(app.workSchedules[d.partnerId], d.partnerId);
const cur = CalendarEngine.getEffectiveDayShifts(sched, dObj.getDay(), d.dateIso).map(b => ({ ...b }));
cur.splice(d.idx, 1);
commitPartnerDayShifts(d.dateIso, d.partnerId, cur, `הבלוק הוסר (${USERS[d.partnerId].name})`);
app.sheet = null;
app._v675ShiftEdit = null;
app.renderSheet();
app.renderNav();
return;
}
if (act === 'v673-ev-make-couple') {
e.preventDefault(); e.stopImmediatePropagation();
const evId = btn.dataset.evId;
if (evId) updateEventPartnerWho(evId, 'both', '🟣 האירוע הורחב לזוגי (גם שלי וגם שלה)!');
return;
}
if (act === 'v673-lane-new-event') {
e.preventDefault(); e.stopImmediatePropagation();
const partnerId = btn.dataset.partner === 'ronen' ? 'ronen' : 'adi';
const dt = btn.dataset.date || app.calSelectedDate || todayISO(0);
const slot = getSmartSharedDefaultSlot(dt);
openCalEventSafely({
date: dt,
endDate: dt,
who: partnerId,
allDay: false,
startTime: slot.startTime,
endTime: slot.endTime
});
return;
}
if (act === 'ws-tab' && app.workScheduleDraft) {
e.preventDefault(); e.stopImmediatePropagation();
const v = btn.dataset.val;
app.workScheduleTab = (v === 'ronen' || v === 'shared') ? v : 'adi';
app.renderSheet();
return;
}
if (act === 'ws-save' && app.workScheduleDraft) {
e.preventDefault(); e.stopImmediatePropagation();
app.saveWorkSchedule('ronen', app.workScheduleDraft.ronen);
app.saveWorkSchedule('adi', app.workScheduleDraft.adi);
if (app.workScheduleDraft.shared) {
app.saveWorkSchedule('shared', app.workScheduleDraft.shared);
}
app.sheet = null;
app.workScheduleDraft = null;
app.renderSheet();
app.renderNav();
FeedbackEngine.play('complete', app.settings.soundEnabled);
app.toast('המשמרות והלוז המשותף נשמרו וסונכרנו! 🟣', 'emerald');
return;
}
if (act === 'v671-sh-toggle-enabled' && app.workScheduleDraft?.shared) {
e.preventDefault(); e.stopImmediatePropagation();
app.workScheduleDraft.shared.enabled = !app.workScheduleDraft.shared.enabled;
app.renderSheet();
return;
}
if (act === 'v671-sh-add' && app.workScheduleDraft?.shared) {
e.preventDefault(); e.stopImmediatePropagation();
const dow = Number(btn.dataset.dow);
const arr = app.workScheduleDraft.shared.days[dow] || [];
if (arr.length < 8) {
arr.push({ id: uid('sb'), title: 'לוז משותף', icon: '🟣', start: '18:00', end: '19:30' });
app.workScheduleDraft.shared.days[dow] = arr;
app.renderSheet();
}
return;
}
if (act === 'v671-sh-preset' && app.workScheduleDraft?.shared) {
e.preventDefault(); e.stopImmediatePropagation();
const pr = V671_SHARED_PRESETS[Number(btn.dataset.idx)];
if (!pr) return;
const dObj = parseLocalDate(app.calSelectedDate || todayISO(0)) || new Date();
const dow = dObj.getDay();
const arr = app.workScheduleDraft.shared.days[dow] || [];
if (arr.length < 8) {
arr.push({ id: uid('sb'), title: pr.title, icon: pr.icon, start: pr.start, end: pr.end });
app.workScheduleDraft.shared.days[dow] = arr;
app.renderSheet();
app.toast(`נוסף ליום ${HEB_DOW_FULL[dow]}: ${pr.icon} ${pr.title}`, 'indigo');
}
return;
}
if (act === 'v671-sh-del' && app.workScheduleDraft?.shared) {
e.preventDefault(); e.stopImmediatePropagation();
const dow = Number(btn.dataset.dow), idx = Number(btn.dataset.idx);
const arr = app.workScheduleDraft.shared.days[dow] || [];
arr.splice(idx, 1);
app.workScheduleDraft.shared.days[dow] = arr;
app.renderSheet();
return;
}
}, true);
}
