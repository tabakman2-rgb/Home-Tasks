// Pulse Duo v8.8.0 — Full-Screen Interactive Trip Itinerary (Auto-Drive Bidirectional Merge, Direct ⚙️/📊 Actions, Smart Auto-Search 1250ms + Backspace/Selection Guard + Live Drag Route Refresh)
// Self-contained lazy CSS (0% 404 risk in Turbo-Boot), 60fps GPU drag, zero iOS black-flash.

const getStore = () => window.__PULSE_ITINERARY_STORE__;

const SHEET_META_KEY = 'ra_v88_sheet_sync_meta_v1';
function loadSheetMeta(tripId) {
  try { return (JSON.parse(localStorage.getItem(SHEET_META_KEY) || '{}') || {})[tripId] || {}; } catch { return {}; }
}
function saveSheetMeta(tripId, prevSyncedIds, lastSyncTs) {
  try {
    const all = JSON.parse(localStorage.getItem(SHEET_META_KEY) || '{}') || {};
    all[tripId] = { prevSyncedIds, lastSyncTs };
    localStorage.setItem(SHEET_META_KEY, JSON.stringify(all));
  } catch {}
}

const IT_VER = '8.8.0';
const START_MIN = 300;   // 05:00 (supports early flights; auto-scroll opens at 08:30 or first stop)
const END_MIN = 1440;    // 24:00
const TOTAL_MIN = END_MIN - START_MIN; // 1140
const DAY_PX_PER_MIN = 2;     // 120px / hr (exact integer px/min — zero rounding drift, zero overlap)
const WEEK_PX_PER_MIN = 0.9;  // 54px / hr
const SNAP_MIN = 15;
const HOLD_MS = 280;
const MOVE_CANCEL_PX = 8;

const COLOR_META = {
  indigo:  { bg: '#eef2ff', darkBg: 'rgba(99, 102, 241, 0.22)',  border: 'rgba(99, 102, 241, 0.26)',  darkBorder: 'rgba(129, 140, 248, 0.34)', bar: '#4f46e5', text: '#1e1b4b', darkText: '#e0e7ff', label: 'כחול' },
  teal:    { bg: '#f0fdfa', darkBg: 'rgba(20, 184, 166, 0.22)',  border: 'rgba(13, 148, 136, 0.26)',  darkBorder: 'rgba(45, 212, 191, 0.34)',  bar: '#0d9488', text: '#134e4a', darkText: '#ccfbf1', label: 'טורקיז' },
  amber:   { bg: '#fffbeb', darkBg: 'rgba(245, 158, 11, 0.20)',  border: 'rgba(217, 119, 6, 0.28)',   darkBorder: 'rgba(251, 191, 36, 0.34)',  bar: '#d97706', text: '#78350f', darkText: '#fef3c7', label: 'כתום' },
  emerald: { bg: '#ecfdf5', darkBg: 'rgba(16, 185, 129, 0.22)',  border: 'rgba(5, 150, 105, 0.26)',   darkBorder: 'rgba(52, 211, 153, 0.34)',  bar: '#059669', text: '#064e3b', darkText: '#d1fae5', label: 'ירוק' },
  rose:    { bg: '#fff1f2', darkBg: 'rgba(244, 63, 94, 0.20)',   border: 'rgba(225, 29, 72, 0.24)',   darkBorder: 'rgba(251, 113, 133, 0.34)', bar: '#e11d48', text: '#881337', darkText: '#ffe4e6', label: 'ורוד' },
  slate:   { bg: '#f1f5f9', darkBg: 'rgba(148, 163, 184, 0.20)', border: 'rgba(100, 116, 139, 0.26)', darkBorder: 'rgba(148, 163, 184, 0.32)', bar: '#64748b', text: '#0f172a', darkText: '#f1f5f9', label: 'אפור' }
};

const ITINERARY_CSS = `
body.pd-it-open {
  overflow: hidden !important;
  overscroll-behavior: none !important;
}
body.pd-it-open .bottom-nav,
body.pd-it-open #header-root,
body.pd-it-open .sm-bottom-bar {
  pointer-events: none !important;
}
body.pd-it-open *, body.pd-it-dragging * {
  scroll-behavior: auto;
}
html.amb-anim body.pd-it-open::before,
html.amb-anim body.pd-it-open::after {
  animation-play-state: paused !important;
}

#pd-it-overlay {
  --it-bg: #f4f6fb;
  --it-surface: #ffffff;
  --it-surface-2: #eef2f9;
  --it-border: rgba(15, 23, 42, 0.1);
  --it-grid: rgba(15, 23, 42, 0.08);
  --it-grid-half: rgba(15, 23, 42, 0.04);
  --it-text: #0f172a;
  --it-muted: #64748b;
  --it-accent: #4f46e5;
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100dvh;
  z-index: 900;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  direction: rtl;
  background: var(--it-bg);
  color: var(--it-text);
  font-family: 'Heebo', -apple-system, BlinkMacSystemFont, sans-serif;
  -webkit-text-size-adjust: 100%;
}
html.dark #pd-it-overlay {
  --it-bg: #0b1220;
  --it-surface: #131d31;
  --it-surface-2: #1b2842;
  --it-border: rgba(148, 163, 184, 0.18);
  --it-grid: rgba(148, 163, 184, 0.13);
  --it-grid-half: rgba(148, 163, 184, 0.06);
  --it-text: #f8fafc;
  --it-muted: #94a3b8;
  --it-accent: #818cf8;
}
#pd-it-overlay *, #pd-it-overlay *::before, #pd-it-overlay *::after {
  box-sizing: border-box;
}

/* Compact 375px-Safe Header */
.it-hdr {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: max(10px, env(safe-area-inset-top)) 10px 9px;
  background: var(--it-surface);
  border-bottom: 1px solid var(--it-border);
}
.it-hdr-start {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex: 1;
}
.it-back-btn {
  border: 1px solid var(--it-border);
  background: var(--it-surface-2);
  color: var(--it-text);
  border-radius: 10px;
  height: 34px;
  padding: 0 9px;
  font-size: 12.5px;
  font-weight: 800;
  font-family: inherit;
  cursor: pointer;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.it-title {
  font-size: 14.5px;
  font-weight: 900;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.it-seg {
  display: inline-flex;
  background: var(--it-surface-2);
  border: 1px solid var(--it-border);
  border-radius: 10px;
  padding: 2px;
  flex-shrink: 0;
}
.it-seg button {
  border: 0;
  background: transparent;
  color: var(--it-muted);
  border-radius: 8px;
  padding: 5px 9px;
  font-size: 12px;
  font-weight: 800;
  font-family: inherit;
  cursor: pointer;
  white-space: nowrap;
}
.it-seg button.active {
  background: var(--it-surface);
  color: var(--it-accent);
  box-shadow: 0 1px 4px rgba(15, 23, 42, 0.1);
}
.it-hdr-end {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}
@media (max-width: 460px) {
  .it-hdr {
    flex-wrap: wrap;
    row-gap: 6px;
    padding: max(10px, env(safe-area-inset-top)) 10px 8px;
  }
  .it-hdr-start {
    flex: 1 1 55%;
    min-width: 0;
  }
  .it-hdr-end {
    width: 100%;
    justify-content: flex-end;
    gap: 6px;
    padding-top: 2px;
    border-top: 1px solid var(--it-border);
  }
  .it-ico-btn {
    width: 36px;
    height: 36px;
  }
}
.it-ico-btn {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  border: 1px solid var(--it-border);
  background: var(--it-surface-2);
  color: var(--it-text);
  font-size: 14.5px;
  font-weight: 900;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.it-ico-btn.primary {
  background: var(--it-accent);
  border-color: var(--it-accent);
  color: #ffffff;
  font-size: 19px;
}
.it-ico-btn.undo {
  position: relative;
  background: rgba(245, 158, 11, 0.14);
  border-color: rgba(217, 119, 6, 0.36);
  color: #b45309;
  font-size: 15px;
}
html.dark .it-ico-btn.undo {
  background: rgba(245, 158, 11, 0.22);
  border-color: rgba(251, 191, 36, 0.38);
  color: #fde68a;
}
.it-ico-btn.drive-linked {
  position: relative;
  background: rgba(16, 185, 129, 0.14);
  border-color: rgba(5, 150, 105, 0.36);
  color: #047857;
}
html.dark .it-ico-btn.drive-linked {
  background: rgba(16, 185, 129, 0.22);
  border-color: rgba(52, 211, 153, 0.40);
  color: #6ee7b7;
}
.it-drive-dot {
  position: absolute;
  top: 3px;
  inset-inline-end: 3px;
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: #10b981;
  pointer-events: none;
}
.it-drive-dot.is-syncing {
  background: #f59e0b;
  animation: itDrivePulse 0.9s ease-in-out infinite;
}
@keyframes itDrivePulse {
  0%, 100% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.45); opacity: 0.45; }
}
.it-undo-badge {
  position: absolute;
  top: -4px;
  inset-inline-start: -4px;
  min-width: 15px;
  height: 15px;
  padding: 0 3px;
  border-radius: 999px;
  background: #d97706;
  color: #ffffff;
  font-size: 9.5px;
  font-weight: 900;
  line-height: 15px;
  text-align: center;
  pointer-events: none;
}

/* Day Strip */
.it-day-strip {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 7px 6px;
  background: var(--it-surface);
  border-bottom: 1px solid var(--it-border);
  overflow-x: auto;
  scroll-snap-type: x proximity;
  scroll-padding-inline: 6px;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none;
}
.it-day-strip::-webkit-scrollbar { display: none; }
.it-day-pill {
  flex-shrink: 0;
  scroll-snap-align: start;
  border: 1px solid var(--it-border);
  background: var(--it-surface-2);
  color: var(--it-text);
  border-radius: 11px;
  padding: 5px 7px;
  font-size: 11px;
  font-weight: 800;
  font-family: inherit;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  white-space: nowrap;
}
.it-day-pill.active {
  background: var(--it-accent);
  border-color: var(--it-accent);
  color: #ffffff;
  box-shadow: 0 2px 6px rgba(79, 70, 229, 0.26);
}
.it-day-pill.is-today:not(.active) {
  border-color: var(--it-accent);
  color: var(--it-accent);
}
.it-day-cnt {
  font-size: 9.5px;
  font-weight: 900;
  min-width: 15px;
  height: 15px;
  padding: 0 3px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.1);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.it-day-pill.active .it-day-cnt {
  background: rgba(255, 255, 255, 0.25);
  color: #ffffff;
}

/* Week Nav Bar (only if > 7 days in multi-day mode) */
.it-week-bar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 7px 12px;
  background: var(--it-surface);
  border-bottom: 1px solid var(--it-border);
  font-size: 12.5px;
  font-weight: 800;
}

/* Main Scroll Body */
.it-scroll {
  flex: 1 1 0%;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  padding-bottom: max(28px, env(safe-area-inset-bottom));
  position: relative;
}

/* Hint strip */
.it-hint-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 12px;
  font-size: 11.5px;
  font-weight: 700;
  color: var(--it-muted);
  background: var(--it-bg);
}

/* Daily Timeline Grid */
.it-day-wrap {
  display: flex;
  position: relative;
  width: 100%;
  padding: 10px 8px 14px 10px;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}
.it-axis {
  width: 44px;
  flex-shrink: 0;
  position: relative;
  height: ${Math.round(TOTAL_MIN * DAY_PX_PER_MIN)}px;
}
.it-axis-lbl {
  position: absolute;
  inset-inline-start: 0;
  width: 38px;
  text-align: center;
  transform: translateY(-50%);
  font-size: 11px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  color: var(--it-muted);
  pointer-events: none;
}
.it-canvas {
  flex: 1;
  min-width: 0;
  position: relative;
  height: ${Math.round(TOTAL_MIN * DAY_PX_PER_MIN)}px;
  background: var(--it-surface);
  border: 1px solid var(--it-border);
  border-radius: 16px;
  overflow: hidden;
  touch-action: pan-y;
}
.it-canvas.is-gesture,
.it-canvas.is-gesture .it-resize-handle {
  touch-action: none !important;
}
.it-hour-line {
  position: absolute;
  left: 0;
  right: 0;
  height: 1px;
  background: var(--it-grid);
  pointer-events: none;
}
.it-half-line {
  position: absolute;
  left: 0;
  right: 0;
  height: 1px;
  border-top: 1px dashed var(--it-grid-half);
  pointer-events: none;
}
.it-now-line {
  position: absolute;
  left: 0;
  right: 0;
  height: 2px;
  background: #ef4444;
  z-index: 12;
  pointer-events: none;
}
.it-now-line::before {
  content: '';
  position: absolute;
  inset-inline-start: -4px;
  top: -4px;
  width: 10px;
  height: 10px;
  border-radius: 999px;
  background: #ef4444;
}

/* Event Block */
.it-block {
  position: absolute;
  border-radius: 11px;
  border: 1px solid var(--blk-border, rgba(15, 23, 42, 0.1));
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05);
  padding: 5px 11px 11px 7px;
  overflow: hidden;
  cursor: pointer;
  z-index: 5;
  display: flex;
  flex-direction: column;
  gap: 2px;
  will-change: transform;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}
.it-block::before {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  inset-inline-start: 0;
  width: 4px;
  background: var(--blk-bar, #6366f1);
}
.it-block.is-inline {
  flex-direction: row;
  align-items: center;
  justify-content: flex-start;
  gap: 6px;
  padding: 0 10px 0 5px;
  border-radius: 9px;
}
.it-block.is-compact {
  padding: 4px 11px 8px 7px;
  gap: 2px;
}
.it-block.has-tight-note {
  padding: 5px 11px 10px 7px;
  gap: 1px;
}
.it-block.is-done {
  opacity: 0.54;
}
.it-block.is-done .it-blk-title {
  text-decoration: line-through;
}
.it-block.is-dragging {
  z-index: 30;
  box-shadow: 0 14px 30px rgba(15, 23, 42, 0.24);
  opacity: 0.96;
}
.it-blk-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
}
.it-blk-time {
  font-size: 11px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.01em;
  opacity: 0.78;
  white-space: nowrap;
  flex-shrink: 0;
  direction: ltr;
  unicode-bidi: isolate;
}
.it-block.is-inline .it-blk-time {
  font-size: 10.5px;
  background: rgba(255, 255, 255, 0.62);
  padding: 1px 5px;
  border-radius: 6px;
  opacity: 0.9;
}
html.dark .it-block.is-inline .it-blk-time {
  background: rgba(15, 23, 42, 0.38);
}
.it-blk-nav {
  border: 1px solid rgba(15, 23, 42, 0.08);
  background: rgba(255, 255, 255, 0.8);
  color: inherit;
  border-radius: 8px;
  width: 24px;
  height: 22px;
  padding: 0;
  font-size: 11px;
  cursor: pointer;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.it-block.is-inline .it-blk-nav {
  width: 22px;
  height: 20px;
  font-size: 10.5px;
  border-radius: 6px;
}
.it-block.is-compact .it-blk-nav {
  width: 23px;
  height: 20px;
  font-size: 10.5px;
}
html.dark .it-blk-nav {
  background: rgba(15, 23, 42, 0.48);
  border-color: rgba(255, 255, 255, 0.12);
}
.it-blk-title {
  font-size: 13.5px;
  font-weight: 900;
  line-height: 1.24;
  overflow: hidden;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  word-break: break-word;
}
.it-block.is-inline .it-blk-title {
  font-size: 12.5px;
  line-height: 1.2;
  display: block;
  white-space: nowrap;
  flex: 1;
  min-width: 0;
}
.it-block.is-compact .it-blk-title,
.it-block.has-tight-note .it-blk-title {
  font-size: 13px;
  -webkit-line-clamp: 1;
}
.it-blk-note {
  font-size: 11.5px;
  line-height: 1.32;
  opacity: 0.78;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-top: 1px;
}
.it-block.has-med-note .it-blk-note {
  white-space: normal;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.it-block.has-tall-note .it-blk-note {
  white-space: normal;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
}
.it-resize-handle {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  height: 16px;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding-bottom: 3px;
  cursor: ns-resize;
  touch-action: pan-y;
  z-index: 8;
}
.it-block.is-compact .it-resize-handle {
  height: 12px;
  padding-bottom: 2px;
}
.it-block.is-inline .it-resize-handle {
  height: 6px;
  padding-bottom: 1px;
}
.it-resize-handle::after {
  content: '';
  width: 26px;
  height: 3px;
  border-radius: 999px;
  background: currentColor;
  opacity: 0.24;
}
.it-block.is-inline .it-resize-handle::after {
  opacity: 0;
}

/* Ghost Draw Block & Live Floating Pill */
.it-ghost {
  position: absolute;
  left: 4px;
  right: 4px;
  border-radius: 12px;
  border: 2px dashed var(--it-accent);
  background: rgba(79, 70, 229, 0.16);
  z-index: 25;
  pointer-events: none;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12.5px;
  font-weight: 900;
  color: var(--it-accent);
}
.it-drag-pill {
  position: fixed;
  left: 50%;
  transform: translateX(-50%);
  z-index: 980;
  background: #0f172a;
  color: #ffffff;
  padding: 7px 14px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 900;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.32);
  pointer-events: none;
  white-space: nowrap;
}
html.dark .it-drag-pill {
  background: #f8fafc;
  color: #0f172a;
}

/* Multi-Day / Week Overview (Sticky header INSIDE scroll container = 0px misalignment) */
.it-multi-head {
  position: sticky;
  top: 0;
  z-index: 20;
  display: grid;
  background: var(--it-surface);
  border-bottom: 1px solid var(--it-border);
  padding: 6px;
  gap: 3px;
}
.it-multi-day-hd {
  border: 0;
  background: transparent;
  color: var(--it-text);
  border-radius: 9px;
  padding: 5px 2px;
  font-size: 11px;
  font-weight: 900;
  font-family: inherit;
  cursor: pointer;
  text-align: center;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.it-multi-day-hd.is-today {
  background: rgba(79, 70, 229, 0.14);
  color: var(--it-accent);
}
.it-multi-grid {
  display: grid;
  padding: 6px 6px 14px 6px;
  gap: 3px;
  user-select: none;
  -webkit-user-select: none;
}
.it-multi-axis {
  position: relative;
  height: ${Math.round(TOTAL_MIN * WEEK_PX_PER_MIN)}px;
}
.it-multi-axis-lbl {
  position: absolute;
  inset-inline-start: 0;
  width: 100%;
  text-align: center;
  transform: translateY(-50%);
  font-size: 9.5px;
  font-weight: 800;
  color: var(--it-muted);
}
.it-multi-col {
  position: relative;
  height: ${Math.round(TOTAL_MIN * WEEK_PX_PER_MIN)}px;
  background: var(--it-surface);
  border: 1px solid var(--it-border);
  border-radius: 10px;
  overflow: hidden;
  min-width: 0;
  cursor: pointer;
}
.it-multi-blk {
  position: absolute;
  border-radius: 6px;
  padding: 2px 4px;
  overflow: hidden;
  font-size: 10px;
  font-weight: 800;
  line-height: 1.15;
  border: 1px solid var(--blk-border, transparent);
  border-inline-start: 3px solid var(--blk-bar, #6366f1);
}
.it-multi-blk.is-thin {
  padding: 1px 3px;
  font-size: 9px;
  line-height: 1.1;
  white-space: nowrap;
  text-overflow: ellipsis;
}

/* Unscheduled (Backlog / בלת״ם) */
.it-backlog-wrap {
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.it-backlog-card {
  background: var(--it-surface);
  border: 1px solid var(--it-border);
  border-radius: 14px;
  padding: 11px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

/* Top-Anchored Zero-Jump Modal (Opaque dark scrim for iOS WebKit stability) */
.it-modal-bd {
  position: fixed;
  inset: 0;
  z-index: 950;
  background: rgba(8, 12, 24, 0.62);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: max(12px, env(safe-area-inset-top)) 10px 12px;
  direction: rtl;
}
.it-modal-card {
  width: 100%;
  max-width: 440px;
  max-height: calc(var(--it-vv-h, 100dvh) - max(18px, env(safe-area-inset-top)) - 16px);
  background: var(--it-surface, #ffffff);
  color: var(--it-text, #0f172a);
  border-radius: 20px;
  border: 1px solid var(--it-border, rgba(15, 23, 42, 0.12));
  box-shadow: 0 18px 44px rgba(15, 23, 42, 0.3);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
html.dark .it-modal-card {
  background: #131d31;
  color: #f8fafc;
}
.it-modal-hdr {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px 10px;
  border-bottom: 1px solid var(--it-border, rgba(15, 23, 42, 0.1));
}
.it-modal-hdr h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 900;
}
.it-modal-body {
  flex: 1 1 0%;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.it-modal-foot {
  position: sticky;
  bottom: 0;
  z-index: 3;
  flex-shrink: 0;
  padding: 10px 14px max(10px, env(safe-area-inset-bottom));
  border-top: 1px solid var(--it-border, rgba(15, 23, 42, 0.1));
  display: flex;
  gap: 8px;
  background: var(--it-surface, #ffffff);
}
html.dark .it-modal-foot { background: #131d31; }
.it-modal-bd.is-kbd-compact {
  padding-top: max(6px, env(safe-area-inset-top)) !important;
  padding-bottom: 6px !important;
}
.it-modal-bd.is-kbd-compact .it-modal-card {
  max-height: var(--v82-kbd-maxh, calc(var(--it-vv-h, 100dvh) - 16px)) !important;
}
.it-modal-bd.is-kbd-compact .it-modal-foot {
  padding-bottom: 8px !important;
}
.it-nav-pair {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
  gap: 7px;
}
.it-nav-pair > button {
  min-height: 44px;
  font-size: 13px;
}
.it-nav-waze-btn {
  background: linear-gradient(135deg, #0ea5e9, #0284c7) !important;
  color: #ffffff !important;
  border: 0 !important;
}
.it-spent-pill {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 11px;
  border-radius: 12px;
  background: rgba(16, 185, 129, 0.13);
  border: 1px solid rgba(5, 150, 105, 0.32);
  color: #047857;
  font-size: 12.5px;
  font-weight: 800;
}
html.dark .it-spent-pill {
  background: rgba(16, 185, 129, 0.2);
  border-color: rgba(52, 211, 153, 0.38);
  color: #6ee7b7;
}
.it-backlog-nav-btn { min-width: 44px !important; min-height: 44px !important; padding: 0 10px !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; }
.it-transit-chip { position: absolute; inset-inline-start: 10px; z-index: 10; display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; font-size: 10.5px; font-weight: 900; background: rgba(255, 255, 255, 0.92); border: 1px solid rgba(79, 70, 229, 0.28); color: #3730a3; box-shadow: 0 2px 6px rgba(15, 23, 42, 0.1); cursor: pointer; white-space: nowrap; }
html.dark .it-transit-chip { background: rgba(15, 23, 42, 0.92); color: #c7d2fe; border-color: rgba(129, 140, 248, 0.36); }
.it-transit-chip.is-tight { background: rgba(254, 243, 199, 0.96); border-color: rgba(217, 119, 6, 0.55); color: #b45309; }
.it-weather-tag { font-size: 10px; font-weight: 800; opacity: 0.85; }
.it-rain-badge { display: inline-flex; align-items: center; padding: 1px 5px; border-radius: 6px; background: rgba(14, 165, 233, 0.18); color: #0369a1; font-size: 10px; font-weight: 900; margin-inline-start: 4px; }
html.dark .it-rain-badge { color: #7dd3fc; background: rgba(56, 189, 248, 0.25); }
.it-search-results { display: flex; flex-direction: column; gap: 5px; margin-top: 5px; }
.it-search-hit { width: 100%; text-align: right; padding: 8px 10px; border-radius: 11px; border: 1px solid var(--it-border); background: var(--it-surface-2); color: inherit; font-family: inherit; cursor: pointer; display: flex; flex-direction: column; gap: 1px; }
.it-search-hit strong { font-size: 13px; }
.it-search-hit span { font-size: 11px; color: var(--it-muted); }
.it-toolbar-mini { display: flex; align-items: center; gap: 5px; padding: 5px 10px; background: var(--it-bg); border-bottom: 1px solid var(--it-border); overflow-x: auto; scrollbar-width: none; }
.it-toolbar-mini::-webkit-scrollbar { display: none; }
.it-toolbar-pill { flex-shrink: 0; border: 1px solid var(--it-border); background: var(--it-surface); color: var(--it-text); border-radius: 999px; padding: 5px 10px; min-height: 32px; font-size: 11.5px; font-weight: 800; font-family: inherit; cursor: pointer; white-space: nowrap; }
.it-toolbar-pill.is-active { background: var(--it-accent); border-color: var(--it-accent); color: #fff; }

.it-lbl {
  display: block;
  font-size: 11.5px;
  font-weight: 800;
  color: var(--it-muted, #64748b);
  margin-bottom: 4px;
}
.it-inp, .it-sel, .it-ta {
  width: 100%;
  min-width: 0;
  max-width: 100%;
  border: 1.5px solid var(--it-border, rgba(15, 23, 42, 0.14));
  background: var(--it-surface-2, #f1f5f9);
  color: inherit;
  border-radius: 12px;
  padding: 9px 11px;
  font-size: 16px;
  font-weight: 600;
  font-family: inherit;
  box-sizing: border-box;
  -webkit-appearance: none;
  appearance: none;
}
.it-inp:focus, .it-sel:focus, .it-ta:focus {
  outline: none;
  border-color: #4f46e5;
}
.it-row-2 {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 8px;
}
.it-title-row {
  display: flex;
  gap: 6px;
  align-items: center;
}
.it-paste-btn {
  flex-shrink: 0;
  height: 42px;
  padding: 0 10px;
  border-radius: 12px;
  border: 1.5px solid rgba(79, 70, 229, 0.35);
  background: rgba(79, 70, 229, 0.1);
  color: #4338ca;
  font-size: 12px;
  font-weight: 900;
  font-family: inherit;
  cursor: pointer;
  white-space: nowrap;
}
html.dark .it-paste-btn { color: #c7d2fe; background: rgba(99, 102, 241, 0.22); }
.it-chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.it-chip {
  border: 1px solid var(--it-border, rgba(15, 23, 42, 0.14));
  background: var(--it-surface-2, #f1f5f9);
  color: inherit;
  border-radius: 10px;
  padding: 6px 10px;
  font-size: 12.5px;
  font-weight: 800;
  font-family: inherit;
  cursor: pointer;
  white-space: nowrap;
}
.it-chip.active {
  background: #4f46e5;
  border-color: #4f46e5;
  color: #ffffff;
}
.it-color-row {
  display: flex;
  gap: 8px;
  align-items: center;
}
.it-color-dot {
  width: 28px;
  height: 28px;
  border-radius: 999px;
  border: 2.5px solid transparent;
  cursor: pointer;
  flex-shrink: 0;
}
.it-color-dot.active {
  border-color: var(--it-text, #0f172a);
  transform: scale(1.1);
}
.it-btn {
  border: 0;
  border-radius: 12px;
  padding: 11px 14px;
  font-size: 14px;
  font-weight: 900;
  font-family: inherit;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  white-space: nowrap;
}
.it-btn.primary { background: #4f46e5; color: #ffffff; flex: 1; }
.it-btn.ok { background: #059669; color: #ffffff; flex: 1; }
.it-btn.ghost { background: var(--it-surface-2, #eef2f9); color: inherit; border: 1px solid var(--it-border); }
.it-btn.danger { background: rgba(225, 29, 72, 0.12); color: #e11d48; border: 1px solid rgba(225, 29, 72, 0.25); }
.it-btn.sm { padding: 8px 10px; font-size: 12.5px; border-radius: 10px; }
`;

const MAX_UNDO_STEPS = 25;

const SESSION_PLACE_CACHE = new Map();
const GENERIC_HINT_CLIENT_RE = /^(?:ה?(?:מרכז|צפון|דרום|שפלה|שרון|גליל|גולן|נגב|ארץ)|בארץ|ישראל|טיול(?:\s+יום)?|יום\s*כיף|סופ["״׳]?ש|שבת|יקבים|בדיקה|בדיקת\s*מפות|ניסיון|חופשה|דייט|יום\s*הולדת|מסלול|test|trip|day\s*trip)$/i;
const EXPLICIT_CITY_CLIENT_RE = /(?:תל[\s-]?אביב|יפו|חיפה|ירושלים|קרי?ית\s*(?:ים|מוצקין|ביאליק|אתא|טבעון|שמונה|גת|אונו)|זכרון\s*יעקב|זכרון|כרמיאל|נהריה|עכו|נתניה|הרצליה|רעננה|כפר\s*סבא|רמת\s*גן|גבעתיים|חולון|בת\s*ים|ראשון\s*לציון|רחובות|פתח\s*תקווה|אשדוד|אשקלון|באר\s*שבע|אילת|טבריה|צפת|נצרת|קיסריה|מודיעין|חדרה|עפולה|יקנעם|ראש\s*פינה|מטולה|לרנקה|פאפוס|לימסול|ניקוסיה|ניו\s*יורק|מנהטן|סורנטו|נאפולי|larnaca|paphos|limassol|nicosia|new\s*york|manhattan|sorrento|naples|tel\s*aviv|haifa|jerusalem)/i;

const ui = {
  open: false,
  trip: null,
  view: 'day', // 'day' | 'multi'
  selectedDay: '', // 'YYYY-MM-DD' | 'backlog'
  weekOffset: 0,
  unsub: null,
  unsubMutation: null,
  vvHandler: null,
  keyHandler: null,
  nowTimer: null,
  prevScrollY: 0,
  isGestureActive: false,
  pendingRender: false,
  undoTripId: '', undoStack: [], undoSeq: 0,
  legFilter: 'all', weatherData: null, weatherTripId: '', dayRoutesCache: {}, backlogEtaMap: {},
  sheetsSyncTimer: null, autoPushTimer: null, routesRefreshTimer: null,
  lastSheetHash: '', appSyncRev: 0, prevSyncedIds: [], lastSyncTs: 0,
  applyingRemoteSheetSync: false, syncInFlight: false, pendingSyncAfterFlight: false,
  driveSyncState: 'idle'
};

function hasValidCoords(lat, lng) {
  const S = getStore();
  if (S && typeof S.isValidCoordPair === 'function') return S.isValidCoordPair(lat, lng);
  if (lat === null || lat === undefined || lat === '' || lng === null || lng === undefined || lng === '') return false;
  const la = Number(lat), ln = Number(lng);
  return Number.isFinite(la) && Number.isFinite(ln) && Math.abs(la) <= 90 && Math.abs(ln) <= 180 && (Math.abs(la) >= 0.0001 || Math.abs(ln) >= 0.0001);
}

function getTripGeoCentroid(tripId) {
  const S = getStore();
  if (!S || !tripId) return null;
  const geo = S.getTripItems(tripId).filter((x) => x && hasValidCoords(x.lat, x.lng));
  if (!geo.length) return null;
  return {
    lat: geo.reduce((s, x) => s + Number(x.lat), 0) / geo.length,
    lng: geo.reduce((s, x) => s + Number(x.lng), 0) / geo.length
  };
}

function getSmartCityHint(query, trip) {
  const q = String(query || '').trim();
  const rawHint = String(trip?.baseCity || trip?.name || '').trim();
  if (!rawHint || GENERIC_HINT_CLIENT_RE.test(rawHint)) return '';
  if (q.includes(',') || /\d/.test(q) || EXPLICIT_CITY_CLIENT_RE.test(q)) return '';
  if (q.toLowerCase().includes(rawHint.toLowerCase())) return '';
  return rawHint;
}

function updateDriveSyncIndicator(state = 'idle') {
  ui.driveSyncState = state;
  const dot = document.querySelector('#it-drive-btn .it-drive-dot');
  if (dot) dot.classList.toggle('is-syncing', state === 'syncing');
}

function scheduleRoutesRefresh(delayMs = 4500) {
  if (ui.routesRefreshTimer) clearTimeout(ui.routesRefreshTimer);
  ui.routesRefreshTimer = setTimeout(() => {
    ui.routesRefreshTimer = null;
    if (ui.open && !ui.isGestureActive) refreshWeatherAndRoutesAsync();
  }, Math.max(400, delayMs));
}

function scheduleAutoDriveSync(delayMs = 7000) {
  if (!ui.trip || !ui.trip.sheetId || ui.applyingRemoteSheetSync) return;
  if (ui.autoPushTimer) clearTimeout(ui.autoPushTimer);
  ui.autoPushTimer = setTimeout(() => {
    ui.autoPushTimer = null;
    if (ui.trip?.sheetId) {
      syncFromGoogleSheetIfLinked({ manual: false, mode: 'merge', isBackgroundPush: true });
    }
  }, Math.max(1200, delayMs));
}

function wmoToIcon(code) { const c = Number(code) || 0; if (c === 0) return '☀️'; if (c <= 3) return '⛅'; if (c <= 48) return '🌫️'; if (c <= 67 || (c >= 80 && c <= 82)) return '🌧️'; if (c <= 77) return '❄️'; return '⛈️'; }
function getWeatherForDay(dayIso) { const d = ui.weatherData?.daily; if (!d || !Array.isArray(d.time)) return null; const idx = d.time.indexOf(dayIso); if (idx < 0) return null; return { icon: wmoToIcon(d.weather_code?.[idx]), maxTemp: Math.round(Number(d.temperature_2m_max?.[idx]) || 0), rainPct: Math.round(Number(d.precipitation_probability_max?.[idx]) || 0) }; }
function getHourlyRainProb(dayIso, startMin) { const h = ui.weatherData?.hourly; if (!h || !Array.isArray(h.time)) return 0; const key = `${dayIso}T${String(Math.floor((Number(startMin) || 600) / 60)).padStart(2, '0')}:00`; const idx = h.time.indexOf(key); return idx >= 0 ? (Number(h.precipitation_probability?.[idx]) || 0) : 0; }
function isOutdoorStop(it) { const txt = `${it?.title || ''} ${it?.placeType || ''} ${it?.note || ''}`.toLowerCase(); return it?.color === 'emerald' || it?.color === 'teal' || /(?:חוף|פארק|תצפית|שייט|טיילת|שוק|גן|יער|יקב|מסלול|beach|park|promenade|cruise|outdoor|view|nature|winery|castle|garden)/.test(txt); }
async function refreshWeatherAndRoutesAsync() {
  const S = getStore(); if (!ui.open || !ui.trip || !S) return;
  const allItems = S.getTripItems(ui.trip.id);
  const withCoords = allItems.filter((x) => hasValidCoords(x.lat, x.lng));
  if (withCoords.length && ui.weatherTripId !== ui.trip.id) {
    const reqTripId = ui.trip.id;
    ui.weatherTripId = reqTripId;
    S.fetchOpenMeteoForecast?.(withCoords[0].lat, withCoords[0].lng).then((data) => { if (data && ui.open && ui.trip && ui.trip.id === reqTripId) { ui.weatherData = data; if (!ui.isGestureActive) renderOverlay({ preserveScroll: true }); } }).catch(() => {});
  }
  if (ui.view === 'day' && ui.selectedDay && ui.selectedDay !== 'backlog') {
    const dayStops = allItems.filter((x) => x.day === ui.selectedDay && hasValidCoords(x.lat, x.lng)).sort((a, b) => (a.startMin || 0) - (b.startMin || 0));
    if (dayStops.length >= 2) {
      const sig = `${ui.selectedDay}|${dayStops.map((s) => `${s.id}:${Number(s.lat).toFixed(4)},${Number(s.lng).toFixed(4)}`).join(';')}`;
      if (!ui.dayRoutesCache[sig]) {
        const cKeys = Object.keys(ui.dayRoutesCache);
        if (cKeys.length >= 30) delete ui.dayRoutesCache[cKeys[0]];
        ui.dayRoutesCache[sig] = { loading: true, legs: [] };
        S.edgeFetch?.('/utils/routes-day', { method: 'POST', body: { day: ui.selectedDay, stops: dayStops.map((s) => ({ id: s.id, lat: s.lat, lng: s.lng })) } }, 6500).then((res) => {
          if (res?.ok && Array.isArray(res.legs)) { ui.dayRoutesCache[sig] = { loading: false, legs: res.legs }; }
          else {
            const fb = [];
            for (let i = 0; i < dayStops.length - 1; i++) {
              const km = S.haversineKm(dayStops[i].lat, dayStops[i].lng, dayStops[i + 1].lat, dayStops[i + 1].lng);
              fb.push({ fromId: dayStops[i].id, toId: dayStops[i + 1].id, distanceMeters: Math.round(km * 1000), durationSec: Math.round((km < 1.1 ? km / 4.5 : km / 36) * 3600), mode: km < 1.1 ? 'walk' : 'drive', estimated: true });
            }
            ui.dayRoutesCache[sig] = { loading: false, legs: fb };
          }
          if (ui.open && !ui.isGestureActive) renderOverlay({ preserveScroll: true });
        }).catch(() => {});
      }
    }
  }
}

// Upgrade #2 (v8.8.0): True Bidirectional Row-Level Merge Sync with Auto-Push, Tombstones & Server-Side Maps Enrich
async function syncFromGoogleSheetIfLinked({ manual = false, mode = 'merge', isBackgroundPush = false } = {}) {
  const S = getStore();
  const trip = (ui.trip && window.app?.tripsMap?.[ui.trip.id]) || ui.trip;
  if (!trip || !trip.sheetId || !S) return;
  if (ui.syncInFlight) {
    ui.pendingSyncAfterFlight = true;
    return;
  }
  ui.syncInFlight = true;
  updateDriveSyncIndicator('syncing');
  const curItems = S.getTripItems(trip.id);
  const centroid = getTripGeoCentroid(trip.id);
  const tombstones = typeof S.getTombstones === 'function' ? S.getTombstones(trip.id) : {};

  try {
    if (mode === 'push') {
      const res = await S.edgeFetch?.('/sheets/sync', {
        method: 'POST',
        body: {
          mode: 'push',
          sheetId: trip.sheetId,
          tripId: trip.id,
          tripName: trip.name,
          baseCity: trip.baseCity || '',
          prefs: trip.prefs || '',
          appSyncRev: ui.appSyncRev,
          items: curItems
        }
      }, 13500);
      if (res?.ok) {
        ui.lastSheetHash = res.sheetHash || ui.lastSheetHash;
        ui.appSyncRev = Number(res.syncRev) || (ui.appSyncRev + 1);
        ui.prevSyncedIds = curItems.map((x) => x.id);
        ui.lastSyncTs = Date.now();
        updateDriveSyncIndicator('ok');
        if (manual) toast(`📊 הלו״ז נדחף ל-Google Sheets (${res.count || curItems.length} תחנות)`, 'emerald');
      } else {
        updateDriveSyncIndicator('err');
        if (manual) toast(`לא ניתן לסנכרן ל-Sheets (${res?.error || 'בדוק GAS_BRIDGE'})`, 'amber');
      }
      return;
    }

    const reqMode = mode === 'pull' ? 'pull' : 'merge';
    const res = await S.edgeFetch?.('/sheets/sync', {
      method: 'POST',
      body: {
        mode: reqMode,
        sheetId: trip.sheetId,
        tripId: trip.id,
        tripName: trip.name,
        baseCity: trip.baseCity || '',
        prefs: trip.prefs || '',
        lastSyncedSheetHash: manual ? '' : ui.lastSheetHash,
        appSyncRev: ui.appSyncRev,
        items: curItems,
        tombstones,
        prevSyncedIds: ui.prevSyncedIds,
        lastSyncTs: ui.lastSyncTs,
        ...(centroid ? { biasLat: centroid.lat, biasLng: centroid.lng } : {}),
        enrichMaps: true
      }
    }, 24000);

    if (!res?.ok) {
      updateDriveSyncIndicator('err');
      if (manual) toast(`שגיאה בסנכרון מול Drive (${res?.error || 'בדוק חיבור'})`, 'amber');
      return;
    }

    if (res.sheetUrl && !trip.sheetUrl && window.app?.tripsMap?.[trip.id]) {
      window.app.saveTrip({ ...window.app.tripsMap[trip.id], sheetUrl: res.sheetUrl }, '');
      if (ui.trip && ui.trip.id === trip.id) ui.trip = window.app.tripsMap[trip.id] || ui.trip;
    }

    const incomingItems = Array.isArray(res.items) ? res.items : null;
    const hasAppChanges = Boolean(incomingItems && (res.appChanged || (reqMode === 'pull' && res.changed)));

    if (!hasAppChanges) {
      ui.lastSheetHash = res.sheetHash || ui.lastSheetHash;
      if (Number(res.syncRev) > 0) ui.appSyncRev = Math.max(ui.appSyncRev, Number(res.syncRev));
      ui.prevSyncedIds = curItems.map((x) => x.id);
      ui.lastSyncTs = Date.now();
      saveSheetMeta(trip.id, ui.prevSyncedIds, ui.lastSyncTs);
      updateDriveSyncIndicator('ok');
      if (manual) {
        toast(res.sheetUpdated ? '📊 סונכרן ודחף שינויים ל-Drive ✓' : '✨ הלו״ז כבר מסונכרן עם Drive', 'emerald');
      }
      return;
    }

    const prevCount = curItems.length, nextCount = incomingItems.length;
    const prevDays = new Set(curItems.map((x) => x.day).filter(Boolean));
    const nextDays = new Set(incomingItems.map((x) => x.day).filter(Boolean));
    let wipedFullDay = false;
    for (const d of prevDays) { if (!nextDays.has(d)) { wipedFullDay = true; break; } }
    if (prevCount >= 3 && ((prevCount - nextCount) / prevCount > 0.40 || wipedFullDay)) {
      if (!manual || isBackgroundPush || !ui.open) {
        updateDriveSyncIndicator('err');
        if (ui.open) toast(`⚠️ סנכרון אוטומטי מ-Drive הושהה (${prevCount} ← ${nextCount}) — לחץ ↻ לאישור ידני`, 'amber');
        return;
      }
      if (!window.confirm(`⚠️ הסנכרון מ-Google Sheets מוחק חלק משמעותי מהלו״ז (${prevCount} ← ${nextCount} תחנות). להמשיך?`)) {
        updateDriveSyncIndicator('ok');
        return;
      }
    }

    const prevById = new Map(curItems.map((x) => [x.id, x]));
    const merged = incomingItems.map((it) => {
      const old = prevById.get(it.id);
      const lat = hasValidCoords(it.lat, it.lng) ? Number(it.lat) : (old && hasValidCoords(old.lat, old.lng) ? Number(old.lat) : undefined);
      const lng = hasValidCoords(it.lat, it.lng) ? Number(it.lng) : (old && hasValidCoords(old.lat, old.lng) ? Number(old.lng) : undefined);
      return {
        ...(old || {}),
        ...it,
        ...(lat !== undefined && lng !== undefined ? { lat, lng } : {}),
        placeId: it.placeId || old?.placeId || '',
        placeType: it.placeType || old?.placeType || ''
      };
    });

    await S.saveItineraryHistorySnapshot?.(trip.id, curItems, 'לפני עדכון מ-Drive');
    const undoUid = pushUndo({ kind: 'bulk', tripId: trip.id, prevItems: curItems.map((x) => ({ ...x })), label: 'עדכון מ-Drive' }, { bumpRev: false });

    // Re-base on edits made locally while the request was in flight
    const liveById = new Map(S.getTripItems(trip.id).map((x) => [x.id, x]));
    const changedLocally = (id) => {
      const live = liveById.get(id), sent = prevById.get(id);
      return Boolean(live && (!sent || live.updatedAt !== sent.updatedAt));
    };
    const mergedIds = new Set(merged.map((x) => x.id));
    const rebased = merged
      .filter((x) => !(prevById.has(x.id) && !liveById.has(x.id)))
      .map((x) => (changedLocally(x.id) ? liveById.get(x.id) : x));
    for (const [id, live] of liveById) {
      if (!mergedIds.has(id) && changedLocally(id)) rebased.push(live);
    }

    ui.applyingRemoteSheetSync = true;
    try {
      if (typeof S.applyMergedItems === 'function') S.applyMergedItems(trip.id, rebased);
      else S.importItems(trip.id, rebased, { replace: true, silentMutation: true, preserveUpdatedAt: true });
    } finally {
      ui.applyingRemoteSheetSync = false;
    }

    ui.lastSheetHash = res.sheetHash || '';
    ui.appSyncRev = Number(res.syncRev) || ui.appSyncRev;
    ui.prevSyncedIds = merged.map((x) => x.id);
    ui.lastSyncTs = Date.now();
    saveSheetMeta(trip.id, ui.prevSyncedIds, ui.lastSyncTs);
    updateDriveSyncIndicator('ok');

    if (ui.open) {
      renderOverlay({ preserveScroll: true });
      scheduleRoutesRefresh(800);
    }
    const enrichNote = Number(res.enrichedCount) > 0 ? ` (+${res.enrichedCount} 📍 מגוגל)` : '';
    if (!isBackgroundPush || Number(res.enrichedCount) > 0 || res.stats?.fromSheetNew > 0 || res.stats?.fromSheetEdited > 0) {
      toast(`📊 עודכן מ-Drive${enrichNote}`, 'emerald', undoAction(undoUid));
    }
  } finally {
    ui.syncInFlight = false;
    if (ui.pendingSyncAfterFlight) {
      ui.pendingSyncAfterFlight = false;
      scheduleAutoDriveSync(1500);
    }
  }
}

function buildDayGoogleMapsUrl(stops = [], tripName = '') {
  if (!stops.length) return '';
  const fmt = (s) => hasValidCoords(s.lat, s.lng) ? `${s.lat},${s.lng}` : [s.title, tripName].filter(Boolean).join(' ');
  if (stops.length === 1) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fmt(stops[0]))}`;
  const wp = stops.slice(1, -1).map((s) => encodeURIComponent(fmt(s))).join('|');
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(fmt(stops[0]))}&destination=${encodeURIComponent(fmt(stops[stops.length - 1]))}${wp ? `&waypoints=${wp}` : ''}&travelmode=driving`;
}

function pushUndo(entry, { bumpRev = true } = {}) {
  if (!entry || !entry.tripId) return null;
  if (ui.undoTripId !== entry.tripId) {
    ui.undoTripId = entry.tripId;
    ui.undoStack = [];
  }
  if (bumpRev) ui.appSyncRev = (Number(ui.appSyncRev) || 0) + 1;
  const uid = ++ui.undoSeq;
  ui.undoStack.push({ ...entry, uid });
  if (ui.undoStack.length > MAX_UNDO_STEPS) ui.undoStack.shift();
  return uid;
}

function performUndo(expectedUid = null) {
  const S = getStore();
  if (!S || !ui.trip || !ui.undoStack.length) return false;
  let entry = null;
  if (expectedUid !== null) {
    const idx = ui.undoStack.findIndex((x) => x.uid === expectedUid);
    if (idx === -1) return false;
    entry = ui.undoStack.splice(idx, 1)[0];
  } else {
    entry = ui.undoStack.pop();
  }
  if (!entry || entry.tripId !== ui.trip.id) return false;

  if (entry.kind === 'item') {
    if (entry.prev) {
      ui.selectedDay = entry.prev.day || 'backlog';
      S.saveItem(entry.tripId, { ...entry.prev });
    } else {
      S.deleteItem(entry.tripId, entry.id);
    }
  } else if (entry.kind === 'bulk') {
    if (Array.isArray(entry.prevItems) && entry.prevItems.length > 0) {
      S.importItems(entry.tripId, entry.prevItems.map((x) => ({ ...x })), { replace: true });
    } else {
      const cur = S.getTripItems(entry.tripId);
      for (const it of cur) S.deleteItem(entry.tripId, it.id);
    }
  }

  haptic(10);
  if (ui.open) renderOverlay({ preserveScroll: true });
  toast(`↩️ בוטל: ${entry.label || 'פעולה אחרונה'}`, 'dark');
  return true;
}

function undoAction(uid) {
  return uid ? { label: '↩️ בטל', onClick: () => performUndo(uid) } : null;
}

function ensureCss() {
  let st = document.getElementById('pd-it-style');
  if (st && st.dataset.ver === IT_VER) return;
  if (!st) {
    st = document.createElement('style');
    st.id = 'pd-it-style';
    document.head.appendChild(st);
  }
  st.dataset.ver = IT_VER;
  st.textContent = ITINERARY_CSS;
}

function haptic(ms = 12) {
  if (navigator.vibrate) { try { navigator.vibrate(ms); } catch {} }
}

function toast(msg, tone = 'indigo', action = null) {
  if (window.app?.toast) window.app.toast(msg, tone, action);
}

function snap15(mins) {
  return Math.round(mins / SNAP_MIN) * SNAP_MIN;
}

function minToTimeInput(mins) {
  const S = getStore();
  const m = Math.max(0, Math.min(1439, Math.round(Number(mins) || 0)));
  return S.minToHHMM(m);
}

function timeInputToMin(str, isEnd = false) {
  const S = getStore();
  if (str === '23:59') return END_MIN;
  if (isEnd && str === '00:00') return END_MIN;
  return S.hhmmToMin(str);
}

function formatDurationHe(mins) {
  const m = Math.max(0, Math.round(mins));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h === 0) return `${rem} דק׳`;
  if (rem === 0) return h === 1 ? 'שעה' : (h === 2 ? 'שעתיים' : `${h} שעות`);
  if (rem === 30) return h === 1 ? 'שעה וחצי' : `${h}.5 שעות`;
  return `${h}:${String(rem).padStart(2, '0')} ש׳`;
}

// =========================================================================
// Resilient Expense Bridge (Works Across All Pulse Duo v8.x Travel Implementations)
// =========================================================================
function getLinkedExpensesSummaryForStop(tripId, itemId) {
  const app = window.app;
  const list = Array.isArray(app?.tripExpensesList) ? app.tripExpensesList : [];
  if (!tripId || !itemId || !list.length) return { count: 0, text: '' };
  let metaMap = {};
  try { metaMap = JSON.parse(localStorage.getItem('ra_v86_trip_exp_meta_v1') || '{}') || {}; } catch {}
  const byCur = {};
  let totalIlsAg = 0;
  let count = 0;
  for (const e of list) {
    if (!e || e.tripId !== tripId || e.entryType !== 'expense') continue;
    const sid = e.itineraryItemId || metaMap[e.id]?.itineraryItemId || '';
    if (sid !== itemId) continue;
    count += 1;
    const cur = String(e.currency || 'ILS').toUpperCase();
    const fc = Math.max(0, Math.round(Number(e.foreignCents) || 0));
    if (fc > 0) byCur[cur] = (byCur[cur] || 0) + fc;
    totalIlsAg += Math.max(0, Math.round(Number(e.amountAgorot) || 0));
  }
  if (!count) return { count: 0, text: '' };
  const syms = { EUR: '€', USD: '$', GBP: '£', ILS: '₪' };
  const fmtC = (c) => { const v = c / 100; return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/\.00$/, ''); };
  const curParts = Object.entries(byCur).map(([cur, cents]) => `${syms[cur] || cur}${fmtC(cents)}`);
  const ilsTxt = `₪${fmtC(totalIlsAg)}`;
  const mainTxt = curParts.length && !(curParts.length === 1 && byCur.ILS)
    ? `${curParts.join(' + ')} (${ilsTxt})`
    : ilsTxt;
  return { count, text: mainTxt };
}

function triggerExpenseForStop(trip, item) {
  const app = window.app;
  if (!app || !trip || !item) return;
  const title = String(item.title || '').trim();
  const payload = {
    tripId: trip.id,
    itineraryItemId: item.id,
    title,
    note: item.note || '',
    color: item.color || '',
    date: item.day || '',
    ts: Date.now()
  };
  window.__PULSE_PENDING_STOP_EXP__ = payload;

  if (typeof app.openTripExpenseSheet === 'function') {
    app.openTripExpenseSheet(trip.id, payload);
    return;
  }
  if (typeof app.openAddTripExpense === 'function') {
    app.openAddTripExpense(trip.id, payload);
    return;
  }

  const triggerBtn =
    document.querySelector('#main-root .tile-exp .hub-cta-btn, #main-root [data-act="trip-add-expense"], #main-root [data-act="add-trip-expense"], #main-root [data-act="open-trip-expense"]')
    || document.querySelector('.bottom-nav .nav-fab, #fab-btn, [data-act="fab"]');

  if (triggerBtn) {
    triggerBtn.click();
    setTimeout(() => {
      const inp = document.querySelector('#sheet-root input[name="title"], #sheet-root input[name="desc"], #sheet-root input[type="text"]');
      if (inp && !inp.value) {
        inp.value = title;
        inp.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }, 90);
    return;
  }

  toast(`לחץ "+" למטה לרישום הוצאה עבור "${title}"`, 'indigo');
}

// =========================================================================
// Collision Column Layout (Zero Overlapping Blocks)
// =========================================================================
export function layoutDayBlocks(items = []) {
  if (!items.length) return [];
  const sorted = items
    .map((it) => {
      const s = Math.max(START_MIN, Math.min(END_MIN - 15, Number(it.startMin) || START_MIN));
      const e = Math.max(s + 15, Math.min(END_MIN, Number(it.endMin) || (s + 60)));
      return { item: it, s, e };
    })
    .sort((a, b) => a.s - b.s || (b.e - b.s) - (a.e - a.s));

  const clusters = [];
  let cur = [];
  let maxEnd = -1;
  for (const x of sorted) {
    if (!cur.length || x.s < maxEnd) {
      cur.push(x);
      maxEnd = Math.max(maxEnd, x.e);
    } else {
      clusters.push(cur);
      cur = [x];
      maxEnd = x.e;
    }
  }
  if (cur.length) clusters.push(cur);

  const out = [];
  for (const cluster of clusters) {
    const colEnds = [];
    for (const x of cluster) {
      let col = colEnds.findIndex((endMin) => endMin <= x.s);
      if (col === -1) {
        col = colEnds.length;
        colEnds.push(x.e);
      } else {
        colEnds[col] = x.e;
      }
      x.col = col;
    }
    const totalCols = Math.max(1, colEnds.length);
    for (const x of cluster) {
      out.push({ ...x, totalCols });
    }
  }
  return out;
}

function getBlockStyle(colorKey) {
  const isDark = document.documentElement.classList.contains('dark');
  const m = COLOR_META[colorKey] || COLOR_META.indigo;
  return {
    bg: isDark ? m.darkBg : m.bg,
    border: isDark ? m.darkBorder : m.border,
    text: isDark ? m.darkText : m.text,
    bar: m.bar
  };
}

function syncVisualViewport() {
  const ov = document.getElementById('pd-it-overlay');
  if (!ov) return;
  const h = window.visualViewport ? Math.round(window.visualViewport.height) : window.innerHeight;
  ov.style.setProperty('--it-vv-h', `${h}px`);
}

function updateLiveNowLine() {
  const S = getStore();
  if (!ui.open || !S || ui.view !== 'day') return;
  const line = document.querySelector('#pd-it-overlay .it-now-line');
  if (!line) return;
  if (ui.selectedDay !== S.todayISO(0)) { line.style.display = 'none'; return; }
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  if (nowMin < START_MIN || nowMin > END_MIN) { line.style.display = 'none'; return; }
  line.style.display = 'block';
  line.style.top = `${Math.round((nowMin - START_MIN) * DAY_PX_PER_MIN)}px`;
}

function closeModal() {
  const m = document.getElementById('pd-it-modal');
  if (m) m.remove();
  window.app?._v82RecoverViewport?.();
}

export function closeTripItinerary() {
  if (!ui.open) return;
  ui.open = false;
  ui.isGestureActive = false;
  ui.pendingRender = false;
  closeModal();
  const ov = document.getElementById('pd-it-overlay');
  if (ov) {
    ov.querySelector('#it-canvas')?._cleanupGesture?.();
    ov.remove();
  }
  document.querySelectorAll('.it-drag-pill').forEach((el) => el.remove());
  document.body.classList.remove('pd-it-open', 'pd-it-dragging');
  if (ui.autoPushTimer) {
    clearTimeout(ui.autoPushTimer);
    ui.autoPushTimer = null;
    if (ui.trip?.sheetId) {
      syncFromGoogleSheetIfLinked({ manual: false, mode: 'merge', isBackgroundPush: true }).catch(() => {});
    }
  }
  if (ui.routesRefreshTimer) { clearTimeout(ui.routesRefreshTimer); ui.routesRefreshTimer = null; }
  if (ui.unsub) { ui.unsub(); ui.unsub = null; }
  if (ui.unsubMutation) { ui.unsubMutation(); ui.unsubMutation = null; }
  if (ui.nowTimer) { clearInterval(ui.nowTimer); ui.nowTimer = null; }
  if (ui.sheetsSyncTimer) { clearInterval(ui.sheetsSyncTimer); ui.sheetsSyncTimer = null; }
  getStore()?.registerSheetLinkedHandler?.(null);
  getStore()?.registerTripUpdatedHandler?.(null);
  if (ui.vvHandler && window.visualViewport) {
    window.visualViewport.removeEventListener('resize', ui.vvHandler);
    ui.vvHandler = null;
  }
  if (ui.keyHandler) {
    document.removeEventListener('keydown', ui.keyHandler);
    ui.keyHandler = null;
  }
  window.scrollTo(0, ui.prevScrollY || 0);
  window.app?._v82RecoverViewport?.();
  window.PulseItinerary?.refreshTile?.();
}

// =========================================================================
// Render Full-Screen Overlay
// =========================================================================
function renderOverlay({ preserveScroll = true } = {}) {
  const S = getStore();
  const ov = document.getElementById('pd-it-overlay');
  if (!ov || !ui.trip || !S) return;

  ov.querySelector('#it-canvas')?._cleanupGesture?.();
  const prevScrollEl = ov.querySelector('.it-scroll');
  const savedScrollTop = preserveScroll && prevScrollEl ? prevScrollEl.scrollTop : null;

  const trip = ui.trip;
  const days = S.getTripDays(trip);
  const allItems = S.getTripItems(trip.id);
  const today = S.todayISO(0);
  const backlogItems = allItems.filter((it) => !it.day);

  if (ui.selectedDay !== 'backlog' && !days.includes(ui.selectedDay)) {
    ui.selectedDay = days.includes(today) ? today : days[0];
  }

  const multiLabel = days.length <= 7 ? `${days.length} ימים` : 'שבוע';

  const hdrHtml = `
    <header class="it-hdr">
      <div class="it-hdr-start">
        <button type="button" class="it-back-btn" id="it-close-btn">← חזור</button>
        <div class="it-title">✈️ ${S.escHtml(trip.name)}</div>
      </div>
      <div class="it-seg" role="tablist">
        <button type="button" data-it-view="day" class="${ui.view === 'day' ? 'active' : ''}">יומי</button>
        <button type="button" data-it-view="multi" class="${ui.view === 'multi' ? 'active' : ''}">${S.escHtml(multiLabel)}</button>
      </div>
      <div class="it-hdr-end">
        ${ui.undoStack.length > 0 ? `<button type="button" class="it-ico-btn undo" id="it-undo-btn" title="בטל פעולה אחרונה" aria-label="בטל פעולה אחרונה">↩️${ui.undoStack.length > 1 ? `<span class="it-undo-badge">${ui.undoStack.length}</span>` : ''}</button>` : ''}
        <button type="button" class="it-ico-btn ${trip.sheetId ? 'drive-linked' : ''}" id="it-drive-btn" title="${trip.sheetId ? 'פתח / סנכרן גיליון בדרייב' : 'צור וחבר גיליון בדרייב בלחיצה'}">📊${trip.sheetId ? `<span class="it-drive-dot ${ui.driveSyncState === 'syncing' ? 'is-syncing' : ''}"></span>` : ''}</button>
        <button type="button" class="it-ico-btn" id="it-ai-btn" title="עוזר AI פנימי ללו״ז">✨</button>
        <button type="button" class="it-ico-btn" id="it-txt-btn" title="גשר טקסט / AI (.txt)">📝</button>
        <button type="button" class="it-ico-btn" id="it-import-btn" title="ייבוא, גיבוי ו-Time Machine">📥</button>
        <button type="button" class="it-ico-btn" id="it-manage-btn" title="הגדרות, תאריכים וביטול טיול" aria-label="ניהול טיול">⚙️</button>
        <button type="button" class="it-ico-btn primary" id="it-add-btn" title="הוסף תחנה">+</button>
      </div>
    </header>
  `;

  let subBarHtml = '';
  let bodyHtml = '';

  if (ui.view === 'day') {
    const countByDay = {};
    for (const it of allItems) {
      if (it.day) countByDay[it.day] = (countByDay[it.day] || 0) + 1;
    }

    const tripLegs = Array.isArray(trip.legs) ? trip.legs : [];
    const activeLeg = ui.legFilter !== 'all' ? tripLegs.find((l) => l && l.id === ui.legFilter) || null : null;
    const shownDays = activeLeg ? days.filter((d) => (!activeLeg.startDate || d >= activeLeg.startDate) && (!activeLeg.endDate || d <= activeLeg.endDate)) : days;
    const renderDays = shownDays.length ? shownDays : days;
    const legsToolbarHtml = tripLegs.length > 1 ? `<div class="it-toolbar-mini"><button type="button" class="it-toolbar-pill ${ui.legFilter === 'all' ? 'is-active' : ''}" data-it-leg="all">🌍 הכל</button>${tripLegs.map((l) => `<button type="button" class="it-toolbar-pill ${ui.legFilter === l.id ? 'is-active' : ''}" data-it-leg="${S.escHtml(l.id)}">📍 ${S.escHtml(l.name)}</button>`).join('')}</div>` : '';
    subBarHtml = `${legsToolbarHtml}<div class="it-day-strip" id="it-day-strip">${renderDays.map((d) => { const cnt = countByDay[d] || 0; const wx = getWeatherForDay(d); return `<button type="button" class="it-day-pill ${ui.selectedDay === d ? 'active' : ''} ${d === today ? 'is-today' : ''}" data-it-day="${d}"><span>${S.escHtml(S.formatDayShort(d))}</span>${wx ? `<span class="it-weather-tag">${wx.icon}${wx.maxTemp}°</span>` : ''}${cnt > 0 ? `<span class="it-day-cnt">${cnt}</span>` : ''}</button>`; }).join('')}<button type="button" class="it-day-pill ${ui.selectedDay === 'backlog' ? 'active' : ''}" data-it-day="backlog"><span>🎲 בלת״ם</span>${backlogItems.length > 0 ? `<span class="it-day-cnt">${backlogItems.length}</span>` : ''}</button></div>`;

    if (ui.selectedDay === 'backlog') {
      const sortedBacklog = [...backlogItems].sort((a, b) => (ui.backlogEtaMap[a.id]?.durationSec ?? 999999) - (ui.backlogEtaMap[b.id]?.durationSec ?? 999999));
      bodyHtml = `<div class="it-scroll" id="it-scroll"><div class="it-backlog-wrap">${backlogItems.length ? `<div style="display:flex;gap:6px;margin-bottom:2px"><button type="button" class="it-btn primary sm" id="it-closest-now-btn" style="flex:1">📍 הכי קרוב אליי עכשיו (GPS)</button></div>` : ''}${sortedBacklog.length ? sortedBacklog.map((it) => { const url = S.buildMapsLink(it, trip.name); const eta = ui.backlogEtaMap[it.id] || null; const etaBadge = eta ? `<span class="it-rain-badge" style="margin:0 4px 0 0">${eta.mode === 'walk' ? '🚶' : '🚗'} ${Math.max(1, Math.round(eta.durationSec / 60))} דק׳</span>` : ''; return `<div class="it-backlog-card"><div style="min-width:0;flex:1;cursor:pointer" data-it-tap-block="${S.escHtml(it.id)}"><div style="font-size:14.5px;font-weight:900;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${S.escHtml(it.title)} ${etaBadge}</div>${it.note ? `<div style="font-size:12px;color:var(--it-muted);margin-top:2px">${S.escHtml(it.note)}</div>` : ''}</div><div style="display:flex;gap:5px;flex-shrink:0">${url ? `<button type="button" class="it-btn ghost sm it-backlog-nav-btn" data-it-nav="${S.escHtml(url)}" data-it-nav-id="${S.escHtml(it.id)}" title="נווט">${S.isIsraelTrip?.(trip) ? '🚗' : '📍'}</button>` : ''}${eta ? `<button type="button" class="it-btn ok sm" data-it-sched-now="${S.escHtml(it.id)}">שבץ עכשיו</button>` : `<button type="button" class="it-btn primary sm" data-it-edit="${S.escHtml(it.id)}">שבץ</button>`}</div></div>`; }).join('') : `
              <div style="text-align:center;padding:42px 18px;color:var(--it-muted)">
                <div style="font-size:32px;margin-bottom:6px">🎲</div>
                <div style="font-size:15px;font-weight:900;color:var(--it-text)">אין פריטים בבלת״ם</div>
                <div style="font-size:12.5px;margin-top:4px">שמור כאן מקומות או מסעדות בצד בלי שעה קבועה.</div>
              </div>
            `}
          </div>
        </div>
      `;
    } else {
      const dayItems = allItems.filter((it) => it.day === ui.selectedDay);
      const laid = layoutDayBlocks(dayItems);

      const now = new Date();
      const nowMin = now.getHours() * 60 + now.getMinutes();
      const showNow = ui.selectedDay === today && nowMin >= START_MIN && nowMin <= END_MIN;

      const hours = [];
      for (let h = 5; h <= 23; h++) hours.push(h);

      const axisHtml = hours.map((h) => {
        const top = Math.round((h * 60 - START_MIN) * DAY_PX_PER_MIN);
        return `<span class="it-axis-lbl" style="top:${top}px"><bdi dir="ltr">${String(h).padStart(2, '0')}:00</bdi></span>`;
      }).join('');

      const linesHtml = hours.map((h) => {
        const top = Math.round((h * 60 - START_MIN) * DAY_PX_PER_MIN);
        const halfTop = Math.round((h * 60 + 30 - START_MIN) * DAY_PX_PER_MIN);
        return `<div class="it-hour-line" style="top:${top}px"></div><div class="it-half-line" style="top:${halfTop}px"></div>`;
      }).join('');

      const blocksHtml = laid.map(({ item: it, s, e, col, totalCols }) => {
        const top = Math.round((s - START_MIN) * DAY_PX_PER_MIN);
        const bottom = Math.round((e - START_MIN) * DAY_PX_PER_MIN);
        const height = Math.max(26, (bottom - top) - 2);
        const isInline = height < 52;
        const isCompact = !isInline && height < 72;
        const showNote = Boolean(it.note) && height >= 88;
        const hasTightNote = showNote && height < 118;
        const hasMedNote = showNote && height >= 118 && height < 164;
        const hasTallNote = showNote && height >= 164;
        const wPct = +(100 / totalCols).toFixed(2);
        const startPct = +(col * wPct).toFixed(2);
        const st = getBlockStyle(it.color);
        const navUrl = S.buildMapsLink(it, trip.name);
        const timeStr = (isInline && totalCols > 1)
          ? S.minToHHMM(s)
          : `${S.minToHHMM(s)}–${S.minToHHMM(e)}`;

        const cls = [
          'it-block',
          isInline ? 'is-inline' : '',
          isCompact ? 'is-compact' : '',
          hasTightNote ? 'has-tight-note' : '',
          hasMedNote ? 'has-med-note' : '',
          hasTallNote ? 'has-tall-note' : '',
          it.done ? 'is-done' : ''
        ].filter(Boolean).join(' ');

        const rainProb = isOutdoorStop(it) ? getHourlyRainProb(ui.selectedDay, s) : 0;
        const rainHtml = rainProb > 50 ? `<span class="it-rain-badge">🌧️ ${rainProb}%</span>` : '';
        const innerHtml = isInline
          ? `<span class="it-blk-time"><bdi dir="ltr">${timeStr}</bdi></span><span class="it-blk-title">${S.escHtml(it.title)}${it.done ? ' ✓' : ''}${rainHtml}</span>${navUrl ? `<button type="button" class="it-blk-nav" data-it-nav="${S.escHtml(navUrl)}" data-it-nav-id="${S.escHtml(it.id)}" title="נווט">${S.isIsraelTrip?.(trip) ? '🚗' : '📍'}</button>` : ''}`
          : `<div class="it-blk-top"><span class="it-blk-time"><bdi dir="ltr">${timeStr}</bdi>${it.done ? ' ✓' : ''}${rainHtml}</span>${navUrl ? `<button type="button" class="it-blk-nav" data-it-nav="${S.escHtml(navUrl)}" data-it-nav-id="${S.escHtml(it.id)}" title="נווט">${S.isIsraelTrip?.(trip) ? '🚗' : '📍'}</button>` : ''}</div><div class="it-blk-title">${S.escHtml(it.title)}</div>${showNote ? `<div class="it-blk-note">${S.escHtml(it.note)}</div>` : ''}`;

        return `
          <div class="${cls}"
               data-it-block="${S.escHtml(it.id)}"
               style="top:${top}px;height:${height}px;inset-inline-start:calc(${startPct}% + 3px);width:calc(${wPct}% - 6px);background:${st.bg};color:${st.text};--blk-bar:${st.bar};--blk-border:${st.border}">
            ${innerHtml}
            ${!isInline ? `<div class="it-resize-handle" data-it-resize="${S.escHtml(it.id)}" aria-label="מתח משך"></div>` : ''}
          </div>
        `;
      }).join('');

      const coordStops = dayItems.filter((x) => hasValidCoords(x.lat, x.lng)).sort((a, b) => (a.startMin || 0) - (b.startMin || 0));
      const routeSig = coordStops.length >= 2 ? `${ui.selectedDay}|${coordStops.map((s) => `${s.id}:${Number(s.lat).toFixed(4)},${Number(s.lng).toFixed(4)}`).join(';')}` : '';
      const routeLegs = (routeSig && ui.dayRoutesCache[routeSig]?.legs) || [];
      const transitChipsHtml = routeLegs.map((leg, i) => {
        const fromSt = coordStops[i], toSt = coordStops[i + 1]; if (!fromSt || !toSt) return '';
        const gapMin = (toSt.startMin || 0) - (fromSt.endMin || 0); if (gapMin < 0) return '';
        const durMin = Math.max(1, Math.round((Number(leg.durationSec) || 0) / 60));
        const isDrive = leg.mode !== 'walk'; const tight = gapMin < (durMin + (isDrive ? 7 : 0));
        const topPx = Math.round((((fromSt.endMin || 0) + Math.min(gapMin / 2, 12)) - START_MIN) * DAY_PX_PER_MIN) - 11;
        return `<button type="button" class="it-transit-chip ${tight ? 'is-tight' : ''}" style="top:${Math.max(2, topPx)}px" data-it-nav="${S.escHtml(S.buildMapsLink(toSt, trip.name))}" data-it-nav-id="${S.escHtml(toSt.id)}">${isDrive ? '🚗' : '🚶'} ${durMin} דק׳${tight ? ' ⚠️ צפוף!' : ''}</button>`;
      }).join('');
      bodyHtml = `<div class="it-scroll" id="it-scroll"><div class="it-hint-bar"><span>${dayItems.length ? `${dayItems.length} תחנות` : 'יום פנוי'} • <bdi dir="ltr">v${IT_VER}</bdi></span>${dayItems.length >= 2 ? `<button type="button" class="it-toolbar-pill" id="it-day-map-btn">🗺️ מפת היום</button>` : '<span>גע להוספה • לחיצה ארוכה להזזה</span>'}</div><div class="it-day-wrap"><div class="it-axis">${axisHtml}</div><div class="it-canvas" id="it-canvas">${linesHtml}<div class="it-now-line" style="display:${showNow ? 'block' : 'none'};top:${Math.max(0, Math.round((nowMin - START_MIN) * DAY_PX_PER_MIN))}px"></div>${transitChipsHtml}${blocksHtml}</div></div></div>`;
    }
  } else {
    // Multi-Day / Week Overview (Sticky header INSIDE .it-scroll for 0px scrollbar misalignment)
    const pageSize = 7;
    const totalPages = Math.max(1, Math.ceil(days.length / pageSize));
    ui.weekOffset = Math.max(0, Math.min(totalPages - 1, ui.weekOffset));
    const sliceDays = days.slice(ui.weekOffset * pageSize, (ui.weekOffset + 1) * pageSize);
    const colsCss = `34px repeat(${sliceDays.length}, minmax(0, 1fr))`;

    if (totalPages > 1) {
      subBarHtml += `
        <div class="it-week-bar">
          <button type="button" class="it-btn ghost sm" data-it-wk="-1" ${ui.weekOffset === 0 ? 'disabled' : ''}>‹ קודם</button>
          <span>שבוע ${ui.weekOffset + 1} מתוך ${totalPages}</span>
          <button type="button" class="it-btn ghost sm" data-it-wk="1" ${ui.weekOffset >= totalPages - 1 ? 'disabled' : ''}>הבא ›</button>
        </div>
      `;
    }

    const multiHeadHtml = `
      <div class="it-multi-head" style="grid-template-columns:${colsCss}">
        <div style="font-size:9.5px;font-weight:800;color:var(--it-muted);text-align:center;align-self:center">שעה</div>
        ${sliceDays.map((d) => `
          <button type="button" class="it-multi-day-hd ${d === today ? 'is-today' : ''}" data-it-jump-day="${d}">
            ${S.escHtml(S.formatDayShort(d))}
          </button>
        `).join('')}
      </div>
    `;

    const hours = [];
    for (let h = 5; h <= 23; h += 2) hours.push(h);
    const axisHtml = hours.map((h) => {
      const top = Math.round((h * 60 - START_MIN) * WEEK_PX_PER_MIN);
      return `<span class="it-multi-axis-lbl" style="top:${top}px"><bdi dir="ltr">${String(h).padStart(2, '0')}</bdi></span>`;
    }).join('');

    const colLines = hours.map((h) => {
      const top = Math.round((h * 60 - START_MIN) * WEEK_PX_PER_MIN);
      return `<div class="it-hour-line" style="top:${top}px"></div>`;
    }).join('');

    const colsHtml = sliceDays.map((d) => {
      const laid = layoutDayBlocks(allItems.filter((it) => it.day === d));
      const blks = laid.map(({ item: it, s, e, col, totalCols }) => {
        const top = Math.round((s - START_MIN) * WEEK_PX_PER_MIN);
        const bottom = Math.round((e - START_MIN) * WEEK_PX_PER_MIN);
        const height = Math.max(12, (bottom - top) - 1);
        const wPct = +(100 / totalCols).toFixed(2);
        const startPct = +(col * wPct).toFixed(2);
        const st = getBlockStyle(it.color);
        return `
          <div class="it-multi-blk ${height < 20 ? 'is-thin' : ''}"
               data-it-jump-day="${d}" data-it-jump-min="${s}"
               style="top:${top}px;height:${height}px;inset-inline-start:${startPct}%;width:calc(${wPct}% - 2px);background:${st.bg};color:${st.text};--blk-bar:${st.bar};--blk-border:${st.border};${it.done ? 'opacity:.5' : ''}">
            ${S.escHtml(it.title)}
          </div>
        `;
      }).join('');
      return `<div class="it-multi-col" data-it-jump-day="${d}">${colLines}${blks}</div>`;
    }).join('');

    bodyHtml = `
      <div class="it-scroll" id="it-scroll">
        ${multiHeadHtml}
        <div class="it-multi-grid" style="grid-template-columns:${colsCss}">
          <div class="it-multi-axis">${axisHtml}</div>
          ${colsHtml}
        </div>
      </div>
    `;
  }

  ov.innerHTML = `${hdrHtml}${subBarHtml}${bodyHtml}`;
  bindOverlayInteractions(ov);
  ov.querySelector('.it-day-pill.active')?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' });

  const newScrollEl = ov.querySelector('.it-scroll');
  if (newScrollEl) {
    if (savedScrollTop !== null) {
      newScrollEl.scrollTop = savedScrollTop;
    } else if (ui.view === 'day' && ui.selectedDay !== 'backlog') {
      const dayItems = allItems.filter((it) => it.day === ui.selectedDay);
      const now = new Date();
      const nowMin = now.getHours() * 60 + now.getMinutes();
      let targetMin = 510; // 08:30 default (hides 05:00-08:00 unless early flight exists)
      if (ui.selectedDay === today && nowMin >= START_MIN && nowMin <= END_MIN) {
        targetMin = Math.max(START_MIN, nowMin - 90);
      } else if (dayItems.length) {
        targetMin = Math.max(START_MIN, dayItems[0].startMin - 45);
      }
      newScrollEl.scrollTop = Math.max(0, Math.round((targetMin - START_MIN) * DAY_PX_PER_MIN));
    } else if (ui.view === 'multi') {
      const earliest = allItems.filter((x) => x.day).reduce((acc, x) => Math.min(acc, x.startMin), 510);
      newScrollEl.scrollTop = Math.max(0, Math.round((Math.max(START_MIN, earliest - 30) - START_MIN) * WEEK_PX_PER_MIN));
    }
  }
}

// =========================================================================
// Scroll-First Touch & Mouse Gesture Engine (Draw, Move, Resize, Edge Auto-Scroll)
// =========================================================================
function bindCanvasGestures(ov) {
  const S = getStore();
  const canvas = ov.querySelector('#it-canvas');
  const scrollEl = ov.querySelector('#it-scroll');
  if (!canvas || !scrollEl || !S) return;

  let g = null;
  let pillEl = null;
  let ghostEl = null;
  let autoScrollRaf = 0;

  function showPill(text, clientY) {
    if (!pillEl) {
      pillEl = document.createElement('div');
      pillEl.className = 'it-drag-pill';
      document.body.appendChild(pillEl);
    }
    pillEl.innerHTML = text;
    const topPx = Math.max(54, Math.min(window.innerHeight - 80, clientY - 56));
    pillEl.style.top = `${topPx}px`;
  }

  function removeOverlays() {
    if (autoScrollRaf) { cancelAnimationFrame(autoScrollRaf); autoScrollRaf = 0; }
    if (pillEl) { pillEl.remove(); pillEl = null; }
    if (ghostEl) { ghostEl.remove(); ghostEl = null; }
    canvas.classList.remove('is-gesture');
    document.body.classList.remove('pd-it-dragging');
    ui.isGestureActive = false;
  }

  function clientYToMin(clientY) {
    const rect = canvas.getBoundingClientRect();
    const y = clientY - rect.top;
    const raw = START_MIN + (y / DAY_PX_PER_MIN);
    return Math.max(START_MIN, Math.min(END_MIN, snap15(raw)));
  }

  function updateActiveGesture(clientY) {
    if (!g) return;
    if (g.mode === 'DRAWING') {
      const curMin = clientYToMin(clientY);
      if (Math.abs(clientY - g.startY) >= 10) g.didDrag = true;
      let s, e;
      if (!g.didDrag) {
        s = g.anchorMin;
        e = Math.min(END_MIN, s + 60);
      } else if (curMin >= g.anchorMin) {
        s = g.anchorMin;
        e = Math.min(END_MIN, Math.max(s + 30, curMin));
      } else {
        e = Math.min(END_MIN, g.anchorMin + 30);
        s = Math.max(START_MIN, Math.min(e - 30, curMin));
      }
      g.drawStart = s;
      g.drawEnd = e;
      if (ghostEl) {
        const gTop = Math.round((s - START_MIN) * DAY_PX_PER_MIN);
        const gBot = Math.round((e - START_MIN) * DAY_PX_PER_MIN);
        ghostEl.style.top = `${gTop}px`;
        ghostEl.style.height = `${Math.max(26, (gBot - gTop) - 2)}px`;
        ghostEl.innerHTML = `<bdi dir="ltr">${S.minToHHMM(s)}–${S.minToHHMM(e)}</bdi>&nbsp;•&nbsp;${formatDurationHe(e - s)}`;
      }
      showPill(`<bdi dir="ltr">${S.minToHHMM(s)}–${S.minToHHMM(e)}</bdi> • ${formatDurationHe(e - s)}`, clientY);
    } else if (g.mode === 'MOVING') {
      const scrollDelta = scrollEl.scrollTop - g.startScrollTop;
      if (Math.abs(clientY - g.startY) >= 5 || Math.abs(scrollDelta) >= 5) g.didDrag = true;
      const rawDeltaMin = ((clientY - g.startY) + scrollDelta) / DAY_PX_PER_MIN;
      const dur = g.origEnd - g.origStart;
      let nextS = g.didDrag ? snap15(g.origStart + rawDeltaMin) : g.origStart;
      nextS = Math.max(START_MIN, Math.min(END_MIN - dur, nextS));
      const nextE = nextS + dur;
      g.nextStart = nextS;
      g.nextEnd = nextE;
      const dyPx = Math.round((nextS - START_MIN) * DAY_PX_PER_MIN) - Math.round((g.origStart - START_MIN) * DAY_PX_PER_MIN);
      if (g.blockEl) {
        g.blockEl.style.transform = `translate3d(0, ${dyPx}px, 0) scale(1.02)`;
      }
      showPill(`הזזה: <bdi dir="ltr">${S.minToHHMM(nextS)}–${S.minToHHMM(nextE)}</bdi>`, clientY);
    } else if (g.mode === 'RESIZING') {
      const scrollDelta = scrollEl.scrollTop - (g.startScrollTop || 0);
      if (Math.abs(clientY - g.startY) >= 5 || Math.abs(scrollDelta) >= 5) g.didDrag = true;
      let nextE = g.origEnd;
      if (g.didDrag) {
        const curMin = clientYToMin(clientY);
        nextE = Math.max(g.origStart + 15, Math.min(END_MIN, curMin));
        g.nextEnd = nextE;
        if (g.blockEl) {
          const bTop = Math.round((g.origStart - START_MIN) * DAY_PX_PER_MIN);
          const bBot = Math.round((nextE - START_MIN) * DAY_PX_PER_MIN);
          g.blockEl.style.height = `${Math.max(26, (bBot - bTop) - 2)}px`;
        }
      }
      showPill(`מתיחה: <bdi dir="ltr">${S.minToHHMM(g.origStart)}–${S.minToHHMM(nextE)}</bdi> • ${formatDurationHe(nextE - g.origStart)}`, clientY);
    }
  }

  function tickAutoScroll() {
    if (!g || !['DRAWING', 'MOVING', 'RESIZING'].includes(g.mode)) {
      autoScrollRaf = 0;
      return;
    }
    const sr = scrollEl.getBoundingClientRect();
    const edge = 56;
    let delta = 0;
    if (g.lastClientY > sr.bottom - edge) {
      delta = Math.min(9, Math.max(3, Math.round((g.lastClientY - (sr.bottom - edge)) / 6)));
    } else if (g.lastClientY < sr.top + edge) {
      delta = -Math.min(9, Math.max(3, Math.round(((sr.top + edge) - g.lastClientY) / 6)));
    }
    if (delta !== 0) {
      const before = scrollEl.scrollTop;
      scrollEl.scrollTop = before + delta;
      if (scrollEl.scrollTop !== before) {
        updateActiveGesture(g.lastClientY);
      }
    }
    autoScrollRaf = requestAnimationFrame(tickAutoScroll);
  }

  function startGesture(clientX, clientY, target, isTouch) {
    if (target.closest('[data-it-nav]')) return;

    const resizeHandle = target.closest('[data-it-resize]');
    // Desktop mouse: immediate drag on resize handle. Touch (iOS): scroll-first with HOLD_MS delay!
    if (resizeHandle && !isTouch) {
      const id = resizeHandle.dataset.itResize;
      const item = S.getTripItems(ui.trip.id).find((x) => x.id === id);
      const blockEl = resizeHandle.closest('.it-block');
      if (!item || !blockEl) return;
      g = {
        mode: 'RESIZING',
        isTouch: false,
        wantResize: true,
        didDrag: false,
        id,
        item,
        blockEl,
        startX: clientX,
        startY: clientY,
        lastClientY: clientY,
        startScrollTop: scrollEl.scrollTop,
        origStart: item.startMin,
        origEnd: item.endMin,
        nextEnd: item.endMin,
        timer: null
      };
      ui.isGestureActive = true;
      blockEl.classList.add('is-dragging');
      canvas.classList.add('is-gesture');
      document.body.classList.add('pd-it-dragging');
      autoScrollRaf = requestAnimationFrame(tickAutoScroll);
      return;
    }

    const blockEl = target.closest('.it-block[data-it-block]');
    const blockId = blockEl ? blockEl.dataset.itBlock : '';
    const item = blockId ? S.getTripItems(ui.trip.id).find((x) => x.id === blockId) : null;
    const wantResize = Boolean(resizeHandle && item && blockEl && !blockEl.classList.contains('is-inline'));

    g = {
      mode: 'PENDING',
      isTouch,
      wantResize,
      didDrag: false,
      id: blockId,
      item,
      blockEl,
      startX: clientX,
      startY: clientY,
      lastClientY: clientY,
      startScrollTop: scrollEl.scrollTop,
      anchorMin: clientYToMin(clientY),
      drawStart: 0,
      drawEnd: 0,
      origStart: item ? item.startMin : 0,
      origEnd: item ? item.endMin : 0,
      nextStart: item ? item.startMin : 0,
      nextEnd: item ? item.endMin : 0,
      timer: null
    };

    g.timer = setTimeout(() => {
      if (!g || g.mode !== 'PENDING') return;
      // Cancel long-press if momentum scroll moved the timeline during the 280ms hold
      if (Math.abs(scrollEl.scrollTop - g.startScrollTop) > 2) {
        g.mode = 'SCROLLING';
        return;
      }
      haptic(14);
      ui.isGestureActive = true;
      canvas.classList.add('is-gesture');
      document.body.classList.add('pd-it-dragging');
      if (g.wantResize && g.item && g.blockEl) {
        g.mode = 'RESIZING';
        g.startScrollTop = scrollEl.scrollTop;
        g.blockEl.classList.add('is-dragging');
        updateActiveGesture(g.lastClientY);
      } else if (g.item && g.blockEl) {
        g.mode = 'MOVING';
        g.startScrollTop = scrollEl.scrollTop;
        g.blockEl.classList.add('is-dragging');
        updateActiveGesture(g.lastClientY);
      } else {
        g.mode = 'DRAWING';
        g.anchorMin = Math.max(START_MIN, Math.min(END_MIN - 30, clientYToMin(g.startY)));
        g.drawStart = g.anchorMin;
        g.drawEnd = Math.min(END_MIN, g.anchorMin + 60);
        ghostEl = document.createElement('div');
        ghostEl.className = 'it-ghost';
        canvas.appendChild(ghostEl);
        updateActiveGesture(g.lastClientY);
      }
      autoScrollRaf = requestAnimationFrame(tickAutoScroll);
    }, HOLD_MS);
  }

  function moveGesture(clientX, clientY, e) {
    if (!g) return;
    g.lastClientY = clientY;
    if (g.mode === 'PENDING') {
      if (Math.abs(clientX - g.startX) > MOVE_CANCEL_PX || Math.abs(clientY - g.startY) > MOVE_CANCEL_PX) {
        clearTimeout(g.timer);
        g.timer = null;
        g.mode = 'SCROLLING';
      }
      return;
    }
    if (g.mode === 'DRAWING' || g.mode === 'MOVING' || g.mode === 'RESIZING') {
      if (e.cancelable) e.preventDefault();
      updateActiveGesture(clientY);
    }
  }

  function endGesture(canceled = false) {
    if (!g) return;
    clearTimeout(g.timer);
    const cur = g;
    g = null;
    removeOverlays();

    if (cur.blockEl) {
      cur.blockEl.classList.remove('is-dragging');
      cur.blockEl.style.transform = '';
    }
    const flushDeferred = () => {
      if (ui.pendingRender) {
        ui.pendingRender = false;
        renderOverlay({ preserveScroll: true });
      }
    };

    if (canceled) {
      if (cur.mode === 'RESIZING' || ui.pendingRender) {
        ui.pendingRender = false;
        renderOverlay({ preserveScroll: true });
      }
      return;
    }

    if (cur.mode === 'PENDING') {
      if (cur.item) {
        openBlockActionModal(cur.item);
      } else {
        const startMin = Math.max(START_MIN, Math.min(END_MIN - 60, Math.floor(cur.anchorMin / 30) * 30));
        openEditModal({
          day: ui.selectedDay,
          startMin,
          endMin: Math.min(END_MIN, startMin + 60)
        });
      }
      flushDeferred();
    } else if (cur.mode === 'DRAWING') {
      openEditModal({
        day: ui.selectedDay,
        startMin: cur.drawStart,
        endMin: cur.drawEnd
      });
      flushDeferred();
    } else if (cur.mode === 'MOVING' && cur.item) {
      if (cur.nextStart !== cur.origStart || cur.nextEnd !== cur.origEnd) {
        ui.pendingRender = false;
        const undoUid = pushUndo({ kind: 'item', tripId: ui.trip.id, id: cur.item.id, prev: { ...cur.item }, label: `הזזת "${cur.item.title}"` });
        S.saveItem(ui.trip.id, { ...cur.item, startMin: cur.nextStart, endMin: cur.nextEnd });
        haptic(8);
        toast(`הוזז ל-${S.minToHHMM(cur.nextStart)}–${S.minToHHMM(cur.nextEnd)}`, 'indigo', undoAction(undoUid));
      } else {
        flushDeferred();
      }
    } else if (cur.mode === 'RESIZING' && cur.item) {
      if (!cur.didDrag) {
        if (!cur.isTouch) openBlockActionModal(cur.item);
        flushDeferred();
      } else if (cur.nextEnd !== cur.origEnd) {
        ui.pendingRender = false;
        const undoUid = pushUndo({ kind: 'item', tripId: ui.trip.id, id: cur.item.id, prev: { ...cur.item }, label: `שינוי אורך "${cur.item.title}"` });
        S.saveItem(ui.trip.id, { ...cur.item, endMin: cur.nextEnd });
        haptic(8);
        toast(`משך עודכן ל-${formatDurationHe(cur.nextEnd - cur.origStart)}`, 'indigo', undoAction(undoUid));
      } else {
        ui.pendingRender = false;
        renderOverlay({ preserveScroll: true });
      }
    } else {
      flushDeferred();
    }
  }

  canvas.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) { endGesture(true); return; }
    startGesture(e.touches[0].clientX, e.touches[0].clientY, e.target, true);
  }, { passive: true });

  canvas.addEventListener('touchmove', (e) => {
    if (!g || !g.isTouch || e.touches.length !== 1) return;
    moveGesture(e.touches[0].clientX, e.touches[0].clientY, e);
  }, { passive: false });

  canvas.addEventListener('touchend', () => { if (g?.isTouch) endGesture(false); }, { passive: true });
  canvas.addEventListener('touchcancel', () => { if (g?.isTouch) endGesture(true); }, { passive: true });

  canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('[data-it-resize]')) e.preventDefault();
    startGesture(e.clientX, e.clientY, e.target, false);
  });
  const onWinMove = (e) => { if (g && !g.isTouch) moveGesture(e.clientX, e.clientY, e); };
  const onWinUp = () => { if (g && !g.isTouch) endGesture(false); };
  window.addEventListener('mousemove', onWinMove);
  window.addEventListener('mouseup', onWinUp);

  canvas._cleanupGesture = () => {
    if (g) { clearTimeout(g.timer); g = null; }
    removeOverlays();
    window.removeEventListener('mousemove', onWinMove);
    window.removeEventListener('mouseup', onWinUp);
  };
}

function bindOverlayInteractions(ov) {
  const S = getStore();
  ov.querySelector('#it-close-btn').onclick = closeTripItinerary;
  ov.querySelector('#it-add-btn').onclick = () => {
    openEditModal({
      day: ui.selectedDay === 'backlog' ? '' : ui.selectedDay,
      startMin: 600,
      endMin: 660
    });
  };
  const undoBtn = ov.querySelector('#it-undo-btn');
  if (undoBtn) undoBtn.onclick = () => performUndo();
  ov.querySelector('#it-import-btn').onclick = openImportExportModal;
  const aiBtn = ov.querySelector('#it-ai-btn'); if (aiBtn) aiBtn.onclick = openItineraryAiModal;
  const manageBtn = ov.querySelector('#it-manage-btn');
  if (manageBtn) manageBtn.onclick = () => S.triggerTripQuickManage?.(ui.trip.id);
  const driveBtn = ov.querySelector('#it-drive-btn');
  if (driveBtn) driveBtn.onclick = () => openDriveQuickModal();
  const txtBtn = ov.querySelector('#it-txt-btn');
  if (txtBtn) txtBtn.onclick = async () => { try { const mod = await import('../pulse-text-bridge.js?v=8.8.0'); mod.openTextBridgeModal(ui.trip, { selectedDay: ui.selectedDay, onApplied: ({ prevSnapshot, count }) => { if (prevSnapshot) pushUndo({ kind: 'bulk', tripId: ui.trip.id, prevItems: prevSnapshot, label: `קליטת ${count} תחנות מטקסט` }); if (ui.open) renderOverlay({ preserveScroll: true }); } }); } catch (err) { toast(`שגיאה בטעינת גשר הטקסט: ${err?.message || err}`, 'rose'); } };
  ov.querySelectorAll('[data-it-leg]').forEach((b) => { b.onclick = () => { ui.legFilter = b.dataset.itLeg || 'all'; renderOverlay({ preserveScroll: false }); }; });
  const dayMapBtn = ov.querySelector('#it-day-map-btn');
  if (dayMapBtn) dayMapBtn.onclick = () => { const stops = S.getTripItems(ui.trip.id).filter((x) => x.day === ui.selectedDay).sort((a, b) => (a.startMin || 0) - (b.startMin || 0)); if (stops.length <= 9) window.open(buildDayGoogleMapsUrl(stops, ui.trip.name), '_blank', 'noopener,noreferrer'); else { const mid = Math.ceil(stops.length / 2); const pickMorn = window.confirm(`ביום זה ${stops.length} תחנות. אישור=בוקר (${mid}), ביטול=אחה״צ (${stops.length - mid + 1})`); window.open(buildDayGoogleMapsUrl(pickMorn ? stops.slice(0, mid) : stops.slice(mid - 1), ui.trip.name), '_blank', 'noopener,noreferrer'); } };
  const closestBtn = ov.querySelector('#it-closest-now-btn');
  if (closestBtn) closestBtn.onclick = () => { if (!navigator.geolocation) { toast('GPS לא נתמך', 'amber'); return; } closestBtn.disabled = true; closestBtn.textContent = '📍 מאתר...'; navigator.geolocation.getCurrentPosition(async (pos) => { const oLat = pos.coords.latitude, oLng = pos.coords.longitude; const cands = S.getTripItems(ui.trip.id).filter((x) => !x.day && hasValidCoords(x.lat, x.lng)).map((x) => ({ ...x, _km: S.haversineKm(oLat, oLng, x.lat, x.lng) })).sort((a, b) => a._km - b._km).slice(0, 6); if (!cands.length) { toast('אין בבלת״ם תחנות עם GPS', 'amber'); closestBtn.disabled = false; closestBtn.textContent = '📍 הכי קרוב אליי עכשיו (GPS)'; return; } const res = await S.edgeFetch?.('/utils/routes-matrix', { method: 'POST', body: { origin: { lat: oLat, lng: oLng }, destinations: cands.map((c) => ({ id: c.id, lat: c.lat, lng: c.lng })) } }, 6500); const rows = (res?.ok && Array.isArray(res.results)) ? res.results : cands.map((c) => ({ id: c.id, distanceMeters: Math.round(c._km * 1000), durationSec: Math.round((c._km < 1.1 ? c._km / 4.5 : c._km / 35) * 3600), mode: c._km < 1.1 ? 'walk' : 'drive' })); for (const r of rows) if (r.id) ui.backlogEtaMap[r.id] = r; renderOverlay({ preserveScroll: true }); toast('📍 הבלת״ם מוין לפי זמן הגעה חי!', 'emerald'); }, () => { toast('לא אושרה גישת GPS', 'amber'); closestBtn.disabled = false; closestBtn.textContent = '📍 הכי קרוב אליי עכשיו (GPS)'; }, { timeout: 6000 }); };
  ov.querySelectorAll('[data-it-sched-now]').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); const it = S.getTripItems(ui.trip.id).find((x) => x.id === b.dataset.itSchedNow); if (!it) return; const now = new Date(); const sMin = Math.max(START_MIN, Math.min(END_MIN - 60, snap15(now.getHours() * 60 + now.getMinutes()))); const undoUid = pushUndo({ kind: 'item', tripId: ui.trip.id, id: it.id, prev: { ...it }, label: `שיבוץ "${it.title}"` }); S.saveItem(ui.trip.id, { ...it, day: S.todayISO(0), startMin: sMin, endMin: Math.min(END_MIN, sMin + 60) }); ui.selectedDay = S.todayISO(0); renderOverlay({ preserveScroll: false }); toast(`✅ "${it.title}" שובץ להיום ב-${S.minToHHMM(sMin)}`, 'emerald', undoAction(undoUid)); }; });

  ov.querySelectorAll('[data-it-view]').forEach((b) => {
    b.onclick = () => {
      ui.view = b.dataset.itView;
      renderOverlay({ preserveScroll: false });
    };
  });

  ov.querySelectorAll('[data-it-day]').forEach((b) => {
    b.onclick = () => {
      ui.selectedDay = b.dataset.itDay;
      renderOverlay({ preserveScroll: false });
      refreshWeatherAndRoutesAsync();
    };
  });

  ov.querySelectorAll('[data-it-wk]').forEach((b) => {
    b.onclick = () => {
      ui.weekOffset += Number(b.dataset.itWk) || 0;
      renderOverlay({ preserveScroll: false });
    };
  });

  ov.querySelectorAll('[data-it-jump-day]').forEach((el) => {
    el.onclick = (e) => {
      e.stopPropagation();
      ui.selectedDay = el.dataset.itJumpDay;
      ui.view = 'day';
      const jumpMin = Number(el.dataset.itJumpMin) || 0;
      renderOverlay({ preserveScroll: false });
      if (jumpMin > 0) {
        const sc = ov.querySelector('#it-scroll');
        if (sc) sc.scrollTop = Math.max(0, Math.round((jumpMin - START_MIN - 45) * DAY_PX_PER_MIN));
      }
    };
  });

  ov.querySelectorAll('[data-it-nav]').forEach((b) => {
    b.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const nid = b.dataset.itNavId || '';
      const item = nid ? S.getTripItems(ui.trip.id).find((x) => x.id === nid) : null;
      if (item && typeof S.openMapsLink === 'function') {
        S.openMapsLink(item, ui.trip, 'auto');
      } else {
        window.open(b.dataset.itNav, '_blank', 'noopener,noreferrer');
      }
    };
  });

  ov.querySelectorAll('[data-it-edit]').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      const it = S.getTripItems(ui.trip.id).find((x) => x.id === b.dataset.itEdit);
      if (it) openEditModal(it);
    };
  });

  ov.querySelectorAll('[data-it-tap-block]').forEach((el) => {
    el.onclick = () => {
      const it = S.getTripItems(ui.trip.id).find((x) => x.id === el.dataset.itTapBlock);
      if (it) openBlockActionModal(it);
    };
  });

  bindCanvasGestures(ov);
}

// =========================================================================
// Quick Block Action Modal
// =========================================================================
function openBlockActionModal(item) {
  const S = getStore();
  closeModal();
  const trip = ui.trip;
  const days = S.getTripDays(trip);
  const navUrl = S.buildMapsLink(item, trip.name);

  const israel = Boolean(S.isIsraelTrip?.(trip));
  const spentSummary = getLinkedExpensesSummaryForStop(trip.id, item.id);
  const bd = document.createElement('div');
  bd.id = 'pd-it-modal';
  bd.className = 'it-modal-bd';
  bd.setAttribute('data-v82-flex-stage', '1');
  bd.innerHTML = `
    <div class="it-modal-card">
      <div class="it-modal-hdr">
        <div style="min-width:0;flex:1">
          <h3 style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${S.escHtml(item.title)}</h3>
          <div style="font-size:12px;color:var(--it-muted);margin-top:2px">
            ${item.day
              ? `${S.escHtml(S.formatDayShort(item.day))} • <bdi dir="ltr">${S.minToHHMM(item.startMin)}–${S.minToHHMM(item.endMin)}</bdi> (${formatDurationHe(item.endMin - item.startMin)})`
              : '🎲 בלת״ם (ללא שעה)'}
          </div>
        </div>
        <button type="button" class="it-btn ghost sm" id="it-act-close">✕</button>
      </div>

      <div class="it-modal-body">
        ${item.note ? `<div style="font-size:13px;line-height:1.45;background:var(--it-surface-2);padding:9px 11px;border-radius:12px">📝 ${S.escHtml(item.note)}</div>` : ''}
        ${spentSummary.count > 0 ? `<div class="it-spent-pill"><span>💸 הוצאו בתחנה זו (${spentSummary.count})</span><strong style="direction:ltr;unicode-bidi:embed">${S.escHtml(spentSummary.text)}</strong></div>` : ''}

        ${navUrl ? (israel
          ? `<div class="it-nav-pair">
               <button type="button" class="it-btn it-nav-waze-btn" id="it-act-nav-waze">🚗 נווט ב-Waze</button>
               <button type="button" class="it-btn ghost" id="it-act-nav-gmaps">📍 Maps</button>
             </div>`
          : `<div class="it-nav-pair">
               <button type="button" class="it-btn primary" id="it-act-nav-gmaps">📍 Google Maps</button>
               <button type="button" class="it-btn ghost" id="it-act-nav-waze">🚗 Waze</button>
             </div>`) : ''}

        <div style="display:flex;gap:6px">
          <button type="button" class="it-btn ${item.done ? 'ghost' : 'ok'} sm" style="flex:1" id="it-act-done">${item.done ? '↩️ בטל בוצע' : '✓ בוצע'}</button>
          <button type="button" class="it-btn ghost sm" style="flex:1" id="it-act-edit">✏️ ערוך</button>
          <button type="button" class="it-btn ghost sm" style="flex:1" id="it-act-exp">💸 הוצאה</button>
        </div>
        ${item.placeId ? `<div style="display:flex;flex-direction:column;gap:5px"><button type="button" class="it-btn ghost sm" id="it-act-hours" style="width:100%">🕒 פתוח עכשיו? (בדיקה לפי דרישה)</button><div id="it-act-hours-box" style="display:none;font-size:12px;padding:8px 10px;border-radius:10px;background:var(--it-surface-2);line-height:1.45"></div></div>` : ''}

        ${item.day ? `
          <div>
            <span class="it-lbl">הזזה ושינוי אורך מהיר</span>
            <div class="it-chip-row">
              <button type="button" class="it-chip" data-it-shift="-30">−30 דק׳</button>
              <button type="button" class="it-chip" data-it-shift="30">+30 דק׳</button>
              <button type="button" class="it-chip" data-it-shift="60">+שעה</button>
              <button type="button" class="it-chip" data-it-dur="15">+15 דק׳ אורך</button>
              <button type="button" class="it-chip" data-it-dur="30">+30 דק׳ אורך</button>
              ${(item.endMin - item.startMin) > 15 ? '<button type="button" class="it-chip" data-it-dur="-15">−15 דק׳ אורך</button>' : ''}
            </div>
          </div>
        ` : ''}

        <div>
          <span class="it-lbl">העבר ליום אחר</span>
          <div class="it-chip-row">
            ${days.map((d) => `<button type="button" class="it-chip ${item.day === d ? 'active' : ''}" data-it-move-day="${d}">${S.escHtml(S.formatDayShort(d))}</button>`).join('')}
            <button type="button" class="it-chip ${!item.day ? 'active' : ''}" data-it-move-day="">🎲 בלת״ם</button>
          </div>
        </div>
      </div>

      <div class="it-modal-foot">
        <button type="button" class="it-btn danger sm" id="it-act-del" style="width:100%">🗑️ מחק תחנה</button>
      </div>
    </div>
  `;

  const openedAt = Date.now();
  bd.onclick = (e) => { if (e.target === bd && (Date.now() - openedAt) > 320) closeModal(); };
  bd.querySelector('#it-act-close').onclick = closeModal;

  const gmapsBtn = bd.querySelector('#it-act-nav-gmaps');
  if (gmapsBtn) gmapsBtn.onclick = () => { S.openMapsLink ? S.openMapsLink(item, trip, 'gmaps') : window.open(navUrl, '_blank', 'noopener,noreferrer'); };
  const wazeBtn = bd.querySelector('#it-act-nav-waze');
  if (wazeBtn) wazeBtn.onclick = () => { S.openMapsLink ? S.openMapsLink(item, trip, 'waze') : window.open(navUrl, '_blank', 'noopener,noreferrer'); };

  bd.querySelector('#it-act-done').onclick = () => {
    const undoUid = pushUndo({ kind: 'item', tripId: trip.id, id: item.id, prev: { ...item }, label: `סטטוס "${item.title}"` });
    S.saveItem(trip.id, { ...item, done: !item.done });
    haptic(10);
    closeModal();
    toast(!item.done ? `✓ "${item.title}" בוצע` : `בוטל סימון "${item.title}"`, 'indigo', undoAction(undoUid));
  };

  bd.querySelector('#it-act-edit').onclick = () => { closeModal(); openEditModal(item); };
  const hoursBtn = bd.querySelector('#it-act-hours');
  if (hoursBtn && item.placeId) hoursBtn.onclick = async () => { hoursBtn.disabled = true; hoursBtn.textContent = '🕒 בודק...'; const box = bd.querySelector('#it-act-hours-box'); const res = await S.edgeFetch?.(`/utils/place-hours?placeId=${encodeURIComponent(item.placeId)}`, {}, 5500); if (res?.ok && (res.openNow !== null || res.weekdayDescriptions?.length)) { const b = res.openNow === true ? '🟢 פתוח עכשיו' : (res.openNow === false ? '🔴 סגור כרגע' : '🕒 שעות פתיחה'); box.innerHTML = `<strong>${b}</strong>${(res.weekdayDescriptions || []).slice(0, 7).map((l) => `<div>${S.escHtml(l)}</div>`).join('')}`; box.style.display = 'block'; hoursBtn.textContent = b; } else { box.textContent = 'לא ניתן לשלוף שעות פתיחה כרגע.'; box.style.display = 'block'; hoursBtn.disabled = false; hoursBtn.textContent = '🕒 נסה שוב'; } };

  bd.querySelector('#it-act-exp').onclick = () => {
    closeModal();
    closeTripItinerary();
    triggerExpenseForStop(trip, item);
  };

  bd.querySelectorAll('[data-it-shift]').forEach((b) => {
    b.onclick = () => {
      const delta = Number(b.dataset.itShift) || 0;
      const dur = item.endMin - item.startMin;
      const ns = Math.max(START_MIN, Math.min(END_MIN - dur, item.startMin + delta));
      if (ns === item.startMin) { closeModal(); return; }
      const undoUid = pushUndo({ kind: 'item', tripId: trip.id, id: item.id, prev: { ...item }, label: `הזזת "${item.title}"` });
      S.saveItem(trip.id, { ...item, startMin: ns, endMin: ns + dur });
      haptic(8);
      closeModal();
      toast(`הוזז ל-${S.minToHHMM(ns)}–${S.minToHHMM(ns + dur)}`, 'indigo', undoAction(undoUid));
    };
  });

  bd.querySelectorAll('[data-it-dur]').forEach((b) => {
    b.onclick = () => {
      const add = Number(b.dataset.itDur) || 0;
      const ne = Math.max(item.startMin + 15, Math.min(END_MIN, item.endMin + add));
      if (ne === item.endMin) { closeModal(); return; }
      const undoUid = pushUndo({ kind: 'item', tripId: trip.id, id: item.id, prev: { ...item }, label: `שינוי אורך "${item.title}"` });
      S.saveItem(trip.id, { ...item, endMin: ne });
      haptic(8);
      closeModal();
      toast(`${add < 0 ? 'קוצר' : 'הוארך'} ל-${formatDurationHe(ne - item.startMin)} (עד ${S.minToHHMM(ne)})`, 'indigo', undoAction(undoUid));
    };
  });

  bd.querySelectorAll('[data-it-move-day]').forEach((b) => {
    b.onclick = () => {
      const nextDay = b.dataset.itMoveDay;
      if (nextDay === item.day) return;
      const startMin = nextDay ? (item.startMin || 600) : 0;
      const endMin = nextDay ? (item.endMin > startMin ? item.endMin : Math.min(END_MIN, startMin + 60)) : 0;
      const undoUid = pushUndo({ kind: 'item', tripId: trip.id, id: item.id, prev: { ...item }, label: `העברת "${item.title}"` });
      S.saveItem(trip.id, { ...item, day: nextDay, startMin, endMin });
      ui.selectedDay = nextDay || 'backlog';
      haptic(10);
      closeModal();
      toast(nextDay ? `הועבר ל-${S.formatDayShort(nextDay)}` : 'הועבר לבלת״ם 🎲', 'indigo', undoAction(undoUid));
    };
  });

  bd.querySelector('#it-act-del').onclick = () => {
    const undoUid = pushUndo({ kind: 'item', tripId: trip.id, id: item.id, prev: { ...item }, label: `מחיקת "${item.title}"` });
    const backup = S.deleteItem(trip.id, item.id);
    closeModal();
    if (backup) {
      toast(`"${backup.title}" נמחק מהלו״ז`, 'dark', undoAction(undoUid));
    } else {
      ui.undoStack = ui.undoStack.filter((x) => x.uid !== undoUid);
    }
  };

  document.body.appendChild(bd);
  syncVisualViewport();
  window.app?._v82SyncViewport?.();
}

// =========================================================================
// Add / Edit Modal (Top-Anchored Above iOS Keyboard + Smart Maps Paste)
// =========================================================================
function openEditModal(draft = {}) {
  const S = getStore();
  closeModal();
  const trip = ui.trip;
  const days = S.getTripDays(trip);
  const isEdit = Boolean(draft.id);

  let day = draft.day !== undefined ? draft.day : (ui.selectedDay === 'backlog' ? '' : ui.selectedDay);
  if (day && !days.includes(day)) day = days[0];
  let startMin = Number.isFinite(Number(draft.startMin)) && Number(draft.startMin) >= START_MIN ? Number(draft.startMin) : 600;
  let endMin = Number.isFinite(Number(draft.endMin)) && Number(draft.endMin) > startMin ? Number(draft.endMin) : Math.min(END_MIN, startMin + 60);
  let color = S.COLORS.includes(draft.color) ? draft.color : 'indigo';

  const bd = document.createElement('div');
  bd.id = 'pd-it-modal';
  bd.className = 'it-modal-bd';
  bd.setAttribute('data-v82-flex-stage', '1');
  bd.innerHTML = `
    <form class="it-modal-card" id="it-edit-form">
      <div class="it-modal-hdr">
        <h3>${isEdit ? '✏️ עריכת תחנה' : '➕ תחנה חדשה בלו״ז'}</h3>
        <button type="button" class="it-btn ghost sm" id="it-ed-close">✕</button>
      </div>

      <div class="it-modal-body">
        <div>
          <label class="it-lbl">שם מקום / פעילות</label>
          <div class="it-title-row">
            <input type="text" class="it-inp" id="it-f-title" value="${S.escHtml(draft.title || '')}" placeholder="למשל: Red Pepper או אגם המלח" autocomplete="off" enterkeyhint="done" required />
            <button type="button" class="it-paste-btn" id="it-f-search" title="חפש מקום ב-Google Places" style="min-width:44px">🔍</button>
            <button type="button" class="it-paste-btn" id="it-f-paste" title="הדבק מ-Google Maps">📋</button>
          </div>
          <div id="it-f-search-hits" class="it-search-results"></div>
          <div id="it-f-maps-hint" style="font-size:11px;color:#059669;font-weight:800;margin-top:3px;display:${draft.mapUrl || hasValidCoords(draft.lat, draft.lng) ? 'block' : 'none'}">📍 מיקום / קישור Google Maps מחובר</div>
        </div>

        <div>
          <label class="it-lbl">יום</label>
          <select class="it-sel" id="it-f-day">
            ${days.map((d) => `<option value="${d}" ${day === d ? 'selected' : ''}>${S.escHtml(S.formatDayShort(d))}</option>`).join('')}
            <option value="" ${!day ? 'selected' : ''}>🎲 בלת״ם (ללא שעה)</option>
          </select>
        </div>

        <div id="it-f-time-section" style="display:${day ? 'flex' : 'none'};flex-direction:column;gap:8px">
          <div class="it-row-2">
            <div>
              <label class="it-lbl">התחלה</label>
              <input type="time" class="it-inp" id="it-f-start" value="${minToTimeInput(startMin)}" dir="ltr" />
            </div>
            <div>
              <label class="it-lbl">סיום</label>
              <input type="time" class="it-inp" id="it-f-end" value="${minToTimeInput(endMin)}" dir="ltr" />
            </div>
          </div>

          <div class="it-chip-row it-dur-row" id="it-f-durs">
            ${[
              [30, '30 דק׳'],
              [60, 'שעה'],
              [90, '1.5 ש׳'],
              [120, 'שעתיים'],
              [180, '3 שעות']
            ].map(([m, lbl]) => `<button type="button" class="it-chip ${(endMin - startMin) === m ? 'active' : ''}" data-dur-min="${m}">${lbl}</button>`).join('')}
          </div>
        </div>

        <div>
          <label class="it-lbl">צבע</label>
          <div class="it-color-row" id="it-f-colors">
            ${S.COLORS.map((c) => `<button type="button" class="it-color-dot ${c === color ? 'active' : ''}" data-col="${c}" style="background:${COLOR_META[c].bar}" aria-label="${COLOR_META[c].label}"></button>`).join('')}
          </div>
        </div>

        <div>
          <label class="it-lbl">קישור Google Maps (אופציונלי — ריק = חיפוש אוטומטי)</label>
          <input type="url" class="it-inp" id="it-f-map" value="${S.escHtml(draft.mapUrl || '')}" placeholder="https://maps.app.goo.gl/..." dir="ltr" enterkeyhint="done" />
        </div>

        <div>
          <label class="it-lbl">הערה קצרה (אופציונלי)</label>
          <input type="text" class="it-inp" id="it-f-note" value="${S.escHtml(draft.note || '')}" placeholder="חניה, מה להזמין, טלפון..." enterkeyhint="done" />
        </div>
      </div>

      <div class="it-modal-foot">
        <button type="submit" class="it-btn ok">💾 שמור בלו״ז</button>
      </div>
    </form>
  `;

  const openedAt = Date.now();
  bd.onclick = (e) => { if (e.target === bd && (Date.now() - openedAt) > 320) closeModal(); };
  bd.querySelector('#it-ed-close').onclick = closeModal;

  const titleInp = bd.querySelector('#it-f-title');
  const mapInp = bd.querySelector('#it-f-map');
  const mapHint = bd.querySelector('#it-f-maps-hint');
  const daySel = bd.querySelector('#it-f-day');
  const timeSec = bd.querySelector('#it-f-time-section');
  const startInp = bd.querySelector('#it-f-start');
  const endInp = bd.querySelector('#it-f-end');

  function syncDurChips() {
    const s = timeInputToMin(startInp.value, false);
    const e = timeInputToMin(endInp.value, true);
    const diff = (s !== null && e !== null) ? (e - s) : 0;
    bd.querySelectorAll('#it-f-durs [data-dur-min]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.durMin) === diff);
    });
  }

  const noteInp = bd.querySelector('#it-f-note');
  const hitsBox = bd.querySelector('#it-f-search-hits');
  const validDraftCoords = hasValidCoords(draft.lat, draft.lng);
  let selLat = validDraftCoords ? Number(draft.lat) : null;
  let selLng = validDraftCoords ? Number(draft.lng) : null;
  let selPlaceId = String(draft.placeId || ''), selPlaceType = String(draft.placeType || ''), searchDebounce = null;
  let lockedPlaceTitle = selPlaceId ? String(draft.title || '').trim() : '';
  let lastInputLen = String(draft.title || '').length;
  let searchSeq = 0;

  const renderPlaceHits = (places) => {
    hitsBox.innerHTML = places.map((p, idx) => `<button type="button" class="it-search-hit" data-hit-idx="${idx}"><strong>📍 ${S.escHtml(p.name)}</strong><span>${S.escHtml(p.address || p.primaryType || '')}</span></button>`).join('');
    hitsBox.querySelectorAll('[data-hit-idx]').forEach((hb) => {
      hb.onclick = () => {
        const p = places[Number(hb.dataset.hitIdx)];
        if (!p) return;
        titleInp.value = p.name;
        lastInputLen = p.name.length;
        lockedPlaceTitle = p.name;
        if (p.googleMapsUri) mapInp.value = p.googleMapsUri;
        if (hasValidCoords(p.lat, p.lng)) { selLat = Number(p.lat); selLng = Number(p.lng); }
        selPlaceId = p.placeId || '';
        selPlaceType = p.primaryType || '';
        if (/(restaurant|food|cafe|bar|bakery)/i.test(selPlaceType)) color = 'amber';
        else if (/(shop|store|mall)/i.test(selPlaceType)) color = 'rose';
        else if (/(winery|museum|park|beach|attraction)/i.test(selPlaceType)) color = 'emerald';
        else if (/(hotel|lodging|airport|parking)/i.test(selPlaceType)) color = 'slate';
        bd.querySelectorAll('#it-f-colors [data-col]').forEach((x) => x.classList.toggle('active', x.dataset.col === color));
        mapHint.style.display = 'block';
        hitsBox.innerHTML = '';
        toast(`📍 נבחר: ${p.name}`, 'emerald');
      };
    });
  };

  const formatPlacesErrMsg = (res, q) => {
    const r = String(res?.reason || res?.error || '');
    if (r === 'burst_limit_10m_exceeded') {
      const waitSec = Number(res?.retryAfterSec) || 60;
      const waitTxt = waitSec >= 60 ? `${Math.ceil(waitSec / 60)} דק׳` : `${waitSec} שנ׳`;
      return `⏳ הגעת זמנית לבלם הבטיחות של החיפוש — נסה שוב בעוד כ-${waitTxt} (או הדבק קישור מ-Maps ב-📋).`;
    }
    if (r === 'monthly_sku_cap_reached' || r === 'google_daily_quota_429') {
      return '🛡️ מכסת החינם (₪0) ל-Places הושגה זמנית — אפשר להדביק קישור ישירות מ-Maps ב-📋.';
    }
    if (r === 'api_key_not_configured' || r === 'kill_switch_enabled' || r === 'edge_not_configured') {
      return '⚙️ מפתח Google Maps או שער Edge אינם זמינים כרגע.';
    }
    if (r === 'network_error') return '📡 אין קליטה לחיפוש Google Places כרגע.';
    return `לא נמצאו תוצאות עבור "${S.escHtml(q)}" — נסה רחוב+עיר (למשל "הגלבוע 6, קרית ים") או הדבק מ-Maps ב-📋.`;
  };

  const runPlaceSearch = async (manualTrigger = false) => {
    const q = titleInp.value.trim();
    const compactLen = q.replace(/\s+/g, '').length;
    if (manualTrigger ? compactLen < 2 : compactLen < 4) {
      if (manualTrigger) toast('הקלד לפחות 2 תווים 🔍', 'amber');
      return;
    }
    const cityHint = getSmartCityHint(q, trip);
    const centroid = getTripGeoCentroid(trip?.id);
    const cacheKey = `${q.toLowerCase()}|${cityHint.toLowerCase()}|${centroid ? `${centroid.lat.toFixed(2)},${centroid.lng.toFixed(2)}` : ''}`;

    if (SESSION_PLACE_CACHE.has(cacheKey)) {
      const cachedPlaces = SESSION_PLACE_CACHE.get(cacheKey);
      if (cachedPlaces.length) renderPlaceHits(cachedPlaces);
      else if (manualTrigger) hitsBox.innerHTML = `<div style="font-size:11.5px;color:var(--it-muted)">${formatPlacesErrMsg({ ok: true }, q)}</div>`;
      return;
    }

    const mySeq = ++searchSeq;
    const sBtn = bd.querySelector('#it-f-search');
    if (sBtn) sBtn.textContent = '⏳';
    const res = await S.edgeFetch?.('/utils/search-place', {
      method: 'POST',
      body: {
        query: q,
        cityHint,
        ...(centroid ? { lat: centroid.lat, lng: centroid.lng } : {}),
        limit: 4
      }
    }, 5500);
    if (mySeq !== searchSeq) return;
    if (sBtn) sBtn.textContent = '🔍';

    if (!res?.ok) {
      if (manualTrigger || res?.reason === 'burst_limit_10m_exceeded') {
        hitsBox.innerHTML = `<div style="font-size:11.5px;color:var(--it-muted)">${formatPlacesErrMsg(res, q)}</div>`;
      }
      return;
    }
    const places = Array.isArray(res.places) ? res.places : [];
    if (SESSION_PLACE_CACHE.size >= 80) {
      SESSION_PLACE_CACHE.delete(SESSION_PLACE_CACHE.keys().next().value);
    }
    SESSION_PLACE_CACHE.set(cacheKey, places);
    if (!places.length) {
      if (manualTrigger) hitsBox.innerHTML = `<div style="font-size:11.5px;color:var(--it-muted)">${formatPlacesErrMsg(res, q)}</div>`;
      else hitsBox.innerHTML = '';
      return;
    }
    renderPlaceHits(places);
  };

  bd.querySelector('#it-f-search').onclick = () => {
    if (searchDebounce) { clearTimeout(searchDebounce); searchDebounce = null; }
    runPlaceSearch(true);
  };
  titleInp.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && !selPlaceId && titleInp.value.trim().length >= 2) {
      ev.preventDefault();
      if (searchDebounce) { clearTimeout(searchDebounce); searchDebounce = null; }
      runPlaceSearch(true);
    }
  });
  titleInp.addEventListener('input', () => {
    if (searchDebounce) { clearTimeout(searchDebounce); searchDebounce = null; }
    const val = titleInp.value;
    const trimmed = val.trim();
    const isDeleting = val.length < lastInputLen;
    lastInputLen = val.length;

    // Post-selection lock: editing notes/suffix after picking a place never fires extra Places calls
    if (selPlaceId && lockedPlaceTitle) {
      const stillMatches = trimmed.toLowerCase().startsWith(lockedPlaceTitle.toLowerCase().slice(0, Math.min(4, lockedPlaceTitle.length)));
      if (stillMatches && trimmed.length >= Math.max(3, Math.floor(lockedPlaceTitle.length * 0.5))) {
        hitsBox.innerHTML = '';
        return;
      }
      // User substantially replaced the name -> unlock auto-search
      lockedPlaceTitle = '';
      selPlaceId = '';
    }

    const compactLen = trimmed.replace(/\s+/g, '').length;
    if (compactLen < 4) {
      hitsBox.innerHTML = '';
      return;
    }
    // Backspace suppression: wait 2200ms while deleting vs 1250ms while typing forward
    const waitMs = isDeleting ? 2200 : 1250;
    searchDebounce = setTimeout(() => {
      searchDebounce = null;
      runPlaceSearch(false);
    }, waitMs);
  });

  function applyMapsParse(rawText) {
    const parsed = S.parseMapsClipboardText(rawText);
    if (parsed.mapUrl) {
      mapInp.value = parsed.mapUrl;
      mapHint.style.display = 'block';
    }
    if (parsed.title) {
      titleInp.value = parsed.title;
    }
    if (parsed.note && noteInp && !noteInp.value.trim()) {
      noteInp.value = parsed.note;
    }
    if (parsed.mapUrl || parsed.title) {
      toast(parsed.mapUrl ? '📍 מיקום וקישור מ-Maps נקלטו!' : '📋 הודבק מהלוח', 'emerald');
    }
  }

  titleInp.addEventListener('paste', (e) => {
    const pasted = e.clipboardData?.getData('text') || '';
    if (/https?:\/\//i.test(pasted)) {
      e.preventDefault();
      applyMapsParse(pasted);
    }
  });

  bd.querySelector('#it-f-paste').onclick = async () => {
    try {
      if (navigator.clipboard?.readText) {
        const txt = await navigator.clipboard.readText();
        if (txt && txt.trim()) { applyMapsParse(txt); return; }
      }
      toast('הדבק ישירות לשדה השם או לקישור המפה 📋', 'amber');
      titleInp.focus();
    } catch {
      toast('הדבק ישירות בשדה השם (iOS חסם גישה אוטומטית ללוח)', 'amber');
      titleInp.focus();
    }
  };

  mapInp.addEventListener('input', () => {
    mapHint.style.display = S.safeUrl(mapInp.value) ? 'block' : 'none';
  });

  daySel.onchange = () => {
    day = daySel.value;
    timeSec.style.display = day ? 'flex' : 'none';
  };

  startInp.onchange = () => {
    const s = timeInputToMin(startInp.value, false);
    const e = timeInputToMin(endInp.value, true);
    if (s !== null && (e === null || e <= s)) {
      endInp.value = minToTimeInput(Math.min(END_MIN, s + 60));
    }
    syncDurChips();
  };
  endInp.onchange = syncDurChips;

  bd.querySelectorAll('#it-f-durs [data-dur-min]').forEach((b) => {
    b.onclick = () => {
      const dur = Number(b.dataset.durMin) || 60;
      const s = timeInputToMin(startInp.value, false) ?? 600;
      endInp.value = minToTimeInput(Math.min(END_MIN, s + dur));
      syncDurChips();
      haptic(6);
    };
  });

  bd.querySelectorAll('#it-f-colors [data-col]').forEach((b) => {
    b.onclick = () => {
      color = b.dataset.col;
      bd.querySelectorAll('#it-f-colors [data-col]').forEach((x) => x.classList.toggle('active', x === b));
    };
  });

  bd.querySelector('#it-edit-form').onsubmit = (e) => {
    e.preventDefault();
    const title = titleInp.value.trim();
    if (!title) { titleInp.focus(); return; }
    const selDay = daySel.value;
    const sMin = selDay ? (timeInputToMin(startInp.value, false) ?? 600) : 0;
    const eMin = selDay ? Math.max(sMin + 15, Math.min(END_MIN, timeInputToMin(endInp.value, true) ?? (sMin + 60))) : 0;

    const prevItem = isEdit
      ? (S.getTripItems(trip.id).find((x) => x.id === draft.id) || draft)
      : null;
    ui.selectedDay = selDay || 'backlog';
    let undoUid = null;
    if (isEdit && prevItem) {
      undoUid = pushUndo({ kind: 'item', tripId: trip.id, id: draft.id, prev: { ...prevItem }, label: `עריכת "${prevItem.title || title}"` });
    }
    const saved = S.saveItem(trip.id, {
      ...(isEdit ? draft : {}),
      title,
      day: selDay,
      startMin: sMin,
      endMin: eMin,
      color, mapUrl: S.safeUrl(mapInp.value), note: bd.querySelector('#it-f-note').value.trim(),
      ...(selLat !== null && selLng !== null ? { lat: selLat, lng: selLng } : {}),
      ...(selPlaceId ? { placeId: selPlaceId } : {}),
      ...(selPlaceType ? { placeType: selPlaceType } : {})
    });
    if (!saved && undoUid) {
      ui.undoStack = ui.undoStack.filter((x) => x.uid !== undoUid);
      undoUid = null;
    } else if (saved && !isEdit) {
      undoUid = pushUndo({ kind: 'item', tripId: trip.id, id: saved.id, prev: null, label: `הוספת "${saved.title}"` });
      if (ui.open) renderOverlay({ preserveScroll: true });
    }

    haptic(12);
    closeModal();
    toast(isEdit ? '✅ התחנה עודכנה' : `✅ נוסף ללו״ז: ${title}`, 'emerald', undoAction(undoUid));
  };

  document.body.appendChild(bd);
  syncVisualViewport();
  window.app?._v82SyncViewport?.();
  if (!draft.title) setTimeout(() => titleInp.focus({ preventScroll: true }), 40);
}

// =========================================================================
// JSON Import / Export Modal
// =========================================================================
function openItineraryAiModal() {
  const S = getStore(); closeModal(); const trip = ui.trip; if (!trip || !S) return;
  const bd = document.createElement('div'); bd.id = 'pd-it-modal'; bd.className = 'it-modal-bd'; bd.setAttribute('data-v82-flex-stage', '1');
  bd.innerHTML = `<div class="it-modal-card"><div class="it-modal-hdr"><h3>✨ עוזר AI ללו״ז (${S.escHtml(trip.name)})</h3><button type="button" class="it-btn ghost sm" id="it-ai-close">✕</button></div><div class="it-modal-body"><div class="it-chip-row"><button type="button" class="it-chip" data-ai-q="אחרנו ב-30 דקות — דחה את התחנות הבאות היום בהתאם">🕒 אחרנו 30 דק׳</button><button type="button" class="it-chip" data-ai-q="שבץ מסעדה קרובה מהבלת״ם לצהריים/ערב בשעה הפנויה הבאה">🍽️ אוכל מהבלת״ם</button><button type="button" class="it-chip" data-ai-q="סדר את תחנות היום בסדר גאוגרפי והגיוני">🗺️ סדר מסלול</button><button type="button" class="it-chip" data-ai-q="הצע חלופה מקורה לגשם היום">🌦️ חלופה לגשם</button></div><textarea class="it-ta" id="it-ai-input" rows="3" placeholder="כתוב מה לשנות בלו״ז..."></textarea><div id="it-ai-preview" style="display:none;flex-direction:column;gap:6px;padding:10px;border-radius:12px;background:var(--it-surface-2);font-size:12.5px"></div></div><div class="it-modal-foot"><button type="button" class="it-btn primary" id="it-ai-run">✨ הצע שינוי (Diff)</button><button type="button" class="it-btn ok" id="it-ai-apply" style="display:none">✅ החל שינויים</button></div></div>`;
  const openedAt = Date.now(); bd.onclick = (e) => { if (e.target === bd && (Date.now() - openedAt) > 320) closeModal(); }; bd.querySelector('#it-ai-close').onclick = closeModal;
  const inp = bd.querySelector('#it-ai-input'), prevBox = bd.querySelector('#it-ai-preview'), runBtn = bd.querySelector('#it-ai-run'), applyBtn = bd.querySelector('#it-ai-apply');
  let pendingOps = null;
  const runCmd = async () => {
    const instruction = inp.value.trim(); if (!instruction) { toast('הקלד הנחיה ✨', 'amber'); return; }
    runBtn.disabled = true; runBtn.textContent = '✨ חושב...'; prevBox.style.display = 'none'; applyBtn.style.display = 'none'; pendingOps = null;
    const res = await S.edgeFetch?.('/ai/itinerary-command', { method: 'POST', body: { instruction, day: ui.selectedDay === 'backlog' ? S.todayISO(0) : ui.selectedDay, trip: { id: trip.id, name: trip.name, baseCity: trip.baseCity || '' }, items: S.getTripItems(trip.id) } }, 9500);
    runBtn.disabled = false; runBtn.textContent = '✨ הצע שינוי (Diff)';
    if (!res?.ok || !Array.isArray(res.ops) || !res.ops.length) { toast('לא התקבלו שינויים מ-AI (ודא Edge v7.9.22)', 'amber'); return; }
    pendingOps = res.ops;
    prevBox.innerHTML = `<div style="font-weight:900;color:var(--it-accent)">${S.escHtml(res.summaryHe || 'תצוגה מקדימה:')}</div>${res.ops.map((o) => `<div>${o.op === 'add' ? '➕' : (o.op === 'delete' ? '🗑️' : '✏️')} <strong>${S.escHtml(o.title || o.id)}</strong></div>`).join('')}`;
    prevBox.style.display = 'flex'; applyBtn.style.display = 'inline-flex';
  };
  bd.querySelectorAll('[data-ai-q]').forEach((b) => { b.onclick = () => { inp.value = b.dataset.aiQ || ''; runCmd(); }; });
  runBtn.onclick = runCmd;
  applyBtn.onclick = () => {
    if (!pendingOps?.length) return;
    const prevItems = S.getTripItems(trip.id).map((x) => ({ ...x }));
    const undoUid = pushUndo({ kind: 'bulk', tripId: trip.id, prevItems, label: 'שינויי AI בלו״ז' });
    for (const o of pendingOps) { if (o.op === 'delete' && o.id) S.deleteItem(trip.id, o.id); else if (o.op === 'update' && o.id) { const cur = S.getTripItems(trip.id).find((x) => x.id === o.id); if (cur) { const patch = { ...cur }; if (o.day !== undefined && o.day !== null) patch.day = o.day; if (Number.isFinite(Number(o.startMin)) && Number(o.startMin) >= 0 && (o.startMin > 0 || patch.day === '')) patch.startMin = Number(o.startMin); if (Number.isFinite(Number(o.endMin)) && Number(o.endMin) > 0) patch.endMin = Number(o.endMin); if (typeof o.title === 'string' && o.title.trim()) patch.title = o.title.trim(); if (typeof o.note === 'string' && o.note.trim()) patch.note = o.note.trim(); if (['indigo', 'teal', 'amber', 'emerald', 'rose', 'slate'].includes(o.color)) patch.color = o.color; S.saveItem(trip.id, { ...patch, id: cur.id }); } } else if (o.op === 'add' && o.title) S.saveItem(trip.id, { ...o, id: undefined }); }
    haptic(12); closeModal(); if (ui.open) renderOverlay({ preserveScroll: true }); toast(`✨ הוחלו ${pendingOps.length} שינויי AI!`, 'emerald', undoAction(undoUid));
  };
  document.body.appendChild(bd); syncVisualViewport(); window.app?._v82SyncViewport?.();
}
function openDriveQuickModal() {
  const S = getStore();
  closeModal();
  const trip = (ui.trip && window.app?.tripsMap?.[ui.trip.id]) || ui.trip;
  if (!trip || !S) return;
  if (!trip.sheetId) {
    if (typeof window.app?.autoCreateTripDriveSheet === 'function') {
      window.app.autoCreateTripDriveSheet(trip);
    } else if (typeof window.app?.ensureTravelUILoaded === 'function') {
      window.app.ensureTravelUILoaded().then(() => window.app?.autoCreateTripDriveSheet?.(trip)).catch(() => {});
    }
    return;
  }
  const sheetUrl = trip.sheetUrl || `https://docs.google.com/spreadsheets/d/${trip.sheetId}/edit`;
  const lastStr = ui.lastSyncTs ? new Date(ui.lastSyncTs).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }) : 'עכשיו';
  const bd = document.createElement('div');
  bd.id = 'pd-it-modal';
  bd.className = 'it-modal-bd';
  bd.setAttribute('data-v82-flex-stage', '1');
  bd.innerHTML = `
    <div class="it-modal-card">
      <div class="it-modal-hdr">
        <h3>📊 סנכרון Google Drive פעיל</h3>
        <button type="button" class="it-btn ghost sm" id="it-drv-close">✕</button>
      </div>
      <div class="it-modal-body">
        <div style="font-size:12.5px;line-height:1.45;color:var(--it-muted)">
          הטיול <strong>${S.escHtml(trip.name)}</strong> מחובר אוטומטית לגיליון בדרייב (מיזוג דו-כיווני ברמת שורה + העשרת Google Maps).<br/>
          סנכרון אחרון: <strong dir="ltr">${S.escHtml(lastStr)}</strong>
        </div>
        <button type="button" class="it-btn ok" id="it-drv-open" style="width:100%">📊 פתח גיליון בדרייב ↗</button>
        <button type="button" class="it-btn primary" id="it-drv-merge" style="width:100%">🔄 סנכרן עכשיו (מיזוג דו-כיווני)</button>
      </div>
    </div>
  `;
  const openedAt = Date.now();
  bd.onclick = (e) => { if (e.target === bd && (Date.now() - openedAt) > 260) closeModal(); };
  bd.querySelector('#it-drv-close').onclick = closeModal;
  bd.querySelector('#it-drv-open').onclick = () => { closeModal(); window.open(sheetUrl, '_blank', 'noopener,noreferrer'); };
  bd.querySelector('#it-drv-merge').onclick = () => { closeModal(); syncFromGoogleSheetIfLinked({ manual: true, mode: 'merge' }); };
  document.body.appendChild(bd);
  syncVisualViewport();
  window.app?._v82SyncViewport?.();
}

function openImportExportModal() {
  const S = getStore();
  closeModal();
  const trip = ui.trip;
  const current = S.getTripItems(trip.id);

  const bd = document.createElement('div');
  bd.id = 'pd-it-modal';
  bd.className = 'it-modal-bd';
  bd.setAttribute('data-v82-flex-stage', '1');
  bd.innerHTML = `
    <div class="it-modal-card">
      <div class="it-modal-hdr">
        <h3>📥 ייבוא / גיבוי לו״ז (JSON)</h3>
        <button type="button" class="it-btn ghost sm" id="it-imp-close">✕</button>
      </div>
      <div class="it-modal-body">
        <div style="font-size:12px;color:var(--it-muted);line-height:1.45">
          הדבק כאן JSON של תחנות (מ-Gemini או מגיבוי) לטעינה מיידית וסנכרון בין רונן לעדי.
        </div>
        <textarea class="it-ta" id="it-imp-box" rows="6" dir="ltr" placeholder='[{"day":"2026-12-18","startTime":"10:00","endTime":"11:30","title":"Salt Lake","mapUrl":"..."}]'></textarea>
        <div style="display:flex;gap:8px">
          <button type="button" class="it-btn primary sm" id="it-imp-merge">➕ מזג עם הקיים</button>
          <button type="button" class="it-btn danger sm" id="it-imp-replace">🔄 החלף הכל</button>
        </div>
        <div style="border-top:1px solid var(--it-border);padding-top:10px;display:flex;align-items:center;justify-content:space-between">
          <span style="font-size:12px;color:var(--it-muted)">כרגע בטיול: <strong>${current.length} תחנות</strong></span>
          <button type="button" class="it-btn ghost sm" id="it-exp-copy">📋 העתק גיבוי JSON</button>
        </div>
        ${trip.sheetId ? `<div style="border-top:1px solid var(--it-border);padding-top:10px;display:flex;flex-direction:column;gap:6px"><span class="it-lbl">📊 סנכרון Google Sheets (Pulse_Sync v8.8.0)</span><div style="display:flex;gap:6px"><button type="button" class="it-btn ok sm" id="it-sh-merge" style="flex:1">🔄 מזג דו-כיוונית</button><button type="button" class="it-btn ghost sm" id="it-sh-pull" style="flex:1">⬇️ משוך</button><button type="button" class="it-btn ghost sm" id="it-sh-push" style="flex:1">⬆️ דחוף</button></div></div>` : ''}
        <div style="border-top:1px solid var(--it-border);padding-top:10px;display:flex;flex-direction:column;gap:6px"><button type="button" class="it-btn ghost sm" id="it-tm-load" style="width:100%">🕒 שחזר גרסה קודמת (Time Machine)</button><div id="it-tm-list" style="display:none;flex-direction:column;gap:5px"></div></div>
      </div>
    </div>
  `;

  const openedAt = Date.now();
  bd.onclick = (e) => { if (e.target === bd && (Date.now() - openedAt) > 320) closeModal(); };
  bd.querySelector('#it-imp-close').onclick = closeModal;

  const parseAndImport = (replace) => {
    const raw = bd.querySelector('#it-imp-box').value.trim();
    if (!raw) { toast('הדבק JSON קודם', 'amber'); return; }
    try {
      const m = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
      const parsed = JSON.parse(m ? m[1] : raw);
      const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.items) ? parsed.items : null);
      if (!arr || !arr.length) { toast('לא נמצאו תחנות תקינות ב-JSON', 'rose'); return; }
      const prevItems = S.getTripItems(trip.id).map((x) => ({ ...x }));
      const cnt = S.importItems(trip.id, arr, { replace });
      if (cnt === 0) { toast('לא נמצאו תחנות עם שם תקין ב-JSON', 'rose'); return; }
      const undoUid = pushUndo({ kind: 'bulk', tripId: trip.id, prevItems, label: `ייבוא ${cnt} תחנות` });
      if (ui.open) renderOverlay({ preserveScroll: true });
      haptic(14);
      closeModal();
      toast(`📥 נטענו ${cnt} תחנות ללו״ז הטיול!`, 'emerald', undoAction(undoUid));
    } catch {
      toast('שגיאה בקריאת ה-JSON — בדוק שהפורמט תקין', 'rose');
    }
  };

  bd.querySelector('#it-imp-merge').onclick = () => parseAndImport(false);
  bd.querySelector('#it-imp-replace').onclick = () => {
    if (current.length && !window.confirm('להחליף את כל הלו״ז הקיים של הטיול בנתונים שהודבקו?')) return;
    parseAndImport(true);
  };
  bd.querySelector('#it-exp-copy').onclick = () => { const json = JSON.stringify({ trip: trip.name, items: current }, null, 2); if (window.app?.copyText) window.app.copyText(json); else navigator.clipboard?.writeText?.(json).then(() => toast('הועתק ללוח 📋', 'emerald')); };
  const shMerge = bd.querySelector('#it-sh-merge'); if (shMerge) shMerge.onclick = () => { closeModal(); syncFromGoogleSheetIfLinked({ manual: true, mode: 'merge' }); };
  const shPull = bd.querySelector('#it-sh-pull'); if (shPull) shPull.onclick = () => { closeModal(); syncFromGoogleSheetIfLinked({ manual: true, mode: 'pull' }); };
  const shPush = bd.querySelector('#it-sh-push'); if (shPush) shPush.onclick = () => { closeModal(); syncFromGoogleSheetIfLinked({ manual: true, mode: 'push' }); };
  const tmBtn = bd.querySelector('#it-tm-load'), tmBox = bd.querySelector('#it-tm-list');
  if (tmBtn && tmBox) tmBtn.onclick = async () => { tmBtn.disabled = true; const snaps = await S.loadItineraryHistorySnapshots?.(trip.id) || []; tmBtn.disabled = false; if (!snaps.length) { tmBox.innerHTML = '<div style="font-size:12px;color:var(--it-muted);text-align:center">אין גרסאות שמורות.</div>'; tmBox.style.display = 'flex'; return; } tmBox.innerHTML = snaps.map((sn, idx) => `<button type="button" class="it-search-hit" data-tm-idx="${idx}"><strong>🕒 ${S.escHtml(sn.label || 'גרסה')} (${sn.count || 0})</strong><span>${S.escHtml(new Date(sn.ts || 0).toLocaleString('he-IL'))}</span></button>`).join(''); tmBox.style.display = 'flex'; tmBox.querySelectorAll('[data-tm-idx]').forEach((b) => { b.onclick = () => { const sn = snaps[Number(b.dataset.tmIdx)]; if (!sn?.items) return; const undoUid = pushUndo({ kind: 'bulk', tripId: trip.id, prevItems: S.getTripItems(trip.id).map((x) => ({ ...x })), label: 'שחזור Time Machine' }); S.importItems(trip.id, sn.items, { replace: true }); closeModal(); if (ui.open) renderOverlay({ preserveScroll: true }); toast(`🕒 שוחזרה גרסה (${sn.items.length} תחנות)!`, 'emerald', undoAction(undoUid)); }; }); };

  document.body.appendChild(bd);
  syncVisualViewport();
  window.app?._v82SyncViewport?.();
}

// =========================================================================
// Public Entry Point
// =========================================================================
export function openTripItinerary(trip, opts = {}) {
  const S = getStore();
  if (!trip || !S) return;
  ensureCss();

  if (ui.undoTripId !== trip.id) {
    ui.undoStack = [];
    ui.undoTripId = trip.id;
    ui.legFilter = 'all';
    ui.dayRoutesCache = {};
    ui.backlogEtaMap = {};
    ui.lastSheetHash = '';
    ui.appSyncRev = 0;
    const sheetMeta = loadSheetMeta(trip.id);
    ui.prevSyncedIds = Array.isArray(sheetMeta.prevSyncedIds) ? sheetMeta.prevSyncedIds : [];
    ui.lastSyncTs = Number(sheetMeta.lastSyncTs) || 0;
    ui.weatherData = null;
    ui.weatherTripId = '';
    ui.driveSyncState = 'idle';
  }
  ui.trip = trip;
  const days = S.getTripDays(trip);
  const today = S.todayISO(0);
  if (!ui.open) {
    ui.prevScrollY = window.scrollY || 0;
    ui.view = 'day';
    ui.selectedDay = days.includes(today) ? today : days[0];
    ui.weekOffset = 0;
  }

  let ov = document.getElementById('pd-it-overlay');
  if (!ov) {
    ov = document.createElement('div');
    ov.id = 'pd-it-overlay';
    document.body.appendChild(ov);
  }

  ui.open = true;
  ui.isGestureActive = false;
  ui.pendingRender = false;
  document.body.classList.add('pd-it-open');
  syncVisualViewport();

  if (!ui.vvHandler && window.visualViewport) {
    ui.vvHandler = syncVisualViewport;
    window.visualViewport.addEventListener('resize', ui.vvHandler);
  }
  if (!ui.keyHandler) {
    ui.keyHandler = (e) => {
      if (e.key === 'Escape') {
        if (document.getElementById('pd-it-modal')) closeModal();
        else closeTripItinerary();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && String(e.key || '').toLowerCase() === 'z') {
        if (document.getElementById('pd-it-modal')) return;
        if (ui.undoStack.length > 0) {
          e.preventDefault();
          performUndo();
        }
      }
    };
    document.addEventListener('keydown', ui.keyHandler);
  }
  if (!ui.unsub) {
    ui.unsub = S.subscribe((tid) => {
      if (!ui.open || !ui.trip) return;
      if (tid !== '*' && tid !== ui.trip.id) return;
      if (ui.isGestureActive) {
        ui.pendingRender = true;
        return;
      }
      renderOverlay({ preserveScroll: true });
    });
  }
  if (!ui.unsubMutation && typeof S.onMutation === 'function') {
    ui.unsubMutation = S.onMutation((tid) => {
      if (!ui.open || !ui.trip || tid !== ui.trip.id) return;
      if (ui.applyingRemoteSheetSync) return;
      // Upgrade #4: Auto-refresh live route times (4.5s debounce) after drag/resize/add/delete
      scheduleRoutesRefresh(4500);
      // Upgrade #2: Auto-push row-level merge to Drive (7s debounce)
      if (ui.trip.sheetId) scheduleAutoDriveSync(7000);
    });
  }
  S.registerSheetLinkedHandler?.((linkedTid, sheetId, sheetUrl) => {
    if (!ui.open || !ui.trip || ui.trip.id !== linkedTid) return;
    ui.trip = { ...ui.trip, sheetId, sheetUrl: sheetUrl || `https://docs.google.com/spreadsheets/d/${sheetId}/edit`, autoSyncDrive: true };
    renderOverlay({ preserveScroll: true });
    if (ui.sheetsSyncTimer) clearInterval(ui.sheetsSyncTimer);
    ui.sheetsSyncTimer = setInterval(() => {
      if (ui.open && ui.trip?.sheetId) syncFromGoogleSheetIfLinked({ manual: false, mode: 'merge' });
    }, 5 * 60 * 1000);
    scheduleAutoDriveSync(1800);
  });
  S.registerTripUpdatedHandler?.((updatedTrip) => {
    if (!ui.open || !ui.trip || !updatedTrip || updatedTrip.id !== ui.trip.id) return;
    ui.trip = { ...ui.trip, ...updatedTrip };
    const nextDays = S.getTripDays(ui.trip);
    if (ui.selectedDay !== 'backlog' && !nextDays.includes(ui.selectedDay)) {
      ui.selectedDay = nextDays[0] || ui.selectedDay;
    }
    if (!ui.isGestureActive) renderOverlay({ preserveScroll: false });
  });
  if (!ui.nowTimer) {
    ui.nowTimer = setInterval(updateLiveNowLine, 60_000);
  }

  const cloudReady = Promise.resolve(S.syncFromCloud(trip.id, true)).catch(() => {});
  renderOverlay({ preserveScroll: false });
  refreshWeatherAndRoutesAsync();
  if (ui.sheetsSyncTimer) { clearInterval(ui.sheetsSyncTimer); ui.sheetsSyncTimer = null; }
  if (trip.sheetId) {
    cloudReady.then(() => {
      if (ui.open && ui.trip?.id === trip.id) syncFromGoogleSheetIfLinked({ manual: false, mode: 'merge' });
    });
    ui.sheetsSyncTimer = setInterval(() => { if (ui.open && ui.trip?.sheetId) syncFromGoogleSheetIfLinked({ manual: false, mode: 'merge' }); }, 5 * 60 * 1000);
  } else if (trip.autoSyncDrive) {
    // Offline resilience: complete pending 1-click Drive sheet creation automatically once back online
    window.app?.autoCreateTripDriveSheet?.(trip, { silent: true })?.catch?.(() => {});
  }

  if (opts.openAdd) {
    const d = opts.draft || {};
    const sMin = S.hhmmToMin(d.start) ?? 600;
    const eMin = Math.min(END_MIN, sMin + (d.dur > 0 ? d.dur : 60));
    openEditModal({
      title: d.title || '',
      mapUrl: d.mapUrl || '',
      day: d.day || (ui.selectedDay === 'backlog' ? '' : ui.selectedDay),
      startMin: sMin,
      endMin: eMin
    });
  }
}
