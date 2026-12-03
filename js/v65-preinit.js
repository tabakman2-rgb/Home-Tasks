// Pulse Duo v6.8.6 Pre-Init Guard — Runs deterministically BEFORE app.js
import { KEYS, formatILS, todayISO } from './constants.js';
import { CloudSyncEngine, FinanceEngine } from './engines.js';

// Capture ?tab=vouchers before app.js checkUrlParams() strips unrecognized tab params
(function captureVouchersDeepLinkBeforeBoot() {
  try {
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('tab') === 'vouchers') {
      window.__v682RequestedVouchersTab = true;
    }
  } catch {}
})();

// P1-4: Protect KEYS.QUEUE against corrupted localStorage JSON before CloudSyncEngine constructs
(function sanitizeOfflineQueueBeforeBoot() {
  try {
    const raw = localStorage.getItem(KEYS.QUEUE);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) localStorage.setItem(KEYS.QUEUE, '[]');
    }
  } catch {
    try { localStorage.setItem(KEYS.QUEUE, '[]'); } catch {}
  }
})();

// P1-4: Make saveQueue resilient to QuotaExceededError
CloudSyncEngine.prototype.saveQueue = function () {
  try {
    localStorage.setItem(KEYS.QUEUE, JSON.stringify(this.queue || []));
  } catch (err) {
    try {
      if (this.app && typeof this.app.toast === 'function') {
        this.app.toast('⚠️ האחסון המקומי מלא — חלק מתור האופליין לא נשמר', 'rose', null, 7000);
      }
    } catch {}
  }
};

// P2-2: Sort FinanceEngine chronological streams by immutable createdAt (falling back to updatedAt)
// so editing the title/notes of a previously settled expense never re-opens it.
FinanceEngine.computeSummary = function (expenses = []) {
  let balanceAgorot = 0, personalRonenAgorot = 0, personalAdiAgorot = 0, jointCardAgorot = 0, thisMonthTotalAgorot = 0;
  const byCategory = {};
  const monthPrefix = todayISO(0).slice(0, 7);
  const stampOf = (e) => `${e.date || ''}${e.createdAt || e.updatedAt || ''}`;

  const personalChrono = expenses
    .filter(e => !this.isToJointType(e) && (e.paymentMethod === 'personal' || e.splitType === 'settlement'))
    .sort((a, b) => stampOf(a).localeCompare(stampOf(b)));

  let running = 0;
  let lastZeroIdx = -1;
  personalChrono.forEach((e, idx) => {
    running += this.expenseDelta(e);
    if (running === 0) lastZeroIdx = idx;
  });

  const openPersonal = personalChrono.slice(lastZeroIdx + 1).reverse();
  const settledPersonal = personalChrono.slice(0, lastZeroIdx + 1).reverse();

  const calcPartnerToJoint = (partnerId) => {
    const chrono = expenses
      .filter(e => this.isToJointType(e) && e.paidBy === partnerId)
      .sort((a, b) => stampOf(a).localeCompare(stampOf(b)));
    let run = 0;
    let zeroIdx = -1;
    chrono.forEach((e, idx) => {
      run += e.splitType === 'to_joint' ? e.amountAgorot : -e.amountAgorot;
      if (run <= 0) {
        run = 0;
        zeroIdx = idx;
      }
    });
    return {
      owedAgorot: Math.max(0, run),
      open: chrono.slice(zeroIdx + 1).reverse(),
      settled: chrono.slice(0, zeroIdx + 1).reverse()
    };
  };

  const tjRonen = calcPartnerToJoint('ronen');
  const tjAdi = calcPartnerToJoint('adi');
  const owedToJointRonenAgorot = tjRonen.owedAgorot;
  const owedToJointAdiAgorot = tjAdi.owedAgorot;
  const owedToJointTotalAgorot = owedToJointRonenAgorot + owedToJointAdiAgorot;
  const openToJoint = [...tjRonen.open, ...tjAdi.open]
    .sort((a, b) => stampOf(b).localeCompare(stampOf(a)));
  const settledToJoint = [...tjRonen.settled, ...tjAdi.settled]
    .sort((a, b) => stampOf(b).localeCompare(stampOf(a)));

  for (const e of expenses) {
    if (this.isToJointType(e)) continue;
    balanceAgorot += this.expenseDelta(e);
    if (e.splitType === 'settlement') continue;
    if (e.paymentMethod === 'joint_card') jointCardAgorot += e.amountAgorot;
    else if (e.paidBy === 'ronen') personalRonenAgorot += e.amountAgorot;
    else personalAdiAgorot += e.amountAgorot;
    if ((e.date || '').startsWith(monthPrefix)) thisMonthTotalAgorot += e.amountAgorot;
    byCategory[e.category] = (byCategory[e.category] || 0) + e.amountAgorot;
  }

  const direction = balanceAgorot > 0
    ? { debtor: 'adi', creditor: 'ronen', amountAgorot: balanceAgorot, shortText: `עדי ← רונן ${formatILS(balanceAgorot)}`, fullText: `עדי צריכה להחזיר לרונן ${formatILS(balanceAgorot)}`, headline: '👩🏻 עדי צריכה להחזיר לרונן 👨🏻‍💻' }
    : balanceAgorot < 0
    ? { debtor: 'ronen', creditor: 'adi', amountAgorot: Math.abs(balanceAgorot), shortText: `רונן ← עדי ${formatILS(Math.abs(balanceAgorot))}`, fullText: `רונן צריך להחזיר לעדי ${formatILS(Math.abs(balanceAgorot))}`, headline: '👨🏻‍💻 רונן צריך להחזיר לעדי 👩🏻' }
    : { debtor: null, creditor: null, amountAgorot: 0, shortText: 'מאוזנים ✨', fullText: 'החשבון ביניכם מאוזן לגמרי ✨', headline: 'החשבון מאוזן לגמרי ✨' };

  return {
    balanceAgorot, direction, personalRonenAgorot, personalAdiAgorot,
    jointCardAgorot, thisMonthTotalAgorot, byCategory,
    openPersonal, settledPersonal,
    owedToJointRonenAgorot, owedToJointAdiAgorot, owedToJointTotalAgorot,
    openToJoint, settledToJoint
  };
};
