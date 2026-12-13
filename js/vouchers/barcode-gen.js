// Pulse Duo v8.1.13 — Zero-Dependency ISO/IEC 15417 Code 128 (Auto B/C) Vector SVG Barcode Engine
// Verified bar-width patterns (0..106): each pattern 0..105 sums to 11 modules; Stop (106) sums to 13 modules.
const CODE128_PATTERNS = [
  '212222','222122','222221','121223','121322','131222','122213','122312','132212','221213',
  '221312','231212','112232','122132','122231','113222','123122','123221','223211','221132',
  '221231','213212','223112','312131','311222','321122','321221','312212','322112','322211',
  '212123','212321','232121','111323','131123','131321','112313','132113','132311','211313',
  '231113','231311','112133','112331','132131','113123','113321','133121','313121','211331',
  '231131','213113','213311','213131','311123','311321','331121','312113','312311','332111',
  '314111','221411','431111','111224','111422','121124','121421','141122','141221','112214',
  '112412','122114','122411','142112','142211','241211','221114','413111','241112','134111',
  '111242','121142','121241','114212','124112','124211','411212','421112','421211','212141',
  '214121','412121','111143','111341','131141','114113','114311','411113','411311','113141',
  '114131','311141','411131','211412','211214','211232','2331112'
];

const START_B = 104;
const START_C = 105;
const CODE_C  = 99;
const CODE_B  = 100;
const STOP    = 106;

export function canEncodeCode128(raw = '') {
  const s = String(raw || '').replace(/\s+/g, '');
  if (s.length < 3 || s.length > 48) return false;
  // Never render web URLs as 1D supermarket barcodes
  if (/^(?:https?:\/\/|www\.)/i.test(s) || s.includes('://')) return false;
  for (let i = 0; i < s.length; i++) {
    const cc = s.charCodeAt(i);
    if (cc < 32 || cc > 126) return false;
  }
  return true;
}

export function encodeCode128Values(raw = '') {
  const s = String(raw || '').replace(/\s+/g, '');
  if (!canEncodeCode128(s)) return null;

  const isDigitAt = (idx) => idx < s.length && s.charCodeAt(idx) >= 48 && s.charCodeAt(idx) <= 57;
  const countDigitsFrom = (idx) => {
    let k = idx;
    while (isDigitAt(k)) k++;
    return k - idx;
  };

  const values = [];
  let i = 0;
  let mode = 'B';

  const initDigits = countDigitsFrom(0);
  if ((initDigits >= 4 && initDigits % 2 === 0) || (initDigits === s.length && initDigits >= 2 && initDigits % 2 === 0) || initDigits >= 6) {
    mode = 'C';
    values.push(START_C);
  } else {
    mode = 'B';
    values.push(START_B);
  }

  while (i < s.length) {
    if (mode === 'C') {
      if (isDigitAt(i) && isDigitAt(i + 1)) {
        values.push(Number(s.slice(i, i + 2)));
        i += 2;
      } else {
        values.push(CODE_B);
        mode = 'B';
      }
    } else {
      const run = countDigitsFrom(i);
      const remaining = s.length - i;
      if ((run >= 4 && run === remaining && run % 2 === 0) || run >= 6) {
        if (run % 2 === 1) {
          values.push(s.charCodeAt(i) - 32);
          i++;
        }
        values.push(CODE_C);
        mode = 'C';
      } else {
        values.push(s.charCodeAt(i) - 32);
        i++;
      }
    }
  }

  let checksum = values[0];
  for (let idx = 1; idx < values.length; idx++) {
    checksum += values[idx] * idx;
  }
  values.push(checksum % 103);
  values.push(STOP);
  return values;
}

export function renderCode128Svg(raw = '', opts = {}) {
  const clean = String(raw || '').replace(/\s+/g, '');
  const values = encodeCode128Values(clean);
  if (!values) return '';

  const barHeight = Math.max(44, Number(opts.height) || 74);
  const quietModules = Math.max(10, Number(opts.quietZone) || 12);
  const showText = opts.showText !== false;
  const displayLabel = String(opts.label || clean).trim();

  let cursor = quietModules;
  const rects = [];
  for (const val of values) {
    const pat = CODE128_PATTERNS[val];
    if (!pat) return '';
    for (let j = 0; j < pat.length; j++) {
      const w = Number(pat[j]);
      if (j % 2 === 0) {
        rects.push(`<rect x="${cursor}" y="6" width="${w}" height="${barHeight}" />`);
      }
      cursor += w;
    }
  }

  const totalWidth = cursor + quietModules;
  // Auto-fit monospace text strictly inside barcode bars width so 16-digit cards NEVER clip!
  const availTextW = Math.max(40, totalWidth - quietModules * 1.4);
  const fontSize = Math.max(6.5, Math.min(11.5, availTextW / Math.max(1, displayLabel.length * 0.68)));
  const letterSpacing = fontSize >= 9.5 ? 0.5 : 0.25;
  const textAreaH = showText ? Math.ceil(fontSize + 9) : 6;
  const totalHeight = barHeight + 6 + textAreaH;

  const pixelScale = Number(opts.pixelScale) || 0;
  const dimAttrs = pixelScale > 0
    ? `width="${Math.round(totalWidth * pixelScale)}" height="${Math.round(totalHeight * pixelScale)}"`
    : `width="100%"`;

  const safeLabel = displayLabel.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const textY = (barHeight + 6 + fontSize + 3).toFixed(1);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} ${totalHeight}" ${dimAttrs} preserveAspectRatio="xMidYMid meet" role="img" aria-label="ברקוד ${safeLabel}" style="display:block;max-width:100%;height:auto;background:#ffffff;shape-rendering:crispEdges">`,
    `<rect x="0" y="0" width="${totalWidth}" height="${totalHeight}" fill="#ffffff" />`,
    `<g fill="#000000">${rects.join('')}</g>`,
    showText
      ? `<text x="${(totalWidth / 2).toFixed(1)}" y="${textY}" text-anchor="middle" fill="#0f172a" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="${fontSize.toFixed(1)}" font-weight="700" letter-spacing="${letterSpacing}">${safeLabel}</text>`
      : '',
    `</svg>`
  ].join('');
}

export function renderCode128DataUrl(raw = '', opts = {}) {
  // Explicit pixelScale=5 guarantees crisp non-zero intrinsic dimensions inside <img> on iOS Safari!
  const svg = renderCode128Svg(raw, { pixelScale: 5, ...opts });
  if (!svg) return '';
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
