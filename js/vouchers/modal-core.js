// Pulse Duo v8.9.1 — Modal Shell, Toast, WakeLock, Fullscreen Zoom & P1-2 Sub-Modal Sync (<20 KB)
import { escapeHtml, triggerHaptic } from './config.js';

let wakeLockSentinel = null;
let activeModalKind = null;
let activeModalSeq = 0;
let tempCropUrls = [];
const subModalCleaners = new Set();

export function getActiveModalSeq() { return activeModalSeq; }
export function trackTempCropUrl(u) { if (u) tempCropUrls.push(u); }
export function registerSubModalCleaner(fn) {
  if (typeof fn === 'function') subModalCleaners.add(fn);
}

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
  for (const fn of subModalCleaners) {
    try { fn(); } catch {}
  }
  const orphanSub = document.getElementById('vw-sub-modal');
  if (orphanSub) orphanSub.remove();
  activeModalKind = null;
  activeModalSeq++;
  revokeTempCropUrls();
  releaseWakeLock();
}

export function openModal(kind, innerHtml, onMount) {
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

export function openFullscreenZoom(imgUrl, { upright = false, isVector = false } = {}) {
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

