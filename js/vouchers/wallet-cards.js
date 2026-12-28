// Pulse Duo v8.9.2 — Pure Wallet Dataset, Filter/Sort & Actionable Card Builders (<20 KB)
import {
  APP_VERSION, VOUCHER_CATEGORIES, getCategoryMeta, getBrandTheme,
  getVoucherDisplayName, isVoucherZombie, isVoucherActive, isVoucherTrulyActionable,
  formatCardDisplay, getCardDescriptionLine,
  formatIlsShort, formatIlsWhole, formatBytesMB, escapeHtml, getExpiryStatus, todayLocalISO
} from './config.js';
import { voucherState } from './queue-service.js';
import { svgIco, getCategorySvgIcon } from './wallet-styles.js';

export function getWalletDataset() {
  const now = Date.now();
  const thisMonthPrefix = todayLocalISO().slice(0, 7);
  const active = [];
  const archived = [];
  const pinned = [];
  let activeTotalAgorot = 0;
  let archivedTotalAgorot = 0;
  let monthSavedAgorot = 0;
  let expiring30Count = 0;
  let expiring30Agorot = 0;
  let expiring7Count = 0;
  let expiring7Agorot = 0;
  const catTotals = new Map();
  const queued = [];
  const processing = [];
  const attention = [];

  for (const v of voucherState.vouchers) {
    if (!v || typeof v !== 'object') continue;
    if (v.status === 'duplicate_deleted') continue;

    if (!isVoucherActive(v)) {
      archived.push(v);
      const val = Math.max(Number(v.initialAmountAgorot) || 0, Number(v.amountAgorot) || 0);
      archivedTotalAgorot += val;
      if (String(v.usedAt || v.updatedAt || '').startsWith(thisMonthPrefix)) {
        monthSavedAgorot += val;
      }
      continue;
    }
    active.push(v);
    const zombie = isVoucherZombie(v, now);
    const isInFlight = (v.status === 'queued' || (v.status === 'processing' && !zombie));
    const needsAttn = isVoucherTrulyActionable(v, now);

    if (v.status === 'queued') queued.push(v);
    else if (v.status === 'processing' && !zombie) processing.push(v);
    if (needsAttn) attention.push(v);

    if (!isInFlight && v.status !== 'failed') {
      const amt = Math.max(0, Number(v.amountAgorot) || 0);
      activeTotalAgorot += amt;
      if (v.pinned) pinned.push(v);
      const catId = v.category || 'אחר';
      catTotals.set(catId, (catTotals.get(catId) || 0) + amt);
      const exp = getExpiryStatus(v.expiryDate);
      if (exp.hasExpiry && exp.daysLeft !== null) {
        if (exp.daysLeft <= 30) { expiring30Count++; expiring30Agorot += amt; }
        if (exp.daysLeft <= 7) { expiring7Count++; expiring7Agorot += amt; }
      }
    }
  }

  return {
    active, archived, pinned, activeTotalAgorot, archivedTotalAgorot, monthSavedAgorot,
    expiring30Count, expiring30Agorot, expiring7Count, expiring7Agorot, catTotals,
    uploadingQ: voucherState.queue.filter((x) => x && (x.state === 'queued' || x.state === 'preparing' || x.state === 'uploading')).length,
    queued, processing, attention
  };
}

export function filterAndSortVouchers(list, { filter, search, sortBy, includeArchive = false }) {
  const q = String(search || '').trim().toLowerCase();
  const now = Date.now();

  const filtered = list.filter((v) => {
    if (!includeArchive) {
      if (filter === 'expiring') {
        const exp = getExpiryStatus(v.expiryDate);
        if (!exp.hasExpiry || exp.daysLeft === null || exp.daysLeft > 30) return false;
      } else if (filter === 'attention') {
        if (!isVoucherTrulyActionable(v, now)) return false;
      } else if (filter !== 'all') {
        if ((v.category || 'אחר') !== filter) return false;
      }
    }
    if (!q) return true;
    if (q === 'cvv' || q === 'קוד אבטחה') return Boolean(v.securityCode);
    if (q === 'מוצמד' || q === 'מוצמדים') return Boolean(v.pinned);
    if (q === 'פג' || q === 'תוקף') {
      const exp = getExpiryStatus(v.expiryDate);
      return Boolean(exp.hasExpiry && exp.daysLeft !== null && exp.daysLeft <= 30);
    }
    const hay = [v.merchant, v.provider, v.title, v.code, v.notes, v.termsShort, v.category, v.createdBy === 'adi' ? 'עדי' : 'רונן']
      .filter(Boolean).join(' ').toLowerCase();
    return hay.includes(q);
  });

  return filtered.slice().sort((a, b) => {
    if (includeArchive) {
      return String(b.usedAt || b.updatedAt || '').localeCompare(String(a.usedAt || a.updatedAt || ''));
    }
    const rankState = (x) => {
      if (x.status === 'processing' && !isVoucherZombie(x, now)) return 0;
      if (x.status === 'queued') return 1;
      if (isVoucherTrulyActionable(x, now)) return 2;
      if (x.pinned) return 3;
      return 4;
    };
    const rsDiff = rankState(a) - rankState(b);
    if (rsDiff !== 0) return rsDiff;

    if (sortBy === 'amount') return (Number(b.amountAgorot) || 0) - (Number(a.amountAgorot) || 0);
    if (sortBy === 'newest') return (b.createdAtMs || Date.parse(b.createdAt || 0) || 0) - (a.createdAtMs || Date.parse(a.createdAt || 0) || 0);
    if (sortBy === 'alpha') return getVoucherDisplayName(a).localeCompare(getVoucherDisplayName(b), 'he');
    const ae = a.expiryDate || '9999-99-99';
    const be = b.expiryDate || '9999-99-99';
    if (ae !== be) return ae.localeCompare(be);
    return (Number(b.amountAgorot) || 0) - (Number(a.amountAgorot) || 0);
  });
}

export function buildAvatarHtml(v, { isArchive = false, isInFlight = false, pinned = false } = {}) {
  const brand = getBrandTheme(v);
  const bg = isArchive
    ? 'linear-gradient(135deg, #475569, #64748b)'
    : (isInFlight ? 'linear-gradient(135deg, #4f46e5, #7c3aed)' : brand.grad);
  const inner = isInFlight
    ? svgIco('spark', 18)
    : (brand.mono ? escapeHtml(brand.mono) : getCategorySvgIcon(v.category, 18));
  return `
    <div class="vw-avatar ${isInFlight ? 'pulse' : ''}" style="background:${bg}">
      ${inner}
      ${pinned && !isArchive ? '<span class="vw-avatar-pin" title="מוצמד לקופה"></span>' : ''}
    </div>
  `;
}

export function buildCalmSingleCardHtml(v, { isArchive = false, selectMode = false, selectedIds = null } = {}) {
  const now = Date.now();
  const brand = getBrandTheme(v);
  const zombie = isVoucherZombie(v, now);
  const isFailed = !isArchive && (v.status === 'failed' || zombie);
  const isQueued = !isArchive && v.status === 'queued';
  const isProc = !isArchive && v.status === 'processing' && !zombie;
  const isInFlight = isQueued || isProc;
  const isAttn = !isArchive && !isFailed && !isInFlight && isVoucherTrulyActionable(v, now);
  const title = getVoucherDisplayName(v, zombie);
  const exp = getExpiryStatus(v.expiryDate);
  const agorot = Math.max(0, Number(v.amountAgorot) || 0);
  const initAgorot = Math.max(agorot, Number(v.initialAmountAgorot) || 0);
  const showFuel = !isArchive && !isInFlight && initAgorot > 0 && agorot > 0 && agorot < initAgorot;
  const fuelPct = showFuel ? Math.round((agorot / initAgorot) * 100) : 100;
  const isSelected = Boolean(selectMode && selectedIds && selectedIds.has(v.id));

  let metaHtml = '';
  if (isArchive) {
    const usedDate = v.usedAt ? `${v.usedAt.slice(8, 10)}/${v.usedAt.slice(5, 7)}/${v.usedAt.slice(2, 4)}` : '';
    metaHtml = escapeHtml([v.provider || getCategoryMeta(v.category).short, usedDate ? `מומש ${usedDate}` : 'מומש'].filter(Boolean).join(' · '));
  } else if (isProc) {
    metaHtml = 'מפענח פרטי שובר...';
  } else if (isQueued) {
    const nextAt = Number(v.nextAttemptAtMs) || 0;
    const secLeft = nextAt > now ? Math.ceil((nextAt - now) / 1000) : 0;
    metaHtml = secLeft > 3 ? `ממתין בתור (${secLeft}ש׳)` : 'ממתין לעיבוד...';
  } else if (isFailed) {
    metaHtml = '<span class="vw-meta-danger">הפענוח נכשל · הקש להשלמה ידנית</span>';
  } else if (isAttn) {
    const lbl = v.duplicateMatch?.type === 'balance_update' ? 'עדכון יתרה ממתין לאישור' : 'נדרש אימות פרטים';
    metaHtml = `<span class="vw-meta-warn">${lbl}</span>`;
  } else {
    const parts = [escapeHtml(v.provider || getCategoryMeta(v.category).short)];
    if (exp.hasExpiry && exp.label) {
      const cls = (exp.tone === 'urgent' || exp.tone === 'expired')
        ? 'vw-meta-danger'
        : (exp.tone === 'soon' ? 'vw-meta-warn' : 'vw-meta-calm');
      parts.push(`<span class="${cls}">${escapeHtml(exp.label)}</span>`);
    }
    metaHtml = parts.join(' · ');
  }

  let rightHtml = '';
  if (isArchive) {
    rightHtml = `
      <div class="vw-card-amount" style="font-size:16px">${agorot > 0 ? escapeHtml(formatIlsShort(agorot)) : 'הטבה'}</div>
      <button type="button" class="vw-card-inline-act" data-v80-act="restore" data-vid="${escapeHtml(v.id)}">החזר</button>
    `;
  } else if (isFailed) {
    rightHtml = `<button type="button" class="vw-card-inline-act err" data-v80-act="review" data-vid="${escapeHtml(v.id)}">השלם</button>`;
  } else if (isInFlight) {
    rightHtml = `<button type="button" class="vw-card-inline-act" data-v80-act="cancel-single" data-vid="${escapeHtml(v.id)}" title="בטל">✕</button>`;
  } else if (isAttn) {
    rightHtml = `<button type="button" class="vw-card-inline-act warn" data-v80-act="review" data-vid="${escapeHtml(v.id)}">אמת</button>`;
  } else {
    rightHtml = `
      <div class="vw-card-amount">${agorot > 0 ? escapeHtml(formatIlsShort(agorot)) : 'הטבה'}</div>
      ${showFuel ? `<div class="vw-card-subval">מתוך ${escapeHtml(formatIlsShort(initAgorot))}</div>` : ''}
    `;
  }

  const descLine = (!isInFlight && !isFailed) ? getCardDescriptionLine(v, title) : '';
  const formattedCode = (!isArchive && !isInFlight && !selectMode) ? formatCardDisplay(v.code) : '';
  const cvvText = (!isArchive && !isInFlight && !selectMode) ? String(v.securityCode || '').trim() : '';
  const showCodeBar = Boolean(formattedCode || cvvText);
  const codeBarHtml = showCodeBar ? `
      <div class="vw-code-bar">
        ${formattedCode ? `
          <button type="button" class="vw-code-copy" data-v80-act="copy-code" data-vid="${escapeHtml(v.id)}" aria-label="העתק קוד שובר">
            <span class="vw-code-left">
              <span class="vw-code-ico">${svgIco('copy', 14)}</span>
              <span class="vw-code-mono">${escapeHtml(formattedCode)}</span>
            </span>
            <span class="vw-code-act">העתק</span>
          </button>
        ` : '<span style="flex:1"></span>'}
        ${cvvText ? `
          <button type="button" class="vw-cvv-copy" data-v80-act="copy-cvv" data-vid="${escapeHtml(v.id)}" aria-label="העתק קוד אבטחה">
            <span>CVV</span>
            <span class="vw-cvv-val">${escapeHtml(cvvText)}</span>
          </button>
        ` : ''}
      </div>
  ` : '';

  const stateCls = isArchive ? 'is-used' : (isFailed ? 'is-failed' : (isAttn ? 'is-attention' : ''));
  return `
    <article class="vw-card ${stateCls} ${isSelected ? 'is-selected' : ''}" data-vid="${escapeHtml(v.id)}" data-v80-act="${selectMode ? 'toggle-select' : 'open'}">
      <div class="vw-card-top">
        ${buildAvatarHtml(v, { isArchive, isInFlight, pinned: Boolean(v.pinned) })}
        <div class="vw-card-info">
          <div class="vw-card-title-row">
            <div class="vw-card-name">${escapeHtml(title)}</div>
          </div>
          ${descLine ? `<div class="vw-card-desc">${escapeHtml(descLine)}</div>` : ''}
          <div class="vw-card-meta">${metaHtml}</div>
        </div>
        <div class="vw-card-right">${rightHtml}</div>
      </div>
      ${codeBarHtml}
      ${showFuel ? `<div class="vw-fuel-bar"><div class="vw-fuel-fill" style="width:${fuelPct}%;background:${brand.accent}"></div></div>` : ''}
    </article>
  `;
}

export function buildMerchantStackCardHtml(group) {
  const lead = group.items[0];
  const count = group.items.length;
  const anyPinned = group.items.some((v) => v.pinned);
  const providers = Array.from(new Set(group.items.map((v) => String(v.provider || '').trim()).filter(Boolean)));
  const provLabel = providers.length === 1 ? providers[0] : (providers.length > 1 ? `${providers[0]} +${providers.length - 1}` : getCategoryMeta(lead.category).short);

  let soonestExp = null;
  for (const v of group.items) {
    const e = getExpiryStatus(v.expiryDate);
    if (e.hasExpiry && e.daysLeft !== null) {
      if (!soonestExp || e.daysLeft < soonestExp.daysLeft) soonestExp = e;
    }
  }

  const metaParts = [escapeHtml(provLabel), `${count} שוברים`];
  if (soonestExp && soonestExp.label) {
    const cls = (soonestExp.tone === 'urgent' || soonestExp.tone === 'expired')
      ? 'vw-meta-danger'
      : (soonestExp.tone === 'soon' ? 'vw-meta-warn' : 'vw-meta-calm');
    metaParts.push(`<span class="${cls}">${escapeHtml(soonestExp.label)}</span>`);
  }

  const moneyCount = group.items.filter((v) => (Number(v.amountAgorot) || 0) > 0).length;
  const benefitCount = count - moneyCount;
  let amountDisplay = '';
  let subVal = '';
  if (group.totalAgorot > 0 && benefitCount > 0) {
    amountDisplay = escapeHtml(formatIlsShort(group.totalAgorot));
    subVal = `+ ${benefitCount === 1 ? 'הטבה' : `${benefitCount} הטבות`}`;
  } else if (group.totalAgorot > 0) {
    amountDisplay = escapeHtml(formatIlsShort(group.totalAgorot));
  } else {
    amountDisplay = `${count} הטבות`;
  }

  return `
    <article class="vw-card" data-vid="${escapeHtml(lead.id)}" data-v80-act="open">
      <div class="vw-card-top">
        ${buildAvatarHtml(lead, { pinned: anyPinned })}
        <div class="vw-card-info">
          <div class="vw-card-title-row">
            <div class="vw-card-name">${escapeHtml(group.name)}</div>
            <span class="vw-stack-pill">×${count}</span>
          </div>
          <div class="vw-card-meta">${metaParts.join(' · ')}</div>
        </div>
        <div class="vw-card-right">
          <div class="vw-card-amount">${amountDisplay}</div>
          ${subVal ? `<div class="vw-card-subval">${escapeHtml(subVal)}</div>` : ''}
        </div>
      </div>
    </article>
  `;
}

export function buildInsightsDrawerHtml(ds) {
  const total = Math.max(1, ds.activeTotalAgorot);
  const segs = VOUCHER_CATEGORIES
    .map((c) => ({ ...c, agorot: ds.catTotals.get(c.id) || 0 }))
    .filter((c) => c.agorot > 0)
    .sort((a, b) => b.agorot - a.agorot);

  return `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
      <strong style="font-size:14px">תובנות וחיסכון</strong>
      <button type="button" class="vw-ico-btn" data-v80-act="close-drawers" aria-label="סגור">${svgIco('close', 14)}</button>
    </div>
    ${segs.length ? `
      <div class="v81-cat-bar">
        ${segs.map((s) => `<div style="width:${Math.max(4, Math.round((s.agorot / total) * 100))}%;background:${s.accent}"></div>`).join('')}
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        ${segs.map((s) => `
          <button type="button" class="vw-fchip" data-v80-act="set-filter" data-val="${escapeHtml(s.id)}">
            <span style="width:7px;height:7px;border-radius:99px;background:${s.accent};display:inline-block"></span>
            <span>${s.short}: <strong>${escapeHtml(formatIlsWhole(s.agorot))}</strong></span>
          </button>
        `).join('')}
      </div>
    ` : '<div style="font-size:12.5px;color:var(--vw-muted)">אין עדיין שוברים כספיים פעילים</div>'}
    <div class="v81-insight-grid">
      <div class="v81-stat-tile" ${ds.expiring30Agorot > 0 ? 'style="cursor:pointer" data-v80-act="set-filter" data-val="expiring"' : ''}>
        <div class="v81-stat-val">${escapeHtml(formatIlsWhole(ds.expiring30Agorot))}</div>
        <div class="v81-stat-lbl">פג ב-30 יום</div>
      </div>
      <div class="v81-stat-tile">
        <div class="v81-stat-val" style="color:var(--vw-ok)">${escapeHtml(formatIlsWhole(ds.monthSavedAgorot))}</div>
        <div class="v81-stat-lbl">מומש החודש</div>
      </div>
      <div class="v81-stat-tile">
        <div class="v81-stat-val">${escapeHtml(formatIlsWhole(ds.archivedTotalAgorot))}</div>
        <div class="v81-stat-lbl">נחסך סה״כ</div>
      </div>
    </div>
  `;
}

export function buildKvMeterHtml() {
  const st = voucherState.storageStats || {};
  const hardLimit = st.hardLimitBytes || (850 * 1024 * 1024);
  const dispPct = Math.min(100, ((st.displayBytes || 0) / hardLimit) * 100);
  const origPct = Math.min(100 - dispPct, ((st.originalsBytes || 0) / hardLimit) * 100);
  return `
    <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--vw-border);font-size:12px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <span>אחסון KV: <strong>${formatBytesMB((st.displayBytes || 0) + (st.originalsBytes || 0))}</strong> / 850 MB</span>
        <button type="button" class="v80-btn ghost sm" id="v80-sweep-btn">רענן + FIFO</button>
      </div>
      <div class="v80-meter">
        <div class="v80-meter-disp" style="width:${dispPct.toFixed(1)}%"></div>
        <div class="v80-meter-orig" style="width:${origPct.toFixed(1)}%"></div>
      </div>
      <div style="font-size:11px;color:var(--vw-muted);display:flex;justify-content:space-between">
        <span>תצוגה (${st.displayCount || 0}) · מקור (${st.originalsCount || 0})</span>
        <span>v${APP_VERSION}</span>
      </div>
    </div>
  `;
}
