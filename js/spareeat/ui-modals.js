// Pulse Duo — SpareEat Radar v1.1.2 Modals (Date Scheduler, Shared Journal Rating + Photo + Delete, Lightbox)
import { escapeHtml, triggerHaptic } from '../vouchers/config.js';
import { injectModalStyles, showToast, bindAsyncButton } from '../vouchers/ui-modals.js';
import {
  getRadarConfig, armWatch, saveJournalEntry, deleteJournalEntry, uploadStorePhoto,
  deleteStorePhoto, getStorePhotoUrl, todayIsraelISO, formatShortDateHe
} from './api.js';

const RATING_LABELS = {
  0: 'בחר דירוג פנימי (אופציונלי)',
  1: '1 — לא לחזור ❌',
  2: '2 — מאכזב 😕',
  3: '3 — סביר 👍',
  4: '4 — שווה מאוד! 😋',
  5: '5 — חובה! 🏆'
};

let tempPreviewUrl = '';
let prevBodyOverflow = '';

function revokeTempPreview() {
  if (tempPreviewUrl) {
    try { URL.revokeObjectURL(tempPreviewUrl); } catch {}
    tempPreviewUrl = '';
  }
}

function lockBodyScroll(lock) {
  if (lock) {
    if (!document.body.dataset.seScrollLocked) {
      prevBodyOverflow = document.body.style.overflow || '';
      document.body.dataset.seScrollLocked = '1';
      document.body.style.overflow = 'hidden';
    }
  } else if (document.body.dataset.seScrollLocked === '1') {
    document.body.style.overflow = prevBodyOverflow;
    delete document.body.dataset.seScrollLocked;
  }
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

export function closeSpareEatModal() {
  revokeTempPreview();
  const el = document.getElementById('se-active-modal');
  if (el) el.remove();
  if (!document.getElementById('se-photo-lightbox')) {
    document.removeEventListener('keydown', onSeKeyDown);
    lockBodyScroll(false);
    window.app?._v82RecoverViewport?.();
  }
}

function openSeSheet(innerHtml, onMount) {
  injectModalStyles();
  closeSpareEatModal();
  const wrap = document.createElement('div');
  wrap.id = 'se-active-modal';
  wrap.className = 'v80-backdrop se-backdrop';
  wrap.innerHTML = `<div class="v80-sheet"><div class="v80-grabber"></div>${innerHtml}</div>`;
  wrap.addEventListener('click', (e) => { if (e.target === wrap) closeSpareEatModal(); });
  document.body.appendChild(wrap);
  lockBodyScroll(true);
  document.addEventListener('keydown', onSeKeyDown);
  if (onMount) onMount(wrap.querySelector('.v80-sheet'));
}

function nextWeekdayISO(targetDow) {
  const base = todayIsraelISO(0);
  const [y, m, d] = base.split('-').map(Number);
  const curDow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  let diff = (targetDow - curDow + 7) % 7;
  if (diff === 0) diff = 7;
  return todayIsraelISO(diff);
}

// --- 1. Specific Date Scheduler Modal ---
export function openScheduleModal(store, { onArmed } = {}) {
  const { activeUser } = getRadarConfig();
  const minDate = todayIsraelISO(0);
  const tomorrow = todayIsraelISO(1);
  const nextThu = nextWeekdayISO(4);
  const nextFri = nextWeekdayISO(5);

  let selectedDate = tomorrow;
  let selectedWho = activeUser;

  openSeSheet(`
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px">
      <h3 style="margin:0;font-size:17px;font-weight:900">📅 תזמון מעקב לתאריך</h3>
      <button type="button" class="v80-btn ghost sm" id="se-sch-close">✕</button>
    </div>

    <div class="v80-box" style="margin-bottom:12px">
      <div style="font-size:15px;font-weight:900">${escapeHtml(store.storeName)}</div>
      <div style="font-size:12px;opacity:0.78;margin-top:3px">
        הרדאר יישן אוטומטית ויתעורר ב-<bdi dir="ltr">07:30</bdi> בבוקר של היום שלפני (לתפוס גם סלים שנפתחים מראש וגם תגבורים באותו היום).
      </div>
    </div>

    <label class="v80-label">בחירה מהירה</label>
    <div class="v80-chip-row" id="se-sch-chips">
      <button type="button" class="v80-pill-opt active" data-dt="${tomorrow}">מחר (<bdi dir="ltr">${tomorrow.slice(8, 10)}/${tomorrow.slice(5, 7)}</bdi>)</button>
      <button type="button" class="v80-pill-opt" data-dt="${nextThu}">חמישי (<bdi dir="ltr">${nextThu.slice(8, 10)}/${nextThu.slice(5, 7)}</bdi>)</button>
      <button type="button" class="v80-pill-opt" data-dt="${nextFri}">שישי (<bdi dir="ltr">${nextFri.slice(8, 10)}/${nextFri.slice(5, 7)}</bdi>)</button>
    </div>

    <label class="v80-label">או תאריך איסוף מדויק</label>
    <input type="date" class="v80-input se-date-input" id="se-sch-date" min="${minDate}" value="${selectedDate}" dir="ltr" />

    <label class="v80-label">למי לשלוח התראה?</label>
    <div class="v80-chip-row" id="se-sch-who">
      <button type="button" class="v80-pill-opt ${selectedWho === 'ronen' ? 'active' : ''}" data-who="ronen">רונן</button>
      <button type="button" class="v80-pill-opt ${selectedWho === 'adi' ? 'active' : ''}" data-who="adi">עדי</button>
      <button type="button" class="v80-pill-opt ${selectedWho === 'both' ? 'active' : ''}" data-who="both">שנינו</button>
    </div>

    <button type="button" class="v80-btn primary" style="width:100%;padding:13px;font-size:14.5px;margin-top:6px" id="se-sch-submit">
      🔔 דרוך מעקב לתאריך
    </button>
  `, (sheet) => {
    sheet.querySelector('#se-sch-close').onclick = closeSpareEatModal;
    const dateInp = sheet.querySelector('#se-sch-date');

    const syncDateChips = () => {
      sheet.querySelectorAll('#se-sch-chips [data-dt]').forEach((b) => {
        b.classList.toggle('active', b.dataset.dt === selectedDate);
      });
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
      await armWatch({
        storeKey: store.storeKey,
        storeId: store.storeId || 0,
        storeName: store.storeName,
        logo: store.logo || '',
        price: store.price || 0,
        nextPickupHour: store.nextPickupHour || '',
        targetDate: selectedDate,
        who: selectedWho
      });
      triggerHaptic('ok');
      showToast(`🔔 מעקב תוזמן ל-${formatShortDateHe(selectedDate)}`, 'ok');
      closeSpareEatModal();
      if (onArmed) onArmed();
    });
  });
}

// --- 2. Shared Journal / Purchase / Rating / Photo / Delete Modal ---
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
          ? `<img src="${url}" alt="תמונת סל" style="max-width:100%;max-height:170px;border-radius:12px;object-fit:cover" />`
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
      previewEl.innerHTML = `<img src="${tempPreviewUrl}" alt="תצוגה מקדימה" style="max-width:100%;max-height:170px;border-radius:12px;object-fit:cover" />`;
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

// --- 3. Fullscreen Basket Photo Lightbox ---
export function openPhotoLightbox(imgUrl, title = '') {
  if (!imgUrl) return;
  closePhotoLightbox();
  const box = document.createElement('div');
  box.id = 'se-photo-lightbox';
  box.className = 'se-lightbox';
  box.innerHTML = `
    <div class="se-lb-top">
      <span>${escapeHtml(title)}</span>
      <button type="button" class="se-lb-close" id="se-lb-close">✕ סגור</button>
    </div>
    <img src="${imgUrl}" alt="${escapeHtml(title)}" />
  `;
  box.querySelector('#se-lb-close').onclick = closePhotoLightbox;
  box.onclick = (e) => { if (e.target === box) closePhotoLightbox(); };
  document.body.appendChild(box);
  lockBodyScroll(true);
  document.addEventListener('keydown', onSeKeyDown);
}
