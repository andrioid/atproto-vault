// Offscreen document: the only place the decrypted vault key exists (RFC 008).
// TEST-ONLY CRYPTO: PBKDF2 stands in for Argon2id; seed data is dummy.
import { MSG, matchOrigin } from './shared.js';

const SW_URL = chrome.runtime.getURL('sw.js');
let vaultKey = null; // CryptoKey, extractable: false
let entries = [];    // [{ id, iv, ct }] ciphertext only
const rejected = []; // senders we refused, for the verifier

const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// Spike port; must match verify.mjs.
const PORT = 47815;
const SEED = [
  { origin: `http://login.example.test:${PORT}`, username: 'alice-exact', password: 'dummy-exact-pw' },
  { origin: `http://example.test:${PORT}`, username: 'alice-parent', password: 'dummy-parent-pw' },
  { origin: `http://other.test:${PORT}`, username: 'bob-other', password: 'dummy-other-pw' },
];

async function deriveKey(passphrase, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 },
    base,
    { name: 'AES-GCM', length: 256 },
    false, // non-extractable
    ['encrypt', 'decrypt'],
  );
}

async function encryptEntry(key, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj))));
  return { id: crypto.randomUUID(), iv: b64(iv), ct: b64(ct) };
}

async function decryptEntry(e) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(e.iv) }, vaultKey, unb64(e.ct));
  return JSON.parse(dec.decode(pt));
}

async function unlock({ passphrase, vault }) {
  if (!vault) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await deriveKey(passphrase, salt);
    const newEntries = await Promise.all(SEED.map((s) => encryptEntry(key, s)));
    vaultKey = key;
    entries = newEntries;
    return { ok: true, newVault: { salt: b64(salt), entries: newEntries } };
  }
  const key = await deriveKey(passphrase, unb64(vault.salt));
  try {
    vaultKey = key;
    entries = vault.entries;
    await decryptEntry(entries[0]); // wrong passphrase -> OperationError
    return { ok: true };
  } catch {
    vaultKey = null;
    entries = [];
    return { ok: false, error: 'bad-passphrase' };
  }
}

async function matching(origin) {
  const out = [];
  for (const e of entries) {
    const plain = await decryptEntry(e);
    const match = matchOrigin(plain.origin, origin);
    if (match) out.push({ id: e.id, match, plain });
  }
  // Exact-origin matches first, then same-registrable-domain (RFC 008).
  return out.sort((a, b) => (a.match === 'exact' ? 0 : 1) - (b.match === 'exact' ? 0 : 1));
}

async function probe() {
  const r = { hasStorageApi: typeof chrome.storage !== 'undefined', apis: Object.keys(chrome).sort() };
  r.keyExtractable = vaultKey ? vaultKey.extractable : null;
  if (vaultKey) {
    try { await crypto.subtle.exportKey('raw', vaultKey); r.exportKey = 'succeeded'; }
    catch (e) { r.exportKey = `threw ${e.name}`; }
  }
  try {
    // Smallest valid module: magic + version.
    await WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]));
    r.wasm = 'ok';
  } catch (e) { r.wasm = `blocked: ${e.name}: ${e.message}`; }
  try {
    const w = new Worker(URL.createObjectURL(new Blob(['postMessage(typeof WebAssembly)'], { type: 'text/javascript' })));
    r.worker = await new Promise((res) => { w.onmessage = (ev) => res(`ok (WebAssembly ${ev.data})`); w.onerror = (ev) => res(`error ${ev.message}`); setTimeout(() => res('timeout'), 2000); });
    w.terminate();
  } catch (e) { r.worker = `blocked: ${e.name}: ${e.message}`; }
  r.rejected = rejected;
  return r;
}

// Accept only messages from our own service worker.
function fromOwnServiceWorker(sender) {
  return sender.id === chrome.runtime.id && !sender.tab && sender.url === SW_URL;
}

async function handle(msg, sender) {
  if (msg?.type === MSG.OFF_PROBE) return { ...(await probe()), lastSender: { url: sender.url, origin: sender.origin, id: sender.id, documentId: sender.documentId, hasTab: !!sender.tab } };
  if (!fromOwnServiceWorker(sender)) {
    rejected.push({ type: msg?.type, url: sender.url, origin: sender.origin, hasTab: !!sender.tab, frameId: sender.frameId });
    return { ok: false, error: 'forbidden' };
  }
  if (msg.type === MSG.OFF_UNLOCK) return unlock(msg);
  if (!vaultKey) return { ok: false, locked: true };
  if (msg.type === MSG.OFF_SUGGEST) {
    // No passwords in suggestions.
    return { ok: true, suggestions: (await matching(msg.origin)).map((m) => ({ id: m.id, match: m.match, username: m.plain.username })) };
  }
  if (msg.type === MSG.OFF_FILL) {
    const m = (await matching(msg.origin)).find((x) => x.id === msg.id);
    if (!m) return { ok: false, error: 'no-match' };
    return { ok: true, username: m.plain.username, password: m.plain.password, match: m.match };
  }
  return { ok: false, error: 'unknown' };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Broadcast: content-script and popup messages arrive here too. Only handle ours.
  if (msg?.target !== 'offscreen') {
    if (sender.tab) rejected.push({ type: msg?.type, note: 'untargeted msg from tab seen by offscreen', origin: sender.origin });
    return false;
  }
  handle(msg, sender).then(sendResponse, (e) => sendResponse({ ok: false, error: String(e) }));
  return true;
});
