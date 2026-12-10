// Writes the production OAuth client metadata into the site, which serves it
// at PRODUCTION_CLIENT_ID (RFC 008). It always allows the preview build's ID;
// add the Chrome Web Store's ID once the store has assigned it:
//   mise run ext:metadata [-- <store-extension-id>]
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { clientMetadata } from "@atproto-vault/atproto";
import { PREVIEW_EXTENSION_ID, PRODUCTION_CLIENT_ID } from "./production.ts";

/** Chromium extension IDs: 32 letters a to p. */
const EXTENSION_ID = /^[a-p]{32}$/u;

const storeIds = process.argv.slice(2);
if (!storeIds.every((id) => EXTENSION_ID.test(id))) {
  throw new Error("Usage: mise run ext:metadata [-- <extension-id>] (32 letters a to p)");
}
const extensionIds = [...new Set([PREVIEW_EXTENSION_ID, ...storeIds])];

const target = fileURLToPath(
  new URL("../../../site/public/oauth-client-metadata.json", import.meta.url),
);
const metadata = clientMetadata({
  clientId: PRODUCTION_CLIENT_ID,
  clientName: "atproto-vault (prototype)",
  clientUri: "https://vault.scrolls.org",
  redirectUris: extensionIds.map((id) => `https://${id}.chromiumapp.org/`),
});
await mkdir(dirname(target), { recursive: true });
await writeFile(target, `${JSON.stringify(metadata, undefined, 2)}\n`);
process.stdout.write(`Wrote ${target}\nCommit it; the site serves it at ${PRODUCTION_CLIENT_ID}\n`);
