// Pulse Duo v7.5.1 — Native iOS Web Push (VAPID) + Grouped Voucher Expiry Alerts (7 / 3 / 0 days)
export const V75_VERSION = '7.5.1';

const LS_PUSH_ACTIVE = 'ra_v75_push_active';
const LS_PUSH_SUB_ID = 'ra_v75_push_sub_id';

export function urlBase64ToUint8Array(base64String = '') {
  const clean = String(base64String || '').trim();
  const padding = '='.repeat((4 - (clean.length % 4)) % 4);
  const base64 = (clean + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

function uint8Equal(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function waitForSwReady(timeoutMs = 6000) {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Service Worker לא זמין — רענן את האפליקציה')), timeoutMs))
  ]);
}

function isIosDevice() {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function isStandalonePwa() {
  if (typeof window === 'undefined') return false;
  return Boolean(window.navigator?.standalone === true || window.matchMedia?.('(display-mode: standalone)')?.matches);
}

function detectDeviceLabel(user = 'ronen') {
  const uName = user === 'adi' ? 'עדי' : 'רונן';
  if (isIosDevice()) return `אייפון ${uName}`;
  if (/Android/i.test(navigator.userAgent || '')) return `אנדרואיד ${uName}`;
  return `מחשב ${uName}`;
}

export function applyV75WebPush(app) {
  if (!app || app._v75Installed) return;
  app._v75Installed = true;
  const Proto = Object.getPrototypeOf(app);
  let _pushBusy = false;

  const navigateToVouchersFromPush = (filterVal = 'expiring') => {
    try {
      // Cleanly exit shopMode, sheets, peek, or batch modals before jumping to vouchers
      if (app.shopMode) {
        app.shopMode = false;
        document.body.classList.remove('is-shop-mode');
        try { localStorage.removeItem('ra_v5_shop_mode'); } catch {}
      }
      if (app.sheet) {
        app.sheet = null;
        app.renderSheet?.();
      }
      if (app.peekActive && typeof app.closePeek === 'function') app.closePeek();
      document.getElementById('v72-batch-vouchers-modal')?.remove();
      document.getElementById('v73-batch-receipts-modal')?.remove();
      app.recoverIOSViewport?.(true);

      app.userNavigated = true;
      app.tab = 'vouchers';
      if (filterVal) app.voucherFilterExpiry = filterVal;
      app.renderHeader?.();
      app.renderMain?.();
      app.renderNav?.();
      window.scrollTo(0, 0);
    } catch {}
  };

  // Apply deep-link filter on cold launch if not already consumed in v65-hardening
  if (typeof window !== 'undefined' && window.__v75RequestedVoucherFilter) {
    const flt = window.__v75RequestedVoucherFilter;
    window.__v75RequestedVoucherFilter = '';
    navigateToVouchersFromPush(flt);
  }

  // Listen for notificationclick navigation when PWA is already open
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && !window._v75SwMsgBound) {
    window._v75SwMsgBound = true;
    navigator.serviceWorker.addEventListener('message', (ev) => {
      const msg = ev?.data;
      if (!msg || msg.type !== 'PD_PUSH_NAV') return;
      try {
        const u = new URL(msg.url || './', window.location.href);
        if (u.searchParams.get('tab') === 'vouchers') {
          navigateToVouchersFromPush(u.searchParams.get('filter') || 'expiring');
        }
      } catch {}
    });
  }

  const getEdge = () => (typeof app.getEdgeGateway === 'function' ? app.getEdgeGateway() : null);

  const callEdgePush = async (path, method = 'GET', bodyObj = null) => {
    const edge = getEdge();
    if (!edge?.url || !edge?.token) {
      throw new Error('יש לחבר קודם את שער Cloudflare Edge (כתובת + טוקן) ב-⚙️ מתקדם');
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const res = await fetch(`${edge.url}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${edge.token}`,
          ...(bodyObj ? { 'Content-Type': 'application/json' } : {})
        },
        ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}),
        signal: ctrl.signal
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.detail || data?.error || `HTTP ${res.status}`);
      return data;
    } finally {
      clearTimeout(timer);
    }
  };

  app.getWebPushStatus = async () => {
    const supported = Boolean(
      typeof window !== 'undefined' &&
      'serviceWorker' in navigator &&
      'PushManager' in window &&
      'Notification' in window
    );
    const needsPwaInstall = isIosDevice() && !isStandalonePwa();
    if (!supported) return { supported: false, subscribed: false, permission: 'unsupported', needsPwaInstall };
    let subscribed = false;
    try {
      const reg = await waitForSwReady(4000);
      const sub = await reg.pushManager.getSubscription();
      subscribed = Boolean(sub);
      localStorage.setItem(LS_PUSH_ACTIVE, subscribed ? '1' : '0');
    } catch {}
    return { supported: true, subscribed, permission: Notification.permission, needsPwaInstall };
  };

  app.enableWebPushOnDevice = async () => {
    if (_pushBusy) return false;
    if (isIosDevice() && !isStandalonePwa()) {
      app.toast?.('באייפון יש לפתוח את האפליקציה מהאייקון על מסך הבית כדי להפעיל התראות Push', 'amber', null, 7000);
      return false;
    }
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      app.toast?.('הדפדפן הזה לא תומך בהתראות Web Push', 'rose');
      return false;
    }
    _pushBusy = true;
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        app.toast?.('לא ניתנה הרשאת התראות — ניתן לאשר בהגדרות האייפון תחת Pulse Duo', 'amber', null, 6500);
        return false;
      }
      const keyData = await callEdgePush('/push/public-key', 'GET');
      if (!keyData?.publicKey) {
        app.toast?.('חסרים מפתחות VAPID ב-Cloudflare Secrets (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY)', 'rose', null, 7500);
        return false;
      }
      const reg = await waitForSwReady(6000);
      const appServerKey = urlBase64ToUint8Array(keyData.publicKey);
      let sub = await reg.pushManager.getSubscription();
      // P1-9: If VAPID key rotated, unsubscribe stale subscription first
      if (sub?.options?.applicationServerKey) {
        const existingKey = new Uint8Array(sub.options.applicationServerKey);
        if (!uint8Equal(existingKey, appServerKey)) {
          try { await sub.unsubscribe(); } catch {}
          sub = null;
        }
      }
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: appServerKey
        });
      }
      const subJson = sub.toJSON();
      const user = app.user === 'adi' ? 'adi' : 'ronen';
      const saveRes = await callEdgePush('/push/subscribe', 'POST', {
        subscription: subJson,
        user,
        deviceLabel: detectDeviceLabel(user),
        origin: window.location.origin + window.location.pathname.replace(/index\.html$/i, '')
      });
      localStorage.setItem(LS_PUSH_ACTIVE, '1');
      if (saveRes?.subId) localStorage.setItem(LS_PUSH_SUB_ID, saveRes.subId);
      app.toast?.('🔔 התראות Push הופעלו בהצלחה באייפון זה! (שוברים 7/3/0 ימים)', 'emerald', null, 6000);
      app.renderSheet?.();
      return true;
    } catch (err) {
      app.toast?.(`שגיאה בהפעלת התראות: ${err?.message || err}`, 'rose', null, 7000);
      return false;
    } finally {
      _pushBusy = false;
    }
  };

  app.disableWebPushOnDevice = async () => {
    if (_pushBusy) return false;
    _pushBusy = true;
    try {
      const reg = await waitForSwReady(6000);
      const sub = await reg.pushManager.getSubscription();
      const endpoint = sub?.endpoint || '';
      if (sub) await sub.unsubscribe();
      if (endpoint) {
        try { await callEdgePush('/push/unsubscribe', 'POST', { endpoint, user: app.user === 'adi' ? 'adi' : 'ronen' }); } catch {}
      }
      localStorage.setItem(LS_PUSH_ACTIVE, '0');
      localStorage.removeItem(LS_PUSH_SUB_ID);
      app.toast?.('🔕 התראות Push כובו במכשיר זה', 'indigo');
      app.renderSheet?.();
      return true;
    } catch (err) {
      app.toast?.(`שגיאה בכיבוי התראות: ${err?.message || err}`, 'rose');
      return false;
    } finally {
      _pushBusy = false;
    }
  };

  app.sendTestWebPush = async () => {
    if (_pushBusy) return null;
    _pushBusy = true;
    try {
      app.toast?.('⏳ שולח התראת בדיקה מוצפנת...', 'indigo');
      const res = await callEdgePush('/push/test', 'POST', { user: app.user === 'adi' ? 'adi' : 'ronen' });
      if (res?.sent > 0) {
        app.toast?.(`✅ נשלחה התראת בדיקה ל-${res.sent} מכשיר/ים!`, 'emerald', null, 5500);
      } else {
        const failDetail = res?.results?.[0]?.error || res?.results?.[0]?.status || 'אין מכשירים רשומים';
        app.toast?.(`⚠️ לא נשלחה התראה (${failDetail})`, 'amber', null, 7000);
      }
      return res;
    } catch (err) {
      app.toast?.(`שגיאת בדיקת Push: ${err?.message || err}`, 'rose', null, 7000);
      return null;
    } finally {
      _pushBusy = false;
    }
  };

  app.checkVoucherAlertsNow = async (dryRun = true) => {
    if (_pushBusy) return null;
    _pushBusy = true;
    try {
      const qs = dryRun ? '?dryRun=1' : '';
      const res = await callEdgePush(`/push/check-vouchers${qs}`, 'POST', {});
      if (!res?.matchedCount) {
        app.toast?.(`🎟️ אין היום שוברים שנמצאים בדיוק 7 / 3 / 0 ימים לפני תפוגה (${res?.todayIsrael || ''})`, 'indigo', null, 6000);
      } else if (dryRun) {
        const preview = res.notification ? `${res.notification.title} — ${res.notification.body}` : `${res.matchedCount} שוברים`;
        app.toast?.(`🧪 סימולציה (${res.matchedCount} שוברים ← התראה 1): ${preview}`, 'emerald', null, 8500);
      } else {
        app.toast?.(`🔔 נשלחה התראה מאוחדת עבור ${res.matchedCount} שוברים (${res.pushSent || 0} מכשירים)`, 'emerald', null, 7000);
      }
      return res;
    } catch (err) {
      app.toast?.(`שגיאה בבדיקת שוברים: ${err?.message || err}`, 'rose', null, 7000);
      return null;
    } finally {
      _pushBusy = false;
    }
  };

  const prevBuildTools = Proto.buildToolsSheet;
  if (typeof prevBuildTools === 'function') {
    Proto.buildToolsSheet = function (...args) {
      let html = prevBuildTools.apply(this, args);
      if (this.toolsTab !== 'advanced' && !html.includes('v75-push-card')) {
        const isActive = localStorage.getItem(LS_PUSH_ACTIVE) === '1';
        const needsPwa = isIosDevice() && !isStandalonePwa();
        const edgeReady = Boolean(getEdge()?.url && getEdge()?.token);
        const pushCard = `
          <div class="v75-push-card" id="v75-push-card">
            <div class="v75-push-head">
              <div>
                <div class="v75-push-title">🔔 התראות Push באייפון (שוברים)</div>
                <div class="v75-push-sub">התראה אחת מקובצת 7 ימים, 3 ימים וביום התפוגה — בלי ספאם ובלי ntfy</div>
              </div>
              <span class="v75-push-badge ${isActive ? 'is-on' : ''}">${isActive ? '🟢 פעיל' : '⚪ כבוי'}</span>
            </div>
            ${needsPwa ? '<div class="v75-push-note">📱 באייפון יש לפתוח מהאייקון על מסך הבית כדי להפעיל התראות.</div>' : ''}
            ${!edgeReady ? '<div class="v75-push-note">🌐 נדרש חיבור פעיל לשער Cloudflare Edge ב-🛠️ מתקדם.</div>' : ''}
            <div class="v75-push-actions">
              <button type="button" class="v75-push-btn ${isActive ? 'is-off' : 'is-primary'}" data-act="${isActive ? 'v75-push-disable' : 'v75-push-enable'}">${isActive ? '🔕 כבה במכשיר זה' : '🔔 הפעל התראות באייפון זה'}</button>
              ${isActive ? '<button type="button" class="v75-push-btn" data-act="v75-push-test">🧪 בדיקה</button>' : ''}
              <button type="button" class="v75-push-btn" data-act="v75-push-dryrun">🎟️ סימולציית שוברים</button>
            </div>
          </div>
        `;
        if (html.includes('v70-open-weekly-summary')) {
          html = html.replace(
            '<button type="button" data-act="v70-open-weekly-summary"',
            `${pushCard}<button type="button" data-act="v70-open-weekly-summary"`
          );
        } else if (html.includes('data-act="toggle-hub-tile"')) {
          html = html.replace(
            '<button type="button" data-act="toggle-hub-tile"',
            `${pushCard}<button type="button" data-act="toggle-hub-tile"`
          );
        }
      }
      return html;
    };
  }

  setTimeout(() => { app.getWebPushStatus?.().catch(() => {}); }, 2000);

  if (typeof document !== 'undefined' && !window._v75PushClickBound) {
    window._v75PushClickBound = true;
    document.addEventListener('click', (e) => {
      const btn = e.target?.closest?.('[data-act^="v75-push-"]');
      if (!btn) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const act = btn.getAttribute('data-act');
      if (act === 'v75-push-enable') app.enableWebPushOnDevice();
      else if (act === 'v75-push-disable') app.disableWebPushOnDevice();
      else if (act === 'v75-push-test') app.sendTestWebPush();
      else if (act === 'v75-push-dryrun') app.checkVoucherAlertsNow(true);
    }, true);
  }

  app.runV75SmokeAudit = async () => {
    const tests = [];
    const check = (name, ok) => tests.push({ name, pass: Boolean(ok) });
    check('V75_VERSION === 7.5.1', V75_VERSION === '7.5.1');
    const b = urlBase64ToUint8Array('AQID');
    check('urlBase64ToUint8Array decodes cleanly', b.length === 3 && b[0] === 1 && b[2] === 3);
    check('Push methods wired on app', typeof app.enableWebPushOnDevice === 'function' && typeof app.sendTestWebPush === 'function' && typeof app.checkVoucherAlertsNow === 'function');
    const st = await app.getWebPushStatus();
    check('getWebPushStatus returns object', Boolean(st && typeof st.supported === 'boolean'));
    const passed = tests.filter(t => t.pass).length;
    console.table(tests);
    return { version: V75_VERSION, passed, total: tests.length, ok: passed === tests.length, tests };
  };
}
