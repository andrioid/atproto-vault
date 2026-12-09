// Writes the production OAuth client metadata into the site, which serves it
// at PRODUCTION_CLIENT_ID (RFC 008). Run once the Chrome Web Store has
// assigned the extension's ID:
//   mise run ext:metadata -- <extension-id>
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { clientMetadata } from "@atproto-vault/atproto";
import { PRODUCTION_CLIENT_ID } from "./production.ts";

/** Chromium extension IDs: 32 letters a to p. */
const EXTENSION_ID = /^[a-p]{32}$/u;

const [extensionId] = process.argv.slice(2);
if (extensionId === undefined || !EXTENSION_ID.test(extensionId)) {
  throw new Error("Usage: mise run ext:metadata -- <extension-id> (32 letters a to p)");
}

const target = fileURLToPath(
  new URL("../../../site/public/oauth-client-metadata.json", import.meta.url),
);
const metadata = clientMetadata({
  clientId: PRODUCTION_CLIENT_ID,
  clientName: "atproto-vault (prototype)",
  clientUri: "https://vault.scrolls.org",
  redirectUris: [`https://${extensionId}.chromiumapp.org/`],
});
await mkdir(dirname(target), { recursive: true });
await writeFile(target, `${JSON.stringify(metadata, undefined, 2)}\n`);
process.stdout.write(`Wrote ${target}\nCommit it; the site serves it at ${PRODUCTION_CLIENT_ID}\n`);
