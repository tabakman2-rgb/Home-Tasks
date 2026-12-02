// Pulse Duo v6.2 — Main Views & Renderers (Always-Open Compact Schedule, Connected Grid Lines, Vivid Scenes)
import {
  CAL_ANCHORS, CAL_CATEGORIES, CAL_END_MIN, CAL_START_MIN, CATEGORIES, HEB_DOW_FULL,
  HEB_DOW_SHORT, HEB_MONTHS, PRIORITIES, SHOPPING_AISLES, SHOPPING_ICON_OPTIONS,
  SHOPPING_STAPLES, TRIP_CATEGORIES, USERS, addDaysISO, classifyShoppingAisle,
  esc, formatForeign, formatILS, formatRateDisplay, formatShortHebDate, getCurrSym,
  guessShoppingIcon, parseLocalDate, rankSmartRegulars, safeUrl, stripLeadingShoppingQty,
  timeToMin, todayISO
} from './constants.js';
import {
  CalendarEngine
} from './calendar.js';
import {
  AlertEngine, FinanceEngine, FxEngine, TravelFinanceEngine
} from './engines.js';
import {
  AI_PROVIDERS
} from './nlp-ai.js';

export const viewsMethods = {
  // =======================================================================
  // רינדור הממשק (כותרת, ניווט, Peek פעיל, בית, קניות, חו״ל, משימות, ארנק, לוח)
  // =======================================================================
  renderAll() {
    this.renderHeader();
    this.renderMain();
    this.renderNav();
    this.renderSheet();
  },

  renderMainPreservingFocus() {
    const active = document.activeElement;
    const activeId = active?.id || '';
    const inMain = active && document.getElementById('main-root')?.contains(active) && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA');
    const val = inMain ? active.value : null;
    const pos = inMain ? active.selectionStart : null;
    this.renderMain();
    if (inMain && activeId) {
      const el = document.getElementById(activeId);
      if (el) {
        el.value = val; el.focus();
        if (pos !== null && el.setSelectionRange) try { el.setSelectionRange(pos, pos); } catch {}
      }
    }
  },

  renderHeader() {
    const inShopMode = this.tab === 'shopping' && this.shopMode;
    document.body.classList.toggle('is-shop-mode', inShopMode);
    if (inShopMode) { document.getElementById('header-root').innerHTML = ''; return; }
    const cl = this.cloudStatus === 'online' ? 'ענן חי' : this.cloudStatus === 'connecting' ? 'מתחבר...' : this.cloudStatus === 'auth_error' ? '🔒 הרשאת ענן' : this.cloudStatus === 'error' ? 'אופליין' : 'חבר ענן';
    const isCompact = (this.cloudStatus === 'online' || this.cloudStatus === 'connecting');
    const uObj = USERS[this.user] || USERS.ronen;
    const deskNewAct = this.tab === 'calendar' ? 'open-cal-event' : 'open-quick';
    document.getElementById('header-root').innerHTML = `
      <header class="top-header">
        ${this.setupMode ? `
          <div class="setup-banner">
            <div>
              <strong>📱 מצב התקנה ל${uObj.name} (${uObj.avatar})</strong><br />
              לחץ בדפדפן על <strong>שתף (⬆️) ← הוסף למסך הבית</strong> כדי שהאייקון יישמר עם הענן והמשתמש לתמיד.
            </div>
            <button type="button" data-act="dismiss-setup" style="background:rgba(255,255,255,0.22);color:#fff;padding:5px 9px;border-radius:8px;font-weight:800;font-size:11px;flex-shrink:0">הבנתי</button>
          </div>
        ` : ''}
        <div class="container header-inner">
          <div class="brand">
            <button type="button" data-act="tab" data-tab="${this.activeTrip ? 'travel' : 'hub'}" class="brand-icon" title="${this.activeTrip ? 'מסך הטיול' : 'מסך הבית'}">${this.activeTrip ? '✈️' : '⚡'}</button>
            <div class="brand-title truncate">
              <button type="button" data-act="tab" data-tab="hub" style="font-weight:900">רונן & עדי</button>
              <button type="button" id="hdr-cloud-btn" data-act="open-sheet" data-sheet="cloud" class="cloud-dot-btn ${isCompact ? 'is-compact' : ''}" title="סטטוס ענן: ${cl}">
                <span id="hdr-cloud-dot" class="dot dot-${this.cloudStatus}"></span>
                <span id="hdr-cloud-txt">${cl}</span>
              </button>
            </div>
          </div>

          <nav class="desk-tabs">
            <button type="button" data-act="tab" data-tab="hub" class="${this.tab === 'hub' ? 'active' : ''}">🏠 בית</button>
            <button type="button" data-act="tab" data-tab="home" class="${this.tab === 'home' ? 'active' : ''}">⚡ משימות</button>
            <button type="button" data-act="tab" data-tab="shopping" class="${this.tab === 'shopping' ? 'active' : ''}">🛒 קניות</button>
            <button type="button" data-act="tab" data-tab="wallet" class="${this.tab === 'wallet' ? 'active' : ''}">💸 התחשבנות</button>
            <button type="button" data-act="tab" data-tab="calendar" class="${this.tab === 'calendar' ? 'active' : ''}">🗓️ לוח</button>
            ${this.activeTrip || this.tab === 'travel' ? `<button type="button" data-act="tab" data-tab="travel" class="${this.tab === 'travel' ? 'active' : ''}">✈️ ${esc(this.selectedTrip ? this.selectedTrip.name.slice(0, 12) : 'חו״ל')}</button>` : ''}
          </nav>

          <div class="header-actions">
            <button type="button" data-act="toggle-user" class="user-pill user-${this.user}" title="החלף משתמש">
              <span>${uObj.avatar}</span><span>${uObj.name}</span>
            </button>
            <button type="button" data-act="tab" data-tab="calendar" class="icon-btn ${this.tab === 'calendar' ? 'is-active' : ''}" title="לוח שנה משותף">🗓️</button>
            <button type="button" data-act="open-sheet" data-sheet="tools" class="icon-btn" title="כלים, עיצוב והגדרות">⚙️</button>
            <button type="button" data-act="${deskNewAct}" data-mode="${this.tab === 'wallet' ? 'expense' : 'task'}" class="desk-new-btn">+ חדש</button>
          </div>
        </div>
      </header>
    `;
  },

  renderNav() {
    if (this.tab === 'shopping' && this.shopMode) { document.getElementById('nav-root').innerHTML = ''; return; }
    const fabAct = this.tab === 'shopping' ? 'focus-shop-add'
      : this.tab === 'calendar' ? 'open-cal-event'
      : this.tab === 'travel'
        ? (this.travelView === 'tasks' ? 'open-trip-task' : this.travelView === 'pool' && this.selectedTrip?.cashMode === 'shared_pool' ? 'open-trip-expense-pool' : 'open-trip-expense')
        : 'open-quick';
    const fabMode = this.tab === 'wallet' ? 'expense' : 'task';
    const hasActiveTrip = Boolean(this.activeTrip);
    document.getElementById('nav-root').innerHTML = `
      <div class="bottom-nav">
        <div class="bottom-nav-inner">
          ${hasActiveTrip ? `
            <button type="button" data-act="tab" data-tab="travel" class="nav-btn ${this.tab === 'travel' ? 'active' : ''}">
              <span class="ico">✈️</span><span class="truncate" style="max-width:66px">${esc(this.activeTrip.name.slice(0, 9))}</span>
            </button>
            <button type="button" data-act="tab" data-tab="hub" class="nav-btn ${this.tab === 'hub' ? 'active' : ''}">
              <span class="ico">🏠</span><span>בית</span>
            </button>
            <button type="button" data-act="${fabAct}" data-mode="${fabMode}" class="fab-btn" aria-label="הוספה מהירה">+</button>
            <button type="button" data-act="tab" data-tab="home" class="nav-btn ${this.tab === 'home' ? 'active' : ''}">
              <span class="ico">⚡</span><span>משימות</span>
            </button>
            <button type="button" data-act="tab" data-tab="wallet" class="nav-btn ${this.tab === 'wallet' ? 'active' : ''}">
              <span class="ico">💸</span><span>בית</span>
            </button>
          ` : `
            <button type="button" data-act="tab" data-tab="hub" class="nav-btn ${this.tab === 'hub' ? 'active' : ''}">
              <span class="ico">🏠</span><span>בית</span>
            </button>
            <button type="button" data-act="tab" data-tab="home" class="nav-btn ${this.tab === 'home' ? 'active' : ''}">
              <span class="ico">⚡</span><span>משימות</span>
            </button>
            <button type="button" data-act="${fabAct}" data-mode="${fabMode}" class="fab-btn" aria-label="הוספה מהירה">+</button>
            <button type="button" data-act="tab" data-tab="shopping" class="nav-btn ${this.tab === 'shopping' ? 'active' : ''}">
              <span class="ico">🛒</span><span>קניות</span>
            </button>
            <button type="button" data-act="tab" data-tab="wallet" class="nav-btn ${this.tab === 'wallet' ? 'active' : ''}">
              <span class="ico">💸</span><span>התחשבנות</span>
            </button>
          `}
        </div>
      </div>
    `;
  },

  renderMain() {
    const m = document.getElementById('main-root');
    if (this.tab === 'hub') m.innerHTML = this.buildHubView();
    else if (this.tab === 'home') m.innerHTML = this.buildHomeView();
    else if (this.tab === 'shopping') m.innerHTML = this.buildShoppingView();
    else if (this.tab === 'calendar') m.innerHTML = this.buildCalendarView();
    else if (this.tab === 'travel') m.innerHTML = this.buildTravelView();
    else m.innerHTML = this.buildWalletView();
  },

  getPersonalBalanceCopy(fin, isTrip = false) {
    if (!fin || fin.balanceAgorot === 0) {
      return {
        label: isTrip ? 'מאזן הטיול' : 'התחשבנות בית',
        kpi: 'מאוזנים ✨', shortText: 'מאוזנים ✨',
        headline: isTrip ? 'חשבון הטיול מאוזן לגמרי ✨' : 'החשבון מאוזן לגמרי ✨',
        sub: isTrip ? 'אין חובות פתוחים בטיול' : 'אין חובות פתוחים ביניכם'
      };
    }
    const absStr = formatILS(Math.abs(fin.balanceAgorot));
    const cnt = (fin.openPersonal || []).length;
    const openTxt = cnt === 1 ? 'הוצאה פתוחה אחת' : `${cnt} הוצאות פתוחות`;
    const adiOwesRonen = fin.balanceAgorot > 0;
    let label = '', headline = '';
    if (this.user === 'ronen') {
      label = adiOwesRonen ? 'עדי מחזירה לך' : 'אתה מחזיר לעדי';
      headline = adiOwesRonen ? '👩🏻‍🦰 עדי צריכה להחזיר לך' : '👨🏻‍💻 אתה צריך להחזיר לעדי';
    } else {
      label = adiOwesRonen ? 'את מחזירה לרונן' : 'רונן מחזיר לך';
      headline = adiOwesRonen ? '👩🏻‍🦰 את צריכה להחזיר לרונן' : '👨🏻‍💻 רונן צריך להחזיר לך';
    }
    return { label, kpi: absStr, shortText: `${label} ${absStr}`, headline, sub: openTxt };
  },

  formatToJointBadgeText(fin) {
    if (!fin || !fin.owedToJointTotalAgorot) return '';
    const parts = [];
    if (fin.owedToJointAdiAgorot > 0) parts.push(`עדי ${formatILS(fin.owedToJointAdiAgorot)}`);
    if (fin.owedToJointRonenAgorot > 0) parts.push(`רונן ${formatILS(fin.owedToJointRonenAgorot)}`);
    return `🏦 למשותף: ${parts.join(' • ')}`;
  },

  refreshPeekIfOpen() {
    if (!this.peekActive || !this.peekKey) return;
    const card = document.querySelector('#peek-root .peek-card');
    const prevScroll = card ? card.scrollTop : 0;
    this.openPeek(this.peekKey, { silentVibrate: true, restoreScroll: prevScroll });
  },

  openPeek(key, opts = {}) {
    const root = document.getElementById('peek-root');
    if (!root) return;
    let title = '', sub = '', rows = [], fullLabel = 'פתח מלא ←';

    if (key === 'tasks') {
      const open = this.tasksList.filter(t => !t.done).sort((a, b) => ((a.dueDate || '9999-99-99') + (a.dueTime || '23:59')).localeCompare((b.dueDate || '9999-99-99') + (b.dueTime || '23:59')));
      title = `⚡ משימות הבית (${open.length} פתוחות)`;
      sub = 'סמן ✓ או מחק 🗑️ ישירות כאן • גע ברקע לסגירה';
      fullLabel = 'ללוח המשימות ←';
      rows = open.slice(0, 8).map(t => {
        const own = USERS[t.assignee] || USERS.both;
        const dt = t.dueDate ? `${formatShortHebDate(t.dueDate)}${t.dueTime ? ' ' + t.dueTime : ''}` : '';
        return `<div class="peek-item">
          <div style="min-width:0;flex:1">
            <div class="truncate" style="font-weight:700">${t.priority === 'urgent' ? '🔥 ' : ''}${esc(t.title)}</div>
            <div style="font-size:10px;color:var(--text-2);margin-top:1px">${dt ? esc(dt) + ' • ' : ''}${own.avatar} ${own.name}</div>
          </div>
          <div class="peek-act-wrap">
            <button type="button" data-act="peek-check-task" data-id="${t.id}" class="peek-act-btn is-check" title="סמן בוצע">✓</button>
            <button type="button" data-act="peek-del-task" data-id="${t.id}" class="peek-act-btn is-del" title="מחק">🗑️</button>
          </div>
        </div>`;
      });
      if (open.length > 8) rows.push(`<div style="text-align:center;font-size:11px;font-weight:800;color:var(--text-2)">ועוד ${open.length - 8} משימות...</div>`);
      if (!rows.length) rows.push('<div style="text-align:center;font-size:13px;color:var(--text-2);padding:10px">הלוח נקי לגמרי ✨</div>');
    } else if (key === 'shopping') {
      const toBuy = this.shoppingList.filter(s => !s.checked);
      const inCart = this.shoppingList.filter(s => s.checked);
      title = `🛒 רשימת קניות (${toBuy.length} לקנות)`;
      sub = inCart.length ? `${inCart.length} כבר בעגלה • סמן ✓ או מחק 🗑️` : 'סמן ✓ או מחק 🗑️ • גע ברקע לסגירה';
      fullLabel = 'לרשימת הקניות ←';
      rows = toBuy.slice(0, 10).map(s => `<div class="peek-item">
        <span class="truncate" style="font-weight:700;flex:1">${esc(s.icon)} ${esc(s.title)}</span>
        <div class="peek-act-wrap">
          <button type="button" data-act="peek-check-shop" data-id="${s.id}" class="peek-act-btn is-check" title="העבר לעגלה">✓</button>
          <button type="button" data-act="peek-del-shop" data-id="${s.id}" class="peek-act-btn is-del" title="הסר">🗑️</button>
        </div>
      </div>`);
      if (toBuy.length > 10) rows.push(`<div style="text-align:center;font-size:11px;font-weight:800;color:var(--text-2)">ועוד ${toBuy.length - 10} פריטים...</div>`);
      if (!rows.length) rows.push('<div style="text-align:center;font-size:13px;color:var(--text-2);padding:10px">אין פריטים לקנות כרגע ✨</div>');
    } else if (key === 'wallet') {
      const fin = FinanceEngine.computeSummary(this.expensesList);
      const bal = this.getPersonalBalanceCopy(fin);
      title = `💸 ${bal.label}: ${bal.kpi}`;
      sub = 'הוצאות פתוחות אחרונות • מחק 🗑️ או גע לעריכה';
      fullLabel = 'לארנק ההתחשבנות ←';
      rows = fin.openPersonal.slice(0, 7).map(e => {
        const payer = USERS[e.paidBy] || USERS.ronen;
        return `<div class="peek-item">
          <div style="min-width:0;flex:1;cursor:pointer" data-act="peek-edit-expense" data-id="${e.id}">
            <div class="truncate" style="font-weight:700">${payer.avatar} ${esc(e.title)}</div>
            <div class="mono" style="font-size:11px;color:var(--text-2)">${formatILS(e.amountAgorot)} • ${esc(formatShortHebDate(e.date))}</div>
          </div>
          <button type="button" data-act="peek-del-expense" data-id="${e.id}" class="peek-act-btn is-del" title="מחק">🗑️</button>
        </div>`;
      });
      if (!rows.length) rows.push('<div style="text-align:center;font-size:13px;color:var(--text-2);padding:10px">אין חובות פתוחים ביניכם ✨</div>');
    } else if (key === 'radar') {
      const radar = AlertEngine.getUrgentDeadlineTasks(this.tasksList);
      title = `🔔 דדליינים קרובים (${radar.length})`;
      sub = '3 הימים הקרובים ובאיחור • סמן ✓ או מחק 🗑️';
      fullLabel = 'לכל הדדליינים ←';
      rows = radar.slice(0, 7).map(t => `<div class="peek-item">
        <div style="min-width:0;flex:1">
          <div class="truncate" style="font-weight:700">${esc(t.title)}</div>
          <span class="badge badge-today" style="margin-top:2px">${esc(formatShortHebDate(t.dueDate))}${t.dueTime ? ' ' + esc(t.dueTime) : ''}</span>
        </div>
        <div class="peek-act-wrap">
          <button type="button" data-act="peek-check-task" data-id="${t.id}" class="peek-act-btn is-check" title="סמן בוצע">✓</button>
          <button type="button" data-act="peek-del-task" data-id="${t.id}" class="peek-act-btn is-del" title="מחק">🗑️</button>
        </div>
      </div>`);
      if (!rows.length) rows.push('<div style="text-align:center;font-size:13px;color:var(--text-2);padding:10px">שקט בגזרה ✨</div>');
    } else if (key === 'calendar') {
      const t0 = todayISO(0), t14 = addDaysISO(t0, 14);
      const upEvents = this.eventsList.filter(ev => (ev.endDate || ev.date) >= t0 && ev.date <= t14);
      const upTrips = this.tripsList.filter(tr => tr.status !== 'archived' && tr.startDate && (tr.endDate || tr.startDate) >= t0 && tr.startDate <= t14);
      title = `🗓️ 14 הימים הקרובים (${upEvents.length + upTrips.length})`;
      sub = 'אירועים וטיולים • מחק 🗑️ או גע לפתיחת היום';
      fullLabel = 'ללוח השנה המלא ←';
      for (const tr of upTrips) {
        rows.push(`<div class="peek-item" style="border-right:3px solid var(--teal)">
          <div style="min-width:0;flex:1">
            <div class="truncate" style="font-weight:800">✈️ ${esc(tr.name)}</div>
            <div style="font-size:11px;color:var(--text-2)">${esc(formatShortHebDate(tr.startDate))}${tr.endDate && tr.endDate !== tr.startDate ? ' – ' + esc(formatShortHebDate(tr.endDate)) : ''}</div>
          </div>
          <span class="badge badge-emerald">טיול</span>
        </div>`);
      }
      for (const ev of upEvents.slice(0, 9)) {
        const cat = CAL_CATEGORIES[ev.category] || CAL_CATEGORIES.other;
        const whoDot = ev.who === 'ronen' ? '🔵' : ev.who === 'adi' ? '🩷' : '🟣';
        const tmTxt = ev.allDay ? 'כל היום' : `${ev.startTime}${ev.endTime ? '–' + ev.endTime : ''}`;
        rows.push(`<div class="peek-item">
          <div style="min-width:0;flex:1;cursor:pointer" data-act="peek-open-cal-day" data-date="${esc(ev.date)}">
            <div class="truncate" style="font-weight:700">${whoDot} ${cat.icon} ${esc(ev.title)}</div>
            <div style="font-size:11px;color:var(--text-2)">${esc(formatShortHebDate(ev.date))} • ${esc(tmTxt)}</div>
          </div>
          <button type="button" data-act="peek-del-event" data-id="${ev.id}" class="peek-act-btn is-del" title="מחק אירוע">🗑️</button>
        </div>`);
      }
      if (!rows.length) rows.push('<div style="text-align:center;font-size:13px;color:var(--text-2);padding:10px">14 הימים הקרובים פנויים לתיאום ✨</div>');
    } else if (key === 'travel' || key === 'travel-expenses') {
      const trip = this.selectedTrip || this.activeTrip; if (!trip) return;
      const tSum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
      title = `✈️ הוצאות ${trip.name} • ${formatILS(tSum.totalCostAgorot)}`;
      sub = `${tSum.dailyAvgAgorot > 0 ? `ממוצע ${formatILS(tSum.dailyAvgAgorot)} ליום • ` : ''}מחק 🗑️ או גע ברקע`;
      fullLabel = 'להוצאות הטיול ←';
      rows = tSum.expenseOnly.slice(0, 7).map(e => {
        const cat = TRIP_CATEGORIES[e.category] || TRIP_CATEGORIES.other;
        const orig = e.currency !== 'ILS' ? `${formatForeign(e.foreignCents, e.currency)} • ` : '';
        return `<div class="peek-item">
          <div style="min-width:0;flex:1">
            <div class="truncate" style="font-weight:700">${cat.icon} ${esc(e.title)}</div>
            <div class="mono" style="font-size:11px;color:var(--text-2)">${orig}${formatILS(e.amountAgorot)}</div>
          </div>
          <button type="button" data-act="peek-del-trip-exp" data-id="${e.id}" class="peek-act-btn is-del" title="מחק">🗑️</button>
        </div>`;
      });
      if (!rows.length) rows.push('<div style="text-align:center;font-size:13px;color:var(--text-2);padding:10px">עדיין אין הוצאות בטיול ✈️</div>');
    } else if (key === 'travel-balance') {
      const trip = this.selectedTrip || this.activeTrip; if (!trip) return;
      const tSum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
      const bal = this.getPersonalBalanceCopy({ balanceAgorot: tSum.balanceAgorot, openPersonal: tSum.expenseOnly });
      title = `💸 ${bal.label}: ${bal.kpi}`;
      sub = 'תנועות אחרונות במאזן הטיול • גע ברקע לסגירה';
      fullLabel = 'לפירוט המאזן ←';
      const impactRows = [...tSum.entries].reverse().filter(e => TravelFinanceEngine.entryDelta(e) !== 0).slice(0, 6);
      rows = impactRows.map(e => {
        const d = TravelFinanceEngine.entryDelta(e);
        const who = d > 0 ? `עדי ← ${formatILS(d)}` : `רונן ← ${formatILS(Math.abs(d))}`;
        return `<div class="peek-item"><span class="truncate" style="font-weight:700;flex:1">${esc(e.title)}</span><span class="badge ${d > 0 ? 'badge-indigo' : 'badge-pink'}" style="flex-shrink:0">${who}</span><button type="button" data-act="peek-del-trip-exp" data-id="${e.id}" class="peek-act-btn is-del" title="מחק">🗑️</button></div>`;
      });
      if (!rows.length) rows.push('<div style="text-align:center;font-size:13px;color:var(--text-2);padding:10px">חשבון הטיול מאוזן לגמרי ✨</div>');
    } else if (key === 'travel-pool') {
      const trip = this.selectedTrip || this.activeTrip; if (!trip) return;
      const tSum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
      fullLabel = 'לפירוט המזומן ←';
      if (trip.cashMode === 'shared_pool') {
        title = `💵 קופת מזומן: ${formatForeign(tSum.pool.remainingCents, trip.currency)}`;
        sub = `מתוך ${formatForeign(tSum.pool.depositedCents, trip.currency)} • שער ₪${formatRateDisplay(tSum.pool.weightedRate)}`;
        const poolRows = [...tSum.entries].reverse().filter(e => e.entryType === 'pool_deposit' || e.entryType === 'pool_refund' || e.paymentMethod === 'shared_pool').slice(0, 6);
        rows = poolRows.map(e => {
          const sign = e.entryType === 'pool_deposit' ? '+' : '-';
          const col = e.entryType === 'pool_deposit' ? 'var(--emerald)' : 'var(--text-1)';
          return `<div class="peek-item"><span class="truncate" style="font-weight:700;flex:1">${e.entryType === 'pool_deposit' ? '📥 ' : e.entryType === 'pool_refund' ? '🏁 ' : '💵 '}${esc(e.title)}</span><span class="mono" style="font-weight:900;color:${col};flex-shrink:0">${sign}${formatForeign(e.foreignCents, e.currency)}</span><button type="button" data-act="peek-del-trip-exp" data-id="${e.id}" class="peek-act-btn is-del" title="מחק">🗑️</button></div>`;
        });
        if (!rows.length) rows.push('<div style="text-align:center;font-size:13px;color:var(--text-2);padding:10px">אין תנועות בקופה עדיין 💵</div>');
      } else {
        title = `👛 מזומן אישי בטיול: ${formatILS(tSum.byMethod.personal_cash || 0)}`;
        sub = 'תנועות מזומן אחרונות • גע ברקע לסגירה';
        rows = tSum.expenseOnly.filter(e => e.paymentMethod === 'personal_cash').slice(0, 6).map(e => `<div class="peek-item"><span class="truncate" style="font-weight:700;flex:1">${(USERS[e.paidBy] || USERS.ronen).avatar} ${esc(e.title)}</span><span class="mono" style="font-weight:900;flex-shrink:0">${formatForeign(e.foreignCents, e.currency)}</span><button type="button" data-act="peek-del-trip-exp" data-id="${e.id}" class="peek-act-btn is-del" title="מחק">🗑️</button></div>`);
        if (!rows.length) rows.push('<div style="text-align:center;font-size:13px;color:var(--text-2);padding:10px">אין הוצאות מזומן אישי עדיין 👛</div>');
      }
    } else if (key === 'travel-tasks') {
      const curTrId = (this.selectedTrip || this.activeTrip)?.id || '';
      const tripTasks = this.tasksList.filter(t => t.category === 'trip' && !t.done && (!t.tripId || !curTrId || t.tripId === curTrId)).sort((a, b) => ((a.dueDate || '9999-99-99') + (a.dueTime || '23:59')).localeCompare((b.dueDate || '9999-99-99') + (b.dueTime || '23:59')));
      title = `🧳 משימות לטיול (${tripTasks.length} פתוחות)`;
      sub = 'סמן ✓ או מחק 🗑️ • גע ברקע לסגירה';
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
    } else return;

    const wasOpen = this.peekActive;
    this.peekActive = true;
    this.peekKey = key;
    if (!wasOpen) this.peekOpenedAt = Date.now();
    if (!opts.silentVibrate && navigator.vibrate) try { navigator.vibrate(14); } catch {}

    root.innerHTML = `
      <div id="peek-backdrop" class="peek-backdrop">
        <div class="peek-card">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px">
            <div style="min-width:0">
              <div style="font-size:15px;font-weight:900">${esc(title)}</div>
              <div style="font-size:11px;color:var(--text-3);margin-top:2px">${esc(sub)}</div>
            </div>
            <button type="button" data-act="close-peek" class="close-btn" style="width:30px;height:30px;font-size:13px;flex-shrink:0" aria-label="סגור">✕</button>
          </div>
          <div class="stack-sm">${rows.join('')}</div>
          <button type="button" data-act="peek-open-full" data-peek="${esc(key)}" class="btn-soft" style="width:100%;padding:10px;font-size:13px;font-weight:800;color:var(--indigo)">${esc(fullLabel)}</button>
        </div>
      </div>
    `;
    if (opts.restoreScroll) {
      const card = root.querySelector('.peek-card');
      if (card) card.scrollTop = opts.restoreScroll;
    }
    this.syncBodyScrollLock();
  },

  closePeek() {
    if (!this.peekActive) return;
    this.peekActive = false;
    this.peekKey = null;
    this.peekOpenedAt = 0;
    const root = document.getElementById('peek-root');
    if (root) root.innerHTML = '';
    this.syncBodyScrollLock();
  },

  buildTileVoiceBanner() {
    const av = this.activeVoice;
    const isTile = Boolean(av && String(av.mode || '').startsWith('tile-'));
    const isAI = !isTile && Boolean(this.aiThinkingText);
    const labels = {
      'tile-task': 'מקשיב למשימה חדשה ⚡',
      'tile-shopping': 'מקשיב לרשימת קניות 🛒',
      'tile-expense': 'מקשיב להוצאה / החזר / למשותף 💸',
      'tile-cal': 'מקשיב לאירוע בלוח השנה 🗓️',
      'tile-trip-expense': 'מקשיב להוצאת טיול ✈️',
      'tile-trip-pool': 'מקשיב להוצאה מהקופה 💵',
      'tile-trip-pcash': 'מקשיב להוצאה במזומן 💵',
      'tile-trip-task': 'מקשיב למשימת טיול 🧳'
    };
    const provName = AI_PROVIDERS[this.aiProvider]?.name || 'AI';
    const lbl = isTile ? (labels[av.mode] || 'מקשיב...') : isAI ? `🧠 ${provName} מנתח ומחליט...` : '';
    const live = isTile ? (av.latestTranscript || 'דבר עכשיו בעברית...') : isAI ? this.aiThinkingText : '';
    return `
      <div id="tile-voice-banner" class="card tile-voice-banner ${isAI ? 'is-ai-thinking' : ''} ${(isTile || isAI) ? '' : 'hidden'}">
        <span class="voice-live-dot"></span>
        <div style="flex:1;min-width:0">
          <div id="tile-voice-label" style="font-size:12px;font-weight:900;color:${isAI ? 'var(--indigo)' : 'var(--rose)'}">${esc(lbl)}</div>
          <div id="tile-voice-text" style="font-size:14px;font-weight:800;margin-top:2px" class="truncate">${esc(live)}</div>
        </div>
        ${isTile ? `<button type="button" data-act="stop-tile-voice" class="btn-primary" style="background:var(--rose);padding:8px 12px;font-size:12px;flex-shrink:0">⏹️ סיים</button>` : `<span style="font-size:18px;flex-shrink:0">✨</span>`}
      </div>
    `;
  },

  // -----------------------------------------------------------------------
  // לוח שנה פתוח תמיד ומצומצם במסך הבית (v6.2 — שבוע חי + קווים מחוברים + סיכום יום)
  // -----------------------------------------------------------------------
  buildHubCalendarTile(avMode) {
    const isDarkSurf = this.calSurfaceClass === 'cal-surface-dark';
    const isL = avMode === 'tile-cal';
    const days = CalendarEngine.getWeekDays(this.calAnchorDate);
    const curWeekSun = CalendarEngine.getWeekStartISO(todayISO(0));
    const viewWeekSun = days[0]?.iso || curWeekSun;
    const isCurWeek = viewWeekSun === curWeekSun;
    const d0 = days[0], d6 = days[6];
    const weekTitle = isCurWeek
      ? `השבוע • ${HEB_MONTHS[d0.month]}`
      : `${d0.dayNum}/${d0.month + 1} – ${d6.dayNum}/${d6.month + 1}`;

    const visibleEvents = this.eventsList;
    const visibleTasks = this.calOpts.showTasks ? this.tasksList.filter(t => !t.done && t.dueDate) : [];
    const trips = this.tripsList.filter(tr => tr.status !== 'archived' && tr.startDate);

    // Ensure selected day falls inside visible week for instant clarity
    const selInWeek = days.some(d => d.iso === this.calSelectedDate);
    const selIso = selInWeek ? this.calSelectedDate : (isCurWeek ? todayISO(0) : viewWeekSun);
    const selDateObj = parseLocalDate(selIso) || new Date();
    const selDow = selDateObj.getDay();
    const selLabel = `יום ${HEB_DOW_FULL[selDow]} ${selDateObj.getDate()}/${selDateObj.getMonth() + 1}${selIso === todayISO(0) ? ' (היום)' : ''}`;

    const rShifts = this.workSchedules.ronen?.enabled ? (this.workSchedules.ronen.days?.[selDow] || []) : [];
    const aShifts = this.workSchedules.adi?.enabled ? (this.workSchedules.adi.days?.[selDow] || []) : [];
    const dayTrips = CalendarEngine.tripsOnDate(trips, selIso);
    const dayEvs = visibleEvents.filter(ev => CalendarEngine.occursOnDate(ev, selIso));
    const dayTasks = visibleTasks.filter(t => t.dueDate === selIso);

    const chips = [];
    for (const tr of dayTrips) {
      chips.push(`<button type="button" data-act="open-trip-view" data-id="${tr.id}" class="hub-cal-chip who-trip truncate">✈️ ${esc(tr.name)}</button>`);
    }
    for (const ev of dayEvs.slice(0, 4)) {
      const tm = ev.allDay ? 'כל היום' : (ev.startTime || '');
      chips.push(`<button type="button" data-act="open-cal-event" data-id="${ev.id}" class="hub-cal-chip who-${ev.who} truncate">${tm ? `<span class="mono" style="opacity:.9">${esc(tm)}</span>` : ''} ${esc(ev.title)}</button>`);
    }
    for (const t of dayTasks.slice(0, 2)) {
      chips.push(`<button type="button" data-act="open-edit-task" data-id="${t.id}" class="hub-cal-chip who-task truncate">📌 ${esc(t.title)}</button>`);
    }

    return `
      <div class="hub-tile span-2 hub-cal-compact ${isDarkSurf ? 'tile-calendar-dark cal-surface-dark' : 'cal-surface-light'}" data-peek="calendar">
        <div class="hub-tile-top">
          <div style="display:flex;align-items:center;gap:7px;min-width:0;cursor:pointer" data-act="tab" data-tab="calendar">
            <div class="hub-ico" style="width:32px;height:32px;font-size:16px">🗓️</div>
            <div style="min-width:0">
              <div class="hub-label truncate" style="font-size:13px">${esc(weekTitle)}</div>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:4px;flex-shrink:0">
            ${!isCurWeek ? `<button type="button" data-act="cal-today" class="hub-cal-mini-btn is-indigo" title="חזור להיום">היום</button>` : ''}
            <button type="button" data-act="cal-nav" data-dir="-1" class="hub-cal-mini-btn" aria-label="שבוע קודם" title="שבוע קודם">›</button>
            <button type="button" data-act="cal-nav" data-dir="1" class="hub-cal-mini-btn" aria-label="שבוע הבא" title="שבוע הבא">‹</button>
            <button type="button" data-act="open-work-schedule" class="hub-cal-mini-btn" title="שעות עבודה ופסי LED">🕒</button>
            <button type="button" data-act="tab" data-tab="calendar" class="hub-cal-mini-btn is-indigo" style="padding:0 8px;font-size:11px">ללוח ←</button>
          </div>
        </div>

        <div id="cal-swipe-area" class="hub-cal-embed">
          ${this.buildCalendarWeekGrid(visibleEvents, trips, visibleTasks, 'all', { compact: true, selectedDateOverride: selIso })}
        </div>

        <div class="hub-cal-daybar">
          <div class="hub-cal-daybar-top">
            <strong style="font-size:11.5px">${esc(selLabel)}</strong>
            <div class="hub-cal-shifts">
              <span>🔵 ${rShifts.length ? rShifts.map(s => `${s.start}–${s.end}`).join(', ') : 'חופש'}</span>
              <span style="opacity:.45">|</span>
              <span>🩷 ${aShifts.length ? aShifts.map(s => `${s.start}–${s.end}`).join(', ') : 'חופש'}</span>
            </div>
          </div>
          ${chips.length
            ? `<div class="hub-cal-chips">${chips.join('')}</div>`
            : `<div style="font-size:11px;color:var(--cal-text-3)">✨ פנוי לתיאום — גע ביום אחר למעלה לצפייה</div>`}
        </div>

        <div class="hub-cta-row">
          <button type="button" data-act="open-cal-event" data-date="${esc(selIso)}" class="hub-cta-btn">+ אירוע</button>
          <button type="button" data-act="tile-voice" data-vmode="tile-cal" class="hub-mic-btn ${isL ? 'is-listening' : ''}" aria-label="הקרא אירוע ללוח" title="הקרא אירוע ללוח השנה">${isL ? '⏹️' : '🎤'}</button>
        </div>
      </div>
    `;
  },

  buildHubView() {
    const allTasks = this.tasksList;
    const openTasks = allTasks.filter(t => !t.done);
    const radar = AlertEngine.getUrgentDeadlineTasks(allTasks);
    const fin = FinanceEngine.computeSummary(this.expensesList);
    const balCopy = this.getPersonalBalanceCopy(fin);
    const toJointTxt = this.formatToJointBadgeText(fin);
    const toBuy = this.shoppingList.filter(s => !s.checked);
    const uObj = USERS[this.user] || USERS.ronen;
    const avMode = this.activeVoice?.mode || '';
    const hr = new Date().getHours();
    const greet = hr < 12 ? 'בוקר טוב' : hr < 17 ? 'צהריים טובים' : hr < 22 ? 'ערב טוב' : 'לילה טוב';

    const regularTiles = [];

    if (this.hubTiles.tasks) {
      const nextU = radar[0], isL = avMode === 'tile-task';
      regularTiles.push(`
        <div class="hub-tile tile-tasks" data-act="tab" data-tab="home" data-peek="tasks" role="button" tabindex="0">
          <div class="hub-tile-top"><div class="hub-ico">⚡</div><span class="hub-tile-arrow">ללוח ←</span></div>
          <div>
            <div class="hub-label">משימות הבית</div>
            <div class="hub-kpi mono">${openTasks.length ? `${openTasks.length} פתוחות` : 'הכל נקי ✨'}</div>
            <div class="hub-sub truncate" style="margin-top:4px">${nextU ? `🔔 ${formatShortHebDate(nextU.dueDate)}${nextU.dueTime ? ' ' + nextU.dueTime : ''} • ${esc(nextU.title)}` : 'אין דדליינים ב-3 ימים הקרובים'}</div>
          </div>
          <div class="hub-cta-row">
            <button type="button" data-act="open-quick" data-mode="task" class="hub-cta-btn">+ משימה</button>
            <button type="button" data-act="tile-voice" data-vmode="tile-task" class="hub-mic-btn ${isL ? 'is-listening' : ''}" aria-label="הקרא משימה">${isL ? '⏹️' : '🎤'}</button>
          </div>
        </div>
      `);
    }

    if (this.hubTiles.shopping) {
      const preview = toBuy.slice(0, 3).map(s => `${s.icon} ${s.title}`).join(' • '), isL = avMode === 'tile-shopping';
      regularTiles.push(`
        <div class="hub-tile tile-shopping" data-act="tab" data-tab="shopping" data-peek="shopping" role="button" tabindex="0">
          <div class="hub-tile-top">
            <div class="hub-ico">🛒</div>
            ${toBuy.length ? `<button type="button" data-act="start-shop-mode" class="hub-plus-btn">🛍️ לסופר</button>` : `<span class="hub-tile-arrow">לרשימה ←</span>`}
          </div>
          <div>
            <div class="hub-label">רשימת קניות</div>
            <div class="hub-kpi mono">${toBuy.length ? `${toBuy.length} לקנות` : 'רשימה ריקה ✨'}</div>
            <div class="hub-sub truncate" style="margin-top:4px">${preview ? esc(preview) : 'מוכן למקרר ולקופה'}</div>
          </div>
          <div class="hub-cta-row">
            <button type="button" data-act="go-add-shopping" class="hub-cta-btn">+ פריט</button>
            <button type="button" data-act="tile-voice" data-vmode="tile-shopping" class="hub-mic-btn ${isL ? 'is-listening' : ''}" aria-label="הקרא לקניות">${isL ? '⏹️' : '🎤'}</button>
          </div>
        </div>
      `);
    }

    if (this.hubTiles.wallet) {
      const wTone = fin.balanceAgorot > 0 ? 'is-owed-ronen' : fin.balanceAgorot < 0 ? 'is-owed-adi' : '';
      const isL = avMode === 'tile-expense';
      regularTiles.push(`
        <div class="hub-tile tile-wallet ${wTone}" data-act="tab" data-tab="wallet" data-peek="wallet" role="button" tabindex="0">
          <div class="hub-tile-top"><div class="hub-ico">💸</div><span class="hub-tile-arrow">לארנק ←</span></div>
          <div>
            <div class="hub-label">${esc(balCopy.label)}</div>
            <div class="hub-kpi mono">${esc(balCopy.kpi)}</div>
            ${toJointTxt
              ? `<button type="button" data-act="open-sheet" data-sheet="settle-joint" class="to-joint-pill truncate" title="לחץ לאישור העברה למשותף">${esc(toJointTxt)} ›</button>`
              : `<div class="hub-sub truncate" style="margin-top:4px">${esc(balCopy.sub)}</div>`}
          </div>
          <div class="hub-cta-row">
            <button type="button" data-act="open-quick" data-mode="expense" class="hub-cta-btn">+ הוצאה</button>
            <button type="button" data-act="tile-voice" data-vmode="tile-expense" class="hub-mic-btn ${isL ? 'is-listening' : ''}" aria-label="הקרא הוצאה">${isL ? '⏹️' : '🎤'}</button>
          </div>
        </div>
      `);
    }

    if (this.hubTiles.radar) {
      const hasOverdue = radar.some(t => AlertEngine.classifyTask(t) === 'overdue');
      const rCls = hasOverdue ? 'tile-radar-hot' : radar.length ? 'tile-radar-warm' : '';
      const next3 = radar.slice(0, 2).map(t => `${formatShortHebDate(t.dueDate)}${t.dueTime ? ' ' + t.dueTime : ''} — ${t.title}`).join(' • ');
      regularTiles.push(`
        <div class="hub-tile ${rCls}" data-act="hub-open-radar" data-peek="radar" role="button" tabindex="0">
          <div class="hub-tile-top"><div class="hub-ico">🔔</div><span class="badge ${hasOverdue ? 'badge-overdue' : radar.length ? 'badge-today' : 'badge-emerald'} mono">${radar.length}</span></div>
          <div><div class="hub-label">דדליינים קרובים</div><div class="hub-kpi" style="font-size:17px">${radar.length ? `${radar.length} ל-3 ימים` : 'שקט בגזרה ✨'}</div></div>
          <div class="hub-sub truncate">${next3 ? esc(next3) : 'אין משימות דחופות כרגע'}</div>
        </div>
      `);
    }

    if (this.hubTiles.wa) {
      regularTiles.push(`
        <div class="hub-tile" data-act="open-sheet" data-sheet="wa-share" role="button" tabindex="0">
          <div class="hub-tile-top"><div class="hub-ico">📲</div><span class="hub-tile-arrow">שליחה ←</span></div>
          <div><div class="hub-label">וואטסאפ מהיר</div><div class="hub-kpi" style="font-size:17px">עדכון וייבוא</div><div class="hub-sub" style="margin-top:4px">מאזן או משימות בלחיצה</div></div>
          <button type="button" data-act="open-sheet" data-sheet="wa-import" class="hub-cta-btn">+ ייבוא הודעות</button>
        </div>
      `);
    }

    const actTrip = this.activeTrip;
    if (actTrip || this.hubTiles.travel) {
      if (actTrip) {
        const tSum = TravelFinanceEngine.computeTripSummary(actTrip, this.tripExpensesList, this.fxCache);
        const tBal = this.getPersonalBalanceCopy({ balanceAgorot: tSum.balanceAgorot, openPersonal: tSum.expenseOnly });
        const poolTxt = actTrip.cashMode === 'shared_pool' ? `💵 בקופה ${formatForeign(tSum.pool.remainingCents, actTrip.currency)}` : (tSum.balanceAgorot === 0 ? 'מאוזנים ✨' : `${tBal.label} ${tBal.kpi}`);
        const isL = avMode === 'tile-trip-expense';
        regularTiles.push(`
          <div class="hub-tile tile-travel" data-act="open-trip-view" data-id="${actTrip.id}" data-peek="travel" role="button" tabindex="0">
            <div class="hub-tile-top"><div class="hub-ico">✈️</div><span class="hub-tile-arrow">לטיול ←</span></div>
            <div>
              <div class="hub-label truncate">${esc(actTrip.name)} (${getCurrSym(actTrip.currency)})</div>
              <div class="hub-kpi mono">${formatILS(tSum.totalCostAgorot)}</div>
              <div class="hub-sub truncate" style="margin-top:4px">${esc(poolTxt)}</div>
            </div>
            <div class="hub-cta-row">
              <button type="button" data-act="open-trip-expense" data-id="${actTrip.id}" class="hub-cta-btn">+ הוצאה</button>
              <button type="button" data-act="tile-voice" data-vmode="tile-trip-expense" data-id="${actTrip.id}" class="hub-mic-btn ${isL ? 'is-listening' : ''}" aria-label="הקרא הוצאת טיול">${isL ? '⏹️' : '🎤'}</button>
            </div>
          </div>
        `);
      } else {
        regularTiles.push(`
          <div class="hub-tile tile-travel" data-act="tab" data-tab="travel" role="button" tabindex="0">
            <div class="hub-tile-top"><div class="hub-ico">✈️</div><span class="hub-tile-arrow">${this.tripsList.length ? `${this.tripsList.length} שמורים ←` : 'חדש ←'}</span></div>
            <div><div class="hub-label">התחשבנות חו״ל</div><div class="hub-kpi" style="font-size:18px">אין טיול פעיל</div><div class="hub-sub truncate" style="margin-top:4px">שער יומי ללא עמלה + ניהול מזומן</div></div>
            <button type="button" data-act="open-sheet" data-sheet="trip-create" class="hub-cta-btn">+ פתח טיול חדש</button>
          </div>
        `);
      }
    }

    // Expand last regular tile to span-2 ONLY if regularTiles count is odd (never leaving an orphan above Calendar!)
    if (regularTiles.length === 1 || (regularTiles.length > 2 && regularTiles.length % 2 === 1)) {
      regularTiles[regularTiles.length - 1] = regularTiles[regularTiles.length - 1].replace('class="hub-tile', 'class="hub-tile span-2');
    }

    const calTile = this.hubTiles.calendar !== false ? this.buildHubCalendarTile(avMode) : '';
    const allTiles = [...regularTiles, ...(calTile ? [calTile] : [])];

    return `
      <section class="hub-greeting"><h1>${greet}, ${uObj.name} ${uObj.avatar}</h1></section>
      ${this.buildTileVoiceBanner()}
      <section class="hub-grid">
        ${allTiles.join('') || `
          <div class="card empty-box" style="grid-column:span 2">
            <div style="font-size:30px">🎛️</div>
            <strong>כל האריחים מוסתרים</strong>
            <button type="button" data-act="open-sheet" data-sheet="tools" class="btn-primary" style="margin-top:6px">הדלק אריחים בהגדרות</button>
          </div>
        `}
      </section>
    `;
  },

  // -----------------------------------------------------------------------
  // קניות + מצב סופר + "💡 אולי שכחתם?" שקט ומתקפל (v6.0)
  // -----------------------------------------------------------------------
  buildShoppingView() {
    if (this.shopMode) return this.buildShoppingModeView();
    const list = this.shoppingList, toBuy = list.filter(s => !s.checked), checked = list.filter(s => s.checked);
    const hasVoice = Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
    const activeTitles = new Set();
    toBuy.forEach(s => { const low = s.title.trim().toLowerCase(); activeTitles.add(low); const b = stripLeadingShoppingQty(low); if (b) activeTitles.add(b); });
    const smartRegulars = rankSmartRegulars(this.shopStatsMap, activeTitles);
    const hiddenRegularsCount = Object.values(this.shopStatsMap).filter(s => s && s.hidden && s.count > 0).length;
    const shownRegSet = new Set(smartRegulars.map(r => r.title.trim().toLowerCase()));
    const quickStaples = SHOPPING_STAPLES.filter(st => { const low = st.toLowerCase(); return !activeTitles.has(low) && !shownRegSet.has(low); });

    return `
      <section class="shop-hero">
        <div>
          <div style="font-size:12px;font-weight:800;opacity:.92">🛒 רשימת קניות משותפת</div>
          <div class="mono" style="font-size:24px;font-weight:900;line-height:1.15;margin-top:2px">${toBuy.length ? `${toBuy.length} פריטים לקנות` : 'הרשימה ריקה ✨'}</div>
          <div style="font-size:11px;opacity:.88;margin-top:2px">${checked.length ? `${checked.length} מסומנים בעגלה` : 'הקלד כמה פריטים בפסיקים (למשל: חלב, טורטיות, אנטריקוט)'}</div>
        </div>
        <div class="shop-hero-btns">
          ${list.length ? `<button type="button" data-act="start-shop-mode" class="shop-mode-launch-btn">🛍️ יצאתי לקניות</button>` : ''}
          <button type="button" data-act="wa-share-shopping" style="background:rgba(255,255,255,0.22);color:#fff;padding:6px 11px;border-radius:11px;font-size:11px;font-weight:800">📲 שתף רשימה</button>
        </div>
      </section>

      <div id="shop-add-wrap" class="shop-add-wrap">
        <form id="shop-add-form" style="display:flex;gap:6px">
          <input type="text" id="shop-add-input" placeholder='התחל להקליד פריט... (למשל "עג" ← עגבניות)' class="field" style="flex:1;font-weight:700" autocomplete="off" />
          ${hasVoice ? `<button type="button" id="shop-voice-btn" data-act="shop-voice-input" class="icon-btn" style="width:44px;height:44px;font-size:18px" title="הכתבה קולית לקניות">🎤</button>` : ''}
          <button type="submit" class="btn-primary" style="padding:0 16px;font-size:16px;font-weight:900;background:var(--amber)">+</button>
        </form>
        <div id="shop-suggest-box" class="shop-suggest-list hidden"></div>
      </div>

      ${(smartRegulars.length || hiddenRegularsCount > 0) ? `
        <section class="shop-reg-wrap">
          <div class="shop-reg-head">
            <span>🔁 נקנה לאחרונה • הקבועים שלכם (${smartRegulars.length})</span>
            <div style="display:flex;gap:8px;align-items:center">
              ${this.editShopRegulars && hiddenRegularsCount > 0 ? `<button type="button" data-act="restore-shop-regulars" style="color:var(--indigo);font-weight:800;font-size:11px">↺ שחזר (${hiddenRegularsCount})</button>` : ''}
              <button type="button" data-act="toggle-edit-regulars" style="color:${this.editShopRegulars ? 'var(--rose)' : 'var(--text-3)'};font-weight:800;font-size:11px">${this.editShopRegulars ? '✓ סיום' : '✏️ נהל'}</button>
            </div>
          </div>
          ${smartRegulars.length ? `<div class="chip-strip no-scroll">${smartRegulars.map(r => this.editShopRegulars
            ? `<button type="button" data-act="hide-shop-regular" data-id="${esc(r.id)}" class="chip-regular is-editing">✕ ${esc(r.icon)} ${esc(r.title)}</button>`
            : `<button type="button" data-act="shop-staple" data-val="${esc(r.title)}" class="chip-regular">+ ${esc(r.icon)} ${esc(r.title)}${r.count >= 2 ? `<span class="chip-regular-cnt mono">×${r.count}</span>` : ''}</button>`
          ).join('')}</div>` : `<div style="font-size:11px;color:var(--text-3);padding:2px">כל הפריטים הקבועים כבר ברשימה או מוסתרים.</div>`}
        </section>
      ` : ''}

      ${quickStaples.length ? `<div class="chip-strip no-scroll">${quickStaples.map(st => `<button type="button" data-act="shop-staple" data-val="${esc(st)}" class="chip">+ ${esc(guessShoppingIcon(st))} ${esc(st)}</button>`).join('')}</div>` : ''}

      <div class="stack-sm">
        ${toBuy.length ? toBuy.map(s => this.buildShoppingRow(s)).join('') : `<div class="card empty-box"><div style="font-size:32px">🛒</div><strong style="font-size:15px">אין פריטים פתוחים כרגע</strong><span style="font-size:12px;color:var(--text-2)">הוסף למעלה בהקלדה, במיקרופון או בנגיעה על אחד הקבועים.</span></div>`}
      </div>

      ${checked.length ? `
        <section class="stack-sm" style="margin-top:4px">
          <div class="group-head" style="color:var(--emerald)"><span>✅ כבר בעגלה (${checked.length})</span><button type="button" data-act="shop-clear-checked" style="font-size:11px;font-weight:800;color:var(--text-3)">🧹 נקה מסומנים</button></div>
          ${checked.map(s => this.buildShoppingRow(s)).join('')}
        </section>
        <div class="shop-finish-bar">
          <button type="button" data-act="open-shop-checkout" class="btn-emerald" style="flex:1;padding:11px;font-size:13px">🏁 סיימתי קניות (${checked.length} נקנו${toBuy.length ? ` • ${toBuy.length} יישארו` : ''})</button>
          <button type="button" data-act="shop-clear-checked" class="btn-soft" style="padding:11px 12px" title="נקה מסומנים מיד">🧹</button>
        </div>
      ` : ''}
    `;
  },

  buildShoppingModeView() {
    const list = this.shoppingList, toBuy = list.filter(s => !s.checked), checked = list.filter(s => s.checked);
    const total = list.length, pct = total > 0 ? Math.round((checked.length / total) * 100) : 0;
    const allDone = total > 0 && toBuy.length === 0;
    const hasVoice = Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
    const showCartList = this.shopModeShowCart || allDone;

    // Quiet "Maybe you forgot?" — regulars bought >= 2 times, NOT currently open AND NOT already in cart
    const allInTripLower = new Set();
    for (const s of list) {
      const low = s.title.trim().toLowerCase();
      allInTripLower.add(low);
      const base = stripLeadingShoppingQty(low);
      if (base) allInTripLower.add(base);
    }
    const forgotItems = rankSmartRegulars(this.shopStatsMap, allInTripLower, Date.now(), 2).slice(0, 10);

    let openListHtml = '';
    if (!toBuy.length) {
      openListHtml = total > 0
        ? `<div class="card empty-box" style="border-color:rgba(5,150,105,0.35);background:var(--emerald-soft)"><div style="font-size:38px">🎉</div><strong style="font-size:17px;color:var(--emerald)">כל הפריטים בעגלה!</strong><span style="font-size:13px;color:var(--text-2)">לחץ למטה על <strong>🏁 סיימתי בקופה</strong> כדי לנקות ולרשום הוצאה.</span></div>`
        : `<div class="card empty-box"><div style="font-size:36px">🛒</div><strong style="font-size:16px">אין פריטים ברשימה כרגע</strong><span style="font-size:12px;color:var(--text-2)">אפשר להוסיף בלחיצה על <strong>+ הוסף</strong> למעלה או לצאת ממצב סופר.</span></div>`;
    } else if (this.shopGroupByAisle) {
      const buckets = new Map();
      for (const a of SHOPPING_AISLES) buckets.set(a.id, []);
      for (const item of toBuy) (buckets.get(classifyShoppingAisle(item.title, item.icon)) || buckets.get('other')).push(item);
      openListHtml = SHOPPING_AISLES.map(a => {
        const items = buckets.get(a.id) || [];
        if (!items.length) return '';
        return `<section class="stack-sm"><div class="sm-aisle-head"><span>${a.icon} ${a.label}</span><span class="mono" style="font-size:11px;color:var(--text-3)">${items.length}</span></div>${items.map(s => this.buildShoppingModeRow(s)).join('')}</section>`;
      }).join('');
    } else {
      openListHtml = `<div class="stack-sm">${toBuy.map(s => this.buildShoppingModeRow(s)).join('')}</div>`;
    }

    return `
      <header class="sm-header ${allDone ? 'is-complete' : ''}">
        <div class="sm-top-row">
          <button type="button" data-act="exit-shop-mode" class="sm-pill-btn">→ יציאה</button>
          <div style="display:flex;align-items:center;gap:5px">
            <button type="button" data-act="toggle-shop-aisle" class="sm-pill-btn ${this.shopGroupByAisle ? 'is-active' : ''}">${this.shopGroupByAisle ? '🗂️ מחלקות' : '📋 רגיל'}</button>
            <button type="button" data-act="toggle-shop-mode-add" class="sm-pill-btn ${this.shopModeAddOpen ? 'is-active' : ''}">+ הוסף</button>
          </div>
        </div>
        <div class="sm-progress-row">
          <div>
            <div style="font-size:12px;font-weight:800;opacity:.92;display:flex;align-items:center;gap:6px">
              <span>🛍️ מצב סופר</span>
              <span id="sm-wakelock-pill" class="${this.wakeLockActive ? '' : 'hidden'}" style="font-size:10px;padding:1px 6px;border-radius:999px;background:rgba(255,255,255,0.22)">☀️ מסך דולק</span>
            </div>
            <div class="mono" style="font-size:22px;font-weight:900;line-height:1.15;margin-top:2px">${allDone ? `הכל בעגלה! (${checked.length}/${total})` : toBuy.length ? `נשארו ${toBuy.length} לקנות` : 'רשימה ריקה'}</div>
          </div>
          <div class="mono" style="text-align:left;font-size:13px;font-weight:900;opacity:.95">${checked.length}/${total} (${pct}%)</div>
        </div>
        <div class="sm-progress-track"><div class="sm-progress-fill" style="width:${pct}%"></div></div>
      </header>

      ${this.shopModeAddOpen ? `
        <div id="shop-add-wrap" class="shop-add-wrap" style="margin-top:2px">
          <form id="shop-add-form" style="display:flex;gap:6px">
            <input type="text" id="shop-add-input" placeholder='נזכרת במשהו? הקלד או דבר...' class="field" style="flex:1;font-weight:700" autocomplete="off" />
            ${hasVoice ? `<button type="button" id="shop-voice-btn" data-act="shop-voice-input" class="icon-btn" style="width:44px;height:44px;font-size:18px" title="הכתבה קולית">🎤</button>` : ''}
            <button type="submit" class="btn-primary" style="padding:0 16px;font-size:16px;font-weight:900;background:var(--amber)">+</button>
          </form>
          <div id="shop-suggest-box" class="shop-suggest-list hidden"></div>
        </div>
      ` : ''}

      <div class="stack-md" style="margin-top:4px">${openListHtml}</div>

      ${checked.length ? `
        <section class="stack-sm" style="margin-top:8px">
          <button type="button" data-act="toggle-shop-mode-cart" class="group-head" style="color:var(--emerald);width:100%;padding:6px 4px">
            <span>${showCartList ? '▾' : '◂'} ✅ כבר בעגלה (${checked.length})</span>
            <span style="font-size:11px;font-weight:700;color:var(--text-3)">${showCartList ? 'לחץ על פריט להחזרה' : 'הצג'}</span>
          </button>
          ${showCartList ? checked.map(s => this.buildShoppingModeRow(s)).join('') : ''}
        </section>
      ` : ''}

      ${forgotItems.length ? `
        <section class="sm-forgot-wrap">
          <button type="button" data-act="toggle-shop-mode-forgot" class="sm-forgot-head">
            <span>${this.shopModeShowForgot ? '▾' : '◂'} 💡 אולי שכחתם? (${forgotItems.length})</span>
            <span style="font-size:10px;opacity:.75">${this.shopModeShowForgot ? 'הסתר' : 'קבועים שלא בעגלה'}</span>
          </button>
          ${this.shopModeShowForgot ? `
            <div class="sm-forgot-chips">
              ${forgotItems.map(r => `<button type="button" data-act="shop-mode-add-forgot" data-val="${esc(r.title)}" class="sm-forgot-chip">+ ${esc(r.icon)} ${esc(r.title)}</button>`).join('')}
            </div>
          ` : ''}
        </section>
      ` : ''}

      <div class="sm-bottom-bar">
        <div class="sm-bottom-inner">
          ${checked.length ? `
            <button type="button" data-act="open-shop-checkout" class="btn-emerald" style="width:100%;padding:14px;font-size:15px;border-radius:15px;box-shadow:0 6px 18px rgba(5,150,105,0.28)">🏁 סיימתי בקופה (${checked.length} נקנו)</button>
            ${toBuy.length ? `<div style="text-align:center;font-size:11px;font-weight:800;color:var(--text-2)">📌 ${toBuy.length} פריטים שלא סומנו יישארו ברשימה לפעם הבאה</div>` : ''}
          ` : `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
              <span style="font-size:12px;font-weight:700;color:var(--text-2)">גע בכל פריט כדי להעביר לעגלה 🛒</span>
              <button type="button" data-act="exit-shop-mode" class="btn-soft">יציאה ממצב סופר</button>
            </div>
          `}
        </div>
      </div>
    `;
  },

  buildShoppingModeRow(s) {
    const addedMs = Date.parse(s.createdAt || '') || 0;
    const isPartnerLive = !s.checked && s.addedBy && s.addedBy !== this.user && addedMs > 0 && (Date.now() - addedMs) < 600000;
    const partnerName = USERS[s.addedBy]?.name || '', partnerVerb = s.addedBy === 'adi' ? 'הוסיפה עכשיו' : 'הוסיף עכשיו';
    return `
      <button type="button" data-act="toggle-shop" data-id="${s.id}" class="sm-row ${s.checked ? 'is-checked' : ''}" aria-pressed="${s.checked ? 'true' : 'false'}">
        <span class="sm-check ${s.checked ? 'checked' : ''}">✓</span>
        <span class="sm-ico">${esc(s.icon)}</span>
        <span style="flex:1;min-width:0;display:flex;flex-direction:column;align-items:flex-start">
          <span class="sm-title">${esc(s.title)}</span>
          ${isPartnerLive ? `<span class="sm-live-tag">✨ ${esc(partnerName)} ${partnerVerb}</span>` : ''}
        </span>
      </button>
    `;
  },

  buildShoppingRow(s) {
    const pickerOpen = this.shopIconPickerId === s.id;
    return `
      <article class="card" style="overflow:hidden">
        <div class="shop-row ${s.checked ? 'is-checked' : ''}">
          <button type="button" data-act="toggle-shop" data-id="${s.id}" class="check-circle ${s.checked ? 'checked' : ''}" aria-label="סמן בעגלה">✓</button>
          <button type="button" data-act="toggle-shop-icon-picker" data-id="${s.id}" class="shop-icon-btn" title="שנה אייקון">${esc(s.icon)}</button>
          <div data-act="toggle-shop" data-id="${s.id}" style="flex:1;min-width:0;cursor:pointer">
            <div style="font-size:14px;font-weight:800;${s.checked ? 'text-decoration:line-through;color:var(--text-3)' : ''}" class="truncate">${esc(s.title)}</div>
          </div>
          <span style="font-size:12px;opacity:0.7" title="${(USERS[s.addedBy] || USERS.ronen).name}">${(USERS[s.addedBy] || USERS.ronen).avatar}</span>
          <button type="button" data-act="del-shop" data-id="${s.id}" style="color:var(--text-3);padding:4px 6px;font-size:13px" title="הסר">✕</button>
        </div>
        ${pickerOpen ? `<div class="shop-icon-picker">${SHOPPING_ICON_OPTIONS.map(ic => `<button type="button" data-act="set-shop-icon" data-id="${s.id}" data-icon="${esc(ic)}" class="shop-icon-opt ${s.icon === ic ? 'active' : ''}">${ic}</button>`).join('')}</div>` : ''}
      </article>
    `;
  },

  // -----------------------------------------------------------------------
  // מודול חו״ל (Travel Hub + 4 תתי-מסכים)
  // -----------------------------------------------------------------------
  buildTravelView() {
    const trip = this.selectedTrip;
    if (!trip) {
      return `
        <section class="trip-hero">
          <div>
            <div style="font-size:12px;font-weight:800;opacity:.9">✈️ התחשבנות חו״ל</div>
            <div style="font-size:24px;font-weight:900;margin-top:2px">מוכנים לטיול הבא?</div>
            <div style="font-size:12px;opacity:.9;margin-top:4px;line-height:1.45">ארנק נפרד לגמרי מהבית, המרה אוטומטית לשקלים לפי שער יומי ללא עמלה, קופת מזומן וניהול משימות הטיול במקום אחד.</div>
          </div>
          <button type="button" data-act="open-sheet" data-sheet="trip-create" style="background:#fff;color:#0f172a;padding:13px 16px;border-radius:14px;font-size:14px;font-weight:900;width:100%">✈️ פתח טיול חדש</button>
        </section>
      `;
    }
    const sum = TravelFinanceEngine.computeTripSummary(trip, this.tripExpensesList, this.fxCache);
    if (this.travelView === 'expenses') return this.buildTravelExpensesSubView(trip, sum);
    if (this.travelView === 'balance') return this.buildTravelBalanceSubView(trip, sum);
    if (this.travelView === 'pool') return this.buildTravelPoolSubView(trip, sum);
    if (this.travelView === 'tasks') return this.buildTravelTasksSubView(trip);
    return this.buildTravelHubView(trip, sum);
  },

  buildTravelHubView(trip, sum) {
    const trips = this.tripsList, fxInfo = FxEngine.getRate(this.fxCache, trip.currency);
    const balCopy = this.getPersonalBalanceCopy({ balanceAgorot: sum.balanceAgorot, openPersonal: sum.expenseOnly });
    const wTone = sum.balanceAgorot > 0 ? 'is-owed-ronen' : sum.balanceAgorot < 0 ? 'is-owed-adi' : '';
    const openTripTasks = this.tasksList.filter(t => t.category === 'trip' && !t.done && (!t.tripId || t.tripId === trip.id)).sort((a, b) => ((a.dueDate || '9999-99-99') + (a.dueTime || '23:59')).localeCompare((b.dueDate || '9999-99-99') + (b.dueTime || '23:59')));
    const nextTripTask = openTripTasks[0];
    const budgetAgorot = Math.round((Number(trip.budgetILS) || 0) * 100);
    const budgetPct = budgetAgorot > 0 ? Math.min(100, Math.round((sum.totalCostAgorot / budgetAgorot) * 100)) : 0;
    const budgetOver = budgetAgorot > 0 && sum.totalCostAgorot > budgetAgorot;
    const expSub = sum.dailyAvgAgorot > 0 ? `📅 ${formatILS(sum.dailyAvgAgorot)} ליום${sum.preTripCostAgorot > 0 ? ` • מראש ${formatILS(sum.preTripCostAgorot)}` : ''}` : (sum.expenseOnly.length ? `${sum.expenseOnly.length} הוצאות רשומות` : 'מוכן להוצאה הראשונה');
    const avMode = this.activeVoice?.mode || '';
    const statusLabel = trip.status === 'planning' ? '🗓️ מתוכנן • ' : trip.status === 'archived' ? '📦 ארכיון • ' : '';

    return `
      <section class="hub-greeting">
        <div style="min-width:0;flex:1">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <h1 class="truncate">✈️ ${esc(trip.name)}</h1>
            ${trips.length > 1 ? `<select id="trip-select-active" class="cat-select" style="padding:4px 8px;max-width:130px" aria-label="החלף טיול">${trips.map(tr => `<option value="${tr.id}" ${tr.id === trip.id ? 'selected' : ''}>${tr.status === 'active' ? '🟢 ' : tr.status === 'planning' ? '🗓️ ' : '📦 '}${esc(tr.name)}</option>`).join('')}</select>` : ''}
          </div>
          <div style="display:flex;align-items:center;gap:5px;margin-top:5px;flex-wrap:wrap">
            <button type="button" data-act="open-fx-converter" data-curr="${trip.currency}" class="travel-fx-chip mono">${statusLabel}1 ${getCurrSym(trip.currency)} = ₪${formatRateDisplay(fxInfo.rate)} ${fxInfo.date ? `• ${fxInfo.date.slice(5).replace('-', '/')}` : ''} 💱</button>
            <button type="button" data-act="refresh-fx" class="travel-fx-chip" style="padding:5px 7px" title="רענן שער יומי">🔄</button>
          </div>
        </div>
        <div style="display:flex;gap:5px;flex-shrink:0">
          <button type="button" data-act="open-trip-settings" data-id="${trip.id}" class="btn-soft" style="padding:7px 10px;font-size:11px">⚙️ ניהול</button>
          <button type="button" data-act="open-sheet" data-sheet="trip-create" class="btn-soft" style="padding:7px 9px;font-size:11px">+ טיול</button>
        </div>
      </section>
      ${this.buildTileVoiceBanner()}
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
          <div><div class="hub-label">${esc(sum.balanceAgorot === 0 ? 'מאזן הטיול' : balCopy.label)}</div><div class="hub-kpi mono">${esc(balCopy.kpi)}</div><div class="hub-sub truncate" style="margin-top:4px">${sum.balanceAgorot === 0 ? 'אין חובות פתוחים בטיול' : 'נפרד מחשבון הבית'}</div></div>
          ${sum.balanceAgorot !== 0 ? `<button type="button" data-act="open-trip-settle" data-id="${trip.id}" class="hub-cta-btn">🤝 סגור חשבון</button>` : `<button type="button" data-act="wa-share-trip" data-id="${trip.id}" class="hub-cta-btn">📲 סיכום טיול</button>`}
        </div>
        ${trip.cashMode === 'shared_pool' ? `
          <div class="hub-tile tile-pool" data-act="travel-view" data-view="pool" data-peek="travel-pool" role="button" tabindex="0">
            <div class="hub-tile-top"><div class="hub-ico">💵</div><span class="hub-tile-arrow">לקופה ←</span></div>
            <div><div class="hub-label">קופת מזומן (${getCurrSym(trip.currency)})</div><div class="hub-kpi mono">${formatForeign(sum.pool.remainingCents, trip.currency)}</div><div class="hub-sub truncate" style="margin-top:4px">מתוך ${formatForeign(sum.pool.depositedCents, trip.currency)} • שער ₪${formatRateDisplay(sum.pool.weightedRate)}</div></div>
            <div class="hub-cta-row">
              <button type="button" data-act="open-trip-expense-pool" data-id="${trip.id}" class="hub-cta-btn">💵 קופה</button>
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
      <section class="travel-util-bar">
        <button type="button" data-act="open-fx-converter" data-curr="${trip.currency}" class="travel-util-btn">💱 ממיר מט״ח מהיר</button>
        <button type="button" data-act="open-trip-finish" data-id="${trip.id}" class="travel-util-btn is-finish">${trip.status === 'archived' ? '📊 סיכום טיול' : '🏁 סיים וסכם טיול'}</button>
      </section>
    `;
  },

  buildTravelExpensesSubView(trip, sum) {
    const totalCat = Object.values(sum.byCategory).reduce((a, b) => a + b, 0) || 1;
    const cats = Object.entries(sum.byCategory).sort((a, b) => b[1] - a[1]);
    return `
      <section class="travel-subhead">
        <button type="button" data-act="travel-view" data-view="hub" class="travel-back-btn">→ ${esc(trip.name)}</button>
        <strong style="font-size:15px">✈️ הוצאות לפי ימים</strong>
        <button type="button" data-act="open-trip-expense" data-id="${trip.id}" class="btn-primary" style="padding:7px 12px;font-size:12px">+ הוצאה</button>
      </section>
      <section class="grid-3">
        <div class="card" style="padding:10px;text-align:center"><div style="font-size:11px;color:var(--text-2);font-weight:700">✈️ מראש</div><div class="mono" style="font-size:14px;font-weight:900;margin-top:2px">${formatILS(sum.preTripCostAgorot)}</div></div>
        <div class="card" style="padding:10px;text-align:center"><div style="font-size:11px;color:var(--text-2);font-weight:700">🌍 שוטף</div><div class="mono" style="font-size:14px;font-weight:900;margin-top:2px">${formatILS(sum.onTripCostAgorot)}</div></div>
        <div class="card" style="padding:10px;text-align:center"><div style="font-size:11px;color:var(--text-2);font-weight:700">📅 ליום</div><div class="mono" style="font-size:14px;font-weight:900;margin-top:2px;color:var(--teal)">${sum.dailyAvgAgorot > 0 ? formatILS(sum.dailyAvgAgorot) : '—'}</div></div>
      </section>
      <div class="stack-md">
        ${sum.dayGroups.map(dg => `<section><div class="trip-day-head"><span>📅 ${esc(dg.label)}</span><span class="mono" style="color:var(--text-1)">${formatILS(dg.totalAgorot)}</span></div><div class="stack-sm">${dg.items.map(e => this.buildTripExpenseRow(e)).join('')}</div></section>`).join('')}
        ${sum.preTripItems.length ? `<section><div class="trip-day-head" style="color:var(--indigo)"><span>✈️ הזמנות ששולמו מראש (${sum.preTripItems.length})</span><span class="mono">${formatILS(sum.preTripCostAgorot)}</span></div><div class="stack-sm">${sum.preTripItems.map(e => this.buildTripExpenseRow(e)).join('')}</div></section>` : ''}
        ${!sum.expenseOnly.length ? `<div class="card empty-box"><div style="font-size:32px">✈️</div><strong>עדיין אין הוצאות בטיול "${esc(trip.name)}"</strong></div>` : ''}
      </div>
      ${cats.length ? `<section class="card" style="padding:14px;display:flex;flex-direction:column;gap:8px"><div style="display:flex;justify-content:space-between;font-size:12px"><strong>📊 חלוקת הוצאות הטיול</strong><span class="mono" style="color:var(--text-2);font-weight:700">סה״כ: ${formatILS(sum.totalCostAgorot)}</span></div><div class="cat-bar">${cats.map(([cid, v]) => `<div style="width:${(v / totalCat) * 100}%;background:${(TRIP_CATEGORIES[cid] || TRIP_CATEGORIES.other).color}"></div>`).join('')}</div><div style="display:flex;flex-wrap:wrap;gap:6px 12px;font-size:11px;color:var(--text-2)">${cats.map(([cid, v]) => { const c = TRIP_CATEGORIES[cid] || TRIP_CATEGORIES.other; return `<span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${c.color};margin-left:4px"></span>${c.icon} ${c.label}: <strong class="mono" style="color:var(--text-1)">${formatILS(v)}</strong></span>`; }).join('')}</div></section>` : ''}
    `;
  },

  buildTravelBalanceSubView(trip, sum) {
    const heroCls = sum.balanceAgorot === 0 ? 'hero-balanced' : sum.balanceAgorot > 0 ? 'hero-ronen-owed' : 'hero-adi-owed';
    const balCopy = this.getPersonalBalanceCopy({ balanceAgorot: sum.balanceAgorot, openPersonal: sum.expenseOnly }, true);
    const impactList = [...sum.entries].reverse().filter(e => TravelFinanceEngine.entryDelta(e) !== 0 || e.entryType === 'settlement');
    return `
      <section class="travel-subhead">
        <button type="button" data-act="travel-view" data-view="hub" class="travel-back-btn">→ ${esc(trip.name)}</button>
        <strong style="font-size:15px">💸 מאזן הטיול</strong>
        <button type="button" data-act="wa-share-trip" data-id="${trip.id}" class="btn-emerald" style="padding:7px 11px;font-size:12px">📲 סיכום</button>
      </section>
      <section class="hero-wallet ${heroCls}">
        <div>
          <div style="font-size:13px;font-weight:800;opacity:.95">${esc(balCopy.headline)}</div>
          <div class="mono" style="font-size:32px;font-weight:900;margin-top:2px;line-height:1.1">${sum.balanceAgorot === 0 ? '₪0' : formatILS(Math.abs(sum.balanceAgorot))}</div>
          <div style="font-size:11px;opacity:.88;margin-top:4px">מאזן עצמאי לטיול "${esc(trip.name)}" — נפרד לגמרי מחשבון הבית</div>
        </div>
        <div class="grid-2">
          ${sum.balanceAgorot !== 0 ? `<button type="button" data-act="open-trip-settle" data-id="${trip.id}" style="background:rgba(255,255,255,0.22);color:#fff;padding:10px;border-radius:12px;font-size:12px;font-weight:800">🤝 סגור חשבון טיול</button>` : `<button type="button" data-act="open-trip-finish" data-id="${trip.id}" style="background:rgba(255,255,255,0.22);color:#fff;padding:10px;border-radius:12px;font-size:12px;font-weight:800">${trip.status === 'archived' ? '📊 סיכום טיול' : '🏁 סיים וסכם טיול'}</button>`}
          <button type="button" data-act="wa-share-trip" data-id="${trip.id}" style="background:#10b981;color:#fff;padding:10px;border-radius:12px;font-size:12px;font-weight:800">📲 שלח סיכום לביט</button>
        </div>
        <div class="hero-stats">
          <div class="hero-stat-box">💳 אשראי אישי<strong class="mono">${formatILS(sum.byMethod.personal_card || 0)}</strong></div>
          <div class="hero-stat-box">💵 מזומן<strong class="mono">${formatILS((sum.byMethod.shared_pool || 0) + (sum.byMethod.personal_cash || 0))}</strong></div>
          <div class="hero-stat-box">🏦 משותף<strong class="mono">${formatILS(sum.byMethod.joint_card || 0)}</strong></div>
        </div>
      </section>
      <section class="stack-sm">
        <div class="group-head" style="color:var(--indigo)"><span>🧾 תנועות שמרכיבות את המאזן (${impactList.length})</span></div>
        ${impactList.length ? impactList.map(e => this.buildTripExpenseRow(e)).join('') : `<div class="card empty-box"><div style="font-size:30px">🤝</div><strong>הכל מאוזן!</strong></div>`}
      </section>
    `;
  },

  buildTravelPoolSubView(trip, sum) {
    if (trip.cashMode !== 'shared_pool') {
      const cashList = sum.expenseOnly.filter(e => e.paymentMethod === 'personal_cash');
      return `
        <section class="travel-subhead"><button type="button" data-act="travel-view" data-view="hub" class="travel-back-btn">→ ${esc(trip.name)}</button><strong style="font-size:15px">👛 מזומן אישי</strong><button type="button" data-act="open-trip-expense-pcash" data-id="${trip.id}" class="btn-primary" style="padding:7px 11px;font-size:12px;background:var(--amber)">+ במזומן</button></section>
        <section class="card" style="padding:14px;display:flex;justify-content:space-between;align-items:center;gap:10px"><div><div style="font-size:12px;color:var(--text-2);font-weight:700">סה״כ הוצאות במזומן אישי</div><div class="mono" style="font-size:24px;font-weight:900;margin-top:2px">${formatILS(sum.byMethod.personal_cash || 0)}</div></div><button type="button" data-act="open-trip-settings" data-id="${trip.id}" class="btn-soft">⚙️ עבור לקופה משותפת</button></section>
        <div class="stack-sm">${cashList.length ? cashList.map(e => this.buildTripExpenseRow(e)).join('') : `<div class="card empty-box"><div style="font-size:30px">👛</div><strong>אין עדיין הוצאות במזומן אישי</strong></div>`}</div>
      `;
    }
    const poolHistory = [...sum.entries].reverse().filter(e => e.entryType === 'pool_deposit' || e.entryType === 'pool_refund' || e.paymentMethod === 'shared_pool');
    return `
      <section class="travel-subhead"><button type="button" data-act="travel-view" data-view="hub" class="travel-back-btn">→ ${esc(trip.name)}</button><strong style="font-size:15px">💵 קופת מזומן</strong><button type="button" data-act="open-trip-expense-pool" data-id="${trip.id}" class="btn-primary" style="padding:7px 11px;font-size:12px;background:var(--amber)">+ מהקופה</button></section>
      <section class="trip-pool-bar">
        <div class="trip-pool-top"><div><div style="font-size:12px;font-weight:900;color:var(--teal)">💵 יתרה במעטפה (${getCurrSym(trip.currency)})</div><div class="mono" style="font-size:26px;font-weight:900;margin-top:2px">${formatForeign(sum.pool.remainingCents, trip.currency)} <span style="font-size:13px;font-weight:700;color:var(--text-2)">מתוך ${formatForeign(sum.pool.depositedCents, trip.currency)}</span></div><div style="font-size:11px;color:var(--text-2);margin-top:2px">שער קופה משוקלל: <strong class="mono">₪${formatRateDisplay(sum.pool.weightedRate)}</strong> • שווי נותר: <strong class="mono">${formatILS(Math.round(Math.max(0, sum.pool.remainingCents) * sum.pool.weightedRate))}</strong></div></div></div>
        <div class="trip-pool-actions">
          <button type="button" data-act="open-trip-deposit" data-id="${trip.id}" class="mini-act indigo" style="flex:1;justify-content:center;padding:9px">+ הוסף מזומן</button>
          <button type="button" data-act="open-trip-reconcile" data-id="${trip.id}" class="mini-act" style="flex:1;justify-content:center;padding:9px">⚖️ יישור קופה</button>
          ${sum.pool.remainingCents > 0 ? `<button type="button" data-act="open-trip-closeout" data-id="${trip.id}" class="mini-act emerald" style="flex:1;justify-content:center;padding:9px">🏁 סגירת עודף</button>` : ''}
        </div>
      </section>
      <section class="stack-sm"><div class="group-head" style="color:var(--teal)"><span>📜 תנועות הקופה (${poolHistory.length})</span></div>${poolHistory.length ? poolHistory.map(e => this.buildTripExpenseRow(e)).join('') : `<div class="card empty-box"><div style="font-size:30px">💵</div><strong>המעטפה עדיין ריקה</strong></div>`}</section>
    `;
  },

  buildTravelTasksSubView(trip) {
    const allTrip = this.tasksList.filter(t => t.category === 'trip' && (!t.tripId || t.tripId === trip.id));
    const openTrip = allTrip.filter(t => !t.done).sort((a, b) => (a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : ((a.dueDate || '9999-99-99') + (a.dueTime || '23:59')).localeCompare((b.dueDate || '9999-99-99') + (b.dueTime || '23:59'))));
    const doneTrip = allTrip.filter(t => t.done).sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || ''));
    return `
      <section class="travel-subhead">
        <button type="button" data-act="travel-view" data-view="hub" class="travel-back-btn">→ ${esc(trip.name)}</button>
        <strong style="font-size:15px">🧳 משימות (${openTrip.length})</strong>
        <div style="display:flex;gap:5px">
          <button type="button" data-act="open-trip-checklist" data-id="${trip.id}" class="btn-soft" style="padding:7px 9px;font-size:12px">📋 צ׳ק-ליסט</button>
          <button type="button" data-act="open-trip-task" class="btn-primary" style="padding:7px 11px;font-size:12px">+ משימה</button>
        </div>
      </section>
      <div class="stack-sm">${openTrip.length ? openTrip.map(t => this.buildTaskRow(t)).join('') : `<div class="card empty-box"><div style="font-size:32px">🧳</div><strong>אין משימות פתוחות לטיול!</strong><button type="button" data-act="open-trip-checklist" data-id="${trip.id}" class="btn-primary" style="margin-top:8px">📋 טען צ׳ק-ליסט טיסה מוכן</button></div>`}</div>
      ${doneTrip.length ? `<section style="margin-top:4px"><button type="button" data-act="toggle-trip-done-tasks" style="font-size:12px;font-weight:800;color:var(--text-3);margin-bottom:8px;display:flex;align-items:center;gap:6px"><span>${this.showTripDoneTasks ? '▾' : '◂'}</span><span>✅ הושלמו (${doneTrip.length})</span></button>${this.showTripDoneTasks ? `<div class="stack-sm">${doneTrip.map(t => this.buildTaskRow(t)).join('')}</div>` : ''}</section>` : ''}
    `;
  },

  buildTripExpenseRow(e) {
    const cat = TRIP_CATEGORIES[e.category] || TRIP_CATEGORIES.other;
    const delta = TravelFinanceEngine.entryDelta(e);
    const payer = USERS[e.paidBy] || (e.paidBy === 'joint' ? { name: 'משותף', avatar: '🏦' } : USERS.ronen);
    let icon = cat.icon, methodTag = '';
    if (e.entryType === 'pool_deposit') { icon = '💵'; methodTag = `הפקדה לקופה • ${payer.avatar} ${payer.name}`; }
    else if (e.entryType === 'pool_refund') { icon = '🏁'; methodTag = e.paidBy === 'joint' ? 'חלוקת עודף 50/50' : `עודף נשמר אצל ${payer.avatar} ${payer.name}`; }
    else if (e.entryType === 'settlement') { icon = '🤝'; methodTag = `העברת התחשבנות • ${payer.avatar} ${payer.name}`; }
    else if (e.paymentMethod === 'shared_pool') methodTag = '💵 מקופת המזומן';
    else if (e.paymentMethod === 'joint_card') methodTag = '🏦 אשראי משותף';
    else if (e.paymentMethod === 'personal_cash') methodTag = `💵 מזומן אישי • ${payer.avatar} ${payer.name}`;
    else methodTag = `💳 אשראי • ${payer.avatar} ${payer.name}`;

    const impact = e.entryType === 'settlement' ? `<span class="badge badge-emerald">🤝 סגירת חשבון</span>`
      : delta > 0 ? `<span class="badge badge-indigo">עדי מחזירה ${formatILS(delta)}</span>`
      : delta < 0 ? `<span class="badge badge-pink">רונן מחזיר ${formatILS(Math.abs(delta))}</span>`
      : e.paymentMethod === 'shared_pool' && e.entryType === 'expense' ? `<span class="badge">💵 מהקופה המשותפת</span>`
      : e.paymentMethod === 'joint_card' ? `<span class="badge">🏦 אשראי משותף</span>`
      : `<span class="badge">ללא החזר</span>`;
    const fxSub = e.currency !== 'ILS' ? `<div class="mono" style="font-size:11px;color:var(--text-2);font-weight:700">${formatForeign(e.foreignCents, e.currency)} <span style="font-size:10px;color:var(--text-3)">(×${formatRateDisplay(e.rateUsed)})</span></div>` : '';

    return `
      <article class="card exp-row">
        <div style="display:flex;align-items:center;gap:11px;min-width:0;flex:1;cursor:pointer" data-act="open-edit-trip-expense" data-id="${e.id}">
          <div class="exp-icon">${icon}</div>
          <div style="min-width:0;flex:1">
            <div style="font-size:14px;font-weight:800" class="truncate">${esc(e.title)}</div>
            <div style="font-size:11px;color:var(--text-2);margin-top:2px">${esc(formatShortHebDate(e.date))} • ${methodTag}</div>
            <div style="margin-top:5px">${impact}</div>
          </div>
        </div>
        <div style="text-align:left;flex-shrink:0;display:flex;flex-direction:column;align-items:flex-end;gap:3px">
          <div class="mono" style="font-size:16px;font-weight:900">${formatILS(e.amountAgorot)}</div>
          ${fxSub}
          <button type="button" data-act="del-trip-expense" data-id="${e.id}" style="font-size:13px;color:var(--text-3)" title="מחק">🗑️</button>
        </div>
      </article>
    `;
  },

  // -----------------------------------------------------------------------
  // משימות + התחשבנות (עם מעקב נקי "🏦 למשותף")
  // -----------------------------------------------------------------------
  buildHomeView() {
    const all = this.tasksList, radar = AlertEngine.getUrgentDeadlineTasks(all), fin = FinanceEngine.computeSummary(this.expensesList), balCopy = this.getPersonalBalanceCopy(fin);
    const q = this.taskFilters.q.trim().toLowerCase();
    const filtered = all.filter(t => {
      if (this.taskFilters.radarOnly && !radar.some(u => u.id === t.id)) return false;
      if (this.taskFilters.who === 'ronen' && !(t.assignee === 'ronen' || t.assignee === 'both')) return false;
      if (this.taskFilters.who === 'adi' && !(t.assignee === 'adi' || t.assignee === 'both')) return false;
      if (this.taskFilters.category !== 'all' && t.category !== this.taskFilters.category) return false;
      if (q && !`${t.title} ${t.notes} ${(t.subtasks || []).map(s => s.title).join(' ')}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const sortG = arr => arr.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      const aKey = (a.dueDate || '9999-99-99') + (a.dueTime || '23:59'), bKey = (b.dueDate || '9999-99-99') + (b.dueTime || '23:59');
      return aKey !== bKey ? aKey.localeCompare(bKey) : (PRIORITIES[b.priority]?.weight || 2) - (PRIORITIES[a.priority]?.weight || 2);
    });
    const gUrgent = sortG(filtered.filter(t => { const c = AlertEngine.classifyTask(t); return c === 'overdue' || c === 'today'; }));
    const gWeek = sortG(filtered.filter(t => AlertEngine.classifyTask(t) === 'week'));
    const gLater = sortG(filtered.filter(t => AlertEngine.classifyTask(t) === 'later'));
    const gDone = filtered.filter(t => t.done).sort((a, b) => (b.completedAt || '').localeCompare(a.completedAt || ''));
    const radarClass = radar.some(t => AlertEngine.classifyTask(t) === 'overdue') ? 'radar-overdue' : radar.length ? 'radar-soon' : 'radar-calm';
    const nextU = radar[0];

    return `
      <section class="bento-grid">
        <button type="button" data-act="toggle-radar-filter" class="card bento-card ${radarClass} ${this.taskFilters.radarOnly ? 'ring-active' : ''}">
          <div class="bento-top"><span>🔔 דדליינים קרובים</span><span class="mono">${radar.length}</span></div>
          <div class="bento-val truncate">${radar.length ? `${radar.length} מתקרבים` : 'הכל רגוע ✨'}</div>
          <div class="bento-sub truncate">${nextU ? `${formatShortHebDate(nextU.dueDate)}${nextU.dueTime ? ' ' + nextU.dueTime : ''} • ${esc(nextU.title)}` : 'אין דדליינים ב-3 ימים הקרובים'}</div>
        </button>
        <button type="button" data-act="tab" data-tab="wallet" class="card bento-card">
          <div class="bento-top"><span>💸 מאזן החזרים</span><span style="color:var(--indigo)">לארנק ←</span></div>
          <div class="bento-val mono truncate" style="${fin.balanceAgorot === 0 ? 'color:var(--emerald)' : ''}">${esc(balCopy.shortText)}</div>
          <div class="bento-sub truncate">${fin.openPersonal.length ? `${fin.openPersonal.length} הוצאות פתוחות` : 'אין חובות פתוחים'}</div>
        </button>
      </section>
      <section class="stack-sm">
        <div class="compact-filter">
          <div class="seg-bar">
            <button type="button" data-act="filter-who" data-val="all" class="${this.taskFilters.who === 'all' ? 'active' : ''}">הכל</button>
            <button type="button" data-act="filter-who" data-val="ronen" class="${this.taskFilters.who === 'ronen' ? 'active' : ''}">👨🏻‍💻 רונן</button>
            <button type="button" data-act="filter-who" data-val="adi" class="${this.taskFilters.who === 'adi' ? 'active' : ''}">👩🏻‍🦰 עדי</button>
          </div>
          <div style="display:flex;align-items:center;gap:6px">
            <select id="home-cat-select" class="cat-select" aria-label="סנן לפי נושא">
              <option value="all" ${this.taskFilters.category === 'all' ? 'selected' : ''}>כל הנושאים</option>
              ${Object.values(CATEGORIES).map(c => `<option value="${c.id}" ${this.taskFilters.category === c.id ? 'selected' : ''}>${c.icon} ${c.label}</option>`).join('')}
            </select>
            <button type="button" data-act="toggle-search" class="icon-btn" style="${this.showSearchBar || this.taskFilters.q ? 'border-color:var(--indigo);color:var(--indigo)' : ''}" title="חיפוש">🔍</button>
          </div>
        </div>
        ${this.showSearchBar || this.taskFilters.q ? `<input type="search" id="home-search-input" value="${esc(this.taskFilters.q)}" placeholder="🔍 חפש לפי מילה, הערה או שלב..." class="field field-sm" />` : ''}
      </section>
      <div class="stack-md">
        ${this.buildTaskGroup('🔥 באיחור והיום', gUrgent, 'var(--rose)')}
        ${this.buildTaskGroup('📅 7 ימים קרובים', gWeek, 'var(--amber)')}
        ${this.buildTaskGroup('📌 בהמשך / ללא דדליין', gLater, 'var(--text-2)')}
        ${!gUrgent.length && !gWeek.length && !gLater.length ? `<div class="card empty-box"><div style="font-size:32px">🎉</div><strong style="font-size:15px">הלוח נקי!</strong><span style="font-size:12px;color:var(--text-2)">אין משימות פתוחות תחת הסינון הנוכחי.</span></div>` : ''}
        ${gDone.length ? `<section><button type="button" data-act="toggle-done-section" style="font-size:12px;font-weight:800;color:var(--text-3);margin-bottom:8px;display:flex;align-items:center;gap:6px"><span>${this.showDoneSection ? '▾' : '◂'}</span><span>✅ הושלמו (${gDone.length})</span></button>${this.showDoneSection ? `<div class="stack-sm">${gDone.map(t => this.buildTaskRow(t)).join('')}</div>` : ''}</section>` : ''}
      </div>
    `;
  },

  buildTaskGroup(heading, tasks, color) {
    if (!tasks.length) return '';
    return `<section><div class="group-head" style="color:${color}"><span>${heading}</span><span class="mono" style="color:var(--text-3)">${tasks.length}</span></div><div class="stack-sm">${tasks.map(t => this.buildTaskRow(t)).join('')}</div></section>`;
  },

  buildTaskRow(t) {
    const open = this.expandedTaskId === t.id, cat = CATEGORIES[t.category] || CATEGORIES.other, own = USERS[t.assignee] || USERS.both;
    const bucket = AlertEngine.classifyTask(t), subs = t.subtasks || [], subsDone = subs.filter(s => s.done).length;
    const dateCls = bucket === 'overdue' ? 'badge-overdue' : bucket === 'today' ? 'badge-today' : '', href = safeUrl(t.link);
    const timeBadge = (t.dueDate || t.dueTime) ? `<span class="badge ${dateCls}">📅 ${t.dueDate ? esc(formatShortHebDate(t.dueDate)) : ''}${t.dueTime ? (t.dueDate ? ' • ⏰ ' : '⏰ ') + esc(t.dueTime) : ''}</span>` : '';

    return `
      <div class="swipe-wrap">
        <div class="swipe-bg" aria-hidden="true"><span class="sw-lbl-snooze">⏰ למחר</span><span class="sw-lbl-done">✓ בוצע</span></div>
        <article class="card task-card ${t.done ? 'is-done' : ''} ${t.pinned && !t.done ? 'is-pinned' : ''}" data-swipe-id="${t.id}">
          <div class="task-main">
            <button type="button" data-act="toggle-task" data-id="${t.id}" class="check-circle ${t.done ? 'checked' : (t.priority === 'urgent' ? 'urgent' : '')}" aria-label="סמן בוצע">✓</button>
            <div class="task-body" data-act="expand-task" data-id="${t.id}">
              <div class="task-title ${t.done ? 'done-text' : ''}">${t.pinned ? '<span>📌</span>' : ''}${t.priority === 'urgent' && !t.done ? '<span>🔥</span>' : ''}<span class="truncate">${esc(t.title)}</span></div>
              <div class="task-meta"><span>${cat.icon} ${cat.label}</span>${timeBadge}${subs.length ? `<span class="badge mono">✓ ${subsDone}/${subs.length}</span>` : ''}${t.estimatedBudget > 0 ? `<span class="mono" style="color:var(--emerald);font-weight:800">₪${t.estimatedBudget.toLocaleString()}</span>` : ''}${t.reaction ? `<span>${esc(t.reaction)}</span>` : ''}</div>
            </div>
            <div style="display:flex;align-items:center;gap:4px;flex-shrink:0"><span class="avatar-circle" title="${own.name}">${own.avatar}</span><button type="button" data-act="expand-task" data-id="${t.id}" style="width:28px;height:28px;color:var(--text-3);font-size:12px">${open ? '▴' : '▾'}</button></div>
          </div>
          ${open ? `
            <div class="task-drawer">
              ${t.notes ? `<div style="font-size:12px;color:var(--text-2);white-space:pre-wrap;line-height:1.5">📝 ${esc(t.notes)}</div>` : ''}
              ${href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" style="font-size:12px;font-weight:800;color:var(--indigo)">🔗 פתח קישור מצורף ↗</a>` : ''}
              <div class="stack-sm">
                ${subs.map(s => `<div class="sub-row"><label><input type="checkbox" data-act="toggle-sub" data-id="${t.id}" data-sub="${s.id}" ${s.done ? 'checked' : ''} /><span style="${s.done ? 'text-decoration:line-through;color:var(--text-3)' : 'font-weight:600'}">${esc(s.title)}</span></label><button type="button" data-act="del-sub" data-id="${t.id}" data-sub="${s.id}" style="color:var(--text-3);padding:2px 6px">✕</button></div>`).join('')}
                <form data-sub-form="${t.id}" style="display:flex;gap:6px"><input type="text" id="sub-input-${t.id}" placeholder="הוסף שלב ולחץ Enter..." class="field field-sm" style="flex:1" /><button type="submit" class="btn-primary" style="padding:7px 12px;font-size:12px">+ שלב</button></form>
              </div>
              <div class="action-bar">
                <div style="display:flex;flex-wrap:wrap;gap:5px">
                  ${t.dueDate ? `<button type="button" data-act="ics-single" data-id="${t.id}" class="mini-act indigo">🔔 ליומן <bdi dir="ltr" class="ltr-tok">(.ics)</bdi></button><button type="button" data-act="gcal-single" data-id="${t.id}" class="mini-act">🗓️ <bdi dir="ltr" class="ltr-tok">Google</bdi></button>` : ''}
                  ${!t.done ? `<button type="button" data-act="snooze-task" data-id="${t.id}" class="mini-act">⏰ למחר</button>` : ''}
                  <button type="button" data-act="task-to-expense" data-id="${t.id}" class="mini-act emerald">💸 הוצאה</button>
                  <button type="button" data-act="react-task" data-id="${t.id}" class="mini-act">${t.reaction || '❤️'}</button>
                </div>
                <div style="display:flex;gap:5px">
                  <button type="button" data-act="pin-task" data-id="${t.id}" class="mini-act" title="נעיצה">${t.pinned ? '📌' : '📍'}</button>
                  <button type="button" data-act="open-edit-task" data-id="${t.id}" class="mini-act indigo">✏️ ערוך</button>
                  <button type="button" data-act="wa-single" data-id="${t.id}" class="mini-act" title="שלח לוואטסאפ">📲</button>
                  <button type="button" data-act="del-task" data-id="${t.id}" class="mini-act rose" title="מחק">🗑️</button>
                </div>
              </div>
            </div>
          ` : ''}
        </article>
      </div>
    `;
  },

  buildWalletView() {
    const all = this.expensesList, fin = FinanceEngine.computeSummary(all), balCopy = this.getPersonalBalanceCopy(fin);
    const toJointTxt = this.formatToJointBadgeText(fin);
    const heroCls = fin.balanceAgorot === 0 ? 'hero-balanced' : fin.balanceAgorot > 0 ? 'hero-ronen-owed' : 'hero-adi-owed';
    const jointList = all.filter(e => e.paymentMethod === 'joint_card' && e.splitType !== 'settlement' && !FinanceEngine.isToJointType(e));
    const totalCat = Object.values(fin.byCategory).reduce((a, b) => a + b, 0) || 1;
    const cats = Object.entries(fin.byCategory).sort((a, b) => b[1] - a[1]);

    let listContent = '';
    if (this.walletTab === 'open') {
      listContent = `
        ${fin.openPersonal.length ? `<div class="stack-sm"><div class="group-head" style="color:var(--indigo)"><span>💳 הוצאות פתוחות שמחושבות במאזן הנוכחי</span><span class="mono" style="color:var(--text-3)">${fin.openPersonal.length}</span></div>${fin.openPersonal.map(e => this.buildExpenseRow(e)).join('')}</div>`
          : `<div class="card empty-box"><div style="font-size:32px">🤝</div><strong>הכל מאוזן!</strong><span style="font-size:12px;color:var(--text-2)">שילמת משהו מהכרטיס האישי במקום מהמשותף? לחץ "+ הוצאה" למעלה.</span></div>`}
        ${fin.openToJoint.length ? `<div class="stack-sm" style="margin-top:4px"><div class="group-head" style="color:var(--teal)"><span>🏦 ממתין להעברה לחשבון המשותף</span><span class="mono" style="color:var(--text-3)">${fin.openToJoint.length}</span></div>${fin.openToJoint.map(e => this.buildExpenseRow(e)).join('')}</div>` : ''}
        ${(fin.settledPersonal.length || fin.settledToJoint.length) ? `
          <section style="margin-top:6px">
            <button type="button" data-act="toggle-settled-history" style="font-size:12px;font-weight:800;color:var(--text-3);margin-bottom:8px;display:flex;align-items:center;gap:6px">
              <span>${this.showSettledHistory ? '▾' : '◂'}</span>
              <span>📜 התחשבנויות והעברות שנסגרו (${fin.settledPersonal.length + fin.settledToJoint.length})</span>
            </button>
            ${this.showSettledHistory ? `<div class="stack-sm" style="opacity:0.78">${[...fin.settledPersonal, ...fin.settledToJoint].sort((a, b) => (b.date + b.updatedAt).localeCompare(a.date + a.updatedAt)).map(e => this.buildExpenseRow(e)).join('')}</div>` : ''}
          </section>
        ` : ''}
      `;
    } else if (this.walletTab === 'joint') {
      listContent = jointList.length
        ? `<div class="stack-sm">${jointList.map(e => this.buildExpenseRow(e)).join('')}</div>`
        : `<div class="card empty-box"><div style="font-size:32px">🏦</div><strong>אין עדיין הוצאות באשראי משותף</strong><span style="font-size:12px;color:var(--text-2)">אפשר לתעד כאן הוצאות מהמשותף למעקב תקציב — הן לא נכנסות לחישוב ההחזרים.</span></div>`;
    } else {
      listContent = all.length ? `<div class="stack-sm">${all.map(e => this.buildExpenseRow(e)).join('')}</div>` : `<div class="card empty-box"><div style="font-size:32px">💳</div><strong>אין עדיין תנועות</strong></div>`;
    }

    return `
      <section class="hero-wallet ${heroCls}">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px">
          <div style="min-width:0;flex:1">
            <div style="font-size:13px;font-weight:800;opacity:.95">${esc(balCopy.headline)}</div>
            <div class="mono" style="font-size:32px;font-weight:900;margin-top:2px;line-height:1.1">${fin.balanceAgorot === 0 ? '₪0' : formatILS(Math.abs(fin.balanceAgorot))}</div>
            ${toJointTxt ? `<button type="button" data-act="open-sheet" data-sheet="settle-joint" class="to-joint-pill truncate" title="לחץ לאישור העברה למשותף">${esc(toJointTxt)} ›</button>` : ''}
            <div style="font-size:11px;opacity:.85;margin-top:4px">${fin.balanceAgorot === 0 ? 'אין חובות פתוחים ביניכם כרגע' : `מבוסס על ${fin.openPersonal.length} תנועות אישיות פתוחות (לא כולל אשראי משותף)`}</div>
          </div>
          <button type="button" data-act="open-quick" data-mode="expense" style="background:#fff;color:#0f172a;padding:10px 14px;border-radius:14px;font-size:13px;font-weight:900;flex-shrink:0;box-shadow:0 4px 12px rgba(0,0,0,0.15)">+ הוצאה</button>
        </div>
        ${fin.balanceAgorot !== 0 ? `<div class="grid-2"><button type="button" data-act="open-sheet" data-sheet="settle" style="background:rgba(255,255,255,0.22);color:#fff;padding:10px;border-radius:12px;font-size:12px;font-weight:800">🤝 סגור חשבון</button><button type="button" data-act="wa-send-balance" style="background:#10b981;color:#fff;padding:10px;border-radius:12px;font-size:12px;font-weight:800">📲 שלח פירוט לביט</button></div>` : ''}
        <div class="hero-stats">
          <div class="hero-stat-box">👨🏻‍💻 אישי רונן<strong class="mono">${formatILS(fin.personalRonenAgorot)}</strong></div>
          <div class="hero-stat-box">👩🏻‍🦰 אישי עדי<strong class="mono">${formatILS(fin.personalAdiAgorot)}</strong></div>
          <div class="hero-stat-box">🏦 משותף<strong class="mono">${formatILS(fin.jointCardAgorot)}</strong></div>
        </div>
      </section>

      <section style="display:flex;justify-content:space-between;align-items:center;gap:8px">
        <div class="seg-bar grid-cols-3">
          <button type="button" data-act="wallet-tab" data-val="open" class="${this.walletTab === 'open' ? 'active-indigo' : ''}">💳 להתחשבנות</button>
          <button type="button" data-act="wallet-tab" data-val="joint" class="${this.walletTab === 'joint' ? 'active-indigo' : ''}">🏦 משותף</button>
          <button type="button" data-act="wallet-tab" data-val="all" class="${this.walletTab === 'all' ? 'active-indigo' : ''}">📜 הכל</button>
        </div>
      </section>

      ${listContent}

      ${cats.length ? `<section class="card" style="padding:14px;display:flex;flex-direction:column;gap:8px"><div style="display:flex;justify-content:space-between;font-size:12px"><strong>📊 סיכום הוצאות לפי נושא</strong><span class="mono" style="color:var(--text-2);font-weight:700">החודש: ${formatILS(fin.thisMonthTotalAgorot)}</span></div><div class="cat-bar">${cats.map(([cid, v]) => `<div style="width:${(v / totalCat) * 100}%;background:${(CATEGORIES[cid] || CATEGORIES.other).color}"></div>`).join('')}</div><div style="display:flex;flex-wrap:wrap;gap:6px 12px;font-size:11px;color:var(--text-2)">${cats.map(([cid, v]) => { const c = CATEGORIES[cid] || CATEGORIES.other; return `<span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${c.color};margin-left:4px"></span>${c.icon} ${c.label}: <strong class="mono" style="color:var(--text-1)">${formatILS(v)}</strong></span>`; }).join('')}</div></section>` : ''}
    `;
  },

  buildExpenseRow(e) {
    const cat = CATEGORIES[e.category] || CATEGORIES.other;
    const delta = FinanceEngine.expenseDelta(e);
    const isSet = e.splitType === 'settlement', isToJoint = e.splitType === 'to_joint', isJointTr = e.splitType === 'joint_transfer';
    const payer = USERS[e.paidBy] || USERS.ronen;

    const impact = isToJoint ? `<span class="badge badge-today">🏦 להעברה למשותף (${payer.name})</span>`
      : isJointTr ? `<span class="badge badge-emerald">✅ הועבר למשותף (${payer.name})</span>`
      : isSet ? `<span class="badge badge-emerald">🤝 העברה לסגירת חשבון</span>`
      : e.paymentMethod === 'joint_card' ? `<span class="badge">🏦 אשראי משותף</span>`
      : delta > 0 ? `<span class="badge badge-indigo">עדי מחזירה ${formatILS(delta)}</span>`
      : delta < 0 ? `<span class="badge badge-pink">רונן מחזיר ${formatILS(Math.abs(delta))}</span>`
      : `<span class="badge">ללא החזר</span>`;

    const splitLbl = (isSet || isToJoint || isJointTr || e.paymentMethod === 'joint_card') ? ''
      : e.splitType === 'equal' ? 'חצי-חצי' : e.splitType === 'for_other' ? `הכל על ${e.paidBy === 'ronen' ? 'עדי' : 'רונן'}` : 'מותאם';
    const icon = isToJoint ? '📥' : isJointTr ? '🏦' : isSet ? '🤝' : cat.icon;

    return `
      <article class="card exp-row">
        <div style="display:flex;align-items:center;gap:11px;min-width:0;flex:1;cursor:pointer" data-act="open-edit-expense" data-id="${e.id}">
          <div class="exp-icon">${icon}</div>
          <div style="min-width:0;flex:1">
            <div style="font-size:14px;font-weight:800" class="truncate">${esc(e.title)}</div>
            <div style="font-size:11px;color:var(--text-2);margin-top:2px">${esc(formatShortHebDate(e.date))} • ${isToJoint ? 'התקבל אצל' : isJointTr ? 'הועבר ע״י' : 'שילם/ה'}: ${payer.avatar} ${payer.name}${splitLbl ? ' • ' + splitLbl : ''}</div>
            <div style="margin-top:5px">${impact}</div>
          </div>
        </div>
        <div style="text-align:left;flex-shrink:0;display:flex;flex-direction:column;align-items:flex-end;gap:4px">
          <div class="mono" style="font-size:16px;font-weight:900">${formatILS(e.amountAgorot)}</div>
          ${e.currency !== 'ILS' ? `<div class="mono" style="font-size:10px;color:var(--text-3)">${e.originalAmount} ${e.currency}</div>` : ''}
          <button type="button" data-act="del-expense" data-id="${e.id}" style="font-size:13px;color:var(--text-3)" title="מחק">🗑️</button>
        </div>
      </article>
    `;
  },

  // -----------------------------------------------------------------------
  // לוח שנה משותף היברידי v6.2 (קווים מחוברים + קו שעה רחב + גובה מצומצם)
  // -----------------------------------------------------------------------
  buildCalendarView() {
    const surfCls = this.calSurfaceClass;
    const anchorDate = parseLocalDate(this.calAnchorDate) || new Date();
    const curWeekSun = CalendarEngine.getWeekStartISO(todayISO(0));
    const viewWeekSun = CalendarEngine.getWeekStartISO(this.calAnchorDate);
    const isCurrentPeriod = this.calViewMode === 'week'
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

    const headerLabel = this.calViewMode === 'week'
      ? (() => {
        const days = CalendarEngine.getWeekDays(this.calAnchorDate);
        const d0 = days[0], d6 = days[6];
        return d0.month === d6.month
          ? `${HEB_MONTHS[d0.month]} ${d0.year}`
          : `${HEB_MONTHS[d0.month]} – ${HEB_MONTHS[d6.month]} ${d6.year}`;
      })()
      : `${HEB_MONTHS[anchorDate.getMonth()]} ${anchorDate.getFullYear()}`;

    const bodyGridHtml = this.calViewMode === 'month'
      ? this.buildCalendarMonthGrid(anchorDate.getFullYear(), anchorDate.getMonth(), visibleEvents, trips, visibleTasks)
      : this.buildCalendarWeekGrid(visibleEvents, trips, visibleTasks, whoFilter, { compact: false });

    return `
      ${this.buildTileVoiceBanner()}
      <section class="cal-topbar">
        <button type="button" data-act="cal-toggle-mode" class="cal-month-btn" title="לחץ למעבר בין תצוגת שבוע לחודש מלא">
          <span>🗓️ ${esc(headerLabel)}</span>
          <span style="font-size:12px;color:var(--indigo);font-weight:800">${this.calViewMode === 'week' ? 'חודש ▾' : 'שבוע ▴'}</span>
        </button>
        <div class="cal-nav-group">
          ${!isCurrentPeriod ? `<button type="button" data-act="cal-today" class="mini-act indigo">↩️ היום</button>` : ''}
          <button type="button" data-act="cal-nav" data-dir="-1" class="icon-btn" title="קודם">›</button>
          <button type="button" data-act="cal-nav" data-dir="1" class="icon-btn" title="הבא">‹</button>
          <button type="button" data-act="open-work-schedule" class="mini-act" title="עריכת שעות עבודה ופסי LED">🕒 משמרות</button>
          <button type="button" data-act="tile-voice" data-vmode="tile-cal" class="icon-btn ${avMode === 'tile-cal' ? 'is-listening' : ''}" title="הקרא אירוע ללוח">${avMode === 'tile-cal' ? '⏹️' : '🎤'}</button>
        </div>
      </section>

      <section style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
        <div class="seg-bar">
          <button type="button" data-act="cal-filter-who" data-val="all" class="${whoFilter === 'all' ? 'active' : ''}">הכל</button>
          <button type="button" data-act="cal-filter-who" data-val="ronen" class="${whoFilter === 'ronen' ? 'active' : ''}">🔵 רונן</button>
          <button type="button" data-act="cal-filter-who" data-val="adi" class="${whoFilter === 'adi' ? 'active' : ''}">🩷 עדי</button>
          <button type="button" data-act="cal-filter-who" data-val="both" class="${whoFilter === 'both' ? 'active' : ''}">🟣 שנינו</button>
        </div>
        <div style="display:flex;align-items:center;gap:5px">
          <button type="button" data-act="cal-toggle-tasks" class="chip ${this.calOpts.showTasks ? 'active-indigo' : ''}" style="padding:5px 9px;font-size:11px">📌 משימות</button>
          <button type="button" data-act="open-cal-event" class="btn-primary" style="padding:6px 11px;font-size:12px">+ אירוע</button>
        </div>
      </section>

      <section id="cal-swipe-area" class="card cal-shell ${surfCls}">
        ${bodyGridHtml}
      </section>

      ${this.buildCalendarDayDetailCard(this.calSelectedDate, visibleEvents, trips, visibleTasks)}
    `;
  },

  buildCalendarWeekGrid(visibleEvents, trips, visibleTasks, whoFilter, opts = {}) {
    const compact = Boolean(opts.compact);
    const selDate = opts.selectedDateOverride || this.calSelectedDate;
    const days = CalendarEngine.getWeekDays(this.calAnchorDate);
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const showNowLine = nowMin >= CAL_START_MIN && nowMin <= CAL_END_MIN;
    const nowPct = showNowLine ? CalendarEngine.minToPct(nowMin) : 0;
    const hasTodayInWeek = days.some(d => d.isToday);

    const showRonenLed = (whoFilter === 'all' || whoFilter === 'ronen' || whoFilter === 'both') && this.workSchedules.ronen?.enabled;
    const showAdiLed = (whoFilter === 'all' || whoFilter === 'adi' || whoFilter === 'both') && this.workSchedules.adi?.enabled;

    const allDayByDay = days.map(d => {
      const pills = [];
      for (const tr of CalendarEngine.tripsOnDate(trips, d.iso)) {
        pills.push({ kind: 'trip', id: tr.id, who: 'trip', label: `✈️ ${tr.name}` });
      }
      for (const ev of visibleEvents) {
        if (CalendarEngine.occursOnDate(ev, d.iso) && (ev.allDay || !ev.startTime || ev.endDate > ev.date)) {
          pills.push({ kind: 'event', id: ev.id, who: ev.who, label: ev.title });
        }
      }
      for (const t of visibleTasks) {
        if (t.dueDate === d.iso && !t.dueTime) {
          pills.push({ kind: 'task', id: t.id, who: 'task', label: `📌 ${t.title}` });
        }
      }
      return pills;
    });
    const hasAnyAllDay = allDayByDay.some(arr => arr.length > 0);
    const maxAllDay = compact ? 1 : 2;

    const headHtml = `
      <div class="cal-week-head ${compact ? 'is-compact' : ''}">
        <div style="font-size:9px;font-weight:800;color:var(--cal-text-3);text-align:center">שעה</div>
        ${days.map(d => `
          <button type="button" data-act="cal-select-day" data-date="${d.iso}" class="cal-day-hd ${d.isToday ? 'is-today' : ''} ${selDate === d.iso ? 'is-selected' : ''}">
            <span class="dow">${d.dowShort}</span>
            <span class="dom mono">${d.dayNum}</span>
          </button>
        `).join('')}
      </div>
    `;

    const allDayHtml = hasAnyAllDay ? `
      <div class="cal-allday-row">
        <div style="font-size:9px;font-weight:800;color:var(--cal-text-3);display:flex;align-items:center;justify-content:center">יום</div>
        ${allDayByDay.map((pills, idx) => `
          <div class="cal-allday-cell" data-act="cal-select-day" data-date="${days[idx].iso}">
            ${pills.slice(0, maxAllDay).map(p => `<button type="button" data-act="${p.kind === 'event' ? 'open-cal-event' : p.kind === 'task' ? 'open-edit-task' : 'open-trip-view'}" data-id="${p.id}" class="cal-allday-pill who-${p.who}">${esc(p.label)}</button>`).join('')}
            ${pills.length > maxAllDay ? `<span style="font-size:9px;font-weight:800;color:var(--cal-text-3);text-align:center">+${pills.length - maxAllDay}</span>` : ''}
          </div>
        `).join('')}
      </div>
    ` : '';

    const anchorAxisHtml = `
      <div class="cal-anchor-axis">
        ${CAL_ANCHORS.map(a => `<span class="cal-anchor-lbl mono" style="top:${CalendarEngine.minToPct(a.min)}%">${a.short}</span>`).join('')}
      </div>
    `;
    const anchorLinesHtml = CAL_ANCHORS.map(a => `<div class="cal-anchor-line" style="top:${CalendarEngine.minToPct(a.min)}%"></div>`).join('');
    const globalNowHtml = (showNowLine && hasTodayInWeek)
      ? `<div class="cal-now-global" style="top:${nowPct}%"></div>`
      : '';

    const colsHtml = days.map(d => {
      const rLeds = showRonenLed ? CalendarEngine.getWorkLedBlocks(this.workSchedules.ronen, d.dow) : [];
      const aLeds = showAdiLed ? CalendarEngine.getWorkLedBlocks(this.workSchedules.adi, d.dow) : [];

      const timedItems = [];
      for (const ev of visibleEvents) {
        if (!CalendarEngine.occursOnDate(ev, d.iso)) continue;
        if (ev.allDay || !ev.startTime || ev.endDate > ev.date) continue;
        const sm = timeToMin(ev.startTime);
        if (sm === null) continue;
        const em = timeToMin(ev.endTime) ?? (sm + 60);
        timedItems.push({ kind: 'event', id: ev.id, title: ev.title, who: ev.who, startTime: ev.startTime, startMin: sm, endMin: Math.max(sm + 30, em) });
      }
      for (const t of visibleTasks) {
        if (t.dueDate === d.iso && t.dueTime) {
          const sm = timeToMin(t.dueTime);
          if (sm !== null) timedItems.push({ kind: 'task', id: t.id, title: `📌 ${t.title}`, who: 'task', startTime: t.dueTime, startMin: sm, endMin: sm + 45 });
        }
      }
      const laid = CalendarEngine.layoutDayEvents(timedItems);

      return `
        <div class="cal-day-col ${d.isToday ? 'is-today' : ''} ${selDate === d.iso ? 'is-selected' : ''}" data-act="cal-select-day" data-date="${d.iso}">
          ${rLeds.map(b => `<div class="cal-led led-ronen" style="top:${b.topPct}%;height:${b.heightPct}%" title="רונן ${b.start}–${b.end}"></div>`).join('')}
          ${aLeds.map(b => `<div class="cal-led led-adi" style="top:${b.topPct}%;height:${b.heightPct}%" title="עדי ${b.start}–${b.end}"></div>`).join('')}
          ${d.isToday && showNowLine ? `<div class="cal-now-line" style="top:${nowPct}%"></div>` : ''}
          <div class="cal-events-lane">
            ${laid.map(it => {
              const wPct = +(100 / it.totalCols).toFixed(2);
              const rPct = +(it.col * wPct).toFixed(2);
              return `<button type="button" data-act="${it.kind === 'event' ? 'open-cal-event' : 'open-edit-task'}" data-id="${it.id}" class="cal-ev-block who-${it.who}" style="top:${it.topPct}%;height:${it.heightPct}%;right:${rPct}%;width:calc(${wPct}% - 1px)" title="${esc(it.startTime + ' ' + it.title)}">
                <span class="truncate" style="width:100%">${esc(it.title)}</span>
              </button>`;
            }).join('')}
          </div>
        </div>
      `;
    }).join('');

    return `
      ${headHtml}
      ${allDayHtml}
      <div class="cal-grid-wrap ${compact ? 'is-compact' : ''}">
        ${anchorLinesHtml}
        ${globalNowHtml}
        ${anchorAxisHtml}
        ${colsHtml}
      </div>
      ${compact ? '' : `
        <div class="cal-legend">
          <span><span class="cal-legend-swatch" style="background:var(--cal-led-ronen)"></span>עבודה רונן &nbsp; <span class="cal-legend-swatch" style="background:var(--cal-led-adi)"></span>עבודה עדי</span>
          <span>החלק ימינה/שמאלה למעבר שבוע</span>
        </div>
      `}
    `;
  },

  buildCalendarMonthGrid(year, month, visibleEvents, trips, visibleTasks) {
    const cells = CalendarEngine.getMonthGrid(year, month);
    return `
      <div class="cal-month-grid">
        ${HEB_DOW_SHORT.map(d => `<div class="cal-month-dow">${d}</div>`).join('')}
        ${cells.map(c => {
          const dayEvs = visibleEvents.filter(ev => CalendarEngine.occursOnDate(ev, c.iso));
          const hasTrip = CalendarEngine.tripsOnDate(trips, c.iso).length > 0;
          const hasTask = visibleTasks.some(t => t.dueDate === c.iso);
          const dots = [];
          if (dayEvs.some(e => e.who === 'ronen')) dots.push('<span class="cal-dot cal-dot-ronen"></span>');
          if (dayEvs.some(e => e.who === 'adi')) dots.push('<span class="cal-dot cal-dot-adi"></span>');
          if (dayEvs.some(e => e.who === 'both')) dots.push('<span class="cal-dot cal-dot-both"></span>');
          if (hasTask && dots.length < 3) dots.push('<span class="cal-dot" style="background:#f59e0b"></span>');
          return `
            <button type="button" data-act="cal-select-day" data-date="${c.iso}" class="cal-month-cell ${c.inMonth ? '' : 'is-out'} ${c.isToday ? 'is-today' : ''} ${this.calSelectedDate === c.iso ? 'is-selected' : ''} ${hasTrip ? 'has-trip' : ''}">
              <span class="mono" style="font-size:12px;font-weight:800">${c.dayNum}</span>
              <span class="hub-cal-dots">${dots.join('')}${dayEvs.length > 3 ? `<span style="font-size:8px;font-weight:900;opacity:.8">+</span>` : ''}</span>
            </button>
          `;
        }).join('')}
      </div>
      <div class="cal-legend">
        <span>🔵 רונן &nbsp; 🩷 עדי &nbsp; 🟣 שנינו &nbsp; 🩵 טיול</span>
        <button type="button" data-act="cal-jump-week-of-selected" style="color:var(--indigo);font-weight:900;font-size:11px">פתח שבוע של היום הנבחר ←</button>
      </div>
    `;
  },

  buildCalendarDayDetailCard(dateIso, visibleEvents, trips, visibleTasks) {
    const dObj = parseLocalDate(dateIso) || new Date();
    const dow = dObj.getDay();
    const niceDate = `יום ${HEB_DOW_FULL[dow]} • ${dObj.getDate()}/${dObj.getMonth() + 1} (${formatShortHebDate(dateIso)})`;
    const dayTrips = CalendarEngine.tripsOnDate(trips, dateIso);
    const dayEvs = visibleEvents.filter(ev => CalendarEngine.occursOnDate(ev, dateIso));
    const dayTasks = visibleTasks.filter(t => t.dueDate === dateIso);
    const rShifts = this.workSchedules.ronen?.enabled ? (this.workSchedules.ronen.days?.[dow] || []) : [];
    const aShifts = this.workSchedules.adi?.enabled ? (this.workSchedules.adi.days?.[dow] || []) : [];

    return `
      <section class="card" style="padding:12px;display:flex;flex-direction:column;gap:8px">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
          <div>
            <strong style="font-size:14px">${esc(niceDate)}</strong>
            <div style="font-size:11px;color:var(--text-2);margin-top:2px">
              ${rShifts.length ? `🔵 רונן: ${rShifts.map(s => `${s.start}–${s.end}`).join(', ')}` : '🔵 רונן: חופש'} &nbsp;|&nbsp;
              ${aShifts.length ? `🩷 עדי: ${aShifts.map(s => `${s.start}–${s.end}`).join(', ')}` : '🩷 עדי: חופש'}
            </div>
          </div>
          <button type="button" data-act="open-cal-event" data-date="${esc(dateIso)}" class="mini-act indigo">+ ליום זה</button>
        </div>

        ${dayTrips.map(tr => `
          <div class="peek-item" style="border-right:3px solid var(--teal);cursor:pointer" data-act="open-trip-view" data-id="${tr.id}">
            <span style="font-weight:800">✈️ טיול: ${esc(tr.name)}</span>
            <span class="badge badge-emerald">למסך הטיול ←</span>
          </div>
        `).join('')}

        ${dayEvs.length ? dayEvs.map(ev => {
          const cat = CAL_CATEGORIES[ev.category] || CAL_CATEGORIES.other;
          const whoDot = ev.who === 'ronen' ? '🔵' : ev.who === 'adi' ? '🩷' : '🟣';
          const tmTxt = ev.allDay ? 'כל היום' : `${ev.startTime}${ev.endTime ? '–' + ev.endTime : ''}`;
          return `
            <div class="peek-item" style="flex-direction:column;align-items:stretch;gap:6px">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
                <div style="min-width:0;flex:1;cursor:pointer" data-act="open-cal-event" data-id="${ev.id}">
                  <div style="font-weight:800" class="truncate">${whoDot} ${cat.icon} ${esc(ev.title)}</div>
                  <div style="font-size:11px;color:var(--text-2);margin-top:1px">${esc(tmTxt)}${ev.location ? ' • 📍 ' + esc(ev.location) : ''}${ev.endDate > ev.date ? ` • עד ${esc(formatShortHebDate(ev.endDate))}` : ''}</div>
                </div>
                <div class="peek-act-wrap">
                  <button type="button" data-act="ics-event" data-id="${ev.id}" class="peek-act-btn" title="ייצוא ליומן (.ics)">🔔</button>
                  <button type="button" data-act="gcal-event" data-id="${ev.id}" class="peek-act-btn" title="Google Calendar">🗓️</button>
                  <button type="button" data-act="del-event" data-id="${ev.id}" class="peek-act-btn is-del" title="מחק אירוע">🗑️</button>
                </div>
              </div>
              ${ev.notes ? `<div style="font-size:11px;color:var(--text-2);white-space:pre-wrap;line-height:1.4">📝 ${esc(ev.notes)}</div>` : ''}
            </div>
          `;
        }).join('') : ''}

        ${dayTasks.map(t => `
          <div class="peek-item" style="border-right:3px solid var(--amber);cursor:pointer" data-act="open-edit-task" data-id="${t.id}">
            <span class="truncate" style="font-weight:700">📌 ${esc(t.title)}</span>
            <span class="badge">${t.dueTime ? esc(t.dueTime) : 'משימה'}</span>
          </div>
        `).join('')}

        ${!dayTrips.length && !dayEvs.length && !dayTasks.length ? `
          <div style="text-align:center;font-size:12px;color:var(--text-3);padding:8px 4px">יום פנוי לתיאום ✨</div>
        ` : ''}
      </section>
    `;
  }
};
