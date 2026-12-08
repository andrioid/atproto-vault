// Generates development-only material, all gitignored:
//  - dev/.local/certs: a local CA and a TLS certificate for CLIENT_HOST, which
//    resolves only inside the Docker network. The PDS rejects client_ids on
//    reserved TLDs, so the host sits under the project's own domain.
//  - dev/.local/extension-key.pem: gives the dev extension a stable ID.
//  - dev/client-meta/public/oauth-client-metadata.json: the client metadata.
//  - apps/browser-extension/dev.config.json: read by the extension build.
// Run with `mise run dev:setup`.
import { execFileSync } from "node:child_process";
import { createHash, createPublicKey } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { OAUTH_SCOPE } from "../packages/atproto/src/scope.ts";

const CLIENT_HOST = "dev-client.vault.scrolls.org";
const root = new URL("..", import.meta.url).pathname;
const local = `${root}dev/.local`;
const certs = `${local}/certs`;
const openssl = (...args: readonly string[]): void => {
  execFileSync("openssl", args, { stdio: "pipe" });
};

mkdirSync(certs, { recursive: true });
if (!existsSync(`${certs}/cert.pem`)) {
  openssl(
    "req",
    "-x509",
    "-newkey",
    "ec",
    "-pkeyopt",
    "ec_paramgen_curve:P-256",
    "-nodes",
    "-days",
    "365",
    "-subj",
    "/CN=atproto-vault dev CA",
    "-keyout",
    `${certs}/ca-key.pem`,
    "-out",
    `${certs}/ca.pem`,
  );
  openssl(
    "req",
    "-newkey",
    "ec",
    "-pkeyopt",
    "ec_paramgen_curve:P-256",
    "-nodes",
    "-subj",
    `/CN=${CLIENT_HOST}`,
    "-keyout",
    `${certs}/key.pem`,
    "-out",
    `${certs}/csr.pem`,
  );
  writeFileSync(`${certs}/ext.cnf`, `subjectAltName=DNS:${CLIENT_HOST}\n`);
  openssl(
    "x509",
    "-req",
    "-in",
    `${certs}/csr.pem`,
    "-CA",
    `${certs}/ca.pem`,
    "-CAkey",
    `${certs}/ca-key.pem`,
    "-CAcreateserial",
    "-days",
    "365",
    "-extfile",
    `${certs}/ext.cnf`,
    "-out",
    `${certs}/cert.pem`,
  );
}

const extensionKey = `${local}/extension-key.pem`;
if (!existsSync(extensionKey)) {
  openssl("genpkey", "-algorithm", "RSA", "-pkeyopt", "rsa_keygen_bits:2048", "-out", extensionKey);
}
const spki = createPublicKey(readFileSync(extensionKey)).export({ type: "spki", format: "der" });
// Chromium extension IDs: the first 128 bits of SHA-256(SPKI), hex digits mapped to a-p.
const extensionId = createHash("sha256")
  .update(spki)
  .digest("hex")
  .slice(0, 32)
  .replaceAll(/[\da-f]/gu, (digit) => String.fromCodePoint(97 + Number.parseInt(digit, 16)));
const redirectUri = `https://${extensionId}.chromiumapp.org/`;
const clientId = `https://${CLIENT_HOST}/oauth-client-metadata.json`;

mkdirSync(`${root}dev/client-meta/public`, { recursive: true });
writeFileSync(
  `${root}dev/client-meta/public/oauth-client-metadata.json`,
  `${JSON.stringify(
    {
      client_id: clientId,
      client_name: "atproto-vault (development)",
      client_uri: `https://${CLIENT_HOST}`,
      redirect_uris: [redirectUri],
      scope: OAUTH_SCOPE,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      application_type: "web",
      dpop_bound_access_tokens: true,
    },
    undefined,
    2,
  )}\n`,
);
writeFileSync(
  `${root}apps/browser-extension/dev.config.json`,
  `${JSON.stringify(
    {
      manifestKey: spki.toString("base64"),
      extensionId,
      clientId,
      redirectUri,
      pdsUrl: "http://localhost:2583",
      plcUrl: "http://localhost:2582",
    },
    undefined,
    2,
  )}\n`,
);
process.stdout.write(`extension ${extensionId}\nclient ${clientId}\n`);
