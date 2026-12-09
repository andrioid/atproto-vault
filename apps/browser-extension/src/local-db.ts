/**
 * The extension's IndexedDB. It holds only data that is safe on disk
 * (RFC 008): the cached key store (ciphertext), the secret key (useless
 * without the master password, RFC 003), the OAuth session sealed under the
 * vault, the last signed-in DID, and cached vaults (revisions as stored on
 * the PDS: encrypted and signed, RFC 005).
 */
const DB_NAME = "atproto-vault";
const DB_VERSION = 2;
const STORES = ["keyStores", "secretKeys", "sessions", "meta", "vaults"] as const;
export type StoreName = (typeof STORES)[number];

const request = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.addEventListener("success", () => {
      resolve(req.result);
    });
    req.addEventListener("error", () => {
      reject(req.error ?? new Error("IndexedDB request failed"));
    });
  });

let opened: Promise<IDBDatabase> | undefined;

const database = (): Promise<IDBDatabase> => {
  opened ??= new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, DB_VERSION);
    open.addEventListener("upgradeneeded", () => {
      for (const name of STORES) {
        if (!open.result.objectStoreNames.contains(name)) {
          open.result.createObjectStore(name);
        }
      }
    });
    open.addEventListener("success", () => {
      resolve(open.result);
    });
    open.addEventListener("error", () => {
      reject(open.error ?? new Error("IndexedDB open failed"));
    });
  });
  return opened;
};

export const dbGet = async (store: StoreName, key: string): Promise<unknown> => {
  const db = await database();
  return request<unknown>(db.transaction(store, "readonly").objectStore(store).get(key));
};

export const dbSet = async (store: StoreName, key: string, value: unknown): Promise<void> => {
  const db = await database();
  await request(db.transaction(store, "readwrite").objectStore(store).put(value, key));
};

export const dbDelete = async (store: StoreName, key: string): Promise<void> => {
  const db = await database();
  await request(db.transaction(store, "readwrite").objectStore(store).delete(key));
};

export const dbGetAll = async (store: StoreName): Promise<unknown[]> => {
  const db = await database();
  return request<unknown[]>(db.transaction(store, "readonly").objectStore(store).getAll());
};
