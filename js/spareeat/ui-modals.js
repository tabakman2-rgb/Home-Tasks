// Pulse Duo — SpareEat Radar v1.3.7 Modals (Timing Oracle Sheet, Smart Date Scheduler, Hybrid AI Audit, Shared Journal & Lightbox)
import { escapeHtml, triggerHaptic } from '../vouchers/config.js';
import { injectModalStyles, showToast, bindAsyncButton } from '../vouchers/ui-modals.js';
import {
  getRadarConfig, armWatch, saveJournalEntry, deleteJournalEntry, uploadStorePhoto,
  deleteStorePhoto, getStorePhotoUrl, fetchLiveBoxStatus, exportCalibrationLogs,
  saveCalibrationOverrides, clearCalibrationOverrides,
  todayIsraelISO, formatShortDateHe, formatNextPickupHe
} from './api.js?v=1.3.7';
import {
  buildWeekSelectorDays, buildDayPlan, evaluateDayLikelihood, computeTodayStatus,
  computeSmartStartForDate, buildScheduleOracleTip
} from './oracle.js?v=1.3.7';

const RATING_LABELS = {
  0: 'בחר דירוג פנימי (אופציונלי)',
  1: '1 — לא לחזור ❌',
  2: '2 — מאכזב 😕',
  3: '3 — סביר 👍',
  4: '4 — שווה מאוד! 😋',
  5: '5 — חובה! 🏆'
};

let tempPreviewUrl = '';
let lockedScrollY = 0;
let prevBodyStyle = null;

function revokeTempPreview() {
  if (tempPreviewUrl) {
    try { URL.revokeObjectURL(tempPreviewUrl); } catch {}
    tempPreviewUrl = '';
  }
}

function lockBodyScroll(lock) {
  if (lock) {
    if (document.body.dataset.seScrollLocked !== '1') {
      lockedScrollY = window.scrollY || document.documentElement.scrollTop || 0;
      prevBodyStyle = {
        overflow: document.body.style.overflow || '',
        position: document.body.style.position || '',
        top: document.body.style.top || '',
        left: document.body.style.left || '',
        right: document.body.style.right || '',
        width: document.body.style.width || ''
      };
      document.body.dataset.seScrollLocked = '1';
      document.body.dataset.seScrollY = String(lockedScrollY);
      document.body.style.overflow = 'hidden';
      document.body.style.position = 'fixed';
      document.body.style.top = `-${lockedScrollY}px`;
      document.body.style.left = '0';
      document.body.style.right = '0';
      document.body.style.width = '100%';
    }
  } else if (document.body.dataset.seScrollLocked === '1') {
    const restoreY = Number(document.body.dataset.seScrollY || lockedScrollY) || 0;
    const prev = prevBodyStyle || { overflow: '', position: '', top: '', left: '', right: '', width: '' };
    document.body.style.overflow = prev.overflow;
    document.body.style.position = prev.position;
    document.body.style.top = prev.top;
    document.body.style.left = prev.left;
    document.body.style.right = prev.right;
    document.body.style.width = prev.width;
    delete document.body.dataset.seScrollLocked;
    delete document.body.dataset.seScrollY;
    prevBodyStyle = null;
    try { window.scrollTo(0, restoreY); } catch {}
  }
}

function bindModalTouchLock(overlayEl, sheetSelector = '.v80-sheet') {
  let startY = 0;
  let startX = 0;
  overlayEl.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    startY = e.touches[0].clientY;
    startX = e.touches[0].clientX;
  }, { passive: true });
  overlayEl.addEventListener('touchmove', (e) => {
    if (e.touches.length !== 1) return;
    const sheet = sheetSelector ? overlayEl.querySelector(sheetSelector) : null;
    if (!sheet || !sheet.contains(e.target)) {
      if (e.cancelable) e.preventDefault();
      return;
    }
    const ta = e.target.closest?.('textarea');
    const scroller = (ta && ta.scrollHeight > ta.clientHeight + 1) ? ta : sheet;
    const canScroll = scroller.scrollHeight > scroller.clientHeight + 1;
    if (!canScroll) {
      if (e.cancelable) e.preventDefault();
      return;
    }
    const dy = e.touches[0].clientY - startY;
    const dx = e.touches[0].clientX - startX;
    if (Math.abs(dx) > Math.abs(dy)) return;
    const atTop = scroller.scrollTop <= 0;
    const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1;
    if ((atTop && dy > 0) || (atBottom && dy < 0)) {
      if (e.cancelable) e.preventDefault();
    }
  }, { passive: false });
}

function onSeKeyDown(e) {
  if (e.key !== 'Escape') return;
  const lb = document.getElementById('se-photo-lightbox');
  if (lb) { closePhotoLightbox(); return; }
  closeSpareEatModal();
}

export function closePhotoLightbox() {
  const lb = document.getElementById('se-photo-lightbox');
  if (lb) lb.remove();
  if (!document.getElementById('se-active-modal')) {
    document.removeEventListener('keydown', onSeKeyDown);
    lockBodyScroll(false);
    window.app?._v82RecoverViewport?.();
  }
}

export function closeSpareEatModal({ keepScrollLock = false } = {}) {
  revokeTempPreview();
  const el = document.getElementById('se-active-modal');
  if (el) el.remove();
  if (!keepScrollLock && !document.getElementById('se-photo-lightbox')) {
    document.removeEventListener('keydown', onSeKeyDown);
    lockBodyScroll(false);
    window.app?._v82RecoverViewport?.();
  }
}

function openSeSheet(innerHtml, onMount) {
  injectModalStyles();
  const replacingSheet = Boolean(document.getElementById('se-active-modal'));
  closeSpareEatModal({ keepScrollLock: replacingSheet });
  const wrap = document.createElement('div');
  wrap.id = 'se-active-modal';
  wrap.className = 'v80-backdrop se-backdrop';
  wrap.setAttribute('data-v82-flex-stage', '1');
  wrap.innerHTML = `<div class="v80-sheet"><div class="v80-grabber"></div>${innerHtml}</div>`;
  wrap.addEventListener('click', (e) => { if (e.target === wrap) closeSpareEatModal(); });
  bindModalTouchLock(wrap, '.v80-sheet');
  document.body.appendChild(wrap);
  lockBodyScroll(true);
  document.addEventListener('keydown', onSeKeyDown);
  if (onMount) onMount(wrap.querySelector('.v80-sheet'));
  window.app?._v82SyncViewport?.();
}

function nextWeekdayISO(targetDow) {
  const base = todayIsraelISO(0);
  const [y, m, d] = base.split('-').map(Number);
  const curDow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  let diff = (targetDow - curDow + 7) % 7;
  if (diff === 0) diff = 7;
  return todayIsraelISO(diff);
}

function renderLiveBoxStateHtml(liveRes, passiveStatus, hasPid) {
  if (!liveRes) {
    return `
      <div class="se-live-box passive">
        <div class="se-live-top">
          <span class="se-live-kicker">${hasPid ? 'מצב היום (הערכה מיידית)' : 'מצב היום (ללא מזהה סל פעיל בקטלוג)'}</span>
          ${hasPid ? '<button type="button" class="se-mini-check" id="se-oracle-check-live">בדוק מצב חי</button>' : ''}
        </div>
        <div class="se-live-main">${escapeHtml(passiveStatus.headline || 'אין עדיין נתוני כיול לחנות זו')}</div>
        ${passiveStatus.subline ? `<div class="se-live-sub">${escapeHtml(passiveStatus.subline)}</div>` : ''}
      </div>
    `;
  }

  if (liveRes.loading) {
    return `
      <div class="se-live-box loading">
        <div class="se-live-top">
          <span class="se-live-kicker">מאמת מצב חי מול SpareEat...</span>
        </div>
        <div class="se-live-main">${escapeHtml(passiveStatus.headline || 'בודק מלאי כרגע...')}</div>
      </div>
    `;
  }

  if (!liveRes.ok) {
    const reasonHe = liveRes.rateLimited
      ? 'הגעת למכסת בדיקות חיות לשעה (מוצגת הערכה)'
      : (liveRes.disabled ? 'בדיקה חיה מושהית זמנית (מוצגת הערכה)' : 'לא ניתן לאמת חי כרגע (מוצגת הערכה)');
    return `
      <div class="se-live-box passive">
        <div class="se-live-top">
          <span class="se-live-kicker">${escapeHtml(reasonHe)}</span>
          ${hasPid && !liveRes.disabled ? '<button type="button" class="se-mini-check" id="se-oracle-check-live">↻ נסה שוב</button>' : ''}
        </div>
        <div class="se-live-main">${escapeHtml(passiveStatus.headline || 'אין מספיק מידע לסטטוס היום')}</div>
        ${passiveStatus.subline ? `<div class="se-live-sub">${escapeHtml(passiveStatus.subline)}</div>` : ''}
      </div>
    `;
  }

  const ageTxt = liveRes.ageSec > 5 ? `לפני ${liveRes.ageSec < 60 ? `${liveRes.ageSec} שנ׳` : `${Math.round(liveRes.ageSec / 60)} דק׳`}` : 'עודכן כרגע';
  let tone = 'passive';
  let mainTxt = '⏳ עדיין לא נפתח היום';
  let subParts = [];

  if (liveRes.liveStatus === 'open_today') {
    tone = 'open';
    const bags = liveRes.itemsLeft === 1 ? 'סל אחד' : `${liveRes.itemsLeft} סלים`;
    mainTxt = `פתוח עכשיו · ${bags} להיום`;
    if (liveRes.pickupWindow) subParts.push(`איסוף ${liveRes.pickupWindow}`);
    if (liveRes.price > 0) subParts.push(`₪${Math.round(liveRes.price)}`);
  } else if (liveRes.liveStatus === 'open_tomorrow' || liveRes.liveStatus === 'open_future') {
    tone = 'open';
    const bags = liveRes.itemsLeft === 1 ? 'סל אחד' : `${liveRes.itemsLeft} סלים`;
    mainTxt = `פתוח עכשיו למחר · ${bags}`;
    if (liveRes.pickupWindow) subParts.push(`איסוף ${liveRes.pickupWindow}`);
    if (liveRes.price > 0) subParts.push(`₪${Math.round(liveRes.price)}`);
  } else if (liveRes.liveStatus === 'sold_out_today') {
    tone = 'soldout';
    mainTxt = 'נפתח היום וכבר אזל (אומת חי)';
    if (liveRes.pickupWindow) subParts.push(`חלון האיסוף היה ${liveRes.pickupWindow}`);
  } else if (liveRes.liveStatus === 'sold_out_tomorrow') {
    tone = 'soldout';
    mainTxt = 'נפתח למחר וכבר אזל (אומת חי)';
  } else {
    tone = 'pending';
    mainTxt = 'עדיין לא נפתח היום (אומת חי)';
    if (liveRes.nextPickupHour) {
      const nxtHe = formatNextPickupHe(liveRes.nextPickupHour);
      if (nxtHe) subParts.push(`שעת איסוף הבאה באפליקציה: ${nxtHe}`);
    } else if (passiveStatus.headline) {
      subParts.push(passiveStatus.headline);
    }
  }

  return `
    <div class="se-live-box ${tone}">
      <div class="se-live-top">
        <span class="se-live-kicker">בדיקה חיה אנונימית • ${escapeHtml(ageTxt)}</span>
        <button type="button" class="se-mini-check" id="se-oracle-refresh-live" title="רענן">↻</button>
      </div>
      <div class="se-live-main">${escapeHtml(mainTxt)}</div>
      ${subParts.length ? `<div class="se-live-sub">${escapeHtml(subParts.join(' • '))}</div>` : ''}
    </div>
  `;
}

// --- 1. Unified Store & Timing Sheet ---
export function openTimingOracleModal(store, {
  storeStat = null,
  statsDays = {},
  activeWatch = null,
  defaultWho = '',
  initialDateIso = '',
  journalEntry = null,
  onOpenNav = null,
  onOpenSchedule = null,
  onOpenJournal = null,
  onArmed
} = {}) {
  const { activeUser } = getRadarConfig();
  const weekDays = buildWeekSelectorDays();
  const todayItem = weekDays.find((d) => d.isToday) || weekDays[0];
  const matchedInitDay = initialDateIso ? weekDays.find((d) => d.dateIso === initialDateIso) : null;

  let selectedDateIso = matchedInitDay ? matchedInitDay.dateIso : todayItem.dateIso;
  const initWho = activeWatch?.who || defaultWho;
  let selectedWho = ['ronen', 'adi', 'both'].includes(initWho) ? initWho : activeUser;
  let liveRes = null;
  let liveReqId = 0;

  const hasPid = Number(store.storeId) > 0;
  const passiveToday = computeTodayStatus(storeStat, statsDays, activeWatch);
  const journalBtnLbl = journalEntry?.rating > 0
    ? `שלנו ★${journalEntry.rating}`
    : (journalEntry ? 'ערוך יומן' : 'דרג / שמור');

  openSeSheet(`
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px">
      <div style="min-width:0">
        <h3 style="margin:0;font-size:17px;font-weight:900;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(store.storeName)}</h3>
        <div style="font-size:11.5px;opacity:0.72;margin-top:2px">שעות פתיחה, בדיקה חיה ומעקב</div>
      </div>
      <button type="button" class="v80-btn ghost sm" id="se-or-close">✕</button>
    </div>

    <div class="se-sheet-tools">
      <button type="button" class="se-tool-pill" id="se-or-nav">נווט ב-Waze</button>
      <button type="button" class="se-tool-pill" id="se-or-sched">תאריך אחר</button>
      <button type="button" class="se-tool-pill ${journalEntry ? 'is-rated' : ''}" id="se-or-journal">${escapeHtml(journalBtnLbl)}</button>
    </div>

    <div id="se-or-live-slot"></div>

    <div class="v80-label" style="margin-top:10px">בחר יום בשבוע לתכנון</div>
    <div class="se-dow-strip" id="se-or-dow-strip"></div>

    <div id="se-or-plan-slot"></div>

    <div class="v80-label" style="margin-top:10px">למי לשלוח התראה?</div>
    <div class="v80-chip-row" id="se-or-who">
      <button type="button" class="v80-pill-opt ${selectedWho === 'ronen' ? 'active' : ''}" data-who="ronen">רונן</button>
      <button type="button" class="v80-pill-opt ${selectedWho === 'adi' ? 'active' : ''}" data-who="adi">עדי</button>
      <button type="button" class="v80-pill-opt ${selectedWho === 'both' ? 'active' : ''}" data-who="both">שנינו</button>
    </div>

    <div id="se-or-cta-slot" style="margin-top:8px"></div>
  `, (sheet) => {
    sheet.querySelector('#se-or-close').onclick = closeSpareEatModal;
    const navBtn = sheet.querySelector('#se-or-nav');
    if (navBtn) navBtn.onclick = () => { if (onOpenNav) onOpenNav(); };
    const schedBtn = sheet.querySelector('#se-or-sched');
    if (schedBtn) schedBtn.onclick = () => { if (onOpenSchedule) onOpenSchedule(selectedDateIso, selectedWho); };
    const jBtn = sheet.querySelector('#se-or-journal');
    if (jBtn) jBtn.onclick = () => { if (onOpenJournal) onOpenJournal(); };

    const liveSlot = sheet.querySelector('#se-or-live-slot');
    const dowStrip = sheet.querySelector('#se-or-dow-strip');
    const planSlot = sheet.querySelector('#se-or-plan-slot');
    const ctaSlot = sheet.querySelector('#se-or-cta-slot');

    const runLiveCheck = async (fresh = false) => {
      if (!hasPid) return;
      const myReq = ++liveReqId;
      liveRes = { loading: true };
      renderLiveSlot();
      try {
        const res = await fetchLiveBoxStatus(store.storeId, { fresh });
        if (myReq !== liveReqId || !sheet.isConnected) return;
        liveRes = res;
      } catch {
        if (myReq !== liveReqId || !sheet.isConnected) return;
        liveRes = { ok: false, fallbackToPassive: true };
      }
      renderLiveSlot();
    };

    const renderLiveSlot = () => {
      liveSlot.innerHTML = renderLiveBoxStateHtml(liveRes, passiveToday, hasPid);
      const checkBtn = liveSlot.querySelector('#se-oracle-check-live');
      if (checkBtn) checkBtn.onclick = () => { triggerHaptic('tap'); runLiveCheck(false); };
      const refBtn = liveSlot.querySelector('#se-oracle-refresh-live');
      if (refBtn) refBtn.onclick = () => { triggerHaptic('tap'); runLiveCheck(true); };
    };

    const renderDowStrip = () => {
      dowStrip.innerHTML = weekDays.map((d) => {
        const lk = evaluateDayLikelihood(storeStat, statsDays, d.dow);
        const active = d.dateIso === selectedDateIso;
        return `
          <button type="button" class="se-dow-pill ${active ? 'active' : ''} ${d.isToday ? 'today' : ''} tier-${lk.tier}" data-dt="${d.dateIso}">
            <span class="se-dow-lbl">${d.shortHe}</span>
            <span class="se-dow-dot">${lk.dot}</span>
          </button>
        `;
      }).join('');
      dowStrip.querySelectorAll('[data-dt]').forEach((b) => {
        b.onclick = () => {
          triggerHaptic('tap');
          selectedDateIso = b.dataset.dt;
          renderDowStrip();
          renderDayPlanAndCta();
        };
      });
    };

    const armWithSmartOption = async (btn, { targetDate, smartCand, useImmediate = false }) => {
      btn.disabled = true;
      const origHtml = btn.innerHTML;
      btn.textContent = 'דורך מעקב...';
      try {
        const payload = {
          storeKey: store.storeKey,
          storeId: store.storeId || 0,
          storeName: store.storeName,
          logo: store.logo || '',
          price: store.price || 0,
          nextPickupHour: store.nextPickupHour || '',
          who: selectedWho
        };
        payload.targetDate = targetDate;
        if (useImmediate) {
          payload.immediate = true;
        } else if (smartCand && smartCand.isFuture && smartCand.startAtMs > 0) {
          payload.smartStartAtMs = smartCand.startAtMs;
          payload.smartStartLabel = smartCand.label;
        }
        const res = await armWatch(payload);
        triggerHaptic('ok');
        let msg = (!useImmediate && smartCand?.isFuture)
          ? `מעקב חכם נדרך (${selectedWho === 'both' ? 'לשנינו' : 'אישי'}) — יתחיל ב-${smartCand.label}`
          : (useImmediate ? `עוקב עכשיו ${selectedWho === 'both' ? '(לשנינו) ' : ''}אחרי ${store.storeName}` : `מעקב תוזמן ל-${formatShortDateHe(targetDate)}`);
        if (res?.backoffBlocked) {
          msg = '🛡️ המעקב נשמר (מושהה זמנית עקב עצירת הגנה — ניתן לשחרר ב-⚙️)';
        }
        showToast(msg, res?.backoffBlocked ? 'info' : 'ok');
        closeSpareEatModal();
        if (onArmed) onArmed();
      } catch (err) {
        showToast(`❌ ${err?.message || 'שגיאה בהפעלת מעקב'}`, 'error');
        btn.disabled = false;
        btn.innerHTML = origHtml;
      }
    };

    const renderDayPlanAndCta = () => {
      const plan = buildDayPlan(storeStat, statsDays, selectedDateIso);
      const isTodaySel = selectedDateIso === todayIsraelISO(0);
      const dateShort = `${selectedDateIso.slice(8, 10)}/${selectedDateIso.slice(5, 7)}`;
      const dayTitle = isTodaySel ? `היום (${plan.dayNameHe})` : `יום ${plan.dayNameHe} (${dateShort})`;

      const cards = [];
      if (plan.advWindowText) {
        cards.push(`
          <div class="se-plan-card adv">
            <div class="se-plan-card-title">יום לפני (${escapeHtml(plan.prevEveHe)})</div>
            <div class="se-plan-card-val">פתיחה מוקדמת למחרת: <strong>${escapeHtml(plan.advWindowText)}</strong></div>
          </div>
        `);
      }
      if (plan.sameWindowText || plan.w2WindowText || plan.pickupWindow || plan.nightOpen) {
        const rows = [];
        if (plan.sameWindowText) {
          const fastNote = plan.fast
            ? (plan.selloutMin > 0 ? ` · נחטף תוך ~${plan.selloutMin} דק׳` : ' · נחטף מהר')
            : (plan.selloutMin > 0 ? ` · זמין בד״כ ~${plan.selloutMin} דק׳` : '');
          rows.push(`<div>${plan.w2WindowText ? 'גל 1: ' : 'פתיחה: '}<strong>${escapeHtml(plan.sameWindowText)}</strong>${escapeHtml(fastNote)}</div>`);
        }
        if (plan.w2WindowText) {
          rows.push(`<div>גל 2 / תגבור: <strong>${escapeHtml(plan.w2WindowText)}</strong></div>`);
        }
        if (plan.nightOpen) {
          rows.push('<div style="opacity:0.8">נצפתה גם פתיחה מוקדמת בלילה / לפנות בוקר</div>');
        }
        if (plan.pickupWindow) {
          rows.push(`<div style="opacity:0.8">חלון איסוף אופייני: <bdi dir="ltr">${escapeHtml(plan.pickupWindow)}</bdi></div>`);
        }
        cards.push(`
          <div class="se-plan-card same">
            <div class="se-plan-card-title">באותו יום (${escapeHtml(plan.dayNameHe)})</div>
            <div class="se-plan-card-val">${rows.join('')}</div>
          </div>
        `);
      }

      if (!cards.length) {
        const emptyMsg = plan.likelihood.tier === 'unknown'
          ? 'עדיין אין מספיק נתוני כיול ליום זה. הפעל כיול דרך ⚙️ כדי ללמוד את שעות הפתיחה.'
          : (plan.likelihood.tier === 'none' || plan.likelihood.tier === 'rare'
            ? `לא נצפו פתיחות סדירות ביום ${plan.dayNameHe}. בדוק יום אחר בשורה למעלה.`
            : 'נצפו פתיחות ביום זה אך ללא חלון שעות יציב — מומלץ מעקב חי.');
        cards.push(`<div class="se-plan-card empty"><div class="se-plan-card-val">${escapeHtml(emptyMsg)}</div></div>`);
      }

      const aiNoteHtml = plan.note
        ? `<div class="se-plan-note">💡 ${escapeHtml(plan.note)}</div>`
        : '';

      planSlot.innerHTML = `
        <div class="se-plan-verdict tier-${plan.likelihood.tier}">
          <span class="se-plan-v-day">${escapeHtml(dayTitle)}</span>
          <span class="se-plan-v-lbl">${escapeHtml(plan.likelihood.label)}</span>
        </div>
        ${cards.join('')}
        ${aiNoteHtml}
      `;

      // Smart-Start CTAs
      const primarySmart = plan.smartAuto;
      const sameSmart = plan.smartSame;
      const showPrimarySmart = Boolean(primarySmart && primarySmart.isFuture);
      const showSecondarySame = Boolean(
        plan.hasDualHorizon &&
        sameSmart &&
        sameSmart.isFuture &&
        (!primarySmart || primarySmart.horizonUsed !== 'same')
      );

      let ctaHtml = '';
      if (showPrimarySmart) {
        ctaHtml += `
          <button type="button" class="v80-btn primary se-smart-cta" id="se-or-cta-primary">
            <span class="se-smart-cta-main">הפעל מעקב חכם ל${escapeHtml(isTodaySel ? 'היום' : `יום ${plan.dayNameHe}`)}</span>
            <span class="se-smart-cta-sub">יתחיל אוטומטית ב-${escapeHtml(primarySmart.label)} (45 דק׳ לפני הפתיחה)</span>
          </button>
        `;
      } else {
        ctaHtml += `
          <button type="button" class="v80-btn primary" style="width:100%;padding:13px;font-size:14px" id="se-or-cta-now">
            ${isTodaySel ? 'הפעל מעקב עכשיו להיום' : `תזמן מעקב ליום ${escapeHtml(plan.dayNameHe)}`}
          </button>
        `;
      }

      const secBtns = [];
      if (showSecondarySame) {
        secBtns.push(`<button type="button" class="v80-btn ghost sm" style="flex:1" id="se-or-cta-same">רק מיום ${escapeHtml(plan.dayNameHe)} (${escapeHtml(sameSmart.hhmm)})</button>`);
      }
      const isNearDay = isTodaySel || selectedDateIso === todayIsraelISO(1);
      if (showPrimarySmart && isNearDay) {
        secBtns.push('<button type="button" class="v80-btn ghost sm" id="se-or-cta-immediate">עקוב כבר מעכשיו</button>');
      }
      if (secBtns.length) {
        ctaHtml += `<div style="display:flex;gap:6px;margin-top:7px">${secBtns.join('')}</div>`;
      }
      ctaSlot.innerHTML = ctaHtml;

      const pBtn = ctaSlot.querySelector('#se-or-cta-primary');
      if (pBtn) pBtn.onclick = () => armWithSmartOption(pBtn, { targetDate: selectedDateIso, smartCand: primarySmart, useImmediate: false });

      const nBtn = ctaSlot.querySelector('#se-or-cta-now');
      if (nBtn) nBtn.onclick = () => armWithSmartOption(nBtn, { targetDate: selectedDateIso, smartCand: null, useImmediate: isTodaySel });

      const sBtn = ctaSlot.querySelector('#se-or-cta-same');
      if (sBtn) sBtn.onclick = () => armWithSmartOption(sBtn, { targetDate: selectedDateIso, smartCand: sameSmart, useImmediate: false });

      const iBtn = ctaSlot.querySelector('#se-or-cta-immediate');
      if (iBtn) iBtn.onclick = () => armWithSmartOption(iBtn, { targetDate: selectedDateIso, smartCand: null, useImmediate: true });
    };

    sheet.querySelectorAll('#se-or-who [data-who]').forEach((b) => {
      b.onclick = () => {
        selectedWho = b.dataset.who;
        sheet.querySelectorAll('#se-or-who [data-who]').forEach((x) => x.classList.toggle('active', x === b));
      };
    });

    renderLiveSlot();
    renderDowStrip();
    renderDayPlanAndCta();
  });
}

// --- 2. Specific Date Scheduler Modal (Upgraded with v1.3.0 Smart-Start) ---
export function openScheduleModal(store, { onArmed, storeStat = null, statsDays = {}, defaultWho = '', initialDateIso = '' } = {}) {
  const { activeUser } = getRadarConfig();
  const minDate = todayIsraelISO(0);
  const tomorrow = todayIsraelISO(1);
  const nextThu = nextWeekdayISO(4);
  const nextFri = nextWeekdayISO(5);

  let selectedDate = (/^\d{4}-\d{2}-\d{2}$/.test(initialDateIso) && initialDateIso >= minDate) ? initialDateIso : tomorrow;
  let selectedWho = ['ronen', 'adi', 'both'].includes(defaultWho) ? defaultWho : activeUser;
  let useSmartStart = true;

  openSeSheet(`
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px">
      <h3 style="margin:0;font-size:17px;font-weight:900">תזמון מעקב לתאריך</h3>
      <button type="button" class="v80-btn ghost sm" id="se-sch-close">✕</button>
    </div>

    <div class="v80-box" style="margin-bottom:12px">
      <div style="font-size:15px;font-weight:900">${escapeHtml(store.storeName)}</div>
      <div id="se-sch-desc" style="font-size:12px;opacity:0.78;margin-top:3px">
        הרדאר יישן אוטומטית ויתעורר לפני חלון הפתיחה הצפוי.
      </div>
      <div id="se-sch-stat-tip" style="display:none;margin-top:7px;padding:6px 8px;border-radius:9px;background:rgba(79,70,229,0.12);font-size:11.5px;font-weight:800"></div>
    </div>

    <label class="v80-label">בחירה מהירה</label>
    <div class="v80-chip-row" id="se-sch-chips">
      <button type="button" class="v80-pill-opt active" data-dt="${tomorrow}">מחר (<bdi dir="ltr">${tomorrow.slice(8, 10)}/${tomorrow.slice(5, 7)}</bdi>)</button>
      <button type="button" class="v80-pill-opt" data-dt="${nextThu}">חמישי (<bdi dir="ltr">${nextThu.slice(8, 10)}/${nextThu.slice(5, 7)}</bdi>)</button>
      <button type="button" class="v80-pill-opt" data-dt="${nextFri}">שישי (<bdi dir="ltr">${nextFri.slice(8, 10)}/${nextFri.slice(5, 7)}</bdi>)</button>
    </div>

    <label class="v80-label">או תאריך איסוף מדויק</label>
    <input type="date" class="v80-input se-date-input" id="se-sch-date" min="${minDate}" value="${selectedDate}" dir="ltr" />

    <div id="se-sch-smart-row" style="display:none;margin:8px 0;padding:8px 10px;border-radius:12px;background:rgba(16,185,129,0.11);border:1px solid rgba(16,185,129,0.28)">
      <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:800;cursor:pointer">
        <input type="checkbox" id="se-sch-smart-chk" checked style="width:18px;height:18px" />
        <span id="se-sch-smart-lbl">התנעה חכמה לפני חלון הפתיחה</span>
      </label>
    </div>

    <label class="v80-label">למי לשלוח התראה?</label>
    <div class="v80-chip-row" id="se-sch-who">
      <button type="button" class="v80-pill-opt ${selectedWho === 'ronen' ? 'active' : ''}" data-who="ronen">רונן</button>
      <button type="button" class="v80-pill-opt ${selectedWho === 'adi' ? 'active' : ''}" data-who="adi">עדי</button>
      <button type="button" class="v80-pill-opt ${selectedWho === 'both' ? 'active' : ''}" data-who="both">שנינו</button>
    </div>

    <button type="button" class="v80-btn primary" style="width:100%;padding:13px;font-size:14.5px;margin-top:6px" id="se-sch-submit">
      דרוך מעקב לתאריך
    </button>
  `, (sheet) => {
    sheet.querySelector('#se-sch-close').onclick = closeSpareEatModal;
    const dateInp = sheet.querySelector('#se-sch-date');
    const tipEl = sheet.querySelector('#se-sch-stat-tip');
    const descEl = sheet.querySelector('#se-sch-desc');
    const smartRow = sheet.querySelector('#se-sch-smart-row');
    const smartChk = sheet.querySelector('#se-sch-smart-chk');
    const smartLbl = sheet.querySelector('#se-sch-smart-lbl');

    let currentSmart = null;

    const syncDateChips = () => {
      sheet.querySelectorAll('#se-sch-chips [data-dt]').forEach((b) => {
        b.classList.toggle('active', b.dataset.dt === selectedDate);
      });
      if (tipEl) {
        const tip = buildScheduleOracleTip(storeStat, statsDays, selectedDate);
        tipEl.textContent = tip;
        tipEl.style.display = tip ? 'block' : 'none';
      }
      currentSmart = computeSmartStartForDate(storeStat, selectedDate, { horizon: 'auto', daysMeta: statsDays });
      const hasSmart = Boolean(currentSmart && currentSmart.isFuture && currentSmart.startAtMs > 0);
      smartRow.style.display = hasSmart ? 'block' : 'none';
      if (hasSmart) {
        smartLbl.textContent = `התנעה חכמה: להתעורר ב-${currentSmart.label}`;
      }
      if (hasSmart && useSmartStart) {
        descEl.textContent = `הרדאר יישן עד ${currentSmart.label} (45 דק׳ לפני הפתיחה הצפויה) — פחות רעש, דיוק מלא.`;
      } else if (selectedDate === minDate) {
        descEl.textContent = 'הרדאר יתחיל לסרוק מיד להיום.';
      } else {
        descEl.innerHTML = 'הרדאר יישן אוטומטית ויתעורר ב-<bdi dir="ltr">07:30</bdi> בבוקר של היום שלפני.';
      }
    };
    syncDateChips();

    smartChk.onchange = () => {
      useSmartStart = Boolean(smartChk.checked);
      syncDateChips();
    };

    sheet.querySelectorAll('#se-sch-chips [data-dt]').forEach((b) => {
      b.onclick = () => {
        selectedDate = b.dataset.dt;
        dateInp.value = selectedDate;
        syncDateChips();
      };
    });
    dateInp.onchange = () => {
      selectedDate = dateInp.value;
      syncDateChips();
    };
    sheet.querySelectorAll('#se-sch-who [data-who]').forEach((b) => {
      b.onclick = () => {
        selectedWho = b.dataset.who;
        sheet.querySelectorAll('#se-sch-who [data-who]').forEach((x) => x.classList.toggle('active', x === b));
      };
    });

    bindAsyncButton(sheet.querySelector('#se-sch-submit'), 'דורך מעקב...', async () => {
      if (!selectedDate) { showToast('נא לבחור תאריך איסוף', 'error'); return; }
      const payload = {
        storeKey: store.storeKey,
        storeId: store.storeId || 0,
        storeName: store.storeName,
        logo: store.logo || '',
        price: store.price || 0,
        nextPickupHour: store.nextPickupHour || '',
        targetDate: selectedDate,
        who: selectedWho
      };
      if (useSmartStart && currentSmart?.isFuture && currentSmart.startAtMs > 0) {
        payload.smartStartAtMs = currentSmart.startAtMs;
        payload.smartStartLabel = currentSmart.label;
      }
      const res = await armWatch(payload);
      triggerHaptic('ok');
      showToast(
        res?.backoffBlocked
          ? '🛡️ המעקב נשמר (מושהה זמנית עקב עצירת הגנה)'
          : (payload.smartStartAtMs
            ? `🎯 מעקב חכם תוזמן ל-${formatShortDateHe(selectedDate)} (מתחיל ב-${currentSmart.label})`
            : `🔔 מעקב תוזמן ל-${formatShortDateHe(selectedDate)}`),
        res?.backoffBlocked ? 'info' : 'ok'
      );
      closeSpareEatModal();
      if (onArmed) onArmed();
    });
  });
}

// --- 3. Hybrid AI Audit Modal (Export Raw Logs + Apply AI Overrides) ---
export function openAiAuditModal({ onApplied } = {}) {
  openSeSheet(`
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px">
      <h3 style="margin:0;font-size:17px;font-weight:900">🤖 ניתוח AI ותיקונים ידניים</h3>
      <button type="button" class="v80-btn ghost sm" id="se-ai-close">✕</button>
    </div>

    <div class="v80-box" style="margin-bottom:10px;font-size:12px;line-height:1.45">
      <strong>שלב א׳ — ייצוא לוגים לניתוח עומק:</strong> מייצא את כל האירועים הגולמיים של החנויות המועדפות (עד 35 חנויות) כ-JSON קומפקטי שתוכל להדביק ל-AI לניתוח תבניות עדינות.<br/>
      <strong>שלב ב׳ — הזרקת מסקנות:</strong> מדביקים כאן את ה-JSON של התיקונים (<code>overrides</code>) — הם נשמרים בנפרד ולא נדרסים בכיול הבא.
    </div>

    <div style="display:flex;gap:6px;margin-bottom:12px">
      <button type="button" class="v80-btn primary sm" style="flex:1" id="se-ai-export-copy">📋 העתק לוגים מועדפים</button>
      <button type="button" class="v80-btn ghost sm" id="se-ai-export-dl">⬇️ הורד JSON</button>
    </div>

    <label class="v80-label">הזרקת תובנות / תיקונים (JSON של overrides)</label>
    <textarea class="v80-input" id="se-ai-json" rows="5" dir="ltr" placeholder='{"s_a1b2c3d4e5f6":{"note":"נפתח קבוע בראשון ורביעי ~17:30"}}' style="font-family:monospace;font-size:16px;resize:vertical"></textarea>

    <div style="display:flex;gap:6px;margin-top:8px">
      <button type="button" class="v80-btn ok sm" style="flex:1" id="se-ai-apply">💾 החל תיקונים</button>
      <button type="button" class="v80-btn danger sm" id="se-ai-clear">🗑️ נקה הכל</button>
    </div>
  `, (sheet) => {
    sheet.querySelector('#se-ai-close').onclick = closeSpareEatModal;

    const fetchExportDoc = async () => {
      const doc = await exportCalibrationLogs({ favorites: true, days: 30 });
      return JSON.stringify(doc, null, 2);
    };

    bindAsyncButton(sheet.querySelector('#se-ai-export-copy'), 'מייצא...', async () => {
      // Safari-safe async clipboard: pass Promise directly into ClipboardItem while user gesture is active
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        try {
          const item = new ClipboardItem({
            'text/plain': fetchExportDoc().then((t) => new Blob([t], { type: 'text/plain' }))
          });
          await navigator.clipboard.write([item]);
          triggerHaptic('ok');
          showToast('📋 לוגי המועדפים הועתקו ללוח!', 'ok');
          return;
        } catch {}
      }
      const txt = await fetchExportDoc();
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(txt);
          triggerHaptic('ok');
          showToast('📋 לוגי המועדפים הועתקו ללוח!', 'ok');
          return;
        }
      } catch {}
      const ta = sheet.querySelector('#se-ai-json');
      if (ta) {
        ta.value = txt;
        ta.focus();
        ta.select();
      }
      showToast('הלוג הוצג בתיבה למטה — לחץ העתק', 'info');
    });

    bindAsyncButton(sheet.querySelector('#se-ai-export-dl'), 'מוריד...', async () => {
      const txt = await fetchExportDoc();
      const blob = new Blob([txt], { type: 'application/json;charset=utf-8' });
      const u = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = u;
      a.download = `spareeat-cal-export-${todayIsraelISO(0)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 2000);
      showToast('⬇️ הקובץ ירד בהצלחה', 'ok');
    });

    bindAsyncButton(sheet.querySelector('#se-ai-apply'), 'שומר...', async () => {
      const rawTxt = sheet.querySelector('#se-ai-json').value.trim();
      if (!rawTxt) { showToast('נא להדביק JSON של תיקונים', 'error'); return; }
      let parsed = null;
      try { parsed = JSON.parse(rawTxt); } catch { showToast('JSON לא תקין — בדוק פסיקים וסוגריים', 'error'); return; }
      const overridesObj = (parsed && typeof parsed.overrides === 'object') ? parsed.overrides : parsed;
      if (!overridesObj || typeof overridesObj !== 'object' || Array.isArray(overridesObj)) {
        showToast('פורמט צפוי: אובייקט של storeKey -> override', 'error');
        return;
      }
      const res = await saveCalibrationOverrides(overridesObj, 'merge');
      triggerHaptic('ok');
      showToast(`✅ הוחלו ${res.applied || 0} תיקוני AI (סה״כ ${res.totalOverrides || 0})`, 'ok');
      closeSpareEatModal();
      if (onApplied) onApplied();
    });

    bindAsyncButton(sheet.querySelector('#se-ai-clear'), 'מנקה...', async () => {
      if (!window.confirm('למחוק את כל תיקוני ה-AI השמורים? (נתוני הכיול הבסיסיים יישמרו)')) return;
      await clearCalibrationOverrides();
      triggerHaptic('warn');
      showToast('🗑️ תיקוני ה-AI נוקו', 'info');
      closeSpareEatModal();
      if (onApplied) onApplied();
    });
  });
}

// --- 4. Shared Journal / Purchase / Rating / Photo / Delete Modal ---
export function openJournalModal(store, existing = null, { defaultIncrement = true, onSaved } = {}) {
  let rating = Number(existing?.rating) || 0;
  let favorite = existing ? Boolean(existing.favorite) : true;
  let pendingFile = null;
  let removePhoto = false;
  const hasExistingPhoto = Boolean(existing?.hasPhoto);
  const currentOrders = Number(existing?.orderCount) || 0;

  openSeSheet(`
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px">
      <h3 style="margin:0;font-size:17px;font-weight:900">🛍️ יומן ודירוג — ${escapeHtml(store.storeName)}</h3>
      <button type="button" class="v80-btn ghost sm" id="se-j-close">✕</button>
    </div>

    <div class="v80-box" style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px">
      <label style="display:flex;align-items:center;gap:8px;font-size:13.5px;font-weight:800;cursor:pointer">
        <input type="checkbox" id="se-j-inc" ${defaultIncrement ? 'checked' : ''} style="width:18px;height:18px" />
        <span>הוסף +1 למונה ההזמנות ${currentOrders > 0 ? `(כרגע ${currentOrders})` : ''}</span>
      </label>
      <button type="button" class="v80-btn ghost sm ${favorite ? 'active-tab' : ''}" id="se-j-fav">${favorite ? '❤️ מועדף' : '🤍 מועדף'}</button>
    </div>

    <label class="v80-label">הדירוג הפנימי שלנו (האם היה שווה?)</label>
    <div class="se-star-picker" id="se-j-stars">
      ${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="se-star-btn ${n <= rating ? 'on' : ''}" data-star="${n}">★</button>`).join('')}
    </div>
    <div id="se-j-star-lbl" style="font-size:12px;font-weight:800;opacity:0.8;margin-bottom:10px">${RATING_LABELS[rating] || RATING_LABELS[0]}</div>

    <label class="v80-label">הערה קצרה לזכור לפעם הבאה</label>
    <input class="v80-input" id="se-j-note" maxlength="260" value="${escapeHtml(existing?.note || '')}" placeholder="למשל: מלא בורקסים טריים, שווה להגיע ב-19:00" />

    <label class="v80-label">תמונה של מה שקיבלנו בסל (מכווצת אוטומטית)</label>
    <div class="v80-box" style="padding:10px">
      <div id="se-j-photo-preview" style="margin-bottom:8px;text-align:center"></div>
      <div style="display:flex;gap:8px">
        <button type="button" class="v80-btn ghost sm" style="flex:1" id="se-j-pick-photo">📷 ${hasExistingPhoto ? 'החלף תמונת סל' : 'צלם / בחר תמונה'}</button>
        ${hasExistingPhoto ? '<button type="button" class="v80-btn danger sm" id="se-j-del-photo">🗑️ מחק תמונה</button>' : ''}
      </div>
      <input type="file" id="se-j-file" accept="image/*" style="display:none" />
    </div>

    <button type="button" class="v80-btn ok" style="width:100%;padding:13px;font-size:14.5px" id="se-j-save">
      💾 שמור ביומן המשותף
    </button>
    ${existing ? '<button type="button" class="v80-btn danger sm" style="width:100%;margin-top:8px" id="se-j-del-entry">🗑️ הסר חנות מהמועדפים והיומן</button>' : ''}
  `, async (sheet) => {
    sheet.querySelector('#se-j-close').onclick = closeSpareEatModal;

    const favBtn = sheet.querySelector('#se-j-fav');
    favBtn.onclick = () => {
      favorite = !favorite;
      favBtn.classList.toggle('active-tab', favorite);
      favBtn.textContent = favorite ? '❤️ מועדף' : '🤍 מועדף';
    };

    const starLbl = sheet.querySelector('#se-j-star-lbl');
    sheet.querySelectorAll('#se-j-stars [data-star]').forEach((b) => {
      b.onclick = () => {
        const val = Number(b.dataset.star);
        rating = (rating === val) ? 0 : val;
        sheet.querySelectorAll('#se-j-stars [data-star]').forEach((x) => {
          x.classList.toggle('on', Number(x.dataset.star) <= rating);
        });
        starLbl.textContent = RATING_LABELS[rating] || RATING_LABELS[0];
        triggerHaptic('tap');
      };
    });

    const previewEl = sheet.querySelector('#se-j-photo-preview');
    if (hasExistingPhoto) {
      previewEl.innerHTML = '<span style="font-size:12px;opacity:0.7">טוען תמונת סל...</span>';
      getStorePhotoUrl(store.storeKey, existing.photoUpdatedAtMs || 0).then((url) => {
        if (!previewEl.isConnected || pendingFile || removePhoto) return;
        previewEl.innerHTML = url
          ? `<img src="${escapeHtml(url)}" alt="תמונת סל" style="max-width:100%;max-height:170px;border-radius:12px;object-fit:cover" />`
          : '';
      }).catch(() => { previewEl.innerHTML = ''; });
    }

    const fileInp = sheet.querySelector('#se-j-file');
    sheet.querySelector('#se-j-pick-photo').onclick = () => fileInp.click();
    fileInp.onchange = () => {
      const f = fileInp.files?.[0];
      if (!f) return;
      revokeTempPreview();
      pendingFile = f;
      removePhoto = false;
      tempPreviewUrl = URL.createObjectURL(f);
      previewEl.innerHTML = `<img src="${escapeHtml(tempPreviewUrl)}" alt="תצוגה מקדימה" style="max-width:100%;max-height:170px;border-radius:12px;object-fit:cover" />`;
    };

    const delPhotoBtn = sheet.querySelector('#se-j-del-photo');
    if (delPhotoBtn) {
      delPhotoBtn.onclick = () => {
        revokeTempPreview();
        removePhoto = true;
        pendingFile = null;
        previewEl.innerHTML = '<span style="font-size:12px;color:#e11d48;font-weight:800">התמונה תימחק בשמירה</span>';
      };
    }

    bindAsyncButton(sheet.querySelector('#se-j-save'), 'שומר...', async () => {
      const inc = Boolean(sheet.querySelector('#se-j-inc')?.checked);
      const note = sheet.querySelector('#se-j-note').value.trim();

      await saveJournalEntry(store.storeKey, {
        storeId: store.storeId || 0,
        storeName: store.storeName,
        logo: store.logo || '',
        price: store.price || 0,
        rating,
        note,
        favorite,
        incrementOrder: inc
      });
      // Prevent double-incrementing orderCount if a subsequent photo upload fails and user retries Save
      const incEl = sheet.querySelector('#se-j-inc');
      if (incEl) incEl.checked = false;

      if (pendingFile) {
        await uploadStorePhoto(store.storeKey, pendingFile);
      } else if (removePhoto && hasExistingPhoto) {
        await deleteStorePhoto(store.storeKey);
      }

      triggerHaptic('ok');
      showToast('✅ נשמר ביומן המשותף', 'ok');
      closeSpareEatModal();
      if (onSaved) onSaved();
    });

    const delEntryBtn = sheet.querySelector('#se-j-del-entry');
    if (delEntryBtn) {
      bindAsyncButton(delEntryBtn, 'מסיר...', async () => {
        if (!window.confirm(`להסיר את "${store.storeName}" מהמועדפים והיומן (כולל התמונה)?`)) return;
        await deleteJournalEntry(store.storeKey);
        triggerHaptic('warn');
        showToast('🗑️ הוסר מהיומן', 'info');
        closeSpareEatModal();
        if (onSaved) onSaved();
      });
    }
  });
}

// --- 5. Fullscreen Basket Photo Lightbox ---
export function openPhotoLightbox(imgUrl, title = '') {
  if (!imgUrl) return;
  closePhotoLightbox();
  const box = document.createElement('div');
  box.id = 'se-photo-lightbox';
  box.className = 'se-lightbox';
  box.setAttribute('data-v82-flex-stage', '1');
  box.innerHTML = `
    <div class="se-lb-top">
      <span>${escapeHtml(title)}</span>
      <button type="button" class="se-lb-close" id="se-lb-close">✕ סגור</button>
    </div>
    <img src="${escapeHtml(imgUrl)}" alt="${escapeHtml(title)}" />
  `;
  box.querySelector('#se-lb-close').onclick = closePhotoLightbox;
  box.onclick = (e) => { if (e.target === box) closePhotoLightbox(); };
  bindModalTouchLock(box, null);
  document.body.appendChild(box);
  lockBodyScroll(true);
  document.addEventListener('keydown', onSeKeyDown);
  window.app?._v82SyncViewport?.();
}
