// Pulse Duo v8.9.1 — Visual Studio Review & Manual Create Modal (Clone-Code, 1-Tap Paste, Cut-Off Fallback & AI Telemetry, <25 KB)
import {
  VOUCHER_CATEGORIES, QUICK_CLUBS, QUICK_MERCHANTS_DEFAULT,
  inferCategoryFromMerchant, isPlaceholderMerchant, isVoucherZombie,
  stripCvvMentionsClient, getCleanCardNotes, formatIlsShort, escapeHtml,
  computeQuickExpiryPreset, parseLocaleNumber, normalizeExpiryInputClient, triggerHaptic
} from './config.js';
import { imageStore, renderSmartCroppedBlob } from './media-pipeline.js';
import {
  getActionableVouchers, getKnownMerchants, getLatestValidVoucher,
  retryVoucherScan, createManualVoucher, saveManualReview,
  applyBalanceUpdateMerge, deleteVoucherCompletely
} from './queue-service.js';
import {
  bindAsyncButton, showToast, closeModal, openModal, openFullscreenZoom,
  getActiveModalSeq, trackTempCropUrl
} from './modal-core.js';

export function openCreateManualModal() {
  openReviewModal(null, { isCreate: true });
}

export function openReviewModal(voucher, opts = {}) {
  const isCreate = Boolean(opts.isCreate || !voucher);
  const v = voucher || {
    id: '', merchant: '', provider: '', title: '', category: 'אחר',
    voucherType: 'monetary', amountAgorot: 0, code: '', securityCode: '',
    expiryDate: '', redemptionUrl: '', notes: '', status: 'ready'
  };

  const isZombie = !isCreate && isVoucherZombie(v);
  const isFailed = !isCreate && (v.status === 'failed' || isZombie);
  const isQueuedOrProc = !isCreate && (v.status === 'queued' || v.status === 'processing') && !isZombie;
  const mediaId = !isCreate ? (v.imageId || (v.storage?.hasDisplayImage ? v.id : '')) : '';
  const hasCrop = Array.isArray(v.cardBox) && v.cardBox.length === 4;

  const ils = Math.round(((Number(v.amountAgorot) || 0) / 100) * 100) / 100;
  const dup = !isCreate ? v.duplicateMatch : null;
  const conflicts = new Set(Array.isArray(v.conflictFields) ? v.conflictFields : []);
  const isSystemPlaceholder = isPlaceholderMerchant(v.title);
  const initialMerchant = !isPlaceholderMerchant(v.merchant)
    ? v.merchant
    : (!isSystemPlaceholder ? (v.title || '') : '');

  const remainingActionable = !isCreate ? getActionableVouchers(v.id) : [];
  const nextActionable = remainingActionable[0] || null;
  const knownMerchants = Array.from(new Set([...getKnownMerchants(), ...QUICK_MERCHANTS_DEFAULT])).slice(0, 10);

  const latestValidPeer = (!isCreate && (!initialMerchant || !(Number(v.amountAgorot) > 0)))
    ? getLatestValidVoucher(v.id)
    : null;
  const sheetTitle = opts.isClone
    ? '➕ שכפול שובר עם קוד חדש'
    : isCreate
    ? '✍️ הוספת שובר חדש'
    : isFailed
      ? '🖼️ צפייה והשלמת שובר'
      : isQueuedOrProc
        ? '⏳ צפייה בשובר בתור'
        : (v.status === 'needs_review' || dup)
          ? '✏️ אימות והשלמת שובר'
          : '✏️ עריכת פרטי שובר';

  let statusHtml = '';
  if (!isCreate) {
    let tone = '';
    let desc = '';
    if (v.status === 'failed') {
      tone = 'err';
      desc = `❌ <strong>הפענוח האוטומטי נכשל</strong>${v.errorReason ? ` (${escapeHtml(v.errorReason)})` : ''} — אפשר להקליד ידנית מול הצילום, לנסות שוב עם AI, או לבטל.`;
    } else if (isZombie) {
      tone = 'warn';
      desc = '⏳ <strong>הסריקה התעכבה בתור</strong> — אפשר להשלים ידנית כבר עכשיו מול התמונה או לשלוח לסריקה חוזרת.';
    } else if (isQueuedOrProc) {
      desc = '🟣 <strong>השובר בתור לעיבוד ברקע</strong> — אפשר להמתין להתראה או להשלים ולשמור כבר עכשיו.';
    } else if (v.status === 'needs_review') {
      tone = 'warn';
      desc = '⚠️ <strong>נא לבדוק ולהשלים פרטים</strong> מול צילום השובר.';
    }
    if (desc || mediaId) {
      statusHtml = `
        <div class="v80-box ${tone}" style="padding:10px 12px">
          ${desc ? `<div style="font-size:12.5px;line-height:1.45;margin-bottom:8px">${desc}</div>` : ''}
          <div style="display:flex;gap:8px">
            ${mediaId ? '<button type="button" class="v80-btn ghost sm" style="flex:1" id="v80-retry-from-rev">🔄 נסה שוב עם AI</button>' : ''}
            <button type="button" class="v80-btn danger sm" style="${mediaId ? 'flex:1' : 'width:100%'}" id="v80-del-voucher">🗑️ בטל ומחק</button>
          </div>
        </div>`;
    }
  }

  const dupHtml = dup ? `
    <div class="v80-box warn">
      <div style="font-weight:900;font-size:13.5px">${dup.type === 'balance_update' ? '🔄 זוהה עדכון יתרה לשובר קיים!' : '⚠️ זוהה שובר כפול'}</div>
      <div style="margin:5px 0 8px;font-size:12.5px">
        עסק קיים: <strong>${escapeHtml(dup.existingMerchant || 'ללא שם')}</strong> •
        יתרה קודמת: ₪${Math.round((dup.previousAmountAgorot || 0) / 100)} ← חדשה: ₪${ils}
      </div>
      <div style="display:flex;gap:8px">
        ${dup.type === 'balance_update' ? '<button type="button" class="v80-btn primary sm" style="flex:1" id="v80-merge-bal">✅ עדכן שובר קיים</button>' : ''}
        <button type="button" class="v80-btn danger sm" style="flex:1" id="v80-del-dup">🗑️ מחק כפילות</button>
      </div>
    </div>` : '';

  const conflictHtml = conflicts.size > 0
    ? '<div class="v80-box warn" style="font-size:12.5px;padding:9px 12px">⚖️ <strong>אי-הסכמה בין מודלים:</strong> נא לוודא את השדות המסומנים בצהוב מול צילום השובר.</div>'
    : '';

  const imgHtml = mediaId ? `
    <div class="v80-barcode-stage" style="padding:10px;margin-bottom:10px">
      <div id="v80-rev-img-slot" style="min-height:44px;font-size:12.5px;color:#475569;font-weight:700">טוען צילום שובר...</div>
      <div id="v80-rev-img-tools" style="display:none;justify-content:center;gap:6px;margin-top:8px">
        <button type="button" class="v80-btn ghost sm" id="v80-rev-zoom-btn">🔍 הגדל לקריאה</button>
        ${hasCrop ? '<button type="button" class="v80-btn ghost sm" id="v80-rev-crop-btn">✂️ מיקוד בכרטיס</button>' : ''}
      </div>
    </div>` : '';

  const attachPhotoHtml = isCreate ? `
    <div class="v80-box" style="padding:10px 12px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <span style="font-size:12.5px;font-weight:800" id="v80-attach-lbl">📎 צרף תמונת ברקוד (אופציונלי — ברקוד Code 128 ייווצר אוטומטית)</span>
        <button type="button" class="v80-btn ghost sm" id="v80-attach-btn">🖼️ בחר</button>
      </div>
      <input type="file" id="v80-attach-inp" accept="image/*,application/pdf" style="display:none" />
    </div>` : '';

  openModal('review', `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px">
      <h3 style="margin:0;font-size:18px;font-weight:900">${sheetTitle}</h3>
      <div style="display:flex;align-items:center;gap:6px">
        ${nextActionable ? `<span class="v81-badge-rem">עוד ${remainingActionable.length} לטיפול</span>` : ''}
        <button type="button" class="v80-btn ghost sm" id="v80-rev-close">✕</button>
      </div>
    </div>

    ${statusHtml}
    ${dupHtml}
    ${conflictHtml}
    ${latestValidPeer ? `
      <div class="v80-box" style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 11px">
        <div style="font-size:12px;font-weight:700;min-width:0">צילום חתוך בלי כותרת? שייך ל-<strong>${escapeHtml(latestValidPeer.merchant)}</strong>${Number(latestValidPeer.amountAgorot) > 0 ? ` (${escapeHtml(formatIlsShort(latestValidPeer.amountAgorot))})` : ''}</div>
        <button type="button" class="v80-btn primary sm" id="v89-copy-from-latest" style="flex-shrink:0">העתק פרטים</button>
      </div>` : ''}
    ${imgHtml}
    ${attachPhotoHtml}

    <label class="v80-label">שם העסק / הרשת</label>
    <input class="v80-input" id="v80-f-merchant" value="${escapeHtml(initialMerchant)}" placeholder="למשל: רמי לוי / שופרסל / Babylon Park" />
    <div class="v80-chip-row" id="v80-merch-chips">
      ${knownMerchants.map((m) => `<button type="button" class="v80-pill-opt" data-merch="${escapeHtml(m)}">${escapeHtml(m)}</button>`).join('')}
    </div>

    <label class="v80-label">קטגוריה</label>
    <div class="v80-chip-row" id="v80-cat-chips">
      ${VOUCHER_CATEGORIES.map((c) => `<button type="button" class="v80-pill-opt ${(v.category || 'אחר') === c.id ? 'active' : ''}" data-cat="${c.id}">${c.icon} ${c.short}</button>`).join('')}
    </div>

    <div class="v80-grid-2">
      <div>
        <label class="v80-label">יתרה (₪)</label>
        <input class="v80-input ${conflicts.has('amount') ? 'conflict' : ''}" id="v80-f-amount" dir="ltr" inputmode="decimal" value="${ils || ''}" placeholder="150" />
      </div>
      <div>
        <label class="v80-label">מועדון / מנפיק (אופציונלי)</label>
        <input class="v80-input" id="v80-f-provider" value="${escapeHtml(v.provider || '')}" placeholder="טוב+ / ביחד בשבילך" />
      </div>
    </div>
    <div class="v80-chip-row" id="v80-club-chips">
      ${QUICK_CLUBS.map((cl) => `<button type="button" class="v80-pill-opt" data-club="${escapeHtml(cl)}">${escapeHtml(cl)}</button>`).join('')}
    </div>

    <div class="v80-grid-code">
      <div>
        <label class="v80-label">קוד שובר / מספר כרטיס</label>
        <div style="display:flex;gap:6px;align-items:center">
          <input class="v80-input ${conflicts.has('code') ? 'conflict' : ''}" style="flex:1;min-width:0;margin-bottom:0" id="v80-f-code" dir="ltr" value="${escapeHtml(v.code || '')}" placeholder="מספר כרטיס / קוד קופון" />
          <button type="button" class="v80-btn ghost sm" id="v89-paste-code" style="height:44px;padding:0 11px;flex-shrink:0">📋 הדבק</button>
        </div>
      </div>
      <div>
        <label class="v80-label">CVV / קוד</label>
        <input class="v80-input ${conflicts.has('securityCode') ? 'conflict' : ''}" id="v80-f-cvv" dir="ltr" inputmode="numeric" value="${escapeHtml(v.securityCode || '')}" placeholder="123" />
      </div>
    </div>

    <label class="v80-label">תוקף (07/28 או 2028-07-31)</label>
    <input class="v80-input ${conflicts.has('expiryDate') ? 'conflict' : ''}" id="v80-f-expiry" dir="ltr" value="${escapeHtml(v.expiryDate || '')}" placeholder="07/28" />
    <div class="v80-chip-row" id="v80-exp-chips">
      <button type="button" class="v80-pill-opt" data-exp="eom">סוף החודש</button>
      <button type="button" class="v80-pill-opt" data-exp="+3m">+3 חודשים</button>
      <button type="button" class="v80-pill-opt" data-exp="+1y">+שנה</button>
      <button type="button" class="v80-pill-opt" data-exp="+5y">+5 שנים</button>
      <button type="button" class="v80-pill-opt" data-exp="none">ללא תוקף</button>
    </div>

    <label class="v80-label">הערות / תיאור הטבה (אופציונלי)</label>
    <input class="v80-input" id="v80-f-notes" value="${escapeHtml(getCleanCardNotes(v))}" placeholder="למשל: תקף בימי א-ה, כרטיס זוגי..." />

    <div style="display:flex;gap:8px;margin-top:4px">
      ${nextActionable ? `
        <button type="button" class="v80-btn primary" style="flex:1.3;padding:13px" id="v80-save-next">💾 שמור ועבור להבא ←</button>
        <button type="button" class="v80-btn ok" style="flex:0.9;padding:13px" id="v80-save-close">💾 שמור</button>
      ` : `
        <button type="button" class="v80-btn ok" style="flex:1.3;padding:13px;font-size:15px" id="v80-save-close">
          ${isCreate ? '✅ הוסף שובר לארנק' : '💾 שמור והפוך לפעיל'}
        </button>
        <button type="button" class="v80-btn ghost" style="flex:0.85;padding:13px;font-size:13px" id="v89-save-clone">➕ שמור + קוד נוסף</button>
      `}
    </div>
  `, async (sheet, modalSeq) => {
    sheet.querySelector('#v80-rev-close').onclick = closeModal;

    let selectedCat = v.category || 'אחר';
    let userPickedCat = Boolean(!isCreate && v.category && v.category !== 'אחר');
    let attachedFile = null;

    const selectCatUI = (catId) => {
      selectedCat = catId;
      sheet.querySelectorAll('#v80-cat-chips [data-cat]').forEach((x) => x.classList.toggle('active', x.dataset.cat === catId));
    };

    const merchInp = sheet.querySelector('#v80-f-merchant');
    const codeInp = sheet.querySelector('#v80-f-code');
    const copyLatestBtn = sheet.querySelector('#v89-copy-from-latest');
    if (copyLatestBtn && latestValidPeer) {
      copyLatestBtn.onclick = () => {
        if (!merchInp.value.trim() && latestValidPeer.merchant) merchInp.value = latestValidPeer.merchant;
        const provInp = sheet.querySelector('#v80-f-provider');
        if (provInp && !provInp.value.trim() && latestValidPeer.provider) provInp.value = latestValidPeer.provider;
        const amtInp = sheet.querySelector('#v80-f-amount');
        const peerIls = Math.round(((Number(latestValidPeer.initialAmountAgorot || latestValidPeer.amountAgorot) || 0) / 100) * 100) / 100;
        if (amtInp && (!amtInp.value || Number(amtInp.value) === 0) && peerIls > 0) amtInp.value = String(peerIls);
        const expInp = sheet.querySelector('#v80-f-expiry');
        if (expInp && !expInp.value.trim() && latestValidPeer.expiryDate) expInp.value = latestValidPeer.expiryDate;
        if (latestValidPeer.category) selectCatUI(latestValidPeer.category);
        triggerHaptic('ok');
        showToast(`✅ הועתקו פרטים מ-${latestValidPeer.merchant}`, 'ok');
      };
    }
    const pasteCodeBtn = sheet.querySelector('#v89-paste-code');
    if (pasteCodeBtn && codeInp) {
      pasteCodeBtn.onclick = async () => {
        try {
          const clip = await navigator.clipboard?.readText?.();
          const cleaned = String(clip || '').trim();
          if (cleaned) {
            codeInp.value = cleaned;
            triggerHaptic('ok');
            showToast('📋 הקוד הודבק', 'ok');
          } else {
            codeInp.focus();
            showToast('הלוח ריק — הדבק ידנית', 'info');
          }
        } catch {
          codeInp.focus();
          showToast('הקש לחיצה ארוכה להדבקה', 'info');
        }
      };
    }
    if (opts.focusCode && codeInp) {
      setTimeout(() => { try { codeInp.focus(); } catch {} }, 120);
    }
    const maybeAutoCat = () => {
      if (userPickedCat) return;
      const inferred = inferCategoryFromMerchant(merchInp.value);
      if (inferred) selectCatUI(inferred);
    };
    merchInp.addEventListener('input', maybeAutoCat);

    sheet.querySelectorAll('#v80-merch-chips [data-merch]').forEach((b) => {
      b.onclick = () => { merchInp.value = b.dataset.merch; maybeAutoCat(); };
    });
    sheet.querySelectorAll('#v80-club-chips [data-club]').forEach((b) => {
      b.onclick = () => { sheet.querySelector('#v80-f-provider').value = b.dataset.club; };
    });
    sheet.querySelectorAll('#v80-cat-chips [data-cat]').forEach((b) => {
      b.onclick = () => { userPickedCat = true; selectCatUI(b.dataset.cat); };
    });
    sheet.querySelectorAll('#v80-exp-chips [data-exp]').forEach((b) => {
      b.onclick = () => { sheet.querySelector('#v80-f-expiry').value = computeQuickExpiryPreset(b.dataset.exp); };
    });

    const attachBtn = sheet.querySelector('#v80-attach-btn');
    const attachInp = sheet.querySelector('#v80-attach-inp');
    if (attachBtn && attachInp) {
      attachBtn.onclick = () => attachInp.click();
      attachInp.onchange = () => {
        attachedFile = attachInp.files?.[0] || null;
        const lbl = sheet.querySelector('#v80-attach-lbl');
        if (lbl) lbl.textContent = attachedFile ? `🖼️ צורף: ${attachedFile.name}` : '📎 צרף תמונת ברקוד (אופציונלי)';
      };
    }

    bindAsyncButton(sheet.querySelector('#v80-merge-bal'), 'ממזג...', async () => {
      await applyBalanceUpdateMerge(v);
      closeModal();
    });
    bindAsyncButton(sheet.querySelector('#v80-del-dup'), 'מוחק...', async () => {
      await deleteVoucherCompletely(v, { keepCodeIndex: true });
      closeModal();
    });
    const retryBtn = sheet.querySelector('#v80-retry-from-rev');
    if (retryBtn) {
      retryBtn.onclick = async () => { closeModal(); await retryVoucherScan(v.id); };
    }
    bindAsyncButton(sheet.querySelector('#v80-del-voucher'), 'מוחק...', async () => {
      const label = initialMerchant || 'שובר זה';
      if (!window.confirm(`לבטל ולמחוק לצמיתות את "${label}"?`)) return;
      await deleteVoucherCompletely(v);
      showToast('🗑️ השובר בוטל ונמחק', 'ok');
      const freshNext = getActionableVouchers(v.id)[0] || null;
      if (freshNext) openReviewModal(freshNext);
      else closeModal();
    });

    const performSave = async (openNextAfter, cloneAfter = false) => {
      const merchantVal = merchInp.value.trim();
      const providerVal = sheet.querySelector('#v80-f-provider').value.trim();
      const codeVal = sheet.querySelector('#v80-f-code').value.trim();
      const amt = parseLocaleNumber(sheet.querySelector('#v80-f-amount').value);
      if (!Number.isFinite(amt) || amt < 0) {
        showToast('⚠️ סכום יתרה לא תקין', 'error');
        return;
      }
      if (!merchantVal && !codeVal && amt <= 0) {
        showToast('⚠️ נא להזין לפחות שם עסק, קוד שובר או יתרה', 'error');
        return;
      }
      const expCheck = normalizeExpiryInputClient(sheet.querySelector('#v80-f-expiry').value);
      if (!expCheck.ok) {
        showToast(`⚠️ ${expCheck.error}`, 'error');
        return;
      }
      const cvv = sheet.querySelector('#v80-f-cvv').value.trim();
      const cleanedNotes = stripCvvMentionsClient(sheet.querySelector('#v80-f-notes').value);
      const finalNotes = cvv ? (cleanedNotes ? `CVV: ${cvv} • ${cleanedNotes}` : `CVV: ${cvv}`) : cleanedNotes;
      const finalTitle = merchantVal || (!isSystemPlaceholder ? v.title : '') || 'שובר';

      const fields = {
        merchant: merchantVal,
        provider: providerVal,
        title: finalTitle,
        category: selectedCat,
        voucherType: amt > 0 ? 'monetary' : 'benefit',
        code: codeVal,
        securityCode: cvv,
        amountAgorot: Math.round(amt * 100),
        initialAmountAgorot: (Array.isArray(v.balanceHistory) && v.balanceHistory.length > 0 && v.initialAmountAgorot)
          ? v.initialAmountAgorot
          : Math.round(amt * 100),
        expiryDate: expCheck.value,
        notes: finalNotes
      };

      if (!isCreate && v.aiMeta) {
        const corrected = [];
        if (String(v.merchant || '').trim() !== merchantVal) corrected.push('merchant');
        if (String(v.provider || '').trim() !== providerVal) corrected.push('provider');
        if (String(v.code || '').trim() !== codeVal) corrected.push('code');
        if ((Number(v.amountAgorot) || 0) !== fields.amountAgorot) corrected.push('amount');
        if (String(v.expiryDate || '').trim() !== expCheck.value) corrected.push('expiryDate');
        if (String(v.securityCode || '').trim() !== cvv) corrected.push('securityCode');
        if (corrected.length > 0) {
          fields.aiMeta = { ...v.aiMeta, userCorrectedFields: Array.from(new Set([...(v.aiMeta.userCorrectedFields || []), ...corrected])) };
        }
      }

      if (isCreate) {
        await createManualVoucher(fields, attachedFile);
        triggerHaptic('ok');
        if (cloneAfter) {
          openReviewModal({ ...fields, code: '', securityCode: '' }, { isCreate: true, focusCode: true, isClone: true });
          return;
        }
        closeModal();
        return;
      }

      await saveManualReview(v, fields);
      triggerHaptic('ok');
      if (cloneAfter) {
        openReviewModal({ ...fields, code: '', securityCode: '' }, { isCreate: true, focusCode: true, isClone: true });
        return;
      }
      const freshNext = openNextAfter ? (getActionableVouchers(v.id)[0] || null) : null;
      if (freshNext) openReviewModal(freshNext);
      else closeModal();
    };

    bindAsyncButton(sheet.querySelector('#v80-save-close'), 'שומר...', () => performSave(false, false));
    bindAsyncButton(sheet.querySelector('#v80-save-next'), 'שומר...', () => performSave(true, false));
    bindAsyncButton(sheet.querySelector('#v89-save-clone'), 'שומר...', () => performSave(false, true));

    if (mediaId) {
      const imgSlot = sheet.querySelector('#v80-rev-img-slot');
      const imgTools = sheet.querySelector('#v80-rev-img-tools');
      try {
        const fullBlob = await imageStore.getBlob(mediaId, v.createdAtMs || 0);
        if (modalSeq !== getActiveModalSeq()) return;
        const fullUrl = await imageStore.getUrl(mediaId, v.createdAtMs || 0);
        if (modalSeq !== getActiveModalSeq()) return;

        let croppedUrl = null;
        let showingCrop = false;
        if (hasCrop) {
          try {
            const croppedBlob = await renderSmartCroppedBlob(fullBlob, v.cardBox, 20);
            if (modalSeq !== getActiveModalSeq()) return;
            if (croppedBlob) {
              croppedUrl = URL.createObjectURL(croppedBlob);
              trackTempCropUrl(croppedUrl);
            }
          } catch {}
        }

        const renderPreview = () => {
          const activeUrl = (showingCrop && croppedUrl) ? croppedUrl : fullUrl;
          imgSlot.innerHTML = `<img class="v80-barcode-img" style="max-height:33dvh" id="v80-rev-img-el" src="${activeUrl}" alt="צילום שובר" />`;
          const imgEl = imgSlot.querySelector('#v80-rev-img-el');
          if (imgEl) imgEl.onclick = () => openFullscreenZoom(activeUrl, { upright: true });
          const cropBtn = sheet.querySelector('#v80-rev-crop-btn');
          if (cropBtn) cropBtn.textContent = showingCrop ? '🖼️ צילום מלא' : '✂️ מיקוד בכרטיס';
        };
        renderPreview();
        imgTools.style.display = 'flex';
        sheet.querySelector('#v80-rev-zoom-btn').onclick = () => {
          openFullscreenZoom((showingCrop && croppedUrl) ? croppedUrl : fullUrl, { upright: true });
        };
        const cropBtn = sheet.querySelector('#v80-rev-crop-btn');
        if (cropBtn) cropBtn.onclick = () => { showingCrop = !showingCrop; renderPreview(); };
      } catch {
        imgSlot.textContent = 'אין צילום זמין לצפייה — ניתן להקליד ידנית או למחוק';
      }
    }
  });
}
