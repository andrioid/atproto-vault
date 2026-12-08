// Background (event page on MV3, persistent page on MV2) as a candidate key holder.
// TEST-ONLY CRYPTO: PBKDF2 stands in for Argon2id. Dummy data only.
const BOOT = crypto.randomUUID();
const BOOT_AT = Date.now();
const MV = browser.runtime.getManifest().manifest_version;
let vaultKey = null; // CryptoKey, extractable: false
let probeCt = null;  // { iv, ct } encrypted under vaultKey, to prove a key still works
let lastActivity = BOOT_AT;
const ports = new Set();
const timers = [];

const enc = new TextEncoder();
const touch = () => { lastActivity = Date.now(); };

browser.storage.local.set({ [`boot:${BOOT}`]: { at: BOOT_AT, mv: MV } });

// Fires just before Firefox unloads a non-persistent background.
browser.runtime.onSuspend.addListener(() => {
  browser.storage.local.set({ [`suspend:${BOOT}`]: { at: Date.now(), lastActivity, idleMs: Date.now() - lastActivity, ports: ports.size, unlocked: !!vaultKey } });
});

// Registered at top level so idle/lock events wake the page (BEX-03).
browser.idle.onStateChanged.addListener((state) => {
  if (state === 'idle' || state === 'locked') { vaultKey = null; browser.storage.local.set({ [`lock:${BOOT}`]: { state, at: Date.now() } }); }
});

async function deriveKey(passphrase, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 }, base,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function canDecrypt(key, box) {
  try { await crypto.subtle.decrypt({ name: 'AES-GCM', iv: box.iv }, key, box.ct); return true; } catch { return false; }
}

const handlers = {
  status: async () => ({ boot: BOOT, bootAt: BOOT_AT, mv: MV, unlocked: !!vaultKey, ports: ports.size, idleMs: Date.now() - lastActivity }),
  unlock: async ({ passphrase }) => {
    vaultKey = await deriveKey(passphrase, new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    probeCt = { iv, ct: new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, vaultKey, enc.encode('dummy'))) };
    return { ok: true, boot: BOOT };
  },
  // Pending event: answer only after ms.
  hold: ({ ms }) => new Promise((r) => setTimeout(() => r({ ok: true, boot: BOOT }), ms)),
  // Timers as keep-alive: plain setInterval, or setInterval that calls an extension API.
  timer: ({ api }) => {
    timers.push(setInterval(() => { if (api) browser.runtime.getPlatformInfo(); }, 1000));
    return { ok: true };
  },
  // storage.session as key store.
  sessionPutKey: async () => {
    const out = {};
    try { await browser.storage.session.set({ cryptoKey: vaultKey }); out.setCryptoKey = 'ok'; }
    catch (e) { out.setCryptoKey = `threw ${e.name}: ${e.message}`; }
    const got = (await browser.storage.session.get('cryptoKey')).cryptoKey;
    out.gotType = Object.prototype.toString.call(got);
    out.gotIsCryptoKey = got instanceof CryptoKey;
    out.gotJson = JSON.stringify(got);
    if (got instanceof CryptoKey) out.gotKeyDecrypts = await canDecrypt(got, probeCt);
    try { await browser.storage.session.set({ bytes: new Uint8Array([1, 2, 3]) }); out.bytes = Object.prototype.toString.call((await browser.storage.session.get('bytes')).bytes); }
    catch (e) { out.bytes = `threw ${e.message}`; }
    await browser.storage.session.set({ probeCt });
    return out;
  },
  sessionCheckKey: async () => {
    const { cryptoKey, probeCt: box } = await browser.storage.session.get(['cryptoKey', 'probeCt']);
    return { boot: BOOT, present: cryptoKey !== undefined, isCryptoKey: cryptoKey instanceof CryptoKey, decrypts: cryptoKey instanceof CryptoKey && box ? await canDecrypt(cryptoKey, box) : null };
  },
  sessionSet: async ({ items }) => { await browser.storage.session.set(items); return { ok: true }; },
  setAccessLevel: async ({ level }) => {
    try { await browser.storage.session.setAccessLevel({ accessLevel: level }); return { ok: true }; }
    catch (e) { return { ok: false, error: e.message }; }
  },
  idleQuery: async () => ({ state: await browser.idle.queryState(15) }),
};

browser.runtime.onMessage.addListener((msg, sender) => {
  touch();
  if (sender.id !== browser.runtime.id) return undefined;
  const h = handlers[msg?.type];
  return h ? Promise.resolve(h(msg)).finally(touch) : undefined;
});

browser.runtime.onConnect.addListener((port) => {
  touch();
  ports.add(port);
  port.onMessage.addListener(() => { touch(); port.postMessage({ boot: BOOT }); });
  port.onDisconnect.addListener(() => { ports.delete(port); touch(); });
});
