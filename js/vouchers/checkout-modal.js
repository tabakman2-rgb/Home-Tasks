// Pulse Duo v8.9.1 — Quick-Info, Checkout Pass 3.1 (Code 128 + Peer Carousel + P1-1 Partial Focus) & Split-Pay (<38 KB)
import {
  getBrandTheme, isPlaceholderMerchant, getVoucherDisplayName, isVoucherZombie,
  planMultiVoucherSplit, formatCardDisplay, getCleanCardNotes, formatIlsShort,
  escapeHtml, safeHttpUrl, getExpiryStatus, parseLocaleNumber, triggerHaptic
} from './config.js';
import { canEncodeCode128, renderCode128Svg, renderCode128DataUrl } from './barcode-gen.js';
import { imageStore, renderSmartCroppedBlob } from './media-pipeline.js';
import {
  getSameMerchantVouchers, toggleVoucherPin, applyPartialRedemption,
  executeMultiVoucherSplit, markVoucherRedeemed, restoreVoucherActive, deleteVoucherCompletely
} from './queue-service.js';
import {
  bindAsyncButton, showToast, acquireWakeLock, copyTextWithFeedback,
  closeModal, openModal, openFullscreenZoom, getActiveModalSeq, trackTempCropUrl
} from './modal-core.js';
import { openReviewModal } from './review-modal.js';

export function openQuickInfoModal(voucher) {
  if (!voucher) return;
  const brand = getBrandTheme(voucher);
  const displayName = getVoucherDisplayName(voucher, isVoucherZombie(voucher));
  const agorot = Math.max(0, Number(voucher.amountAgorot) || 0);
  const initAgorot = Math.max(agorot, Number(voucher.initialAmountAgorot) || 0);
  const cleanCode = String(voucher.code || '').replace(/\s+/g, '');
  const formattedCode = formatCardDisplay(voucher.code);
  const exp = getExpiryStatus(voucher.expiryDate);
  const mediaId = voucher.imageId || (voucher.storage?.hasDisplayImage ? voucher.id : '');
  const redeemLink = safeHttpUrl(voucher.redemptionUrl);
  const isUsed = Boolean(voucher.used || voucher.status === 'used');
  const cleanNotes = getCleanCardNotes(voucher);
  const benefitSub = (voucher.title && !isPlaceholderMerchant(voucher.title) && voucher.title.trim() !== displayName.trim())
    ? voucher.title.trim() : '';
  const addedByHeb = voucher.createdBy === 'adi' ? 'עדי' : 'רונן';
  const createdStr = voucher.createdAt
    ? `${voucher.createdAt.slice(8, 10)}/${voucher.createdAt.slice(5, 7)}/${voucher.createdAt.slice(2, 4)}`
    : '';
  const history = Array.isArray(voucher.balanceHistory) ? voucher.balanceHistory : [];
  const typeMap = { monetary: 'כספי', benefit: 'הטבה / קופון', discount: 'הנחה', ticket: 'כרטיס' };

  const copyAllText = [
    displayName,
    benefitSub ? `הטבה: ${benefitSub}` : '',
    voucher.provider ? `מועדון: ${voucher.provider}` : '',
    agorot > 0 ? `יתרה: ${formatIlsShort(agorot)}` : '',
    formattedCode ? `קוד שובר: ${formattedCode}` : '',
    voucher.securityCode ? `CVV: ${voucher.securityCode}` : '',
    exp.hasExpiry ? `תוקף: ${exp.shortDate} (${exp.label})` : '',
    cleanNotes ? `פרטים: ${cleanNotes}` : '',
    redeemLink ? `קישור: ${redeemLink}` : ''
  ].filter(Boolean).join('\n');

  const historyHtml = history.length ? `
    <div class="v80-box" style="margin-bottom:10px">
      <div style="font-size:12px;font-weight:900;margin-bottom:6px">📜 היסטוריית מימושים (${history.length})</div>
      ${history.slice().reverse().map((h) => {
        const dt = h.updatedAt ? `${h.updatedAt.slice(8, 10)}/${h.updatedAt.slice(5, 7)}` : '';
        const usedA = h.usedAmountAgorot ?? Math.max(0, (h.previousAmountAgorot || 0) - (h.newAmountAgorot || 0));
        return `<div style="display:flex;justify-content:space-between;font-size:12px;padding:3px 0;border-bottom:1px dashed rgba(148,163,184,0.22)">
          <span>${dt ? `${dt} • ` : ''}נוצל ${formatIlsShort(usedA)}</span>
          <strong>נותר: ${formatIlsShort(h.newAmountAgorot)}</strong>
        </div>`;
      }).join('')}
    </div>` : '';

  openModal('quickinfo', `
    <div class="v80-pass-hero" style="background:${brand.grad};margin-bottom:12px">
      <div class="v80-pass-top">
        <div style="min-width:0">
          <div style="font-size:11px;font-weight:800;opacity:0.86;margin-bottom:3px">ℹ️ תצוגת מידע מלאה</div>
          <div class="v80-pass-title">${brand.icon} ${escapeHtml(displayName)}</div>
          ${benefitSub ? `<div style="font-size:13.5px;font-weight:800;margin-top:4px;opacity:0.96">${escapeHtml(benefitSub)}</div>` : ''}
          <div class="v80-pass-sub">
            ${voucher.provider ? `<span class="v80-pass-chip">${escapeHtml(voucher.provider)}</span>` : ''}
            <span class="v80-pass-chip">${escapeHtml(typeMap[voucher.voucherType] || 'שובר')}</span>
            ${voucher.aiMeta?.consensusVerified ? '<span class="v80-pass-chip">🛡️ אומת כפול</span>' : ''}
            ${isUsed ? '<span class="v80-pass-chip">✓ מומש</span>' : ''}
          </div>
        </div>
        <button type="button" class="v80-icon-circle" id="v81-qi-close" title="סגור">✕</button>
      </div>
    </div>

    <div class="v80-code-dock">
      ${formattedCode ? `
        <button type="button" class="v80-copy-tile" id="v81-qi-copy-code">
          <div>
            <div style="font-size:11px;font-weight:800;opacity:0.7">קוד שובר / מספר כרטיס (מלא)</div>
            <div class="v80-copy-mono">${escapeHtml(formattedCode)}</div>
          </div>
          <span class="v80-copy-badge" id="v81-qi-copy-code-lbl">📋 העתק</span>
        </button>` : ''}
      ${voucher.securityCode ? `
        <button type="button" class="v80-copy-tile cvv" id="v81-qi-copy-cvv">
          <div>
            <div style="font-size:11px;font-weight:800;opacity:0.75">קוד אבטחה (CVV / PIN)</div>
            <div class="v80-copy-mono">${escapeHtml(voucher.securityCode)}</div>
          </div>
          <span class="v80-copy-badge" id="v81-qi-copy-cvv-lbl">🔐 העתק</span>
        </button>` : ''}
    </div>

    <div class="v81-qi-grid">
      <div class="v81-qi-cell">
        <div class="v81-qi-lbl">💰 יתרה / ערך</div>
        <div class="v81-qi-val">${agorot > 0 ? escapeHtml(formatIlsShort(agorot)) : '🎁 הטבה / קופון'}${initAgorot > agorot && agorot > 0 ? ` <span style="font-size:11px;opacity:0.65">(מתוך ${escapeHtml(formatIlsShort(initAgorot))})</span>` : ''}</div>
      </div>
      <div class="v81-qi-cell">
        <div class="v81-qi-lbl">📅 תוקף</div>
        <div class="v81-qi-val">${exp.hasExpiry ? `${escapeHtml(exp.shortDate)} <span style="font-size:11px;opacity:0.75">(${escapeHtml(exp.label)})</span>` : 'ללא תאריך תוקף'}</div>
      </div>
      <div class="v81-qi-cell">
        <div class="v81-qi-lbl">🏷️ קטגוריה ומועדון</div>
        <div class="v81-qi-val">${escapeHtml(voucher.category || 'אחר')}${voucher.provider ? ` • ${escapeHtml(voucher.provider)}` : ''}</div>
      </div>
      <div class="v81-qi-cell">
        <div class="v81-qi-lbl">👤 נוסף ע״י</div>
        <div class="v81-qi-val">${addedByHeb}${createdStr ? ` • ${createdStr}` : ''}</div>
      </div>
    </div>

    ${cleanNotes ? `
      <div class="v81-qi-notes">
        <div style="font-size:11px;font-weight:900;opacity:0.7;margin-bottom:4px">📝 תנאים והערות מלאות</div>
        ${escapeHtml(cleanNotes)}
      </div>` : ''}

    ${redeemLink ? `
      <a href="${escapeHtml(redeemLink)}" target="_blank" rel="noopener noreferrer" class="v80-btn primary" style="width:100%;box-sizing:border-box;text-decoration:none;margin-bottom:10px">
        🔗 פתח קישור מימוש (${escapeHtml(redeemLink.replace(/^https?:\/\//, '').slice(0, 34))})
      </a>` : ''}

    ${historyHtml}

    ${mediaId ? `
      <div class="v80-box" style="padding:8px;text-align:center">
        <div id="v81-qi-img-slot" style="min-height:110px;display:flex;align-items:center;justify-content:center;font-size:12px;opacity:0.7">טוען צילום מקור...</div>
      </div>` : ''}

    <div class="v80-grid-2" style="margin-bottom:8px">
      <button type="button" class="v80-btn primary" id="v81-qi-checkout">🧾 פתח לקופה (ברקוד)</button>
      <button type="button" class="v80-btn ghost" id="v81-qi-copy-all">📋 העתק הכל</button>
    </div>
    <div class="v80-grid-2">
      <button type="button" class="v80-btn ghost" id="v81-qi-edit">✏️ ערוך פרטים</button>
      ${isUsed
        ? `<button type="button" class="v80-btn ok" id="v81-qi-restore">↩️ החזר לפעילים</button>`
        : `<button type="button" class="v80-btn ok" id="v81-qi-redeem">✓ סמן כמומש</button>`}
    </div>
  `, async (sheet, modalSeq) => {
    sheet.querySelector('#v81-qi-close').onclick = closeModal;
    const cpCode = sheet.querySelector('#v81-qi-copy-code');
    if (cpCode) cpCode.onclick = () => copyTextWithFeedback(cleanCode, 'קוד שובר', sheet.querySelector('#v81-qi-copy-code-lbl'));
    const cpCvv = sheet.querySelector('#v81-qi-copy-cvv');
    if (cpCvv) cpCvv.onclick = () => copyTextWithFeedback(voucher.securityCode, 'CVV', sheet.querySelector('#v81-qi-copy-cvv-lbl'));
    sheet.querySelector('#v81-qi-copy-all').onclick = () => copyTextWithFeedback(copyAllText, 'כל פרטי השובר');
    sheet.querySelector('#v81-qi-checkout').onclick = () => openCheckoutModal(voucher);
    sheet.querySelector('#v81-qi-edit').onclick = () => openReviewModal(voucher);
    bindAsyncButton(sheet.querySelector('#v81-qi-redeem'), 'שומר...', async () => {
      await markVoucherRedeemed(voucher, { purgeImage: false });
      triggerHaptic('ok');
      closeModal();
    });
    bindAsyncButton(sheet.querySelector('#v81-qi-restore'), 'משחזר...', async () => {
      await restoreVoucherActive(voucher);
      closeModal();
    });

    if (mediaId) {
      const slot = sheet.querySelector('#v81-qi-img-slot');
      try {
        const url = await imageStore.getUrl(mediaId, voucher.createdAtMs || 0);
        if (modalSeq !== getActiveModalSeq() || !slot) return;
        slot.innerHTML = `<img src="${url}" alt="צילום שובר" style="max-width:100%;max-height:240px;object-fit:contain;border-radius:10px;cursor:zoom-in" id="v81-qi-img-el" />`;
        slot.querySelector('#v81-qi-img-el').onclick = () => openFullscreenZoom(url, { upright: true });
      } catch {
        if (slot) slot.textContent = 'אין צילום זמין לצפייה';
      }
    }
  });
}

export async function openCheckoutModal(voucher, opts = {}) {
  await acquireWakeLock();
  const brand = getBrandTheme(voucher);
  const displayName = getVoucherDisplayName(voucher, false);
  const agorot = Math.max(0, Number(voucher.amountAgorot) || 0);
  const initAgorot = Math.max(agorot, Number(voucher.initialAmountAgorot) || 0);
  const ils = Math.round((agorot / 100) * 100) / 100;
  const fuelPct = initAgorot > 0 ? Math.min(100, Math.round((agorot / initAgorot) * 100)) : 100;
  const showFuel = initAgorot > 0 && agorot < initAgorot && agorot > 0;
  const cleanCode = String(voucher.code || '').replace(/\s+/g, '');
  const canGenBarcode = canEncodeCode128(cleanCode);
  const hasCrop = Array.isArray(voucher.cardBox) && voucher.cardBox.length === 4;
  const exp = getExpiryStatus(voucher.expiryDate);
  const mediaId = voucher.imageId || (voucher.storage?.hasDisplayImage ? voucher.id : '');
  const redeemLink = safeHttpUrl(voucher.redemptionUrl);
  const isUsed = Boolean(voucher.used || voucher.status === 'used');
  const history = Array.isArray(voucher.balanceHistory) ? voucher.balanceHistory : [];

  // Same-merchant active peers for instant register carousel & split-pay
  const peers = !isUsed ? getSameMerchantVouchers(voucher) : [];
  const hasPeers = peers.length > 1;
  const peerIdx = hasPeers ? peers.findIndex((p) => p.id === voucher.id) : 0;
  const peersTotalAgorot = hasPeers ? peers.reduce((s, p) => s + Math.max(0, Number(p.amountAgorot) || 0), 0) : 0;

  const peerStripHtml = hasPeers ? `
    <div class="v81-peer-strip" id="v81-peer-strip">
      ${peersTotalAgorot > 0 ? `<button type="button" class="v81-peer-pill split" id="v81-open-multipay">🧮 פצל קנייה (${escapeHtml(formatIlsShort(peersTotalAgorot))})</button>` : ''}
      ${peers.map((p, idx) => `
        <button type="button" class="v81-peer-pill ${p.id === voucher.id ? 'active' : ''}" data-peer-id="${escapeHtml(p.id)}">
          #${idx + 1} • ${Number(p.amountAgorot) > 0 ? escapeHtml(formatIlsShort(p.amountAgorot)) : '🎁'}${p.code ? ` (${escapeHtml(String(p.code).replace(/\s+/g, '').slice(-6))})` : ''}
        </button>
      `).join('')}
    </div>` : '';

  const presets = [];
  if (ils >= 50) presets.push(50);
  if (ils >= 100) presets.push(100);
  if (ils >= 200) presets.push(200);
  if (ils > 0) presets.push(ils);

  const historyHtml = history.length ? `
    <details class="v80-box" style="padding:10px 12px">
      <summary style="font-size:12.5px;font-weight:800;cursor:pointer">📜 היסטוריית מימושים (${history.length})</summary>
      <div style="margin-top:8px;display:flex;flex-direction:column;gap:6px;font-size:12px">
        ${history.slice().reverse().map((h) => {
          const dt = h.updatedAt ? `${h.updatedAt.slice(8, 10)}/${h.updatedAt.slice(5, 7)}` : '';
          const usedA = h.usedAmountAgorot ?? Math.max(0, (h.previousAmountAgorot || 0) - (h.newAmountAgorot || 0));
          return `<div style="display:flex;justify-content:space-between;opacity:0.88">
            <span>${dt ? `${dt} • ` : ''}נוצל ${formatIlsShort(usedA)}</span>
            <strong>יתרה: ${formatIlsShort(h.newAmountAgorot)}</strong>
          </div>`;
        }).join('')}
      </div>
    </details>` : '';

  const hasStage = Boolean(mediaId || canGenBarcode);

  openModal('checkout', `
    ${peerStripHtml}

    <div class="v80-pass-hero" id="v81-pass-hero" style="background:${isUsed ? 'linear-gradient(135deg,#475569,#64748b)' : brand.grad}">
      <div class="v80-pass-top">
        <div>
          <div class="v80-pass-title">${brand.icon} ${escapeHtml(displayName)}</div>
          <div class="v80-pass-sub">
            ${voucher.provider ? `<span class="v80-pass-chip">${escapeHtml(voucher.provider)}</span>` : ''}
            ${exp.hasExpiry ? `<span class="v80-pass-chip">⏳ ${escapeHtml(exp.label)} (${exp.shortDate})</span>` : ''}
            ${voucher.aiMeta?.consensusVerified ? '<span class="v80-pass-chip">🛡️ אומת כפול</span>' : ''}
            ${hasPeers ? `<span class="v80-pass-chip">כרטיס ${peerIdx + 1}/${peers.length}</span>` : ''}
            ${isUsed ? '<span class="v80-pass-chip">✓ מומש</span>' : ''}
          </div>
        </div>
        <div class="v80-pass-actions-top">
          ${!isUsed ? `<button type="button" class="v80-icon-circle ${voucher.pinned ? 'pinned' : ''}" id="v81-pass-pin" title="הצמד לקופה">${voucher.pinned ? '⭐' : '☆'}</button>` : ''}
          <button type="button" class="v80-icon-circle" id="v80-pass-edit" title="ערוך שובר">✏️</button>
          <button type="button" class="v80-icon-circle" id="v80-pass-close" title="סגור">✕</button>
        </div>
      </div>

      <div class="v80-pass-balance-row">
        <div>
          <div style="font-size:11px;font-weight:800;opacity:0.84;margin-bottom:2px">
            ${agorot > 0 ? (showFuel ? `יתרה מתוך ${formatIlsShort(initAgorot)}` : 'יתרה למימוש') : 'שובר הטבה / כרטיס'}
          </div>
          <div class="v80-pass-amount">
            ${agorot > 0 ? escapeHtml(formatIlsShort(agorot)) : escapeHtml((voucher.title && voucher.title !== displayName) ? voucher.title : 'למימוש בקופה')}
          </div>
        </div>
        ${!isUsed ? '<span class="v80-pass-awake">☀️ מסך דולק</span>' : ''}
      </div>

      ${showFuel ? `<div class="v80-pass-fuel"><div class="v80-pass-fuel-fill" style="width:${fuelPct}%"></div></div>` : ''}
    </div>

    ${hasStage ? `
      <div id="v80-img-stage-wrap">
        <div class="v80-barcode-stage" id="v80-img-slot" style="min-height:54px;font-size:13px;color:#475569;font-weight:700">
          ${mediaId ? 'טוען צילום ברקוד...' : ''}
        </div>
        <div class="v80-stage-tools" id="v80-img-tools">
          ${canGenBarcode ? '<button type="button" class="v80-btn ghost sm" id="v81-mode-digital">✨ ברקוד דיגיטלי (Code 128)</button>' : ''}
          ${mediaId && hasCrop ? '<button type="button" class="v80-btn ghost sm" id="v81-mode-crop">✂️ כרטיס חתוך</button>' : ''}
          ${mediaId ? '<button type="button" class="v80-btn ghost sm" id="v81-mode-full">🖼️ צילום מלא</button>' : ''}
          <button type="button" class="v80-btn ghost sm" id="v80-zoom-land">🔍 הגדל לרוחב</button>
          <button type="button" class="v80-btn ghost sm" id="v80-share-btn">📤 שתף</button>
        </div>
      </div>` : ''}

    <div class="v80-code-dock">
      ${voucher.code ? `
        <button type="button" class="v80-copy-tile" id="v80-copy-code">
          <div>
            <div style="font-size:11px;font-weight:800;opacity:0.7">מספר כרטיס / קוד מימוש</div>
            <div class="v80-copy-mono">${escapeHtml(formatCardDisplay(voucher.code))}</div>
          </div>
          <span class="v80-copy-badge" id="v80-copy-code-lbl">📋 העתק</span>
        </button>` : ''}
      ${voucher.securityCode ? `
        <button type="button" class="v80-copy-tile cvv" id="v80-copy-cvv">
          <div>
            <div style="font-size:11px;font-weight:800;opacity:0.75">קוד אבטחה (CVV / PIN)</div>
            <div class="v80-copy-mono">${escapeHtml(voucher.securityCode)}</div>
          </div>
          <span class="v80-copy-badge" id="v80-copy-cvv-lbl">📋 העתק CVV</span>
        </button>` : ''}
    </div>

    ${voucher.notes ? `<div class="v80-box" style="font-size:13px;line-height:1.45">📝 ${escapeHtml(voucher.notes)}</div>` : ''}
    ${redeemLink ? `<a href="${escapeHtml(redeemLink)}" target="_blank" rel="noopener noreferrer" class="v80-btn ghost" style="width:100%;margin-bottom:10px;text-decoration:none;box-sizing:border-box">🔗 פתח עמוד מימוש / הזמנה</a>` : ''}

    ${!isUsed && agorot > 0 ? `
      <div class="v80-box" id="v80-partial-box" style="display:${opts.openPartial ? 'block' : 'none'}">
        <div style="font-size:13.5px;font-weight:900;margin-bottom:8px">💳 מימוש חלקי + גשר להוצאה בארנק</div>
        <div class="v80-chip-row" id="v80-preset-row">
          ${presets.map((p) => `<button type="button" class="v80-pill-opt" data-preset="${p}">${p === ils ? `הכל (₪${p})` : `₪${p}`}</button>`).join('')}
        </div>
        <div class="v80-grid-2">
          <div>
            <label class="v80-label">כמה נוצל מהשובר (₪)?</label>
            <input class="v80-input" id="v80-p-used" dir="ltr" inputmode="decimal" value="${ils}" />
          </div>
          <div>
            <label class="v80-label">סה״כ הקנייה בקופה (אופציונלי)</label>
            <input class="v80-input" id="v80-p-total" dir="ltr" inputmode="decimal" placeholder="${ils + 40}" />
          </div>
        </div>
        <div id="v80-p-live-preview" class="v81-live-note"></div>
        <div id="v80-p-exp-opts" style="display:none;margin-bottom:10px">
          <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:700;margin-bottom:6px">
            <input type="checkbox" id="v80-p-log-exp" checked />
            רשום את ההפרש כהוצאה בארנק המשותף
          </label>
          <div class="v80-chip-row" style="margin-bottom:0">
            <button type="button" class="v80-pill-opt active" data-pm="personal">💳 כרטיס אישי</button>
            <button type="button" class="v80-pill-opt" data-pm="joint_card">🤝 אשראי משותף</button>
          </div>
        </div>
        <button type="button" class="v80-btn ok" style="width:100%" id="v80-p-apply">✅ עדכן יתרה</button>
      </div>` : ''}

    ${historyHtml}

    <div style="display:flex;gap:8px;margin-top:6px">
      ${isUsed ? `
        <button type="button" class="v80-btn primary" style="flex:1" id="v80-restore-btn">↩️ החזר לפעילים</button>
        <button type="button" class="v80-btn danger" id="v80-del-btn">🗑️ מחק לצמיתות</button>
      ` : `
        ${agorot > 0 ? '<button type="button" class="v80-btn warn" style="flex:1" id="v80-partial-toggle">💳 שימוש חלקי</button>' : ''}
        <button type="button" class="v80-btn ok" style="flex:1" id="v80-redeem-keep">✅ סמן כמומש</button>
      `}
    </div>

    ${!isUsed ? `
      <div style="display:flex;gap:8px;margin-top:8px">
        <button type="button" class="v80-btn ghost sm" style="flex:1" id="v89-clone-code">➕ שכפל עם קוד חדש</button>
        ${mediaId ? '<button type="button" class="v80-btn ghost sm" style="flex:1" id="v80-redeem-purge">🧹 מומש + נקה תמונה</button>' : ''}
        <button type="button" class="v80-btn danger sm" id="v80-del-btn">🗑️ מחק</button>
      </div>` : ''}
  `, async (sheet, modalSeq) => {
    sheet.querySelector('#v80-pass-close').onclick = closeModal;
    sheet.querySelector('#v80-pass-edit').onclick = () => openReviewModal(voucher);
    const cloneCodeBtn = sheet.querySelector('#v89-clone-code');
    if (cloneCodeBtn) {
      cloneCodeBtn.onclick = () => {
        triggerHaptic('tap');
        openReviewModal({
          merchant: voucher.merchant || '',
          provider: voucher.provider || '',
          title: voucher.title || '',
          category: voucher.category || 'אחר',
          voucherType: voucher.voucherType || 'monetary',
          amountAgorot: Number(voucher.initialAmountAgorot || voucher.amountAgorot) || 0,
          code: '',
          securityCode: '',
          expiryDate: voucher.expiryDate || '',
          notes: getCleanCardNotes(voucher)
        }, { isCreate: true, focusCode: true, isClone: true });
      };
    }

    // 1-Tap Pin to Checkout
    const pinBtn = sheet.querySelector('#v81-pass-pin');
    if (pinBtn) {
      pinBtn.onclick = async () => {
        const nextPinned = await toggleVoucherPin(voucher);
        voucher = { ...voucher, pinned: nextPinned };
        pinBtn.classList.toggle('pinned', nextPinned);
        pinBtn.textContent = nextPinned ? '⭐' : '☆';
      };
    }

    // Peer carousel buttons + Swipe left/right on Pass Hero!
    if (hasPeers) {
      sheet.querySelectorAll('#v81-peer-strip [data-peer-id]').forEach((btn) => {
        btn.onclick = () => {
          const next = peers.find((p) => p.id === btn.dataset.peerId);
          if (next && next.id !== voucher.id) {
            triggerHaptic('tap');
            openCheckoutModal(next);
          }
        };
      });
      const mpBtn = sheet.querySelector('#v81-open-multipay');
      if (mpBtn) mpBtn.onclick = () => openMultiPayModal(displayName, peers);

      const heroEl = sheet.querySelector('#v81-pass-hero');
      let startX = 0;
      let startY = 0;
      heroEl.addEventListener('touchstart', (e) => {
        startX = e.touches[0]?.clientX || 0;
        startY = e.touches[0]?.clientY || 0;
      }, { passive: true });
      heroEl.addEventListener('touchend', (e) => {
        const dx = (e.changedTouches[0]?.clientX || 0) - startX;
        const dy = (e.changedTouches[0]?.clientY || 0) - startY;
        if (Math.abs(dx) > 52 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          const dir = dx < 0 ? 1 : -1;
          const nextIdx = (peerIdx + dir + peers.length) % peers.length;
          triggerHaptic('tap');
          openCheckoutModal(peers[nextIdx]);
        }
      }, { passive: true });
    }

    const copyCodeBtn = sheet.querySelector('#v80-copy-code');
    if (copyCodeBtn) {
      copyCodeBtn.onclick = () => copyTextWithFeedback(cleanCode, 'מספר כרטיס', sheet.querySelector('#v80-copy-code-lbl'));
    }
    const copyCvvBtn = sheet.querySelector('#v80-copy-cvv');
    if (copyCvvBtn) {
      copyCvvBtn.onclick = () => copyTextWithFeedback(voucher.securityCode, 'CVV', sheet.querySelector('#v80-copy-cvv-lbl'));
    }

    bindAsyncButton(sheet.querySelector('#v80-redeem-keep'), 'שומר...', async () => {
      await markVoucherRedeemed(voucher, { purgeImage: false });
      triggerHaptic('ok');
      // If more peers remain at this merchant, smoothly offer/stay or close
      closeModal();
    });
    bindAsyncButton(sheet.querySelector('#v80-redeem-purge'), 'מוחק...', async () => {
      if (!window.confirm('לסמן את השובר כמומש ולמחוק לצמיתות את צילום הברקוד?')) return;
      await markVoucherRedeemed(voucher, { purgeImage: true });
      triggerHaptic('ok');
      closeModal();
    });
    bindAsyncButton(sheet.querySelector('#v80-restore-btn'), 'משחזר...', async () => {
      await restoreVoucherActive(voucher);
      closeModal();
    });
    bindAsyncButton(sheet.querySelector('#v80-del-btn'), 'מוחק...', async () => {
      if (!window.confirm(`למחוק לצמיתות את "${displayName}"?`)) return;
      await deleteVoucherCompletely(voucher);
      showToast('🗑️ השובר נמחק', 'ok');
      closeModal();
    });

    // Live Partial Redemption Calculator
    const partialToggle = sheet.querySelector('#v80-partial-toggle');
    if (partialToggle) {
      let chosenPm = 'personal';
      const box = sheet.querySelector('#v80-partial-box');
      const usedInp = sheet.querySelector('#v80-p-used');
      const totalInp = sheet.querySelector('#v80-p-total');
      const liveEl = sheet.querySelector('#v80-p-live-preview');
      const expOpts = sheet.querySelector('#v80-p-exp-opts');

      const updateLiveCalc = () => {
        const u = parseLocaleNumber(usedInp.value);
        const tot = parseLocaleNumber(totalInp.value);
        const clamped = Number.isFinite(u) ? Math.min(ils, Math.max(0, u)) : 0;
        const rem = Math.max(0, Math.round((ils - clamped) * 100) / 100);
        const diff = (Number.isFinite(tot) && tot > clamped) ? Math.round((tot - clamped) * 100) / 100 : 0;
        liveEl.textContent = rem === 0
          ? '🎉 השובר ינוצל במלואו ויעבור לארכיון הממומשים'
          : `יישאר בשובר אחרי הקנייה: ₪${rem}`;
        if (expOpts) expOpts.style.display = diff > 0 ? 'block' : 'none';
        if (diff > 0) liveEl.textContent += ` • הפרש להוצאה: ₪${diff}`;
      };
      updateLiveCalc();
      usedInp.oninput = updateLiveCalc;
      totalInp.oninput = updateLiveCalc;

      sheet.querySelectorAll('#v80-preset-row [data-preset]').forEach((b) => {
        b.onclick = () => { usedInp.value = b.dataset.preset; updateLiveCalc(); };
      });
      sheet.querySelectorAll('#v80-p-exp-opts [data-pm]').forEach((b) => {
        b.onclick = () => {
          chosenPm = b.dataset.pm;
          sheet.querySelectorAll('#v80-p-exp-opts [data-pm]').forEach((x) => x.classList.toggle('active', x === b));
        };
      });

      partialToggle.onclick = () => {
        box.style.display = box.style.display === 'none' ? 'block' : 'none';
        if (box.style.display === 'block') {
          updateLiveCalc();
          setTimeout(() => { try { box.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); usedInp.focus(); } catch {} }, 80);
        }
      };
      if (opts.openPartial && box) {
        box.style.display = 'block';
        updateLiveCalc();
        setTimeout(() => { try { box.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); usedInp.focus(); } catch {} }, 140);
      }
      bindAsyncButton(sheet.querySelector('#v80-p-apply'), 'מעדכן...', async () => {
        const ok = await applyPartialRedemption(voucher, {
          usedIls: usedInp.value,
          totalPurchaseIls: totalInp.value,
          recordDifferenceAsExpense: Boolean(sheet.querySelector('#v80-p-log-exp')?.checked),
          paymentMethod: chosenPm
        });
        if (ok) closeModal();
      });
    }

    // Dual Stage: Digital Code 128 SVG + Smart Crop + Full Photo
    if (!hasStage) return;
    const slot = sheet.querySelector('#v80-img-slot');
    const btnDigital = sheet.querySelector('#v81-mode-digital');
    const btnCrop = sheet.querySelector('#v81-mode-crop');
    const btnFull = sheet.querySelector('#v81-mode-full');

    let fullBlob = null;
    let fullUrl = '';
    let croppedBlob = null;
    let croppedUrl = '';
    let stageMode = mediaId ? (hasCrop ? 'crop' : 'full') : 'digital';
    const digitalSvg = canGenBarcode ? renderCode128Svg(cleanCode, { height: 92, label: formatCardDisplay(voucher.code) }) : '';
    const digitalDataUrl = canGenBarcode ? renderCode128DataUrl(cleanCode, { height: 112, quietZone: 14, label: formatCardDisplay(voucher.code) }) : '';

    const updateStageButtons = () => {
      if (btnDigital) btnDigital.classList.toggle('active-tab', stageMode === 'digital');
      if (btnCrop) btnCrop.classList.toggle('active-tab', stageMode === 'crop');
      if (btnFull) btnFull.classList.toggle('active-tab', stageMode === 'full');
    };

    const getZoomUrlForCurrentMode = () => {
      if (stageMode === 'digital' && digitalDataUrl) return digitalDataUrl;
      if (stageMode === 'crop' && croppedUrl) return croppedUrl;
      return fullUrl || digitalDataUrl;
    };

    const renderStage = () => {
      updateStageButtons();
      if (stageMode === 'digital' && digitalSvg) {
        slot.innerHTML = `<div class="v81-svg-barcode-wrap" id="v81-svg-click">${digitalSvg}</div>`;
        slot.querySelector('#v81-svg-click')?.addEventListener('click', () => {
          if (digitalDataUrl) openFullscreenZoom(digitalDataUrl, { upright: false, isVector: true });
        });
        return;
      }
      const url = (stageMode === 'crop' && croppedUrl) ? croppedUrl : fullUrl;
      if (url) {
        slot.innerHTML = `<img class="v80-barcode-img" id="v80-stage-img-el" src="${url}" alt="צילום שובר" />`;
        slot.querySelector('#v80-stage-img-el')?.addEventListener('click', () => openFullscreenZoom(url, { upright: false }));
      } else if (digitalSvg) {
        stageMode = 'digital';
        updateStageButtons();
        slot.innerHTML = `<div class="v81-svg-barcode-wrap" id="v81-svg-click">${digitalSvg}</div>`;
      } else {
        slot.textContent = 'אין צילום זמין לצפייה';
      }
    };

    if (btnDigital) btnDigital.onclick = () => { stageMode = 'digital'; renderStage(); };
    if (btnCrop) btnCrop.onclick = () => { if (croppedUrl) { stageMode = 'crop'; renderStage(); } };
    if (btnFull) btnFull.onclick = () => { if (fullUrl) { stageMode = 'full'; renderStage(); } };

    sheet.querySelector('#v80-zoom-land').onclick = () => {
      const u = getZoomUrlForCurrentMode();
      if (u) openFullscreenZoom(u, { upright: false, isVector: stageMode === 'digital' });
    };

    sheet.querySelector('#v80-share-btn').onclick = async () => {
      const shareText = [
        displayName,
        agorot > 0 ? `יתרה: ${formatIlsShort(agorot)}` : '',
        voucher.code ? `מספר: ${voucher.code}` : '',
        voucher.securityCode ? `CVV: ${voucher.securityCode}` : '',
        voucher.expiryDate ? `תוקף: ${voucher.expiryDate}` : ''
      ].filter(Boolean).join('\n');
      try {
        const shareBlob = (stageMode === 'crop' && croppedBlob) ? croppedBlob : fullBlob;
        if (shareBlob) {
          const file = new File([shareBlob], 'voucher.jpg', { type: 'image/jpeg' });
          if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({ title: displayName, text: shareText, files: [file] });
            return;
          }
        }
        if (navigator.share) await navigator.share({ title: displayName, text: shareText });
        else await copyTextWithFeedback(shareText, 'פרטי השובר');
      } catch {}
    };

    if (!mediaId) {
      renderStage();
      return;
    }

    // Show instant digital barcode only while remote image isn't in memory yet (prevents 5ms flash when cached!)
    if (canGenBarcode && !imageStore.objectUrls.has(mediaId)) {
      slot.innerHTML = `<div class="v81-svg-barcode-wrap">${digitalSvg}</div>`;
    }

    try {
      fullBlob = await imageStore.getBlob(mediaId, voucher.createdAtMs || 0);
      if (modalSeq !== getActiveModalSeq()) return;
      fullUrl = await imageStore.getUrl(mediaId, voucher.createdAtMs || 0);
      if (modalSeq !== getActiveModalSeq()) return;

      if (hasCrop) {
        try {
          croppedBlob = await renderSmartCroppedBlob(fullBlob, voucher.cardBox, 24);
          if (modalSeq !== getActiveModalSeq()) return;
          if (croppedBlob) {
            croppedUrl = URL.createObjectURL(croppedBlob);
            trackTempCropUrl(croppedUrl);
          }
        } catch {}
      }
      if (modalSeq !== getActiveModalSeq()) {
        if (croppedUrl) URL.revokeObjectURL(croppedUrl);
        return;
      }
      if (!croppedUrl) {
        if (btnCrop) btnCrop.style.display = 'none';
        if (stageMode === 'crop') stageMode = 'full';
      }
      renderStage();
    } catch {
      if (btnCrop) btnCrop.style.display = 'none';
      if (btnFull) btnFull.style.display = 'none';
      if (canGenBarcode) {
        stageMode = 'digital';
        renderStage();
      } else {
        slot.textContent = 'אין צילום זמין לצפייה (אופליין או תמונה נמחקה)';
      }
    }
  });
}

// =========================================================================
// MULTI-VOUCHER SPLIT-PAY CALCULATOR ("תשלום משולב בקופה")
// =========================================================================
export async function openMultiPayModal(merchantName = '', vouchers = []) {
  await acquireWakeLock();
  const usable = (Array.isArray(vouchers) ? vouchers : [])
    .filter((v) => !v.used && !v.archived && (Number(v.amountAgorot) || 0) > 0);
  if (!usable.length) {
    showToast('אין שוברים כספיים פעילים לעסק זה', 'info');
    return;
  }
  const brand = getBrandTheme(usable[0]);
  const totalAvailAgorot = usable.reduce((s, v) => s + (Number(v.amountAgorot) || 0), 0);
  const totalAvailIls = Math.round((totalAvailAgorot / 100) * 100) / 100;

  openModal('multipay', `
    <div class="v80-pass-hero" style="background:${brand.grad};padding:14px 16px">
      <div class="v80-pass-top">
        <div>
          <div style="font-size:11.5px;font-weight:800;opacity:0.86">🧮 פיצול קנייה אוטומטי (תוקף קרוב תחילה)</div>
          <div class="v80-pass-title">${brand.icon} ${escapeHtml(merchantName || getVoucherDisplayName(usable[0]))}</div>
          <div class="v80-pass-sub">
            <span class="v80-pass-chip">${usable.length} שוברים זמינים</span>
            <span class="v80-pass-chip">סה״כ בארנק: ${escapeHtml(formatIlsShort(totalAvailAgorot))}</span>
          </div>
        </div>
        <button type="button" class="v80-icon-circle" id="v81-mp-close">✕</button>
      </div>
    </div>

    <label class="v80-label">מה סכום החשבון בקופה (₪)?</label>
    <input class="v80-input" id="v81-mp-bill" dir="ltr" inputmode="decimal" value="${totalAvailIls}" placeholder="למשל: 275" style="font-size:22px;font-weight:900;text-align:center" />

    <div id="v81-mp-plan-slot"></div>

    <div id="v81-mp-exp-box" class="v80-box" style="display:none">
      <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:800;margin-bottom:6px">
        <input type="checkbox" id="v81-mp-log-exp" checked />
        <span id="v81-mp-exp-lbl">רשום את ההפרש כהוצאה בארנק המשותף</span>
      </label>
      <div class="v80-chip-row" style="margin-bottom:0">
        <button type="button" class="v80-pill-opt active" data-pm="personal">💳 כרטיס אישי</button>
        <button type="button" class="v80-pill-opt" data-pm="joint_card">🤝 אשראי משותף</button>
      </div>
    </div>

    <button type="button" class="v80-btn ok" style="width:100%;padding:13px;font-size:15px" id="v81-mp-exec">
      ⚡ בצע תשלום משולב (עדכן את כל השוברים)
    </button>
  `, (sheet) => {
    sheet.querySelector('#v81-mp-close').onclick = closeModal;
    const billInp = sheet.querySelector('#v81-mp-bill');
    const planSlot = sheet.querySelector('#v81-mp-plan-slot');
    const expBox = sheet.querySelector('#v81-mp-exp-box');
    const expLbl = sheet.querySelector('#v81-mp-exp-lbl');
    let currentPlan = null;
    let chosenPm = 'personal';

    sheet.querySelectorAll('#v81-mp-exp-box [data-pm]').forEach((b) => {
      b.onclick = () => {
        chosenPm = b.dataset.pm;
        sheet.querySelectorAll('#v81-mp-exp-box [data-pm]').forEach((x) => x.classList.toggle('active', x === b));
      };
    });

    const renderPlan = () => {
      const val = parseLocaleNumber(billInp.value);
      if (!Number.isFinite(val) || val <= 0) {
        currentPlan = null;
        planSlot.innerHTML = '<div class="v80-box" style="text-align:center;font-size:13px">הזן סכום קנייה כדי לקבל חלוקה אוטומטית</div>';
        expBox.style.display = 'none';
        return;
      }
      currentPlan = planMultiVoucherSplit(usable, val);
      const stepsHtml = currentPlan.steps.map((st, idx) => {
        const v = st.voucher;
        const cleanCode = String(v.code || '').replace(/\s+/g, '');
        const exp = getExpiryStatus(v.expiryDate);
        const svg = canEncodeCode128(cleanCode) ? renderCode128Svg(cleanCode, { height: 64, label: formatCardDisplay(v.code) }) : '';
        return `
          <div class="v81-split-step">
            <div class="v81-split-step-hdr">
              <span>כרטיס #${idx + 1} ${v.code ? `(${escapeHtml(formatCardDisplay(v.code))})` : ''} ${exp.hasExpiry ? `• ${escapeHtml(exp.label)}` : ''}</span>
              <span style="color:${st.mode === 'full' ? '#059669' : '#d97706'}">
                ${st.mode === 'full' ? `לסרוק ${formatIlsShort(st.useAgorot)} (מלא)` : `לסרוק ${formatIlsShort(st.useAgorot)} • נותר ${formatIlsShort(st.leftAgorot)}`}
              </span>
            </div>
            ${svg ? `<div class="v81-svg-barcode-wrap" style="margin:8px 0 6px;border:1px solid #e2e8f0" data-mp-zoom="${escapeHtml(cleanCode)}">${svg}</div>` : ''}
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
              ${v.code ? `<button type="button" class="v80-btn ghost sm" data-mp-copy="${escapeHtml(cleanCode)}" data-mp-lbl="מספר כרטיס">📋 העתק קוד</button>` : ''}
              ${v.securityCode ? `<button type="button" class="v80-btn ghost sm" data-mp-copy="${escapeHtml(v.securityCode)}" data-mp-lbl="CVV">🔐 CVV: ${escapeHtml(v.securityCode)}</button>` : ''}
              <button type="button" class="v80-btn ghost sm" data-mp-open="${escapeHtml(v.id)}">👁️ פתח כרטיס</button>
            </div>
          </div>
        `;
      }).join('');

      const summaryTone = currentPlan.outOfPocketAgorot > 0 ? 'warn' : 'ok';
      const summaryText = currentPlan.outOfPocketAgorot > 0
        ? `שוברים מכסים ${formatIlsShort(currentPlan.totalCoveredAgorot)} • להשלים באשראי/מזומן: ${formatIlsShort(currentPlan.outOfPocketAgorot)}`
        : `🎉 השוברים מכסים 100% מהקנייה (${formatIlsShort(currentPlan.totalCoveredAgorot)})!`;

      planSlot.innerHTML = `<div class="v80-box ${summaryTone}" style="font-size:13px;font-weight:900">${summaryText}</div>${stepsHtml}`;

      if (currentPlan.outOfPocketAgorot > 0) {
        expBox.style.display = 'block';
        expLbl.textContent = `רשום השלמה של ${formatIlsShort(currentPlan.outOfPocketAgorot)} כהוצאה בארנק`;
      } else {
        expBox.style.display = 'none';
      }
    };

    renderPlan();
    billInp.oninput = renderPlan;

    planSlot.addEventListener('click', (e) => {
      const cp = e.target.closest('[data-mp-copy]');
      if (cp) { copyTextWithFeedback(cp.dataset.mpCopy, cp.dataset.mpLbl || 'קוד', cp); return; }
      const zm = e.target.closest('[data-mp-zoom]');
      if (zm) {
        const u = renderCode128DataUrl(zm.dataset.mpZoom, { height: 96, quietZone: 14, label: formatCardDisplay(zm.dataset.mpZoom) });
        if (u) openFullscreenZoom(u, { upright: false, isVector: true });
        return;
      }
      const op = e.target.closest('[data-mp-open]');
      if (op) {
        const targetV = usable.find((x) => x.id === op.dataset.mpOpen);
        if (targetV) openCheckoutModal(targetV);
      }
    });

    bindAsyncButton(sheet.querySelector('#v81-mp-exec'), 'מעדכן שוברים...', async () => {
      if (!currentPlan || !currentPlan.steps.length) {
        showToast('⚠️ נא להזין סכום קנייה תקין', 'error');
        return;
      }
      const ok = await executeMultiVoucherSplit(currentPlan, {
        merchantName,
        recordDifferenceAsExpense: Boolean(sheet.querySelector('#v81-mp-log-exp')?.checked),
        paymentMethod: chosenPm
      });
      if (ok) closeModal();
    });
  });
}

