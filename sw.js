// =========================================================================
// Pulse Duo v7.9.1 — Unified Service Worker Push & Click Handlers + Safe App Badge
// REPLACE existing `push` and `notificationclick` listeners in sw.js.
// =========================================================================

self.addEventListener('push', (event) => {
  if (!event.data) return;
  let payload = {};
  try { payload = event.data.json(); } catch { payload = { title: 'Pulse Duo', body: event.data.text() }; }

  const isVoucherJob = payload?.data?.kind === 'voucher_job';

  event.waitUntil((async () => {
    // Fix #13: Use exact badgeCount when supplied by server; otherwise use no-arg setAppBadge()
    // so we NEVER downgrade an existing higher badge count (e.g. 3 -> 1).
    try {
      if (self.navigator && typeof self.navigator.setAppBadge === 'function') {
        const exactCount = Number(payload?.data?.badgeCount);
        if (Number.isFinite(exactCount) && exactCount > 0) {
          await self.navigator.setAppBadge(exactCount);
        } else if (payload?.data?.incrementBadge) {
          await self.navigator.setAppBadge();
        }
      }
    } catch {}

    if (isVoucherJob) {
      const winClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const focused = winClients.find((c) => c.focused && c.visibilityState === 'visible');
      if (focused) {
        focused.postMessage({ type: 'PULSE_VOUCHER_PUSH', payload });
        return;
      }
    }

    await self.registration.showNotification(payload.title || 'Pulse Duo', {
      body: payload.body || '',
      tag: payload.tag || (isVoucherJob ? 'pulse-duo-voucher' : 'pulse-duo-general'),
      renotify: true,
      icon: './icon-192.png',
      badge: './icon-192.png',
      data: { url: payload.url || './', ...(payload.data || {}) }
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = new URL(data.url || './', self.location.origin).href;

  event.waitUntil((async () => {
    const winClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = winClients.find((c) => c.url.startsWith(self.location.origin));

    if (existing) {
      await existing.focus();
      if (data.kind === 'voucher_job') {
        existing.postMessage({ type: 'PULSE_VOUCHER_NAVIGATE', data });
        return;
      }
      if ('navigate' in existing && data.url) {
        try { await existing.navigate(targetUrl); } catch {}
      }
      return;
    }

    await self.clients.openWindow(targetUrl);
  })());
});
