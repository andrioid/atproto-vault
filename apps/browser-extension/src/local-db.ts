/**
 * The extension's IndexedDB. It holds only data that is safe on disk
 * (RFC 008): the cached key store (ciphertext), the secret key (useless
 * without the master password, RFC 003), the OAuth session sealed under the
 * vault, and the last signed-in DID.
 */
const DB_NAME = "atproto-vault";
const STORES = ["keyStores", "secretKeys", "sessions", "meta"] as const;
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
    const open = indexedDB.open(DB_NAME, 1);
    open.addEventListener("upgradeneeded", () => {
      for (const name of STORES) {
        open.result.createObjectStore(name);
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
