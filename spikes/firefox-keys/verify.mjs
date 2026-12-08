// Spike verifier: drives Firefox (headless, WebDriver BiDi) with puppeteer-core.
// Usage: node verify.mjs                 (all scenarios; includes a ~40 s default-timeout wait)
//        SKIP_NATURAL_IDLE=1 node verify.mjs
// Most scenarios lower extensions.background.idle.timeout to 3 s so unloads happen fast.
// MOZ_REMOTE_ALLOW_SYSTEM_ACCESS lets the verifier read extension.backgroundState from
// browser chrome (a non-perturbing observer) and open extension tabs/sidebars.
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EXT_MV3 = path.join(HERE, 'extension');
const ADDON_ID = 'fxkeys@spike.test';
const UUID = '0b6f5f8e-1111-4222-8333-444455556666';
const BASE = `moz-extension://${UUID}`;
const PORT = 47816;
const FIREFOX = process.env.FIREFOX ?? await findFirefox();
const SHORT = 3000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`);
}
const info = (name, detail) => console.log(`INFO  ${name}  ${JSON.stringify(detail)}`);

async function findFirefox() {
  const root = path.join(HERE, '.browsers', 'firefox');
  const dirs = await fs.readdir(root).catch(() => []);
  if (!dirs.length) throw new Error('Run: npx @puppeteer/browsers install firefox@stable --path .browsers');
  return path.join(root, dirs.sort().at(-1), 'firefox', 'firefox');
}

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end('<!doctype html><title>site</title><input name="username"><input type="password">');
}).listen(PORT, '127.0.0.1');

// MV2 persistent variant: same code, different manifest.
async function mv2Dir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'spike-fx-mv2-'));
  for (const f of await fs.readdir(EXT_MV3)) await fs.copyFile(path.join(EXT_MV3, f), path.join(dir, f));
  const m = JSON.parse(await fs.readFile(path.join(EXT_MV3, 'manifest.json'), 'utf8'));
  m.manifest_version = 2;
  m.background = { scripts: ['bg.js'], persistent: true };
  m.permissions = [...m.permissions, ...m.host_permissions];
  delete m.host_permissions;
  m.web_accessible_resources = m.web_accessible_resources?.flatMap((w) => w.resources);
  await fs.writeFile(path.join(dir, 'manifest.json'), JSON.stringify(m, null, 2));
  return dir;
}

async function launch({ timeout = SHORT, extDir = EXT_MV3, userDataDir } = {}) {
  userDataDir ??= await fs.mkdtemp(path.join(os.tmpdir(), 'spike-fx-'));
  const prefs = { 'extensions.webextensions.uuids': JSON.stringify({ [ADDON_ID]: UUID }) };
  if (timeout !== null) prefs['extensions.background.idle.timeout'] = timeout;
  const browser = await puppeteer.launch({
    browser: 'firefox', executablePath: FIREFOX, headless: true, userDataDir,
    env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' },
    extraPrefsFirefox: prefs,
  });
  await browser.installExtension(extDir);
  const conn = browser.connection;
  const tree = await conn.send('browsingContext.getTree', { 'moz:scope': 'chrome' });
  const chromeCtx = tree.result.contexts[0].context;
  const chromeEval = async (expression) => {
    const r = await conn.send('script.evaluate', { expression, target: { context: chromeCtx }, awaitPromise: true, 'moz:scope': 'chrome' });
    if (r.result.type === 'exception') throw new Error(JSON.stringify(r.result.exceptionDetails.text));
    return r.result.result.value;
  };
  const bgState = () => chromeEval(`String(WebExtensionPolicy.getByID(${JSON.stringify(ADDON_ID)}).extension.backgroundState)`);
  // Record background state transitions without touching the extension.
  const transitions = [];
  let polling = true;
  (async () => {
    let last = null;
    while (polling) {
      const s = await bgState().catch(() => 'n/a');
      if (s !== last) { transitions.push({ s, t: Date.now() }); last = s; }
      await sleep(100);
    }
  })();
  const ctx = {
    browser, userDataDir, chromeEval, bgState, transitions,
    async close() { polling = false; await sleep(150); await browser.close(); },
    // BiDi refuses to *report* navigations into moz-extension: (needs system access and
    // then the frame "detaches" on the process switch), but the context keeps working.
    async openExtTab() {
      const page = await browser.newPage();
      page.goto(`${BASE}/page.html`).catch(() => {});
      const end = Date.now() + 10_000;
      for (;;) {
        const ok = await page.evaluate(() => location.href.startsWith('moz-extension:') && typeof browser?.runtime?.sendMessage === 'function').catch(() => false);
        if (ok) return page;
        if (Date.now() > end) throw new Error('extension tab did not load');
        await sleep(100);
      }
    },
    async openSite() {
      const page = await browser.newPage();
      await page.goto(`http://127.0.0.1:${PORT}/`);
      await page.waitForSelector('html[data-spike-ready]', { timeout: 10_000 });
      return page;
    },
    // Wait until the background has unloaded (or not) within ms.
    async waitStopped(ms) {
      const end = Date.now() + ms;
      while (Date.now() < end) { if (await bgState() === 'stopped') return true; await sleep(100); }
      return false;
    },
  };
  return ctx;
}

const send = (page, msg) => page.evaluate((m) => browser.runtime.sendMessage(m), msg);
const local = (page, keys) => page.evaluate((k) => browser.storage.local.get(k), keys);
async function csAction(page, action, attr, extra = {}) {
  await page.evaluate((a, x) => { Object.assign(document.documentElement.dataset, x); window.postMessage(a, '*'); }, action, extra);
  if (!attr) return null;
  await page.waitForSelector(`html[data-spike-${attr}]`, { timeout: 30_000 });
  return JSON.parse(await page.$eval('html', (h, a) => h.getAttribute(`data-spike-${a}`), attr));
}
const lifetime = (tr) => {
  const run = tr.findLast((x) => x.s === 'running');
  const stop = tr.find((x) => x.s === 'stopped' && run && x.t > run.t);
  return run && stop ? stop.t - run.t : null;
};

async function unlockThenClose(c) {
  const tab = await c.openExtTab();
  const u = await send(tab, { type: 'unlock', passphrase: 'dummy passphrase' });
  await tab.close();
  return u.boot;
}

// --- 1. Baseline --------------------------------------------------------------------
async function baseline() {
  const c = await launch();
  info('firefox', await c.browser.version());
  info('pref extensions.background.idle.timeout (set by test)', await c.chromeEval(`Services.prefs.getIntPref('extensions.background.idle.timeout')`));
  const boot = await unlockThenClose(c);
  const t0 = Date.now();
  const stopped = await c.waitStopped(SHORT * 4);
  check('1 baseline: MV3 event page unloads after idle (timeout 3 s)', stopped, { msAfterLastMessage: Date.now() - t0 });
  const tab = await c.openExtTab();
  const s = await send(tab, { type: 'status' });
  const rec = await local(tab, [`suspend:${boot}`]);
  check('1 baseline: key gone after unload (new boot, locked)', s.boot !== boot && s.unlocked === false, s);
  check('1 baseline: runtime.onSuspend fired and could write storage.local', !!rec[`suspend:${boot}`], rec[`suspend:${boot}`]);
  info('1 baseline: state transitions', c.transitions.map((x) => x.s));
  await c.close();

  if (!process.env.SKIP_NATURAL_IDLE) {
    const d = await launch({ timeout: null });
    info('1 default: pref value', await d.chromeEval(`Services.prefs.getIntPref('extensions.background.idle.timeout', -1)`));
    const b = await unlockThenClose(d);
    const t1 = Date.now();
    console.log('INFO  waiting up to 45 s for default idle unload...');
    const st = await d.waitStopped(45_000);
    check('1 default: event page unloads with default pref', st, { msAfterLastMessage: Date.now() - t1, boot: b });
    await d.close();
  }
}

// --- 2. Keep-alive candidates ----------------------------------------------------------
async function keepAlive() {
  const WAIT = SHORT * 5;
  const scenario = async (name, setup) => {
    const c = await launch();
    const boot = await unlockThenClose(c);
    const handle = await setup(c);
    const t0 = Date.now();
    const stopped = await c.waitStopped(WAIT);
    info(`2 ${name}: background ${stopped ? `UNLOADED ${Date.now() - t0} ms after setup` : `still running after ${WAIT} ms`}`, { boot });
    await handle?.after?.();
    await c.close();
    return !stopped;
  };
  const r = {};
  r.extTab = await scenario('open extension tab (no traffic)', async (c) => { await c.openExtTab(); });
  r.sidebar = await scenario('open extension sidebar (no traffic)', async (c) => {
    try {
      await c.chromeEval(`SidebarController.show('fxkeys_spike_test-sidebar-action').then(() => 1)`);
      await sleep(500);
      info('2 sidebar open?', await c.chromeEval(`String(SidebarController.isOpen) + ' ' + SidebarController.currentID`));
      info('2 extension views', await c.chromeEval(`[...WebExtensionPolicy.getByID(${JSON.stringify(ADDON_ID)}).extension.views].map(v => v.viewType)`));
    } catch (e) { info('2 sidebar: could not open', e.message); }
  });
  r.portFromTab = await scenario('runtime.connect port from extension tab', async (c) => {
    const tab = await c.openExtTab();
    await tab.evaluate(() => { globalThis.p = browser.runtime.connect({ name: 'tab' }); p.postMessage('hi'); });
  });
  r.portFromCs = await scenario('runtime.connect port from content script', async (c) => {
    const site = await c.openSite();
    const m = await csAction(site, 'spike-connect', 'port');
    info('2 cs port reply', m);
  });
  r.pending = await scenario('pending runtime.onMessage response (20 s) from content script', async (c) => {
    const site = await c.openSite();
    await csAction(site, 'spike-hold', null, { holdMs: '20000' });
    await sleep(200);
    return { after: async () => info('2 pending: reply', await site.waitForSelector('html[data-spike-hold]', { timeout: 15_000 }).then(() => site.$eval('html', (h) => h.getAttribute('data-spike-hold'))).catch((e) => `none: ${e.message}`)) };
  });
  r.timerNoApi = await scenario('setInterval without API calls', async (c) => {
    const tab = await c.openExtTab(); await send(tab, { type: 'timer', api: false }); await tab.close();
  });
  r.timerApi = await scenario('setInterval calling an extension API each second', async (c) => {
    const tab = await c.openExtTab(); await send(tab, { type: 'timer', api: true }); await tab.close();
  });
  check('2 only an API-calling timer keeps the MV3 background alive', !r.extTab && !r.sidebar && !r.portFromTab && !r.portFromCs && !r.pending && !r.timerNoApi && r.timerApi, r);
  info('2 summary (true = kept alive)', r);
}

// --- 3. storage.session ---------------------------------------------------------------
async function session() {
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'spike-fx-sess-'));
  const c = await launch({ userDataDir });
  const tab = await c.openExtTab();
  const boot = (await send(tab, { type: 'unlock', passphrase: 'dummy passphrase' })).boot;
  const put = await send(tab, { type: 'sessionPutKey' });
  info('3 session: store non-extractable CryptoKey', put);
  check('3 session: CryptoKey round-trips via structured clone', put.setCryptoKey === 'ok' && put.gotIsCryptoKey && put.gotKeyDecrypts, put);
  const sessMarker = `SESSMARK${crypto.randomUUID().replaceAll('-', '')}`;
  const localMarker = `LOCALMARK${crypto.randomUUID().replaceAll('-', '')}`;
  await send(tab, { type: 'sessionSet', items: { marker: sessMarker } });
  await tab.evaluate((m) => browser.storage.local.set({ marker: m }), localMarker);
  info('3 session: setAccessLevel present in extension page', await tab.evaluate(() => typeof browser.storage.session.setAccessLevel));

  const site = await c.openSite();
  const cs1 = await csAction(site, 'spike-session', 'session');
  check('3 session: content script cannot read storage.session by default', !Array.isArray(cs1.keys), cs1);
  const acc = await send(tab, { type: 'setAccessLevel', level: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' });
  info('3 session: setAccessLevel(TRUSTED_AND_UNTRUSTED_CONTEXTS)', acc);
  await site.evaluate(() => document.documentElement.removeAttribute('data-spike-session'));
  const cs2 = await csAction(site, 'spike-session', 'session');
  info('3 session: content script after setAccessLevel', cs2);
  await site.close();

  await tab.close();
  check('3 session: background unloaded', await c.waitStopped(SHORT * 4));
  const tab2 = await c.openExtTab();
  const after = await send(tab2, { type: 'sessionCheckKey' });
  check('3 session: CryptoKey survives background unload and still decrypts', after.boot !== boot && after.isCryptoKey && after.decrypts, after);
  await tab2.close();
  const grep = (m) => { try { return execFileSync('grep', ['-rl', '--binary-files=text', m, userDataDir], { encoding: 'utf8' }).trim().split('\n').map((f) => path.relative(userDataDir, f)); } catch { return []; } };
  info('3 disk: storage.session marker in profile while running', grep(sessMarker));
  await c.close();
  const localHits = grep(localMarker);
  const sessHits = grep(sessMarker);
  info('3 disk: storage.local marker found in (positive control)', localHits);
  check('3 disk: storage.session marker not in profile after clean close', localHits.length > 0 && sessHits.length === 0, sessHits);

  const c2 = await launch({ userDataDir });
  const tab3 = await c2.openExtTab();
  const l = await local(tab3, 'marker');
  const s = await tab3.evaluate(() => browser.storage.session.get(null));
  check('3 restart: storage.local kept, storage.session empty', l.marker === localMarker && Object.keys(s).length === 0, { local: !!l.marker, sessionKeys: Object.keys(s) });
  await c2.close();
}

// --- 4. MV2 persistent background ------------------------------------------------------
async function mv2() {
  const c = await launch({ extDir: await mv2Dir() });
  const boot = await unlockThenClose(c);
  const stopped = await c.waitStopped(SHORT * 4);
  const tab = await c.openExtTab();
  const s = await send(tab, { type: 'status' });
  check('4 MV2 persistent: loads, never unloads, key kept', !stopped && s.boot === boot && s.unlocked && s.mv === 2, { stopped, s, transitions: c.transitions.map((x) => x.s) });
  info('4 MV2: storage.session available', await tab.evaluate(() => typeof browser.storage.session?.get));
  await c.close();
}

// --- 5. idle API --------------------------------------------------------------------
async function idle() {
  const c = await launch();
  const tab = await c.openExtTab();
  info('5 idle.queryState(15) headless', await send(tab, { type: 'idleQuery' }));
  await c.close();
}

const only = process.argv[2];
try {
  for (const [n, f] of Object.entries({ baseline, keepAlive, session, mv2, idle })) {
    if (!only || only === n) { console.log(`--- ${n}`); await f(); }
  }
} catch (e) {
  console.error(e); results.push({ name: 'crash', ok: false });
} finally {
  server.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
}
