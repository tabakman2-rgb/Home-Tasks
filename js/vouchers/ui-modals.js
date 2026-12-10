// Pulse Duo v7.9.1 — Checkout 2.0 (Quiet Zone, Smart Crop, Landscape Zoom, Partial+Expense Bridge, Web Share) + Queue UI
import {
  ZOMBIE_TIMEOUT_MS, getPulseConfig, saveEdgeOverrides,
  stripCvvMentionsClient, formatCardDisplay, formatBytesMB, escapeHtml, parseLocaleNumber, normalizeExpiryInputClient
} from './config.js';
import { imageStore, renderSmartCroppedBlob } from './media-pipeline.js';
import {
  voucherState, enqueueFiles, enqueueText, retryVoucherScan,
  saveManualReview, applyBalanceUpdateMerge, applyPartialRedemption,
  markVoucherRedeemed, deleteVoucherCompletely, refreshStorageStats, refreshVouchersFromCloud
} from './queue-service.js';

let wakeLockSentinel = null;
let activeModalKind = null;
let activeModalSeq = 0;
let tempCropUrls = [];

function bindAsyncButton(btn, busyText, fn) {
  if (!btn) return;
  btn.onclick = async (e) => {
    if (btn.disabled) return;
    const origText = btn.textContent;
    btn.disabled = true;
    if (busyText) btn.textContent = busyText;
    try {
      await fn(e);
    } catch (err) {
      showToast(`❌ ${err?.message || 'שגיאה בפעולה'}`, 'error');
    } finally {
      if (btn.isConnected) { btn.disabled = false; btn.textContent = origText; }
    }
  };
}

function revokeTempCropUrls() {
  for (const u of tempCropUrls) { try { URL.revokeObjectURL(u); } catch {} }
  tempCropUrls = [];
}

function injectStyles() {
  if (document.getElementById('v78-vouchers-style')) return;
  const style = document.createElement('style');
  style.id = 'v78-vouchers-style';
  style.textContent = `
    #v78-toast-host { position: fixed; top: max(12px, env(safe-area-inset-top)); left: 12px; right: 12px; z-index: 99999; display: flex; flex-direction: column; gap: 8px; pointer-events: none; direction: rtl; }
    .v78-toast { pointer-events: auto; background: rgba(20,24,34,0.96); color: #fff; padding: 12px 14px; border-radius: 14px; box-shadow: 0 8px 28px rgba(0,0,0,0.35); display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 14px; border: 1px solid rgba(255,255,255,0.12); backdrop-filter: blur(10px); }
    .v78-toast.ok { border-color: #22c55e; }
    .v78-toast.error { border-color: #ef4444; }
    .v78-toast button { background: #3b82f6; color: #fff; border: 0; border-radius: 9px; padding: 6px 11px; font-size: 13px; font-weight: 600; cursor: pointer; flex-shrink: 0; }
    #v78-fab-bar { position: fixed; bottom: max(76px, calc(env(safe-area-inset-bottom) + 68px)); left: 14px; z-index: 9500; display: flex; gap: 8px; direction: rtl; }
    .v78-fab-btn { background: linear-gradient(135deg, #2563eb, #4f46e5); color: #fff; border: 0; border-radius: 999px; padding: 10px 14px; font-size: 13px; font-weight: 700; box-shadow: 0 6px 18px rgba(37,99,235,0.38); cursor: pointer; display: flex; align-items: center; gap: 6px; }
    .v78-fab-btn.compact { padding: 8px 11px; font-size: 12px; opacity: 0.9; }
    .v78-modal-backdrop { position: fixed; inset: 0; z-index: 99990; background: rgba(7,10,18,0.74); backdrop-filter: blur(6px); display: flex; align-items: flex-end; justify-content: center; direction: rtl; }
    .v78-sheet { width: 100%; max-width: 520px; max-height: 90dvh; overflow-y: auto; overscroll-behavior: contain; background: #111827; color: #f8fafc; border-radius: 22px 22px 0 0; padding: 18px 16px max(22px, env(safe-area-inset-bottom)); box-shadow: 0 -10px 35px rgba(0,0,0,0.5); border-top: 1px solid rgba(255,255,255,0.12); }
    .v78-sheet h3 { margin: 0 0 12px; font-size: 18px; display: flex; align-items: center; justify-content: space-between; }
    .v78-card { background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.1); border-radius: 14px; padding: 12px; margin-bottom: 10px; }
    .v78-card.needs_review { border-color: #f59e0b; background: rgba(245,158,11,0.08); }
    .v78-card.failed, .v78-card.zombie { border-color: #ef4444; background: rgba(239,68,68,0.08); }
    .v78-card.processing { border-color: #3b82f6; background: rgba(59,130,246,0.08); }
    .v78-card.queued { border-color: #a855f7; background: rgba(168,85,247,0.09); }
    .v78-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    .v78-btn { background: #2563eb; color: #fff; border: 0; border-radius: 10px; padding: 8px 12px; font-size: 13px; font-weight: 600; cursor: pointer; }
    .v78-btn.ok { background: #16a34a; }
    .v78-btn.warn { background: #d97706; }
    .v78-btn.danger { background: #dc2626; }
    .v78-btn.ghost { background: rgba(255,255,255,0.1); }
    .v78-input, .v78-textarea { width: 100%; box-sizing: border-box; background: rgba(255,255,255,0.08); color: #fff; border: 1px solid rgba(255,255,255,0.18); border-radius: 10px; padding: 10px 12px; font-size: 16px; margin-bottom: 10px; }
    .v78-input.conflict { border-color: #f59e0b; box-shadow: 0 0 0 2px rgba(245,158,11,0.35); }
    .v78-meter { height: 8px; border-radius: 99px; background: rgba(255,255,255,0.12); overflow: hidden; display: flex; margin: 6px 0; }
    .v78-meter-disp { background: #3b82f6; height: 100%; }
    .v78-meter-orig { background: #f59e0b; height: 100%; }
    .v78-quiet-zone { background: #FFFFFF; padding: 18px; border-radius: 14px; display: inline-block; max-width: 100%; box-sizing: border-box; box-shadow: 0 4px 18px rgba(0,0,0,0.3); }
    .v78-barcode-img { width: 100%; max-height: 48dvh; object-fit: contain; display: block; background: #fff; }
    .v78-fs-zoom { position: fixed; inset: 0; z-index: 99998; background: #FFFFFF; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: max(64px, calc(env(safe-area-inset-top) + 48px)) 16px max(24px, env(safe-area-inset-bottom)); box-sizing: border-box; }
    .v78-fs-zoom img { max-width: 82dvh; max-height: 84dvw; transform: rotate(90deg); object-fit: contain; }
    .v78-fs-close { position: fixed; top: max(16px, env(safe-area-inset-top)); right: 16px; z-index: 99999; background: #111827; color: #fff; border: 0; border-radius: 999px; padding: 10px 16px; font-weight: 700; font-size: 14px; cursor: pointer; }
  `;
  document.head.appendChild(style);
}

export function showToast(message, tone = 'info', action = null) {
  injectStyles();
  let host = document.getElementById('v78-toast-host');
  if (!host) { host = document.createElement('div'); host.id = 'v78-toast-host'; document.body.appendChild(host); }
  const el = document.createElement('div');
  el.className = `v78-toast ${tone}`;
  el.innerHTML = `<span>${escapeHtml(message)}</span>`;
  if (action && typeof action.onClick === 'function') {
    const btn = document.createElement('button');
    btn.textContent = action.label;
    btn.onclick = (e) => { e.stopPropagation(); el.remove(); action.onClick(); };
    el.appendChild(btn);
  }
  el.onclick = () => el.remove();
  host.appendChild(el);
  setTimeout(() => el.remove(), action ? 9000 : 4200);
}

export async function acquireWakeLock() {
  try {
    if ('wakeLock' in navigator && !wakeLockSentinel) {
      wakeLockSentinel = await navigator.wakeLock.request('screen');
      wakeLockSentinel.addEventListener('release', () => { wakeLockSentinel = null; });
    }
  } catch {}
}

export async function releaseWakeLock() {
  try { if (wakeLockSentinel) { await wakeLockSentinel.release(); wakeLockSentinel = null; } } catch {}
}

export function isCheckoutModalOpen() {
  return activeModalKind === 'checkout' && Boolean(document.getElementById('v78-active-modal'));
}

async function copyText(val, label) {
  if (!val) return;
  try { await navigator.clipboard.writeText(val); showToast(`📋 ${label} הועתק`, 'ok'); }
  catch { showToast(`לא ניתן להעתיק ${label}`, 'error'); }
}

export function closeModal() {
  const existing = document.getElementById('v78-active-modal');
  if (existing) existing.remove();
  const zoom = document.getElementById('v78-fs-zoom-wrap');
  if (zoom) zoom.remove();
  activeModalKind = null;
  activeModalSeq++;
  revokeTempCropUrls();
  releaseWakeLock();
}

function openModal(kind, innerHtml, onMount) {
  injectStyles();
  closeModal();
  activeModalKind = kind;
  const modalSeq = ++activeModalSeq;
  const wrap = document.createElement('div');
  wrap.id = 'v78-active-modal';
  wrap.className = 'v78-modal-backdrop';
  wrap.innerHTML = `<div class="v78-sheet">${innerHtml}</div>`;
  wrap.addEventListener('click', (e) => { if (e.target === wrap) closeModal(); });
  document.body.appendChild(wrap);
  if (onMount) onMount(wrap.querySelector('.v78-sheet'), modalSeq);
}

function openFullscreenLandscapeZoom(imgUrl) {
  const old = document.getElementById('v78-fs-zoom-wrap');
  if (old) old.remove();
  const wrap = document.createElement('div');
  wrap.id = 'v78-fs-zoom-wrap';
  wrap.className = 'v78-fs-zoom';
  wrap.innerHTML = `<button class="v78-fs-close" id="v78-fs-close-btn">✕ סגור הגדלה</button><img src="${imgUrl}" alt="ברקוד מוגדל" />`;
  wrap.querySelector('#v78-fs-close-btn').onclick = () => wrap.remove();
  wrap.onclick = (e) => { if (e.target === wrap) wrap.remove(); };
  document.body.appendChild(wrap);
}

// v7.9.1 Checkout Modal 2.0 ("מצב קופה 2.0")
export async function openCheckoutModal(voucher) {
  await acquireWakeLock();
  const ils = Math.round((Number(voucher.amountAgorot) || 0) / 100);
  const cleanCode = String(voucher.code || '').replace(/\s+/g, '');
  const hasCrop = Array.isArray(voucher.cardBox) && voucher.cardBox.length === 4;

  openModal('checkout', `
    <h3>
      <span>🎟️ ${escapeHtml(voucher.merchant || voucher.title || 'שובר')}</span>
      <button class="v78-btn ghost" id="v78-close-btn">✕</button>
    </h3>
    <div class="v78-card">
      <div class="v78-row">
        <strong>${ils > 0 ? `יתרה: ₪${ils}` : escapeHtml(voucher.title || '')}</strong>
        <span>${voucher.expiryDate ? `תוקף: ${escapeHtml(voucher.expiryDate)}` : ''}</span>
      </div>
      ${voucher.code ? `
        <div class="v78-row" style="margin-top:10px">
          <code style="font-size:16px;direction:ltr">${escapeHtml(formatCardDisplay(voucher.code))}</code>
          <button class="v78-btn" id="v78-copy-code">📋 העתק מספר</button>
        </div>` : ''}
      ${voucher.securityCode ? `
        <div class="v78-row" style="margin-top:8px">
          <strong style="color:#fbbf24;font-size:16px;direction:ltr">CVV: ${escapeHtml(voucher.securityCode)}</strong>
          <button class="v78-btn warn" id="v78-copy-cvv">📋 העתק CVV</button>
        </div>` : ''}
      ${voucher.notes ? `<div style="margin-top:8px;opacity:0.85;font-size:13px">${escapeHtml(voucher.notes)}</div>` : ''}
    </div>

    <div id="v78-img-slot" style="text-align:center;margin:10px 0;min-height:48px">טוען צילום ברקוד...</div>
    <div class="v78-row" id="v78-img-tools" style="display:none;justify-content:center;margin-bottom:10px">
      ${hasCrop ? '<button class="v78-btn ghost" id="v78-toggle-crop">🖼️ הצג צילום מלא</button>' : ''}
      <button class="v78-btn ghost" id="v78-zoom-land">🔍 הגדל לרוחב</button>
      <button class="v78-btn ghost" id="v78-share-btn">📤 שתף שובר</button>
    </div>

    ${ils > 0 ? `
      <div class="v78-card" id="v78-partial-box" style="display:none">
        <div style="font-size:13px;font-weight:700;margin-bottom:8px">💳 מימוש חלקי + גשר להוצאה</div>
        <label style="font-size:12px">כמה נוצל מהשובר (₪)?</label>
        <input class="v78-input" id="v78-p-used" dir="ltr" inputmode="decimal" value="${ils}" />
        <label style="font-size:12px">סה״כ סכום הקנייה בקופה (אופציונלי — לרישום ההפרש כהוצאה)</label>
        <input class="v78-input" id="v78-p-total" dir="ltr" inputmode="decimal" placeholder="למשל: ${ils + 45}" />
        <label style="display:flex;align-items:center;gap:8px;font-size:13px;margin-bottom:10px">
          <input type="checkbox" id="v78-p-log-exp" checked />
          רשום את ההפרש (אם יש) כהוצאה בארנק
        </label>
        <button class="v78-btn ok" id="v78-p-apply">✅ עדכן יתרה</button>
      </div>` : ''}

    <div class="v78-row" style="margin-top:10px">
      ${ils > 0 ? '<button class="v78-btn warn" id="v78-partial-toggle">💳 שימוש חלקי</button>' : ''}
      <button class="v78-btn ok" id="v78-redeem-keep">✅ סמן כמומש</button>
      <button class="v78-btn danger" id="v78-redeem-purge">🗑️ מומש + מחק תמונה</button>
    </div>
  `, async (sheet, modalSeq) => {
    sheet.querySelector('#v78-close-btn').onclick = closeModal;
    const copyCodeBtn = sheet.querySelector('#v78-copy-code');
    if (copyCodeBtn) copyCodeBtn.onclick = () => copyText(cleanCode, 'מספר כרטיס');
    const copyCvvBtn = sheet.querySelector('#v78-copy-cvv');
    if (copyCvvBtn) copyCvvBtn.onclick = () => copyText(voucher.securityCode, 'CVV');
    bindAsyncButton(sheet.querySelector('#v78-redeem-keep'), 'שומר...', async () => {
      await markVoucherRedeemed(voucher, { purgeImage: false });
      closeModal();
    });
    bindAsyncButton(sheet.querySelector('#v78-redeem-purge'), 'מוחק...', async () => {
      await markVoucherRedeemed(voucher, { purgeImage: true });
      closeModal();
    });

    const partialToggle = sheet.querySelector('#v78-partial-toggle');
    if (partialToggle) {
      partialToggle.onclick = () => {
        const box = sheet.querySelector('#v78-partial-box');
        box.style.display = box.style.display === 'none' ? 'block' : 'none';
      };
      bindAsyncButton(sheet.querySelector('#v78-p-apply'), 'מעדכן...', async () => {
        const usedIls = sheet.querySelector('#v78-p-used').value;
        const totalPurchaseIls = sheet.querySelector('#v78-p-total').value;
        const recordDiff = Boolean(sheet.querySelector('#v78-p-log-exp').checked);
        const ok = await applyPartialRedemption(voucher, { usedIls, totalPurchaseIls, recordDifferenceAsExpense: recordDiff });
        if (ok) closeModal();
      });
    }

    const slot = sheet.querySelector('#v78-img-slot');
    const tools = sheet.querySelector('#v78-img-tools');
    if (voucher.storage?.hasDisplayImage || voucher.imageId) {
      try {
        const fullBlob = await imageStore.getBlob(voucher.imageId || voucher.id, voucher.createdAtMs || 0);
        if (modalSeq !== activeModalSeq) return;
        const fullUrl = await imageStore.getUrl(voucher.imageId || voucher.id, voucher.createdAtMs || 0);
        if (modalSeq !== activeModalSeq) return;
        let croppedBlob = null;
        let croppedUrl = null;
        let showingCrop = false;

        if (hasCrop) {
          try {
            croppedBlob = await renderSmartCroppedBlob(fullBlob, voucher.cardBox, 24);
            if (modalSeq !== activeModalSeq) return;
            if (croppedBlob) {
              croppedUrl = URL.createObjectURL(croppedBlob);
              tempCropUrls.push(croppedUrl);
              showingCrop = true;
            }
          } catch {}
        }
        if (modalSeq !== activeModalSeq) {
          if (croppedUrl) URL.revokeObjectURL(croppedUrl);
          return;
        }

        const renderImg = () => {
          const activeUrl = (showingCrop && croppedUrl) ? croppedUrl : fullUrl;
          slot.innerHTML = `<div class="v78-quiet-zone"><img class="v78-barcode-img" src="${activeUrl}" alt="צילום שובר" /></div>`;
          const cropBtn = sheet.querySelector('#v78-toggle-crop');
          if (cropBtn) cropBtn.textContent = showingCrop ? '🖼️ הצג צילום מלא' : '✂️ כרטיס חתוך לקופה';
        };
        renderImg();
        tools.style.display = 'flex';

        const cropBtn = sheet.querySelector('#v78-toggle-crop');
        if (cropBtn) cropBtn.onclick = () => { showingCrop = !showingCrop; renderImg(); };

        sheet.querySelector('#v78-zoom-land').onclick = () => {
          openFullscreenLandscapeZoom((showingCrop && croppedUrl) ? croppedUrl : fullUrl);
        };

        sheet.querySelector('#v78-share-btn').onclick = async () => {
          const shareBlob = (showingCrop && croppedBlob) ? croppedBlob : fullBlob;
          const shareText = [
            voucher.merchant || voucher.title || 'שובר',
            ils > 0 ? `יתרה: ₪${ils}` : '',
            voucher.code ? `מספר: ${voucher.code}` : '',
            voucher.securityCode ? `CVV: ${voucher.securityCode}` : '',
            voucher.expiryDate ? `תוקף: ${voucher.expiryDate}` : ''
          ].filter(Boolean).join('\n');
          try {
            const file = new File([shareBlob], 'voucher.jpg', { type: 'image/jpeg' });
            if (navigator.canShare && navigator.canShare({ files: [file] })) {
              await navigator.share({ title: voucher.merchant || 'שובר', text: shareText, files: [file] });
            } else if (navigator.share) {
              await navigator.share({ title: voucher.merchant || 'שובר', text: shareText });
            } else {
              await copyText(shareText, 'פרטי השובר');
            }
          } catch {}
        };
      } catch {
        slot.textContent = 'אין צילום שמור (או אופליין לפני משיכה ראשונה)';
      }
    } else {
      slot.textContent = '';
    }
  });
}

export function openReviewModal(voucher) {
  const ils = Math.round((Number(voucher.amountAgorot) || 0) / 100);
  const dup = voucher.duplicateMatch;
  const conflicts = new Set(Array.isArray(voucher.conflictFields) ? voucher.conflictFields : []);
  const conflictBanner = conflicts.size > 0
    ? `<div class="v78-card needs_review" style="font-size:13px">⚖️ <strong>אי-הסכמה בין מודלים:</strong> נא לוודא את השדות המסומנים בצהוב מול צילום השובר.</div>`
    : '';
  const dupHtml = dup ? `
    <div class="v78-card needs_review">
      <strong>${dup.type === 'balance_update' ? '🔄 זוהה עדכון יתרה לשובר קיים!' : '⚠️ זוהה שובר כפול'}</strong>
      <div style="margin:6px 0;font-size:13px">
        עסק קיים: ${escapeHtml(dup.existingMerchant || 'ללא שם')} |
        יתרה קודמת: ₪${Math.round((dup.previousAmountAgorot || 0) / 100)} ← חדשה: ₪${ils}
      </div>
      <div class="v78-row">
        ${dup.type === 'balance_update' ? '<button class="v78-btn" id="v78-merge-bal">✅ עדכן יתרה בשובר הקיים</button>' : ''}
        <button class="v78-btn danger" id="v78-del-dup">🗑️ מחק כפילות</button>
      </div>
    </div>` : '';

  openModal('review', `
    <h3>
      <span>✏️ השלמת / אימות שובר</span>
      <button class="v78-btn ghost" id="v78-close-btn">✕</button>
    </h3>
    ${dupHtml}
    ${conflictBanner}
    <label>שם העסק</label>
    <input class="v78-input" id="v78-f-merchant" value="${escapeHtml(voucher.merchant || '')}" placeholder="למשל: Babylon Park / רמי לוי" />
    <label>מספר כרטיס / קוד</label>
    <input class="v78-input ${conflicts.has('code') ? 'conflict' : ''}" id="v78-f-code" dir="ltr" value="${escapeHtml(voucher.code || '')}" />
    <label>CVV / קוד אבטחה</label>
    <input class="v78-input ${conflicts.has('securityCode') ? 'conflict' : ''}" id="v78-f-cvv" dir="ltr" inputmode="numeric" value="${escapeHtml(voucher.securityCode || '')}" />
    <label>יתרה (₪)</label>
    <input class="v78-input ${conflicts.has('amount') ? 'conflict' : ''}" id="v78-f-amount" dir="ltr" inputmode="decimal" value="${ils || ''}" />
    <label>תוקף (YYYY-MM-DD)</label>
    <input class="v78-input ${conflicts.has('expiryDate') ? 'conflict' : ''}" id="v78-f-expiry" dir="ltr" value="${escapeHtml(voucher.expiryDate || '')}" placeholder="07/28 או 2028-07-31" />
    <label>הערות</label>
    <input class="v78-input" id="v78-f-notes" value="${escapeHtml(voucher.notes || '')}" />
    <div class="v78-row">
      <button class="v78-btn ok" id="v78-save-review">💾 שמור ואשר</button>
      <button class="v78-btn ghost" id="v78-retry-from-rev">🔄 סרוק שוב (מקור)</button>
      <button class="v78-btn danger" id="v78-del-voucher">🗑️ מחק</button>
    </div>
  `, (sheet) => {
    sheet.querySelector('#v78-close-btn').onclick = closeModal;
    const missing = voucher.missingFields || [];
    if (missing.includes('merchant')) setTimeout(() => sheet.querySelector('#v78-f-merchant')?.focus(), 100);
    else if (missing.includes('code') || conflicts.has('code')) setTimeout(() => sheet.querySelector('#v78-f-code')?.focus(), 100);
    else if (conflicts.has('securityCode')) setTimeout(() => sheet.querySelector('#v78-f-cvv')?.focus(), 100);

    bindAsyncButton(sheet.querySelector('#v78-merge-bal'), 'ממזג...', async () => {
      await applyBalanceUpdateMerge(voucher);
      closeModal();
    });
    bindAsyncButton(sheet.querySelector('#v78-del-dup'), 'מוחק...', async () => {
      await deleteVoucherCompletely(voucher, { keepCodeIndex: true });
      closeModal();
    });
    sheet.querySelector('#v78-retry-from-rev').onclick = async () => { closeModal(); await retryVoucherScan(voucher.id); };
    bindAsyncButton(sheet.querySelector('#v78-del-voucher'), 'מוחק...', async () => {
      await deleteVoucherCompletely(voucher);
      closeModal();
    });

    bindAsyncButton(sheet.querySelector('#v78-save-review'), 'שומר...', async () => {
      const amt = parseLocaleNumber(sheet.querySelector('#v78-f-amount').value);
      if (!Number.isFinite(amt) || amt < 0) {
        showToast('⚠️ סכום יתרה לא תקין', 'error');
        return;
      }
      // Fix #8: Normalize manual expiry ("07/28" or "31/07/2028" -> "2028-07-31") so 7/3/0 alerts never skip it
      const expCheck = normalizeExpiryInputClient(sheet.querySelector('#v78-f-expiry').value);
      if (!expCheck.ok) {
        showToast(`⚠️ ${expCheck.error}`, 'error');
        return;
      }
      const cvv = sheet.querySelector('#v78-f-cvv').value.trim();
      const cleanedNotes = stripCvvMentionsClient(sheet.querySelector('#v78-f-notes').value);
      const finalNotes = cvv ? (cleanedNotes ? `CVV: ${cvv} • ${cleanedNotes}` : `CVV: ${cvv}`) : cleanedNotes;
      await saveManualReview(voucher, {
        merchant: sheet.querySelector('#v78-f-merchant').value.trim(),
        code: sheet.querySelector('#v78-f-code').value.trim(),
        securityCode: cvv,
        amountAgorot: Math.round(amt * 100),
        initialAmountAgorot: voucher.initialAmountAgorot || Math.round(amt * 100),
        expiryDate: expCheck.value,
        notes: finalNotes,
        duplicateMatch: null
      });
      closeModal();
    });
  });
}

function buildKvMeterHtml() {
  const st = voucherState.storageStats || {};
  const hardLimit = st.hardLimitBytes || (850 * 1024 * 1024);
  const dispPct = Math.min(100, ((st.displayBytes || 0) / hardLimit) * 100);
  const origPct = Math.min(100 - dispPct, ((st.originalsBytes || 0) / hardLimit) * 100);
  const queuedCount = voucherState.vouchers.filter((v) => v.status === 'queued').length;
  const oversizedWarn = st.oversizedDisplayCount > 0
    ? `<div style="color:#fbbf24;font-size:11px;margin-top:4px">⚠️ זוהו ${st.oversizedDisplayCount} תמונות תצוגה כבדות (>450KB)</div>`
    : '';
  return `
    <div class="v78-row" style="font-size:12px">
      <span>📦 KV חינם: <strong>${formatBytesMB((st.displayBytes || 0) + (st.originalsBytes || 0))}</strong> / 850 MB ${queuedCount > 0 ? `• ⏳ ${queuedCount} בתור` : ''}</span>
      <button class="v78-btn ghost" style="padding:4px 8px;font-size:11px" id="v78-sweep-btn">🧹 רענן + FIFO</button>
    </div>
    <div class="v78-meter">
      <div class="v78-meter-disp" style="width:${dispPct.toFixed(1)}%"></div>
      <div class="v78-meter-orig" style="width:${origPct.toFixed(1)}%"></div>
    </div>
    <div style="font-size:11px;opacity:0.75">
      תצוגה קבוע (${st.displayCount || 0}) • מקור ל-24ש׳ (${st.originalsCount || 0}, ${formatBytesMB(st.originalsBytes || 0)}) • FIFO: ${st.lastFifoDeleted || 0}
    </div>
    ${oversizedWarn}
  `;
}

function buildVoucherListHtml() {
  const cards = voucherState.vouchers
    .filter((v) => !v.used && !v.archived)
    .slice(0, 25)
    .map((v) => {
      const now = Date.now();
      const ageMs = now - (v.createdAtMs || Date.parse(v.updatedAt || 0) || now);
      const isZombie = v.status === 'processing' && ageMs > ZOMBIE_TIMEOUT_MS;
      const cls = isZombie ? 'zombie' : (v.status || 'ready');
      const ils = Math.round((Number(v.amountAgorot) || 0) / 100);
      const verifiedBadge = v.aiMeta?.consensusVerified ? ' 🛡️' : '';
      const badge = isZombie
        ? '⏳ הסריקה התעכבה'
        : v.status === 'queued'
          ? '🟣 בתור חכם (Cron)'
          : v.status === 'processing'
            ? '⚡ מפענח במקסימום דיוק...'
            : v.status === 'failed'
              ? '❌ נכשל'
              : v.status === 'needs_review'
                ? '⚠️ דרוש אימות'
                : `✅ מוכן${verifiedBadge}`;
      return `
        <div class="v78-card ${cls}" data-vid="${escapeHtml(v.id)}">
          <div class="v78-row">
            <strong>${escapeHtml(v.merchant || v.title || 'שובר בתור')}</strong>
            <span style="font-size:12px">${badge}</span>
          </div>
          <div style="font-size:13px;opacity:0.85;margin:4px 0">
            ${ils > 0 ? `₪${ils} • ` : ''}${v.securityCode ? `CVV: ${escapeHtml(v.securityCode)} • ` : ''}${v.expiryDate ? `תוקף ${escapeHtml(v.expiryDate)}` : ''}
          </div>
          <div class="v78-row" style="margin-top:6px">
            ${(v.status === 'ready') ? `<button class="v78-btn" data-act="checkout" data-vid="${escapeHtml(v.id)}">📱 קופה 2.0</button>` : ''}
            ${(v.status === 'needs_review') ? `<button class="v78-btn warn" data-act="review" data-vid="${escapeHtml(v.id)}">✏️ תקן / אשר</button>` : ''}
            ${(v.status === 'failed' || isZombie) ? `<button class="v78-btn danger" data-act="retry" data-vid="${escapeHtml(v.id)}">🔄 נסה שוב (מקור)</button>` : ''}
            <button class="v78-btn ghost" data-act="review" data-vid="${escapeHtml(v.id)}">ערוך</button>
          </div>
        </div>`;
    }).join('');
  return cards || '<div style="opacity:0.7;text-align:center;padding:12px">אין שוברים פעילים כרגע</div>';
}

export function updateOpenScannerSheetInPlace() {
  if (activeModalKind !== 'scanner') return;
  const meterSlot = document.getElementById('v78-kv-meter-slot');
  const listSlot = document.getElementById('v78-list-slot');
  if (meterSlot) {
    meterSlot.innerHTML = buildKvMeterHtml();
    const sweepBtn = meterSlot.querySelector('#v78-sweep-btn');
    if (sweepBtn) {
      sweepBtn.onclick = async () => { showToast('🧹 סורק KV ואוכף FIFO...', 'info'); await refreshStorageStats(true); };
    }
  }
  if (listSlot) listSlot.innerHTML = buildVoucherListHtml();
}

export function openSmartScannerSheet() {
  refreshVouchersFromCloud();
  const cfg = getPulseConfig();
  const showSettingsByDefault = !cfg.edgeToken;

  openModal('scanner', `
    <h3>
      <span>⚡ סורק שוברים v7.9.1 Max Power</span>
      <span style="display:flex;gap:6px">
        <button class="v78-btn ghost" id="v78-cfg-toggle" title="הגדרות Edge">⚙️</button>
        <button class="v78-btn ghost" id="v78-close-btn">✕</button>
      </span>
    </h3>

    <div class="v78-card" id="v78-cfg-box" style="display:${showSettingsByDefault ? 'block' : 'none'}">
      <div style="font-size:13px;font-weight:700;margin-bottom:8px">⚙️ חיבור ל-Cloudflare Edge Worker</div>
      <input class="v78-input" id="v78-cfg-url" dir="ltr" value="${escapeHtml(cfg.edgeUrl)}" placeholder="https://pulse-duo-edge.tabakman2.workers.dev" />
      <input class="v78-input" id="v78-cfg-tok" dir="ltr" type="password" value="${escapeHtml(cfg.edgeToken)}" placeholder="PULSE_EDGE_TOKEN" />
      <button class="v78-btn" id="v78-cfg-save">💾 שמור חיבור</button>
    </div>

    <div class="v78-card">
      <div class="v78-row">
        <label class="v78-btn" style="flex:1;text-align:center">
          📷 העלה תמונות / PDF (ללא הגבלה!)
          <input type="file" id="v78-file-input" accept="image/*,application/pdf" multiple style="display:none" />
        </label>
        <button class="v78-btn ghost" id="v78-toggle-sms">💬 הדבק SMS</button>
      </div>
      <div id="v78-sms-box" style="display:none;margin-top:10px">
        <textarea class="v78-textarea" id="v78-sms-text" rows="3" placeholder="הדבק כאן הודעת שובר מוואטסאפ או SMS..."></textarea>
        <button class="v78-btn" id="v78-send-sms">⚡ פענח טקסט ברקע</button>
      </div>
    </div>

    <div class="v78-card" id="v78-kv-meter-slot">${buildKvMeterHtml()}</div>
    <div id="v78-list-slot">${buildVoucherListHtml()}</div>
  `, (sheet) => {
    sheet.querySelector('#v78-close-btn').onclick = closeModal;
    sheet.querySelector('#v78-cfg-toggle').onclick = () => {
      const box = sheet.querySelector('#v78-cfg-box');
      box.style.display = box.style.display === 'none' ? 'block' : 'none';
    };
    sheet.querySelector('#v78-cfg-save').onclick = () => {
      saveEdgeOverrides({ edgeUrl: sheet.querySelector('#v78-cfg-url').value, edgeToken: sheet.querySelector('#v78-cfg-tok').value });
      sheet.querySelector('#v78-cfg-box').style.display = 'none';
      showToast('✅ הגדרות ה-Edge נשמרו', 'ok');
      refreshStorageStats(false);
    };
    sheet.querySelector('#v78-file-input').onchange = (e) => {
      if (e.target.files?.length) { enqueueFiles(e.target.files); e.target.value = ''; }
    };
    sheet.querySelector('#v78-toggle-sms').onclick = () => {
      const box = sheet.querySelector('#v78-sms-box');
      box.style.display = box.style.display === 'none' ? 'block' : 'none';
    };
    sheet.querySelector('#v78-send-sms').onclick = async () => {
      const txt = sheet.querySelector('#v78-sms-text').value;
      if (txt.trim()) {
        await enqueueText(txt);
        sheet.querySelector('#v78-sms-text').value = '';
        sheet.querySelector('#v78-sms-box').style.display = 'none';
      }
    };
    const sweepBtn = sheet.querySelector('#v78-sweep-btn');
    if (sweepBtn) {
      sweepBtn.onclick = async () => { showToast('🧹 סורק KV ואוכף FIFO...', 'info'); await refreshStorageStats(true); };
    }
    sheet.querySelector('#v78-list-slot').onclick = (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const v = voucherState.vouchers.find((x) => x.id === btn.dataset.vid);
      if (!v) return;
      if (btn.dataset.act === 'checkout') openCheckoutModal(v);
      else if (btn.dataset.act === 'review') openReviewModal(v);
      else if (btn.dataset.act === 'retry') retryVoucherScan(v.id);
    };
  });
}

function isOnVouchersTab() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('tab') === 'vouchers' || window.location.hash.includes('vouchers')) return true;
  return Boolean(document.querySelector('[data-tab="vouchers"].active, .tab-btn.active[data-view="vouchers"], #tab-vouchers.active'));
}

export function renderV78Tray() {
  injectStyles();
  let bar = document.getElementById('v78-fab-bar');
  if (!bar) { bar = document.createElement('div'); bar.id = 'v78-fab-bar'; document.body.appendChild(bar); }
  const uploadingQ = voucherState.queue.length;
  const serverQueued = voucherState.vouchers.filter((v) => !v.used && (v.status === 'queued' || v.status === 'processing')).length;
  const reviewCount = voucherState.vouchers.filter((v) => !v.used && (v.status === 'needs_review' || v.status === 'failed')).length;
  const onVouchers = isOnVouchersTab();

  if (onVouchers || uploadingQ > 0 || serverQueued > 0 || reviewCount > 0) {
    const bits = [];
    if (uploadingQ > 0) bits.push(`מעלה ${uploadingQ}`);
    else if (serverQueued > 0) bits.push(`⏳ ${serverQueued} בתור`);
    if (reviewCount > 0) bits.push(`${reviewCount} ⚠️`);
    const badge = bits.length ? ` (${bits.join(' • ')})` : '';
    const cls = onVouchers ? 'v78-fab-btn' : 'v78-fab-btn compact';
    bar.innerHTML = `<button class="${cls}" id="v78-open-scanner">⚡ שוברים ברקע${badge}</button>`;
  } else {
    bar.innerHTML = `<button class="v78-fab-btn compact" id="v78-open-scanner" title="סורק שוברים ברקע">⚡🎟️</button>`;
  }
  bar.querySelector('#v78-open-scanner').onclick = openSmartScannerSheet;
}
