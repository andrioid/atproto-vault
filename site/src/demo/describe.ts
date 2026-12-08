import type { StoredAccount } from "./demo-client.ts";

const hex = (bytes: Uint8Array, shown = 16): string => {
  const head = Array.from(bytes.subarray(0, shown), (byte) => byte.toString(16).padStart(2, "0"));
  return `${head.join("")}${bytes.length > shown ? "…" : ""} (${bytes.length} bytes)`;
};

const describeAccount = ({ did, keyStore, vaults }: StoredAccount): string =>
  [
    did,
    `  org.scrolls.vault.account/self`,
    `    keyStore/self  suite ${keyStore.suite}`,
    `      salt:       ${hex(keyStore.salt)}`,
    `      wrappedKey: ${hex(keyStore.wrappedKey)}`,
    `      sealedKeys: ${hex(keyStore.sealedKeys)}`,
    ...vaults.flatMap(({ uri, revisions }) => [
      `  ${uri.replace(`at:space/${did}/`, "")}`,
      `    keyEnvelope/${did}  (the vault key, encrypted to your ML-KEM-1024 key)`,
      ...revisions.flatMap((revision) => [
        `    revision/${revision.sealed.id.slice(0, 12)}…`,
        `      secret: ${revision.secret}, parents: ${revision.parents.length}`,
        `      ciphertext: ${hex(revision.sealed.ciphertext)}`,
        `      signature:  ${hex(revision.sealed.signature, 8)}`,
      ]),
    ]),
  ].join("\n");

/** Shows what the stand-in PDS stores: IDs, sizes and ciphertext. */
export const describeStored = (stored: readonly StoredAccount[]): string =>
  stored.length === 0
    ? "Nothing yet."
    : stored.map((account) => describeAccount(account)).join("\n\n");
