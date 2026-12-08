// Minimal IndexedDB-backed Store<K, V> for atcute's OAuthClient.
// Offscreen documents only get chrome.runtime, so chrome.storage is unavailable there.
const open = () => new Promise((resolve, reject) => {
  const req = indexedDB.open('oauth-spike', 1)
  req.onupgradeneeded = () => { req.result.createObjectStore('sessions'); req.result.createObjectStore('states') }
  req.onsuccess = () => resolve(req.result)
  req.onerror = () => reject(req.error)
})
const tx = async (name, mode, fn) => {
  const db = await open()
  return new Promise((resolve, reject) => {
    const r = fn(db.transaction(name, mode).objectStore(name))
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}
export const idbStore = (name) => ({
  get: (k) => tx(name, 'readonly', (s) => s.get(k)),
  set: async (k, v) => { await tx(name, 'readwrite', (s) => s.put(v, k)) },
  delete: async (k) => { await tx(name, 'readwrite', (s) => s.delete(k)) },
  clear: async () => { await tx(name, 'readwrite', (s) => s.clear()) },
})
