// Pulse Duo v6.1 — Hybrid Shared Calendar Engine (7-Day, Anchors, Split LEDs, Conflicts)
import {
  CAL_START_MIN, CAL_END_MIN, CAL_SPAN_MIN,
  HEB_DOW_SHORT, HEB_DOW_FULL,
  isoFromDate, todayISO, addDaysISO, parseLocalDate, timeToMin
} from './constants.js';

export class CalendarEngine {
  static getWeekStartISO(anchorIso = todayISO(0)) {
    const d = parseLocalDate(anchorIso) || new Date();
    d.setHours(12, 0, 0, 0);
    const dow = d.getDay();
    d.setDate(d.getDate() - dow);
    return isoFromDate(d);
  }

  static getWeekDays(anchorIso = todayISO(0)) {
    const sun = this.getWeekStartISO(anchorIso);
    return Array.from({ length: 7 }, (_, i) => {
      const iso = addDaysISO(sun, i);
      const d = parseLocalDate(iso);
      return {
        iso,
        dow: i,
        dowShort: HEB_DOW_SHORT[i],
        dowFull: HEB_DOW_FULL[i],
        dayNum: d.getDate(),
        month: d.getMonth(),
        year: d.getFullYear(),
        isToday: iso === todayISO(0)
      };
    });
  }

  static getFourteenDays(anchorIso = todayISO(0)) {
    const sun = this.getWeekStartISO(anchorIso);
    const today = todayISO(0);
    return Array.from({ length: 14 }, (_, i) => {
      const iso = addDaysISO(sun, i);
      const d = parseLocalDate(iso);
      return {
        iso,
        dow: i % 7,
        dayNum: d.getDate(),
        isToday: iso === today,
        isPast: iso < today
      };
    });
  }

  static getMonthGrid(year, month) {
    const first = new Date(year, month, 1, 12, 0, 0, 0);
    const startOffset = first.getDay();
    const startDate = new Date(year, month, 1 - startOffset, 12, 0, 0, 0);
    const today = todayISO(0);
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const cur = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i, 12, 0, 0, 0);
      const iso = isoFromDate(cur);
      cells.push({
        iso,
        dayNum: cur.getDate(),
        inMonth: cur.getMonth() === month,
        isToday: iso === today
      });
    }
    if (cells.slice(35).every(c => !c.inMonth)) return cells.slice(0, 35);
    return cells;
  }

  static minToPct(mins) {
    const clamped = Math.max(CAL_START_MIN, Math.min(CAL_END_MIN, mins));
    return +(((clamped - CAL_START_MIN) / CAL_SPAN_MIN) * 100).toFixed(2);
  }

  static getWorkLedBlocks(schedule, dow) {
    if (!schedule || !schedule.enabled) return [];
    const raw = schedule.days?.[dow] || [];
    return raw.map(b => {
      const s = timeToMin(b.start);
      const e = timeToMin(b.end);
      if (s === null || e === null || e <= s) return null;
      const topPct = this.minToPct(s);
      const botPct = this.minToPct(e);
      const heightPct = Math.max(2, +(botPct - topPct).toFixed(2));
      return { start: b.start, end: b.end, topPct, heightPct };
    }).filter(Boolean);
  }

  static occursOnDate(ev, dateIso) {
    return Boolean(ev && ev.date <= dateIso && (ev.endDate || ev.date) >= dateIso);
  }

  static tripsOnDate(tripsList = [], dateIso) {
    return (tripsList || []).filter(tr => {
      if (!tr || tr.status === 'archived' || !tr.startDate) return false;
      const end = tr.endDate && tr.endDate >= tr.startDate ? tr.endDate : tr.startDate;
      return tr.startDate <= dateIso && end >= dateIso;
    });
  }

  static layoutDayEvents(timedItems = []) {
    if (!timedItems.length) return [];
    const norm = timedItems.map(it => {
      const s = Math.max(CAL_START_MIN, Math.min(CAL_END_MIN - 30, it.startMin));
      const e = Math.max(s + 35, Math.min(CAL_END_MIN, it.endMin));
      return { ...it, s, e };
    }).sort((a, b) => a.s - b.s || (b.e - b.s) - (a.e - a.s));

    const clusters = [];
    let cur = [], maxEnd = -1;
    for (const item of norm) {
      if (!cur.length || item.s < maxEnd) {
        cur.push(item);
        maxEnd = Math.max(maxEnd, item.e);
      } else {
        clusters.push(cur);
        cur = [item];
        maxEnd = item.e;
      }
    }
    if (cur.length) clusters.push(cur);

    const out = [];
    for (const cluster of clusters) {
      const colEnds = [];
      for (const item of cluster) {
        let col = colEnds.findIndex(endMin => endMin <= item.s);
        if (col === -1) {
          col = colEnds.length;
          colEnds.push(item.e);
        } else {
          colEnds[col] = item.e;
        }
        item._col = col;
      }
      const totalCols = Math.max(1, colEnds.length);
      for (const item of cluster) {
        const topPct = +(((item.s - CAL_START_MIN) / CAL_SPAN_MIN) * 100).toFixed(2);
        const rawH = ((item.e - item.s) / CAL_SPAN_MIN) * 100;
        const heightPct = +Math.min(100 - topPct, Math.max(6.2, rawH)).toFixed(2);
        out.push({
          ...item,
          topPct,
          heightPct,
          col: item._col,
          totalCols
        });
      }
    }
    return out;
  }

  static participantsOverlap(whoA, whoB) {
    return whoA === 'both' || whoB === 'both' || whoA === whoB;
  }

  static findConflicts(candidate, allEvents = [], workSchedules = {}) {
    if (!candidate || !candidate.date) return { eventConflicts: [], shiftConflicts: [] };
    const candEnd = candidate.endDate && candidate.endDate >= candidate.date ? candidate.endDate : candidate.date;
    const cStartMin = candidate.allDay ? 0 : (timeToMin(candidate.startTime) ?? 0);
    const cEndMin = candidate.allDay
      ? 1440
      : Math.max(cStartMin + 30, timeToMin(candidate.endTime) ?? (cStartMin + 60));

    const eventConflicts = [];
    for (const ev of (allEvents || [])) {
      if (!ev || ev.id === candidate.id) continue;
      const evEnd = ev.endDate && ev.endDate >= ev.date ? ev.endDate : ev.date;
      if (ev.date > candEnd || evEnd < candidate.date) continue;
      if (!this.participantsOverlap(candidate.who, ev.who)) continue;

      if (candidate.allDay || ev.allDay) {
        eventConflicts.push(ev);
        continue;
      }
      const eStart = timeToMin(ev.startTime);
      if (eStart === null) continue;
      const eEnd = Math.max(eStart + 30, timeToMin(ev.endTime) ?? (eStart + 60));
      if (cStartMin < eEnd && eStart < cEndMin) {
        eventConflicts.push(ev);
      }
    }

    const shiftConflicts = [];
    if (!candidate.allDay && timeToMin(candidate.startTime) !== null) {
      const dObj = parseLocalDate(candidate.date);
      if (dObj) {
        const dow = dObj.getDay();
        const partners = candidate.who === 'both' ? ['ronen', 'adi'] : [candidate.who];
        for (const p of partners) {
          const ws = workSchedules?.[p];
          if (!ws || !ws.enabled) continue;
          for (const b of (ws.days?.[dow] || [])) {
            const bs = timeToMin(b.start), be = timeToMin(b.end);
            if (bs !== null && be !== null && cStartMin < be && bs < cEndMin) {
              shiftConflicts.push({ partner: p, start: b.start, end: b.end });
            }
          }
        }
      }
    }
    return { eventConflicts, shiftConflicts };
  }
}
