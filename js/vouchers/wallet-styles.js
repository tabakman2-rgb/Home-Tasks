// Pulse Duo v8.9.2 — Calm Wallet Monochrome SVG Icons & Design System Stylesheet (<24 KB)
import { injectModalStyles } from './ui-modals.js';

const SVG_PATHS = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  more: '<circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/><circle cx="5" cy="12" r="1.4"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  sort: '<path d="m3 16 4 4 4-4M7 20V4M21 8l-4-4-4 4M17 4v16"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
  sms: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  chart: '<path d="M18 20V10M12 20V4M6 20v-6"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l-.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
  checkSq: '<polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
  chevron: '<polyline points="15 18 9 12 15 6"/>',
  utensils: '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/>',
  bag: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/>',
  film: '<rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18"/><line x1="7" y1="2" x2="7" y2="22"/><line x1="17" y1="2" x2="17" y2="22"/><line x1="2" y1="12" x2="22" y2="12"/>',
  spark: '<path d="M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z"/>',
  tag: '<path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z"/><path d="M7 7h.01"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>'
};

export function svgIco(name, size = 16) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SVG_PATHS[name] || SVG_PATHS.tag}</svg>`;
}

export function getCategorySvgIcon(catId = '', size = 18) {
  if (catId === 'אוכל') return svgIco('utensils', size);
  if (catId === 'קניות') return svgIco('bag', size);
  if (catId === 'קולנוע') return svgIco('film', size);
  if (catId === 'אטרקציות') return svgIco('spark', size);
  return svgIco('tag', size);
}

export function injectWalletStyles() {
  injectModalStyles();
  if (document.getElementById('v892-wallet-style')) return;
  document.getElementById('v89-wallet-style')?.remove();
  document.getElementById('v80-wallet-style')?.remove();
  const style = document.createElement('style');
  style.id = 'v892-wallet-style';
  style.textContent = `
    :root, html.dark {
      --vw-surface: rgba(17, 24, 39, 0.94);
      --vw-surface-2: rgba(30, 41, 59, 0.92);
      --vw-border: rgba(255, 255, 255, 0.08);
      --vw-text: #f8fafc;
      --vw-muted: #94a3b8;
      --vw-accent: #6d5dfc;
      --vw-accent-soft: rgba(109, 93, 252, 0.16);
      --vw-ok: #10b981;
      --vw-warn: #f59e0b;
      --vw-danger: #f43f5e;
    }
    html:not(.dark) {
      --vw-surface: rgba(255, 255, 255, 0.96);
      --vw-surface-2: #f1f5f9;
      --vw-border: rgba(15, 23, 42, 0.08);
      --vw-text: #0f172a;
      --vw-muted: #64748b;
      --vw-accent: #5b4cf6;
      --vw-accent-soft: rgba(91, 76, 246, 0.12);
    }

    html.dark .bottom-nav {
      background: rgba(11, 16, 29, 0.96) !important;
      border-top: 1px solid rgba(255, 255, 255, 0.08) !important;
    }
    html:not(.dark) .bottom-nav {
      background: rgba(255, 255, 255, 0.96) !important;
      border-top: 1px solid rgba(15, 23, 42, 0.08) !important;
    }

    #v80-wallet-root {
      direction: rtl; width: 100%; max-width: 100%; min-width: 0; box-sizing: border-box;
      padding: 8px 0 calc(112px + env(safe-area-inset-bottom)); margin: 0;
      font-family: 'Heebo', -apple-system, BlinkMacSystemFont, sans-serif; position: relative;
    }
    #v80-wallet-root > * { max-width: 100%; min-width: 0; box-sizing: border-box; }
    #v80-wallet-root.drag-over::after {
      content: 'שחרר כאן תמונות או PDF להוספה לארנק';
      position: fixed; inset: 16px; z-index: 99980; border-radius: 24px;
      border: 2.5px dashed #818cf8; background: rgba(11, 16, 29, 0.92); color: #ffffff;
      display: flex; align-items: center; justify-content: center;
      font-size: 18px; font-weight: 800; text-align: center; padding: 24px; pointer-events: none;
    }

    .vw-hero {
      background: linear-gradient(160deg, #1b223d 0%, #12182b 100%);
      color: #f8fafc; border: 1px solid rgba(255, 255, 255, 0.09); border-radius: 22px;
      padding: 16px 16px 15px; margin-bottom: 12px;
      box-shadow: 0 10px 26px rgba(2, 6, 23, 0.24); display: flex; flex-direction: column; gap: 14px;
    }
    html[data-bg="classic"]:not(.dark) .vw-hero {
      background: linear-gradient(160deg, #ffffff 0%, #f8fafc 100%);
      color: #0f172a; border-color: rgba(15, 23, 42, 0.09); box-shadow: 0 8px 22px rgba(15, 23, 42, 0.07);
    }
    .vw-hero-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .vw-hero-label { font-size: 13.5px; font-weight: 700; opacity: 0.88; letter-spacing: -0.01em; }
    .vw-ico-btn {
      width: 34px; height: 34px; border-radius: 10px; border: 1px solid var(--vw-border);
      background: rgba(148, 163, 184, 0.12); color: inherit;
      display: inline-flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0;
      transition: background 0.15s ease, transform 0.12s ease;
    }
    .vw-ico-btn:active { transform: scale(0.94); }
    .vw-ico-btn.active { background: var(--vw-accent); color: #ffffff; border-color: transparent; }

    .vw-balance-block { display: flex; flex-direction: column; gap: 5px; }
    .vw-balance-num {
      font-size: 36px; font-weight: 800; line-height: 1;
      letter-spacing: -0.025em; font-variant-numeric: tabular-nums;
    }
    .vw-currency { font-size: 0.58em; font-weight: 600; opacity: 0.62; margin-inline-end: 2px; }
    .vw-balance-sub {
      font-size: 13px; font-weight: 500; opacity: 0.72;
      display: flex; align-items: center; flex-wrap: wrap; gap: 6px;
    }
    .vw-exp-whisper {
      border: 0; border-radius: 999px; padding: 2px 8px;
      background: rgba(244, 63, 94, 0.18); color: #fda4af;
      font-size: 11.5px; font-weight: 700; font-family: inherit; cursor: pointer;
    }
    html[data-bg="classic"]:not(.dark) .vw-exp-whisper { background: rgba(244, 63, 94, 0.12); color: #be123c; }

    .vw-add-btn {
      width: 100%; height: 46px; border: 0; border-radius: 14px;
      background: var(--vw-accent); color: #ffffff; font-family: inherit; font-size: 15px; font-weight: 700;
      display: inline-flex; align-items: center; justify-content: center; gap: 7px;
      cursor: pointer; box-shadow: 0 6px 18px rgba(109, 93, 252, 0.28);
      transition: transform 0.12s ease, opacity 0.15s ease;
    }
    .vw-add-btn:active { transform: scale(0.985); opacity: 0.94; }

    .vw-menu-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; }
    .vw-menu-item {
      border: 1px solid var(--vw-border); background: var(--vw-surface-2); color: var(--vw-text);
      border-radius: 12px; padding: 10px 11px; font-family: inherit; font-size: 13px; font-weight: 700;
      display: inline-flex; align-items: center; gap: 8px; cursor: pointer;
    }
    .vw-menu-item.active { border-color: var(--vw-accent); color: var(--vw-accent); }
    .vw-menu-item:active { transform: scale(0.98); }

    .vw-drawer {
      background: var(--vw-surface); color: var(--vw-text); border: 1px solid var(--vw-border);
      border-radius: 18px; padding: 13px; margin-bottom: 12px; box-shadow: 0 6px 20px rgba(2, 6, 23, 0.14);
    }

    .vw-pinned-row {
      display: flex; gap: 8px; overflow-x: auto; padding-bottom: 4px; margin-bottom: 10px;
      -webkit-overflow-scrolling: touch; scrollbar-width: none;
    }
    .vw-pinned-row::-webkit-scrollbar { display: none; }
    .vw-pin-chip {
      flex-shrink: 0; border: 1px solid var(--vw-border); background: var(--vw-surface); color: var(--vw-text);
      border-radius: 14px; padding: 9px 12px; display: inline-flex; align-items: center; gap: 9px;
      cursor: pointer; font-family: inherit; box-shadow: 0 3px 10px rgba(2, 6, 23, 0.1);
    }
    .vw-pin-chip:active { transform: scale(0.97); }
    .vw-pin-dot { width: 8px; height: 8px; border-radius: 99px; background: var(--vw-warn); flex-shrink: 0; }

    .vw-action-center {
      background: var(--vw-surface); color: var(--vw-text);
      border: 1px solid rgba(109, 93, 252, 0.34); border-radius: 16px;
      padding: 10px 12px; margin-bottom: 12px; display: flex; flex-direction: column; gap: 8px;
    }
    .vw-ac-row { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; font-size: 13px; font-weight: 700; }
    .vw-progress-bar { height: 4px; border-radius: 99px; background: var(--vw-accent-soft); overflow: hidden; }
    .vw-progress-indet {
      width: 44%; height: 100%; border-radius: 99px; background: var(--vw-accent);
      animation: vwSlideBar 1.35s ease-in-out infinite;
    }
    @keyframes vwSlideBar { 0% { transform: translateX(130%); } 100% { transform: translateX(-230%); } }
    .vw-attn-strip {
      width: 100%; border: 0; border-radius: 11px; padding: 9px 11px;
      background: rgba(245, 158, 11, 0.14); color: #f59e0b;
      font-size: 13px; font-weight: 700; font-family: inherit;
      display: flex; align-items: center; justify-content: space-between; cursor: pointer;
    }
    html:not(.dark) .vw-attn-strip { color: #b45309; }

    .vw-tabs {
      display: grid; grid-template-columns: 1fr 1fr; padding: 3px; gap: 3px;
      border-radius: 13px; background: var(--vw-surface); border: 1px solid var(--vw-border); margin-bottom: 9px;
    }
    .vw-tab {
      height: 34px; border: 0; border-radius: 10px; background: transparent; color: var(--vw-muted);
      font-family: inherit; font-size: 13.5px; font-weight: 600; cursor: pointer;
    }
    .vw-tab.active { background: var(--vw-surface-2); color: var(--vw-text); font-weight: 700; }

    .vw-search-bar {
      display: flex; align-items: center; gap: 7px; height: 44px; padding: 0 11px 0 6px;
      border-radius: 13px; background: var(--vw-surface); border: 1px solid var(--vw-border);
      color: var(--vw-text); margin-bottom: 10px;
    }
    .vw-search-bar:focus-within { border-color: var(--vw-accent); }
    .vw-search-ico { color: var(--vw-muted); display: inline-flex; flex-shrink: 0; }
    .vw-search-input {
      flex: 1; min-width: 0; border: 0; background: transparent;
      color: var(--vw-text); font-size: 16px; font-weight: 500; font-family: inherit;
    }
    .vw-search-input:focus { outline: none; }
    .vw-search-clear {
      width: 26px; height: 26px; border: 0; border-radius: 99px;
      background: var(--vw-surface-2); color: var(--vw-muted);
      display: none; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0;
    }
    .vw-sort-pill {
      height: 30px; padding: 0 9px; border-radius: 9px; border: 1px solid var(--vw-border);
      background: var(--vw-surface-2); color: var(--vw-muted); font-family: inherit;
      font-size: 12px; font-weight: 700; display: inline-flex; align-items: center; gap: 4px; cursor: pointer; flex-shrink: 0;
    }

    .vw-filter-strip {
      display: flex; gap: 6px; overflow-x: auto; padding: 0 0 10px;
      -webkit-overflow-scrolling: touch; scrollbar-width: none;
    }
    .vw-filter-strip::-webkit-scrollbar { display: none; }
    .vw-fchip {
      flex-shrink: 0; border: 1px solid var(--vw-border); background: var(--vw-surface); color: var(--vw-muted);
      border-radius: 999px; padding: 6px 12px; font-size: 12.5px; font-weight: 600;
      font-family: inherit; cursor: pointer; display: inline-flex; align-items: center; gap: 5px;
    }
    .vw-fchip.active { background: var(--vw-accent); color: #ffffff; border-color: transparent; font-weight: 700; }

    .vw-list { display: flex; flex-direction: column; gap: 10px; }
    .vw-card {
      position: relative; overflow: hidden; width: 100%; box-sizing: border-box;
      background: var(--vw-surface); color: var(--vw-text); border: 1px solid var(--vw-border);
      border-radius: 16px; padding: 0; display: flex; flex-direction: column;
      cursor: pointer; text-align: right; contain: layout style;
      transition: transform 0.12s ease, border-color 0.15s ease;
    }
    .vw-card-top {
      display: flex; align-items: center; gap: 12px; padding: 12px 14px; width: 100%; box-sizing: border-box;
    }
    .vw-card:active { transform: scale(0.985); }
    .vw-card.is-pressing { transform: scale(0.978); border-color: var(--vw-accent); }
    .vw-card.is-selected { border-color: var(--vw-accent); box-shadow: 0 0 0 2px rgba(109, 93, 252, 0.35); }
    .vw-card.is-used { opacity: 0.72; }
    .vw-card.is-attention { border-color: rgba(245, 158, 11, 0.45); }
    .vw-card.is-failed { border-color: rgba(244, 63, 94, 0.48); }

    .vw-avatar {
      position: relative; width: 44px; height: 44px; border-radius: 12px; flex-shrink: 0;
      display: flex; align-items: center; justify-content: center;
      font-size: 13.5px; font-weight: 800; letter-spacing: -0.02em; color: #ffffff;
    }
    .vw-avatar.pulse { animation: vwPulse 1.9s ease-in-out infinite; }
    @keyframes vwPulse { 0%,100% { opacity: 1; } 50% { opacity: 0.58; } }
    .vw-avatar-pin {
      position: absolute; top: -3px; left: -3px; width: 11px; height: 11px; border-radius: 99px;
      background: var(--vw-warn); border: 2px solid var(--vw-surface);
    }

    .vw-card-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
    .vw-card-title-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
    .vw-card-name { font-size: 16px; font-weight: 700; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .vw-stack-pill {
      font-size: 11px; font-weight: 700; padding: 1.5px 7px; border-radius: 999px;
      background: var(--vw-accent-soft); color: #a5b4fc; flex-shrink: 0;
    }
    html:not(.dark) .vw-stack-pill { color: #4f46e5; }
    .vw-card-desc {
      font-size: 12.5px; font-weight: 600; color: var(--vw-text); opacity: 0.78;
      line-height: 1.3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .vw-card-meta { font-size: 12.5px; font-weight: 500; color: var(--vw-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .vw-meta-warn { color: var(--vw-warn); font-weight: 700; }
    .vw-meta-danger { color: var(--vw-danger); font-weight: 700; }
    .vw-meta-calm { color: var(--vw-muted); font-weight: 600; }

    .vw-code-bar {
      display: flex; align-items: center; gap: 6px; padding: 6px 10px 7px;
      border-top: 1px solid var(--vw-border);
      background: rgba(15, 23, 42, 0.028);
    }
    html.dark .vw-code-bar { background: rgba(255, 255, 255, 0.032); }
    .vw-code-copy {
      flex: 1; min-width: 0; display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 4px 8px; border-radius: 9px; border: 1px solid transparent;
      background: transparent; color: var(--vw-text); font-family: inherit; cursor: pointer;
      transition: background 0.14s ease, transform 0.1s ease;
    }
    .vw-code-copy:active { transform: scale(0.985); background: var(--vw-accent-soft); }
    .vw-code-left { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
    .vw-code-ico { color: var(--vw-accent); display: inline-flex; flex-shrink: 0; opacity: 0.9; }
    html.dark .vw-code-ico { color: #a5b4fc; }
    .vw-code-mono {
      font-family: ui-monospace, 'SF Mono', 'JetBrains Mono', Menlo, monospace;
      font-size: 13.5px; font-weight: 700; letter-spacing: 0.035em;
      direction: ltr; unicode-bidi: isolate;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .vw-code-act {
      font-size: 11.5px; font-weight: 700; padding: 2.5px 9px; border-radius: 999px;
      background: var(--vw-accent-soft); color: var(--vw-accent);
      flex-shrink: 0; white-space: nowrap; transition: background 0.15s ease, color 0.15s ease;
    }
    html.dark .vw-code-act { color: #c7d2fe; }
    .vw-code-copy.is-copied .vw-code-act { background: rgba(16, 185, 129, 0.18); color: var(--vw-ok); }
    .vw-cvv-copy {
      display: inline-flex; align-items: center; gap: 4px; padding: 5px 9px; border-radius: 9px;
      border: 1px solid var(--vw-border); background: var(--vw-surface-2); color: var(--vw-text);
      font-size: 11.5px; font-weight: 700; font-family: inherit; cursor: pointer; flex-shrink: 0; white-space: nowrap;
      transition: background 0.14s ease, border-color 0.14s ease, transform 0.1s ease;
    }
    .vw-cvv-copy:active { transform: scale(0.96); }
    .vw-cvv-copy.is-copied { border-color: rgba(16, 185, 129, 0.45); color: var(--vw-ok); }
    .vw-cvv-val { font-family: ui-monospace, 'SF Mono', monospace; direction: ltr; unicode-bidi: isolate; }

    .vw-card-right { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; flex-shrink: 0; }
    .vw-card-amount { font-size: 19px; font-weight: 800; line-height: 1.1; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .vw-card-subval { font-size: 11.5px; font-weight: 600; color: var(--vw-muted); }
    .vw-fuel-bar { position: absolute; bottom: 0; left: 0; right: 0; height: 3px; background: rgba(148, 163, 184, 0.16); }
    .vw-fuel-fill { height: 100%; border-radius: 99px; }

    .vw-card-inline-act {
      height: 30px; padding: 0 10px; border-radius: 9px; border: 1px solid var(--vw-border);
      background: var(--vw-surface-2); color: var(--vw-text); font-size: 12px; font-weight: 700;
      font-family: inherit; cursor: pointer; flex-shrink: 0;
    }
    .vw-card-inline-act.warn { background: rgba(245, 158, 11, 0.16); color: #f59e0b; border-color: rgba(245, 158, 11, 0.35); }
    .vw-card-inline-act.err { background: rgba(244, 63, 94, 0.15); color: #f43f5e; border-color: rgba(244, 63, 94, 0.35); }

    .vw-so-strip { display: flex; gap: 8px; overflow-x: auto; padding: 4px 0; }
    .vw-so-thumb { width: 64px; height: 84px; border-radius: 10px; object-fit: cover; border: 1px solid var(--vw-border); flex-shrink: 0; }
    .vw-so-thumb-pdf {
      width: 64px; height: 84px; border-radius: 10px; background: var(--vw-surface-2);
      display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 800; color: var(--vw-muted); flex-shrink: 0;
    }
    .vw-choice-btn {
      width: 100%; text-align: right; padding: 13px 14px; border-radius: 15px;
      border: 1px solid var(--vw-border); background: var(--vw-surface-2); color: var(--vw-text);
      display: flex; align-items: center; gap: 12px; cursor: pointer; font-family: inherit;
    }
    .vw-choice-btn.primary { background: var(--vw-accent-soft); border-color: rgba(109, 93, 252, 0.45); }
    .vw-choice-ico {
      width: 40px; height: 40px; border-radius: 11px; flex-shrink: 0;
      background: rgba(148, 163, 184, 0.14); color: var(--vw-text); display: flex; align-items: center; justify-content: center;
    }
    .vw-choice-btn.primary .vw-choice-ico { background: var(--vw-accent); color: #ffffff; }
    .vw-choice-txt { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .vw-choice-txt strong { font-size: 14.5px; font-weight: 700; }
    .vw-choice-txt span { font-size: 12px; color: var(--vw-muted); line-height: 1.35; }

    .v81-cat-bar { height: 8px; border-radius: 99px; overflow: hidden; display: flex; gap: 2px; margin: 10px 0; background: rgba(148, 163, 184, 0.16); }
    .v81-insight-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-top: 10px; }
    .v81-stat-tile { background: var(--vw-surface-2); border-radius: 13px; padding: 9px 8px; text-align: center; }
    .v81-stat-val { font-size: 16px; font-weight: 800; font-variant-numeric: tabular-nums; }
    .v81-stat-lbl { font-size: 11px; color: var(--vw-muted); margin-top: 2px; }
    .v80-meter { height: 6px; border-radius: 99px; background: rgba(148,163,184,0.2); overflow: hidden; display: flex; margin: 7px 0; }
    .v80-meter-disp { background: #3b82f6; height: 100%; }
    .v80-meter-orig { background: #f59e0b; height: 100%; }

    .vw-archive-bar {
      background: var(--vw-surface); color: var(--vw-text); border: 1px solid var(--vw-border);
      border-radius: 15px; padding: 12px 14px; margin-bottom: 10px; display: flex; align-items: center; justify-content: space-between; gap: 10px;
    }
    .vw-empty {
      background: var(--vw-surface); color: var(--vw-muted); border: 1px solid var(--vw-border);
      border-radius: 18px; padding: 32px 20px; text-align: center;
    }
    .v81-bulk-bar {
      position: fixed; bottom: calc(74px + env(safe-area-inset-bottom));
      left: 12px; right: 12px; max-width: 656px; margin: 0 auto; z-index: 99985;
      background: rgba(15, 23, 42, 0.97); color: #ffffff; border-radius: 16px; padding: 10px 12px;
      border: 1px solid rgba(109, 93, 252, 0.45); box-shadow: 0 12px 32px rgba(0, 0, 0, 0.42);
      display: flex; align-items: center; justify-content: space-between; gap: 8px; direction: rtl;
    }

    .v79-hub-bar { margin-top: 8px; display: flex; flex-direction: column; gap: 5px; width: 100%; direction: rtl; }
    .vw-hub-add-btn {
      width: 100%; height: 42px; border: 0; border-radius: 13px; background: var(--vw-accent); color: #ffffff;
      font-family: inherit; font-size: 13.5px; font-weight: 800; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      cursor: pointer; box-shadow: 0 5px 14px rgba(109, 93, 252, 0.25);
    }
    .vw-hub-add-btn:active { transform: scale(0.97); }
    .v812-hub-pin-inline {
      width: 100%; padding: 2px; border: 0; background: transparent; color: #f59e0b;
      font-size: 11.5px; font-weight: 700; font-family: inherit; cursor: pointer; text-align: right;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    html:not(.dark) .v812-hub-pin-inline { color: #b45309; }
    .v812-hub-corner-badge {
      position: absolute; top: 10px; left: 10px; z-index: 2; padding: 2px 7px; border-radius: 999px;
      font-size: 10.5px; font-weight: 800; line-height: 1.3; pointer-events: none; max-width: 52%;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      background: rgba(109, 93, 252, 0.16); color: #4338ca;
    }
    .v812-hub-corner-badge.offset-mic { left: 46px; max-width: calc(100% - 104px); }
    html.dark .v812-hub-corner-badge { background: rgba(129, 140, 248, 0.26); color: #e0e7ff; }
    .v812-hub-corner-badge.warn { background: rgba(244, 63, 94, 0.16); color: #be123c; }
    html.dark .v812-hub-corner-badge.warn { background: rgba(244, 63, 94, 0.28); color: #fecdd3; }
  `;
  document.head.appendChild(style);
}
