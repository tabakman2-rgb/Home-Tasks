// Pulse Duo v8.8.0 — Generic Text AI Bridge (.txt Export/Copy/Share + Forgiving Paste + Smart Places Auto-Enrich)
// Lazy-loaded on demand from trip-itinerary.js (0 KB boot impact).

const BRIDGE_VER = '8.8.0';
const LOGISTICS_SKIP_RE = /^(?:ארוחת\s*(?:בוקר|צהריים|ערב)|בוקר\s*טוב|מנוחה|נסיעה|התארגנות|זמן\s*חופשי|צ['׳]?ק[\s-]*(?:אין|אאוט)|check[\s-]*(?:in|out)|הגעה|יציאה|טיסה|המראה|נחיתה|שינה|לינה|מקלחת|הפסקה|אריזה|סיכום)(?:\s|$|[-–—:])/i;
const GENERIC_HINT_TB_RE = /^(?:ה?(?:מרכז|צפון|דרום|שפלה|שרון|גליל|גולן|נגב|ארץ)|בארץ|ישראל|טיול(?:\s+יום)?|יום\s*כיף|סופ["״׳]?ש|שבת|יקבים|בדיקה|בדיקת\s*מפות|ניסיון|חופשה|דייט|מסלול|test|trip|day\s*trip)$/i;

const INTENT_PROMPTS = {
  plan: 'תכנן וסדר לי את היום בצורה רגועה והגיונית (מעט הליכה מהרכב, ללא כבישי אגרה, התחשבות בחניה ובשעות פתיחה). החזר את הלו״ז המעודכן בפורמט הטקסט הנקי בלבד (YYYY-MM-DD ומתחתיו HH:MM-HH:MM | שם | הערה).',
  optimize: 'ייעל את סדר התחנות ביום כדי לחסוך נסיעות הלוך-חזור ופקקים, והתרע על פערים צפופים מדי. החזר את הלו״ז המעודכן בפורמט הטקסט הנקי בלבד.',
  food: 'הצע מסעדות בשר/ביסטרו או עצירות אוכל איכותיות קרובות לתחנות היום (בלי דגים ובלי פירות ים) ושבץ אותן בשעות הגיוניות. החזר בפורמט הטקסט הנקי בלבד.'
};

function stripMarkdownDecor(line = '') {
  return String(line || '')
    .replace(/^\s*(?:[-*•·▪︎▸►]+|\d+[.)])\s+/, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

export function exportItineraryToTxt(trip, items = [], intentKey = '') {
  const S = window.__PULSE_ITINERARY_STORE__;
  const days = S ? S.getTripDays(trip) : [];
  const lines = [];
  if (intentKey && INTENT_PROMPTS[intentKey]) {
    lines.push(INTENT_PROMPTS[intentKey]);
    lines.push('');
  }
  lines.push(`# Pulse Duo Itinerary — ${trip?.name || 'טיול'}`);
  if (trip?.startDate || trip?.endDate) {
    lines.push(`תאריכים: ${trip.startDate || ''} עד ${trip.endDate || ''}`.trim());
  }
  const prefs = String(trip?.prefs || '').trim() || 'קצב רגוע, ללא כבישי אגרה, חניה נוחה קרובה, בלי דגים ופירות ים';
  lines.push(`העדפות: ${prefs}`);
  lines.push('פורמט: HH:MM-HH:MM | שם המקום | הערה קצרה');
  lines.push('');

  const byDay = new Map();
  for (const d of days) byDay.set(d, []);
  const backlog = [];
  for (const it of (items || [])) {
    if (!it || !it.title) continue;
    if (it.day) {
      if (!byDay.has(it.day)) byDay.set(it.day, []);
      byDay.get(it.day).push(it);
    } else {
      backlog.push(it);
    }
  }

  for (const [d, arr] of byDay.entries()) {
    const lbl = S ? S.formatDayShort(d) : d;
    lines.push(`## ${d} (${lbl})`);
    if (!arr.length) {
      lines.push('(יום פתוח)');
    } else {
      arr.sort((a, b) => (a.startMin || 0) - (b.startMin || 0));
      for (const it of arr) {
        const s = S ? S.minToHHMM(it.startMin) : '10:00';
        const e = S ? S.minToHHMM(it.endMin) : '11:00';
        const notePart = it.note ? ` | ${it.note}` : '';
        lines.push(`${s}-${e} | ${it.title}${notePart}`);
      }
    }
    lines.push('');
  }

  if (backlog.length) {
    lines.push('## בלת״ם');
    for (const it of backlog) {
      lines.push(`- | ${it.title}${it.note ? ` | ${it.note}` : ''}`);
    }
    lines.push('');
  }
  return lines.join('\n').trim();
}

export function parseForgivingItineraryTxt(rawText = '', existingItems = [], fallbackDay = '') {
  const S = window.__PULSE_ITINERARY_STORE__;
  const parseHHMMFallback = (str = '') => {
    const m = String(str || '').trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    const hh = Number(m[1]), mm = Number(m[2]);
    if (hh === 24 && mm === 0) return 1440;
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
    return hh * 60 + mm;
  };
  const toMin = (str) => (S && typeof S.hhmmToMin === 'function' ? S.hhmmToMin(str) : parseHHMMFallback(str));

  const text = String(rawText || '').replace(/\r\n/g, '\n');
  const existingList = (existingItems || []).filter((it) => it && it.title);
  const usedExistingIds = new Set();
  const findUnusedMatch = (dayVal, normTitle) => {
    // 1. Prefer exact (day + title) match to preserve exact IDs across multi-day recurring titles ("ארוחת בוקר")
    const exact = existingList.find((it) => !usedExistingIds.has(it.id) && (it.day || '') === (dayVal || '') && String(it.title).trim().toLowerCase() === normTitle);
    if (exact) { if (exact.id) usedExistingIds.add(exact.id); return exact; }
    // 2. Fallback to first unused title match (e.g. stop moved to another day)
    const anyDay = existingList.find((it) => !usedExistingIds.has(it.id) && String(it.title).trim().toLowerCase() === normTitle);
    if (anyDay) { if (anyDay.id) usedExistingIds.add(anyDay.id); return anyDay; }
    return null;
  };

  let curDay = /^\d{4}-\d{2}-\d{2}$/.test(String(fallbackDay || '')) ? fallbackDay : '';
  let inBacklog = false;
  const parsed = [];

  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('```') || /^(?:העדפות|פורמט|תאריכים|#\s*Pulse Duo)/i.test(line)) continue;

    // Day heading: ## 2026-12-18 or 2026-12-18 or 18/12/2026 or 18.12.26
    const noTimeRange = !/\d{1,2}:\d{2}\s*[-–—]\s*\d{1,2}:\d{2}/.test(line) && !/^\s*(?:[-*•·▪︎▸►]+|\d+[.)])?\s*\d{1,2}:\d{2}\s*\|/.test(line);
    const isoMatch = line.match(/(\d{4}-\d{2}-\d{2})/);
    if (isoMatch && (line.startsWith('#') || line.length <= 42) && noTimeRange) {
      curDay = isoMatch[1];
      inBacklog = false;
      continue;
    }
    const dmyMatch = line.match(/(?:^|\D)(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})(?:\D|$)/);
    if (dmyMatch && (line.startsWith('#') || line.length <= 42) && noTimeRange) {
      const dd = Number(dmyMatch[1]), mm = Number(dmyMatch[2]);
      let yy = Number(dmyMatch[3]); if (yy < 100) yy += 2000;
      if (dd >= 1 && dd <= 31 && mm >= 1 && mm <= 12 && yy >= 2024 && yy <= 2045) {
        curDay = `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
        inBacklog = false;
        continue;
      }
    }
    if (/^#*\s*(?:🎲\s*)?(?:בלת״ם|בלתם|ללא\s*שעה|backlog)/i.test(line)) {
      inBacklog = true;
      curDay = '';
      continue;
    }

    // Check explicit backlog syntax `- | Title | Note` BEFORE stripMarkdownDecor strips leading `- `
    const rawBacklogM = line.match(/^[-–—]\s*\|\s*(.+)$/);
    const clean = stripMarkdownDecor(line);
    if (!clean || clean === '(יום פתוח)') continue;

    // Pattern 1: HH:MM-HH:MM | Title | Optional Note (or HH:MM - HH:MM Title)
    const timeRangeM = clean.match(/^(\d{1,2}:\d{2})\s*[-–—]\s*(\d{1,2}:\d{2})\s*(?:\||:|-|–)?\s*(.+)$/);
    // Pattern 2: Single start time `10:00 | Title | Note` or `10:00 Title` (common in Gemini/ChatGPT replies)
    const singleTimeM = !timeRangeM && !rawBacklogM && !inBacklog
      ? clean.match(/^(\d{1,2}:\d{2})\s*(?:\||:|-|–|\s)\s*(.+)$/)
      : null;

    let startMin = 0;
    let endMin = 0;
    let day = inBacklog ? '' : curDay;
    let rest = '';

    if (rawBacklogM) {
      day = '';
      rest = stripMarkdownDecor(rawBacklogM[1]);
    } else if (timeRangeM) {
      const s = toMin(timeRangeM[1]);
      let e = toMin(timeRangeM[2]);
      startMin = s !== null ? s : 600;
      if (e === 0 && startMin >= 18 * 60) e = 1440; // Treat 22:00-00:00 as 22:00-24:00
      endMin = (e !== null && e > startMin) ? Math.min(1440, e) : Math.min(1440, startMin + 60);
      rest = timeRangeM[3].trim();
    } else if (singleTimeM && curDay) {
      const s = toMin(singleTimeM[1]);
      startMin = s !== null ? s : 600;
      endMin = Math.min(1440, startMin + 60);
      rest = singleTimeM[2].trim();
    } else if (/^[-–—]\s*\|\s*(.+)$/.test(clean)) {
      day = '';
      rest = clean.replace(/^[-–—]\s*\|\s*/, '').trim();
    } else if (inBacklog) {
      day = '';
      rest = clean;
    } else {
      continue;
    }

    const parts = rest.split('|').map((x) => x.trim()).filter(Boolean);
    const title = (parts[0] || '').slice(0, 120);
    if (!title) continue;
    const note = parts.slice(1).join(' • ').slice(0, 400);

    // Match unused existing item to preserve id, lat, lng, mapUrl, placeId, placeType, color (zero duplicate-ID overwrites!)
    const match = findUnusedMatch(day, title.toLowerCase());
    parsed.push({
      id: match?.id || undefined,
      day,
      startMin: day ? startMin : 0,
      endMin: day ? endMin : 0,
      title,
      note: note || match?.note || '',
      mapUrl: match?.mapUrl || '',
      lat: match?.lat ?? null,
      lng: match?.lng ?? null,
      placeId: match?.placeId || '',
      placeType: match?.placeType || '',
      color: match?.color || 'indigo',
      done: Boolean(match?.done),
      _needsEnrich: !(match && (S?.isValidCoordPair ? S.isValidCoordPair(match.lat, match.lng) : (Number.isFinite(Number(match.lat)) && Number.isFinite(Number(match.lng)) && (Number(match.lat) !== 0 || Number(match.lng) !== 0))))
    });
  }

  return parsed;
}

function colorForPlaceType(pt = '') {
  const s = String(pt || '').toLowerCase();
  if (/(restaurant|food|cafe|bakery|bar|meal|pizza|burger|steak)/.test(s)) return 'amber';
  if (/(shop|store|mall|market|clothing|pharmacy)/.test(s)) return 'rose';
  if (/(winery|museum|park|beach|tourist|attraction|nature|view|church|castle|zoo)/.test(s)) return 'emerald';
  if (/(hotel|lodging|airport|transit|parking|train|bus)/.test(s)) return 'slate';
  return 'indigo';
}

export async function autoEnrichNewStopsViaEdge(trip, items = []) {
  const S = window.__PULSE_ITINERARY_STORE__;
  if (!S || typeof S.edgeFetch !== 'function') return { enriched: 0, items };
  const validCoord = (la, ln) => S.isValidCoordPair ? S.isValidCoordPair(la, ln) : (Number.isFinite(Number(la)) && Number.isFinite(Number(ln)) && (Number(la) !== 0 || Number(ln) !== 0));
  const targets = items.filter((it) => it && it._needsEnrich && it.title && !LOGISTICS_SKIP_RE.test(String(it.title).trim()));
  if (!targets.length) return { enriched: 0, items };

  const existingGeo = (S.getTripItems?.(trip?.id) || []).filter((x) => x && validCoord(x.lat, x.lng));
  const biasLat = existingGeo.length ? existingGeo.reduce((s, x) => s + Number(x.lat), 0) / existingGeo.length : undefined;
  const biasLng = existingGeo.length ? existingGeo.reduce((s, x) => s + Number(x.lng), 0) / existingGeo.length : undefined;

  let enriched = 0;
  const maxBatch = Math.min(targets.length, 8);
  const rawHint = String(trip?.baseCity || trip?.name || '').trim();
  const baseHint = GENERIC_HINT_TB_RE.test(rawHint) ? '' : rawHint;

  const sliceTargets = targets.slice(0, maxBatch);
  for (let i = 0; i < sliceTargets.length; i += 3) {
    const chunk = sliceTargets.slice(i, i + 3);
    await Promise.allSettled(chunk.map(async (it) => {
      const q = String(it.title || '').trim();
      const cityHint = (q.includes(',') || /\d/.test(q)) ? '' : baseHint;
      const res = await S.edgeFetch('/utils/search-place', {
        method: 'POST',
        body: {
          query: q,
          cityHint,
          ...(biasLat !== undefined && biasLng !== undefined ? { lat: biasLat, lng: biasLng } : {}),
          limit: 1
        }
      }, 4500);
      const hit = res?.ok && Array.isArray(res.places) ? res.places[0] : null;
      if (hit && validCoord(hit.lat, hit.lng)) {
        it.lat = Number(hit.lat);
        it.lng = Number(hit.lng);
        if (hit.googleMapsUri && !it.mapUrl) it.mapUrl = hit.googleMapsUri;
        if (hit.placeId) it.placeId = hit.placeId;
        if (hit.primaryType) {
          it.placeType = hit.primaryType;
          if (!it.color || it.color === 'indigo') it.color = colorForPlaceType(hit.primaryType);
        }
        it._needsEnrich = false;
        enriched++;
      }
    }));
  }
  return { enriched, items };
}

export function openTextBridgeModal(trip, { selectedDay = '', onApplied = null } = {}) {
  const S = window.__PULSE_ITINERARY_STORE__;
  if (!trip || !S) return;
  const prev = document.getElementById('pd-it-modal');
  if (prev) prev.remove();

  const existing = S.getTripItems(trip.id);
  let activeIntent = 'plan';

  const bd = document.createElement('div');
  bd.id = 'pd-it-modal';
  bd.className = 'it-modal-bd';
  bd.setAttribute('data-v82-flex-stage', '1');
  bd.innerHTML = `
    <div class="it-modal-card">
      <div class="it-modal-hdr">
        <h3>📝 גשר טקסט / AI (<bdi dir="ltr">v${BRIDGE_VER}</bdi>)</h3>
        <button type="button" class="it-btn ghost sm" id="it-tb-close">✕</button>
      </div>
      <div class="it-modal-body">
        <div style="font-size:12px;color:var(--it-muted);line-height:1.45">
          ייצוא נקי להתייעצות ב-Gemini או ChatGPT (גם אצל עדי) וקליטה חכמה שמשמרת קואורדינטות ומעשירה תחנות חדשות דרך Google Places.
        </div>
        <div>
          <span class="it-lbl">1. העתקת לו״ז + הנחיית כוונה</span>
          <div class="it-chip-row" id="it-tb-intents">
            <button type="button" class="it-chip active" data-tb-intent="plan">🗓️ תכנון יום</button>
            <button type="button" class="it-chip" data-tb-intent="optimize">🧭 אופטימיזציית מסלול</button>
            <button type="button" class="it-chip" data-tb-intent="food">🍽️ מסעדות קרובות</button>
            <button type="button" class="it-chip" data-tb-intent="">📄 לו״ז נקי בלבד</button>
          </div>
          <div style="display:flex;gap:6px;margin-top:7px">
            <button type="button" class="it-btn primary sm" id="it-tb-copy" style="flex:1">📋 העתק ל-AI</button>
            <button type="button" class="it-btn ghost sm" id="it-tb-download">⬇️ .txt</button>
          </div>
        </div>
        <div style="border-top:1px solid var(--it-border);padding-top:10px">
          <span class="it-lbl">2. הדבקת תשובת ה-AI לקליטה אוטומטית</span>
          <textarea class="it-ta" id="it-tb-in" rows="6" placeholder="## 2026-12-18&#10;10:00-11:30 | יקב טוליפ | חניה צמודה&#10;12:00-13:30 | עובד בכפר | להזמין מקום"></textarea>
        </div>
        <label style="display:flex;align-items:center;gap:7px;font-size:12px;font-weight:800;cursor:pointer">
          <input type="checkbox" id="it-tb-enrich" checked style="width:17px;height:17px" />
          <span>📍 העשרה אוטומטית ב-Google Places לתחנות חדשות</span>
        </label>
      </div>
      <div class="it-modal-foot">
        <button type="button" class="it-btn primary sm" id="it-tb-merge" style="flex:1">➕ מזג לקיים</button>
        <button type="button" class="it-btn ok sm" id="it-tb-replace" style="flex:1">🔄 החלף לו״ז</button>
      </div>
    </div>
  `;

  const close = () => {
    bd.remove();
    window.app?._v82RecoverViewport?.();
  };

  const openedAt = Date.now();
  bd.onclick = (e) => { if (e.target === bd && (Date.now() - openedAt) > 320) close(); };
  bd.querySelector('#it-tb-close').onclick = close;

  bd.querySelectorAll('[data-tb-intent]').forEach((b) => {
    b.onclick = () => {
      activeIntent = b.dataset.tbIntent || '';
      bd.querySelectorAll('[data-tb-intent]').forEach((x) => x.classList.toggle('active', x === b));
    };
  });

  bd.querySelector('#it-tb-copy').onclick = () => {
    const txt = exportItineraryToTxt(trip, S.getTripItems(trip.id), activeIntent);
    if (window.app?.copyText) window.app.copyText(txt);
    else navigator.clipboard?.writeText?.(txt).then(() => window.app?.toast?.('הועתק ללוח 📋', 'emerald'));
  };

  bd.querySelector('#it-tb-download').onclick = () => {
    const txt = exportItineraryToTxt(trip, S.getTripItems(trip.id), activeIntent);
    const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `itinerary-${String(trip.name || 'trip').replace(/[^\w\u0590-\u05FF-]+/g, '_')}.txt`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 3000);
  };

  const runApply = async (replace) => {
    const raw = bd.querySelector('#it-tb-in').value.trim();
    if (!raw) { window.app?.toast?.('הדבק טקסט לו״ז קודם 📋', 'amber'); return; }
    const fallbackDay = selectedDay && selectedDay !== 'backlog' ? selectedDay : (S.getTripDays(trip)[0] || S.todayISO(0));
    const parsed = parseForgivingItineraryTxt(raw, existing, fallbackDay);
    if (!parsed.length) {
      window.app?.toast?.('לא זוהו שורות לו״ז תקינות (HH:MM-HH:MM | שם)', 'rose');
      return;
    }
    if (replace && existing.length && !window.confirm(`להחליף את כל הלו״ז הקיים ב-${parsed.length} תחנות מהטקסט?`)) return;

    const doEnrich = Boolean(bd.querySelector('#it-tb-enrich')?.checked);
    const mergeBtn = bd.querySelector('#it-tb-merge');
    const repBtn = bd.querySelector('#it-tb-replace');
    if (mergeBtn) mergeBtn.disabled = true;
    if (repBtn) repBtn.disabled = true;

    let enrichedCount = 0;
    if (doEnrich) {
      window.app?.toast?.('📍 מאתר מיקומים לתחנות חדשות...', 'indigo');
      const en = await autoEnrichNewStopsViaEdge(trip, parsed);
      enrichedCount = en.enriched;
    }

    const cleanList = parsed.map(({ _needsEnrich, ...rest }) => rest);
    const prevSnapshot = existing.map((x) => ({ ...x }));
    const cnt = S.importItems(trip.id, cleanList, { replace });
    close();
    if (typeof onApplied === 'function') onApplied({ count: cnt, enrichedCount, prevSnapshot });
    window.app?.toast?.(
      `✅ נקלטו ${cnt} תחנות${enrichedCount ? ` (${enrichedCount} הועשרו מגוגל 📍)` : ''}`,
      'emerald'
    );
  };

  bd.querySelector('#it-tb-merge').onclick = () => runApply(false);
  bd.querySelector('#it-tb-replace').onclick = () => runApply(true);

  document.body.appendChild(bd);
  window.app?._v82SyncViewport?.();
}
