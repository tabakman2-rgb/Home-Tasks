// Pulse Duo v7.6.2 — Pre-Boot Calendar Notification Deep-Link Capture
// Runs BEFORE app.js checkUrlParams() strips query parameters via history.replaceState.
(function captureCalendarPushDeepLinkBeforeBoot() {
  try {
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('tab') === 'calendar') {
      window.__v762RequestedCalTab = true;
      const dt = sp.get('date') || '';
      if (/^\d{4}-\d{2}-\d{2}$/.test(dt)) {
        window.__v762RequestedCalDate = dt;
      }
    }
  } catch {}
})();
