// Pulse Duo v6.1 — Bottom Sheets, Modals & Live Sheet Sync Helpers
import {
  BG_THEMES, CAL_CATEGORIES, CATEGORIES, EXPENSE_PRESETS, FIREBASE_RECOMMENDED_RULES,
  HEB_DOW_FULL, PRIORITIES, TRIP_CATEGORIES, TRIP_CHECKLIST_TEMPLATES, TRIP_CURRENCIES,
  TRIP_EXPENSE_PRESETS, USERS, calcTripChecklistDueDate, esc, evalMathExpr, formatCalcNum,
  formatForeign, formatILS, formatRateDisplay, formatShortHebDate, getCurrSym,
  getFxQuickAmounts, normExpense, normTripExpense, todayISO, uid
} from './constants.js';
import {
  CalendarEngine
} from './calendar.js';
import {
  FinanceEngine, FxEngine, TravelFinanceEngine, computeTripFinishProjection
} from './engines.js';
import {
  AI_PROVIDERS, NLPEngine
} from './nlp-ai.js';

export const sheetsMethods = {
  // =======================================================================
  // 8. שכבת Bottom Sheets (לוח שנה, משמרות, למשותף, רקעים, משימות, הוצאות, חו״ל)
  // =======================================================================
  renderSheet() {
    const root = document.getElementById('sheet-root');
    if (!this.sheet) {
      root.innerHTML = '';
      this.syncBodyScrollLock();
      return;
    }

    let html = '';
    if (this.sheet === 'quick-add') html = this.buildQuickAddSheet();
    else if (this.sheet === 'edit-task' && this.editingTask) html = this.buildEditTaskSheet();
    else if (this.sheet === 'edit-expense' && this.editingExpense) html = this.buildEditExpenseSheet();
    else if (this.sheet === 'settle') html = this.buildSettleSheet();
    else if (this.sheet === 'settle-joint') html = this.buildSettleJointSheet();
    else if (this.sheet === 'cal-event' && this.calEventDraft) html = this.buildCalEventSheet();
    else if (this.sheet === 'work-schedule' && this.workScheduleDraft) html = this.buildWorkScheduleSheet();
    else if (this.sheet === 'tools') html = this.buildToolsSheet();
    else if (this.sheet === 'install') html = this.buildInstallSheet();
    else if (this.sheet === 'shortcuts') html = this.buildShortcutsSheet();
    else if (this.sheet === 'wa-import') html = this.buildWaImportSheet();
    else if (this.sheet === 'wa-share') html = this.buildWaShareSheet();
    else if (this.sheet === 'gemini') html = this.buildGeminiSheet();
    else if (this.sheet === 'cloud') html = this.buildCloudSheet();
    else if (this.sheet === 'trip-create') html = this.buildTripCreateSheet();
    else if (this.sheet === 'trip-settings') html = this.buildTripSettingsSheet();
    else if (this.sheet === 'trip-expense') html = this.buildTripExpenseSheet();
    else if (this.sheet === 'edit-trip-expense' && this.editingTripExpense) html = this.buildEditTripExpenseSheet();
    else if (this.sheet === 'trip-deposit') html = this.buildTripDepositSheet();
    else if (this.sheet === 'trip-reconcile') html = this.buildTripReconcileSheet();
    else if (this.sheet === 'trip-closeout') html = this.buildTripCloseoutSheet();
    else if (this.sheet === 'trip-settle') html = this.buildTripSettleSheet();
    else if (this.sheet === 'fx-converter') html = this.buildFxConverterSheet();
    else if (this.sheet === 'trip-checklist') html = this.buildTripChecklistSheet();
    else if (this.sheet === 'trip-finish') html = this.buildTripFinishSheet();
    else if (this.sheet === 'gemini-ai') html = this.buildGeminiAISheet();
    else if (this.sheet === 'ai-brief') html = this.buildAIBriefSheet();
    else if (this.sheet === 'shop-checkout') html = this.buildShopCheckoutSheet();

    root.innerHTML = `<div id="sheet-backdrop" class="sheet-backdrop"><div class="sheet-panel">${html}</div></div>`;
    this.syncBodyScrollLock();

    if (this.sheet === 'quick-add') {
      this.syncQuickSheetUI();
      const targetEl = document.getElementById(this.quickMode === 'task' ? 'qa-task-input' : 'qa-exp-amount');
      if (targetEl) targetEl.focus();
    } else if (this.sheet === 'cal-event') {
      this.updateCalEventConflictPreview();
      document.getElementById('ce-title')?.focus();
    } else if (this.sheet === 'trip-expense') {
      this.syncTripExpenseSheetUI();
      document.getElementById('te-amount')?.focus();
    } else if (this.sheet === 'trip-reconcile') {
      this.updateTripReconcilePreview();
      document.getElementById('tr-actual')?.focus();
    } else if (this.sheet === 'trip-deposit') {
      document.getElementById('td-amount')?.focus();
    } else if (this.sheet === 'edit-task') {
      this.syncEditTaskDateChips();
    } else if (this.sheet === 'edit-expense') {
      this.syncEditExpenseCustomVisibility();
    } else if (this.sheet === 'edit-trip-expense') {
      this.syncEditTripExpenseCustomVisibility();
    } else if (this.sheet === 'fx-converter') {
      this.syncFxConverterUI();
      document.getElementById('fx-foreign')?.focus();
    } else if (this.sheet === 'trip-finish') {
      this.syncTripFinishUI();
    }
  },

  buildCalEventSheet() {
    const d = this.calEventDraft;
    const isEdit = Boolean(this.editingEventId);
    const hasVoice = Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
    return `
      <div class="sheet-head">
        <strong style="font-size:16px">${isEdit ? '✏️ עריכת אירוע' : '🗓️ אירוע חדש בלוח המשותף'}</strong>
        <button type="button" data-act="close-sheet" class="close-btn">✕</button>
      </div>
      <form id="cal-event-form" class="stack-sm">
        <div style="display:flex;gap:6px">
          <input type="text" id="ce-title" required value="${esc(d.title)}" placeholder='למשל: "רופא שיניים חמישי הבא 18:30-19:30 עדי"' class="field" style="font-weight:800;flex:1" autocomplete="off" />
          ${hasVoice ? `<button type="button" id="ce-voice-btn" data-act="cal-voice-input" class="icon-btn" style="width:44px;height:44px;font-size:18px" title="הכתבה קולית לאירוע">🎤</button>` : ''}
        </div>

        <div id="ce-conflict-box"></div>

        <div>
          <span class="lbl">של מי האירוע?</span>
          <div class="grid-3">
            <button type="button" data-act="ce-who" data-val="both" class="payer-card ${d.who === 'both' ? 'active-ronen' : ''}">🟣 שנינו</button>
            <button type="button" data-act="ce-who" data-val="ronen" class="payer-card ${d.who === 'ronen' ? 'active-ronen' : ''}">🔵 רונן</button>
            <button type="button" data-act="ce-who" data-val="adi" class="payer-card ${d.who === 'adi' ? 'active-adi' : ''}">🩷 עדי</button>
          </div>
        </div>

        <div class="grid-2">
          <label><span class="lbl">תאריך התחלה</span><input type="date" id="ce-date" required value="${esc(d.date)}" class="field field-sm" /></label>
          <label><span class="lbl">תאריך סיום (אופ׳)</span><input type="date" id="ce-endDate" value="${esc(d.endDate || d.date)}" class="field field-sm" /></label>
        </div>

        <label style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:800;color:var(--text-2);cursor:pointer;padding:4px 2px">
          <input type="checkbox" id="ce-allDay" ${d.allDay ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--indigo)" />
          <span>אירוע כל היום (ללא שעות)</span>
        </label>

        <div id="ce-time-row" class="grid-2 ${d.allDay ? 'hidden' : ''}">
          <label><span class="lbl">שעת התחלה</span><input type="time" id="ce-startTime" value="${esc(d.startTime || '18:00')}" class="field field-sm mono" /></label>
          <label><span class="lbl">שעת סיום</span><input type="time" id="ce-endTime" value="${esc(d.endTime || '19:00')}" class="field field-sm mono" /></label>
        </div>

        <div class="chip-strip no-scroll">
          ${Object.values(CAL_CATEGORIES).map(c => `<button type="button" data-act="ce-cat" data-val="${c.id}" class="chip ${d.category === c.id ? 'active-indigo' : ''}">${c.icon} ${c.label}</button>`).join('')}
        </div>

        <div class="grid-2">
          <label><span class="lbl">מיקום (אופציונלי)</span><input type="text" id="ce-location" value="${esc(d.location)}" placeholder="כתובת / מרפאה / מסעדה" class="field field-sm" /></label>
          <label><span class="lbl">הערות</span><input type="text" id="ce-notes" value="${esc(d.notes)}" placeholder="פרטים נוספים..." class="field field-sm" /></label>
        </div>

        ${isEdit ? `
          <div class="grid-3">
            <button type="button" data-act="ics-event" data-id="${esc(this.editingEventId)}" class="btn-soft">🔔 <bdi dir="ltr" class="ltr-tok">.ics</bdi></button>
            <button type="button" data-act="gcal-event" data-id="${esc(this.editingEventId)}" class="btn-soft">🗓️ <bdi dir="ltr" class="ltr-tok">Google</bdi></button>
            <button type="button" data-act="del-event-from-sheet" data-id="${esc(this.editingEventId)}" class="btn-soft" style="color:var(--rose)">🗑️ מחק</button>
          </div>
        ` : ''}

        <button type="submit" class="btn-primary" style="width:100%;padding:13px;font-size:14px">${isEdit ? '💾 שמור שינויים' : '🗓️ הוסף ללוח המשותף'}</button>
      </form>
    `;
  },

  updateCalEventConflictPreview() {
    const box = document.getElementById('ce-conflict-box');
    const d = this.calEventDraft;
    if (!box || !d) return;
    const cand = {
      id: this.editingEventId || '__draft__',
      who: d.who,
      date: d.date,
      endDate: d.endDate && d.endDate >= d.date ? d.endDate : d.date,
      allDay: Boolean(d.allDay),
      startTime: d.allDay ? '' : (d.startTime || ''),
      endTime: d.allDay ? '' : (d.endTime || '')
    };
    const { eventConflicts, shiftConflicts } = CalendarEngine.findConflicts(cand, this.eventsList, this.workSchedules);
    if (!eventConflicts.length && !shiftConflicts.length) {
      box.innerHTML = '';
      return;
    }
    const blocks = [];
    if (eventConflicts.length) {
      blocks.push(`
        <div class="cal-conflict-box is-warn">
          <div>⚠️ התנגשות עם אירוע קיים:</div>
          ${eventConflicts.slice(0, 3).map(ev => `<div style="font-size:11px;font-weight:700">• ${esc(ev.title)} (${USERS[ev.who]?.name || 'שנינו'}${ev.allDay ? ', כל היום' : `, ${ev.startTime}–${ev.endTime}`})</div>`).join('')}
        </div>
      `);
    }
    if (shiftConflicts.length) {
      blocks.push(`
        <div class="cal-conflict-box is-info">
          <div>ℹ️ חופף לשעות העבודה הרגילות:</div>
          ${shiftConflicts.map(sc => `<div style="font-size:11px;font-weight:700">• ${USERS[sc.partner]?.name}: ${sc.start}–${sc.end}</div>`).join('')}
        </div>
      `);
    }
    box.innerHTML = `<div class="stack-sm">${blocks.join('')}</div>`;
  },

  buildWorkScheduleSheet() {
    const p = this.workScheduleTab === 'ronen' ? 'ronen' : 'adi';
    const sched = this.workScheduleDraft[p];
    return `
      <div class="sheet-head">
        <strong style="font-size:16px">🕒 שעות עבודה ופסי LED בלוח</strong>
        <button type="button" data-act="close-sheet" class="close-btn">✕</button>
      </div>
      <div style="font-size:12px;color:var(--text-2);line-height:1.45">
        מוצג כפס אור אנכי רך בצידי כל יום — כולל תמיכה ב<strong>פיצול משמרות</strong> (למשל סיום מוקדם וחזרה בערב). יום ללא שעות = יום חופש.
      </div>

      <div class="seg-bar grid-cols-2">
        <button type="button" data-act="ws-tab" data-val="ronen" class="${p === 'ronen' ? 'active-indigo' : ''}">🔵 רונן</button>
        <button type="button" data-act="ws-tab" data-val="adi" class="${p === 'adi' ? 'active-indigo' : ''}">🩷 עדי</button>
      </div>

      <button type="button" data-act="ws-toggle-enabled" class="switch-row">
        <div style="text-align:right">
          <div style="font-size:12px;font-weight:800">הצג פס LED לשעות של ${USERS[p].name}</div>
          <div style="font-size:10px;color:var(--text-2)">ניתן להסתיר זמנית בלי למחוק את השעות</div>
        </div>
        <span class="toggle-pill ${sched.enabled ? 'on' : ''}"></span>
      </button>

      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
        <span class="lbl" style="margin:0">ימים א׳–ש׳ (עד 3 משמרות ליום)</span>
        <button type="button" data-act="ws-copy-sun" class="mini-act indigo">📋 העתק א׳ ← ב׳–ה׳</button>
      </div>

      <div class="stack-sm">
        ${[0, 1, 2, 3, 4, 5, 6].map(dow => {
          const shifts = sched.days[dow] || [];
          return `
            <div class="ws-day-card">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
                <strong style="font-size:12px">יום ${HEB_DOW_FULL[dow]} ${shifts.length === 0 ? '<span style="color:var(--text-3);font-weight:700">(חופש)</span>' : shifts.length > 1 ? '<span class="badge badge-indigo">מפוצל</span>' : ''}</strong>
                ${shifts.length < 3 ? `<button type="button" data-act="ws-add-shift" data-dow="${dow}" class="mini-act indigo">${shifts.length ? '+ פיצול משמרת' : '+ הוסף משמרת'}</button>` : ''}
              </div>
              ${shifts.map((sh, idx) => `
                <div class="ws-shift-row">
                  <input type="time" data-ws-dow="${dow}" data-ws-idx="${idx}" data-ws-field="start" value="${esc(sh.start)}" class="field field-sm mono" />
                  <span style="font-size:11px;color:var(--text-3);font-weight:800">עד</span>
                  <input type="time" data-ws-dow="${dow}" data-ws-idx="${idx}" data-ws-field="end" value="${esc(sh.end)}" class="field field-sm mono" />
                  <button type="button" data-act="ws-del-shift" data-dow="${dow}" data-idx="${idx}" class="mini-act rose" title="הסר משמרת">✕</button>
                </div>
              `).join('')}
            </div>
          `;
        }).join('')}
      </div>

      <button type="button" data-act="ws-save" class="btn-emerald" style="width:100%;padding:13px;font-size:14px">💾 שמור שעות עבודה וסנכרן</button>
    `;
  },

  buildSettleJointSheet() {
    const fin = FinanceEngine.computeSummary(this.expensesList);
    const rOwed = fin.owedToJointRonenAgorot, aOwed = fin.owedToJointAdiAgorot;
    return `
      <div class="sheet-head">
        <strong style="font-size:16px">🏦 כסף להעברה לחשבון המשותף</strong>
        <button type="button" data-act="close-sheet" class="close-btn">✕</button>
      </div>
      <div style="font-size:12px;color:var(--text-2);line-height:1.45">
        מעקב נפרד לגמרי מהמאזן האישי ביניכם — ברגע שמאשרים שהכסף הועבר לחשבון המשותף, השורה נעלמת אוטומטית מהמסך.
      </div>

      ${(!rOwed && !aOwed) ? `<div class="impact-box" style="background:var(--emerald-soft);color:var(--emerald)">✨ אין כרגע כסף פתוח להעברה למשותף!</div>` : ''}

      ${aOwed > 0 ? `
        <div class="finish-step">
          <div class="finish-step-head"><span>👩🏻 אצל עדי להעברה למשותף</span><span class="mono" style="color:var(--teal);font-size:17px">${formatILS(aOwed)}</span></div>
          <button type="button" data-act="confirm-joint-transfer" data-who="adi" data-agorot="${aOwed}" class="btn-emerald" style="width:100%;padding:12px">✅ עדי העבירה ${formatILS(aOwed)} למשותף</button>
        </div>
      ` : ''}

      ${rOwed > 0 ? `
        <div class="finish-step">
          <div class="finish-step-head"><span>👨🏻‍💻 אצל רונן להעברה למשותף</span><span class="mono" style="color:var(--teal);font-size:17px">${formatILS(rOwed)}</span></div>
          <button type="button" data-act="confirm-joint-transfer" data-who="ronen" data-agorot="${rOwed}" class="btn-emerald" style="width:100%;padding:12px">✅ רונן העביר ${formatILS(rOwed)} למשותף</button>
        </div>
      ` : ''}

      ${fin.openToJoint.length ? `
        <div class="stack-sm">
          <span class="lbl">תנועות פתוחות להעברה (${fin.openToJoint.length})</span>
          ${fin.openToJoint.map(e => `
            <div class="peek-item">
              <div style="min-width:0;flex:1">
                <div class="truncate" style="font-weight:700">${USERS[e.paidBy]?.avatar || ''} ${esc(e.title)}</div>
                <div style="font-size:11px;color:var(--text-2)">${esc(formatShortHebDate(e.date))} • ${e.splitType === 'to_joint' ? 'התקבל' : 'הועבר חלקית'}</div>
              </div>
              <strong class="mono">${formatILS(e.amountAgorot)}</strong>
            </div>
          `).join('')}
        </div>
      ` : ''}
    `;
  },

  buildQuickAddSheet() {
    const hasVoice = Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
    const td = this.quickTaskDraft, ed = this.quickExpenseDraft, isTask = this.quickMode === 'task';
    return `
      <div class="sheet-head">
        <div class="seg-bar">
          <button type="button" data-act="quick-mode" data-mode="task" id="qa-tab-task" class="${isTask ? 'active-indigo' : ''}">✅ משימה</button>
          <button type="button" data-act="quick-mode" data-mode="expense" id="qa-tab-exp" class="${!isTask ? 'active-indigo' : ''}">💸 הוצאה</button>
        </div>
        <button type="button" data-act="close-sheet" class="close-btn">✕</button>
      </div>

      <form id="quick-task-form" class="stack-sm ${isTask ? '' : 'hidden'}">
        <div style="display:flex;gap:6px">
          <input type="text" id="qa-task-input" value="${esc(td.rawInput)}" placeholder='למשל: "מחר לנקות" או "מחר להכין אוכל עד 19:00"' class="field" style="font-weight:700;flex:1" autocomplete="off" required />
          ${hasVoice ? `<button type="button" id="qa-voice-btn" data-act="voice-input" class="icon-btn" style="width:44px;height:44px;font-size:18px" title="הכתבה קולית">🎤</button>` : ''}
          ${this.hasAnyAIKey ? `<button type="button" id="qa-ai-btn" data-act="qa-ai-parse" class="icon-btn ai-btn" style="width:44px;height:44px;font-size:17px" title="פירוק חכם עם AI">✨</button>` : ''}
        </div>
        <div id="qa-nlp-preview" class="stack-sm"></div>
        <div class="qa-mini-pills">
          <button type="button" data-act="qa-date-chip" data-days="0" id="qa-quick-today" class="qa-pill-btn">📅 היום</button>
          <button type="button" data-act="qa-date-chip" data-days="1" id="qa-quick-tmrw" class="qa-pill-btn">📅 מחר</button>
          <button type="button" data-act="toggle-task-more" id="qa-task-more-btn" class="qa-pill-btn">⚙️ פרטים ▾</button>
        </div>
        <div id="qa-task-more-drawer" class="exp-more-drawer ${this.showTaskMore ? '' : 'hidden'}">
          <div>
            <span class="lbl">📅 מתי?</span>
            <div class="chip-strip no-scroll" style="margin-bottom:8px">
              <button type="button" data-act="qa-date-chip" data-days="3" class="chip">עוד 3 ימים</button>
              <button type="button" data-act="qa-date-chip" data-days="7" class="chip">עוד שבוע</button>
              <button type="button" data-act="qa-date-chip" data-days="-1" class="chip">ללא תאריך</button>
            </div>
            <div class="grid-3">
              <input type="date" id="qa-date-manual" value="${esc(td.dueDate)}" class="field field-sm" aria-label="תאריך" />
              <input type="time" id="qa-time-manual" value="${esc(td.dueTime)}" class="field field-sm" aria-label="שעה" />
              <select id="qa-remind-lead" class="field field-sm" aria-label="תזכורת">
                <option value="0" ${td.remindLead == 0 ? 'selected' : ''}>🔔 ביום היעד</option>
                <option value="1" ${td.remindLead == 1 ? 'selected' : ''}>🔔 יום לפני</option>
                <option value="3" ${td.remindLead == 3 ? 'selected' : ''}>🔔 3 ימים לפני</option>
                <option value="7" ${td.remindLead == 7 ? 'selected' : ''}>🔔 שבוע לפני</option>
              </select>
            </div>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
            <div style="display:flex;gap:5px">${['both', 'ronen', 'adi'].map(u => `<button type="button" data-act="qa-assignee" data-val="${u}" class="chip">${USERS[u].avatar} ${USERS[u].name}</button>`).join('')}</div>
            <div style="display:flex;gap:5px">${['medium', 'high', 'urgent'].map(p => `<button type="button" data-act="qa-priority" data-val="${p}" class="chip">${PRIORITIES[p].icon} ${PRIORITIES[p].label}</button>`).join('')}</div>
          </div>
          <div class="chip-strip no-scroll">${Object.values(CATEGORIES).map(c => `<button type="button" data-act="qa-cat" data-val="${c.id}" class="chip">${c.icon} ${c.label}</button>`).join('')}</div>
        </div>
        <button type="submit" id="qa-task-submit-btn" class="btn-primary" style="width:100%;padding:13px;font-size:14px;margin-top:2px">⚡ הוסף משימה</button>
      </form>

      <form id="quick-expense-form" class="stack-sm ${!isTask ? '' : 'hidden'}">
        <div style="display:flex;gap:8px;align-items:center">
          <input type="text" dir="ltr" inputmode="decimal" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" id="qa-exp-amount" value="${esc(ed.amountStr)}" placeholder="0" required class="field mono amount-input" style="flex:1" />
          <button type="button" data-act="qa-exp-curr" id="qa-exp-curr-btn" class="btn-soft mono" style="height:56px;min-width:56px;font-size:19px;font-weight:900" title="החלף מטבע">₪</button>
        </div>
        <div class="calc-strip" aria-label="מחשבון מהיר">
          <button type="button" data-calc-target="qa" data-calc-op="+" class="calc-btn">+</button>
          <button type="button" data-calc-target="qa" data-calc-op="-" class="calc-btn">−</button>
          <button type="button" data-calc-target="qa" data-calc-op="*" class="calc-btn">×</button>
          <button type="button" data-calc-target="qa" data-calc-op="/" class="calc-btn">÷</button>
          <button type="button" data-calc-target="qa" data-calc-op="half" class="calc-btn">÷2</button>
          <button type="button" data-calc-target="qa" data-calc-op="eq" id="qa-calc-eq" class="calc-btn">=</button>
        </div>
        <div id="qa-exp-fx-hint" class="mono hidden" style="text-align:center;font-size:11px;color:var(--text-2);margin-top:-2px"></div>
        <input type="text" id="qa-exp-title" value="${esc(ed.title)}" placeholder="על מה שילמת? (אופציונלי — ברירת מחדל: קטגוריה)" class="field" style="font-weight:700" />
        <div class="chip-strip no-scroll">${EXPENSE_PRESETS.map((pr, idx) => `<button type="button" data-act="qa-exp-preset" data-idx="${idx}" class="chip">${pr.label}</button>`).join('')}</div>
        <div class="qa-mini-pills">
          <button type="button" data-act="qa-exp-payer-pill" data-payer="self" id="qa-pill-self" class="qa-pill-btn">👨🏻‍💻 אני שילמתי</button>
          <button type="button" data-act="qa-exp-payer-pill" data-payer="other" id="qa-pill-other" class="qa-pill-btn">👩🏻 עדי שילמה</button>
          <button type="button" data-act="toggle-exp-more" id="qa-exp-more-btn" class="qa-pill-btn">⚙️ עוד ▾</button>
        </div>
        <div id="qa-exp-more-drawer" class="exp-more-drawer ${this.showExpMore ? '' : 'hidden'}">
          <div>
            <span class="lbl">אמצעי תשלום</span>
            <div class="grid-2">
              <button type="button" data-act="qa-exp-method" data-val="personal" id="qa-m-personal" class="payer-card">💳 כרטיס אישי</button>
              <button type="button" data-act="qa-exp-method" data-val="joint_card" id="qa-m-joint" class="payer-card">🏦 אשראי משותף</button>
            </div>
          </div>
          <div id="qa-exp-split-wrap">
            <span class="lbl">חלוקה</span>
            <div class="grid-3">
              <button type="button" data-act="qa-exp-split" data-val="equal" id="qa-pill-equal" class="qa-pill-btn">⚖️ חצי-חצי</button>
              <button type="button" data-act="qa-exp-split" data-val="for_other" id="qa-pill-other-split" class="qa-pill-btn">🎁 על השני</button>
              <button type="button" data-act="qa-exp-split" data-val="custom" id="qa-pill-custom" class="qa-pill-btn">✏️ מותאם</button>
            </div>
            <div class="grid-2" style="margin-top:6px">
              <button type="button" data-act="qa-exp-split" data-val="to_joint" id="qa-pill-tojoint" class="qa-pill-btn">📥 התקבל למשותף</button>
              <button type="button" data-act="qa-exp-split" data-val="joint_transfer" id="qa-pill-jtr" class="qa-pill-btn">🏦 הועבר למשותף</button>
            </div>
            <div id="qa-exp-custom-wrap" class="hidden" style="margin-top:8px">
              <div class="grid-2">
                <label><span class="lbl">חלק רונן (₪)</span><input type="number" step="0.01" inputmode="decimal" id="qa-exp-custom-ronen" value="${esc(ed.customRonenStr)}" class="field field-sm mono" /></label>
                <label><span class="lbl">חלק עדי (₪)</span><input type="number" step="0.01" inputmode="decimal" id="qa-exp-custom-adi" value="${esc(ed.customAdiStr)}" class="field field-sm mono" /></label>
              </div>
              <div id="qa-custom-sum-hint" class="custom-sum-hint mono"></div>
            </div>
          </div>
          <div class="grid-2">
            <select id="qa-exp-cat-sel" class="field field-sm" aria-label="קטגוריה">${Object.values(CATEGORIES).map(c => `<option value="${c.id}" ${ed.category === c.id ? 'selected' : ''}>${c.icon} ${c.label}</option>`).join('')}</select>
            <input type="date" id="qa-exp-date" value="${esc(ed.date)}" class="field field-sm" aria-label="תאריך" />
          </div>
        </div>
        <button type="submit" id="qa-exp-submit-btn" class="btn-emerald" style="width:100%;padding:14px;font-size:14px;margin-top:2px">💸 שמור הוצאה</button>
      </form>
    `;
  },

  syncQuickSheetUI() {
    const td = this.quickTaskDraft, ed = this.quickExpenseDraft, isTask = this.quickMode === 'task';
    const tabT = document.getElementById('qa-tab-task'), tabE = document.getElementById('qa-tab-exp');
    const formT = document.getElementById('quick-task-form'), formE = document.getElementById('quick-expense-form');
    if (tabT && tabE && formT && formE) {
      tabT.className = isTask ? 'active-indigo' : '';
      tabE.className = !isTask ? 'active-indigo' : '';
      tabE.style.background = !isTask ? 'var(--emerald)' : '';
      formT.classList.toggle('hidden', !isTask);
      formE.classList.toggle('hidden', isTask);
    }

    document.querySelectorAll('[data-act="qa-date-chip"]').forEach(b => {
      const d = Number(b.dataset.days), match = d === -1 ? !td.dueDate : td.dueDate === todayISO(d);
      b.className = (b.id === 'qa-quick-today' || b.id === 'qa-quick-tmrw') ? `qa-pill-btn ${match ? 'active-more' : ''}` : `chip ${match ? 'active-indigo' : ''}`;
    });
    document.getElementById('qa-task-more-drawer')?.classList.toggle('hidden', !this.showTaskMore);
    const tMoreBtn = document.getElementById('qa-task-more-btn');
    if (tMoreBtn) {
      const hasExtra = Boolean(td.dueTime || td.assignee !== 'both' || td.priority !== 'medium' || (td.dueDate && td.dueDate !== todayISO(0) && td.dueDate !== todayISO(1)));
      let lbl = '⚙️ פרטים';
      if (td.priority === 'urgent') lbl = '🔥 דחוף';
      else if (td.dueTime) lbl = `⏰ ${td.dueTime}`;
      else if (td.assignee !== 'both') lbl = `${USERS[td.assignee].avatar} ${USERS[td.assignee].name}`;
      else if (td.dueDate && td.dueDate !== todayISO(0) && td.dueDate !== todayISO(1)) lbl = `📅 ${formatShortHebDate(td.dueDate)}`;
      tMoreBtn.textContent = `${lbl} ${this.showTaskMore ? '▴' : '▾'}`;
      tMoreBtn.className = `qa-pill-btn ${this.showTaskMore || hasExtra ? 'active-more' : ''}`;
    }
    const tSubBtn = document.getElementById('qa-task-submit-btn');
    if (tSubBtn) tSubBtn.textContent = `⚡ הוסף משימה${td.dueDate ? ` • ${formatShortHebDate(td.dueDate)}${td.dueTime ? ' ' + td.dueTime : ''}` : ''}`;
    const dm = document.getElementById('qa-date-manual'); if (dm && dm.value !== td.dueDate) dm.value = td.dueDate;
    const tm = document.getElementById('qa-time-manual'); if (tm && tm.value !== td.dueTime) tm.value = td.dueTime;

    document.querySelectorAll('[data-act="qa-assignee"]').forEach(b => b.className = `chip ${b.dataset.val === td.assignee ? 'active-indigo' : ''}`);
    document.querySelectorAll('[data-act="qa-priority"]').forEach(b => b.className = `chip ${b.dataset.val === td.priority ? 'active-rose' : ''}`);
    document.querySelectorAll('[data-act="qa-cat"]').forEach(b => b.className = `chip ${b.dataset.val === td.category ? 'active' : ''}`);

    const currBtn = document.getElementById('qa-exp-curr-btn');
    if (currBtn) currBtn.textContent = ed.currency === 'ILS' ? '₪' : ed.currency === 'EUR' ? '€' : '$';
    const me = this.user === 'adi' ? 'adi' : 'ronen', other = me === 'ronen' ? 'adi' : 'ronen';
    const isJoint = ed.paymentMethod === 'joint_card';
    const isToJoint = ed.splitType === 'to_joint' || ed.splitType === 'joint_transfer';

    const pillSelf = document.getElementById('qa-pill-self'), pillOther = document.getElementById('qa-pill-other');
    if (pillSelf) {
      pillSelf.textContent = isToJoint ? `${USERS[me].avatar} אצלי` : `${USERS[me].avatar} אני שילמתי`;
      pillSelf.className = `qa-pill-btn ${!isJoint && ed.paidBy === me ? (me === 'ronen' ? 'active-ronen' : 'active-adi') : ''}`;
    }
    if (pillOther) {
      pillOther.textContent = isToJoint ? `${USERS[other].avatar} אצל ${USERS[other].name}` : (other === 'adi' ? '👩🏻 עדי שילמה' : '👨🏻‍💻 רונן שילם');
      pillOther.className = `qa-pill-btn ${!isJoint && ed.paidBy === other ? (other === 'ronen' ? 'active-ronen' : 'active-adi') : ''}`;
    }

    document.getElementById('qa-m-personal')?.setAttribute('class', `payer-card ${!isJoint ? (ed.paidBy === 'ronen' ? 'active-ronen' : 'active-adi') : ''}`);
    document.getElementById('qa-m-joint')?.setAttribute('class', `payer-card ${isJoint ? 'active-joint' : ''}`);
    document.getElementById('qa-exp-split-wrap')?.classList.toggle('hidden', isJoint);

    const nonPayerName = ed.paidBy === 'ronen' ? 'עדי' : 'רונן';
    const pillEq = document.getElementById('qa-pill-equal'), pillOt = document.getElementById('qa-pill-other-split'), pillCu = document.getElementById('qa-pill-custom');
    const pillTj = document.getElementById('qa-pill-tojoint'), pillJt = document.getElementById('qa-pill-jtr');
    if (pillEq) pillEq.className = `qa-pill-btn ${!isJoint && ed.splitType === 'equal' ? 'active' : ''}`;
    if (pillOt) { pillOt.textContent = `🎁 על ${nonPayerName}`; pillOt.className = `qa-pill-btn ${!isJoint && ed.splitType === 'for_other' ? 'active' : ''}`; }
    if (pillCu) pillCu.className = `qa-pill-btn ${!isJoint && ed.splitType === 'custom' ? 'active' : ''}`;
    if (pillTj) pillTj.className = `qa-pill-btn ${!isJoint && ed.splitType === 'to_joint' ? 'active-more' : ''}`;
    if (pillJt) pillJt.className = `qa-pill-btn ${!isJoint && ed.splitType === 'joint_transfer' ? 'active' : ''}`;

    document.getElementById('qa-exp-custom-wrap')?.classList.toggle('hidden', isJoint || ed.splitType !== 'custom');
    document.getElementById('qa-exp-more-drawer')?.classList.toggle('hidden', !this.showExpMore);

    const moreBtn = document.getElementById('qa-exp-more-btn');
    if (moreBtn) {
      const isCustomDate = ed.date && ed.date !== todayISO(0);
      const nonDefault = isJoint || ed.splitType !== 'equal' || isCustomDate;
      let lbl = '⚙️ עוד';
      if (isJoint) lbl = '🏦 משותף';
      else if (ed.splitType === 'to_joint') lbl = '📥 למשותף';
      else if (ed.splitType === 'joint_transfer') lbl = '🏦 הועבר';
      else if (ed.splitType === 'for_other') lbl = `🎁 על ${nonPayerName}`;
      else if (ed.splitType === 'custom') lbl = '✏️ מותאם';
      else if (isCustomDate) lbl = `📅 ${formatShortHebDate(ed.date)}`;
      moreBtn.textContent = `${lbl} ${this.showExpMore ? '▴' : '▾'}`;
      moreBtn.className = `qa-pill-btn ${this.showExpMore || nonDefault ? 'active-more' : ''}`;
    }
    const catSel = document.getElementById('qa-exp-cat-sel');
    if (catSel && catSel.value !== ed.category) catSel.value = ed.category;
    this.updateExpenseImpactLive();
  },

  updateQuickTaskNLP(rawVal) {
    const td = this.quickTaskDraft; td.rawInput = rawVal;
    const p = NLPEngine.parseQuickTaskInput(rawVal, this.user);
    if (!td.touched.date) td.dueDate = p.dueDate;
    if (!td.touched.time) td.dueTime = p.dueTime;
    if (!td.touched.assignee) td.assignee = p.assignee || 'both';
    if (!td.touched.category) td.category = p.category || 'home';
    if (!td.touched.priority) td.priority = p.priority || 'medium';
    td.estimatedBudget = p.estimatedBudget || 0;
    this.syncQuickSheetUI();

    const box = document.getElementById('qa-nlp-preview'); if (!box) return;
    const badges = [];
    if (td.dueDate) badges.push(`📅 ${formatShortHebDate(td.dueDate)}`);
    if (td.dueTime) badges.push(`⏰ ${td.dueTime}`);
    if (p.category) badges.push(`${CATEGORIES[p.category].icon} ${CATEGORIES[p.category].label}`);
    if (p.estimatedBudget > 0) badges.push(`💰 ₪${p.estimatedBudget.toLocaleString()}`);
    let html = badges.length ? `<div style="display:flex;flex-wrap:wrap;gap:5px">${badges.map(b => `<span class="badge badge-indigo">✨ ${esc(b)}</span>`).join('')}</div>` : '';
    const pm = NLPEngine.findParentMatch(p.cleanTitle || rawVal, this.tasksList);
    if (pm) html += `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border-radius:12px;background:var(--indigo-soft);font-size:12px"><div class="truncate">🧠 שייך ל-<strong style="color:var(--indigo)">"${esc(pm.parentTask.title)}"</strong></div><button type="button" data-act="qa-attach-parent" data-parent-id="${pm.parentTask.id}" class="pill-mini" style="font-size:11px">↳ הוסף כשלב</button></div>`;
    box.innerHTML = html;
  },

  updateExpenseImpactLive() {
    const ed = this.quickExpenseDraft, ev = evalMathExpr(ed.amountStr), amt = ev.valid ? ev.value : 0;
    const rate = ed.currency === 'ILS' ? 1 : FxEngine.getRate(this.fxCache, ed.currency).rate;
    const agorot = Math.round(amt * rate * 100), totalILS = agorot / 100;
    document.getElementById('qa-calc-eq')?.classList.toggle('is-eq', ev.isExpr && ev.valid);

    const fx = document.getElementById('qa-exp-fx-hint');
    if (fx) {
      fx.classList.remove('calc-err');
      const showErr = Boolean(ev.error) && !ev.hasTrailingOp;
      const showHint = showErr || (ev.isExpr && ev.valid) || (ed.currency !== 'ILS' && amt > 0);
      fx.classList.toggle('hidden', !showHint);
      if (showErr) { fx.classList.add('calc-err'); fx.textContent = `⚠️ ${ev.error}`; }
      else if (showHint) {
        const sym = ed.currency === 'ILS' ? '₪' : ed.currency === 'EUR' ? '€' : '$';
        fx.textContent = (ev.isExpr ? `= ${sym}${amt.toLocaleString('he-IL', { maximumFractionDigits: 2 })}` : '') + (ed.currency !== 'ILS' ? `${ev.isExpr ? ' • ' : ''}≈ ${formatILS(agorot)} (שער ₪${formatRateDisplay(rate)})` : '');
      }
    }

    if (ed.splitType === 'custom' && ed.paymentMethod !== 'joint_card' && totalILS > 0) {
      const activeId = document.activeElement?.id;
      if (activeId !== 'qa-exp-custom-ronen' && activeId !== 'qa-exp-custom-adi') {
        let rVal = parseFloat(ed.customRonenStr);
        if (!Number.isFinite(rVal) || rVal < 0) rVal = +(totalILS / 2).toFixed(2);
        if (rVal > totalILS) rVal = +totalILS.toFixed(2);
        ed.customRonenStr = String(rVal); ed.customAdiStr = String(Math.max(0, +(totalILS - rVal).toFixed(2)));
        const rIn = document.getElementById('qa-exp-custom-ronen'), aIn = document.getElementById('qa-exp-custom-adi');
        if (rIn && rIn.value !== ed.customRonenStr) rIn.value = ed.customRonenStr;
        if (aIn && aIn.value !== ed.customAdiStr) aIn.value = ed.customAdiStr;
      }
      const sumHint = document.getElementById('qa-custom-sum-hint');
      if (sumHint) { const rAg = Math.min(agorot, Math.max(0, Math.round((parseFloat(ed.customRonenStr) || 0) * 100))); sumHint.textContent = `רונן ${formatILS(rAg)} + עדי ${formatILS(agorot - rAg)} = ${formatILS(agorot)}`; }
    }

    const ronenAgorot = ed.splitType === 'custom' ? Math.round((parseFloat(ed.customRonenStr) || 0) * 100) : 0;
    const prev = normExpense({ ...ed, amountAgorot: agorot, ronenShareAgorot: ronenAgorot });
    const delta = FinanceEngine.expenseDelta(prev);
    const subBtn = document.getElementById('qa-exp-submit-btn');
    if (!subBtn) return;

    if (agorot <= 0) subBtn.textContent = ed.splitType === 'to_joint' ? '📥 שמור להעברה למשותף' : ed.splitType === 'joint_transfer' ? '🏦 רשום העברה למשותף' : '💸 שמור הוצאה';
    else if (ed.splitType === 'to_joint') subBtn.textContent = `📥 שמור למשותף (${USERS[ed.paidBy].name} ${formatILS(agorot)})`;
    else if (ed.splitType === 'joint_transfer') subBtn.textContent = `🏦 הועבר למשותף (${USERS[ed.paidBy].name} ${formatILS(agorot)})`;
    else if (ed.paymentMethod === 'joint_card') subBtn.textContent = `🏦 שמור באשראי משותף (${formatILS(agorot)})`;
    else if (delta > 0) subBtn.textContent = `💸 שמור • ${this.user === 'ronen' ? `עדי מחזירה לך ${formatILS(delta)}` : `את מחזירה לרונן ${formatILS(delta)}`}`;
    else if (delta < 0) subBtn.textContent = `💸 שמור • ${this.user === 'ronen' ? `אתה מחזיר לעדי ${formatILS(Math.abs(delta))}` : `רונן מחזיר לך ${formatILS(Math.abs(delta))}`}`;
    else subBtn.textContent = `💸 שמור הוצאה אישית (${formatILS(agorot)} • ללא החזר)`;
  },

  // מגירת כלים והגדרות (v6.0 — כולל עיצוב ורקעים, לוח כהה, Bidi LTR)
  buildToolsSheet() {
    const perm = ('Notification' in window) ? Notification.permission : 'unsupported';
    const permTxt = perm === 'granted' ? '✅ פעיל' : perm === 'denied' ? '🚫 חסום' : perm === 'default' ? '⏳ לא הופעל' : 'לא נתמך';
    const tileDefs = [
      { key: 'tasks',    label: '⚡ משימות הבית',      desc: 'אריח משימות + דדליינים וכפתור +' },
      { key: 'shopping', label: '🛒 רשימת קניות',      desc: 'רשימה שטוחה מהירה + גשר להוצאה' },
      { key: 'wallet',   label: '💸 התחשבנות בית',     desc: 'מאזן החזרים חי וכפתור + הוצאה' },
      { key: 'radar',    label: '🔔 דדליינים קרובים',   desc: 'אריח התמקדות ל-3 הימים הקרובים' },
      { key: 'calendar', label: '🗓️ לוח שנה (14 יום)', desc: 'אריח דו-שורתי רחב בתחתית הבית' },
      { key: 'wa',       label: '📲 וואטסאפ מהיר',     desc: 'קיצור לייבוא ושליחת עדכון' },
      { key: 'travel',   label: '✈️ התחשבנות חו״ל',    desc: 'אריח טיולים (מוצג אוטומטית כשיש טיול פעיל)' }
    ];
    const v = this.visuals;

    return `
      <div class="sheet-head">
        <strong style="font-size:16px">⚙️ כלים, עיצוב והגדרות</strong>
        <button type="button" data-act="close-sheet" class="close-btn">✕</button>
      </div>

      <div class="tool-grid">
        <button type="button" data-act="open-sheet" data-sheet="trip-create" class="tool-tile" style="background:rgba(2,132,199,0.11);border-color:#0284c7">
          <span style="font-size:20px">✈️</span><strong style="font-size:13px;color:#0284c7">פתח טיול חדש</strong><span style="font-size:11px;color:var(--text-2)">ארנק חו״ל + מט״ח ומזומן</span>
        </button>
        <button type="button" data-act="tab-from-sheet" data-tab="travel" class="tool-tile">
          <span style="font-size:20px">🗺️</span><strong style="font-size:13px">טיולים וארכיון (${this.tripsList.length})</strong><span style="font-size:11px;color:var(--text-2)">טיול פעיל והיסטוריה</span>
        </button>
        <button type="button" data-act="open-work-schedule" class="tool-tile" style="background:var(--purple-soft);border-color:var(--purple)">
          <span style="font-size:20px">🕒</span><strong style="font-size:13px;color:var(--purple)">משמרות ופסי LED</strong><span style="font-size:11px;color:var(--text-2)">שעות עבודה ופיצול משמרות</span>
        </button>
        <button type="button" data-act="open-sheet" data-sheet="install" class="tool-tile" style="background:var(--indigo-soft);border-color:var(--indigo)">
          <span style="font-size:20px">📱</span><strong style="font-size:13px;color:var(--indigo)">התקנה למסך הבית</strong><span style="font-size:11px;color:var(--text-2)">קישור קבוע לרונן ולעדי</span>
        </button>
        <button type="button" data-act="open-sheet" data-sheet="shortcuts" class="tool-tile" style="background:var(--emerald-soft);border-color:var(--emerald)">
          <span style="font-size:20px">⚡</span><strong style="font-size:13px;color:var(--emerald)">קיצורי דרך ו-NFC</strong><span style="font-size:11px;color:var(--text-2)">Shortcuts, סירי ומקרר</span>
        </button>
        <button type="button" data-act="open-sheet" data-sheet="wa-share" class="tool-tile">
          <span style="font-size:20px">📲</span><strong style="font-size:13px">שלח עדכון בוואטסאפ</strong><span style="font-size:11px;color:var(--text-2)">משימות, קניות, מאזן וטיול</span>
        </button>
        <button type="button" data-act="open-sheet" data-sheet="gemini-ai" class="tool-tile" style="background:linear-gradient(135deg,rgba(79,70,229,0.12),rgba(147,51,234,0.12));border-color:rgba(99,102,241,0.45)">
          <span style="font-size:20px">✨</span><strong style="font-size:13px;color:var(--indigo)">מוח AI חכם (${AI_PROVIDERS[this.aiProvider]?.name || 'Groq'})</strong><span style="font-size:11px;color:var(--text-2)">${this.hasAnyAIKey ? `✅ ${AI_PROVIDERS[this.aiProvider]?.name} פעיל` : 'חבר Groq / Gemini חינם'}</span>
        </button>
        <button type="button" data-act="run-ai-brief" class="tool-tile" style="background:rgba(124,58,237,0.09);border-color:rgba(124,58,237,0.34)">
          <span style="font-size:20px">🧠</span><strong style="font-size:13px;color:#7c3aed">ניתוח ותדריך שבועי</strong><span style="font-size:11px;color:var(--text-2)">עדיפויות, לוח והוצאות</span>
        </button>
      </div>

      <div class="grid-2">
        <button type="button" data-act="toggle-theme" class="btn-soft">${this.resolveActiveVisuals().isDark ? '☀️ מצב בהיר' : '🌙 מצב כהה'}</button>
        <button type="button" data-act="toggle-sound" class="btn-soft">${this.settings.soundEnabled ? '🔊 צלילים: פועל' : '🔇 צלילים: מושתק'}</button>
      </div>

      <details class="acc-box">
        <summary>🎨 עיצוב, רקעים מרגיעים ולוח שנה כהה</summary>
        <div class="acc-body">
          <div class="bg-swatch-grid">
            ${BG_THEMES.map(bt => `
              <button type="button" data-act="set-bg-theme" data-val="${bt.id}" class="bg-swatch-btn ${!v.autoDayNight && v.bg === bt.id ? 'active' : ''}">
                <span class="bg-swatch-dot" style="background:${bt.swatch}">${bt.icon}</span>
                <span>${bt.label}</span>
              </button>
            `).join('')}
          </div>
          <button type="button" data-act="toggle-vis-auto" class="switch-row">
            <div style="text-align:right">
              <div style="font-size:12px;font-weight:800">🌗 מעבר אוטומטי יום / לילה</div>
              <div style="font-size:10px;color:var(--text-2)">זריחה בבוקר ← רקע יום ← שקיעה בערב ← לילה כהה</div>
            </div>
            <span class="toggle-pill ${v.autoDayNight ? 'on' : ''}"></span>
          </button>
          <button type="button" data-act="toggle-vis-anim" class="switch-row">
            <div style="text-align:right">
              <div style="font-size:12px;font-weight:800">✨ הנפשת רקע קלה מאוד</div>
              <div style="font-size:10px;color:var(--text-2)">תנועת אור עדינה ב-GPU בלבד (0 עומס זיכרון, כבה לחיסכון מלא)</div>
            </div>
            <span class="toggle-pill ${v.animateBg ? 'on' : ''}"></span>
          </button>
          <button type="button" data-act="toggle-vis-dark-cal" class="switch-row">
            <div style="text-align:right">
              <div style="font-size:12px;font-weight:800">🗓️ לוח שנה על רקע כהה גם במצב בהיר</div>
              <div style="font-size:10px;color:var(--text-2)">מדגיש בצורה חדה את פסי ה-LED והאירועים גם ביום</div>
            </div>
            <span class="toggle-pill ${v.darkCalendar ? 'on' : ''}"></span>
          </button>
        </div>
      </details>

      <details class="acc-box">
        <summary>🎛️ התאמת מסך הבית ומסך פתיחה</summary>
        <div class="acc-body">
          <div>
            <span class="lbl">באיזה מסך האפליקציה נפתחת (כשאין טיול פעיל)?</span>
            <div class="seg-bar grid-cols-4">
              <button type="button" data-act="set-start-tab" data-val="hub" class="${this.startTab === 'hub' ? 'active-indigo' : ''}">🏠 בית</button>
              <button type="button" data-act="set-start-tab" data-val="home" class="${this.startTab === 'home' ? 'active-indigo' : ''}">⚡ משימות</button>
              <button type="button" data-act="set-start-tab" data-val="shopping" class="${this.startTab === 'shopping' ? 'active-indigo' : ''}">🛒 קניות</button>
              <button type="button" data-act="set-start-tab" data-val="calendar" class="${this.startTab === 'calendar' ? 'active-indigo' : ''}">🗓️ לוח</button>
            </div>
          </div>
          <div class="stack-sm">
            ${tileDefs.map(td => `
              <button type="button" data-act="toggle-hub-tile" data-key="${td.key}" class="switch-row">
                <div style="text-align:right"><div style="font-size:12px;font-weight:800">${td.label}</div><div style="font-size:10px;color:var(--text-2)">${td.desc}</div></div>
                <span class="toggle-pill ${this.hubTiles[td.key] !== false ? 'on' : ''}"></span>
              </button>
            `).join('')}
          </div>
        </div>
      </details>

      <details class="acc-box">
        <summary>🔔 התראות, יומן <bdi dir="ltr" class="ltr-tok">(.ics)</bdi> ו-<bdi dir="ltr" class="ltr-tok">ntfy</bdi> (${permTxt})</summary>
        <div class="acc-body">
          <div class="grid-2">
            <button type="button" data-act="req-notif-perm" class="btn-primary" style="font-size:12px;padding:8px">🔔 הפעל בדפדפן</button>
            <button type="button" data-act="ics-all" class="btn-soft" style="background:var(--bg-card)">📅 ייצא ליומן <bdi dir="ltr" class="ltr-tok">(.ics)</bdi></button>
          </div>
          <div style="padding-top:8px;border-top:1px solid var(--border);display:flex;flex-direction:column;gap:6px">
            <span style="font-size:11px;font-weight:800;color:var(--text-2)">📱 <bdi dir="ltr" class="ltr-tok">Push</bdi> חי בין טלפונים (<bdi dir="ltr" class="ltr-tok">ntfy.sh</bdi> — אופציונלי)</span>
            <div style="display:flex;gap:6px">
              <input type="text" id="hub-ntfy-topic" value="${esc(this.settings.ntfyTopic)}" placeholder="שם ערוץ סודי ב-ntfy" class="field field-sm mono" style="flex:1" />
              <button type="button" data-act="save-ntfy" class="btn-dark" style="padding:7px 11px;font-size:12px">שמור</button>
              <button type="button" data-act="test-ntfy" class="btn-soft" style="background:var(--bg-card)">בדוק</button>
            </div>
          </div>
        </div>
      </details>

      <details class="acc-box">
        <summary>☁️ ענן <bdi dir="ltr" class="ltr-tok">Firebase</bdi>, גיבוי, <bdi dir="ltr" class="ltr-tok">Gemini</bdi> ויומן (${this.cloudUrl ? 'מחובר' : 'לא מחובר'})</summary>
        <div class="acc-body">
          <div class="grid-2">
            <button type="button" data-act="open-sheet" data-sheet="cloud" class="btn-soft" style="background:var(--bg-card)">☁️ הגדרות ענן</button>
            <button type="button" data-act="force-sync" class="btn-soft" style="background:var(--bg-card)">🔄 סנכרן עכשיו</button>
          </div>
          <div class="grid-2">
            <button type="button" data-act="open-sheet" data-sheet="gemini" class="btn-soft" style="background:var(--bg-card)">✨ גשר <bdi dir="ltr" class="ltr-tok">Gemini</bdi></button>
            <button type="button" data-act="open-fx-converter" class="btn-soft" style="background:var(--bg-card)">💱 ממיר מט״ח דו-כיווני</button>
          </div>
          <div class="grid-2">
            <button type="button" data-act="open-sheet" data-sheet="wa-import" class="btn-soft" style="background:var(--bg-card)">📥 ייבוא מ-<bdi dir="ltr" class="ltr-tok">WhatsApp</bdi></button>
            <button type="button" data-act="export-json" class="btn-dark" style="padding:9px;font-size:12px">⬇️ הורד גיבוי <bdi dir="ltr" class="ltr-tok">JSON</bdi></button>
          </div>
          <label class="btn-soft" style="cursor:pointer;background:var(--bg-card);width:100%">⬆️ שחזר מגיבוי <bdi dir="ltr" class="ltr-tok">JSON</bdi><input type="file" id="import-json-file" accept=".json" class="hidden" /></label>
          <div style="border-top:1px solid var(--border);padding-top:8px">
            <button type="button" data-act="toggle-tools-audit" style="font-size:12px;font-weight:800;color:var(--text-2);display:flex;align-items:center;gap:6px">
              <span>${this.showToolsAudit ? '▾' : '◂'}</span><span>🕒 יומן פעילות אחרונה (${this.auditList.length})</span>
            </button>
            <div id="tools-audit-list" class="${this.showToolsAudit ? '' : 'hidden'}" style="margin-top:8px;max-height:170px;overflow-y:auto;border:1px solid var(--border);border-radius:12px;background:var(--bg-card)">
              ${this.auditList.map(a => `<div style="padding:7px 10px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;gap:8px;font-size:11px"><div class="truncate">${a.actorAvatar || '⚡'} <strong>${esc(a.actorName || '')}</strong> ${esc(a.action || '')} ${a.detail || a.taskTitle ? `<strong style="color:var(--indigo)">"${esc(a.detail || a.taskTitle)}"</strong>` : ''}</div><span class="mono" style="color:var(--text-3);flex-shrink:0">${esc(a.time || '')}</span></div>`).join('') || '<div style="padding:14px;text-align:center;font-size:11px;color:var(--text-3)">אין פעילות עדיין</div>'}
            </div>
          </div>
        </div>
      </details>
      <div style="text-align:center;font-size:10px;color:var(--text-3)" class="mono">Pulse Duo v6.0</div>
    `;
  },

  buildInstallSheet() {
    const linkRonen = this.buildInstallLink('ronen'), linkAdi = this.buildInstallLink('adi');
    const noCloudWarn = !this.cloudUrl ? `<div class="impact-box" style="background:var(--amber-soft);color:var(--amber);border-color:var(--amber)">⚠️ ענן Firebase עדיין לא מוגדר בטלפון זה — חבר ענן קודם כדי שייצרב בתוך קישור ההתקנה.</div>` : '';
    return `
      <div class="sheet-head"><strong style="font-size:16px">📱 התקנה למסך הבית (כמו אפליקציה)</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div>
      ${noCloudWarn}
      <div style="font-size:12px;color:var(--text-2);line-height:1.5">קישור ההתקנה צורב את <strong>כתובת הענן וזהות המשתמש</strong> בתוך אייקון מסך הבית עצמו — כך שבאייפון הוא לא יתנתק לעולם גם אחרי ניקוי זיכרון של <bdi dir="ltr" class="ltr-tok">Safari</bdi>.</div>
      <div style="padding:12px;border-radius:14px;background:var(--bg-elev);display:flex;flex-direction:column;gap:8px">
        <strong style="font-size:13px">👨🏻‍💻 קישור התקנה לטלפון של רונן</strong>
        <div class="code-box">${esc(linkRonen)}</div>
        <div class="grid-2"><button type="button" data-act="copy-val" data-val="${esc(linkRonen)}" class="btn-soft" style="background:var(--bg-card)">📋 העתק קישור</button><a href="${esc(linkRonen)}" class="btn-primary" style="text-decoration:none">🚀 פתח מצב התקנה</a></div>
      </div>
      <div style="padding:12px;border-radius:14px;background:var(--bg-elev);display:flex;flex-direction:column;gap:8px">
        <strong style="font-size:13px">👩🏻 קישור התקנה לטלפון של עדי</strong>
        <div class="code-box">${esc(linkAdi)}</div>
        <div class="grid-2"><button type="button" data-act="copy-val" data-val="${esc(linkAdi)}" class="btn-soft" style="background:var(--bg-card)">📋 העתק קישור</button><button type="button" data-act="wa-send-install-adi" class="btn-emerald">📲 שלח לעדי בוואטסאפ</button></div>
      </div>
      <div style="padding:12px;border-radius:14px;background:var(--bg-input);border:1px solid var(--border);font-size:12px;line-height:1.55"><strong>2 צעדים באייפון (Safari בלבד):</strong><br />1. פותחים את קישור ההתקנה ב-<strong>Safari</strong>.<br />2. לוחצים בתחתית המסך על <strong>שתף (⬆️) ← הוסף למסך הבית ← הוסף</strong>.</div>
    `;
  },

  buildShortcutsSheet() {
    const base = this.getBaseAppUrl();
    const tasksEndpoint = this.cloudUrl ? `${this.cloudUrl}/ronen_adi_v4/tasks.json` : 'https://YOUR-DB.firebaseio.com/ronen_adi_v4/tasks.json';
    const shopEndpoint = this.cloudUrl ? `${this.cloudUrl}/ronen_adi_v4/shopping.json` : 'https://YOUR-DB.firebaseio.com/ronen_adi_v4/shopping.json';
    const expEndpoint = this.cloudUrl ? `${this.cloudUrl}/ronen_adi_v4/expenses.json` : 'https://YOUR-DB.firebaseio.com/ronen_adi_v4/expenses.json';
    return `
      <div class="sheet-head"><strong style="font-size:16px">⚡ קיצורי דרך, סירי ו-NFC למקרר</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div>
      <div class="apay-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><strong style="font-size:14px">🍎 אוטומציית Apple Pay חכמה</strong><span class="badge badge-emerald">${this.activeTrip ? `✈️ ינותב ל-${esc(this.activeTrip.name)}` : '🏠 ינותב לבית'}</span></div>
        <div style="font-size:11px;color:var(--text-2);line-height:1.45">אחרי כל תשלום ב-Apple Pay, האייפון פותח את האפליקציה עם הסכום, בית העסק, המטבע והקטגוריה — ומנתב לטיול פעיל או לבית.</div>
        <div class="code-box">${esc(base)}?new=auto-expense&amp;amount=[Amount]&amp;merchant=[Merchant]&amp;card=[Card]</div>
        <button type="button" data-act="copy-val" data-val="${esc(base + '?new=auto-expense&amount=&merchant=&card=')}" class="btn-emerald" style="width:100%;padding:9px;font-size:12px">📋 העתק תבנית קישור ל-Apple Pay</button>
        <details style="margin-top:2px">
          <summary style="font-size:12px;font-weight:800;cursor:pointer;color:var(--teal)">🧪 סימולטור Apple Pay חי (בדוק עכשיו!)</summary>
          <form id="apay-sim-form" class="stack-sm" style="margin-top:8px;padding:10px;border-radius:12px;background:var(--bg-card);border:1px solid var(--border)">
            <div class="chip-strip no-scroll">
              <button type="button" data-act="apay-sim-preset" data-amt="₪142.50" data-mer="שופרסל" data-card="" class="chip">🛒 ₪142.50 שופרסל</button>
              <button type="button" data-act="apay-sim-preset" data-amt="€18.50" data-mer="Zorbas Bakery" data-card="" class="chip">☕ €18.50 Zorbas</button>
              <button type="button" data-act="apay-sim-preset" data-amt="₪210" data-mer="Meatbar" data-card="משותף" class="chip">🏦 ₪210 מיטבר משותף</button>
            </div>
            <div class="grid-3">
              <input type="text" id="apay-sim-amount" value="€24.50" placeholder="סכום" class="field field-sm mono" dir="ltr" />
              <input type="text" id="apay-sim-merchant" value="Zorbas Bakery" placeholder="בית עסק" class="field field-sm" />
              <input type="text" id="apay-sim-card" value="" placeholder="כרטיס (אופ׳)" class="field field-sm" />
            </div>
            <button type="submit" class="btn-primary" style="width:100%;padding:9px;font-size:12px">⚡ הפעל סימולציית Apple Pay</button>
          </form>
        </details>
      </div>
      <div style="padding:12px;border-radius:14px;background:var(--indigo-soft);border:1.5px solid rgba(79,70,229,0.34);display:flex;flex-direction:column;gap:8px">
        <strong style="font-size:13px;color:var(--indigo)">🎙️ קיצור סירי / "זרוק מחשבה" (<bdi dir="ltr" class="ltr-tok">?omni=</bdi>)</strong>
        <div class="code-box">${esc(base)}?omni=[Text]</div>
        <button type="button" data-act="copy-val" data-val="${esc(base + '?omni=')}" class="btn-primary" style="width:100%;padding:9px;font-size:12px">📋 העתק קישור סירי חכם</button>
      </div>
      <div style="padding:12px;border-radius:14px;background:var(--bg-elev);display:flex;flex-direction:column;gap:8px">
        <strong style="font-size:13px">🧲 קישורי פתיחה ישירה (NFC / ווידג׳ט)</strong>
        <div class="stack-sm">
          ${[
            ['🛒 הוספה לקניות (NFC מקרר)', `${base}?new=shopping`, '?new=shopping'],
            ['🛍️ פתיחה ישירה למצב סופר', `${base}?new=shopmode`, '?new=shopmode'],
            ['🗓️ הוספת אירוע ללוח השנה', `${base}?new=event`, '?new=event'],
            ['✅ הוספת משימה מיידית', `${base}?new=task`, '?new=task'],
            ['💸 הוספת הוצאה', `${base}?new=expense`, '?new=expense'],
            ['💳 מאזן החזרים', `${base}?tab=wallet`, '?tab=wallet'],
            ['✈️ הוצאת טיול מהירה', `${base}?new=trip-expense`, '?new=trip-expense']
          ].map(([lbl, url, tag]) => `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px"><span style="font-size:12px;font-weight:700">${lbl}</span><button type="button" data-act="copy-val" data-val="${esc(url)}" class="mini-act indigo">📋 <bdi dir="ltr" class="ltr-tok">${tag}</bdi></button></div>`).join('')}
        </div>
      </div>
      <div style="padding:12px;border-radius:14px;background:var(--bg-elev);display:flex;flex-direction:column;gap:8px">
        <strong style="font-size:13px">🍎 Apple Shortcuts ישיר ל-Firebase</strong>
        <div class="code-box">${esc(shopEndpoint)}</div>
        <button type="button" data-act="copy-val" data-val="${esc(shopEndpoint)}" class="btn-soft" style="background:var(--bg-card)">📋 העתק כתובת קניות</button>
        <div class="code-box">${esc(tasksEndpoint)}</div>
        <button type="button" data-act="copy-val" data-val="${esc(tasksEndpoint)}" class="btn-soft" style="background:var(--bg-card)">📋 העתק כתובת משימות</button>
        <div class="code-box">${esc(expEndpoint)}</div>
        <button type="button" data-act="copy-val" data-val="${esc(expEndpoint)}" class="btn-soft" style="background:var(--bg-card)">📋 העתק כתובת הוצאות</button>
      </div>
    `;
  },

  buildShopCheckoutSheet() {
    const list = this.shoppingList, checked = list.filter(s => s.checked), toBuy = list.filter(s => !s.checked);
    const allButcher = checked.length > 0 && checked.every(x => x.icon === '🥩');
    return `
      <div class="sheet-head"><strong style="font-size:16px">🏁 סיום קניות בקופה</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div>
      <div class="grid-2">
        <div class="card" style="padding:12px;text-align:center;background:var(--emerald-soft);border-color:rgba(5,150,105,0.32)"><div style="font-size:11px;font-weight:800;color:var(--emerald)">✅ נקנו ויירדו</div><div class="mono" style="font-size:26px;font-weight:900;color:var(--emerald);margin-top:2px">${checked.length}</div></div>
        <div class="card" style="padding:12px;text-align:center;background:${toBuy.length ? 'var(--amber-soft)' : 'var(--bg-elev)'};border-color:${toBuy.length ? 'rgba(217,119,6,0.34)' : 'var(--border)'}"><div style="font-size:11px;font-weight:800;color:${toBuy.length ? 'var(--amber)' : 'var(--text-2)'}">📌 נשארים ברשימה</div><div class="mono" style="font-size:26px;font-weight:900;color:${toBuy.length ? 'var(--amber)' : 'var(--text-2)'};margin-top:2px">${toBuy.length}</div></div>
      </div>
      ${toBuy.length ? `<div class="sm-checkout-box is-remaining"><div style="display:flex;justify-content:space-between;align-items:center;gap:6px"><strong style="font-size:13px;color:var(--amber)">📌 לא נקנו — יישארו ברשימה לפעם הבאה</strong><span style="font-size:10px;font-weight:700;color:var(--text-2)">שכחת לסמן? גע בפריט</span></div><div class="sm-checkout-chips">${toBuy.map(s => `<button type="button" data-act="toggle-shop" data-id="${s.id}" class="sm-co-chip">${esc(s.icon)} ${esc(s.title)}</button>`).join('')}</div></div>` : `<div class="impact-box" style="background:var(--emerald-soft);color:var(--emerald);border-color:rgba(5,150,105,0.3)">🎉 כל הפריטים ברשימה נקנו! הרשימה תתאפס נקייה לקנייה הבאה.</div>`}
      ${checked.length ? `<details class="acc-box"><summary>✅ בעגלה (${checked.length} פריטים שיימחקו ויישמרו בקבועים)</summary><div class="acc-body"><div class="sm-checkout-chips">${checked.map(s => `<button type="button" data-act="toggle-shop" data-id="${s.id}" class="sm-co-chip is-bought">✓ ${esc(s.icon)} ${esc(s.title)}</button>`).join('')}</div></div></details>` : ''}
      ${checked.length ? `<div class="stack-sm"><button type="button" data-act="shop-checkout-expense" class="btn-emerald" style="width:100%;padding:14px;font-size:14px">💸 סיים (${checked.length} נקנו) ורשום "${allButcher ? 'בשר מהקצביה' : 'קניות בסופר'}"</button><button type="button" data-act="shop-checkout-clear" class="btn-soft" style="width:100%;padding:12px;font-size:13px">✅ סיים ונקה בלי לרשום הוצאה</button></div>` : `<button type="button" data-act="close-sheet" class="btn-soft" style="width:100%;padding:12px;font-size:13px">← חזור לרשימה (לא סומנו פריטים)</button>`}
    `;
  },

  buildEditTaskSheet() {
    const t = this.editingTask;
    return `
      <div class="sheet-head"><strong style="font-size:16px">✏️ עריכת משימה</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div>
      <form id="edit-task-form" class="stack-md">
        <div><span class="lbl">כותרת</span><input type="text" id="ed-title" required value="${esc(t.title)}" class="field" style="font-weight:700" /></div>
        <div>
          <span class="lbl">📅 דדליין</span>
          <div class="chip-strip no-scroll" style="margin-bottom:8px">
            <button type="button" data-act="ed-date-chip" data-days="0" class="chip">היום</button>
            <button type="button" data-act="ed-date-chip" data-days="1" class="chip">מחר</button>
            <button type="button" data-act="ed-date-chip" data-days="3" class="chip">עוד 3 ימים</button>
            <button type="button" data-act="ed-date-chip" data-days="7" class="chip">עוד שבוע</button>
            <button type="button" data-act="ed-date-chip" data-days="-1" class="chip">ללא</button>
          </div>
          <div class="grid-3">
            <input type="date" id="ed-dueDate" value="${esc(t.dueDate)}" class="field field-sm" />
            <input type="time" id="ed-dueTime" value="${esc(t.dueTime)}" class="field field-sm" />
            <select id="ed-remindLead" class="field field-sm">
              <option value="0" ${t.remindLead == 0 ? 'selected' : ''}>🔔 ביום היעד</option>
              <option value="1" ${t.remindLead == 1 ? 'selected' : ''}>🔔 יום לפני</option>
              <option value="3" ${t.remindLead == 3 ? 'selected' : ''}>🔔 3 ימים לפני</option>
              <option value="7" ${t.remindLead == 7 ? 'selected' : ''}>🔔 שבוע לפני</option>
            </select>
          </div>
        </div>
        <div class="grid-3">
          <div><span class="lbl">אחראי</span><select id="ed-assignee" class="field field-sm"><option value="both" ${t.assignee === 'both' ? 'selected' : ''}>💑 משותף</option><option value="ronen" ${t.assignee === 'ronen' ? 'selected' : ''}>👨🏻‍💻 רונן</option><option value="adi" ${t.assignee === 'adi' ? 'selected' : ''}>👩🏻 עדי</option></select></div>
          <div><span class="lbl">נושא</span><select id="ed-category" class="field field-sm">${Object.values(CATEGORIES).map(c => `<option value="${c.id}" ${t.category === c.id ? 'selected' : ''}>${c.icon} ${c.label}</option>`).join('')}</select></div>
          <div><span class="lbl">דחיפות</span><select id="ed-priority" class="field field-sm">${Object.values(PRIORITIES).map(p => `<option value="${p.id}" ${t.priority === p.id ? 'selected' : ''}>${p.icon} ${p.label}</option>`).join('')}</select></div>
        </div>
        <div class="grid-2">
          <div><span class="lbl">תקציב משוער (₪)</span><input type="number" id="ed-budget" value="${Number(t.estimatedBudget) || 0}" class="field field-sm mono" /></div>
          <div><span class="lbl">קישור (Waze / אתר)</span><input type="url" id="ed-link" value="${esc(t.link)}" placeholder="https://..." class="field field-sm mono" /></div>
        </div>
        <div><span class="lbl">הערות</span><textarea id="ed-notes" rows="2" class="field field-sm">${esc(t.notes)}</textarea></div>
        <div class="stack-sm">
          <div style="display:flex;justify-content:space-between;align-items:center"><span class="lbl" style="margin:0">שלבים ותתי-משימות</span><button type="button" data-act="ed-add-sub" class="mini-act indigo">+ הוסף שלב</button></div>
          <div id="ed-subs-list" class="stack-sm">${this.buildEditSubtasksHTML(t.subtasks || [])}</div>
        </div>
        <div class="grid-2"><button type="button" data-act="close-sheet" class="btn-soft">ביטול</button><button type="submit" class="btn-primary">💾 שמור שינויים</button></div>
      </form>
    `;
  },

  buildEditSubtasksHTML(subs) {
    if (!subs.length) return '<div style="font-size:11px;color:var(--text-3)">אין שלבים כרגע.</div>';
    return subs.map((s, i) => `<div style="display:flex;align-items:center;gap:6px"><input type="checkbox" class="ed-sub-done" data-idx="${i}" ${s.done ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--indigo)" /><input type="text" class="ed-sub-title field field-sm" data-idx="${i}" value="${esc(s.title)}" style="flex:1" /><button type="button" data-act="ed-del-sub" data-idx="${i}" class="mini-act rose">✕</button></div>`).join('');
  },

  syncEditTaskDateChips() {
    const val = document.getElementById('ed-dueDate')?.value || '';
    document.querySelectorAll('[data-act="ed-date-chip"]').forEach(b => { const d = Number(b.dataset.days); b.className = `chip ${(d === -1 ? !val : val === todayISO(d)) ? 'active-indigo' : ''}`; });
  },

  readEditSubtasksFromDOM() {
    const list = [], titles = document.querySelectorAll('.ed-sub-title'), dones = document.querySelectorAll('.ed-sub-done');
    titles.forEach((el, i) => { const title = el.value.trim(); if (title) list.push({ id: this.editingTask?.subtasks?.[i]?.id || uid('s'), title, done: Boolean(dones[i]?.checked) }); });
    return list;
  },

  buildEditExpenseSheet() {
    const e = this.editingExpense;
    return `
      <div class="sheet-head"><strong style="font-size:16px">✏️ עריכת הוצאה / תנועה</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div>
      <form id="edit-expense-form" class="stack-md">
        <div class="grid-2">
          <div><span class="lbl">סכום (₪)</span><input type="number" step="0.01" inputmode="decimal" id="ee-amount" required value="${(e.amountAgorot / 100).toFixed(e.amountAgorot % 100 ? 2 : 0)}" class="field field-sm mono" style="font-weight:800" /></div>
          <div><span class="lbl">תאריך</span><input type="date" id="ee-date" value="${esc(e.date)}" class="field field-sm" /></div>
        </div>
        <div><span class="lbl">תיאור</span><input type="text" id="ee-title" required value="${esc(e.title)}" class="field field-sm" style="font-weight:700" /></div>
        <div class="grid-2">
          <div><span class="lbl">אמצעי תשלום</span><select id="ee-method" class="field field-sm"><option value="personal" ${e.paymentMethod === 'personal' ? 'selected' : ''}>💳 אשראי אישי</option><option value="joint_card" ${e.paymentMethod === 'joint_card' ? 'selected' : ''}>🏦 אשראי משותף</option></select></div>
          <div><span class="lbl">מי שילם / אצל מי?</span><select id="ee-payer" class="field field-sm"><option value="ronen" ${e.paidBy === 'ronen' ? 'selected' : ''}>👨🏻‍💻 רונן</option><option value="adi" ${e.paidBy === 'adi' ? 'selected' : ''}>👩🏻 עדי</option></select></div>
        </div>
        <div class="grid-2">
          <div><span class="lbl">חלוקה / סוג</span><select id="ee-split" class="field field-sm">
            <option value="equal" ${e.splitType === 'equal' ? 'selected' : ''}>50/50 חצי-חצי</option>
            <option value="for_other" ${e.splitType === 'for_other' ? 'selected' : ''}>100% עבור השני</option>
            <option value="custom" ${e.splitType === 'custom' ? 'selected' : ''}>מותאם ₪</option>
            <option value="settlement" ${e.splitType === 'settlement' ? 'selected' : ''}>🤝 העברת התחשבנות</option>
            <option value="to_joint" ${e.splitType === 'to_joint' ? 'selected' : ''}>📥 התקבל להעברה למשותף</option>
            <option value="joint_transfer" ${e.splitType === 'joint_transfer' ? 'selected' : ''}>🏦 הועבר למשותף</option>
          </select></div>
          <div><span class="lbl">קטגוריה</span><select id="ee-cat" class="field field-sm">${Object.values(CATEGORIES).map(c => `<option value="${c.id}" ${e.category === c.id ? 'selected' : ''}>${c.icon} ${c.label}</option>`).join('')}</select></div>
        </div>
        <div id="ee-custom-wrap" class="hidden"><span class="lbl">חלק רונן (₪) — השאר אוטומטית על עדי</span><input type="number" step="0.01" inputmode="decimal" id="ee-custom-ronen" value="${(e.ronenShareAgorot / 100).toFixed(e.ronenShareAgorot % 100 ? 2 : 0)}" class="field field-sm mono" /></div>
        <div class="grid-2"><button type="button" data-act="close-sheet" class="btn-soft">ביטול</button><button type="submit" class="btn-emerald">💾 שמור</button></div>
      </form>
    `;
  },

  syncEditExpenseCustomVisibility() {
    document.getElementById('ee-custom-wrap')?.classList.toggle('hidden', document.getElementById('ee-split')?.value !== 'custom');
  },

  buildSettleSheet() {
    const fin = FinanceEngine.computeSummary(this.expensesList), dir = fin.direction, sd = this.settleDraft;
    const def = sd?.amountStr || (dir.amountAgorot / 100).toFixed(dir.amountAgorot % 100 ? 2 : 0);
    const defPayer = sd?.paidBy || dir.debtor || (this.user === 'adi' ? 'adi' : 'ronen');
    return `
      <div class="sheet-head"><strong style="font-size:16px">🤝 סגירת חשבון</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div>
      <div class="impact-box">${esc(dir.fullText)}</div>
      <form id="settle-form" class="stack-md">
        <div><span class="lbl">מי העביר את הכסף (ביט / פייבוקס / בנק)?</span><select id="st-payer" class="field field-sm"><option value="adi" ${defPayer === 'adi' ? 'selected' : ''}>👩🏻 עדי העבירה לרונן</option><option value="ronen" ${defPayer === 'ronen' ? 'selected' : ''}>👨🏻‍💻 רונן העביר לעדי</option></select></div>
        <div><span class="lbl">סכום שהועבר (₪)</span><input type="number" step="0.01" inputmode="decimal" id="st-amount" required value="${def}" class="field mono amount-input" /></div>
        <label style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;color:var(--text-2);cursor:pointer"><input type="checkbox" id="st-send-wa" style="width:17px;height:17px;accent-color:var(--emerald)" /><span>פתח גם אישור העברה בוואטסאפ לאחר השמירה</span></label>
        <button type="submit" class="btn-emerald" style="width:100%;padding:13px">✅ רשום העברה ואפס מאזן</button>
      </form>
    `;
  },

  buildWaImportSheet() {
    return `
      <div class="sheet-head"><strong style="font-size:16px">📥 ייבוא חכם מ-WhatsApp וטקסט חופשי</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div>
      <textarea id="wa-import-box" rows="4" placeholder="הדבק כאן הודעות מוואטסאפ או משפטים מורכבים..." class="field field-sm">${esc(this.waRawInput)}</textarea>
      <div class="grid-2"><button type="button" data-act="analyze-wa" class="btn-soft">🔍 נתח מהיר (0ms)</button><button type="button" id="wa-ai-btn" data-act="ai-analyze-wa" class="btn-primary" style="background:linear-gradient(135deg,#4f46e5,#7c3aed)">✨ נתח חכם (AI)</button></div>
      <div id="wa-drafts-wrap" class="stack-sm">${this.buildWaDraftsHTML()}</div>
    `;
  },

  buildWaDraftsHTML() {
    if (!this.waDrafts.length) return '';
    const openTasks = this.tasksList.filter(t => !t.done);
    return `
      <div class="stack-sm" style="max-height:240px;overflow-y:auto;padding-top:8px;border-top:1px solid var(--border)">
        ${this.waDrafts.map((d, i) => `
          <div style="background:var(--bg-elev);padding:9px;border-radius:12px;display:flex;flex-direction:column;gap:6px">
            <div style="display:flex;gap:6px;align-items:center"><input type="text" data-wa-idx="${i}" data-wa-field="title" value="${esc(d.title)}" class="field field-sm" style="font-weight:700;flex:1" /><button type="button" data-act="del-wa-draft" data-idx="${i}" class="mini-act rose">✕</button></div>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
              <select data-wa-idx="${i}" data-wa-field="mode" class="field field-sm" style="flex:1;min-width:160px">
                <option value="NEW" ${d.targetType === 'new_task' ? 'selected' : ''}>🆕 משימה חדשה</option>
                <option value="SHOPPING" ${d.targetType === 'shopping' ? 'selected' : ''}>🛒 פריט לקניות</option>
                <option value="EXPENSE" ${d.targetType === 'expense' ? 'selected' : ''}>💸 הוצאה (${d.amount || 0} ₪)</option>
                ${openTasks.map(t => `<option value="${t.id}" ${d.targetType === 'subtask' && d.parentTaskId === t.id ? 'selected' : ''}>↳ שלב: ${esc(t.title.slice(0, 30))}</option>`).join('')}
              </select>
              ${d.dueDate ? `<span class="badge badge-indigo">📅 ${esc(formatShortHebDate(d.dueDate))}${d.dueTime ? ' ' + esc(d.dueTime) : ''}</span>` : ''}
              ${d.matchReason ? `<span style="font-size:10px;font-weight:800;color:var(--indigo)">${esc(d.matchReason)}</span>` : ''}
            </div>
          </div>
        `).join('')}
      </div>
      <button type="button" data-act="commit-wa" class="btn-teal" style="width:100%;padding:12px">✅ אשר והוסף הכל (${this.waDrafts.length})</button>
    `;
  },

  buildWaShareSheet() {
    return `
      <div class="sheet-head"><strong style="font-size:16px">📲 שליחת עדכון ב-WhatsApp</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <button type="button" data-act="wa-share-mode" data-mode="adi_focus" class="chip ${this.waShareMode === 'adi_focus' ? 'active-emerald' : ''}">👩🏻 משימות עדי</button>
        <button type="button" data-act="wa-share-mode" data-mode="all" class="chip ${this.waShareMode === 'all' ? 'active-emerald' : ''}">📋 הכל</button>
        <button type="button" data-act="wa-share-mode" data-mode="balance" class="chip ${this.waShareMode === 'balance' ? 'active-emerald' : ''}">💸 מאזן החזרים</button>
        <button type="button" data-act="wa-share-mode" data-mode="shopping" class="chip ${this.waShareMode === 'shopping' ? 'active-emerald' : ''}">🛒 רשימת קניות</button>
        ${this.selectedTrip ? `<button type="button" data-act="wa-share-mode" data-mode="trip" class="chip ${this.waShareMode === 'trip' ? 'active-emerald' : ''}">✈️ סיכום טיול</button>` : ''}
      </div>
      <textarea id="wa-share-box" rows="7" class="field field-sm">${esc(this.composeWaShareMsg())}</textarea>
      <div class="grid-2"><button type="button" data-act="copy-wa-share" class="btn-soft">📋 העתק</button><button type="button" data-act="send-wa-share" class="btn-emerald">🚀 פתח ב-WhatsApp</button></div>
    `;
  },

  composeWaShareMsg() {
    const base = this.getBaseAppUrl(), link = this.cloudUrl ? `${base}?cloud=${encodeURIComponent(this.cloudUrl)}` : base;
    if (this.waShareMode === 'trip' && this.selectedTrip) return this.composeTripSummaryText(this.selectedTrip);
    if (this.waShareMode === 'shopping') {
      const rows = this.shoppingList.filter(s => !s.checked).map(s => `• ${s.icon} ${s.title}`).join('\n');
      return `היי ❤️ רשימת קניות מעודכנת:\n\n${rows || '🛒 הרשימה ריקה כרגע'}\n\n🔗 לפתיחה וסימון בסופר:\n${link}${link.includes('?') ? '&' : '?'}tab=shopping`;
    }
    if (this.waShareMode === 'balance') {
      const fin = FinanceEngine.computeSummary(this.expensesList);
      const rows = fin.openPersonal.slice(0, 8).map(e => `• ${e.title}: ${formatILS(e.amountAgorot)} (${USERS[e.paidBy].name})`).join('\n');
      const tj = this.formatToJointBadgeText(fin);
      return `היי ❤️ עדכון התחשבנות:\n\n💰 *${fin.direction.fullText}*${tj ? `\n${tj}` : ''}\n\nהוצאות פתוחות:\n${rows || 'אין הוצאות פתוחות'}\n\n🔗 לפתיחה:\n${link}`;
    }
    const open = this.tasksList.filter(t => !t.done);
    const list = this.waShareMode === 'adi_focus' ? open.filter(t => t.assignee === 'adi' || t.assignee === 'both') : open;
    const rows = list.map((t, i) => `${i + 1}. *${t.title}*${t.dueDate ? ` (${formatShortHebDate(t.dueDate)}${t.dueTime ? ' ' + t.dueTime : ''})` : ''}`).join('\n');
    return `היי עדי ❤️ הנה עדכון מהלוח המשותף שלנו:\n\n${rows || '🎉 כל המשימות הושלמו!'}\n\n🔗 לפתיחה וסימון בזמן אמת:\n${link}`;
  },

  buildGeminiSheet() {
    return `
      <div class="sheet-head"><strong style="font-size:16px">✨ גשר סנכרון עם <bdi dir="ltr" class="ltr-tok">Gemini</bdi></strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div>
      <div style="font-size:12px;color:var(--text-2)">מיזוג חכם לפי ID — כולל משימות, קניות, הוצאות, טיולים ולוח שנה.</div>
      <textarea id="gemini-json-box" rows="7" class="field field-sm mono">${esc(JSON.stringify({ tasks: this.tasksList, shopping: this.shoppingList, shop_stats: Object.values(this.shopStatsMap), expenses: this.expensesList, trips: this.tripsList, trip_expenses: this.tripExpensesList, events: this.eventsList, work_schedule: this.workSchedules }, null, 2))}</textarea>
      <div class="grid-2"><button type="button" data-act="copy-gemini" class="btn-soft">📋 העתק מצב</button><button type="button" data-act="merge-gemini" class="btn-primary">🔀 מזג JSON</button></div>
    `;
  },

  buildCloudSheet() {
    const isAuthErr = this.cloudStatus === 'auth_error';
    return `
      <div class="sheet-head"><strong style="font-size:16px">☁️ ענן <bdi dir="ltr" class="ltr-tok">Firebase</bdi> בזמן אמת</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div>
      ${isAuthErr ? `<div style="padding:11px 12px;border-radius:14px;background:var(--rose-soft);border:1px solid rgba(225,29,72,0.38);display:flex;flex-direction:column;gap:7px;font-size:12px"><strong style="color:var(--rose)">🔒 הגישה ל-Firebase נחסמה (HTTP 401)</strong><div style="color:var(--text-2);line-height:1.45">הנתונים שלך בטוחים. הדבק את החוקים למטה תחת Realtime Database ← Rules ולחץ Publish.</div><button type="button" data-act="copy-firebase-rules" class="btn-primary" style="width:100%;padding:9px;font-size:12px">📋 העתק חוקי Rules ל-Firebase</button></div>` : ''}
      <input type="url" id="cloud-url-in" value="${esc(this.cloudUrl)}" placeholder="https://your-project-default-rtdb.firebaseio.com" class="field field-sm mono" />
      <div class="grid-2"><button type="button" data-act="force-sync" class="btn-soft">🔄 סנכרן</button><button type="button" data-act="save-cloud-url" class="btn-emerald">💾 שמור והתחבר</button></div>
      <details class="acc-box" ${isAuthErr ? 'open' : ''}>
        <summary>🔒 חוקי אבטחה ל-<bdi dir="ltr" class="ltr-tok">Firebase Rules</bdi> (ללא פקיעת 30 יום)</summary>
        <div class="acc-body"><div class="code-box">${esc(FIREBASE_RECOMMENDED_RULES)}</div><button type="button" data-act="copy-firebase-rules" class="btn-soft" style="background:var(--bg-card)">📋 העתק Rules</button></div>
      </details>
    `;
  },

  // -----------------------------------------------------------------------
  // חלונות מודול חו״ל + ממיר מט״ח + צ׳ק-ליסט + סיום טיול + AI
  // -----------------------------------------------------------------------
  buildTripCreateSheet() {
    const eurRate = FxEngine.getRate(this.fxCache, 'EUR').rate;
    return `
      <div class="sheet-head"><strong style="font-size:16px">✈️ פתיחת טיול חדש</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div>
      <form id="trip-create-form" class="stack-md">
        <div><span class="lbl">לאן טסים? (שם הטיול)</span><input type="text" id="tc-name" required placeholder='למשל: "לרנקה", "ניו יורק", "אתונה"' class="field" style="font-weight:800" /></div>
        <div>
          <span class="lbl">מטבע עיקרי בטיול (שער יומי ללא עמלה)</span>
          <div class="grid-3" style="margin-bottom:6px"><button type="button" data-act="tc-curr-chip" data-val="EUR" class="payer-card active-ronen">€ יורו</button><button type="button" data-act="tc-curr-chip" data-val="USD" class="payer-card">$ דולר</button><button type="button" data-act="tc-curr-chip" data-val="GBP" class="payer-card">£ ליש״ט</button></div>
          <select id="tc-currency" class="field field-sm">${Object.values(TRIP_CURRENCIES).filter(c => c.code !== 'ILS').map(c => `<option value="${c.code}" ${c.code === 'EUR' ? 'selected' : ''}>${c.sym} ${c.code} — ${c.label} (≈ ₪${formatRateDisplay(FxEngine.getRate(this.fxCache, c.code).rate)})</option>`).join('')}</select>
        </div>
        <div>
          <span class="lbl">איך מתנהלים עם מזומן בטיול הזה?</span>
          <div class="grid-2"><button type="button" data-act="tc-cash-mode" data-val="shared_pool" id="tc-mode-pool" class="split-card active"><span class="sc-title">🤝 קופת מזומן משותפת</span><span class="sc-sub" style="font-size:10px">מעטפה אחת + מעקב יתרה</span></button><button type="button" data-act="tc-cash-mode" data-val="personal_cash" id="tc-mode-personal" class="split-card"><span class="sc-title">👛 כל אחד משלו</span><span class="sc-sub" style="font-size:10px">מזומן אישי נכנס למאזן</span></button></div>
          <input type="hidden" id="tc-cashMode" value="shared_pool" />
        </div>
        <div id="tc-pool-init-box" class="exp-more-drawer">
          <div style="font-size:12px;font-weight:800">💵 כמה מזומן הבאתם למעטפה?</div>
          <div class="grid-3"><label><span class="lbl">👨🏻‍💻 רונן הביא</span><input type="number" step="0.01" inputmode="decimal" id="tc-pool-ronen" placeholder="0" class="field field-sm mono" /></label><label><span class="lbl">👩🏻 עדי הביאה</span><input type="number" step="0.01" inputmode="decimal" id="tc-pool-adi" placeholder="0" class="field field-sm mono" /></label><label><span class="lbl">🏦 מהמשותף</span><input type="number" step="0.01" inputmode="decimal" id="tc-pool-joint" placeholder="0" class="field field-sm mono" /></label></div>
          <div style="font-size:11px;color:var(--text-2)">שער פתיחה משוער: <span id="tc-rate-hint" class="mono">₪${formatRateDisplay(eurRate)}</span></div>
        </div>
        <div><span class="lbl">סטטוס הטיול</span><div class="seg-bar grid-cols-2"><button type="button" data-act="tc-status" data-val="active" id="tc-st-active" class="active-indigo">🟢 פעיל (במסך הבית)</button><button type="button" data-act="tc-status" data-val="planning" id="tc-st-planning">🗓️ תכנון מראש</button></div><input type="hidden" id="tc-status-val" value="active" /></div>
        <details style="padding:10px 12px;border-radius:12px;background:var(--bg-elev);border:1px solid var(--border)"><summary style="font-size:12px;font-weight:800;cursor:pointer">📅 תאריכים ותקציב יעד (יוצגו אוטומטית בלוח השנה)</summary><div class="stack-sm" style="margin-top:10px"><div class="grid-2"><label><span class="lbl">תאריך יציאה</span><input type="date" id="tc-startDate" class="field field-sm" /></label><label><span class="lbl">תאריך חזרה</span><input type="date" id="tc-endDate" class="field field-sm" /></label></div><label><span class="lbl">תקציב יעד כולל ב-₪</span><input type="number" inputmode="decimal" id="tc-budgetILS" placeholder="למשל 5000" class="field field-sm mono" /></label></div></details>
        <button type="submit" class="btn-primary" style="width:100%;padding:14px;font-size:14px;background:linear-gradient(135deg,#0284c7,#0d9488)">✈️ פתח טיול</button>
      </form>
    `;
  },

  buildTripSettingsSheet() {
    const trip = this.editingTrip || this.selectedTrip; if (!trip) return '';
    return `
      <div class="sheet-head"><strong style="font-size:16px">⚙️ ניהול טיול — ${esc(trip.name)}</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div>
      <form id="trip-settings-form" class="stack-md">
        <input type="hidden" id="ts-id" value="${esc(trip.id)}" />
        <div><span class="lbl">שם הטיול</span><input type="text" id="ts-name" required value="${esc(trip.name)}" class="field field-sm" style="font-weight:800" /></div>
        <div class="grid-2">
          <div><span class="lbl">מטבע עיקרי</span><select id="ts-currency" class="field field-sm">${Object.values(TRIP_CURRENCIES).filter(c => c.code !== 'ILS').map(c => `<option value="${c.code}" ${trip.currency === c.code ? 'selected' : ''}>${c.sym} ${c.code} — ${c.label}</option>`).join('')}</select></div>
          <div><span class="lbl">מוד מזומן</span><select id="ts-cashMode" class="field field-sm"><option value="shared_pool" ${trip.cashMode === 'shared_pool' ? 'selected' : ''}>🤝 קופת מזומן משותפת</option><option value="personal_cash" ${trip.cashMode === 'personal_cash' ? 'selected' : ''}>👛 כל אחד משלם משלו</option></select></div>
        </div>
        <div class="grid-2"><label><span class="lbl">תאריך יציאה</span><input type="date" id="ts-startDate" value="${esc(trip.startDate)}" class="field field-sm" /></label><label><span class="lbl">תאריך חזרה</span><input type="date" id="ts-endDate" value="${esc(trip.endDate)}" class="field field-sm" /></label></div>
        <div class="grid-2"><label><span class="lbl">תקציב יעד (₪)</span><input type="number" inputmode="decimal" id="ts-budgetILS" value="${trip.budgetILS || ''}" placeholder="ללא תקציב" class="field field-sm mono" /></label><div><span class="lbl">סטטוס</span><select id="ts-status" class="field field-sm"><option value="active" ${trip.status === 'active' ? 'selected' : ''}>🟢 פעיל</option><option value="planning" ${trip.status === 'planning' ? 'selected' : ''}>🗓️ מתוכנן</option><option value="archived" ${trip.status === 'archived' ? 'selected' : ''}>📦 ארכיון</option></select></div></div>
        <button type="button" data-act="open-trip-finish" data-id="${trip.id}" class="btn-emerald" style="width:100%;padding:11px">🏁 פתח אשף סיום וסיכום טיול</button>
        <div class="grid-2"><button type="button" id="ts-del-btn" data-act="del-trip" data-id="${trip.id}" class="btn-soft" style="color:var(--rose)">🗑️ מחק טיול</button><button type="submit" class="btn-primary">💾 שמור שינויים</button></div>
      </form>
    `;
  },

  buildTripExpenseSheet() {
    const trip = this.tripsMap[this.tripExpenseDraft?.tripId] || this.selectedTrip; if (!trip || !this.tripExpenseDraft) return '';
    const td = this.tripExpenseDraft, isPoolMode = trip.cashMode === 'shared_pool';
    const topCurrs = ['EUR', 'USD', 'GBP', 'ILS', 'CHF', 'HUF', 'CZK', 'PLN', 'THB', 'JPY', 'AED', 'GEL'];
    const otherLbl = this.user === 'adi' ? '💳 רונן' : '💳 עדי';
    return `
      <div class="sheet-head"><strong style="font-size:15px">✈️ הוצאה ב-${esc(trip.name)}</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div>
      <form id="trip-expense-form" class="stack-sm">
        <div style="display:flex;gap:8px;align-items:center">
          <input type="text" dir="ltr" inputmode="decimal" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" id="te-amount" value="${esc(td.amountStr)}" placeholder="0" required class="field mono amount-input" style="flex:1" />
          <button type="button" data-act="te-toggle-curr" id="te-curr-btn" class="btn-soft mono" style="height:56px;min-width:60px;font-size:18px;font-weight:900">${getCurrSym(td.currency)}</button>
        </div>
        <div class="calc-strip"><button type="button" data-calc-target="te" data-calc-op="+" class="calc-btn">+</button><button type="button" data-calc-target="te" data-calc-op="-" class="calc-btn">−</button><button type="button" data-calc-target="te" data-calc-op="*" class="calc-btn">×</button><button type="button" data-calc-target="te" data-calc-op="/" class="calc-btn">÷</button><button type="button" data-calc-target="te" data-calc-op="half" class="calc-btn">÷2</button><button type="button" data-calc-target="te" data-calc-op="eq" id="te-calc-eq" class="calc-btn">=</button></div>
        <div id="te-fx-live" class="mono" style="text-align:center;font-size:11px;color:var(--text-2);min-height:16px"></div>
        <div id="te-tip-strip" class="trip-tip-strip hidden"><span>🍽️ טיפ מהיר:</span><button type="button" data-act="te-apply-tip" data-pct="10" class="trip-tip-btn">+10%</button><button type="button" data-act="te-apply-tip" data-pct="15" class="trip-tip-btn">+15%</button><button type="button" data-act="te-apply-tip" data-pct="18" class="trip-tip-btn">+18%</button><span style="margin-right:auto;font-size:10px;opacity:.85">מעגל במקום</span></div>
        <input type="text" id="te-title" value="${esc(td.title)}" placeholder="על מה שילמת? (אופציונלי — ברירת מחדל: קטגוריה)" class="field" style="font-weight:700" />
        <div class="chip-strip no-scroll">${TRIP_EXPENSE_PRESETS.map((pr, idx) => `<button type="button" data-act="te-preset" data-idx="${idx}" class="chip">${pr.label}</button>`).join('')}</div>
        <div class="qa-mini-pills cols-4">
          <button type="button" data-act="te-quick-pay" data-mode="self" id="te-pill-self" class="qa-pill-btn">💳 שלי</button>
          <button type="button" data-act="te-quick-pay" data-mode="other" id="te-pill-other" class="qa-pill-btn">${otherLbl}</button>
          ${isPoolMode ? `<button type="button" data-act="te-quick-pay" data-mode="pool" id="te-pill-pool" class="qa-pill-btn">💵 קופה</button>` : `<button type="button" data-act="te-quick-pay" data-mode="pcash" id="te-pill-pcash" class="qa-pill-btn">💵 מזומן</button>`}
          <button type="button" data-act="toggle-te-more" id="te-more-btn" class="qa-pill-btn">⚙️ עוד ▾</button>
        </div>
        <div id="te-more-drawer" class="exp-more-drawer ${this.showTripExpMore ? '' : 'hidden'}">
          <div><span class="lbl">אמצעי תשלום</span><div class="${isPoolMode ? 'grid-2' : 'grid-3'}"><button type="button" data-act="te-method-opt" data-val="personal_card" id="te-mo-card" class="payer-card">💳 אשראי אישי</button><button type="button" data-act="te-method-opt" data-val="personal_cash" id="te-mo-pcash" class="payer-card">💵 מזומן אישי</button>${isPoolMode ? `<button type="button" data-act="te-method-opt" data-val="shared_pool" id="te-mo-pool" class="payer-card">🤝 קופת מזומן</button>` : ''}<button type="button" data-act="te-method-opt" data-val="joint_card" id="te-mo-joint" class="payer-card">🏦 אשראי משותף</button></div></div>
          <div id="te-payer-row"><span class="lbl" id="te-payer-lbl">מי שילם?</span><div class="grid-2"><button type="button" data-act="te-payer" data-payer="ronen" id="te-pay-ronen" class="payer-card">👨🏻‍💻 רונן</button><button type="button" data-act="te-payer" data-payer="adi" id="te-pay-adi" class="payer-card">👩🏻 עדי</button></div></div>
          <div id="te-split-wrap"><span class="lbl">איך מתחלקים?</span><div class="grid-3"><button type="button" data-act="te-split" data-val="equal" id="te-sp-equal" class="qa-pill-btn">⚖️ חצי-חצי</button><button type="button" data-act="te-split" data-val="for_other" id="te-sp-other" class="qa-pill-btn">🎁 על השני</button><button type="button" data-act="te-split" data-val="for_self" id="te-sp-self" class="qa-pill-btn">👤 אישי שלי</button></div><button type="button" data-act="te-split" data-val="custom" id="te-sp-custom" class="qa-pill-btn" style="width:100%;margin-top:6px">✏️ חלוקה בסכום מותאם (₪)</button><div id="te-custom-wrap" class="hidden" style="margin-top:8px"><div class="grid-2"><label><span class="lbl">חלק רונן (₪)</span><input type="number" step="0.01" inputmode="decimal" id="te-custom-ronen" value="${esc(td.customRonenStr)}" class="field field-sm mono" /></label><label><span class="lbl">חלק עדי (₪)</span><input type="number" step="0.01" inputmode="decimal" id="te-custom-adi" value="${esc(td.customAdiStr)}" class="field field-sm mono" /></label></div><div id="te-custom-sum-hint" class="custom-sum-hint mono"></div></div></div>
          <div><span class="lbl">בחר מטבע אחר</span><div class="trip-curr-grid">${topCurrs.map(c => `<button type="button" data-act="te-pick-curr" data-val="${c}" class="trip-curr-opt ${td.currency === c ? 'active' : ''}">${getCurrSym(c)} ${c}</button>`).join('')}</div></div>
          <div class="grid-3"><label><span class="lbl">קטגוריה</span><select id="te-cat-sel" class="field field-sm">${Object.values(TRIP_CATEGORIES).map(c => `<option value="${c.id}" ${td.category === c.id ? 'selected' : ''}>${c.icon} ${c.label}</option>`).join('')}</select></label><label><span class="lbl">תאריך</span><input type="date" id="te-date" value="${esc(td.date)}" class="field field-sm" /></label><label><span class="lbl">שער (אופ׳)</span><input type="number" step="0.0001" inputmode="decimal" id="te-custom-rate" value="${esc(td.customRateStr)}" placeholder="אוטומטי" class="field field-sm mono" /></label></div>
        </div>
        <button type="submit" id="te-submit-btn" class="btn-emerald" style="width:100%;padding:14px;font-size:14px;margin-top:2px">✈️ שמור הוצאת טיול</button>
      </form>
    `;
  },

  getEffectiveTripExpenseRate(trip, td) {
    if (td.currency === 'ILS') return { rate: 1, date: todayISO(0), label: 'שקל' };
    const manual = parseFloat(td.customRateStr);
    if (manual > 0) return { rate: manual, date: td.date || todayISO(0), label: 'שער ידני' };
    if (td.paymentMethod === 'shared_pool' && td.currency === trip.currency) {
      const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
      if (sum.pool.depositedCents > 0 && sum.pool.weightedRate > 0) return { rate: sum.pool.weightedRate, date: todayISO(0), label: 'שער קופה' };
    }
    const fx = FxEngine.getRate(this.fxCache, td.currency);
    return { rate: fx.rate, date: fx.date || todayISO(0), label: fx.isFallback ? 'שער משוער' : `שער ${fx.date.slice(5).replace('-', '/')}` };
  },

  syncTripExpenseSheetUI() {
    const td = this.tripExpenseDraft, trip = this.tripsMap[td?.tripId] || this.selectedTrip; if (!td || !trip) return;
    const currBtn = document.getElementById('te-curr-btn'); if (currBtn) currBtn.textContent = getCurrSym(td.currency);
    const me = this.user === 'adi' ? 'adi' : 'ronen', other = me === 'ronen' ? 'adi' : 'ronen';
    const isPool = td.paymentMethod === 'shared_pool', isJoint = td.paymentMethod === 'joint_card', isPCash = td.paymentMethod === 'personal_cash', isPCard = td.paymentMethod === 'personal_card';

    const pillSelf = document.getElementById('te-pill-self'), pillOther = document.getElementById('te-pill-other');
    const pillPool = document.getElementById('te-pill-pool'), pillPCash = document.getElementById('te-pill-pcash');
    if (pillSelf) pillSelf.className = `qa-pill-btn ${isPCard && td.paidBy === me ? (me === 'ronen' ? 'active-ronen' : 'active-adi') : ''}`;
    if (pillOther) { pillOther.textContent = other === 'adi' ? '💳 עדי' : '💳 רונן'; pillOther.className = `qa-pill-btn ${isPCard && td.paidBy === other ? (other === 'ronen' ? 'active-ronen' : 'active-adi') : ''}`; }
    if (pillPool) pillPool.className = `qa-pill-btn ${isPool ? 'active' : ''}`;
    if (pillPCash) { pillPCash.textContent = isPCash ? (td.paidBy === me ? '💵 שלי' : (other === 'adi' ? '💵 עדי' : '💵 רונן')) : '💵 מזומן'; pillPCash.className = `qa-pill-btn ${isPCash ? (td.paidBy === 'ronen' ? 'active-ronen' : 'active-adi') : ''}`; }

    document.getElementById('te-mo-card')?.setAttribute('class', `payer-card ${isPCard ? (td.paidBy === 'ronen' ? 'active-ronen' : 'active-adi') : ''}`);
    document.getElementById('te-mo-pcash')?.setAttribute('class', `payer-card ${isPCash ? (td.paidBy === 'ronen' ? 'active-ronen' : 'active-adi') : ''}`);
    document.getElementById('te-mo-pool')?.setAttribute('class', `payer-card ${isPool ? 'active-ronen' : ''}`);
    document.getElementById('te-mo-joint')?.setAttribute('class', `payer-card ${isJoint ? 'active-joint' : ''}`);

    const hidePayer = isJoint || (isPool && td.splitType === 'equal');
    document.getElementById('te-payer-row')?.classList.toggle('hidden', hidePayer);
    const payerLbl = document.getElementById('te-payer-lbl'); if (payerLbl) payerLbl.textContent = isPool ? 'על מי אישית מתוך הקופה?' : (isPCash ? 'ממזומן של מי?' : 'מאיזה כרטיס אישי?');
    document.getElementById('te-pay-ronen')?.setAttribute('class', `payer-card ${!hidePayer && td.paidBy === 'ronen' ? 'active-ronen' : ''}`);
    document.getElementById('te-pay-adi')?.setAttribute('class', `payer-card ${!hidePayer && td.paidBy === 'adi' ? 'active-adi' : ''}`);
    document.getElementById('te-split-wrap')?.classList.toggle('hidden', isJoint);

    const activePayer = td.paidBy === 'adi' ? 'adi' : 'ronen', nonPayerName = activePayer === 'ronen' ? 'עדי' : 'רונן', payerSelfName = activePayer === me ? 'שלי' : `של ${USERS[activePayer].name}`;
    document.getElementById('te-sp-equal')?.setAttribute('class', `qa-pill-btn ${!isJoint && td.splitType === 'equal' ? 'active' : ''}`);
    const spOt = document.getElementById('te-sp-other'); if (spOt) { spOt.textContent = `🎁 על ${nonPayerName}`; spOt.className = `qa-pill-btn ${!isJoint && td.splitType === 'for_other' ? 'active' : ''}`; }
    const spSf = document.getElementById('te-sp-self'); if (spSf) { spSf.textContent = isPool ? `👤 אישי ${payerSelfName} (קופה)` : `👤 אישי ${payerSelfName}`; spSf.className = `qa-pill-btn ${!isJoint && td.splitType === 'for_self' ? 'active' : ''}`; }
    document.getElementById('te-sp-custom')?.setAttribute('class', `qa-pill-btn ${!isJoint && td.splitType === 'custom' ? 'active' : ''}`);
    document.getElementById('te-custom-wrap')?.classList.toggle('hidden', isJoint || td.splitType !== 'custom');
    document.getElementById('te-more-drawer')?.classList.toggle('hidden', !this.showTripExpMore);

    const moreBtn = document.getElementById('te-more-btn');
    if (moreBtn) {
      const isCustomDate = td.date && td.date !== todayISO(0), isExtraPCashInPool = trip.cashMode === 'shared_pool' && isPCash;
      const nonDefault = isJoint || isExtraPCashInPool || td.splitType !== 'equal' || isCustomDate || Boolean(td.customRateStr);
      let lbl = '⚙️ עוד';
      if (isJoint) lbl = '🏦 משותף'; else if (isExtraPCashInPool) lbl = '💵 אישי'; else if (td.splitType === 'for_self') lbl = '👤 אישי';
      else if (td.splitType === 'for_other') lbl = `🎁 ${nonPayerName}`; else if (td.splitType === 'custom') lbl = '✏️ מותאם';
      else if (td.customRateStr) lbl = '💱 שער'; else if (isCustomDate) lbl = `📅 ${formatShortHebDate(td.date)}`;
      moreBtn.textContent = `${lbl} ${this.showTripExpMore ? '▴' : '▾'}`;
      moreBtn.className = `qa-pill-btn ${this.showTripExpMore || nonDefault ? 'active-more' : ''}`;
    }
    document.querySelectorAll('[data-act="te-pick-curr"]').forEach(b => b.className = `trip-curr-opt ${b.dataset.val === td.currency ? 'active' : ''}`);
    const catSel = document.getElementById('te-cat-sel'); if (catSel && catSel.value !== td.category) catSel.value = td.category;
    this.updateTripExpenseLive();
  },

  updateTripExpenseLive() {
    const td = this.tripExpenseDraft, trip = this.tripsMap[td?.tripId] || this.selectedTrip; if (!td || !trip) return;
    const ev = evalMathExpr(td.amountStr), amt = ev.valid ? ev.value : 0, rInfo = this.getEffectiveTripExpenseRate(trip, td);
    const foreignCents = Math.round(amt * 100), agorot = Math.round(foreignCents * rInfo.rate), totalILS = agorot / 100;
    document.getElementById('te-calc-eq')?.classList.toggle('is-eq', ev.isExpr && ev.valid);
    document.getElementById('te-tip-strip')?.classList.toggle('hidden', !(td.category === 'food' && amt > 0));

    const fxEl = document.getElementById('te-fx-live');
    if (fxEl) {
      fxEl.classList.remove('calc-err', 'calc-warn');
      const sum = trip.cashMode === 'shared_pool' && td.paymentMethod === 'shared_pool' ? TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache) : null;
      const poolExceeds = Boolean(sum && td.currency === trip.currency && foreignCents > Math.max(0, sum.pool.remainingCents));
      if (ev.error && !ev.hasTrailingOp) { fxEl.classList.add('calc-err'); fxEl.textContent = `⚠️ ${ev.error}`; }
      else if (amt > 0) {
        const exprPrefix = ev.isExpr ? `= ${getCurrSym(td.currency)}${amt.toLocaleString('he-IL', { maximumFractionDigits: 2 })} • ` : '';
        const perPersonTxt = td.splitType === 'equal' ? ` (${formatILS(Math.round(agorot / 2))} לאדם)` : '';
        const poolRemTxt = sum ? (poolExceeds ? ` • ⚠️ מעל יתרת הקופה (${formatForeign(sum.pool.remainingCents, trip.currency)})` : ` • בקופה ${formatForeign(sum.pool.remainingCents, trip.currency)}`) : '';
        if (poolExceeds) fxEl.classList.add('calc-warn');
        fxEl.textContent = td.currency === 'ILS' ? `${exprPrefix}${td.splitType === 'equal' ? formatILS(Math.round(agorot / 2)) + ' לאדם' : formatILS(agorot)}${poolRemTxt}` : `${exprPrefix}≈ ${formatILS(agorot)}${perPersonTxt} • ${rInfo.label}${poolRemTxt}`;
      } else {
        const poolRemTxt = sum ? ` • בקופה ${formatForeign(sum.pool.remainingCents, trip.currency)}` : '';
        fxEl.textContent = td.currency === 'ILS' ? `בשקלים (₪)${poolRemTxt}` : `1 ${getCurrSym(td.currency)} = ₪${formatRateDisplay(rInfo.rate)} (${rInfo.label})${poolRemTxt}`;
      }
    }
    if (td.splitType === 'custom' && td.paymentMethod !== 'joint_card' && totalILS > 0) {
      const activeId = document.activeElement?.id;
      if (activeId !== 'te-custom-ronen' && activeId !== 'te-custom-adi') {
        let rVal = parseFloat(td.customRonenStr); if (!Number.isFinite(rVal) || rVal < 0) rVal = +(totalILS / 2).toFixed(2); if (rVal > totalILS) rVal = +totalILS.toFixed(2);
        td.customRonenStr = String(rVal); td.customAdiStr = String(Math.max(0, +(totalILS - rVal).toFixed(2)));
        const rIn = document.getElementById('te-custom-ronen'), aIn = document.getElementById('te-custom-adi');
        if (rIn && rIn.value !== td.customRonenStr) rIn.value = td.customRonenStr; if (aIn && aIn.value !== td.customAdiStr) aIn.value = td.customAdiStr;
      }
      const sumHint = document.getElementById('te-custom-sum-hint');
      if (sumHint) { const rAg = Math.min(agorot, Math.max(0, Math.round((parseFloat(td.customRonenStr) || 0) * 100))); sumHint.textContent = `רונן ${formatILS(rAg)} + עדי ${formatILS(agorot - rAg)} = ${formatILS(agorot)}`; }
    }

    const ronenAgorot = td.splitType === 'custom' ? Math.round((parseFloat(td.customRonenStr) || 0) * 100) : 0;
    const delta = TravelFinanceEngine.entryDelta(normTripExpense({ ...td, entryType: 'expense', foreignCents, amountAgorot: agorot, rateUsed: rInfo.rate, ronenShareAgorot: ronenAgorot }, this.user));
    const subBtn = document.getElementById('te-submit-btn'); if (!subBtn) return;
    if (agorot <= 0) subBtn.textContent = '✈️ שמור הוצאת טיול';
    else if (td.paymentMethod === 'shared_pool' && delta === 0) subBtn.textContent = `💵 שמור מהקופה (${formatForeign(foreignCents, td.currency)} • ${formatILS(agorot)})`;
    else if (td.paymentMethod === 'joint_card') subBtn.textContent = `🏦 שמור באשראי משותף (${formatILS(agorot)})`;
    else if (delta > 0) subBtn.textContent = `✈️ שמור • ${this.user === 'ronen' ? `עדי מחזירה לך ${formatILS(delta)}` : `את מחזירה לרונן ${formatILS(delta)}`}`;
    else if (delta < 0) subBtn.textContent = `✈️ שמור • ${this.user === 'ronen' ? `אתה מחזיר לעדי ${formatILS(Math.abs(delta))}` : `רונן מחזיר לך ${formatILS(Math.abs(delta))}`}`;
    else subBtn.textContent = `✈️ שמור הוצאה אישית (${formatILS(agorot)} • ללא החזר)`;
  },

  buildEditTripExpenseSheet() {
    const e = this.editingTripExpense;
    return `
      <div class="sheet-head"><strong style="font-size:16px">✏️ עריכת תנועת טיול</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div>
      <form id="edit-trip-expense-form" class="stack-md">
        <div class="grid-3">
          <label><span class="lbl">סכום (${getCurrSym(e.currency)})</span><input type="number" step="0.01" inputmode="decimal" id="ete-orig" required value="${(e.foreignCents / 100).toFixed(e.foreignCents % 100 ? 2 : 0)}" class="field field-sm mono" style="font-weight:800" /></label>
          <label><span class="lbl">מטבע</span><select id="ete-curr" class="field field-sm">${Object.values(TRIP_CURRENCIES).map(c => `<option value="${c.code}" ${e.currency === c.code ? 'selected' : ''}>${c.sym} ${c.code}</option>`).join('')}</select></label>
          <label><span class="lbl">שער נעול (₪)</span><input type="number" step="0.0001" inputmode="decimal" id="ete-rate" required value="${e.rateUsed}" class="field field-sm mono" /></label>
        </div>
        <div class="grid-2"><label><span class="lbl">תיאור</span><input type="text" id="ete-title" required value="${esc(e.title)}" class="field field-sm" style="font-weight:700" /></label><label><span class="lbl">תאריך</span><input type="date" id="ete-date" value="${esc(e.date)}" class="field field-sm" /></label></div>
        ${e.entryType === 'expense' ? `
          <div class="grid-2">
            <label><span class="lbl">אמצעי תשלום</span><select id="ete-method" class="field field-sm"><option value="personal_card" ${e.paymentMethod === 'personal_card' ? 'selected' : ''}>💳 אשראי אישי</option><option value="personal_cash" ${e.paymentMethod === 'personal_cash' ? 'selected' : ''}>💵 מזומן אישי</option><option value="shared_pool" ${e.paymentMethod === 'shared_pool' ? 'selected' : ''}>🤝 קופת מזומן</option><option value="joint_card" ${e.paymentMethod === 'joint_card' ? 'selected' : ''}>🏦 אשראי משותף</option></select></label>
            <label><span class="lbl">מי שילם?</span><select id="ete-payer" class="field field-sm"><option value="ronen" ${e.paidBy === 'ronen' ? 'selected' : ''}>👨🏻‍💻 רונן</option><option value="adi" ${e.paidBy === 'adi' ? 'selected' : ''}>👩🏻 עדי</option><option value="joint" ${e.paidBy === 'joint' ? 'selected' : ''}>🏦 משותף</option></select></label>
          </div>
          <div class="grid-2">
            <label><span class="lbl">חלוקה</span><select id="ete-split" class="field field-sm"><option value="equal" ${e.splitType === 'equal' ? 'selected' : ''}>⚖️ חצי-חצי</option><option value="for_other" ${e.splitType === 'for_other' ? 'selected' : ''}>🎁 100% עבור השני</option><option value="for_self" ${e.splitType === 'for_self' ? 'selected' : ''}>👤 אישי שלי</option><option value="custom" ${e.splitType === 'custom' ? 'selected' : ''}>✏️ מותאם (₪)</option></select></label>
            <label><span class="lbl">קטגוריה</span><select id="ete-cat" class="field field-sm">${Object.values(TRIP_CATEGORIES).map(c => `<option value="${c.id}" ${e.category === c.id ? 'selected' : ''}>${c.icon} ${c.label}</option>`).join('')}</select></label>
          </div>
          <div id="ete-custom-wrap" class="hidden"><label><span class="lbl">חלק רונן (₪)</span><input type="number" step="0.01" inputmode="decimal" id="ete-custom-ronen" value="${(e.ronenShareAgorot / 100).toFixed(e.ronenShareAgorot % 100 ? 2 : 0)}" class="field field-sm mono" /></label></div>
        ` : `<div><span class="lbl">משויך ל:</span><select id="ete-payer" class="field field-sm"><option value="ronen" ${e.paidBy === 'ronen' ? 'selected' : ''}>👨🏻‍💻 רונן</option><option value="adi" ${e.paidBy === 'adi' ? 'selected' : ''}>👩🏻 עדי</option><option value="joint" ${e.paidBy === 'joint' ? 'selected' : ''}>🏦 משותף</option></select></div>`}
        <div class="grid-2"><button type="button" data-act="close-sheet" class="btn-soft">ביטול</button><button type="submit" class="btn-emerald">💾 שמור שינויים</button></div>
      </form>
    `;
  },

  syncEditTripExpenseCustomVisibility() { document.getElementById('ete-custom-wrap')?.classList.toggle('hidden', document.getElementById('ete-split')?.value !== 'custom'); },

  buildTripDepositSheet() {
    const trip = this.selectedTrip; if (!trip) return '';
    const fx = FxEngine.getRate(this.fxCache, trip.currency);
    return `
      <div class="sheet-head"><strong style="font-size:16px">💵 הוספת מזומן לקופה (${esc(trip.name)})</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div>
      <form id="trip-deposit-form" class="stack-md">
        <div><span class="lbl">כמה מזומן הוספתם לקופה (${getCurrSym(trip.currency)})?</span><input type="number" step="0.01" inputmode="decimal" id="td-amount" required placeholder="200" class="field mono amount-input" /></div>
        <div><span class="lbl">מאיפה הגיע המזומן?</span><select id="td-payer" class="field field-sm"><option value="ronen" ${this.user === 'ronen' ? 'selected' : ''}>👨🏻‍💻 רונן הביא (עדי תחזיר חצי)</option><option value="adi" ${this.user === 'adi' ? 'selected' : ''}>👩🏻 עדי הביאה (רונן יחזיר חצי)</option><option value="joint">🏦 נמשך מהחשבון המשותף</option></select></div>
        <div class="grid-2"><label><span class="lbl">עלות ב-₪ (אופ׳ — ₪${formatRateDisplay(fx.rate)})</span><input type="number" step="0.01" inputmode="decimal" id="td-ils" placeholder="לפי שער היום" class="field field-sm mono" /></label><label><span class="lbl">תאריך</span><input type="date" id="td-date" value="${todayISO(0)}" class="field field-sm" /></label></div>
        <button type="submit" class="btn-teal" style="width:100%;padding:13px">💵 הוסף לקופת המזומן</button>
      </form>
    `;
  },

  buildTripReconcileSheet() {
    const trip = this.selectedTrip; if (!trip) return '';
    const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
    return `
      <div class="sheet-head"><strong style="font-size:16px">⚖️ יישור קופה / ספירת מעטפה</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div>
      <div class="impact-box">לפי הרישומים צריך להיות במעטפה: <strong class="mono">${formatForeign(sum.pool.remainingCents, trip.currency)}</strong></div>
      <form id="trip-reconcile-form" class="stack-md">
        <div><span class="lbl">כמה מזומן ספרתם בפועל במעטפה עכשיו (${getCurrSym(trip.currency)})?</span><input type="number" step="0.01" inputmode="decimal" id="tr-actual" required placeholder="0" class="field mono amount-input" /></div>
        <div id="tr-diff-preview" style="text-align:center;font-size:12px;font-weight:800;color:var(--text-2)"></div>
        <button type="submit" class="btn-primary" style="width:100%;padding:13px">⚖️ יישר מעטפה עכשיו</button>
      </form>
    `;
  },

  updateTripReconcilePreview() {
    const trip = this.selectedTrip, box = document.getElementById('tr-diff-preview'), inp = document.getElementById('tr-actual');
    if (!trip || !box || !inp) return;
    const raw = inp.value.trim(); if (!raw) { box.textContent = 'הזן את הסכום שספרת ביד — הפער יירשם כהוצאה קטנה במזומן.'; return; }
    const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
    const diffCents = sum.pool.remainingCents - Math.round((parseFloat(raw) || 0) * 100);
    if (diffCents === 0) box.textContent = '✨ המעטפה תואמת בול לרישומים (0 פער)!';
    else if (diffCents > 0) box.textContent = `חסרים ${formatForeign(diffCents, trip.currency)} (≈ ${formatILS(Math.round(diffCents * sum.pool.weightedRate))}) — תירשם הוצאת יישור מהקופה.`;
    else box.textContent = `יש עודף של ${formatForeign(Math.abs(diffCents), trip.currency)} — תירשם התאמת הפקדה לקופה.`;
  },

  buildTripCloseoutSheet() {
    const trip = this.selectedTrip; if (!trip) return '';
    const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
    const rem = Math.max(0, sum.pool.remainingCents), halfILS = formatILS(Math.floor(Math.round(rem * sum.pool.weightedRate) / 2));
    return `
      <div class="sheet-head"><strong style="font-size:16px">🏁 סגירת עודף מזומן (${esc(trip.name)})</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div>
      <div class="impact-box">נותרו בקופה המשותפת: <strong class="mono">${formatForeign(rem, trip.currency)}</strong> (≈ ${formatILS(Math.round(rem * sum.pool.weightedRate))})</div>
      <form id="trip-closeout-form" class="stack-md">
        <div><span class="lbl">מה עשיתם עם העודף?</span><select id="tco-keeper" class="field field-sm"><option value="joint">🤝 חילקנו פיזית חצי-חצי</option><option value="ronen">👨🏻‍💻 רונן שמר הכל (רונן מחזיר לעדי ${halfILS})</option><option value="adi">👩🏻 עדי שמרה הכל (עדי מחזירה לרונן ${halfILS})</option></select></div>
        <button type="submit" class="btn-emerald" style="width:100%;padding:13px">✅ סגור קופת מזומן</button>
      </form>
    `;
  },

  buildTripSettleSheet() {
    const trip = this.selectedTrip; if (!trip) return '';
    const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache), dir = sum.direction;
    return `
      <div class="sheet-head"><strong style="font-size:16px">🤝 סגירת חשבון טיול — ${esc(trip.name)}</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div>
      <div class="impact-box">${esc(dir.fullText)}</div>
      <form id="trip-settle-form" class="stack-md">
        <div><span class="lbl">מי העביר?</span><select id="tst-payer" class="field field-sm"><option value="adi" ${dir.debtor === 'adi' ? 'selected' : ''}>👩🏻 עדי העבירה לרונן</option><option value="ronen" ${dir.debtor === 'ronen' ? 'selected' : ''}>👨🏻‍💻 רונן העביר לעדי</option></select></div>
        <div><span class="lbl">סכום שהועבר (₪)</span><input type="number" step="0.01" inputmode="decimal" id="tst-amount" required value="${(dir.amountAgorot / 100).toFixed(dir.amountAgorot % 100 ? 2 : 0)}" class="field mono amount-input" /></div>
        <label style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;color:var(--text-2);cursor:pointer"><input type="checkbox" id="tst-archive" style="width:17px;height:17px;accent-color:var(--indigo)" /><span>העבר את הטיול לארכיון לאחר הסגירה</span></label>
        <button type="submit" class="btn-emerald" style="width:100%;padding:13px">✅ רשום העברה ואפס מאזן טיול</button>
      </form>
    `;
  },

  composeTripSummaryText(trip) {
    if (!trip) return '';
    const base = this.getBaseAppUrl(), link = this.cloudUrl ? `${base}?cloud=${encodeURIComponent(this.cloudUrl)}` : base;
    const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
    const datesLine = trip.startDate ? `\n🗓️ תאריכים: ${trip.startDate.split('-').reverse().join('/')}${trip.endDate ? ' – ' + trip.endDate.split('-').reverse().join('/') : ''}` : '';
    const budgetAgorot = Math.round((Number(trip.budgetILS) || 0) * 100);
    const budgetLine = budgetAgorot > 0 ? `\n🎯 תקציב יעד: ${formatILS(budgetAgorot)} (${Math.round((sum.totalCostAgorot / budgetAgorot) * 100)}%)` : '';
    const dayLine = sum.dailyAvgAgorot > 0 ? `\n📅 ממוצע ליום (${sum.activeDaysCount} ימים): ${formatILS(sum.dailyAvgAgorot)}` : '';
    const poolLine = trip.cashMode === 'shared_pool' && sum.pool.depositedCents > 0 ? `\n💵 קופת מזומן: נותרו ${formatForeign(sum.pool.remainingCents, trip.currency)} מתוך ${formatForeign(sum.pool.depositedCents, trip.currency)}` : '';
    const cats = Object.entries(sum.byCategory).sort((a, b) => b[1] - a[1]).map(([cid, v]) => { const c = TRIP_CATEGORIES[cid] || TRIP_CATEGORIES.other; return `• ${c.icon} ${c.label}: ${formatILS(v)} (${sum.totalCostAgorot > 0 ? Math.round((v / sum.totalCostAgorot) * 100) : 0}%)`; }).join('\n');
    return `✈️ *סיכום טיול — ${trip.name}*${trip.status === 'archived' ? ' (הסתיים ✅)' : ''}${datesLine}\n\n💰 *סה״כ עלות הטיול:* ${formatILS(sum.totalCostAgorot)} (${formatILS(Math.round(sum.totalCostAgorot / 2))} לאדם)\n• הזמנות מראש: ${formatILS(sum.preTripCostAgorot)}\n• שוטף בטיול: ${formatILS(sum.onTripCostAgorot)}${dayLine}${budgetLine}${poolLine}\n\n📊 *חלוקה לפי קטגוריות:*\n${cats || '• אין הוצאות עדיין'}\n\n🤝 *מאזן הטיול:* ${sum.direction.fullText}\n\n🔗 לפתיחה:\n${link}${link.includes('?') ? '&' : '?'}tab=travel`;
  },

  getFxConverterEffectiveRate() {
    const fc = this.fxConv, trip = this.selectedTrip;
    if (fc.usePoolRate && trip && trip.cashMode === 'shared_pool' && trip.currency === fc.currency) {
      const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
      if (sum.pool.depositedCents > 0 && sum.pool.weightedRate > 0) return { rate: sum.pool.weightedRate, label: `שער קופת ${trip.name}`, date: '', isPool: true };
    }
    const fx = FxEngine.getRate(this.fxCache, fc.currency);
    return { rate: fx.rate, label: fx.isFallback ? 'שער משוער (אופליין)' : `שער יציג ${fx.date ? fx.date.slice(5).replace('-', '/') : ''}`, date: fx.date, isPool: false };
  },

  buildFxConverterSheet() {
    const fc = this.fxConv, quickCurrs = ['EUR', 'USD', 'GBP', 'CHF', 'HUF', 'THB', 'JPY'], trip = this.selectedTrip;
    const hasPoolRate = Boolean(trip && trip.cashMode === 'shared_pool' && trip.currency === fc.currency && TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache).pool.depositedCents > 0);
    const sym = getCurrSym(fc.currency), cLabel = (TRIP_CURRENCIES[fc.currency] || TRIP_CURRENCIES.EUR).label;
    return `
      <div class="sheet-head"><strong style="font-size:16px">💱 ממיר מט״ח דו-כיווני</strong><div style="display:flex;gap:6px;align-items:center"><button type="button" data-act="refresh-fx" class="mini-act indigo">🔄 רענן</button><button type="button" data-act="close-sheet" class="close-btn">✕</button></div></div>
      <div class="chip-strip no-scroll">${quickCurrs.map(c => `<button type="button" data-act="fx-pick-curr" data-val="${c}" class="chip ${fc.currency === c ? 'active-indigo' : ''}">${getCurrSym(c)} ${c}</button>`).join('')}</div>
      <div style="display:flex;gap:6px;align-items:center"><select id="fx-curr-select" class="field field-sm" style="flex:1">${Object.values(TRIP_CURRENCIES).filter(c => c.code !== 'ILS').map(c => `<option value="${c.code}" ${fc.currency === c.code ? 'selected' : ''}>${c.sym} ${c.code} — ${c.label} (₪${formatRateDisplay(FxEngine.getRate(this.fxCache, c.code).rate)})</option>`).join('')}</select><button type="button" data-act="fx-clear" class="btn-soft" style="padding:8px 11px">🧹 נקה</button></div>
      <div id="fx-pool-toggle" class="grid-2 ${hasPoolRate ? '' : 'hidden'}"><button type="button" data-act="fx-rate-mode" data-pool="0" id="fx-rm-daily" class="qa-pill-btn ${!fc.usePoolRate ? 'active' : ''}">📈 שער יומי</button><button type="button" data-act="fx-rate-mode" data-pool="1" id="fx-rm-pool" class="qa-pill-btn ${fc.usePoolRate ? 'active-more' : ''}">💵 שער הקופה</button></div>
      <div class="grid-2">
        <div id="fx-box-foreign" class="fx-side-box ${fc.lastSide === 'foreign' ? 'is-active' : ''}"><div class="fx-side-head"><span id="fx-foreign-lbl">${sym} ${fc.currency} (${cLabel})</span><span style="font-size:10px;opacity:.75">מט״ח</span></div><input type="text" dir="ltr" inputmode="decimal" autocomplete="off" id="fx-foreign" value="${esc(fc.foreignStr)}" placeholder="0" class="fx-big-in mono" /></div>
        <div id="fx-box-ils" class="fx-side-box ${fc.lastSide === 'ils' ? 'is-active' : ''}"><div class="fx-side-head"><span>₪ ILS (שקל)</span><span style="font-size:10px;opacity:.75">שקלים</span></div><input type="text" dir="ltr" inputmode="decimal" autocomplete="off" id="fx-ils" value="${esc(fc.ilsStr)}" placeholder="0" class="fx-big-in mono" /></div>
      </div>
      <div class="calc-strip"><button type="button" data-calc-target="fx" data-calc-op="+" class="calc-btn">+</button><button type="button" data-calc-target="fx" data-calc-op="-" class="calc-btn">−</button><button type="button" data-calc-target="fx" data-calc-op="*" class="calc-btn">×</button><button type="button" data-calc-target="fx" data-calc-op="/" class="calc-btn">÷</button><button type="button" data-calc-target="fx" data-calc-op="half" class="calc-btn">÷2</button><button type="button" data-calc-target="fx" data-calc-op="eq" id="fx-calc-eq" class="calc-btn">=</button></div>
      <div id="fx-live-meta" class="impact-box mono" style="font-size:12px"></div>
      <div id="fx-tip-row" class="trip-tip-strip"><span>🍽️ הוסף טיפ:</span><button type="button" data-act="fx-apply-tip" data-pct="10" class="trip-tip-btn">+10%</button><button type="button" data-act="fx-apply-tip" data-pct="15" class="trip-tip-btn">+15%</button><button type="button" data-act="fx-apply-tip" data-pct="18" class="trip-tip-btn">+18%</button></div>
      <div><span class="lbl">טבלת ייחוס מהירה</span><div id="fx-quick-grid" class="fx-quick-grid"></div></div>
      ${trip ? `<div class="grid-2"><button type="button" data-act="fx-to-trip-exp" class="btn-emerald" style="padding:12px;font-size:13px">✈️ רשום ל-${esc(trip.name.slice(0, 12))}</button><button type="button" data-act="fx-to-home-exp" class="btn-soft" style="padding:12px">💸 הוצאת בית</button></div>` : `<button type="button" data-act="fx-to-home-exp" class="btn-emerald" style="width:100%;padding:13px;font-size:13px">💸 רשום כהוצאת בית</button>`}
    `;
  },

  syncFxConverterUI() {
    const fc = this.fxConv, trip = this.selectedTrip, sym = getCurrSym(fc.currency), cLabel = (TRIP_CURRENCIES[fc.currency] || TRIP_CURRENCIES.EUR).label;
    document.querySelectorAll('[data-act="fx-pick-curr"]').forEach(b => b.className = `chip ${b.dataset.val === fc.currency ? 'active-indigo' : ''}`);
    const sel = document.getElementById('fx-curr-select'); if (sel && sel.value !== fc.currency) sel.value = fc.currency;
    const flbl = document.getElementById('fx-foreign-lbl'); if (flbl) flbl.textContent = `${sym} ${fc.currency} (${cLabel})`;
    const hasPoolRate = Boolean(trip && trip.cashMode === 'shared_pool' && trip.currency === fc.currency && TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache).pool.depositedCents > 0);
    if (!hasPoolRate) fc.usePoolRate = false;
    document.getElementById('fx-pool-toggle')?.classList.toggle('hidden', !hasPoolRate);
    document.getElementById('fx-rm-daily')?.setAttribute('class', `qa-pill-btn ${!fc.usePoolRate ? 'active' : ''}`);
    document.getElementById('fx-rm-pool')?.setAttribute('class', `qa-pill-btn ${fc.usePoolRate ? 'active-more' : ''}`);
    const rInfo = this.getFxConverterEffectiveRate(), qGrid = document.getElementById('fx-quick-grid');
    if (qGrid) qGrid.innerHTML = getFxQuickAmounts(rInfo.rate).map(v => `<button type="button" data-act="fx-quick-amt" data-val="${v}" class="fx-quick-chip mono"><strong>${sym.length > 1 ? v : sym + v}</strong><span>${formatILS(Math.round(v * rInfo.rate * 100))}</span></button>`).join('');
    this.updateFxConverterLive(fc.lastSide, false);
  },

  updateFxConverterLive(changedSide = 'foreign', writeActiveInput = false) {
    const fc = this.fxConv; fc.lastSide = changedSide === 'ils' ? 'ils' : 'foreign';
    document.getElementById('fx-box-foreign')?.classList.toggle('is-active', fc.lastSide === 'foreign');
    document.getElementById('fx-box-ils')?.classList.toggle('is-active', fc.lastSide === 'ils');
    const rInfo = this.getFxConverterEffectiveRate(), rate = rInfo.rate > 0 ? rInfo.rate : 1;
    const fIn = document.getElementById('fx-foreign'), iIn = document.getElementById('fx-ils'), meta = document.getElementById('fx-live-meta');
    let fVal = 0, iVal = 0, activeEv = { isExpr: false, valid: false, error: '', hasTrailingOp: false };
    if (fc.lastSide === 'foreign') {
      activeEv = evalMathExpr(fc.foreignStr);
      if (activeEv.valid) { fVal = activeEv.value; iVal = Math.round((fVal * rate + Number.EPSILON) * 100) / 100; fc.ilsStr = formatCalcNum(iVal); } else fc.ilsStr = '';
      if (writeActiveInput && fIn && fIn.value !== fc.foreignStr) fIn.value = fc.foreignStr;
      if (iIn && iIn.value !== fc.ilsStr) iIn.value = fc.ilsStr;
    } else {
      activeEv = evalMathExpr(fc.ilsStr);
      if (activeEv.valid) { iVal = activeEv.value; fVal = Math.round((iVal / rate + Number.EPSILON) * 100) / 100; fc.foreignStr = formatCalcNum(fVal); } else fc.foreignStr = '';
      if (writeActiveInput && iIn && iIn.value !== fc.ilsStr) iIn.value = fc.ilsStr;
      if (fIn && fIn.value !== fc.foreignStr) fIn.value = fc.foreignStr;
    }
    document.getElementById('fx-calc-eq')?.classList.toggle('is-eq', activeEv.isExpr && activeEv.valid);
    if (meta) {
      meta.classList.remove('calc-err');
      const sym = getCurrSym(fc.currency);
      if (activeEv.error && !activeEv.hasTrailingOp) { meta.classList.add('calc-err'); meta.textContent = `⚠️ ${activeEv.error}`; }
      else if (iVal > 0 && fVal > 0) { const ag = Math.round(iVal * 100); meta.textContent = `${sym}${fVal.toLocaleString('he-IL', { maximumFractionDigits: 2 })} = ${formatILS(ag)} • ${formatILS(Math.round(ag / 2))} לאדם (${rInfo.label})`; }
      else meta.textContent = `1 ${sym} = ₪${formatRateDisplay(rate)} • ₪100 = ${sym}${formatCalcNum(100 / rate)} (${rInfo.label})`;
    }
  },

  buildTripChecklistSheet() {
    const d = this.tripChecklistDraft, trip = this.tripsMap[d?.tripId] || this.selectedTrip; if (!d || !trip) return '';
    const existingSet = new Set(this.tasksList.filter(t => t.category === 'trip' && (!t.tripId || t.tripId === trip.id)).map(t => t.title.trim().toLowerCase()));
    const pack = TRIP_CHECKLIST_TEMPLATES.find(p => p.id === d.packId) || TRIP_CHECKLIST_TEMPLATES[0];
    const totalSelected = d.selectedKeys.size, packSelectable = pack.items.filter(it => !existingSet.has(it.title.trim().toLowerCase()));
    const packSelectedCount = packSelectable.filter(it => d.selectedKeys.has(it.key)).length;
    return `
      <div class="sheet-head"><strong style="font-size:16px">📋 צ׳ק-ליסט טיסה — ${esc(trip.name)}</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div>
      <div class="chip-strip no-scroll">${TRIP_CHECKLIST_TEMPLATES.map(pk => { const pkSel = pk.items.filter(it => d.selectedKeys.has(it.key)).length; return `<button type="button" data-act="cl-pack" data-val="${pk.id}" class="chip ${pk.id === pack.id ? 'active-indigo' : ''}">${pk.label}${pkSel ? ` (${pkSel})` : ''}</button>`; }).join('')}</div>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11px;color:var(--text-2)"><span>${esc(pack.desc)}</span><div style="display:flex;gap:5px;flex-shrink:0"><button type="button" data-act="cl-select-pack" class="mini-act indigo">✓ בחר הכל (${packSelectable.length})</button>${packSelectedCount ? `<button type="button" data-act="cl-clear-pack" class="mini-act">נקה</button>` : ''}</div></div>
      <form id="trip-checklist-form" class="stack-sm">
        <div class="stack-sm cl-scroll-list">
          ${pack.items.map(it => {
            const exists = existingSet.has(it.title.trim().toLowerCase()), checked = !exists && d.selectedKeys.has(it.key), due = calcTripChecklistDueDate(trip, it.offsetDays);
            return `<label class="cl-row ${exists ? 'is-exists' : (checked ? 'is-checked' : '')}"><input type="checkbox" data-cl-key="${esc(it.key)}" ${checked ? 'checked' : ''} ${exists ? 'disabled' : ''} /><div style="flex:1;min-width:0"><div style="font-size:13px;font-weight:800;line-height:1.3">${it.priority === 'urgent' ? '🔥 ' : it.priority === 'high' ? '⚡ ' : ''}${esc(it.title)}</div><div style="margin-top:3px;font-size:11px;color:var(--text-2)">${exists ? `<span class="badge badge-emerald">✓ כבר ברשימה</span>` : (due ? `<span class="badge">📅 ${esc(formatShortHebDate(due))}</span>` : 'ללא תאריך')}</div></div></label>`;
          }).join('')}
        </div>
        <button type="submit" id="cl-submit-btn" class="btn-primary" style="width:100%;padding:13px;font-size:14px;margin-top:4px;${totalSelected === 0 ? 'opacity:.55' : ''}">${totalSelected > 0 ? `🧳 הוסף ${totalSelected} משימות ל-${esc(trip.name)}` : 'בחר לפחות משימה אחת להוספה'}</button>
      </form>
    `;
  },

  buildTripFinishSheet() {
    const tf = this.tripFinishDraft, trip = this.tripsMap[tf?.tripId] || this.selectedTrip; if (!tf || !trip) return '';
    const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
    const openTripTasks = this.tasksList.filter(t => t.category === 'trip' && !t.done && (!t.tripId || t.tripId === trip.id));
    const hasPoolRem = trip.cashMode === 'shared_pool' && sum.pool.remainingCents > 0;
    const proj = computeTripFinishProjection(trip, sum, tf.poolAction, this.fxCache), halfRefundStr = formatILS(proj.halfRefund);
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
        ${hasPoolRem ? `<div class="finish-step"><div class="finish-step-head"><span>1️⃣ סגירת עודף קופת מזומן</span><span class="badge badge-today mono">${formatForeign(proj.remCents, trip.currency)}</span></div><select id="tf-pool-action" class="field field-sm"><option value="joint" ${tf.poolAction === 'joint' ? 'selected' : ''}>🤝 חילקנו פיזית חצי-חצי</option><option value="ronen" ${tf.poolAction === 'ronen' ? 'selected' : ''}>👨🏻‍💻 רונן שמר הכל (מחזיר ${halfRefundStr})</option><option value="adi" ${tf.poolAction === 'adi' ? 'selected' : ''}>👩🏻 עדי שמרה הכל (מחזירה ${halfRefundStr})</option><option value="skip" ${tf.poolAction === 'skip' ? 'selected' : ''}>⏸️ אל תסגור כרגע</option></select></div>` : ''}
        <div class="finish-step"><div class="finish-step-head"><span>${hasPoolRem ? '2️⃣' : '1️⃣'} מאזן סופי והתחשבנות</span><span id="tf-bal-badge" class="badge mono"></span></div><div id="tf-bal-desc" style="font-size:12px;font-weight:800"></div><label id="tf-settle-wrap" style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;color:var(--text-2);cursor:pointer"><input type="checkbox" id="tf-settle-now" ${tf.settleNow ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--emerald)" /><span id="tf-settle-lbl">רשום העברת סגירה ואפס מאזן</span></label></div>
        <div class="finish-step">
          ${openTripTasks.length ? `<label style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;color:var(--text-2);cursor:pointer"><input type="checkbox" id="tf-close-tasks" ${tf.closeTasks ? 'checked' : ''} style="width:17px;height:17px;accent-color:var(--indigo)" /><span>✅ סמן גם ${openTripTasks.length} משימות טיול כהושלמו</span></label>` : ''}
          <label style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;color:var(--text-2);cursor:pointer"><input type="checkbox" id="tf-archive-trip" ${tf.archiveTrip ? 'checked' : ''} style="width:17px;height:17px;accent-color:var(--indigo)" /><span>📦 העבר את הטיול לארכיון וחזור למסך הבית</span></label>
          <label style="display:flex;align-items:center;gap:8px;font-size:12px;font-weight:700;color:var(--text-2);cursor:pointer"><input type="checkbox" id="tf-send-wa" ${tf.sendWa ? 'checked' : ''} style="width:17px;height:17px;accent-color:var(--emerald)" /><span>📲 פתח גם סיכום מלא ב-WhatsApp</span></label>
        </div>
        <button type="submit" id="tf-submit-btn" class="btn-emerald" style="width:100%;padding:14px;font-size:14px">🏁 סיים וסכם טיול</button>
      </form>
      <div class="grid-2"><button type="button" data-act="tf-copy-summary" class="btn-soft">📋 העתק סיכום</button><button type="button" data-act="tf-wa-summary" class="btn-soft" style="color:var(--emerald)">📲 שלח לוואטסאפ</button></div>
    `;
  },

  syncTripFinishUI() {
    const tf = this.tripFinishDraft, trip = this.tripsMap[tf?.tripId] || this.selectedTrip; if (!tf || !trip) return;
    const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
    const proj = computeTripFinishProjection(trip, sum, tf.poolAction, this.fxCache);
    const balCopy = this.getPersonalBalanceCopy({ balanceAgorot: proj.projectedBalance, openPersonal: sum.expenseOnly }, true);
    const badge = document.getElementById('tf-bal-badge'), desc = document.getElementById('tf-bal-desc'), sWrap = document.getElementById('tf-settle-wrap'), sLbl = document.getElementById('tf-settle-lbl'), sChk = document.getElementById('tf-settle-now'), subBtn = document.getElementById('tf-submit-btn');
    if (badge) { badge.className = `badge mono ${proj.projectedBalance === 0 ? 'badge-emerald' : proj.projectedBalance > 0 ? 'badge-indigo' : 'badge-pink'}`; badge.textContent = proj.projectedBalance === 0 ? '₪0 מאוזנים' : formatILS(Math.abs(proj.projectedBalance)); }
    if (desc) desc.textContent = proj.projectedBalance === 0 ? '✨ חשבון הטיול מאוזן לגמרי!' : `${balCopy.headline}: ${formatILS(Math.abs(proj.projectedBalance))}`;
    if (sWrap) sWrap.classList.toggle('hidden', proj.projectedBalance === 0);
    if (sLbl && proj.projectedBalance !== 0) sLbl.textContent = `🤝 רשום העברה של ${formatILS(Math.abs(proj.projectedBalance))} (${proj.projectedBalance > 0 ? 'עדי לרונן' : 'רונן לעדי'}) ואפס מאזן`;
    if (sChk && proj.projectedBalance === 0) { sChk.checked = false; tf.settleNow = false; }
    if (subBtn) {
      const actions = [];
      if (proj.remCents > 0 && tf.poolAction !== 'skip') actions.push('סגירת קופה');
      if (proj.projectedBalance !== 0 && tf.settleNow) actions.push('איפוס מאזן');
      if (tf.archiveTrip && trip.status !== 'archived') actions.push('ארכיון');
      subBtn.textContent = actions.length ? `🏁 בצע סיום טיול (${actions.join(' + ')})` : '✅ סגור חלון סיכום';
    }
  },

  buildGeminiAISheet() {
    const prov = this.aiProvider || 'groq', cfg = AI_PROVIDERS[prov] || AI_PROVIDERS.groq, curKey = this.aiKeys[prov] || '', hasKey = Boolean(curKey), hasAny = this.hasAnyAIKey;
    const smartOn = this.settings.aiSmartDecide !== false, autoOn = this.settings.aiAutoRefine !== false, curModel = this.settings.aiModel || 'auto';
    const modelOpts = [{ id: 'auto', label: `✨ אוטומטי — המודל המהיר המומלץ ב-${cfg.name}` }];
    for (const m of (this.geminiModels || [])) if (!modelOpts.some(x => x.id === m.id)) modelOpts.push(m);
    if (curModel !== 'auto' && !modelOpts.some(x => x.id === curModel)) modelOpts.push({ id: curModel, label: `${curModel} (נבחר)` });
    return `
      <div class="sheet-head"><strong style="font-size:16px">✨ מוח AI זריז (חינמי מדפדפן)</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div>
      <div class="ai-hero"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><strong style="font-size:15px">ניתוח חכם לפני שמירה (~0.4 שנ׳)</strong><span class="trip-fx-pill">${hasAny ? `✅ ${cfg.name} פעיל` : '⏳ לא מוגדר'}</span></div><div style="font-size:12px;opacity:.92;line-height:1.45">מבין עברית מדוברת, כינויי חיבה, ריבוי הוצאות, מעקב למשותף ואירועי לוח שנה — עם גיבוי 0ms באופליין.</div></div>
      <div class="grid-3">${['groq', 'gemini', 'openrouter'].map(pid => `<button type="button" data-act="select-ai-provider" data-val="${pid}" class="split-card ${prov === pid ? 'active' : ''}" style="padding:9px 5px"><span class="sc-title">${this.aiKeys[pid] ? '✅ ' : ''}${AI_PROVIDERS[pid].name}</span><span class="sc-sub" style="font-size:10px">${pid === 'groq' ? '⚡ הכי מהיר' : pid === 'gemini' ? '✨ עברית חזקה' : '🌐 גיבוי חינם'}</span></button>`).join('')}</div>
      <div style="padding:12px;border-radius:14px;background:var(--bg-elev);border:1px solid var(--border);display:flex;flex-direction:column;gap:9px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><span class="lbl" style="margin:0">🔑 מפתח ${cfg.name} API</span><a href="${cfg.url}" target="_blank" rel="noopener noreferrer" style="font-size:11px;font-weight:800;color:var(--indigo);text-decoration:none">${cfg.urlLabel}</a></div>
        <input type="password" id="gemini-key-in" value="${esc(curKey)}" placeholder="${esc(cfg.placeholder)}" class="field field-sm mono" dir="ltr" autocomplete="off" />
        <div class="grid-2"><button type="button" id="save-gemini-key-btn" data-act="save-gemini-key" class="btn-emerald">💾 שמור ובדוק חיבור</button>${hasKey ? `<button type="button" data-act="clear-gemini-key" class="btn-soft" style="color:var(--rose)">🗑️ נתק ${cfg.name}</button>` : `<a href="${cfg.url}" target="_blank" rel="noopener noreferrer" class="btn-soft" style="text-decoration:none">🌐 פתח ${cfg.name}</a>`}</div>
      </div>
      ${this.aiTestDiag ? `<div style="padding:11px 12px;border-radius:14px;background:var(--rose-soft);border:1px solid rgba(225,29,72,0.34);display:flex;flex-direction:column;gap:6px;font-size:12px"><div style="display:flex;justify-content:space-between;align-items:center;gap:6px"><strong style="color:var(--rose)">⚠️ ${esc(this.aiTestDiag.error)}</strong><button type="button" data-act="copy-ai-diag" class="mini-act">📋 העתק</button></div>${this.aiTestDiag.detail ? `<div class="code-box" style="font-size:10px;max-height:92px;overflow-y:auto">${esc(this.aiTestDiag.detail)}</div>` : ''}</div>` : ''}
      <div class="stack-sm">
        <div><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px"><span class="lbl" style="margin:0">מודל מועדף ב-${cfg.name}</span>${hasKey ? `<button type="button" data-act="refresh-ai-models" style="font-size:11px;font-weight:800;color:var(--indigo)">🔄 רענן מודלים</button>` : ''}</div><select id="ai-model-select" class="field field-sm">${modelOpts.map(m => `<option value="${esc(m.id)}" ${curModel === m.id ? 'selected' : ''}>${esc(m.label)}</option>`).join('')}</select></div>
        <button type="button" data-act="toggle-ai-smart-decide" class="switch-row"><div style="text-align:right"><div style="font-size:12px;font-weight:800">🧠 ניתוח AI זריז לפני שמירה (קול ואריחים)</div></div><span class="toggle-pill ${smartOn ? 'on' : ''}"></span></button>
        <button type="button" data-act="toggle-ai-auto-refine" class="switch-row"><div style="text-align:right"><div style="font-size:12px;font-weight:800">⚡ טיוב משימות שקט ברקע</div></div><span class="toggle-pill ${autoOn ? 'on' : ''}"></span></button>
      </div>
      <div class="grid-2"><button type="button" data-act="run-ai-brief" class="btn-primary" style="background:linear-gradient(135deg,#4f46e5,#7c3aed)">🧠 תדריך שבועי חכם</button><button type="button" data-act="open-sheet" data-sheet="wa-import" class="btn-soft">📥 פירוק וואטסאפ ✨</button></div>
    `;
  },

  buildAIBriefSheet() {
    if (!this.hasAnyAIKey) return `<div class="sheet-head"><strong style="font-size:16px">🧠 ניתוח ותדריך שבועי חכם</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div><div class="empty-box"><div style="font-size:34px">🔑</div><strong>חבר מפתח AI חינמי (Groq / Gemini)</strong><button type="button" data-act="open-sheet" data-sheet="gemini-ai" class="btn-primary" style="margin-top:8px">✨ הגדר מפתח AI עכשיו</button></div>`;
    if (this.aiBriefLoading) return `<div class="sheet-head"><strong style="font-size:16px">🧠 מנתח את המשימות, הלוח וההוצאות...</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div><div class="empty-box" style="padding:38px 16px"><div style="font-size:34px">✨</div><strong>מכין תדריך שבועי חכם...</strong></div>`;
    if (this.aiBriefError) return `<div class="sheet-head"><strong style="font-size:16px">🧠 ניתוח ותדריך שבועי</strong><button type="button" data-act="close-sheet" class="close-btn">✕</button></div><div class="impact-box" style="background:var(--rose-soft);color:var(--rose)">⚠️ ${esc(this.aiBriefError)}</div><div class="grid-2"><button type="button" data-act="open-sheet" data-sheet="gemini-ai" class="btn-soft">⚙️ בדוק מפתח</button><button type="button" data-act="run-ai-brief" class="btn-primary">🔄 נסה שוב</button></div>`;
    const b = this.aiBrief; if (!b) return '';
    return `
      <div class="sheet-head"><strong style="font-size:16px">🧠 תדריך וניתוח חכם</strong><div style="display:flex;gap:6px;align-items:center"><button type="button" data-act="run-ai-brief" class="mini-act indigo">🔄 רענן</button><button type="button" data-act="close-sheet" class="close-btn">✕</button></div></div>
      <div class="ai-hero"><div style="display:flex;justify-content:space-between;font-size:11px;opacity:.88"><span>✨ ${esc(b.modelUsed || 'AI')}</span><span class="mono">עודכן ב-${esc(b.generatedAt || '')}</span></div><div style="font-size:16px;font-weight:900;line-height:1.35">${esc(b.headline)}</div></div>
      ${b.topPriorities.length ? `<div class="ai-sec"><strong>🎯 מה הכי חשוב השבוע</strong>${b.topPriorities.map(p => `<div class="ai-prio-row"><div style="font-weight:800">${p.urgency === 'high' ? '🔥 ' : '⚡ '}${esc(p.title)}</div><div style="font-size:12px;color:var(--text-2)">${esc(p.why)}</div></div>`).join('')}</div>` : ''}
      ${b.bottlenecks.length ? `<div class="ai-sec"><strong>⚠️ נקודות לתשומת לב</strong><ul style="margin:0;padding-right:18px;display:flex;flex-direction:column;gap:4px">${b.bottlenecks.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
      ${b.financeInsight ? `<div class="ai-sec"><strong>💸 תובנת הוצאות ומאזן</strong><div>${esc(b.financeInsight)}</div></div>` : ''}
      ${b.coupleTip ? `<div class="ai-sec" style="background:var(--emerald-soft);border-color:rgba(5,150,105,0.32)"><strong>💡 המלצה לשבוע הקרוב</strong><div>${esc(b.coupleTip)}</div></div>` : ''}
      <div class="grid-2"><button type="button" data-act="wa-share-brief" class="btn-emerald">📲 שלח תדריך לוואטסאפ</button><button type="button" data-act="open-sheet" data-sheet="gemini-ai" class="btn-soft">⚙️ הגדרות AI</button></div>
    `;
  }
};
