import type { StoredKeyStore } from "./demo-client.ts";

const hex = (bytes: Uint8Array, shown = 16): string => {
  const head = Array.from(bytes.subarray(0, shown), (byte) => byte.toString(16).padStart(2, "0"));
  return `${head.join("")}${bytes.length > shown ? "…" : ""} (${bytes.length} bytes)`;
};

/** Shows what the stand-in PDS stores: the suite ID, a salt and ciphertext. */
export const describeStored = (stored: readonly StoredKeyStore[]): string =>
  stored.length === 0
    ? "Nothing yet."
    : stored
        .map(({ did, sealed }) =>
          [
            `${did}, org.scrolls.vault.keyStore/self`,
            `  suite:      ${sealed.suite}`,
            `  salt:       ${hex(sealed.salt)}`,
            `  wrappedKey: ${hex(sealed.wrappedKey)}`,
            `  sealedKeys: ${hex(sealed.sealedKeys)}`,
          ].join("\n"),
        )
        .join("\n\n");
