// Spike verifier: drives Google Chrome (new headless) with puppeteer-core.
// Usage: node verify.mjs            (full run, includes a 40 s natural-idle wait)
//        SKIP_NATURAL_IDLE=1 node verify.mjs
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EXT = path.join(HERE, 'extension');
const PORT = 47815; // must match extension/offscreen.js
const CHROME = process.env.CHROME ?? '/usr/bin/google-chrome';

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`);
}
const info = (name, detail) => console.log(`INFO  ${name}  ${JSON.stringify(detail)}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(`<!doctype html><title>login ${req.headers.host}</title>
<form><input name="username"><input type="password" name="password"></form>`);
}).listen(PORT, '127.0.0.1');

async function launch(extDir) {
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'spike-offscreen-'));
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true, // Chrome's new headless mode
    pipe: true,
    dumpio: !!process.env.DUMPIO,
    enableExtensions: true, // branded Chrome ignores --load-extension since 137; use CDP Extensions.loadUnpacked
    userDataDir,
    args: [
      '--host-resolver-rules=MAP *.test 127.0.0.1',
      ...(process.env.NO_SANDBOX ? ['--no-sandbox'] : []),
    ],
  });
  const id = await browser.installExtension(extDir);
  return { browser, id };
}

async function extPage(browser, id) {
  const page = await browser.newPage();
  await page.goto(`chrome-extension://${id}/popup.html`);
  return page;
}

const send = (page, msg) => page.evaluate((m) => chrome.runtime.sendMessage(m), msg);

async function openSite(browser, host) {
  const page = await browser.newPage();
  await page.goto(`http://${host}:${PORT}/`);
  await page.waitForSelector('html[data-spike-ready]');
  return page;
}

async function pressFill(page) {
  await page.evaluate(() => document.documentElement.removeAttribute('data-spike-fill'));
  await page.focus('input[name=username]');
  await page.keyboard.down('Alt');
  await page.keyboard.down('Shift');
  await page.keyboard.press('KeyF');
  await page.keyboard.up('Shift');
  await page.keyboard.up('Alt');
  await page.waitForSelector('html[data-spike-fill]', { timeout: 10_000 });
  const report = JSON.parse(await page.$eval('html', (h) => h.getAttribute('data-spike-fill')));
  const values = await page.evaluate(() => ({
    username: document.querySelector('input[name=username]').value,
    password: document.querySelector('input[type=password]').value,
  }));
  return { report, values };
}

const swTargets = (browser, id) => browser.targets().filter((t) => t.type() === 'service_worker' && t.url().startsWith(`chrome-extension://${id}/`));
const offscreenTargets = (browser, id) => browser.targets().filter((t) => t.url() === `chrome-extension://${id}/offscreen.html`);

async function main() {
  const { browser, id } = await launch(EXT);
  info('chrome', await browser.version());
  info('extension id', id);
  const sw = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().startsWith(`chrome-extension://${id}/`));
  const popup = await extPage(browser, id);

  // --- Locked by default -----------------------------------------------------
  const login = await openSite(browser, 'login.example.test');
  let r = await pressFill(login);
  check('locked: fill returns locked, nothing filled', r.report.locked === true && r.values.password === '', r.report);

  // --- Unlock -----------------------------------------------------------------
  await popup.bringToFront();
  await popup.click('#unlock');
  await popup.waitForFunction(() => document.getElementById('out').textContent !== '', { timeout: 15_000 });
  const unlockOut = JSON.parse(await popup.$eval('#out', (e) => e.textContent));
  check('unlock via popup -> SW -> offscreen', unlockOut.ok === true, unlockOut);
  const offT = offscreenTargets(browser, id);
  info('offscreen target type(s)', offT.map((t) => t.type()));

  // --- Probe the offscreen document --------------------------------------------
  const probe = await send(popup, { target: 'offscreen', type: 'offscreen:probe' });
  info('offscreen chrome.* namespaces', probe.apis);
  check('offscreen: no chrome.storage (runtime only)', probe.hasStorageApi === false, { hasStorageApi: probe.hasStorageApi });
  check('offscreen: Web Crypto key is non-extractable', probe.keyExtractable === false && /threw InvalidAccessError/.test(probe.exportKey), { extractable: probe.keyExtractable, exportKey: probe.exportKey });
  check('offscreen: WASM compiles with wasm-unsafe-eval CSP', probe.wasm === 'ok', probe.wasm);
  info('offscreen: blob Worker', probe.worker);
  info('MessageSender seen by offscreen for an extension page (popup)', probe.lastSender);

  // --- Fill, ranking, origin isolation -----------------------------------------
  r = await pressFill(login);
  check('exact origin: fills exact match on trusted keypress', r.values.password === 'dummy-exact-pw' && r.report.filledMatch === 'exact', r);
  check('ranking: exact before same-registrable-domain, unrelated excluded',
    JSON.stringify(r.report.suggestions.map((s) => s.match)) === '["exact","site"]' &&
    !r.report.suggestions.some((s) => s.username === 'bob-other'), r.report.suggestions);
  check('suggestions carry no passwords', r.report.suggestions.every((s) => !('password' in s)));
  const bootBefore = r.report.swBootId;

  const parent = await openSite(browser, 'example.test');
  r = await pressFill(parent);
  check('parent domain page: its own exact entry ranks first', r.values.username === 'alice-parent' &&
    JSON.stringify(r.report.suggestions.map((s) => s.username)) === '["alice-parent","alice-exact"]', r.report.suggestions);

  const evil = await openSite(browser, 'evil.test');
  r = await pressFill(evil);
  check('unrelated origin: no suggestions, nothing filled', r.report.suggestions?.length === 0 && r.values.password === '', r.report);

  // --- Untrusted (page-synthesised) events do not fill ---------------------------
  await login.evaluate(() => {
    document.documentElement.removeAttribute('data-spike-fill');
    document.querySelector('input[type=password]').value = '';
    document.dispatchEvent(new KeyboardEvent('keydown', { altKey: true, shiftKey: true, code: 'KeyF', bubbles: true }));
  });
  await login.waitForSelector('html[data-spike-fill]');
  const untrusted = JSON.parse(await login.$eval('html', (h) => h.getAttribute('data-spike-fill')));
  check('page-dispatched keydown is ignored (isTrusted=false)', untrusted.error === 'untrusted-event', untrusted);

  // --- Channel exposure --------------------------------------------------------
  await login.evaluate(() => window.postMessage('spike-direct-offscreen', '*'));
  await login.waitForSelector('html[data-spike-direct]');
  const direct = JSON.parse(await login.$eval('html', (h) => h.getAttribute('data-spike-direct')));
  check('content script CAN reach offscreen onMessage directly (broadcast)', typeof direct.probe === 'object', direct.probe?.lastSender);
  check('... but offscreen rejects it by sender check', direct.suggest?.error === 'forbidden', direct.suggest);
  const pageWorld = await login.evaluate(async (extId) => {
    const out = { chromeRuntime: typeof globalThis.chrome?.runtime, sendMessage: typeof globalThis.chrome?.runtime?.sendMessage };
    try { await chrome.runtime.sendMessage(extId, { target: 'offscreen', type: 'offscreen:probe' }); out.send = 'delivered'; }
    catch (e) { out.send = `threw ${e.message}`; }
    return out;
  }, id);
  check('web page (main world) cannot message the extension without externally_connectable', pageWorld.send !== 'delivered', pageWorld);

  // --- Forced SW termination: key must survive -----------------------------------
  const cdp = await popup.createCDPSession();
  let method = 'ServiceWorker.stopAllWorkers (popup session)';
  await cdp.send('ServiceWorker.enable');
  await cdp.send('ServiceWorker.stopAllWorkers');
  await sleep(1000);
  if (swTargets(browser, id).length) {
    method = 'Target.closeTarget';
    const bcdp = await browser.target().createCDPSession();
    await bcdp.send('Target.closeTarget', { targetId: sw._targetId });
    await sleep(1000);
  }
  check(`SW stopped via ${method}`, swTargets(browser, id).length === 0, swTargets(browser, id).map((t) => t.url()));
  check('offscreen document still alive after SW stop', offscreenTargets(browser, id).length === 1);
  await login.evaluate(() => { document.querySelector('input[type=password]').value = ''; });
  r = await pressFill(login);
  check('fill works after SW restart (new SW boot id, same key)', r.values.password === 'dummy-exact-pw' && r.report.swBootId !== bootBefore,
    { before: bootBefore, after: r.report.swBootId });

  // --- Natural SW idle termination (~30 s) -----------------------------------------
  if (!process.env.SKIP_NATURAL_IDLE) {
    const boot = r.report.swBootId;
    await popup.close(); // extension pages can keep things busy; close it
    console.log('INFO  waiting 40 s for Chrome to idle-stop the SW...');
    await sleep(40_000);
    const swGone = swTargets(browser, id).length === 0;
    info('SW target present after 40 s idle', !swGone);
    check('offscreen document still alive after 40 s (WORKERS reason, no auto-close)', offscreenTargets(browser, id).length === 1);
    await login.evaluate(() => { document.querySelector('input[type=password]').value = ''; });
    r = await pressFill(login);
    check('fill works after idle period', r.values.password === 'dummy-exact-pw', { swRestarted: r.report.swBootId !== boot });
  }

  // --- Auto-lock via chrome.idle ----------------------------------------------------
  const popup2 = await extPage(browser, id);
  info('chrome.idle.queryState(15) in headless', await popup2.evaluate(() => chrome.idle.queryState(15)));
  const swT = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().startsWith(`chrome-extension://${id}/`));
  const worker = await swT.worker();
  await worker.evaluate(() => globalThis.__spikeIdle('locked'));
  await sleep(500);
  check('idle "locked" closes offscreen doc', offscreenTargets(browser, id).length === 0);
  const status = await send(popup2, { type: 'status' });
  check('status reports locked with reason', status.unlocked === false && status.lastLock?.why === 'idle:locked', status);
  await login.evaluate(() => { document.querySelector('input[type=password]').value = ''; });
  r = await pressFill(login);
  check('fill after auto-lock returns locked', r.report.locked === true && r.values.password === '', r.report);

  // --- Re-unlock with stored vault (wrong + right passphrase) --------------------------
  let u = await send(popup2, { type: 'unlock', passphrase: 'wrong' });
  check('wrong passphrase rejected and doc closed', u.ok === false && offscreenTargets(browser, id).length === 0, u);
  u = await send(popup2, { type: 'unlock', passphrase: 'dummy passphrase' });
  check('re-unlock from stored ciphertext', u.ok === true);
  await browser.close();

  // --- CSP without wasm-unsafe-eval ------------------------------------------------------
  const noWasm = await fs.mkdtemp(path.join(os.tmpdir(), 'spike-ext-nowasm-'));
  await fs.cp(EXT, noWasm, { recursive: true });
  const mf = JSON.parse(await fs.readFile(path.join(noWasm, 'manifest.json'), 'utf8'));
  delete mf.content_security_policy;
  await fs.writeFile(path.join(noWasm, 'manifest.json'), JSON.stringify(mf, null, 2));
  const b2 = await launch(noWasm);
  const p2 = await extPage(b2.browser, b2.id);
  await send(p2, { type: 'unlock', passphrase: 'dummy passphrase' });
  const probe2 = await send(p2, { target: 'offscreen', type: 'offscreen:probe' });
  info('default MV3 CSP (manifest key omitted): WASM in offscreen', probe2.wasm);
  await b2.browser.close();
}

try {
  await main();
} catch (e) {
  console.error(e);
  results.push({ name: 'harness', ok: false });
} finally {
  server.closeAllConnections(); server.close();
  const failed = results.filter((x) => !x.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exitCode = failed.length ? 1 : 0;
}
