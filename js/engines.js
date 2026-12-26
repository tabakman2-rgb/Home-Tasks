// Pulse Duo v8.8.0 — Core Engines (FX, TravelFinance v2.2 Per-Wallet Cash + itineraryOnly Guard, Feedback, Finance, Alerts, CloudSync)
import {
  KEYS, USERS, DEFAULT_SETTINGS, TRIP_CURRENCIES,
  uid, todayISO, parseLocalDate, formatShortHebDate, formatILS,
  normTask
} from './constants.js';

export class FxEngine {
  static loadCache() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEYS.FX_CACHE) || 'null');
      if (raw && raw.rates && typeof raw.rates === 'object') return raw;
    } catch {}
    const fallbackRates = {};
    Object.values(TRIP_CURRENCIES).forEach(c => { fallbackRates[c.code] = c.fallback; });
    return { rates: fallbackRates, date: '', source: 'fallback', fetchedAt: '' };
  }

  static saveCache(cache) {
    try { localStorage.setItem(KEYS.FX_CACHE, JSON.stringify(cache)); } catch {}
  }

  static getRate(cache, code) {
    if (code === 'ILS') return { rate: 1, date: todayISO(0), isFallback: false };
    const cached = Number(cache?.rates?.[code]);
    if (cached > 0) return { rate: cached, date: cache.date || todayISO(0), isFallback: cache.source === 'fallback' };
    return { rate: TRIP_CURRENCIES[code]?.fallback || 1, date: '', isFallback: true };
  }

  static async fetchWithTimeout(url, ms = 3600) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error(res.status);
      return await res.json();
    } finally {
      clearTimeout(t);
    }
  }

  static async refreshDailyRates(currentCache, force = false) {
    const today = todayISO(0);
    if (!force && currentCache?.fetchedAt === today && currentCache?.source !== 'fallback') {
      return { cache: currentCache, updated: false };
    }

    const nextRates = { ...(currentCache?.rates || {}) };
    Object.values(TRIP_CURRENCIES).forEach(c => {
      if (!nextRates[c.code]) nextRates[c.code] = c.fallback;
    });
    nextRates.ILS = 1;

    try {
      const arr = await this.fetchWithTimeout('https://api.frankfurter.dev/v2/rates?base=ILS', 3600);
      if (Array.isArray(arr) && arr.length > 5) {
        let apiDate = '';
        for (const row of arr) {
          const code = String(row.quote || '').toUpperCase();
          const r = Number(row.rate);
          if (code && r > 0) {
            nextRates[code] = +(1 / r).toFixed(6);
            if (row.date && row.date > apiDate) apiDate = row.date;
          }
        }
        const cache = { rates: nextRates, date: apiDate || today, source: 'Frankfurter (יציג)', fetchedAt: today };
        this.saveCache(cache);
        return { cache, updated: true };
      }
    } catch {}

    try {
      const data = await this.fetchWithTimeout('https://open.er-api.com/v6/latest/ILS', 3600);
      if (data && data.result === 'success' && data.rates) {
        for (const [code, rVal] of Object.entries(data.rates)) {
          const r = Number(rVal);
          if (r > 0) nextRates[code.toUpperCase()] = +(1 / r).toFixed(6);
        }
        const dStr = data.time_last_update_utc ? new Date(data.time_last_update_utc).toISOString().slice(0, 10) : today;
        const cache = { rates: nextRates, date: dStr, source: 'ExchangeRate-API', fetchedAt: today };
        this.saveCache(cache);
        return { cache, updated: true };
      }
    } catch {}

    try {
      const data = await this.fetchWithTimeout('https://api.frankfurter.dev/v1/latest?base=ILS', 3600);
      if (data && data.rates) {
        for (const [code, rVal] of Object.entries(data.rates)) {
          const r = Number(rVal);
          if (r > 0) nextRates[code.toUpperCase()] = +(1 / r).toFixed(6);
        }
        const cache = { rates: nextRates, date: data.date || today, source: 'ECB / Frankfurter', fetchedAt: today };
        this.saveCache(cache);
        return { cache, updated: true };
      }
    } catch {}

    return { cache: currentCache, updated: false };
  }
}

// -------------------------------------------------------------------------
// מנוע התחשבנות חו״ל וארנקי מזומן v8.8.0 (Per-Wallet Cash Accounting + itineraryOnly Guard)
// - כל צד (רונן / עדי / משותף) מחזיק ארנק מזומן נפרד עם שער יום הטעינה הנעול שלו.
// - טעינת מזומן (pool_deposit) אינה יוצרת חוב לפני השימוש בפועל (0 ש״ח חוב).
// - הוצאה במזומן (shared_pool) מורידה אך ורק מארנק המשלם שנבחר (paidBy),
//   תוך שימוש בשער הנעול של אותו ארנק, ללא זליגה לארנק של הצד השני!
// - במקרה של הוצאה במזומן מעבר ליתרה שנטענה (overdraft), היתרה נשארת 0
//   והחריגה נמדדת בנפרד ללא Desync בין הסה״כ לארנקים.
// -------------------------------------------------------------------------
const SAFE_INT = (v) => {
  const n = Math.round(Number(v) || 0);
  return Number.isFinite(n) ? n : 0;
};

const ENTRY_TYPE_RANK = {
  pool_deposit: 0,
  expense: 1,
  pool_refund: 2,
  settlement: 3
};

function sortTripEntriesChrono(list = []) {
  return [...list].sort((a, b) => {
    const da = String(a?.date || '');
    const db = String(b?.date || '');
    if (da !== db) return da.localeCompare(db);
    const ra = ENTRY_TYPE_RANK[a?.entryType] ?? 1;
    const rb = ENTRY_TYPE_RANK[b?.entryType] ?? 1;
    if (ra !== rb) return ra - rb;
    const ta = String(a?.createdAt || a?.updatedAt || '');
    const tb = String(b?.createdAt || b?.updatedAt || '');
    return ta.localeCompare(tb);
  });
}

function allocateProportional(totalToConsume, buckets) {
  const keys = ['ronen', 'adi', 'joint'];
  const totalAvail = keys.reduce((s, k) => s + Math.max(0, buckets[k] || 0), 0);
  const out = { ronen: 0, adi: 0, joint: 0 };
  if (totalToConsume <= 0 || totalAvail <= 0) return out;
  const take = Math.min(totalToConsume, totalAvail);
  if (take === totalAvail) {
    for (const k of keys) out[k] = Math.max(0, buckets[k] || 0);
    return out;
  }
  const exact = keys.map(k => {
    const avail = Math.max(0, buckets[k] || 0);
    const raw = (avail * take) / totalAvail;
    const fl = Math.min(avail, Math.floor(raw));
    return { k, avail, fl, rem: raw - fl };
  });
  let used = exact.reduce((s, x) => s + x.fl, 0);
  let left = take - used;
  exact.sort((a, b) => b.rem - a.rem || b.avail - a.avail);
  for (const x of exact) {
    if (left <= 0) break;
    if (x.fl < x.avail) {
      x.fl += 1;
      left -= 1;
    }
  }
  for (const x of exact) out[x.k] = x.fl;
  return out;
}

function computeExpenseShares(entry, totalAg) {
  const amt = Math.max(0, SAFE_INT(totalAg));
  const split = entry?.splitType || 'equal';
  const paidBy = entry?.paidBy || 'ronen';
  if (split === 'equal') {
    const adi = Math.floor(amt / 2);
    return { ronen: amt - adi, adi };
  }
  if (split === 'for_other') {
    if (paidBy === 'ronen') return { ronen: 0, adi: amt };
    if (paidBy === 'adi') return { ronen: amt, adi: 0 };
    const adi = Math.floor(amt / 2);
    return { ronen: amt - adi, adi };
  }
  if (split === 'for_self') {
    if (paidBy === 'ronen') return { ronen: amt, adi: 0 };
    if (paidBy === 'adi') return { ronen: 0, adi: amt };
    const adi = Math.floor(amt / 2);
    return { ronen: amt - adi, adi };
  }
  if (split === 'custom') {
    const origTotal = Math.max(0, SAFE_INT(entry?.amountAgorot));
    const origRonen = Math.min(origTotal, Math.max(0, SAFE_INT(entry?.ronenShareAgorot)));
    const ronen = origTotal > 0 && origTotal !== amt
      ? Math.min(amt, Math.max(0, Math.round((origRonen * amt) / origTotal)))
      : Math.min(amt, origRonen);
    return { ronen, adi: amt - ronen };
  }
  const adi = Math.floor(amt / 2);
  return { ronen: amt - adi, adi };
}

function consumeSingleWallet(owners, walletKey, spCents, fallbackAgorot, overdraftRate = 0) {
  const k = (walletKey === 'ronen' || walletKey === 'adi') ? walletKey : 'joint';
  const o = owners[k];
  const reqCents = Math.max(0, SAFE_INT(spCents));
  const availCents = Math.max(0, o.remainingCents);
  const takeCents = Math.min(reqCents, availCents);

  const takenCents = { ronen: 0, adi: 0, joint: 0 };
  const takenAg = { ronen: 0, adi: 0, joint: 0 };

  let coveredAg = 0;
  if (takeCents > 0) {
    if (takeCents >= o.remainingCents) {
      coveredAg = Math.max(0, o.remainingAgorot);
    } else if (o.remainingCents > 0) {
      coveredAg = Math.min(o.remainingAgorot, Math.round((o.remainingAgorot * takeCents) / o.remainingCents));
    }
    o.remainingCents -= takeCents;
    o.remainingAgorot -= coveredAg;
    o.spentCents += takeCents;
    o.spentAgorot += coveredAg;
    takenCents[k] = takeCents;
    takenAg[k] = coveredAg;
  }

  const overCents = Math.max(0, reqCents - takeCents);
  const targetAg = Math.max(0, SAFE_INT(fallbackAgorot));
  let shortfallAg = 0;

  if (overCents > 0) {
    if (overdraftRate > 0) {
      shortfallAg = Math.max(0, Math.round(overCents * overdraftRate));
    } else if (takeCents === 0) {
      shortfallAg = targetAg;
    } else if (reqCents > 0) {
      shortfallAg = Math.max(0, Math.round((targetAg * overCents) / reqCents));
    }
    o.overdraftCents += overCents;
    o.overdraftAgorot += shortfallAg;
    takenAg[k] += shortfallAg;
  }

  const effectiveAg = takenAg.ronen + takenAg.adi + takenAg.joint;
  return {
    walletKey: k,
    takenCents,
    takenAg,
    coveredAg,
    overCents,
    shortfallAg,
    effectiveAg: effectiveAg > 0 ? effectiveAg : targetAg
  };
}

function formatTripDayRelative(iso = '') {
  const s = String(iso || '').trim().slice(0, 10);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return s ? formatShortHebDate(s).replace(/באיחור/g, 'לפני') : '';
  const today = todayISO(0);
  const tm = today.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const dUtc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const tUtc = tm ? Date.UTC(Number(tm[1]), Number(tm[2]) - 1, Number(tm[3])) : dUtc;
  const diff = Math.round((dUtc - tUtc) / 86400000);
  if (diff === 0) return 'היום';
  if (diff === -1) return 'אתמול';
  if (diff === -2) return 'לפני יומיים';
  if (diff < -2 && diff >= -30) return `לפני ${Math.abs(diff)} ימים`;
  if (diff === 1) return 'מחר';
  if (diff > 1 && diff <= 30) return `בעוד ${diff} ימים`;
  return `${Number(m[3])}/${Number(m[2])}`;
}

export class TravelFinanceEngine {
  static _normalizeTripsList(tripsInput) {
    if (!tripsInput) return [];
    if (Array.isArray(tripsInput)) return tripsInput.filter(Boolean);
    if (typeof tripsInput === 'object') return Object.values(tripsInput).filter(Boolean);
    return [];
  }

  static _isItineraryOnlyTrip(t, metaMap = null) {
    if (!t || !t.id) return false;
    if (t.itineraryOnly) return true;
    let m = metaMap;
    if (!m && typeof localStorage !== 'undefined') {
      try { m = JSON.parse(localStorage.getItem('ra_v86_trip_meta_v1') || '{}') || {}; } catch { m = {}; }
    }
    return Boolean(m && m[t.id]?.itineraryOnly);
  }

  // Strictly excludes itineraryOnly: true trips so Apple Pay, Home Boot & 0ms Snapshot never hijack daily home expenses
  static getActiveExpenseTrip(tripsInput) {
    const list = this._normalizeTripsList(tripsInput);
    let m = null;
    if (typeof localStorage !== 'undefined') {
      try { m = JSON.parse(localStorage.getItem('ra_v86_trip_meta_v1') || '{}') || {}; } catch { m = {}; }
    }
    return list.find(t => t && t.id && (t.status === 'active' || t.isActive || t.active) && !this._isItineraryOnlyTrip(t, m)) || null;
  }

  // Returns an active Israeli day-trip (itineraryOnly: true) for the lightweight Home quick-jump capsule
  static getActiveDayTrip(tripsInput) {
    const list = this._normalizeTripsList(tripsInput);
    let m = null;
    if (typeof localStorage !== 'undefined') {
      try { m = JSON.parse(localStorage.getItem('ra_v86_trip_meta_v1') || '{}') || {}; } catch { m = {}; }
    }
    return list.find(t => t && t.id && (t.status === 'active' || t.isActive || t.active) && this._isItineraryOnlyTrip(t, m)) || null;
  }

  // Package B (v8.7.0): Resolve active trip leg (e.g. NYC vs Cruise) for a given ISO date
  static getActiveLegForDate(trip, dateIso = '') {
    const legs = Array.isArray(trip?.legs) ? trip.legs : [];
    if (!legs.length) return null;
    const d = String(dateIso || todayISO(0)).slice(0, 10);
    return legs.find(l => l && l.startDate && l.endDate && d >= l.startDate && d <= l.endDate)
      || legs.find(l => l && l.startDate && !l.endDate && d >= l.startDate)
      || legs[0]
      || null;
  }

  static entryDelta(entry, summary = null) {
    if (!entry) return 0;
    if (summary && summary.entryDeltas instanceof Map && entry.id && summary.entryDeltas.has(entry.id)) {
      return summary.entryDeltas.get(entry.id);
    }
    const amt = Math.max(0, SAFE_INT(entry.amountAgorot));

    if (entry.entryType === 'settlement') {
      return entry.paidBy === 'adi' ? -amt : amt;
    }
    if (entry.entryType === 'pool_deposit') {
      return 0;
    }
    if (entry.entryType === 'pool_refund') {
      const isOwnersRet = entry.paidBy === 'owners'
        || (entry.paidBy === 'joint' && (entry.splitType === 'for_self' || String(entry.notes || '').includes('pool_closeout:owners')));
      if (isOwnersRet || entry.paidBy === 'joint') return 0;
      const half = Math.floor(amt / 2);
      return entry.paidBy === 'ronen' ? -half : half;
    }

    if (entry.paymentMethod === 'joint_card') return 0;
    const shares = computeExpenseShares(entry, amt);
    if (entry.paidBy === 'ronen') return amt - shares.ronen;
    if (entry.paidBy === 'adi') return -shares.ronen;
    const contribR = amt - Math.floor(amt / 2);
    return contribR - shares.ronen;
  }

  static computeTripSummary(trip, allTripExpenses = [], fxCache = null) {
    const entries = sortTripEntriesChrono((allTripExpenses || []).filter(e => e && e.tripId === trip.id));

    const fallbackPoolRate = FxEngine.getRate(fxCache, trip.currency).rate || 1;
    let balanceAgorot = 0;
    let personalDirectBalanceAgorot = 0;
    let poolUsageBalanceAgorot = 0;
    let poolCloseoutBalanceAgorot = 0;
    let settlementBalanceAgorot = 0;

    let totalCostAgorot = 0;
    let preTripCostAgorot = 0;
    let onTripCostAgorot = 0;

    let poolDepositedCents = 0;
    let poolDepositedAgorot = 0;
    let poolSpentCents = 0;
    let poolSpentAgorot = 0;
    let poolRefundedCents = 0;
    let poolRefundedAgorot = 0;
    let poolOverdraftCents = 0;
    let poolWeightedRate = fallbackPoolRate;

    const makeOwner = () => ({
      depositedCents: 0,
      depositedAgorot: 0,
      spentCents: 0,
      spentAgorot: 0,
      refundedCents: 0,
      refundedAgorot: 0,
      remainingCents: 0,
      remainingAgorot: 0,
      overdraftCents: 0,
      overdraftAgorot: 0,
      weightedRate: fallbackPoolRate
    });
    const owners = { ronen: makeOwner(), adi: makeOwner(), joint: makeOwner() };
    const entryDeltas = new Map();
    const entryMeta = new Map();

    const byCategory = {};
    const byMethod = { personal_card: 0, personal_cash: 0, joint_card: 0, shared_pool: 0 };
    const onTripDaysSet = new Set();

    const syncPoolWeightedRate = () => {
      const remC = owners.ronen.remainingCents + owners.adi.remainingCents + owners.joint.remainingCents;
      const remAg = owners.ronen.remainingAgorot + owners.adi.remainingAgorot + owners.joint.remainingAgorot;
      if (remC > 0 && remAg > 0) {
        poolWeightedRate = remAg / remC;
      } else if (poolDepositedCents > 0 && poolDepositedAgorot > 0) {
        poolWeightedRate = poolDepositedAgorot / poolDepositedCents;
      } else {
        poolWeightedRate = fallbackPoolRate;
      }
      for (const k of ['ronen', 'adi', 'joint']) {
        const o = owners[k];
        if (o.remainingCents > 0 && o.remainingAgorot > 0) o.weightedRate = +(o.remainingAgorot / o.remainingCents).toFixed(6);
        else if (o.depositedCents > 0 && o.depositedAgorot > 0) o.weightedRate = +(o.depositedAgorot / o.depositedCents).toFixed(6);
        else o.weightedRate = +poolWeightedRate.toFixed(6);
      }
    };

    for (const e of entries) {
      let delta = 0;
      const amtAg = Math.max(0, SAFE_INT(e.amountAgorot));

      if (e.entryType === 'pool_deposit') {
        const depCents = e.currency === trip.currency
          ? Math.max(0, SAFE_INT(e.foreignCents))
          : Math.max(0, Math.round(amtAg / (poolWeightedRate || fallbackPoolRate || 1)));
        const ownerKey = (e.paidBy === 'ronen' || e.paidBy === 'adi') ? e.paidBy : 'joint';
        const o = owners[ownerKey];
        o.depositedCents += depCents;
        o.depositedAgorot += amtAg;
        o.remainingCents += depCents;
        o.remainingAgorot += amtAg;

        poolDepositedCents += depCents;
        poolDepositedAgorot += amtAg;
        syncPoolWeightedRate();

        // Zero phantom debt on deposit!
        delta = 0;
        entryMeta.set(e.id, { kind: 'pool_deposit', ownerKey, depCents, depAgorot: amtAg });
      } else if (e.entryType === 'pool_refund') {
        const refCents = e.currency === trip.currency
          ? Math.max(0, SAFE_INT(e.foreignCents))
          : Math.max(0, Math.round(amtAg / (poolWeightedRate || fallbackPoolRate || 1)));

        const remBefore = owners.ronen.remainingCents + owners.adi.remainingCents + owners.joint.remainingCents;
        const takeCents = Math.min(refCents, remBefore);
        const takenCents = allocateProportional(takeCents, {
          ronen: owners.ronen.remainingCents,
          adi: owners.adi.remainingCents,
          joint: owners.joint.remainingCents
        });

        const retAg = { ronen: 0, adi: 0, joint: 0 };
        for (const k of ['ronen', 'adi', 'joint']) {
          const c = takenCents[k];
          if (c <= 0) continue;
          const o = owners[k];
          const ag = c >= o.remainingCents
            ? Math.max(0, o.remainingAgorot)
            : Math.min(o.remainingAgorot, Math.round((o.remainingAgorot * c) / o.remainingCents));
          o.remainingCents -= c;
          o.remainingAgorot -= ag;
          o.refundedCents += c;
          o.refundedAgorot += ag;
          retAg[k] = ag;
        }

        const totalRetAg = retAg.ronen + retAg.adi + retAg.joint;
        const effectiveRetAg = totalRetAg > 0 ? totalRetAg : amtAg;
        const ownedR = totalRetAg > 0
          ? (retAg.ronen + (retAg.joint - Math.floor(retAg.joint / 2)))
          : (effectiveRetAg - Math.floor(effectiveRetAg / 2));

        const isOwnersReturn = e.paidBy === 'owners'
          || (e.paidBy === 'joint' && (e.splitType === 'for_self' || String(e.notes || '').includes('pool_closeout:owners')));
        const keeper = isOwnersReturn ? 'owners' : (e.paidBy || 'joint');
        if (keeper === 'owners') {
          delta = 0;
        } else if (keeper === 'ronen') {
          delta = ownedR - effectiveRetAg;
        } else if (keeper === 'adi') {
          delta = ownedR;
        } else {
          const receivedR = effectiveRetAg - Math.floor(effectiveRetAg / 2);
          delta = ownedR - receivedR;
        }

        poolRefundedCents += takeCents;
        poolRefundedAgorot += effectiveRetAg;
        poolCloseoutBalanceAgorot += delta;
        syncPoolWeightedRate();

        entryMeta.set(e.id, { kind: 'pool_refund', keeper, takenCents, retAg, effectiveRetAg });
      } else if (e.entryType === 'settlement') {
        delta = e.paidBy === 'adi' ? -amtAg : amtAg;
        settlementBalanceAgorot += delta;
        entryMeta.set(e.id, { kind: 'settlement' });
      } else if (e.entryType === 'expense') {
        let effectiveCostAg = amtAg;

        if (e.paymentMethod === 'shared_pool') {
          const walletKey = (e.paidBy === 'ronen' || e.paidBy === 'adi') ? e.paidBy : 'joint';
          const walletRate = owners[walletKey].weightedRate || poolWeightedRate || fallbackPoolRate || 1;
          const spCents = e.currency === trip.currency
            ? Math.max(0, SAFE_INT(e.foreignCents))
            : Math.max(0, Math.round(amtAg / walletRate));

          // Direct per-wallet deduction (Option B: each person holds their own cash!)
          const entryOverRate = e.currency === trip.currency
            ? (Number(e.overdraftRate) > 0 ? Number(e.overdraftRate) : (e.rateUsed > 0 && Math.abs(e.rateUsed - walletRate) > 1e-5 ? e.rateUsed : fallbackPoolRate))
            : 0;
          const cons = consumeSingleWallet(owners, walletKey, spCents, amtAg, entryOverRate);
          effectiveCostAg = cons.effectiveAg;

          const shares = computeExpenseShares(e, effectiveCostAg);
          const contribR = cons.takenAg.ronen + (cons.takenAg.joint - Math.floor(cons.takenAg.joint / 2));
          delta = contribR - shares.ronen;

          poolSpentCents += spCents;
          poolSpentAgorot += effectiveCostAg;
          poolOverdraftCents += cons.overCents;
          poolUsageBalanceAgorot += delta;
          syncPoolWeightedRate();

          const effRate = spCents > 0 ? +(effectiveCostAg / spCents).toFixed(6) : walletRate;
          entryMeta.set(e.id, {
            kind: 'shared_pool_expense',
            walletKey: cons.walletKey,
            walletCents: spCents,
            fundedCents: cons.takenCents,
            fundedAgorot: cons.takenAg,
            overCents: cons.overCents,
            effectiveCostAg,
            effectiveRate: effRate,
            shares
          });
        } else if (e.paymentMethod === 'joint_card') {
          delta = 0;
          entryMeta.set(e.id, { kind: 'joint_card', effectiveCostAg: amtAg });
        } else {
          const shares = computeExpenseShares(e, amtAg);
          if (e.paidBy === 'ronen') {
            delta = amtAg - shares.ronen;
          } else if (e.paidBy === 'adi') {
            delta = -shares.ronen;
          } else {
            // Safe fallback if paidBy === 'joint' on personal_card/personal_cash
            const contribR = amtAg - Math.floor(amtAg / 2);
            delta = contribR - shares.ronen;
          }
          personalDirectBalanceAgorot += delta;
          entryMeta.set(e.id, { kind: 'personal', effectiveCostAg: amtAg, shares });
        }

        totalCostAgorot += effectiveCostAg;
        if (trip.startDate && e.date < trip.startDate) {
          preTripCostAgorot += effectiveCostAg;
        } else {
          onTripCostAgorot += effectiveCostAg;
          onTripDaysSet.add(e.date);
        }
        byCategory[e.category] = (byCategory[e.category] || 0) + effectiveCostAg;
        byMethod[e.paymentMethod] = (byMethod[e.paymentMethod] || 0) + effectiveCostAg;
      }

      balanceAgorot += delta;
      if (e.id) entryDeltas.set(e.id, delta);
    }

    let activeDaysCount = onTripDaysSet.size;
    if (trip.startDate) {
      const tStart = parseLocalDate(trip.startDate);
      const todayD = parseLocalDate(todayISO(0));
      const tEnd = trip.endDate ? parseLocalDate(trip.endDate) : todayD;
      const capEnd = tEnd < todayD ? tEnd : todayD;
      if (tStart && capEnd >= tStart) {
        const spanDays = Math.floor((capEnd - tStart) / 86400000) + 1;
        activeDaysCount = Math.max(activeDaysCount, spanDays);
      }
    }
    const dailyAvgAgorot = activeDaysCount > 0 ? Math.round(onTripCostAgorot / activeDaysCount) : 0;

    const expenseOnly = entries.filter(e => e.entryType === 'expense').reverse();
    const ledgerEvents = entries.filter(e => e.entryType !== 'expense').reverse();

    const preTripItems = [];
    const dayMap = new Map();
    for (const e of expenseOnly) {
      if (trip.startDate && e.date < trip.startDate) {
        preTripItems.push(e);
      } else {
        if (!dayMap.has(e.date)) dayMap.set(e.date, []);
        dayMap.get(e.date).push(e);
      }
    }

    const dayGroups = [];
    const sortedDays = Array.from(dayMap.keys()).sort((a, b) => b.localeCompare(a));
    const startLocal = trip.startDate ? parseLocalDate(trip.startDate) : null;
    for (const dISO of sortedDays) {
      const items = dayMap.get(dISO);
      const dayTotalAgorot = items.reduce((s, x) => {
        const meta = entryMeta.get(x.id);
        return s + (meta?.effectiveCostAg ?? SAFE_INT(x.amountAgorot));
      }, 0);
      let dayLabel = formatTripDayRelative(dISO);
      const dLocal = parseLocalDate(dISO);
      if (startLocal && dLocal) {
        const dayNum = Math.round((dLocal - startLocal) / 86400000) + 1;
        const hebWeekday = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'][dLocal.getDay()];
        const ddm = `${dLocal.getDate()}/${dLocal.getMonth() + 1}`;
        dayLabel = dayNum >= 1 ? `יום ${dayNum} • יום ${hebWeekday} (${ddm})` : `${hebWeekday} (${ddm})`;
      } else if (dLocal) {
        const hebWeekday = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'][dLocal.getDay()];
        dayLabel = `${dayLabel} (${hebWeekday} ${dLocal.getDate()}/${dLocal.getMonth() + 1})`;
      }
      dayGroups.push({ date: dISO, label: dayLabel, totalAgorot: dayTotalAgorot, items });
    }

    const direction = balanceAgorot > 0
      ? { debtor: 'adi', creditor: 'ronen', amountAgorot: balanceAgorot, shortText: `עדי ← רונן ${formatILS(balanceAgorot)}`, fullText: `עדי צריכה להחזיר לרונן ${formatILS(balanceAgorot)}`, headline: '👩🏻 עדי צריכה להחזיר לרונן 👨🏻‍💻' }
      : balanceAgorot < 0
        ? { debtor: 'ronen', creditor: 'adi', amountAgorot: Math.abs(balanceAgorot), shortText: `רונן ← עדי ${formatILS(Math.abs(balanceAgorot))}`, fullText: `רונן צריך להחזיר לעדי ${formatILS(Math.abs(balanceAgorot))}`, headline: '👨🏻‍💻 רונן צריך להחזיר לעדי 👩🏻' }
        : { debtor: null, creditor: null, amountAgorot: 0, shortText: 'מאוזנים ✨', fullText: 'חשבון הטיול מאוזן לגמרי ✨', headline: 'חשבון הטיול מאוזן לגמרי ✨' };

    // Always guaranteed invariant: remainingCents === sum(owners.remainingCents), remainingAgorot === sum(owners.remainingAgorot)
    const remainingCents = owners.ronen.remainingCents + owners.adi.remainingCents + owners.joint.remainingCents;
    const remainingAgorot = owners.ronen.remainingAgorot + owners.adi.remainingAgorot + owners.joint.remainingAgorot;

    return {
      entries,
      expenseOnly,
      ledgerEvents,
      preTripItems,
      dayGroups,
      balanceAgorot,
      balanceBreakdown: {
        personalDirectAgorot: personalDirectBalanceAgorot,
        poolUsageAgorot: poolUsageBalanceAgorot,
        poolCloseoutAgorot: poolCloseoutBalanceAgorot,
        settlementAgorot: settlementBalanceAgorot
      },
      entryDeltas,
      entryMeta,
      direction,
      totalCostAgorot,
      preTripCostAgorot,
      onTripCostAgorot,
      activeDaysCount,
      dailyAvgAgorot,
      byCategory,
      byMethod,
      pool: {
        depositedCents: poolDepositedCents,
        depositedAgorot: poolDepositedAgorot,
        spentCents: poolSpentCents,
        spentAgorot: poolSpentAgorot,
        refundedCents: poolRefundedCents,
        refundedAgorot: poolRefundedAgorot,
        overdraftCents: poolOverdraftCents,
        remainingCents,
        remainingAgorot,
        weightedRate: +poolWeightedRate.toFixed(6),
        owners
      }
    };
  }

  static previewNextEntryDelta(trip, allTripExpenses = [], candidateEntry = null, fxCache = null) {
    if (!trip || !candidateEntry) return { delta: 0, effectiveCostAg: 0, meta: null };
    const previewId = candidateEntry.id || '__v821_preview__';
    const probe = {
      ...candidateEntry,
      id: previewId,
      tripId: trip.id,
      date: candidateEntry.date || todayISO(0),
      createdAt: candidateEntry.createdAt || '9999-12-31T23:59:59.999Z'
    };
    const sum = this.computeTripSummary(trip, [...(allTripExpenses || []).filter(x => x && x.id !== previewId), probe], fxCache);
    const delta = sum.entryDeltas.get(previewId) || 0;
    const meta = sum.entryMeta.get(previewId) || null;
    return {
      delta,
      effectiveCostAg: meta?.effectiveCostAg ?? Math.max(0, SAFE_INT(candidateEntry.amountAgorot)),
      meta,
      poolAfter: sum.pool
    };
  }
}

export function computeTripFinishProjection(trip, sum, poolAction, fxCache) {
  const remCents = Math.max(0, sum?.pool?.remainingCents || 0);
  const poolRate = sum.pool.weightedRate || FxEngine.getRate(fxCache, trip.currency).rate;
  const owners = sum.pool.owners || {
    ronen: { remainingCents: 0, remainingAgorot: 0 },
    adi: { remainingCents: 0, remainingAgorot: 0 },
    joint: { remainingCents: remCents, remainingAgorot: Math.round(remCents * poolRate) }
  };
  const ownerTotalAg = (owners.ronen?.remainingAgorot || 0) + (owners.adi?.remainingAgorot || 0) + (owners.joint?.remainingAgorot || 0);
  const refundAgorot = ownerTotalAg > 0 ? ownerTotalAg : Math.round(remCents * poolRate);
  const ownedR = ownerTotalAg > 0
    ? ((owners.ronen?.remainingAgorot || 0) + ((owners.joint?.remainingAgorot || 0) - Math.floor((owners.joint?.remainingAgorot || 0) / 2)))
    : (refundAgorot - Math.floor(refundAgorot / 2));
  const ownedA = refundAgorot - ownedR;
  const halfRefund = Math.floor(refundAgorot / 2);

  let poolDelta = 0;
  if (remCents > 0) {
    if (poolAction === 'owners' || poolAction === 'skip') {
      poolDelta = 0;
    } else if (poolAction === 'ronen') {
      poolDelta = ownedR - refundAgorot;
    } else if (poolAction === 'adi') {
      poolDelta = ownedR;
    } else if (poolAction === 'joint') {
      const receivedR = refundAgorot - Math.floor(refundAgorot / 2);
      poolDelta = ownedR - receivedR;
    }
  }

  const projectedBalance = sum.balanceAgorot + poolDelta;
  return {
    remCents,
    poolRate,
    refundAgorot,
    halfRefund,
    ownedR,
    ownedA,
    ronenKeepDelta: ownedR - refundAgorot,
    adiKeepDelta: ownedR,
    jointSplitDelta: ownedR - (refundAgorot - Math.floor(refundAgorot / 2)),
    poolDelta,
    projectedBalance
  };
}

export class FeedbackEngine {
  static ctx = null;
  static play(type = 'pop', enabled = true) {
    if (navigator.vibrate) try { navigator.vibrate(type === 'complete' ? [10, 22, 14] : 7); } catch {}
    if (!enabled) return;
    setTimeout(() => {
      try {
        if (!this.ctx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return;
          this.ctx = new AC();
        }
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.connect(gain); gain.connect(this.ctx.destination);
        if (type === 'complete') {
          osc.type = 'sine';
          osc.frequency.setValueAtTime(523.25, now);
          osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.1);
          gain.gain.setValueAtTime(0.08, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
          osc.start(now); osc.stop(now + 0.21);
        } else if (type === 'coin') {
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(880, now);
          osc.frequency.setValueAtTime(1174.66, now + 0.06);
          gain.gain.setValueAtTime(0.07, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
          osc.start(now); osc.stop(now + 0.21);
        } else {
          osc.type = 'sine';
          osc.frequency.setValueAtTime(440, now);
          osc.frequency.exponentialRampToValueAtTime(580, now + 0.05);
          gain.gain.setValueAtTime(0.04, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
          osc.start(now); osc.stop(now + 0.09);
        }
      } catch {}
    }, 0);
  }

  static confetti() {
    const canvas = document.getElementById('confetti-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth; canvas.height = window.innerHeight;
    const colors = ['#4f46e5', '#10b981', '#ec4899', '#f59e0b', '#38bdf8'];
    const pts = Array.from({ length: 42 }, () => ({
      x: canvas.width * (0.25 + Math.random() * 0.5), y: canvas.height * 0.35,
      vx: (Math.random() - 0.5) * 10, vy: -(4 + Math.random() * 8),
      s: 5 + Math.random() * 4, c: colors[Math.floor(Math.random() * colors.length)],
      r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.24, life: 1
    }));
    let f = 0;
    const tick = () => {
      f++;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      let alive = false;
      for (const p of pts) {
        p.x += p.vx; p.y += p.vy; p.vy += 0.36; p.r += p.vr; p.life -= 0.02;
        if (p.life > 0) {
          alive = true;
          ctx.save(); ctx.globalAlpha = p.life; ctx.translate(p.x, p.y); ctx.rotate(p.r);
          ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 2, p.s, p.s * 0.65); ctx.restore();
        }
      }
      if (alive && f < 80) requestAnimationFrame(tick);
      else ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
    requestAnimationFrame(tick);
  }
}

export class FinanceEngine {
  static isToJointType(exp) {
    return Boolean(exp && (exp.splitType === 'to_joint' || exp.splitType === 'joint_transfer'));
  }

  static expenseDelta(exp) {
    if (!exp) return 0;
    if (this.isToJointType(exp)) return 0;
    if (exp.paymentMethod === 'joint_card' && exp.splitType !== 'settlement') return 0;
    if (exp.splitType === 'settlement') return exp.paidBy === 'adi' ? -SAFE_INT(exp.amountAgorot) : SAFE_INT(exp.amountAgorot);
    return exp.paidBy === 'ronen' ? SAFE_INT(exp.adiShareAgorot) : -SAFE_INT(exp.ronenShareAgorot);
  }

  static computeSummary(expenses = []) {
    let balanceAgorot = 0, personalRonenAgorot = 0, personalAdiAgorot = 0, jointCardAgorot = 0, thisMonthTotalAgorot = 0;
    const byCategory = {};
    const monthPrefix = todayISO(0).slice(0, 7);

    const personalChrono = expenses
      .filter(e => !this.isToJointType(e) && (e.paymentMethod === 'personal' || e.splitType === 'settlement'))
      .sort((a, b) => (a.date + (a.createdAt || a.updatedAt)).localeCompare(b.date + (b.createdAt || b.updatedAt)));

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
        .sort((a, b) => (a.date + (a.createdAt || a.updatedAt)).localeCompare(b.date + (b.createdAt || b.updatedAt)));
      let run = 0;
      let zeroIdx = -1;
      chrono.forEach((e, idx) => {
        run += e.splitType === 'to_joint' ? SAFE_INT(e.amountAgorot) : -SAFE_INT(e.amountAgorot);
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
      .sort((a, b) => (b.date + b.updatedAt).localeCompare(a.date + a.updatedAt));
    const settledToJoint = [...tjRonen.settled, ...tjAdi.settled]
      .sort((a, b) => (b.date + b.updatedAt).localeCompare(a.date + a.updatedAt));

    for (const e of expenses) {
      if (this.isToJointType(e)) continue;
      balanceAgorot += this.expenseDelta(e);
      if (e.splitType === 'settlement') continue;
      const amt = SAFE_INT(e.amountAgorot);
      if (e.paymentMethod === 'joint_card') jointCardAgorot += amt;
      else if (e.paidBy === 'ronen') personalRonenAgorot += amt;
      else personalAdiAgorot += amt;
      if ((e.date || '').startsWith(monthPrefix)) thisMonthTotalAgorot += amt;
      byCategory[e.category] = (byCategory[e.category] || 0) + amt;
    }

    const direction = balanceAgorot > 0
      ? { debtor: 'adi', creditor: 'ronen', amountAgorot: balanceAgorot, shortText: `עדי ← רונן ${formatILS(balanceAgorot)}`, fullText: `עדי צריכה להחזיר לרונן ${formatILS(balanceAgorot)}`, headline: '👩🏻 עדי צריכה להחזיר לרונן 👨🏻‍💻' }
      : balanceAgorot < 0
        ? { debtor: 'ronen', creditor: 'adi', amountAgorot: Math.abs(balanceAgorot), shortText: `רונן ← עדי ${formatILS(Math.abs(balanceAgorot))}`, fullText: `רונן צריך להחזיר לעדי ${formatILS(Math.abs(balanceAgorot))}`, headline: '👨🏻‍💻 רונן צריך להחזיר לעדי 👩🏻' }
        : { debtor: null, creditor: null, amountAgorot: 0, shortText: 'מאוזנים ✨', fullText: 'החשבון ביניכם מאוזן לגמרי ✨', headline: 'החשבון ביניכם מאוזן לגמרי ✨' };

    return {
      balanceAgorot, direction, personalRonenAgorot, personalAdiAgorot,
      jointCardAgorot, thisMonthTotalAgorot, byCategory,
      openPersonal, settledPersonal,
      owedToJointRonenAgorot, owedToJointAdiAgorot, owedToJointTotalAgorot,
      openToJoint, settledToJoint
    };
  }
}

export class AlertEngine {
  static classifyTask(task) {
    if (task.done) return 'done';
    if (!task.dueDate) return 'later';
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const due = parseLocalDate(task.dueDate, task.dueTime);
    if (!due) return 'later';
    const diff = Math.round((new Date(due.getFullYear(), due.getMonth(), due.getDate()) - todayStart) / 86400000);
    if (diff < 0 || (diff === 0 && task.dueTime && due < now)) return 'overdue';
    if (diff === 0) return 'today';
    if (diff <= 7) return 'week';
    return 'later';
  }

  static getUrgentDeadlineTasks(tasks = []) {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    return tasks.filter(t => {
      if (t.done || !t.dueDate) return false;
      const d = parseLocalDate(t.dueDate, t.dueTime);
      if (!d) return false;
      return Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - todayStart) / 86400000) <= 3;
    }).sort((a, b) => (a.dueDate + (a.dueTime || '23:59')).localeCompare(b.dueDate + (b.dueTime || '23:59')));
  }

  static checkBrowserNotifications(tasks = [], settings = DEFAULT_SETTINGS) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    let map = {};
    try { map = JSON.parse(localStorage.getItem(KEYS.NOTIFIED) || '{}'); } catch {}
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    let changed = false;

    for (const t of tasks) {
      if (t.done || !t.dueDate) continue;
      const d = parseLocalDate(t.dueDate, t.dueTime);
      if (!d) continue;
      const diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - todayStart) / 86400000);
      const lead = t.remindLead !== undefined ? Number(t.remindLead) : settings.alertLeadDays;

      let bucket = null, title = '';
      if (diff < 0) { bucket = 'overdue_' + todayISO(0); title = '🔥 משימה באיחור!'; }
      else if (diff === 0) { bucket = 'today_' + todayISO(0); title = t.dueTime ? `⏰ היום עד ${t.dueTime}` : '⏰ דדליין היום!'; }
      else if (diff <= lead) { bucket = `lead_${diff}_${todayISO(0)}`; title = diff === 1 ? '📅 מחר הדדליין' : `📅 עוד ${diff} ימים לדדליין`; }

      if (bucket) {
        const key = `${t.id}__${bucket}`;
        if (!map[key]) {
          map[key] = Date.now();
          changed = true;
          try { new Notification(title, { body: t.title, tag: key }); } catch {}
        }
      }
    }
    if (changed) localStorage.setItem(KEYS.NOTIFIED, JSON.stringify(map));
  }

  static escapeICS(s = '') {
    return String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
  }

  static formatICSLocalStamp(d) {
    return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}00`;
  }

  static buildVEvent(task) {
    if (!task.dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(task.dueDate)) return '';
    const dc = task.dueDate.replace(/-/g, '');
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    const hasTime = Boolean(task.dueTime && /^\d{2}:\d{2}$/.test(task.dueTime));
    const rawLead = task.remindLead !== undefined && task.remindLead !== '' ? Number(task.remindLead) : 1;
    const leadDays = Number.isFinite(rawLead) ? Math.max(0, Math.round(rawLead)) : 1;

    let dt = [];
    const alarms = [];
    const [y, mo, da] = task.dueDate.split('-').map(Number);

    if (hasTime) {
      const [hh, mm] = task.dueTime.split(':').map(Number);
      const startD = new Date(y, mo - 1, da, hh, mm, 0, 0);
      const endD = new Date(startD.getTime() + 60 * 60000);
      dt = [`DTSTART:${this.formatICSLocalStamp(startD)}`, `DTEND:${this.formatICSLocalStamp(endD)}`];
      if (leadDays > 0) alarms.push(`BEGIN:VALARM\r\nTRIGGER:-P${leadDays}D\r\nACTION:DISPLAY\r\nDESCRIPTION:${this.escapeICS('תזכורת דדליין: ' + task.title)}\r\nEND:VALARM`);
      alarms.push(`BEGIN:VALARM\r\nTRIGGER:-PT1H\r\nACTION:DISPLAY\r\nDESCRIPTION:${this.escapeICS('עוד שעה דדליין: ' + task.title)}\r\nEND:VALARM`);
      if (leadDays === 0) alarms.push(`BEGIN:VALARM\r\nTRIGGER:-PT15M\r\nACTION:DISPLAY\r\nDESCRIPTION:${this.escapeICS('עוד רבע שעה: ' + task.title)}\r\nEND:VALARM`);
    } else {
      const nextD = new Date(y, mo - 1, da + 1, 12, 0, 0, 0);
      const nextDC = `${nextD.getFullYear()}${String(nextD.getMonth() + 1).padStart(2, '0')}${String(nextD.getDate()).padStart(2, '0')}`;
      dt = [`DTSTART;VALUE=DATE:${dc}`, `DTEND;VALUE=DATE:${nextDC}`];
      if (leadDays > 0) {
        const hrsBefore = leadDays * 24 - 9;
        const dPart = Math.floor(hrsBefore / 24), hPart = hrsBefore % 24;
        const trig = dPart > 0 ? `-P${dPart}DT${hPart}H` : `-PT${hPart}H`;
        alarms.push(`BEGIN:VALARM\r\nTRIGGER;RELATED=START:${trig}\r\nACTION:DISPLAY\r\nDESCRIPTION:${this.escapeICS('תזכורת דדליין: ' + task.title)}\r\nEND:VALARM`);
      }
      alarms.push(`BEGIN:VALARM\r\nTRIGGER;RELATED=START:PT9H\r\nACTION:DISPLAY\r\nDESCRIPTION:${this.escapeICS('היום הדדליין: ' + task.title)}\r\nEND:VALARM`);
    }

    const desc = [`אחראי: ${USERS[task.assignee]?.name || 'משותף'}`, task.notes ? `הערות: ${task.notes}` : ''].filter(Boolean).join('\n');
    return ['BEGIN:VEVENT', `UID:${task.id}@pulseduo.local`, `DTSTAMP:${stamp}`, ...dt, `SUMMARY:${this.escapeICS('⚡ ' + task.title)}`, `DESCRIPTION:${this.escapeICS(desc)}`, ...alarms, 'END:VEVENT'].join('\r\n');
  }

  static buildCalendarVEvent(ev) {
    if (!ev || !ev.date || !/^\d{4}-\d{2}-\d{2}$/.test(ev.date)) return '';
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    const [y, mo, da] = ev.date.split('-').map(Number);
    const endIso = ev.endDate && ev.endDate >= ev.date ? ev.endDate : ev.date;
    const [ey, emo, eda] = endIso.split('-').map(Number);
    let dt = [];
    const alarms = [];

    if (!ev.allDay && ev.startTime && /^\d{2}:\d{2}$/.test(ev.startTime)) {
      const [sh, sm] = ev.startTime.split(':').map(Number);
      const startD = new Date(y, mo - 1, da, sh, sm, 0, 0);
      let endD = new Date(startD.getTime() + 60 * 60000);
      if (ev.endTime && /^\d{2}:\d{2}$/.test(ev.endTime)) {
        const [eh, em] = ev.endTime.split(':').map(Number);
        const cand = new Date(ey, emo - 1, eda, eh, em, 0, 0);
        if (cand > startD) endD = cand;
      }
      dt = [`DTSTART:${this.formatICSLocalStamp(startD)}`, `DTEND:${this.formatICSLocalStamp(endD)}`];
      alarms.push(`BEGIN:VALARM\r\nTRIGGER:-PT1H\r\nACTION:DISPLAY\r\nDESCRIPTION:${this.escapeICS('עוד שעה: ' + ev.title)}\r\nEND:VALARM`);
      alarms.push(`BEGIN:VALARM\r\nTRIGGER:-P1D\r\nACTION:DISPLAY\r\nDESCRIPTION:${this.escapeICS('מחר: ' + ev.title)}\r\nEND:VALARM`);
    } else {
      const dc = ev.date.replace(/-/g, '');
      const nextEnd = new Date(ey, emo - 1, eda + 1, 12, 0, 0, 0);
      const nextDC = `${nextEnd.getFullYear()}${String(nextEnd.getMonth() + 1).padStart(2, '0')}${String(nextEnd.getDate()).padStart(2, '0')}`;
      dt = [`DTSTART;VALUE=DATE:${dc}`, `DTEND;VALUE=DATE:${nextDC}`];
      alarms.push(`BEGIN:VALARM\r\nTRIGGER;RELATED=START:PT9H\r\nACTION:DISPLAY\r\nDESCRIPTION:${this.escapeICS('היום: ' + ev.title)}\r\nEND:VALARM`);
    }

    const desc = [`משתתף: ${USERS[ev.who]?.name || 'שנינו'}`, ev.notes ? `הערות: ${ev.notes}` : '', 'נוסף מתוך Pulse Duo 🗓️'].filter(Boolean).join('\n');
    const lines = ['BEGIN:VEVENT', `UID:${ev.id}@pulseduo.local`, `DTSTAMP:${stamp}`, ...dt, `SUMMARY:${this.escapeICS(ev.title)}`, `DESCRIPTION:${this.escapeICS(desc)}`];
    if (ev.location) lines.push(`LOCATION:${this.escapeICS(ev.location)}`);
    lines.push(...alarms, 'END:VEVENT');
    return lines.join('\r\n');
  }

  static buildICSContent(list = []) {
    const events = list.filter(t => !t.done && t.dueDate).map(t => this.buildVEvent(t)).filter(Boolean);
    if (!events.length) return '';
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PulseDuo//RonenAdi//HE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', ...events, 'END:VCALENDAR'].join('\r\n');
  }

  static async shareOrDownloadICS(ics, filename = 'pulse-duo.ics', shareTitle = 'תזכורת ליומן (Pulse Duo)') {
    if (!ics) return { ok: false, mode: 'empty' };
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (isIOS && typeof File !== 'undefined' && navigator.share && navigator.canShare) {
      try {
        const file = new File([ics], filename, { type: 'text/calendar;charset=utf-8' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: shareTitle });
          return { ok: true, mode: 'share' };
        }
      } catch (err) {
        if (err && err.name === 'AbortError') return { ok: true, mode: 'cancelled' };
      }
    }
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.style.display = 'none';
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 5000);
    return { ok: true, mode: 'download' };
  }

  static async exportICS(list = [], filename = 'pulse-duo-deadlines.ics') {
    return await this.shareOrDownloadICS(this.buildICSContent(list), filename);
  }

  static async exportEventICS(ev) {
    const vev = this.buildCalendarVEvent(ev);
    if (!vev) return { ok: false, mode: 'empty' };
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PulseDuo//RonenAdi//HE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', vev, 'END:VCALENDAR'].join('\r\n');
    return await this.shareOrDownloadICS(ics, `event-${ev.id}.ics`, ev.title);
  }

  static buildGoogleCalendarUrl(task) {
    if (!task || !task.dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(task.dueDate)) return '';
    const [y, mo, da] = task.dueDate.split('-').map(Number);
    const dc = task.dueDate.replace(/-/g, '');
    let dates = '';
    if (task.dueTime && /^\d{2}:\d{2}$/.test(task.dueTime)) {
      const [hh, mm] = task.dueTime.split(':').map(Number);
      const startD = new Date(y, mo - 1, da, hh, mm, 0, 0);
      dates = `${this.formatICSLocalStamp(startD)}/${this.formatICSLocalStamp(new Date(startD.getTime() + 60 * 60000))}`;
    } else {
      const nextD = new Date(y, mo - 1, da + 1, 12, 0, 0, 0);
      dates = `${dc}/${nextD.getFullYear()}${String(nextD.getMonth() + 1).padStart(2, '0')}${String(nextD.getDate()).padStart(2, '0')}`;
    }
    const details = [`אחראי: ${USERS[task.assignee]?.name || 'משותף'}`, task.notes ? `הערות: ${task.notes}` : '', 'נוסף מתוך Pulse Duo ⚡'].filter(Boolean).join('\n');
    return `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: 'TEMPLATE', text: `⚡ ${task.title}`, dates, details }).toString()}`;
  }

  static buildEventGoogleCalendarUrl(ev) {
    if (!ev || !ev.date || !/^\d{4}-\d{2}-\d{2}$/.test(ev.date)) return '';
    const [y, mo, da] = ev.date.split('-').map(Number);
    const endIso = ev.endDate && ev.endDate >= ev.date ? ev.endDate : ev.date;
    const [ey, emo, eda] = endIso.split('-').map(Number);
    let dates = '';
    if (!ev.allDay && ev.startTime && /^\d{2}:\d{2}$/.test(ev.startTime)) {
      const [sh, sm] = ev.startTime.split(':').map(Number);
      const startD = new Date(y, mo - 1, da, sh, sm, 0, 0);
      let endD = new Date(startD.getTime() + 60 * 60000);
      if (ev.endTime && /^\d{2}:\d{2}$/.test(ev.endTime)) {
        const [eh, em] = ev.endTime.split(':').map(Number);
        const cand = new Date(ey, emo - 1, eda, eh, em, 0, 0);
        if (cand > startD) endD = cand;
      }
      dates = `${this.formatICSLocalStamp(startD)}/${this.formatICSLocalStamp(endD)}`;
    } else {
      const dc = ev.date.replace(/-/g, '');
      const nextEnd = new Date(ey, emo - 1, eda + 1, 12, 0, 0, 0);
      dates = `${dc}/${nextEnd.getFullYear()}${String(nextEnd.getMonth() + 1).padStart(2, '0')}${String(nextEnd.getDate()).padStart(2, '0')}`;
    }
    const details = [`משתתף: ${USERS[ev.who]?.name || 'שנינו'}`, ev.notes ? `הערות: ${ev.notes}` : '', 'נוסף מתוך Pulse Duo 🗓️'].filter(Boolean).join('\n');
    const params = new URLSearchParams({ action: 'TEMPLATE', text: ev.title, dates, details });
    if (ev.location) params.set('location', ev.location);
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
  }

  static async sendNtfyPush(topic, text) {
    const clean = String(topic || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
    if (!clean) return false;
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const tmr = ctrl ? setTimeout(() => ctrl.abort(), 5000) : null;
    try {
      const res = await fetch(`https://ntfy.sh/${encodeURIComponent(clean)}`, { method: 'POST', body: text, ...(ctrl ? { signal: ctrl.signal } : {}) });
      return res.ok;
    } catch { return false; } finally { if (tmr) clearTimeout(tmr); }
  }
}

export class CloudSyncEngine {
  constructor(app) {
    this.app = app; this.es = null; this.reconnectTimer = null; this.recentWrites = new Map();
    this.flushingQueue = false; this.connecting = false; this.lastHiddenAt = 0; this.reconnectDelayMs = 6000;
    try {
      const raw = JSON.parse(localStorage.getItem(KEYS.QUEUE) || '[]');
      this.queue = Array.isArray(raw) ? raw : [];
    } catch { this.queue = []; }
    window.addEventListener('online', () => {
      if (this.app.cloudStatus === 'auth_error') return;
      this.flushQueue();
      if (!this.es || this.es.readyState === 2) this.connect();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        this.lastHiddenAt = Date.now();
        return;
      }
      if (document.visibilityState === 'visible' && this.base && this.app.cloudStatus !== 'auth_error') {
        const hiddenMs = this.lastHiddenAt ? (Date.now() - this.lastHiddenAt) : 0;
        const streamDead = !this.es || this.es.readyState === 2;
        if (streamDead || hiddenMs >= 45000) {
          this.connect();
        } else if (this.queue.length) {
          this.flushQueue();
        }
      }
    });
  }
  get base() { return this.app.cloudUrl ? `${this.app.cloudUrl}/ronen_adi_v4` : ''; }
  isAuthStatus(status) { return status === 401 || status === 403; }
  async fetchTimed(url, opts = {}, ms = 9000) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const tmr = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
    try {
      return await fetch(url, ctrl ? { ...opts, signal: ctrl.signal } : opts);
    } finally { if (tmr) clearTimeout(tmr); }
  }
  markLocalWrite(col, id, stamp) {
    this.recentWrites.set(`${col}/${id}`, stamp || 'DEL');
    if (this.recentWrites.size > 100) this.recentWrites.delete(this.recentWrites.keys().next().value);
  }
  isEcho(col, id, data) {
    const key = `${col}/${id}`;
    if (!this.recentWrites.has(key)) return false;
    const exp = this.recentWrites.get(key), inc = data === null ? 'DEL' : (data?.updatedAt || data?.ts || '');
    if (exp === inc) { this.recentWrites.delete(key); return true; }
    return false;
  }
  saveQueue() { try { localStorage.setItem(KEYS.QUEUE, JSON.stringify(this.queue)); } catch {} }
  enqueueWrite(col, id, data) {
    const idx = this.queue.findIndex(it => it.col === col && it.id === id);
    if (idx !== -1) this.queue[idx] = { col, id, data }; else this.queue.push({ col, id, data });
    if (this.queue.length > 200) this.queue = this.queue.slice(-200);
    this.saveQueue();
  }
  handleAuthFailure() { this.disconnect(); this.app.setCloudStatus('auth_error'); this.app.notifyCloudAuthError(); }
  async atomicWrite(col, id, data, { fromQueue = false } = {}) {
    if (!this.base) return false;
    this.markLocalWrite(col, id, data === null ? 'DEL' : (data.updatedAt || data.ts || ''));
    const stale = fromQueue ? null : this.queue.find(it => it.col === col && it.id === id);
    try {
      const res = await this.fetchTimed(`${this.base}/${col}/${encodeURIComponent(id)}.json`, {
        method: data === null ? 'DELETE' : 'PUT',
        headers: data === null ? {} : { 'Content-Type': 'application/json' },
        body: data === null ? undefined : JSON.stringify(data)
      }, 8500);
      if (this.isAuthStatus(res.status)) { if (!fromQueue) this.enqueueWrite(col, id, data); this.handleAuthFailure(); return false; }
      if (!res.ok) throw new Error(res.status);
      if (stale && this.queue.includes(stale)) {
        this.queue = this.queue.filter(it => it !== stale);
        this.saveQueue();
      }
      this.app.setCloudStatus('online');
      return true;
    } catch {
      if (!fromQueue) this.enqueueWrite(col, id, data);
      this.app.setCloudStatus('error');
      return false;
    }
  }
  async flushQueue() {
    if (this.flushingQueue || !this.base || !this.queue.length || this.app.cloudStatus === 'auth_error' || navigator.onLine === false) return;
    this.flushingQueue = true;
    try {
      while (this.queue.length) {
        const it = this.queue[0];
        const ok = await this.atomicWrite(it.col, it.id, it.data, { fromQueue: true });
        if (!ok) break;
        if (this.queue[0] === it) this.queue.shift();
        this.saveQueue();
      }
    } finally { this.flushingQueue = false; }
  }
  async connect() {
    if (this.connecting) return;
    this.connecting = true;
    this.disconnect();
    if (!this.base) { this.connecting = false; this.app.setCloudStatus('offline'); return; }
    this.app.setCloudStatus('connecting');
    try {
      const res = await this.fetchTimed(`${this.base}.json`, {}, 10000);
      if (this.isAuthStatus(res.status)) { this.handleAuthFailure(); return; }
      if (!res.ok) throw new Error(res.status);
      let data = await res.json();
      if (!data || (!data.tasks && !data.expenses && !data.shopping && !data.trips && !data.events && !data.vouchers)) {
        const mig = await this.tryMigrateFromV3();
        if (mig) data = mig;
        else if (Object.keys(this.app.tasksMap).length || Object.keys(this.app.expensesMap).length || Object.keys(this.app.shoppingMap).length || Object.keys(this.app.tripsMap).length || Object.keys(this.app.eventsMap).length) {
          const seed = { tasks: this.app.tasksMap, expenses: this.app.expensesMap, shopping: this.app.shoppingMap, shop_stats: this.app.shopStatsMap, trips: this.app.tripsMap, trip_expenses: this.app.tripExpensesMap, events: this.app.eventsMap, work_schedule: this.app.workSchedules, audit: this.app.auditMap, ...(this.app.vouchersMap && Object.keys(this.app.vouchersMap).length ? { vouchers: this.app.vouchersMap } : {}) };
          const putRes = await this.fetchTimed(`${this.base}.json`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(seed) }, 10000);
          if (this.isAuthStatus(putRes.status)) { this.handleAuthFailure(); return; }
          data = seed;
        }
      }
      if (data) this.app.hydrateFromCloudRoot(data);
      await this.flushQueue();
      if (this.app.cloudStatus === 'auth_error') return;
      this.reconnectDelayMs = 6000;
      this.app.cloudAuthAlerted = false; this.app.setCloudStatus('online'); this.openEventStream();
    } catch { this.app.setCloudStatus('error'); this.scheduleReconnect(); } finally { this.connecting = false; }
  }
  async tryMigrateFromV3() {
    try {
      const res = await this.fetchTimed(`${this.app.cloudUrl}/ronen_adi_board.json`, {}, 5000); if (!res.ok) return null;
      const legacy = await res.json(); if (!legacy || !Array.isArray(legacy.tasks) || !legacy.tasks.length) return null;
      const tasks = {}, audit = {};
      for (const rt of legacy.tasks) { const t = normTask(rt, this.app.user); tasks[t.id] = t; }
      if (Array.isArray(legacy.audit)) legacy.audit.slice(0, 60).forEach((a, i) => { const id = a.id || uid('m' + i); audit[id] = { ...a, id }; });
      const payload = { tasks, expenses: this.app.expensesMap || {}, audit };
      await this.fetchTimed(`${this.base}.json`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }, 8000);
      this.app.toast(`יובאו ${Object.keys(tasks).length} משימות מגרסה קודמת! 🚀`, 'emerald');
      return payload;
    } catch { return null; }
  }
  openEventStream() {
    if (!window.EventSource || !this.base) return;
    try {
      this.es = new EventSource(`${this.base}.json`);
      const onEv = (isPatch) => (ev) => { try { const msg = JSON.parse(ev.data); if (msg && typeof msg.path === 'string') { this.app.applyCloudStreamDelta(msg.path, msg.data, isPatch); this.app.setCloudStatus('online'); } } catch {} };
      this.es.addEventListener('put', onEv(false));
      this.es.addEventListener('patch', onEv(true));
      this.es.onerror = () => { this.disconnect(); if (this.app.cloudStatus === 'auth_error') return; this.app.setCloudStatus('error'); this.scheduleReconnect(); };
    } catch { this.scheduleReconnect(); }
  }
  scheduleReconnect() {
    if (this.app.cloudStatus === 'auth_error') return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    const delay = this.reconnectDelayMs;
    this.reconnectDelayMs = Math.min(30000, Math.round(this.reconnectDelayMs * 1.5));
    this.reconnectTimer = setTimeout(() => this.connect(), delay);
  }
  disconnect() { if (this.es) { this.es.close(); this.es = null; } if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; } }
}

// Auto-bootstrap Turbo-Boot v8.8.0 Unified Release (Hotel Date Picker, Auto-Drive Sync, Quick Day-Trip Ops, Smart Maps Auto-Search) Drop-In (Zero index.html edits!)
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  import('./v82-ios-guard.js?v=8.8.0').catch(() => {});
}
