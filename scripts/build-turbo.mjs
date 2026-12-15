#!/usr/bin/env node
// Pulse Duo v8.4.1 — Hardened Automated Turbo Bundler & Strict Cache-First Service Worker Builder
// Runs in GitHub Actions (or locally via `node scripts/build-turbo.mjs`) without modifying source files.
// Produces a complete, self-verified, ultra-fast PWA bundle inside ./dist ready for GitHub Pages.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as esbuild from 'esbuild';

const ROOT = process.cwd();
const DIST = path.join(ROOT, 'dist');
const APP_VERSION = '8.4.1';

function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
}

function walkFiles(dir, base = dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkFiles(full, base));
    else out.push(path.relative(base, full).replace(/\\/g, '/'));
  }
  return out;
}

function hash8(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 8).toUpperCase();
}

// Extract a top-level self.addEventListener('<eventName>', ...) block using brace/string/template-aware scanning
function extractEventListenerBlock(code, eventName) {
  const re = new RegExp(`self\\.addEventListener\\s*\\(\\s*['"]${eventName}['"]\\s*,`);
  const m = re.exec(code);
  if (!m) return '';
  let i = m.index;
  const n = code.length;
  let paren = 0;
  let braceDepth = 0;
  const tplBraceStack = [];
  let started = false;
  let state = 'CODE';
  while (i < n) {
    const ch = code[i];
    const nxt = code[i + 1] || '';
    if (state === 'LINE_COMMENT') {
      if (ch === '\n') state = 'CODE';
      i++; continue;
    }
    if (state === 'BLOCK_COMMENT') {
      if (ch === '*' && nxt === '/') { state = 'CODE'; i += 2; continue; }
      i++; continue;
    }
    if (state === 'SQ') {
      if (ch === '\\') { i += 2; continue; }
      if (ch === "'") state = 'CODE';
      i++; continue;
    }
    if (state === 'DQ') {
      if (ch === '\\') { i += 2; continue; }
      if (ch === '"') state = 'CODE';
      i++; continue;
    }
    if (state === 'TPL') {
      if (ch === '\\') { i += 2; continue; }
      if (ch === '`') { state = 'CODE'; i++; continue; }
      if (ch === '$' && nxt === '{') { tplBraceStack.push(braceDepth); braceDepth++; state = 'CODE'; i += 2; continue; }
      i++; continue;
    }
    if (ch === '/' && nxt === '/') { state = 'LINE_COMMENT'; i += 2; continue; }
    if (ch === '/' && nxt === '*') { state = 'BLOCK_COMMENT'; i += 2; continue; }
    if (ch === "'") { state = 'SQ'; i++; continue; }
    if (ch === '"') { state = 'DQ'; i++; continue; }
    if (ch === '`') { state = 'TPL'; i++; continue; }
    if (ch === '{') { braceDepth++; }
    else if (ch === '}') {
      braceDepth--;
      if (tplBraceStack.length && braceDepth === tplBraceStack[tplBraceStack.length - 1]) {
        tplBraceStack.pop();
        state = 'TPL';
      }
    } else if (ch === '(') {
      paren++;
      started = true;
    } else if (ch === ')') {
      paren--;
      if (started && paren === 0) {
        let end = i + 1;
        if (code[end] === ';') end++;
        return code.slice(m.index, end);
      }
    }
    i++;
  }
  return '';
}

// Verify that extracted push/notificationclick blocks do NOT depend on external top-level helpers in origSw
function isExtractedPushSelfContained(origSw, pushBlock, clickBlock) {
  if (!pushBlock || !clickBlock) return false;
  const strippedOrig = origSw.replace(pushBlock, '').replace(clickBlock, '');
  const topDeclRe = /^(?:async\s+)?(?:function\s+([A-Za-z_$][\w$]*)|(?:const|let|var)\s+([A-Za-z_$][\w$]*))/gm;
  const allowedShared = new Set(['CACHE_NAME', 'MEDIA_CACHE_PREFIX', 'notifyClients', 'canonicalUrlFor', 'putCanonical']);
  const combined = `${pushBlock}\n${clickBlock}`;
  let m;
  while ((m = topDeclRe.exec(strippedOrig)) !== null) {
    const name = m[1] || m[2];
    if (!name || allowedShared.has(name)) continue;
    // Check if the extracted listener calls or references this external helper (not as a property access .name)
    const refRe = new RegExp(`(?<![.\\w$])${name}\\b`);
    if (refRe.test(combined)) {
      return false;
    }
  }
  return true;
}

const FALLBACK_PUSH_HANDLERS = `
self.addEventListener('push', (event) => {
  if (!event.data) return;
  let payload = {};
  try { payload = event.data.json(); } catch { payload = { title: 'Pulse Duo', body: event.data.text() }; }
  const isVoucherJob = payload?.data?.kind === 'voucher_job';
  event.waitUntil((async () => {
    try {
      if (self.navigator && typeof self.navigator.setAppBadge === 'function') {
        const exactCount = Number(payload?.data?.badgeCount);
        if (Number.isFinite(exactCount) && exactCount > 0) await self.navigator.setAppBadge(exactCount);
        else if (payload?.data?.incrementBadge) await self.navigator.setAppBadge();
      }
    } catch {}
    if (isVoucherJob) {
      const winClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const focused = winClients.find((c) => c.focused && c.visibilityState === 'visible');
      if (focused) { focused.postMessage({ type: 'PULSE_VOUCHER_PUSH', payload }); return; }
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
  const scopeBase = (self.registration && self.registration.scope) || new URL('./', self.location.href).href;
  const rawUrl = String(data.url || './');
  const targetUrl = /^https?:\\/\\//i.test(rawUrl)
    ? rawUrl
    : new URL(rawUrl.replace(/^\\//, './'), scopeBase).href;
  event.waitUntil((async () => {
    const winClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = winClients.find((c) => c.url.startsWith(scopeBase)) || winClients.find((c) => c.url.startsWith(self.location.origin));
    if (existing) {
      await existing.focus();
      if (data.kind === 'voucher_job') { existing.postMessage({ type: 'PULSE_VOUCHER_NAVIGATE', data }); return; }
      if ('navigate' in existing && data.url) { try { await existing.navigate(targetUrl); } catch {} }
      return;
    }
    await self.clients.openWindow(targetUrl);
  })());
});
`.trim();

async function main() {
  const indexPath = path.join(ROOT, 'index.html');
  if (!fs.existsSync(indexPath)) {
    throw new Error('index.html not found in repository root!');
  }

  // Clean dist/
  fs.rmSync(DIST, { recursive: true, force: true });
  ensureDir(path.join(DIST, 'js'));
  ensureDir(path.join(DIST, 'css'));
  fs.writeFileSync(path.join(DIST, '.nojekyll'), '');

  let html = fs.readFileSync(indexPath, 'utf8');

  // -------------------------------------------------------------------------
  // 1. Discover & Bundle ALL Local CSS into ONE Content-Hashed File
  // -------------------------------------------------------------------------
  const allLinkRe = /<link\b[^>]*>/gi;
  const linkedCssPaths = [];
  const linkedCssTags = [];
  let m;
  while ((m = allLinkRe.exec(html)) !== null) {
    const tag = m[0];
    if (!/\brel=["']stylesheet["']/i.test(tag)) continue;
    const hm = tag.match(/\bhref=["'](\.?\/?css\/[^"']+)["']/i);
    if (!hm) continue;
    const cleanRel = hm[1].split('?')[0].replace(/^\.\//, '');
    const abs = path.join(ROOT, cleanRel);
    if (fs.existsSync(abs)) {
      linkedCssTags.push(tag);
      if (!linkedCssPaths.includes(cleanRel)) linkedCssPaths.push(cleanRel);
    }
  }

  // Append css/v82-travel-fix.css LAST so its overrides preserve exact cascade order
  if (fs.existsSync(path.join(ROOT, 'css/v82-travel-fix.css')) && !linkedCssPaths.includes('css/v82-travel-fix.css')) {
    linkedCssPaths.push('css/v82-travel-fix.css');
  }

  const bootFreezeCss = 'html.v83-boot-freeze #ambient-bg *,html.v83-boot-freeze .hub-tile,html.v83-boot-freeze .hub-ico{animation:none!important;transition:none!important}\n';
  const combinedCss = bootFreezeCss + linkedCssPaths.map(rel => `/* ${rel} */\n` + fs.readFileSync(path.join(ROOT, rel), 'utf8')).join('\n');
  const cssResult = await esbuild.transform(combinedCss, {
    loader: 'css',
    minify: true,
    target: ['safari15', 'ios15']
  });
  const cssHash = hash8(Buffer.from(cssResult.code, 'utf8'));
  const bundledCssRel = `css/app.${cssHash}.css`;
  fs.writeFileSync(path.join(DIST, bundledCssRel), cssResult.code, 'utf8');

  // Also minify & copy any unlinked CSS files in css/ (in case a lazy module dynamically injects them)
  const extraCopiedAssets = [];
  for (const rel of walkFiles(path.join(ROOT, 'css'))) {
    const fullRel = `css/${rel}`;
    if (!fullRel.endsWith('.css') || linkedCssPaths.includes(fullRel)) continue;
    const raw = fs.readFileSync(path.join(ROOT, fullRel), 'utf8');
    const min = await esbuild.transform(raw, { loader: 'css', minify: true, target: ['safari15', 'ios15'] });
    const outPath = path.join(DIST, fullRel);
    ensureDir(path.dirname(outPath));
    fs.writeFileSync(outPath, min.code, 'utf8');
    extraCopiedAssets.push(`./${fullRel}`);
  }

  // -------------------------------------------------------------------------
  // 2. Discover Classic Scripts (preinit) & ES Module Entrypoints from index.html
  // -------------------------------------------------------------------------
  const allScriptRe = /<script\b[^>]*>\s*<\/script>/gi;
  const entryTags = [];
  const entryRelPaths = [];
  const classicTags = [];
  const classicRelPaths = new Set();

  while ((m = allScriptRe.exec(html)) !== null) {
    const tag = m[0];
    const sm = tag.match(/\bsrc=["'](\.?\/?js\/[^"']+)["']/i);
    if (!sm) continue;
    const cleanRel = sm[1].split('?')[0].replace(/^\.\//, '');
    const abs = path.join(ROOT, cleanRel);
    if (!fs.existsSync(abs)) continue;
    if (/\btype=["']module["']/i.test(tag)) {
      entryTags.push({ tag, rel: cleanRel });
      if (!entryRelPaths.includes(cleanRel)) entryRelPaths.push(cleanRel);
    } else {
      classicTags.push({ tag, rel: cleanRel, rawSrc: sm[1] });
      classicRelPaths.add(cleanRel);
    }
  }
  if (!entryRelPaths.length) {
    throw new Error('No <script type="module" src="./js/..."> entrypoint found in index.html!');
  }

  // Hash & minify classic <script src="./js/..."> tags (e.g. v65-preinit.js, v76-preinit.js) for Strict Cache-First!
  const classicOutMap = new Map();
  for (const rel of classicRelPaths) {
    const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const min = await esbuild.transform(raw, { loader: 'js', minify: true, target: ['safari15', 'ios15'] });
    const h = hash8(Buffer.from(min.code, 'utf8'));
    const baseName = path.basename(rel, path.extname(rel));
    const dirName = path.dirname(rel).replace(/\\/g, '/');
    const outRel = `${dirName}/${baseName}.${h}.js`;
    const outPath = path.join(DIST, outRel);
    ensureDir(path.dirname(outPath));
    fs.writeFileSync(outPath, min.code, 'utf8');
    classicOutMap.set(rel, `./${outRel}`);
    extraCopiedAssets.push(`./${outRel}`);
  }

  // Strip ?v=... query parameters (BOTH static strings AND template literals like import(`./x.js?v=${VER}`))
  // so esbuild statically resolves, code-splits, and hashes EVERY lazy module with zero 404 risk!
  const stripQueryPlugin = {
    name: 'strip-local-query',
    setup(build) {
      build.onResolve({ filter: /\?/ }, (args) => {
        if (!args.path.startsWith('.') && !args.path.startsWith('/')) return null;
        const clean = args.path.split('?')[0];
        const resolved = path.resolve(args.resolveDir, clean);
        if (fs.existsSync(resolved)) return { path: resolved };
        return null;
      });
      build.onLoad({ filter: /\.m?js$/ }, (args) => {
        const rel = path.relative(ROOT, args.path).replace(/\\/g, '/');
        if (!rel.startsWith('js/')) return null;
        const src = fs.readFileSync(args.path, 'utf8');
        if (!src.includes('import(') || !src.includes('?')) return null;
        // Convert import(`./foo.js?v=${VER}`) -> import('./foo.js') ONLY when target file exists locally
        const rewritten = src.replace(
          /import\s*\(\s*`(\.\.?\/[^`$?#\n]+\.m?js)\?[^`\n]*`\s*\)/g,
          (full, modPath) => {
            const candidate = path.resolve(path.dirname(args.path), modPath);
            return fs.existsSync(candidate) ? `import('${modPath}')` : full;
          }
        );
        if (rewritten === src) return null;
        return { contents: rewritten, loader: 'js', resolveDir: path.dirname(args.path) };
      });
    }
  };

  const jsBuild = await esbuild.build({
    entryPoints: entryRelPaths.map(r => path.join(ROOT, r)),
    bundle: true,
    splitting: true,
    format: 'esm',
    minify: true,
    legalComments: 'none',
    target: ['safari15', 'ios15'],
    outdir: path.join(DIST, 'js'),
    entryNames: '[name].[hash]',
    chunkNames: 'chunk-[name].[hash]',
    metafile: true,
    plugins: [stripQueryPlugin]
  });

  // Map original entry relative path -> built hashed path
  const entryOutMap = new Map();
  const builtJsRelFiles = [];
  const consumedInputFiles = new Set(
    Object.keys(jsBuild.metafile.inputs).map(p => p.replace(/\\/g, '/').replace(/^\.\//, ''))
  );

  for (const [outFile, info] of Object.entries(jsBuild.metafile.outputs)) {
    const relFromDist = path.relative(DIST, path.resolve(ROOT, outFile)).replace(/\\/g, '/');
    builtJsRelFiles.push(`./${relFromDist}`);
    if (info.entryPoint) {
      const epNorm = info.entryPoint.replace(/\\/g, '/').replace(/^\.\//, '');
      entryOutMap.set(epNorm, `./${relFromDist}`);
    }
  }

  // Bundle Web Workers (e.g. js/img-compress-worker.js) & self-contained safety-net copies of any unconsumed JS
  for (const rel of walkFiles(path.join(ROOT, 'js'))) {
    const fullRel = `js/${rel}`;
    if (!fullRel.endsWith('.js') && !fullRel.endsWith('.mjs')) continue;
    if (classicRelPaths.has(fullRel)) continue;
    const isWorker = /worker/i.test(fullRel);
    if (isWorker) {
      const outPath = path.join(DIST, fullRel);
      ensureDir(path.dirname(outPath));
      await esbuild.build({
        entryPoints: [path.join(ROOT, fullRel)],
        bundle: true,
        minify: true,
        legalComments: 'none',
        target: ['safari15', 'ios15'],
        outfile: outPath
      });
      extraCopiedAssets.push(`./${fullRel}`);
    } else if (!consumedInputFiles.has(fullRel) && !fullRel.endsWith('v82-travel-fix.js')) {
      const raw = fs.readFileSync(path.join(ROOT, fullRel), 'utf8');
      const outPath = path.join(DIST, fullRel);
      ensureDir(path.dirname(outPath));
      const hasLocalImport = /\b(?:import|export)\b[\s\S]*?from\s*['"]\.\.?\//.test(raw);
      if (hasLocalImport) {
        // Bundle self-contained so dynamic runtime imports NEVER 404 on consumed files like ./constants.js!
        await esbuild.build({
          entryPoints: [path.join(ROOT, fullRel)],
          bundle: true,
          format: 'esm',
          minify: true,
          legalComments: 'none',
          target: ['safari15', 'ios15'],
          outfile: outPath,
          plugins: [stripQueryPlugin]
        });
      } else {
        const min = await esbuild.transform(raw, { loader: 'js', minify: true, target: ['safari15', 'ios15'] });
        fs.writeFileSync(outPath, min.code, 'utf8');
      }
      extraCopiedAssets.push(`./${fullRel}`);
    }
  }

  // -------------------------------------------------------------------------
  // 3. Copy Static PWA Assets (manifest.json, icons, images, fonts)
  // -------------------------------------------------------------------------
  const STATIC_EXT_RE = /\.(?:png|svg|ico|webp|jpg|jpeg|woff2?)$/i;
  const staticCopiedAssets = [];
  for (const ent of fs.readdirSync(ROOT, { withFileTypes: true })) {
    if (ent.isDirectory()) continue;
    if (ent.name === 'manifest.json' || STATIC_EXT_RE.test(ent.name)) {
      fs.copyFileSync(path.join(ROOT, ent.name), path.join(DIST, ent.name));
      staticCopiedAssets.push(`./${ent.name}`);
    }
  }
  for (const subDir of ['icons', 'assets', 'img', 'images']) {
    if (!fs.existsSync(path.join(ROOT, subDir))) continue;
    for (const rel of walkFiles(path.join(ROOT, subDir))) {
      const src = path.join(ROOT, subDir, rel);
      const dst = path.join(DIST, subDir, rel);
      ensureDir(path.dirname(dst));
      fs.copyFileSync(src, dst);
      staticCopiedAssets.push(`./${subDir}/${rel}`);
    }
  }

  // -------------------------------------------------------------------------
  // 4. Rewrite dist/index.html (1 CSS + Hashed Preinit + 1 Boot Entry + Smart Dual Snapshot)
  // -------------------------------------------------------------------------
  const builtEntryList = entryTags.map(t => entryOutMap.get(t.rel)).filter(Boolean);
  const buildHash = hash8(Buffer.from(bundledCssRel + '|' + builtJsRelFiles.sort().join('|') + '|' + extraCopiedAssets.sort().join('|'), 'utf8'));

  // Remove old local stylesheet links & inject single bundled CSS link at first position
  let cssInjected = false;
  for (const tag of linkedCssTags) {
    if (!cssInjected) {
      html = html.replace(tag, `<link rel="stylesheet" href="./${bundledCssRel}" />`);
      cssInjected = true;
    } else {
      html = html.replace(tag, '');
    }
  }
  if (!cssInjected) {
    html = html.replace('</head>', `  <link rel="stylesheet" href="./${bundledCssRel}" />\n</head>`);
  }

  // Remove old <link rel="modulepreload" href="./js/..."> tags & inject ONLY bundled entry preloads
  html = html.replace(/<link\b[^>]*>\s*/gi, (tag) => (/\brel=["']modulepreload["']/i.test(tag) && /\bhref=["']\.?\/?js\/[^"']+["']/i.test(tag)) ? '' : tag);
  const preloadTags = builtEntryList.map(p => `<link rel="modulepreload" href="${p}" />`).join('\n  ');

  // Inject Turbo Boot flags + 580ms animation freeze
  const turboHeadSnippet = `<script>window.__PD_TURBO_BUNDLE__=true;window.__PD_BUILD_HASH__="${buildHash}";(function(){var r=document.documentElement;r.classList.add("v83-boot-freeze");setTimeout(function(){r.classList.remove("v83-boot-freeze");r.classList.add("v83-boot-done");},580);})();</script>\n  ${preloadTags}\n</head>`;
  html = html.replace('</head>', turboHeadSnippet);

  // Replace classic scripts with hashed minified copies (preserves attributes like defer/async)
  for (const ct of classicTags) {
    const builtHref = classicOutMap.get(ct.rel);
    if (builtHref) {
      html = html.replace(ct.tag, ct.tag.replace(ct.rawSrc, builtHref));
    }
  }

  // Replace module script entrypoints with hashed bundled files
  for (const et of entryTags) {
    const builtHref = entryOutMap.get(et.rel);
    if (builtHref) {
      html = html.replace(et.tag, `<script type="module" src="${builtHref}"></script>`);
    }
  }

  // Smart 0ms Dual-Snapshot helper (checks active trip & start_tab so snapshot NEVER flashes wrong screen!)
  const dualSnapScript = `<script>(function(){try{var m=document.getElementById("main-root");if(!m)return;if(location.search&&/[?&](?:new|omni|setup|tab)=/.test(location.search))return;var raw=localStorage.getItem("ra_v83_boot_snap_v1");if(!raw)return;var s=JSON.parse(raw);var u=localStorage.getItem("ra_user_v2")||"ronen";if(!s||!s.html||s.user!==u||(Date.now()-(s.ts||0))>172800000)return;var hasAct=false;try{var tr=JSON.parse(localStorage.getItem("ra_v5_trips")||"{}");var vals=Array.isArray(tr)?tr:Object.values(tr||{});for(var i=0;i<vals.length;i++){if(vals[i]&&vals[i].status==="active"){hasAct=true;break;}}}catch(e){}var expTab=hasAct?"travel":(localStorage.getItem("ra_v5_start_tab")||"hub");if(s.tab!==expTab)return;if(m.getAttribute("data-v70-snap")==="1"&&expTab!=="travel")return;m.innerHTML=s.html;m.setAttribute("data-v70-snap","1");}catch(e){}})();</script>`;
  html = html.replace('</body>', `${dualSnapScript}\n</body>`);

  fs.writeFileSync(path.join(DIST, 'index.html'), html, 'utf8');

  // -------------------------------------------------------------------------
  // 5. Generate Strict Cache-First dist/sw.js (Scope-Safe & APNs Push-Safe!)
  // -------------------------------------------------------------------------
  const origSwPath = path.join(ROOT, 'sw.js');
  const origSw = fs.existsSync(origSwPath) ? fs.readFileSync(origSwPath, 'utf8') : '';
  const extractedPush = extractEventListenerBlock(origSw, 'push');
  const extractedClick = extractEventListenerBlock(origSw, 'notificationclick');
  const useExtractedPush = isExtractedPushSelfContained(origSw, extractedPush, extractedClick);
  const pushSection = useExtractedPush
    ? `${extractedPush}\n\n${extractedClick}`
    : FALLBACK_PUSH_HANDLERS;

  const precacheAssets = Array.from(new Set([
    './index.html',
    `./${bundledCssRel}`,
    ...builtJsRelFiles,
    ...extraCopiedAssets,
    ...staticCopiedAssets
  ]));

  const swCode = `// Pulse Duo v${APP_VERSION} Turbo Service Worker — Strict Cache-First on Content-Hashed Bundles (Zero SWR Storm, APNs Push-Safe)
const CACHE_NAME = 'pulse-duo-turbo-${buildHash}';
const MEDIA_CACHE_PREFIX = 'pulse-duo-media';
const PRECACHE_ASSETS = ${JSON.stringify(precacheAssets, null, 2)};
const HASHED_ASSET_RE = /\\/(?:js|css)\\/[^/]+\\.[A-Za-z0-9_-]{8,12}\\.(?:js|css)$/;
const INDEX_VERIFY_COOLDOWN_MS = 60000;

let lastIndexCheckTs = 0;

async function notifyClients(payload) {
  try {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of clients) c.postMessage(payload);
  } catch {}
}

function canonicalUrlFor(urlObj) {
  if (urlObj.pathname.endsWith('/')) return urlObj.origin + urlObj.pathname + 'index.html';
  return urlObj.origin + urlObj.pathname;
}

async function putCanonical(cache, key, res) {
  try {
    await cache.put(key, res.clone());
    if (key.endsWith('/index.html')) {
      await cache.put(key.slice(0, -'index.html'.length), res.clone());
    }
  } catch {}
}

async function precacheInWaves(cache, assets, waveSize = 6) {
  for (let i = 0; i < assets.length; i += waveSize) {
    const slice = assets.slice(i, i + waveSize);
    await Promise.all(slice.map(async (asset) => {
      const isCritical = /\\.(?:html|js|css|json)$/i.test(asset);
      const k = canonicalUrlFor(new URL(asset, self.location.href));
      try {
        const res = await fetch(k, { cache: 'no-cache' });
        if (res && res.status === 200) await putCanonical(cache, k, res);
        else if (isCritical) throw new Error('Precache HTTP ' + (res ? res.status : 'ERR') + ': ' + asset);
      } catch (err) {
        if (isCritical) throw err;
      }
    }));
  }
}

// Install: precache 100% of content-hashed bundle in waves of 6, then skipWaiting immediately (0 waiting deadlock on iOS!)
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => precacheInWaves(cache, PRECACHE_ASSETS, 6))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE_NAME && !k.startsWith(MEDIA_CACHE_PREFIX)).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
      .then(() => notifyClients({ type: 'PD_SW_ACTIVATED', version: '${APP_VERSION}', buildHash: '${buildHash}' }))
      .then(() => notifyClients({ type: 'PD_UPDATE_READY', version: '${APP_VERSION}', buildHash: '${buildHash}', ready: true }))
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (
    url.pathname.endsWith('/sw.js') ||
    url.hostname.includes('firebaseio.com') ||
    url.hostname.includes('workers.dev') ||
    url.hostname.includes('frankfurter.dev') ||
    url.hostname.includes('er-api.com') ||
    url.hostname.includes('ntfy.sh') ||
    url.hostname.includes('generativelanguage.googleapis.com') ||
    url.hostname.includes('api.groq.com') ||
    url.hostname.includes('openrouter.ai')
  ) {
    return;
  }

  const isSameOrigin = url.origin === self.location.origin;
  const isFont = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!isSameOrigin && !isFont) return;

  // 1. STRICT CACHE-FIRST for Content-Hashed Immutable JS/CSS Bundles (0 network requests on boot!)
  if (isSameOrigin && HASHED_ASSET_RE.test(url.pathname)) {
    const key = canonicalUrlFor(url);
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const hit = await cache.match(key);
        if (hit) return hit;
        const fresh = await fetch(key);
        if (fresh && fresh.status === 200) await cache.put(key, fresh.clone());
        return fresh;
      })
    );
    return;
  }

  // 2. Navigation (index.html): Instant Cache-First + single lightweight throttled update check (60s)
  if (isSameOrigin && req.mode === 'navigate') {
    const indexKey = canonicalUrlFor(new URL('./index.html', self.location.href));
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(indexKey);
        const now = Date.now();
        if (cached) {
          if (now - lastIndexCheckTs > INDEX_VERIFY_COOLDOWN_MS) {
            lastIndexCheckTs = now;
            event.waitUntil((async () => {
              try {
                const fresh = await fetch(indexKey, { cache: 'no-cache' });
                if (fresh && fresh.status === 200) {
                  const [oldTxt, newTxt] = await Promise.all([cached.clone().text(), fresh.clone().text()]);
                  if (oldTxt !== newTxt) {
                    if (self.registration) await self.registration.update().catch(() => {});
                  }
                }
              } catch {}
            })());
          }
          return cached;
        }
        try {
          const fresh = await fetch(indexKey, { cache: 'no-cache' });
          if (fresh && fresh.status === 200) await putCanonical(cache, indexKey, fresh);
          return fresh;
        } catch {
          return new Response('Offline', { status: 503 });
        }
      })
    );
    return;
  }

  // 3. Static icons / manifest / workers / fonts: Cache-First
  const key = isSameOrigin ? canonicalUrlFor(url) : req;
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const hit = await cache.match(key);
      if (hit) return hit;
      const fresh = await fetch(req);
      if (fresh && (fresh.status === 200 || fresh.type === 'opaque')) {
        cache.put(key, fresh.clone()).catch(() => {});
      }
      return fresh;
    })
  );
});

// Preserved Native iOS Web Push & Notification Click Handlers
${pushSection}
`;

  const swChecked = await esbuild.transform(swCode, { loader: 'js', minify: false, target: ['safari15', 'ios15'] });
  fs.writeFileSync(path.join(DIST, 'sw.js'), swChecked.code, 'utf8');

  // -------------------------------------------------------------------------
  // 6. Automated Post-Build Self-Verification Gate
  // -------------------------------------------------------------------------
  const distHtml = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
  const refRe = /(?:href|src)=["'](\.?\/?(?:js|css)\/[^"']+)["']/g;
  let refCount = 0;
  while ((m = refRe.exec(distHtml)) !== null) {
    const rel = m[1].split('?')[0].replace(/^\.\//, '');
    if (!fs.existsSync(path.join(DIST, rel))) {
      throw new Error(`Broken asset reference in dist/index.html: ${m[1]}`);
    }
    refCount++;
  }

  // Verify EVERY file in PRECACHE_ASSETS exists on disk inside dist/
  for (const asset of precacheAssets) {
    const rel = asset.split('?')[0].replace(/^\.\//, '');
    if (!fs.existsSync(path.join(DIST, rel))) {
      throw new Error(`Missing precache asset in dist/: ${asset}`);
    }
  }

  // Parse-validate EVERY built JS file via esbuild (works identically with or without package.json "type":"module")
  let jsCheckedCount = 0;
  for (const rel of walkFiles(DIST)) {
    if (rel.endsWith('.js') || rel.endsWith('.mjs')) {
      const code = fs.readFileSync(path.join(DIST, rel), 'utf8');
      await esbuild.transform(code, { loader: 'js', minify: false, target: ['safari15', 'ios15'] });
      jsCheckedCount++;
    }
  }

  const distSw = fs.readFileSync(path.join(DIST, 'sw.js'), 'utf8');
  const swContracts = [
    [/addEventListener\s*\(\s*['"]push['"]/, "addEventListener('push')"],
    [/addEventListener\s*\(\s*['"]notificationclick['"]/, "addEventListener('notificationclick')"],
    [/skipWaiting\s*\(/, 'skipWaiting()'],
    [/SKIP_WAITING/, 'SKIP_WAITING'],
    [/PD_UPDATE_READY/, 'PD_UPDATE_READY'],
    [/pulse-duo-media/, 'pulse-duo-media'],
    [/HASHED_ASSET_RE/, 'HASHED_ASSET_RE']
  ];
  for (const [rx, label] of swContracts) {
    if (!rx.test(distSw)) throw new Error(`dist/sw.js missing required contract token: ${label}`);
  }

  const srcJsFiles = walkFiles(path.join(ROOT, 'js')).filter(f => f.endsWith('.js'));
  const srcJsBytes = srcJsFiles.reduce((s, f) => s + fs.statSync(path.join(ROOT, 'js', f)).size, 0);
  const distJsFiles = walkFiles(path.join(DIST, 'js')).filter(f => f.endsWith('.js'));
  const distJsBytes = distJsFiles.reduce((s, f) => s + fs.statSync(path.join(DIST, 'js', f)).size, 0);
  const distCssBytes = fs.statSync(path.join(DIST, bundledCssRel)).size;

  console.log(`\n=== Pulse Duo v${APP_VERSION} Turbo Build Verified ===`);
  console.log(`Build Hash:        ${buildHash}`);
  console.log(`Source JS:         ${srcJsFiles.length} files (${(srcJsBytes / 1024).toFixed(1)} KB)`);
  console.log(`Bundled JS:        ${distJsFiles.length} files (${(distJsBytes / 1024).toFixed(1)} KB total, ${builtEntryList.length} boot entry, ${classicOutMap.size} hashed preinit)`);
  console.log(`Boot Entry:        ${builtEntryList.join(', ')}`);
  console.log(`Bundled CSS:       1 file (${bundledCssRel}, ${(distCssBytes / 1024).toFixed(1)} KB)`);
  console.log(`HTML Refs Valid:   ${refCount} checked, 0 broken`);
  console.log(`JS Syntax Checked: ${jsCheckedCount} files parsed cleanly`);
  console.log(`SW Push Mode:      ${useExtractedPush ? 'Extracted from repo sw.js (verified self-contained)' : 'Verified scope-safe built-in APNs handlers'}`);
  console.log(`Precache Verified: ${precacheAssets.length}/${precacheAssets.length} files present on disk`);
}

main().catch((err) => {
  console.error('BUILD FAILED:', err);
  process.exit(1);
});
