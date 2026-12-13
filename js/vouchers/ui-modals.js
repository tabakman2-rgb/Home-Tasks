// Pulse Duo v8.1.12 — Checkout Pass 3.1 (Live Code 128 SVG + Merchant Carousel + Split-Pay) & Visual Studio Editor
import {
  VOUCHER_CATEGORIES, QUICK_CLUBS, QUICK_MERCHANTS_DEFAULT,
  getBrandTheme, inferCategoryFromMerchant, isPlaceholderMerchant,
  getVoucherDisplayName, isVoucherZombie, planMultiVoucherSplit,
  stripCvvMentionsClient, formatCardDisplay, formatMaskedTail, getCleanCardNotes, formatIlsShort,
  escapeHtml, safeHttpUrl, getExpiryStatus, computeQuickExpiryPreset,
  parseLocaleNumber, normalizeExpiryInputClient, triggerHaptic
} from './config.js';
import { canEncodeCode128, renderCode128Svg, renderCode128DataUrl } from './barcode-gen.js';
import { imageStore, renderSmartCroppedBlob } from './media-pipeline.js';
import {
  getActionableVouchers, getKnownMerchants, getSameMerchantVouchers,
  toggleVoucherPin, retryVoucherScan, createManualVoucher, saveManualReview,
  applyBalanceUpdateMerge, applyPartialRedemption, executeMultiVoucherSplit,
  markVoucherRedeemed, restoreVoucherActive, deleteVoucherCompletely
} from './queue-service.js';

let wakeLockSentinel = null;
let activeModalKind = null;
let activeModalSeq = 0;
let tempCropUrls = [];

export function bindAsyncButton(btn, busyText, fn) {
  if (!btn) return;
  btn.onclick = async (e) => {
    if (btn.disabled) return;
    const origHtml = btn.innerHTML;
    btn.disabled = true;
    if (busyText) btn.textContent = busyText;
    try {
      await fn(e);
    } catch (err) {
      showToast(`❌ ${err?.message || 'שגיאה בפעולה'}`, 'error');
    } finally {
      if (btn.isConnected) {
        btn.disabled = false;
        btn.innerHTML = origHtml;
      }
    }
  };
}

function revokeTempCropUrls() {
  for (const u of tempCropUrls) { try { URL.revokeObjectURL(u); } catch {} }
  tempCropUrls = [];
}

export function injectModalStyles() {
  if (document.getElementById('v80-modals-style')) return;
  const style = document.createElement('style');
  style.id = 'v80-modals-style';
  style.textContent = `
    #v78-toast-host {
      position: fixed;
      top: max(12px, env(safe-area-inset-top));
      left: 12px; right: 12px;
      z-index: 99999;
      display: flex; flex-direction: column; gap: 8px;
      pointer-events: none; direction: rtl;
    }
    .v78-toast {
      pointer-events: auto;
      background: rgba(15, 23, 42, 0.96);
      color: #f8fafc;
      padding: 12px 14px;
      border-radius: 16px;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.38);
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      font-size: 13.5px; font-weight: 700;
      border: 1px solid rgba(255, 255, 255, 0.16);
      backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
      animation: v80ToastIn 0.22s cubic-bezier(0.2, 0.9, 0.3, 1);
    }
    @keyframes v80ToastIn { from { opacity: 0; transform: translateY(-10px) scale(0.97); } to { opacity: 1; transform: none; } }
    .v78-toast.ok { border-color: rgba(34, 197, 94, 0.65); }
    .v78-toast.error { border-color: rgba(244, 63, 94, 0.72); }
    .v78-toast button {
      background: linear-gradient(135deg, #4f46e5, #7c3aed);
      color: #fff; border: 0; border-radius: 10px;
      padding: 7px 12px; font-size: 12.5px; font-weight: 800;
      cursor: pointer; flex-shrink: 0;
    }

    /* Bottom Sheet Shell */
    .v80-backdrop {
      position: fixed; inset: 0; z-index: 99990;
      background: rgba(6, 10, 22, 0.74);
      backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px);
      display: flex; align-items: flex-end; justify-content: center;
      direction: rtl;
      animation: v80FadeIn 0.18s ease-out;
    }
    @keyframes v80FadeIn { from { opacity: 0; } to { opacity: 1; } }
    .v80-sheet {
      width: 100%; max-width: min(540px, 100vw); overflow-x: hidden;
      max-height: 94dvh;
      overflow-y: auto; overscroll-behavior: contain;
      background: var(--bg-card, #ffffff);
      color: var(--text-1, #0f172a);
      border-radius: 26px 26px 0 0;
      padding: 10px 16px max(24px, env(safe-area-inset-bottom));
      box-shadow: 0 -14px 44px rgba(0, 0, 0, 0.44);
      border-top: 1px solid rgba(148, 163, 184, 0.25);
      animation: v80SlideUp 0.24s cubic-bezier(0.18, 0.9, 0.25, 1);
      box-sizing: border-box;
    }
    html.dark .v80-sheet {
      background: #0f172a;
      color: #f8fafc;
      border-top-color: rgba(148, 163, 184, 0.22);
    }
    @keyframes v80SlideUp { from { transform: translateY(36px); opacity: 0.7; } to { transform: none; opacity: 1; } }
    .v80-grabber {
      width: 40px; height: 4.5px; border-radius: 99px;
      background: rgba(148, 163, 184, 0.45);
      margin: 0 auto 10px;
    }

    /* Multi-Voucher Peer Carousel Strip */
    .v81-peer-strip {
      display: flex; align-items: center; gap: 6px;
      overflow-x: auto; padding-bottom: 8px; margin-bottom: 8px;
      -webkit-overflow-scrolling: touch; scrollbar-width: none;
    }
    .v81-peer-strip::-webkit-scrollbar { display: none; }
    .v81-peer-pill {
      flex-shrink: 0;
      border: 1.5px solid rgba(148, 163, 184, 0.35);
      background: rgba(148, 163, 184, 0.10);
      color: inherit;
      border-radius: 999px;
      padding: 6px 11px;
      font-size: 12px; font-weight: 800;
      cursor: pointer; font-family: inherit;
    }
    .v81-peer-pill.active {
      background: #4f46e5; border-color: #4f46e5; color: #ffffff;
      box-shadow: 0 4px 12px rgba(79, 70, 229, 0.3);
    }
    .v81-peer-pill.split {
      background: linear-gradient(135deg, #059669, #10b981);
      border-color: transparent; color: #ffffff;
    }

    /* Checkout Pass 3.1 Hero Card */
    .v80-pass-hero {
      border-radius: 22px;
      padding: 16px;
      color: #ffffff;
      position: relative;
      overflow: hidden;
      box-shadow: 0 12px 30px rgba(15, 23, 42, 0.25);
      margin-bottom: 12px;
      touch-action: pan-y;
    }
    .v80-pass-hero::after {
      content: '';
      position: absolute; top: -40%; left: -20%;
      width: 190px; height: 190px; border-radius: 50%;
      background: radial-gradient(circle, rgba(255,255,255,0.22), transparent 70%);
      pointer-events: none;
    }
    .v80-pass-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
    .v80-pass-title { font-size: 20px; font-weight: 900; line-height: 1.2; letter-spacing: -0.01em; }
    .v80-pass-sub { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 5px; font-size: 12px; font-weight: 700; opacity: 0.94; }
    .v80-pass-chip {
      background: rgba(255, 255, 255, 0.2);
      border: 1px solid rgba(255, 255, 255, 0.25);
      border-radius: 999px;
      padding: 2px 9px;
      font-size: 11px; font-weight: 800;
      backdrop-filter: blur(6px);
    }
    .v80-pass-actions-top { display: flex; gap: 6px; flex-shrink: 0; }
    .v80-icon-circle {
      width: 38px; height: 38px; border-radius: 999px;
      border: 1px solid rgba(255,255,255,0.28);
      background: rgba(0, 0, 0, 0.22);
      color: #fff; font-size: 14px; font-weight: 800;
      display: inline-flex; align-items: center; justify-content: center;
      cursor: pointer;
    }
    .v80-icon-circle.pinned {
      background: #f59e0b; border-color: #fde68a; color: #ffffff;
    }
    .v80-pass-balance-row {
      display: flex; align-items: flex-end; justify-content: space-between;
      margin-top: 14px; gap: 8px;
    }
    .v80-pass-amount {
      font-size: 34px; font-weight: 900; line-height: 1;
      font-family: 'Heebo', sans-serif;
      letter-spacing: -0.02em;
    }
    .v80-pass-awake {
      font-size: 11px; font-weight: 800;
      background: rgba(255, 255, 255, 0.18);
      padding: 4px 10px; border-radius: 999px;
      display: inline-flex; align-items: center; gap: 4px;
    }
    .v80-pass-fuel {
      margin-top: 10px;
      height: 6px; border-radius: 99px;
      background: rgba(255, 255, 255, 0.24);
      overflow: hidden;
    }
    .v80-pass-fuel-fill { height: 100%; background: #ffffff; border-radius: 99px; transition: width 0.3s ease; }

    /* Dual Barcode Stage (Pure White Quiet Zone for Instant Laser/Optical Scanning) */
    .v80-barcode-stage {
      background: #ffffff;
      border-radius: 18px;
      padding: 14px;
      text-align: center;
      border: 1.5px solid #e2e8f0;
      box-shadow: 0 4px 18px rgba(15, 23, 42, 0.08);
      margin-bottom: 10px;
    }
    .v80-barcode-img {
      width: 100%; max-height: 44dvh;
      object-fit: contain; display: block;
      margin: 0 auto; background: #fff;
      border-radius: 8px; cursor: zoom-in;
    }
    .v81-svg-barcode-wrap {
      background: #ffffff;
      padding: 6px 4px 2px;
      border-radius: 10px;
      cursor: zoom-in;
    }
    .v80-stage-tools {
      display: flex; align-items: center; justify-content: center; gap: 6px;
      flex-wrap: wrap; margin-bottom: 12px;
    }

    /* Giant Tap-to-Copy Code & CVV Cards */
    .v80-code-dock {
      display: flex; flex-direction: column; gap: 8px;
      margin-bottom: 12px;
    }
    .v80-copy-tile {
      width: 100%; box-sizing: border-box;
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 12px 14px;
      border-radius: 15px;
      border: 1.5px solid rgba(79, 70, 229, 0.24);
      background: rgba(79, 70, 229, 0.07);
      color: var(--text-1, #0f172a);
      cursor: pointer; text-align: right;
      transition: transform 0.12s ease, background 0.15s ease;
    }
    html.dark .v80-copy-tile {
      background: rgba(99, 102, 241, 0.16);
      border-color: rgba(129, 140, 248, 0.32);
      color: #f8fafc;
    }
    .v80-copy-tile:active { transform: scale(0.985); }
    .v80-copy-tile.cvv {
      border-color: rgba(217, 119, 6, 0.38);
      background: rgba(245, 158, 11, 0.11);
    }
    html.dark .v80-copy-tile.cvv {
      border-color: rgba(251, 191, 36, 0.44);
      background: rgba(245, 158, 11, 0.18);
      color: #fef3c7;
    }
    .v80-copy-tile > div:first-child { min-width: 0; flex: 1; }
    .v80-copy-mono {
      font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace;
      font-size: 16.5px; font-weight: 800; letter-spacing: 0.03em;
      direction: ltr; unicode-bidi: embed;
      overflow-wrap: anywhere; word-break: break-word;
    }
    .v80-copy-badge {
      background: #4f46e5; color: #fff;
      font-size: 12px; font-weight: 800;
      padding: 6px 11px; border-radius: 10px; flex-shrink: 0;
    }
    .v80-copy-tile.cvv .v80-copy-badge { background: #d97706; }

    /* Split-Pay Step Card */
    .v81-split-step {
      border: 1.5px solid rgba(99, 102, 241, 0.24);
      background: rgba(99, 102, 241, 0.05);
      border-radius: 16px;
      padding: 11px 12px;
      margin-bottom: 8px;
    }
    html.dark .v81-split-step { background: rgba(99, 102, 241, 0.12); border-color: rgba(129, 140, 248, 0.28); }
    .v81-split-step-hdr {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      font-size: 13.5px; font-weight: 900;
    }

    /* Buttons & Inputs */
    .v80-btn {
      border: 0; border-radius: 13px;
      padding: 11px 14px;
      font-size: 13.5px; font-weight: 800;
      cursor: pointer;
      display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      transition: transform 0.12s ease, opacity 0.15s ease;
      font-family: inherit;
    }
    .v80-btn:active { transform: scale(0.97); }
    .v80-btn:disabled { opacity: 0.55; cursor: not-allowed; }
    .v80-btn.primary { background: linear-gradient(135deg, #4f46e5, #7c3aed); color: #fff; box-shadow: 0 6px 16px rgba(79, 70, 229, 0.28); }
    .v80-btn.ok { background: linear-gradient(135deg, #059669, #10b981); color: #fff; box-shadow: 0 6px 16px rgba(5, 150, 105, 0.24); }
    .v80-btn.warn { background: linear-gradient(135deg, #d97706, #f59e0b); color: #fff; }
    .v80-btn.danger { background: rgba(225, 29, 72, 0.12); color: #be123c; border: 1px solid rgba(225, 29, 72, 0.28); }
    html.dark .v80-btn.danger { background: rgba(244, 63, 94, 0.18); color: #fda4af; }
    .v80-btn.ghost {
      background: rgba(148, 163, 184, 0.14);
      color: var(--text-1, #0f172a);
      border: 1px solid rgba(148, 163, 184, 0.26);
    }
    html.dark .v80-btn.ghost { background: rgba(148, 163, 184, 0.14); color: #f1f5f9; }
    .v80-btn.ghost.active-tab {
      background: #4f46e5; color: #ffffff; border-color: #4f46e5;
    }
    .v80-btn.sm { padding: 7px 11px; font-size: 12px; border-radius: 10px; }

    .v80-box {
      background: rgba(148, 163, 184, 0.10);
      border: 1px solid rgba(148, 163, 184, 0.22);
      border-radius: 16px;
      padding: 12px;
      margin-bottom: 10px;
    }
    .v80-box.warn { background: rgba(245, 158, 11, 0.11); border-color: rgba(245, 158, 11, 0.42); }
    .v80-box.err { background: rgba(244, 63, 94, 0.10); border-color: rgba(244, 63, 94, 0.38); }
    .v80-box.ok { background: rgba(16, 185, 129, 0.10); border-color: rgba(16, 185, 129, 0.35); }

    .v80-label {
      font-size: 12px; font-weight: 800; opacity: 0.78;
      display: block; margin: 0 0 4px;
    }
    .v80-input, .v80-textarea {
      width: 100%; box-sizing: border-box;
      background: var(--bg-input, #f8fafc);
      color: var(--text-1, #0f172a);
      border: 1.5px solid rgba(148, 163, 184, 0.35);
      border-radius: 12px;
      padding: 10px 12px;
      font-size: 16px; font-weight: 600;
      margin-bottom: 10px;
      font-family: inherit;
    }
    html.dark .v80-input, html.dark .v80-textarea {
      background: #1e293b; color: #f8fafc;
      border-color: rgba(148, 163, 184, 0.28);
    }
    .v80-input:focus, .v80-textarea:focus {
      outline: none; border-color: #6366f1;
      box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.2);
    }
    .v80-input.conflict { border-color: #f59e0b; box-shadow: 0 0 0 2.5px rgba(245, 158, 11, 0.32); }

    .v80-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    .v80-grid-code { display: grid; grid-template-columns: minmax(0, 1.65fr) minmax(0, 1fr); gap: 8px; }
    .v80-chip-row {
      display: flex; gap: 6px; overflow-x: auto; padding-bottom: 6px; margin-bottom: 6px;
      -webkit-overflow-scrolling: touch; scrollbar-width: none;
    }
    .v80-chip-row::-webkit-scrollbar { display: none; }
    .v80-pill-opt {
      flex-shrink: 0;
      border: 1.5px solid rgba(148, 163, 184, 0.3);
      background: rgba(148, 163, 184, 0.10);
      color: inherit;
      border-radius: 999px;
      padding: 5px 11px;
      font-size: 12px; font-weight: 800;
      cursor: pointer;
    }
    .v80-pill-opt.active { background: #4f46e5; border-color: #4f46e5; color: #ffffff; }

    /* Fullscreen Landscape Zoom */
    .v78-fs-zoom {
      position: fixed; inset: 0; z-index: 99998; background: #ffffff;
      display: flex; flex-direction: column; align-items: center; justify-content: center;
      padding: max(64px, calc(env(safe-area-inset-top) + 48px)) 16px max(24px, env(safe-area-inset-bottom));
      box-sizing: border-box;
    }
    .v78-fs-zoom img { max-width: 82dvh; max-height: 84dvw; transform: rotate(90deg); object-fit: contain; }
    .v78-fs-zoom img.is-vector { width: 82dvh; height: auto; max-height: 84dvw; }
    .v78-fs-zoom.upright img { max-width: 96vw; max-height: 82dvh; transform: none; object-fit: contain; }
    .v81-live-note { font-size: 12.5px; font-weight: 800; margin: -4px 0 10px; color: #059669; }
    html.dark .v81-live-note { color: #34d399; }
    .v81-badge-rem { font-size: 11px; font-weight: 800; padding: 4px 9px; border-radius: 999px; background: rgba(245, 158, 11, 0.16); color: #b45309; }
    html.dark .v81-badge-rem { background: rgba(245, 158, 11, 0.24); color: #fcd34d; }
    /* Quick-Look Long-Press Info Sheet */
    .v81-qi-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin-bottom: 10px; }
    .v81-qi-cell { background: rgba(148, 163, 184, 0.11); border: 1px solid rgba(148, 163, 184, 0.22); border-radius: 14px; padding: 9px 11px; }
    .v81-qi-lbl { font-size: 11px; font-weight: 800; opacity: 0.7; margin-bottom: 3px; }
    .v81-qi-val { font-size: 13.5px; font-weight: 900; line-height: 1.3; overflow-wrap: anywhere; }
    .v81-qi-notes { background: rgba(79, 70, 229, 0.06); border: 1px solid rgba(99, 102, 241, 0.22); border-radius: 14px; padding: 11px 12px; font-size: 13.5px; line-height: 1.5; white-space: pre-wrap; margin-bottom: 10px; }
    html.dark .v81-qi-notes { background: rgba(99, 102, 241, 0.14); border-color: rgba(129, 140, 248, 0.28); }
    .v78-fs-close {
      position: fixed; top: max(16px, env(safe-area-inset-top)); right: 16px; z-index: 99999;
      background: #0f172a; color: #fff; border: 0; border-radius: 999px;
      padding: 10px 16px; font-weight: 800; font-size: 14px; cursor: pointer;
    }
  `;
  document.head.appendChild(style);
}

export function showToast(message, tone = 'info', action = null) {
  injectModalStyles();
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
  setTimeout(() => el.remove(), action ? 7500 : 4000);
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
  return (activeModalKind === 'checkout' || activeModalKind === 'multipay') && Boolean(document.getElementById('v78-active-modal'));
}

export async function copyTextWithFeedback(val, label, feedbackEl = null) {
  if (!val) return;
  try {
    await navigator.clipboard.writeText(val);
    triggerHaptic('tap');
    showToast(`📋 ${label} הועתק`, 'ok');
    if (feedbackEl) {
      const orig = feedbackEl.textContent;
      feedbackEl.textContent = '✓ הועתק!';
      setTimeout(() => { if (feedbackEl.isConnected) feedbackEl.textContent = orig; }, 1400);
    }
  } catch {
    showToast(`לא ניתן להעתיק ${label}`, 'error');
  }
}

function onModalKeyDown(e) {
  if (e.key === 'Escape') {
    const zoom = document.getElementById('v78-fs-zoom-wrap');
    if (zoom) zoom.remove();
    else closeModal();
  }
}

export function closeModal() {
  document.removeEventListener('keydown', onModalKeyDown);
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
  injectModalStyles();
  closeModal();
  activeModalKind = kind;
  const modalSeq = ++activeModalSeq;
  const wrap = document.createElement('div');
  wrap.id = 'v78-active-modal';
  wrap.className = 'v80-backdrop';
  wrap.innerHTML = `<div class="v80-sheet"><div class="v80-grabber"></div>${innerHtml}</div>`;
  wrap.addEventListener('click', (e) => { if (e.target === wrap) closeModal(); });
  document.body.appendChild(wrap);
  document.addEventListener('keydown', onModalKeyDown);
  if (onMount) onMount(wrap.querySelector('.v80-sheet'), modalSeq);
}

function openFullscreenZoom(imgUrl, { upright = false, isVector = false } = {}) {
  const old = document.getElementById('v78-fs-zoom-wrap');
  if (old) old.remove();
  const wrap = document.createElement('div');
  wrap.id = 'v78-fs-zoom-wrap';
  wrap.className = upright ? 'v78-fs-zoom upright' : 'v78-fs-zoom';
  wrap.innerHTML = `<button class="v78-fs-close" id="v78-fs-close-btn">✕ סגור הגדלה</button><img class="${isVector ? 'is-vector' : ''}" src="${imgUrl}" alt="ברקוד מוגדל" />`;
  wrap.querySelector('#v78-fs-close-btn').onclick = () => wrap.remove();
  wrap.onclick = (e) => { if (e.target === wrap) wrap.remove(); };
  document.body.appendChild(wrap);
}

// =========================================================================
// CHECKOUT PASS 3.1 — Live Code 128 Vector Barcode + Same-Merchant Carousel + Split-Pay
// =========================================================================

// =========================================================================
// QUICK-LOOK LONG-PRESS INFO SHEET (Full Details Without Entering Edit Mode)
// =========================================================================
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
        if (modalSeq !== activeModalSeq || !slot) return;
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
        ${mediaId ? '<button type="button" class="v80-btn ghost sm" style="flex:1" id="v80-redeem-purge">🧹 מומש + מחק תמונה מ-KV</button>' : ''}
        <button type="button" class="v80-btn danger sm" style="${mediaId ? '' : 'width:100%'}" id="v80-del-btn">🗑️ מחק</button>
      </div>` : ''}
  `, async (sheet, modalSeq) => {
    sheet.querySelector('#v80-pass-close').onclick = closeModal;
    sheet.querySelector('#v80-pass-edit').onclick = () => openReviewModal(voucher);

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
        if (box.style.display === 'block') updateLiveCalc();
      };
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
      if (modalSeq !== activeModalSeq) return;
      fullUrl = await imageStore.getUrl(mediaId, voucher.createdAtMs || 0);
      if (modalSeq !== activeModalSeq) return;

      if (hasCrop) {
        try {
          croppedBlob = await renderSmartCroppedBlob(fullBlob, voucher.cardBox, 24);
          if (modalSeq !== activeModalSeq) return;
          if (croppedBlob) {
            croppedUrl = URL.createObjectURL(croppedBlob);
            tempCropUrls.push(croppedUrl);
          }
        } catch {}
      }
      if (modalSeq !== activeModalSeq) {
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

// =========================================================================
// VISUAL STUDIO REVIEW & MANUAL CREATE SHEET (Auto-Brand Category + Batch Blitz)
// =========================================================================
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

  const sheetTitle = isCreate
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
        <input class="v80-input ${conflicts.has('code') ? 'conflict' : ''}" id="v80-f-code" dir="ltr" value="${escapeHtml(v.code || '')}" placeholder="מספר כרטיס / קוד קופון" />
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
    <input class="v80-input" id="v80-f-notes" value="${escapeHtml(v.notes || '')}" placeholder="למשל: תקף בימי א-ה, כרטיס זוגי..." />

    <div style="display:flex;gap:8px;margin-top:4px">
      ${nextActionable ? `
        <button type="button" class="v80-btn primary" style="flex:1.3;padding:13px" id="v80-save-next">💾 שמור ועבור להבא ←</button>
        <button type="button" class="v80-btn ok" style="flex:0.9;padding:13px" id="v80-save-close">💾 שמור</button>
      ` : `
        <button type="button" class="v80-btn ok" style="width:100%;padding:13px;font-size:15px" id="v80-save-close">
          ${isCreate ? '✅ הוסף שובר לארנק' : '💾 שמור והפוך לפעיל'}
        </button>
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

    const performSave = async (openNextAfter) => {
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

      if (isCreate) {
        await createManualVoucher(fields, attachedFile);
        triggerHaptic('ok');
        closeModal();
        return;
      }

      await saveManualReview(v, fields);
      triggerHaptic('ok');
      const freshNext = openNextAfter ? (getActionableVouchers(v.id)[0] || null) : null;
      if (freshNext) openReviewModal(freshNext);
      else closeModal();
    };

    bindAsyncButton(sheet.querySelector('#v80-save-close'), 'שומר...', () => performSave(false));
    bindAsyncButton(sheet.querySelector('#v80-save-next'), 'שומר...', () => performSave(true));

    if (mediaId) {
      const imgSlot = sheet.querySelector('#v80-rev-img-slot');
      const imgTools = sheet.querySelector('#v80-rev-img-tools');
      try {
        const fullBlob = await imageStore.getBlob(mediaId, v.createdAtMs || 0);
        if (modalSeq !== activeModalSeq) return;
        const fullUrl = await imageStore.getUrl(mediaId, v.createdAtMs || 0);
        if (modalSeq !== activeModalSeq) return;

        let croppedUrl = null;
        let showingCrop = false;
        if (hasCrop) {
          try {
            const croppedBlob = await renderSmartCroppedBlob(fullBlob, v.cardBox, 20);
            if (modalSeq !== activeModalSeq) return;
            if (croppedBlob) {
              croppedUrl = URL.createObjectURL(croppedBlob);
              tempCropUrls.push(croppedUrl);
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
