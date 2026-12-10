// Pulse Duo v7.9.5 — Unified Native Vouchers Tile/Tab Integration + Checkout 2.0 (Zero Extra Popup)
import {
  APP_VERSION, ZOMBIE_TIMEOUT_MS, getPulseConfig, saveEdgeOverrides,
  stripCvvMentionsClient, formatCardDisplay, formatBytesMB, escapeHtml,
  parseLocaleNumber, normalizeExpiryInputClient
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
let inlineSmsOpen = false;
let inlineCfgOpen = false;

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
  if (document.getElementById('v79-vouchers-style')) return;
  const style = document.createElement('style');
  style.id = 'v79-vouchers-style';
  style.textContent = `
    #v78-toast-host { position: fixed; top: max(12px, env(safe-area-inset-top)); left: 12px; right: 12px; z-index: 99999; display: flex; flex-direction: column; gap: 8px; pointer-events: none; direction: rtl; }
    .v78-toast { pointer-events: auto; background: rgba(17,24,39,0.96); color: #fff; padding: 12px 14px; border-radius: 14px; box-shadow: 0 8px 28px rgba(0,0,0,0.35); display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 13.5px; font-weight: 600; border: 1px solid rgba(255,255,255,0.14); backdrop-filter: blur(10px); }
    .v78-toast.ok { border-color: #22c55e; }
    .v78-toast.error { border-color: #ef4444; }
    .v78-toast button { background: #4f46e5; color: #fff; border: 0; border-radius: 9px; padding: 6px 11px; font-size: 12.5px; font-weight: 700; cursor: pointer; flex-shrink: 0; }

    /* Native Hub Tile Bar & Status Pill */
    .v79-hub-bar { margin-top: 8px; display: flex; flex-direction: column; gap: 6px; width: 100%; direction: rtl; }
    .v79-hub-scan-btn { width: 100%; padding: 8px 10px; border: 0; border-radius: 11px; background: linear-gradient(135deg, var(--indigo, #4f46e5), #7c3aed); color: #fff; font-size: 12.5px; font-weight: 800; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 6px; box-shadow: 0 4px 12px rgba(79,70,229,0.28); }
    .v79-hub-pill { font-size: 11px; font-weight: 800; padding: 4px 8px; border-radius: 8px; text-align: center; background: var(--indigo-soft, rgba(79,70,229,0.12)); color: var(--indigo, #4f46e5); }
    .v79-hub-pill.warn { background: var(--amber-soft, rgba(217,119,6,0.16)); color: var(--amber, #d97706); }

    /* Native Vouchers Tab Inline Toolbar (Theme-Aware Light/Dark) */
    #v79-tab-toolbar { background: var(--bg-card, #ffffff); color: var(--text-1, #0f172a); border: 1px solid var(--border, #e2e8f0); border-radius: 18px; padding: 12px; margin-bottom: 12px; box-shadow: var(--shadow-sm, 0 2px 8px rgba(15,23,42,0.06)); direction: rtl; }
    .v79-tb-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .v79-btn { background: var(--indigo, #4f46e5); color: #fff; border: 0; border-radius: 11px; padding: 9px 12px; font-size: 13px; font-weight: 800; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 5px; }
    .v79-btn.primary { background: linear-gradient(135deg, var(--indigo, #4f46e5), #7c3aed); flex: 1; min-width: 150px; }
    .v79-btn.ok { background: var(--emerald, #059669); }
    .v79-btn.warn { background: var(--amber, #d97706); }
    .v79-btn.danger { background: var(--rose, #e11d48); }
    .v79-btn.ghost { background: var(--bg-elev, #eef2f7); color: var(--text-1, #0f172a); border: 1px solid var(--border, #e2e8f0); }
    .v79-input, .v79-textarea { width: 100%; box-sizing: border-box; background: var(--bg-input, #f8fafc); color: var(--text-1, #0f172a); border: 1px solid var(--border-2, #cbd5e1); border-radius: 11px; padding: 10px 12px; font-size: 16px; margin-bottom: 10px; font-family: inherit; }
    .v79-input.conflict { border-color: #f59e0b; box-shadow: 0 0 0 2px rgba(245,158,11,0.32); }
    .v79-subbox { margin-top: 10px; padding: 10px; border-radius: 12px; background: var(--bg-elev, #eef2f7); border: 1px solid var(--border, #e2e8f0); }
    .v79-meter { height: 7px; border-radius: 99px; background: rgba(148,163,184,0.25); overflow: hidden; display: flex; margin: 6px 0; }
    .v79-meter-disp { background: #3b82f6; height: 100%; }
    .v79-meter-orig { background: #f59e0b; height: 100%; }

    /* Live Queue / Attention Items Inline Inside Vouchers Tab */
    .v79-q-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; border-radius: 11px; margin-top: 8px; font-size: 12.5px; border: 1px solid var(--border, #e2e8f0); background: var(--bg-elev, #eef2f7); }
    .v79-q-item.needs_review { border-color: #f59e0b; background: rgba(245,158,11,0.10); }
    .v79-q-item.failed, .v79-q-item.zombie { border-color: #ef4444; background: rgba(239,68,68,0.10); }
    .v79-q-item.processing { border-color: #3b82f6; background: rgba(59,130,246,0.10); }
    .v79-q-item.queued { border-color: #a855f7; background: rgba(168,85,247,0.10); }

    /* Native Voucher Row Mini Badges */
    .v79-row-badges { display: inline-flex; align-items: center; gap: 4px; flex-wrap: wrap; margin-top: 4px; }
    .v79-badge { font-size: 10.5px; font-weight: 800; padding: 2px 7px; border-radius: 999px; background: var(--indigo-soft, rgba(79,70,229,0.12)); color: var(--indigo, #4f46e5); }
    .v79-badge.ok { background: var(--emerald-soft, rgba(5,150,105,0.14)); color: var(--emerald, #059669); }
    .v79-badge.warn { background: var(--amber-soft, rgba(217,119,6,0.16)); color: var(--amber, #d97706); }
    .v79-badge.err { background: var(--rose-soft, rgba(225,29,72,0.15)); color: var(--rose, #e11d48); }

    /* Theme-Aware Bottom Sheet for Checkout 2.0 & Review */
    .v78-modal-backdrop { position: fixed; inset: 0; z-index: 99990; background: rgba(7,10,18,0.72); backdrop-filter: blur(6px); display: flex; align-items: flex-end; justify-content: center; direction: rtl; }
    .v78-sheet { width: 100%; max-width: 540px; max-height: 92dvh; overflow-y: auto; overscroll-behavior: contain; background: var(--bg-card, #ffffff); color: var(--text-1, #0f172a); border-radius: 22px 22px 0 0; padding: 18px 16px max(22px, env(safe-area-inset-bottom)); box-shadow: 0 -10px 35px rgba(0,0,0,0.42); border-top: 1px solid var(--border, #e2e8f0); }
    .v78-sheet h3 { margin: 0 0 12px; font-size: 17px; font-weight: 900; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .v78-card { background: var(--bg-elev, #eef2f7); border: 1px solid var(--border, #e2e8f0); border-radius: 14px; padding: 12px; margin-bottom: 10px; }
    .v78-card.needs_review { border-color: #f59e0b; background: rgba(245,158,11,0.12); }
    .v78-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    .v78-quiet-zone { background: #FFFFFF; padding: 16px; border-radius: 14px; display: inline-block; max-width: 100%; box-sizing: border-box; box-shadow: 0 4px 18px rgba(0,0,0,0.22); border: 1px solid #e2e8f0; }
    .v78-barcode-img { width: 100%; max-height: 46dvh; object-fit: contain; display: block; background: #fff; }
    .v78-fs-zoom { position: fixed; inset: 0; z-index: 99998; background: #FFFFFF; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: max(64px, calc(env(safe-area-inset-top) + 48px)) 16px max(24px, env(safe-area-inset-bottom)); box-sizing: border-box; }
    .v78-fs-zoom img { max-width: 82dvh; max-height: 84dvw; transform: rotate(90deg); object-fit: contain; }
    .v78-fs-zoom.upright img { max-width: 96vw; max-height: 82dvh; transform: none; object-fit: contain; }
    .v78-fs-close { position: fixed; top: max(16px, env(safe-area-inset-top)); right: 16px; z-index: 99999; background: #111827; color: #fff; border: 0; border-radius: 999px; padding: 10px 16px; font-weight: 800; font-size: 14px; cursor: pointer; }
    .v79-rev-img { width: 100%; max-height: 35dvh; object-fit: contain; display: block; background: #fff; border-radius: 10px; cursor: zoom-in; }
    .v79-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .v79-grid-code { display: grid; grid-template-columns: 1.65fr 1fr; gap: 8px; }
    .v79-row-thumb { width: 44px; height: 44px; border-radius: 11px; object-fit: cover; display: block; border: 1px solid rgba(148,163,184,0.35); background: #fff; flex-shrink: 0; }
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

function openFullscreenLandscapeZoom(imgUrl, { upright = false } = {}) {
  const old = document.getElementById('v78-fs-zoom-wrap');
  if (old) old.remove();
  const wrap = document.createElement('div');
  wrap.id = 'v78-fs-zoom-wrap';
  wrap.className = upright ? 'v78-fs-zoom upright' : 'v78-fs-zoom';
  wrap.innerHTML = `<button class="v78-fs-close" id="v78-fs-close-btn">✕ סגור הגדלה</button><img src="${imgUrl}" alt="צילום שובר מוגדל" />`;
  wrap.querySelector('#v78-fs-close-btn').onclick = () => wrap.remove();
  wrap.onclick = (e) => { if (e.target === wrap) wrap.remove(); };
  document.body.appendChild(wrap);
}

// Single hidden global multi-file input — opens iPhone photo/PDF picker directly with ZERO extra popup!
export function triggerNativeFilePicker() {
  let inp = document.getElementById('v79-hidden-file-input');
  if (!inp) {
    inp = document.createElement('input');
    inp.id = 'v79-hidden-file-input';
    inp.type = 'file';
    inp.accept = 'image/*,application/pdf';
    inp.multiple = true;
    inp.style.display = 'none';
    inp.addEventListener('change', (e) => {
      if (e.target.files?.length) {
        const cfg = getPulseConfig();
        if (!cfg.edgeToken) {
          inlineCfgOpen = true;
          navigateToVouchersTab();
          showToast('⚙️ נדרש להגדיר פעם אחת את מפתח ה-Edge (PULSE_EDGE_TOKEN)', 'error');
        } else {
          Promise.allSettled(enqueueFiles(e.target.files));
        }
        e.target.value = '';
      }
    });
    document.body.appendChild(inp);
  }
  inp.value = '';
  inp.click();
}

export function navigateToVouchersTab() {
  const app = window.app;
  if (app && typeof app.renderMain === 'function') {
    app.userNavigated = true;
    app.sheet = null;
    app.peekActive = false;
    app.tab = 'vouchers';
    try { app.renderHeader?.(); } catch {}
    try { app.renderMain?.(); } catch {}
    try { app.renderNav?.(); } catch {}
    try { app.renderSheet?.(); } catch {}
    setTimeout(() => renderV78Tray(), 30);
    return true;
  }
  return false;
}

// Backward-compatible alias: instead of opening a duplicate scanner popup, jumps straight to the native Vouchers Tab!
export function openSmartScannerSheet() {
  refreshVouchersFromCloud();
  if (!navigateToVouchersTab()) {
    triggerNativeFilePicker();
  }
}

// Unified Checkout 2.0 Lightbox (replaces legacy lightbox seamlessly for ALL vouchers — old & new!)
export async function openCheckoutModal(voucher, opts = {}) {
  await acquireWakeLock();
  const ils = Math.round((Number(voucher.amountAgorot) || 0) / 100);
  const cleanCode = String(voucher.code || '').replace(/\s+/g, '');
  const hasCrop = Array.isArray(voucher.cardBox) && voucher.cardBox.length === 4;
  const verifiedMark = voucher.aiMeta?.consensusVerified ? ' 🛡️' : '';
  const mediaId = voucher.imageId || (voucher.storage?.hasDisplayImage ? voucher.id : '');

  openModal('checkout', `
    <h3>
      <span>🎟️ ${escapeHtml(voucher.merchant || voucher.title || 'שובר')}${verifiedMark}</span>
      <span style="display:flex;gap:6px">
        <button class="v79-btn ghost" style="padding:6px 10px;font-size:12px" id="v78-open-edit">✏️ ערוך</button>
        <button class="v79-btn ghost" style="padding:6px 10px" id="v78-close-btn">✕</button>
      </span>
    </h3>
    <div class="v78-card">
      <div class="v78-row">
        <strong>${ils > 0 ? `יתרה: ₪${ils}` : escapeHtml(voucher.title || '')}</strong>
        <span style="font-size:13px;opacity:0.85">${voucher.expiryDate ? `תוקף: ${escapeHtml(voucher.expiryDate)}` : ''}</span>
      </div>
      ${voucher.code ? `
        <div class="v78-row" style="margin-top:10px">
          <code style="font-size:16px;font-weight:800;direction:ltr">${escapeHtml(formatCardDisplay(voucher.code))}</code>
          <button class="v79-btn" id="v78-copy-code">📋 העתק מספר</button>
        </div>` : ''}
      ${voucher.securityCode ? `
        <div class="v78-row" style="margin-top:8px">
          <strong style="color:var(--amber, #d97706);font-size:16px;direction:ltr">CVV: ${escapeHtml(voucher.securityCode)}</strong>
          <button class="v79-btn warn" id="v78-copy-cvv">📋 העתק CVV</button>
        </div>` : ''}
      ${voucher.notes ? `<div style="margin-top:8px;opacity:0.85;font-size:13px">${escapeHtml(voucher.notes)}</div>` : ''}
    </div>

    <div id="v78-img-slot" style="text-align:center;margin:10px 0;min-height:42px;font-size:13px;opacity:0.8">טוען צילום ברקוד...</div>
    <div class="v78-row" id="v78-img-tools" style="display:none;justify-content:center;margin-bottom:10px">
      ${hasCrop ? '<button class="v79-btn ghost" id="v78-toggle-crop">🖼️ הצג צילום מלא</button>' : ''}
      <button class="v79-btn ghost" id="v78-zoom-land">🔍 הגדל לרוחב</button>
      <button class="v79-btn ghost" id="v78-share-btn">📤 שתף שובר</button>
    </div>

    ${ils > 0 ? `
      <div class="v78-card" id="v78-partial-box" style="display:${opts.openPartial ? 'block' : 'none'}">
        <div style="font-size:13px;font-weight:800;margin-bottom:8px">💳 מימוש חלקי + גשר להוצאה</div>
        <label style="font-size:12px;display:block;margin-bottom:4px">כמה נוצל מהשובר (₪)?</label>
        <input class="v79-input" id="v78-p-used" dir="ltr" inputmode="decimal" value="${ils}" />
        <label style="font-size:12px;display:block;margin-bottom:4px">סה״כ סכום הקנייה בקופה (אופציונלי — לרישום ההפרש כהוצאה)</label>
        <input class="v79-input" id="v78-p-total" dir="ltr" inputmode="decimal" placeholder="למשל: ${ils + 45}" />
        <label style="display:flex;align-items:center;gap:8px;font-size:13px;margin-bottom:10px">
          <input type="checkbox" id="v78-p-log-exp" checked />
          רשום את ההפרש (אם יש) כהוצאה בארנק
        </label>
        <button class="v79-btn ok" style="width:100%" id="v78-p-apply">✅ עדכן יתרה</button>
      </div>` : ''}

    <div class="v78-row" style="margin-top:10px">
      ${ils > 0 ? '<button class="v79-btn warn" id="v78-partial-toggle">💳 שימוש חלקי</button>' : ''}
      <button class="v79-btn ok" id="v78-redeem-keep">✅ סמן כמומש</button>
      ${mediaId ? '<button class="v79-btn danger" id="v78-redeem-purge">🗑️ מומש + מחק תמונה</button>' : ''}
    </div>
  `, async (sheet, modalSeq) => {
    sheet.querySelector('#v78-close-btn').onclick = closeModal;
    sheet.querySelector('#v78-open-edit').onclick = () => openReviewModal(voucher);
    const copyCodeBtn = sheet.querySelector('#v78-copy-code');
    if (copyCodeBtn) copyCodeBtn.onclick = () => copyText(cleanCode, 'מספר כרטיס');
    const copyCvvBtn = sheet.querySelector('#v78-copy-cvv');
    if (copyCvvBtn) copyCvvBtn.onclick = () => copyText(voucher.securityCode, 'CVV');
    bindAsyncButton(sheet.querySelector('#v78-redeem-keep'), 'שומר...', async () => {
      await markVoucherRedeemed(voucher, { purgeImage: false });
      closeModal();
    });
    bindAsyncButton(sheet.querySelector('#v78-redeem-purge'), 'מוחק...', async () => {
      if (!window.confirm('לסמן את השובר כמומש ולמחוק לצמיתות את צילום הברקוד?')) return;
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
    if (mediaId) {
      try {
        const fullBlob = await imageStore.getBlob(mediaId, voucher.createdAtMs || 0);
        if (modalSeq !== activeModalSeq) return;
        const fullUrl = await imageStore.getUrl(mediaId, voucher.createdAtMs || 0);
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
  const now = Date.now();
  const ageMs = now - (voucher.createdAtMs || Date.parse(voucher.updatedAt || 0) || now);
  const isZombie = voucher.status === 'processing' && ageMs > ZOMBIE_TIMEOUT_MS;
  const isFailed = voucher.status === 'failed' || isZombie;
  const isQueuedOrProc = (voucher.status === 'queued' || voucher.status === 'processing') && !isZombie;
  const mediaId = voucher.imageId || (voucher.storage?.hasDisplayImage ? voucher.id : '');
  const hasCrop = Array.isArray(voucher.cardBox) && voucher.cardBox.length === 4;

  const ils = Math.round((Number(voucher.amountAgorot) || 0) / 100);
  const dup = voucher.duplicateMatch;
  const conflicts = new Set(Array.isArray(voucher.conflictFields) ? voucher.conflictFields : []);

  const isSystemPlaceholder = /^(?:ממתין בתור|מפענח במקסימום|שובר בתור)/.test(String(voucher.title || '').trim());
  const initialMerchant = voucher.merchant || (!isSystemPlaceholder ? (voucher.title || '') : '');

  const sheetTitle = isFailed
    ? '🖼️ צפייה והשלמת שובר'
    : isQueuedOrProc
      ? '⏳ צפייה בשובר בתור'
      : (voucher.status === 'needs_review' || dup)
        ? '✏️ אימות והשלמת שובר'
        : '✏️ עריכת פרטי שובר';

  let statusDesc = '';
  let statusToneClass = '';
  if (voucher.status === 'failed') {
    statusToneClass = 'needs_review';
    statusDesc = `❌ <strong>הפענוח האוטומטי נכשל</strong>${voucher.errorReason ? ` (${escapeHtml(voucher.errorReason)})` : ''} — אפשר להקליד ידנית מול הצילום, לנסות שוב עם AI, או לבטל.`;
  } else if (isZombie) {
    statusToneClass = 'needs_review';
    statusDesc = '⏳ <strong>הסריקה התעכבה בתור</strong> — אפשר להקליד ידנית כבר עכשיו מול התמונה, לנסות שוב, או לבטל.';
  } else if (isQueuedOrProc) {
    statusDesc = '🟣 <strong>השובר בתור לעיבוד ברקע</strong> — אפשר להמתין להתראה, או להקליד ידנית ולשמור כבר עכשיו.';
  } else if (voucher.status === 'needs_review') {
    statusToneClass = 'needs_review';
    statusDesc = '⚠️ <strong>נא לבדוק ולהשלים פרטים</strong> מול צילום השובר שלמטה.';
  }

  const statusCardHtml = (statusDesc || mediaId) ? `
    <div class="v78-card ${statusToneClass}" style="padding:10px 12px">
      ${statusDesc ? `<div style="font-size:12.5px;line-height:1.45;margin-bottom:${mediaId ? '8px' : '0'}">${statusDesc}</div>` : ''}
      <div class="v78-row" style="gap:8px">
        ${mediaId ? '<button type="button" class="v79-btn ghost" style="flex:1;font-size:12.5px" id="v78-retry-from-rev">🔄 נסה שוב עם AI</button>' : ''}
        <button type="button" class="v79-btn danger" style="${mediaId ? 'flex:1;' : 'width:100%;'}font-size:12.5px" id="v78-del-voucher">🗑️ בטל ומחק</button>
      </div>
    </div>` : '';

  const conflictBanner = conflicts.size > 0
    ? `<div class="v78-card needs_review" style="font-size:12.5px;padding:9px 12px">⚖️ <strong>אי-הסכמה בין מודלים:</strong> נא לוודא את השדות המסומנים בצהוב מול צילום השובר.</div>`
    : '';

  const dupHtml = dup ? `
    <div class="v78-card needs_review">
      <strong>${dup.type === 'balance_update' ? '🔄 זוהה עדכון יתרה לשובר קיים!' : '⚠️ זוהה שובר כפול'}</strong>
      <div style="margin:6px 0;font-size:13px">
        עסק קיים: ${escapeHtml(dup.existingMerchant || 'ללא שם')} |
        יתרה קודמת: ₪${Math.round((dup.previousAmountAgorot || 0) / 100)} ← חדשה: ₪${ils}
      </div>
      <div class="v78-row">
        ${dup.type === 'balance_update' ? '<button type="button" class="v79-btn" id="v78-merge-bal">✅ עדכן יתרה בשובר הקיים</button>' : ''}
        <button type="button" class="v79-btn danger" id="v78-del-dup">🗑️ מחק כפילות</button>
      </div>
    </div>` : '';

  const imageViewerHtml = mediaId ? `
    <div class="v78-card" id="v79-rev-img-card" style="text-align:center;padding:10px">
      <div id="v79-rev-img-slot" style="min-height:48px;font-size:12.5px;opacity:0.8">טוען צילום שובר...</div>
      <div class="v78-row" id="v79-rev-img-tools" style="display:none;justify-content:center;margin-top:8px">
        <button type="button" class="v79-btn ghost" style="padding:6px 10px;font-size:12px" id="v79-rev-zoom-btn">🔍 הגדל לקריאה</button>
        ${hasCrop ? '<button type="button" class="v79-btn ghost" style="padding:6px 10px;font-size:12px" id="v79-rev-crop-btn">✂️ מיקוד בכרטיס</button>' : ''}
      </div>
    </div>` : '';

  openModal('review', `
    <h3>
      <span>${sheetTitle}</span>
      <button type="button" class="v79-btn ghost" style="padding:6px 10px" id="v78-close-btn">✕</button>
    </h3>
    ${statusCardHtml}
    ${dupHtml}
    ${conflictBanner}
    ${imageViewerHtml}

    <div style="font-size:12.5px;font-weight:800;margin:4px 0 8px;opacity:0.85">✍️ הזנה / עריכה ידנית:</div>

    <label style="font-size:12px;font-weight:700;display:block;margin-bottom:3px">שם העסק / הרשת</label>
    <input class="v79-input" id="v78-f-merchant" value="${escapeHtml(initialMerchant)}" placeholder="למשל: Babylon Park / רמי לוי / שופרסל" />

    <div class="v79-grid-2">
      <div>
        <label style="font-size:12px;font-weight:700;display:block;margin-bottom:3px">יתרה (₪)</label>
        <input class="v79-input ${conflicts.has('amount') ? 'conflict' : ''}" id="v78-f-amount" dir="ltr" inputmode="decimal" value="${ils || ''}" placeholder="למשל: 150" />
      </div>
      <div>
        <label style="font-size:12px;font-weight:700;display:block;margin-bottom:3px">תוקף (07/28 או 2028-07-31)</label>
        <input class="v79-input ${conflicts.has('expiryDate') ? 'conflict' : ''}" id="v78-f-expiry" dir="ltr" value="${escapeHtml(voucher.expiryDate || '')}" placeholder="07/28" />
      </div>
    </div>

    <div class="v79-grid-code">
      <div>
        <label style="font-size:12px;font-weight:700;display:block;margin-bottom:3px">קוד שובר / מספר כרטיס</label>
        <input class="v79-input ${conflicts.has('code') ? 'conflict' : ''}" id="v78-f-code" dir="ltr" value="${escapeHtml(voucher.code || '')}" placeholder="מספר כרטיס / ברקוד" />
      </div>
      <div>
        <label style="font-size:12px;font-weight:700;display:block;margin-bottom:3px">CVV / קוד</label>
        <input class="v79-input ${conflicts.has('securityCode') ? 'conflict' : ''}" id="v78-f-cvv" dir="ltr" inputmode="numeric" value="${escapeHtml(voucher.securityCode || '')}" placeholder="123" />
      </div>
    </div>

    <label style="font-size:12px;font-weight:700;display:block;margin-bottom:3px">הערות (אופציונלי)</label>
    <input class="v79-input" id="v78-f-notes" value="${escapeHtml(voucher.notes || '')}" placeholder="הערות נוספות..." />

    <button type="button" class="v79-btn ok" style="width:100%;padding:12px;font-size:14.5px;margin-top:2px" id="v78-save-review">
      💾 שמור והפוך לפעיל
    </button>
  `, async (sheet, modalSeq) => {
    sheet.querySelector('#v78-close-btn').onclick = closeModal;

    bindAsyncButton(sheet.querySelector('#v78-merge-bal'), 'ממזג...', async () => {
      await applyBalanceUpdateMerge(voucher);
      closeModal();
    });
    bindAsyncButton(sheet.querySelector('#v78-del-dup'), 'מוחק...', async () => {
      await deleteVoucherCompletely(voucher, { keepCodeIndex: true });
      closeModal();
    });
    const retryBtn = sheet.querySelector('#v78-retry-from-rev');
    if (retryBtn) {
      retryBtn.onclick = async () => {
        closeModal();
        await retryVoucherScan(voucher.id);
      };
    }
    bindAsyncButton(sheet.querySelector('#v78-del-voucher'), 'מוחק...', async () => {
      const label = initialMerchant || 'שובר זה';
      if (!window.confirm(`לבטל ולמחוק לצמיתות את "${label}"?`)) return;
      await deleteVoucherCompletely(voucher);
      showToast('🗑️ השובר בוטל ונמחק', 'ok');
      closeModal();
    });

    bindAsyncButton(sheet.querySelector('#v78-save-review'), 'שומר...', async () => {
      const merchantVal = sheet.querySelector('#v78-f-merchant').value.trim();
      const codeVal = sheet.querySelector('#v78-f-code').value.trim();
      const amt = parseLocaleNumber(sheet.querySelector('#v78-f-amount').value);
      if (!Number.isFinite(amt) || amt < 0) {
        showToast('⚠️ סכום יתרה לא תקין', 'error');
        return;
      }
      if (!merchantVal && !codeVal && amt <= 0) {
        showToast('⚠️ נא להזין לפחות שם עסק, קוד שובר או יתרה', 'error');
        return;
      }
      const expCheck = normalizeExpiryInputClient(sheet.querySelector('#v78-f-expiry').value);
      if (!expCheck.ok) {
        showToast(`⚠️ ${expCheck.error}`, 'error');
        return;
      }
      const cvv = sheet.querySelector('#v78-f-cvv').value.trim();
      const cleanedNotes = stripCvvMentionsClient(sheet.querySelector('#v78-f-notes').value);
      const finalNotes = cvv ? (cleanedNotes ? `CVV: ${cvv} • ${cleanedNotes}` : `CVV: ${cvv}`) : cleanedNotes;
      const finalTitle = merchantVal || (!isSystemPlaceholder ? voucher.title : '') || 'שובר';

      await saveManualReview(voucher, {
        merchant: merchantVal,
        title: finalTitle,
        code: codeVal,
        securityCode: cvv,
        amountAgorot: Math.round(amt * 100),
        initialAmountAgorot: voucher.initialAmountAgorot || Math.round(amt * 100),
        expiryDate: expCheck.value,
        notes: finalNotes,
        duplicateMatch: null
      });
      closeModal();
    });

    // Load voucher image directly above the manual fields so user can read & transcribe effortlessly
    if (mediaId) {
      const imgSlot = sheet.querySelector('#v79-rev-img-slot');
      const imgTools = sheet.querySelector('#v79-rev-img-tools');
      try {
        const fullBlob = await imageStore.getBlob(mediaId, voucher.createdAtMs || 0);
        if (modalSeq !== activeModalSeq) return;
        const fullUrl = await imageStore.getUrl(mediaId, voucher.createdAtMs || 0);
        if (modalSeq !== activeModalSeq) return;

        let croppedUrl = null;
        let showingCrop = false;
        if (hasCrop) {
          try {
            const croppedBlob = await renderSmartCroppedBlob(fullBlob, voucher.cardBox, 20);
            if (modalSeq !== activeModalSeq) return;
            if (croppedBlob) {
              croppedUrl = URL.createObjectURL(croppedBlob);
              tempCropUrls.push(croppedUrl);
            }
          } catch {}
        }

        const renderPreview = () => {
          const activeUrl = (showingCrop && croppedUrl) ? croppedUrl : fullUrl;
          imgSlot.innerHTML = `<div class="v78-quiet-zone" style="padding:8px;max-width:100%"><img class="v79-rev-img" id="v79-rev-img-el" src="${activeUrl}" alt="צילום שובר" /></div>`;
          const imgEl = imgSlot.querySelector('#v79-rev-img-el');
          if (imgEl) imgEl.onclick = () => openFullscreenLandscapeZoom(activeUrl, { upright: true });
          const cropBtn = sheet.querySelector('#v79-rev-crop-btn');
          if (cropBtn) cropBtn.textContent = showingCrop ? '🖼️ צילום מלא' : '✂️ מיקוד בכרטיס';
        };

        renderPreview();
        imgTools.style.display = 'flex';
        sheet.querySelector('#v79-rev-zoom-btn').onclick = () => {
          openFullscreenLandscapeZoom((showingCrop && croppedUrl) ? croppedUrl : fullUrl, { upright: true });
        };
        const cropBtn = sheet.querySelector('#v79-rev-crop-btn');
        if (cropBtn) {
          cropBtn.onclick = () => {
            showingCrop = !showingCrop;
            renderPreview();
          };
        }
      } catch {
        imgSlot.textContent = 'אין צילום זמין לצפייה — ניתן להקליד ידנית או למחוק';
      }
    }
  });
}

// =========================================================================
// Unified Native Integration: Hub Vouchers Tile + Vouchers Tab (Zero Extra Popup!)
// =========================================================================

function getQueueStatusSummary() {
  const now = Date.now();
  const uploadingQ = voucherState.queue.length;
  const queued = [];
  const processing = [];
  const attention = [];

  for (const v of voucherState.vouchers) {
    if (!v || v.used || v.archived) continue;
    const ageMs = now - (v.createdAtMs || Date.parse(v.updatedAt || 0) || now);
    const isZombie = v.status === 'processing' && ageMs > ZOMBIE_TIMEOUT_MS;
    if (v.status === 'queued') queued.push(v);
    else if (v.status === 'processing' && !isZombie) processing.push(v);
    else if (v.status === 'needs_review' || v.status === 'failed' || isZombie) attention.push({ ...v, _isZombie: isZombie });
  }
  return { uploadingQ, queued, processing, attention };
}

function buildKvMeterInlineHtml() {
  const st = voucherState.storageStats || {};
  const hardLimit = st.hardLimitBytes || (850 * 1024 * 1024);
  const dispPct = Math.min(100, ((st.displayBytes || 0) / hardLimit) * 100);
  const origPct = Math.min(100 - dispPct, ((st.originalsBytes || 0) / hardLimit) * 100);
  return `
    <div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border, #e2e8f0);font-size:12px">
      <div class="v78-row">
        <span>📦 KV חינם: <strong>${formatBytesMB((st.displayBytes || 0) + (st.originalsBytes || 0))}</strong> / 850 MB</span>
        <button type="button" class="v79-btn ghost" style="padding:4px 8px;font-size:11px" id="v79-sweep-btn">🧹 רענן + FIFO</button>
      </div>
      <div class="v79-meter">
        <div class="v79-meter-disp" style="width:${dispPct.toFixed(1)}%"></div>
        <div class="v79-meter-orig" style="width:${origPct.toFixed(1)}%"></div>
      </div>
      <div style="font-size:11px;opacity:0.75">
        תצוגה קבוע (${st.displayCount || 0}) • מקור ל-24ש׳ (${st.originalsCount || 0}) • v${APP_VERSION}
      </div>
    </div>
  `;
}

function isOnVouchersTab() {
  if (window.app && window.app.tab === 'vouchers') return true;
  const params = new URLSearchParams(window.location.search);
  if (params.get('tab') === 'vouchers' || window.location.hash.includes('vouchers')) return true;
  return Boolean(document.querySelector('[data-tab="vouchers"].active, .tab-btn.active[data-view="vouchers"]'));
}

function findHubVouchersTile() {
  const main = document.getElementById('main-root');
  if (!main) return null;
  const exact = main.querySelector('.hub-tile[data-peek="vouchers"], [data-tile="vouchers"], [data-peek="vouchers"]');
  if (exact) return exact;
  // Fallback heuristic when on Hub
  if (window.app && window.app.tab && window.app.tab !== 'hub') return null;
  const candidates = main.querySelectorAll('.hub-tile, .hub-card, .tile');
  for (const el of candidates) {
    const txt = (el.textContent || '').trim();
    if (txt.includes('שוברים') && txt.length < 700) return el;
  }
  return null;
}

function enhanceHubVouchersTile(summary) {
  const tile = findHubVouchersTile();
  if (!tile) return;

  // Hide legacy duplicate batch button inside the vouchers tile so there is ONE clean scan button
  tile.querySelectorAll('[data-act*="batch-voucher"], [data-act="v72-batch-vouchers"], [data-act="v72-open-batch"]').forEach((b) => {
    b.style.display = 'none';
  });

  // Fix #7: Mount button & pill slot ONCE so iOS Safari taps are NEVER cancelled by DOM re-creation during polling
  let bar = tile.querySelector('#v79-hub-vouchers-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'v79-hub-vouchers-bar';
    bar.className = 'v79-hub-bar';
    bar.innerHTML = `
      <button type="button" class="v79-hub-scan-btn" id="v79-hub-scan-trigger">
        📷 סרוק שוברים ברקע
      </button>
      <div class="v79-hub-pill" id="v79-hub-pill-slot" style="display:none"></div>
    `;
    tile.appendChild(bar);

    const scanBtn = bar.querySelector('#v79-hub-scan-trigger');
    const stopOnly = (e) => { e.stopPropagation(); };
    scanBtn.addEventListener('pointerdown', stopOnly);
    scanBtn.addEventListener('touchstart', stopOnly, { passive: true });
    scanBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      triggerNativeFilePicker();
    };
  }

  const pillBits = [];
  if (summary.uploadingQ > 0) pillBits.push(`📤 מעלה ${summary.uploadingQ}`);
  if (summary.processing.length > 0) pillBits.push(`⚡ מפענח ${summary.processing.length}`);
  if (summary.queued.length > 0) pillBits.push(`🟣 ${summary.queued.length} בתור`);
  if (summary.attention.length > 0) pillBits.push(`⚠️ ${summary.attention.length} לטיפול`);

  const hasWarn = summary.attention.length > 0;
  const sig = `${hasWarn ? 'W' : 'N'}|${pillBits.join(' • ')}`;
  if (bar.dataset.sig === sig) return;
  bar.dataset.sig = sig;

  const pillEl = bar.querySelector('#v79-hub-pill-slot');
  if (!pillEl) return;
  if (pillBits.length) {
    pillEl.textContent = pillBits.join(' • ');
    pillEl.className = `v79-hub-pill${hasWarn ? ' warn' : ''}`;
    pillEl.style.display = 'block';
  } else {
    pillEl.textContent = '';
    pillEl.style.display = 'none';
  }
}

function buildLiveQueueHtml(summary) {
  const liveRows = [];
  if (summary.uploadingQ > 0) {
    liveRows.push(`<div class="v79-q-item processing"><span>📤 מעלה כרגע ${summary.uploadingQ} תמונות לתור השרת...</span></div>`);
  }
  if (summary.queued.length > 0) {
    liveRows.push(`<div class="v79-q-item queued"><span>🟣 <strong>${summary.queued.length} שוברים בתור החכם (Cron)</strong> — אפשר לסגור את האפליקציה, תקבל התראה בסיום</span></div>`);
  }
  for (const v of summary.processing) {
    liveRows.push(`<div class="v79-q-item processing"><span>⚡ מפענח במקסימום דיוק: <strong>${escapeHtml(v.merchant || v.title || 'שובר')}</strong></span></div>`);
  }
  for (const v of summary.attention) {
    const cls = (v.status === 'failed' || v._isZombie) ? 'failed' : 'needs_review';
    const label = v._isZombie ? '⏳ הסריקה התעכבה' : (v.status === 'failed' ? '❌ הפענוח נכשל' : '⚠️ דרוש אימות');
    const actBtn = (v.status === 'failed' || v._isZombie)
      ? `<button type="button" class="v79-btn danger" style="padding:5px 9px;font-size:11.5px" data-v79-act="retry" data-vid="${escapeHtml(v.id)}">🔄 נסה שוב</button>`
      : `<button type="button" class="v79-btn warn" style="padding:5px 9px;font-size:11.5px" data-v79-act="review" data-vid="${escapeHtml(v.id)}">✏️ אמת / תקן</button>`;
    liveRows.push(`
      <div class="v79-q-item ${cls}">
        <span><strong>${label}</strong> • ${escapeHtml(v.merchant || v.title || 'שובר')}</span>
        ${actBtn}
      </div>
    `);
  }
  return liveRows.join('');
}

function enhanceVouchersTab(summary) {
  const main = document.getElementById('main-root');
  if (!main) return;

  const cfg = getPulseConfig();
  const showCfg = inlineCfgOpen || !cfg.edgeToken;

  let tb = document.getElementById('v79-tab-toolbar');
  if (!tb) {
    tb = document.createElement('section');
    tb.id = 'v79-tab-toolbar';
    tb.innerHTML = `
      <div class="v79-tb-row">
        <button type="button" class="v79-btn primary" id="v79-tab-scan-btn">📷 סרוק תמונות / PDF (ללא הגבלה)</button>
        <button type="button" class="v79-btn ghost" id="v79-tab-sms-btn">💬 SMS</button>
        <button type="button" class="v79-btn ghost" id="v79-tab-cfg-btn" title="אחסון KV והגדרות Edge">⚙️</button>
      </div>

      <div class="v79-subbox" id="v79-sms-box" style="display:none">
        <textarea class="v79-textarea" id="v79-sms-text" rows="3" placeholder="הדבק כאן הודעת שובר מוואטסאפ או SMS..."></textarea>
        <button type="button" class="v79-btn primary" style="width:100%" id="v79-send-sms-btn">⚡ פענח טקסט ברקע</button>
      </div>

      <div class="v79-subbox" id="v79-cfg-box" style="display:none">
        <div style="font-size:12.5px;font-weight:800;margin-bottom:6px">⚙️ חיבור Cloudflare Edge (נטען אוטומטית מהגדרות האפליקציה)</div>
        <input class="v79-input" id="v79-cfg-url" dir="ltr" value="${escapeHtml(cfg.edgeUrl)}" placeholder="https://pulse-duo-edge.tabakman2.workers.dev" />
        <input class="v79-input" id="v79-cfg-tok" dir="ltr" type="password" value="${escapeHtml(cfg.edgeToken)}" placeholder="PULSE_EDGE_TOKEN" />
        <button type="button" class="v79-btn ok" style="width:100%" id="v79-cfg-save-btn">💾 שמור חיבור</button>
        <div id="v79-kv-slot"></div>
      </div>

      <div id="v79-live-queue-slot"></div>
    `;
    main.prepend(tb);

    tb.querySelector('#v79-tab-scan-btn').onclick = () => triggerNativeFilePicker();
    tb.querySelector('#v79-tab-sms-btn').onclick = () => {
      inlineSmsOpen = !inlineSmsOpen;
      const box = tb.querySelector('#v79-sms-box');
      if (box) box.style.display = inlineSmsOpen ? 'block' : 'none';
      if (inlineSmsOpen) setTimeout(() => tb.querySelector('#v79-sms-text')?.focus(), 50);
    };
    tb.querySelector('#v79-tab-cfg-btn').onclick = () => {
      inlineCfgOpen = !inlineCfgOpen;
      const box = tb.querySelector('#v79-cfg-box');
      if (box) box.style.display = (inlineCfgOpen || !getPulseConfig().edgeToken) ? 'block' : 'none';
    };
    bindAsyncButton(tb.querySelector('#v79-send-sms-btn'), 'שולח...', async () => {
      const ta = tb.querySelector('#v79-sms-text');
      const val = ta?.value || '';
      if (!val.trim()) return;
      await enqueueText(val);
      if (ta) ta.value = '';
      inlineSmsOpen = false;
      const box = tb.querySelector('#v79-sms-box');
      if (box) box.style.display = 'none';
    });
    tb.querySelector('#v79-cfg-save-btn').onclick = () => {
      saveEdgeOverrides({
        edgeUrl: tb.querySelector('#v79-cfg-url').value,
        edgeToken: tb.querySelector('#v79-cfg-tok').value
      });
      inlineCfgOpen = false;
      const box = tb.querySelector('#v79-cfg-box');
      if (box) box.style.display = 'none';
      showToast('✅ חיבור ה-Edge נשמר', 'ok');
      refreshStorageStats(false);
    };
    tb.querySelector('#v79-live-queue-slot').onclick = (e) => {
      const btn = e.target.closest('[data-v79-act]');
      if (!btn) return;
      const v = voucherState.vouchers.find((x) => x.id === btn.dataset.vid);
      if (!v) return;
      if (btn.dataset.v79Act === 'retry') retryVoucherScan(v.id);
      else if (btn.dataset.v79Act === 'review') openReviewModal(v);
    };
  }

  // Update dynamic slots in-place (NEVER destroys user focus inside SMS textarea or Edge inputs!)
  const smsBox = tb.querySelector('#v79-sms-box');
  if (smsBox) smsBox.style.display = inlineSmsOpen ? 'block' : 'none';
  const cfgBox = tb.querySelector('#v79-cfg-box');
  if (cfgBox) cfgBox.style.display = showCfg ? 'block' : 'none';

  const kvSlot = tb.querySelector('#v79-kv-slot');
  if (kvSlot) {
    kvSlot.innerHTML = buildKvMeterInlineHtml();
    const sweepBtn = kvSlot.querySelector('#v79-sweep-btn');
    if (sweepBtn) {
      sweepBtn.onclick = async () => { showToast('🧹 סורק KV ואוכף FIFO...', 'info'); await refreshStorageStats(true); };
    }
  }

  const qSlot = tb.querySelector('#v79-live-queue-slot');
  if (qSlot) qSlot.innerHTML = buildLiveQueueHtml(summary);

  // Decorate native Pulse Duo voucher cards in-place with real photo thumbnails, clean titles, 🛡️, CVV & status pills
  const byId = new Map(voucherState.vouchers.map((v) => [v.id, v]));
  const now = Date.now();
  main.querySelectorAll('[data-act="v681-open-voucher"][data-id]').forEach((row) => {
    const v = byId.get(row.dataset.id);
    if (!v) return;

    const ageMs = now - (v.createdAtMs || Date.parse(v.updatedAt || 0) || now);
    const isZombie = v.status === 'processing' && ageMs > ZOMBIE_TIMEOUT_MS;
    const isFailedOrZombie = v.status === 'failed' || isZombie;

    // 1. Replace generic "ממתין בתור ..." placeholder text on failed/review rows with clear actionable label
    if (!v.merchant && (isFailedOrZombie || v.status === 'needs_review')) {
      const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      let tNode;
      while ((tNode = walker.nextNode())) {
        const s = (tNode.nodeValue || '').trim();
        if (/^(?:ממתין בתור|מפענח במקסימום)/.test(s)) {
          tNode.nodeValue = isFailedOrZombie ? 'ממתין להשלמה ידנית' : 'ממתין לבדיקה';
          break;
        }
      }
    }

    // 2. Render actual uploaded screenshot thumbnail inside the row's icon box so user sees which photo it is
    const mediaId = v.imageId || (v.storage?.hasDisplayImage ? v.id : '');
    if (mediaId && row.dataset.v79ThumbId !== mediaId) {
      row.dataset.v79ThumbId = mediaId;
      imageStore.getUrl(mediaId, v.createdAtMs || 0).then((thumbUrl) => {
        if (!thumbUrl || !row.isConnected) return;
        // Find the small square icon container holding 🖼️ (usually the first child box in RTL)
        let iconBox = null;
        for (const el of row.querySelectorAll('div, span')) {
          if (el.closest('.v79-row-badges')) continue;
          const txt = (el.textContent || '').trim();
          if (txt === '🖼️' && el.children.length === 0) {
            iconBox = el.parentElement && el.parentElement !== row && (el.parentElement.textContent || '').trim() === '🖼️'
              ? el.parentElement
              : el;
            break;
          }
        }
        if (iconBox) {
          iconBox.innerHTML = `<img class="v79-row-thumb" src="${thumbUrl}" alt="שובר" />`;
          iconBox.style.padding = '0';
          iconBox.style.overflow = 'hidden';
        }
      }).catch(() => {});
    }

    // 3. Status & metadata badges
    let badgeWrap = row.querySelector('.v79-row-badges');
    if (!badgeWrap) {
      badgeWrap = document.createElement('div');
      badgeWrap.className = 'v79-row-badges';
      row.appendChild(badgeWrap);
    }
    const chips = [];
    if (v.aiMeta?.consensusVerified) chips.push('<span class="v79-badge ok">🛡️ אומת כפול</span>');
    if (v.securityCode) chips.push(`<span class="v79-badge" dir="ltr">CVV: ${escapeHtml(v.securityCode)}</span>`);
    if (isZombie) chips.push('<span class="v79-badge err">👁️ צפה והשלם (התעכב)</span>');
    else if (v.status === 'queued') chips.push('<span class="v79-badge">🟣 בתור חכם</span>');
    else if (v.status === 'processing') chips.push('<span class="v79-badge">⚡ מפענח...</span>');
    else if (v.status === 'needs_review') chips.push('<span class="v79-badge warn">👁️ צפה ואמת</span>');
    else if (v.status === 'failed') chips.push('<span class="v79-badge err">👁️ צפה והשלם (נכשל)</span>');
    badgeWrap.innerHTML = chips.join('');
  });
}

function enhanceNativeAddVoucherForm() {
  const form = document.getElementById('v681-voucher-form');
  if (!form || form.querySelector('#v79-form-bg-scan')) return;
  const box = document.createElement('div');
  box.id = 'v79-form-bg-scan';
  box.style.cssText = 'margin-bottom:10px;';
  box.innerHTML = `
    <button type="button" class="v79-btn primary" style="width:100%">
      ⚡ סריקה חכמה ברקע (תמונות / PDF ללא הגבלה • Max Power)
    </button>
  `;
  box.querySelector('button').onclick = () => {
    if (window.app) { window.app.sheet = null; try { window.app.renderSheet?.(); } catch {} }
    triggerNativeFilePicker();
  };
  form.prepend(box);
}

export function updateOpenScannerSheetInPlace() {
  renderV78Tray();
}

export function renderV78Tray() {
  injectStyles();
  // Remove any leftover floating FAB from older versions — everything is 100% native now!
  const oldFab = document.getElementById('v78-fab-bar');
  if (oldFab) oldFab.remove();

  const summary = getQueueStatusSummary();
  if (isOnVouchersTab()) {
    enhanceVouchersTab(summary);
  } else {
    enhanceHubVouchersTile(summary);
  }
  enhanceNativeAddVoucherForm();
}
