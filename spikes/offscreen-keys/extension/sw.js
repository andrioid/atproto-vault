// Service worker: relay and lifecycle only. Holds NO key material.
// Chrome may stop it at any time (30 s idle); all state it needs lives in
// chrome.storage (ciphertext only) or in the offscreen document.
import { MSG } from './shared.js';

const OFFSCREEN_URL = chrome.runtime.getURL('offscreen.html');
const IDLE_SECONDS = 15; // chrome.idle minimum detection interval
// Changes every time Chrome (re)starts this worker; lets the test prove a restart happened.
const SW_BOOT_ID = crypto.randomUUID();

// Listeners must be registered synchronously at top level so events wake the worker.
chrome.idle.setDetectionInterval(IDLE_SECONDS);
chrome.idle.onStateChanged.addListener((state) => onIdleState(state));

async function onIdleState(state) {
  // 'idle' and 'locked' both lock the vault. 'locked' fires on screen lock
  // regardless of the detection interval.
  if (state === 'idle' || state === 'locked') await lock(`idle:${state}`);
}
// Test hook: chrome.idle cannot be driven from CDP, so the verifier calls this.
globalThis.__spikeIdle = onIdleState;

async function offscreenOpen() {
  const ctx = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [OFFSCREEN_URL],
  });
  return ctx.length > 0;
}

let creating = null;
async function ensureOffscreen() {
  if (await offscreenOpen()) return;
  creating ??= chrome.offscreen
    .createDocument({
      url: OFFSCREEN_URL,
      // No reason matches "hold keys". WORKERS is the closest honest fit if the
      // KDF (Argon2id WASM) runs in a Worker spawned from the document.
      reasons: ['WORKERS'],
      justification: 'Holds the unlocked vault key in memory and runs key derivation in a worker while the vault is unlocked.',
    })
    .finally(() => { creating = null; });
  await creating;
}

async function lock(why) {
  if (await offscreenOpen()) await chrome.offscreen.closeDocument();
  await chrome.storage.session.set({ lastLock: { why, at: Date.now() } });
}

function toOffscreen(msg) {
  return chrome.runtime.sendMessage({ target: 'offscreen', ...msg });
}

async function unlock(passphrase) {
  await ensureOffscreen();
  const { vault } = await chrome.storage.local.get('vault');
  // Offscreen docs only get chrome.runtime: no chrome.storage. The SW passes ciphertext in.
  const res = await toOffscreen({ type: MSG.OFF_UNLOCK, passphrase, vault: vault ?? null });
  if (!res?.ok) {
    await lock('bad-unlock');
    return res;
  }
  if (res.newVault) await chrome.storage.local.set({ vault: res.newVault });
  return { ok: true };
}

// Note: an extension page opened in a tab (not the action popup) has sender.tab set,
// so tell extension pages from content scripts by sender.origin, not by sender.tab.
const EXT_ORIGIN = new URL(chrome.runtime.getURL('')).origin;
function isOwnExtensionPage(sender) {
  return sender.id === chrome.runtime.id && sender.origin === EXT_ORIGIN &&
    sender.url === chrome.runtime.getURL('popup.html');
}

function isOwnContentScriptTopFrame(sender) {
  return sender.id === chrome.runtime.id && sender.tab && sender.frameId === 0 &&
    typeof sender.origin === 'string' && /^https?:/.test(sender.origin) &&
    sender.origin !== EXT_ORIGIN;
}

async function handle(msg, sender) {
  if (msg?.target === 'offscreen') return undefined; // not for us (messaging is broadcast)
  switch (msg?.type) {
    case MSG.UNLOCK:
      if (!isOwnExtensionPage(sender)) return { ok: false, error: 'forbidden' };
      return unlock(msg.passphrase);
    case MSG.LOCK:
      if (!isOwnExtensionPage(sender)) return { ok: false, error: 'forbidden' };
      await lock('manual');
      return { ok: true };
    case MSG.STATUS:
      return { unlocked: await offscreenOpen(), swBootId: SW_BOOT_ID, ...(await chrome.storage.session.get('lastLock')) };
    case MSG.SUGGEST:
    case MSG.FILL: {
      if (!isOwnContentScriptTopFrame(sender)) return { ok: false, error: 'forbidden' };
      if (!(await offscreenOpen())) return { ok: false, locked: true, swBootId: SW_BOOT_ID };
      // The page origin comes from the browser (sender.origin), never from the message body.
      const res = await toOffscreen({
        type: msg.type === MSG.SUGGEST ? MSG.OFF_SUGGEST : MSG.OFF_FILL,
        origin: sender.origin,
        id: msg.id,
      });
      return { ...res, swBootId: SW_BOOT_ID };
    }
    default:
      return undefined;
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.target === 'offscreen') return false;
  handle(msg, sender).then(sendResponse, (e) => sendResponse({ ok: false, error: String(e) }));
  return true;
});
