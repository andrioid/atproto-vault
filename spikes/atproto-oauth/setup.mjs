// Generates throwaway local material (gitignored, dev-only):
//  - .local/certs: a local CA + TLS cert for HOST, served only inside Docker via a network alias.
//    HOST must have a non-reserved TLD: the PDS rejects client_ids on .test/.example/.invalid/.local.
//    It is under the project's own domain and never resolved publicly.
//  - .local/ext-key.pem: extension signing key -> stable extension ID
//  - client-meta/public/oauth-client-metadata.json with the extension's redirect URI
import { execFileSync } from 'node:child_process'
import { createHash, createPublicKey } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const HOST = 'spike-client.vault.scrolls.org'
const sh = (...a) => execFileSync('openssl', a, { stdio: 'pipe' })
mkdirSync('.local/certs', { recursive: true })
if (!existsSync('.local/certs/host') || readFileSync('.local/certs/host', 'utf8') !== HOST) {
  sh('req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-days', '30',
    '-subj', '/CN=spike-local-ca', '-keyout', '.local/certs/ca-key.pem', '-out', '.local/certs/ca.pem')
  sh('req', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-subj', `/CN=${HOST}`,
    '-keyout', '.local/certs/key.pem', '-out', '.local/certs/csr.pem')
  writeFileSync('.local/certs/ext.cnf', `subjectAltName=DNS:${HOST}\n`)
  sh('x509', '-req', '-in', '.local/certs/csr.pem', '-CA', '.local/certs/ca.pem', '-CAkey', '.local/certs/ca-key.pem',
    '-CAcreateserial', '-days', '30', '-extfile', '.local/certs/ext.cnf', '-out', '.local/certs/cert.pem')
  writeFileSync('.local/certs/host', HOST)
}
if (!existsSync('.local/ext-key.pem')) sh('genpkey', '-algorithm', 'RSA', '-pkeyopt', 'rsa_keygen_bits:2048', '-out', '.local/ext-key.pem')
const der = createPublicKey(readFileSync('.local/ext-key.pem')).export({ type: 'spki', format: 'der' })
const extId = [...createHash('sha256').update(der).digest('hex').slice(0, 32)]
  .map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('')

const scope = 'atproto space:org.scrolls.vault.space?collection=org.scrolls.vault.revision&manage=create'
const metadata = {
  client_id: `https://${HOST}/oauth-client-metadata.json`,
  client_name: 'atproto-vault spike',
  client_uri: `https://${HOST}`,
  // Direct chromiumapp.org redirect: launchWebAuthFlow intercepts it, no bounce page.
  // A Firefox build would add https://<hash>.extensions.allizom.org/ (browser.identity.getRedirectURL()).
  redirect_uris: [`https://${extId}.chromiumapp.org/callback`],
  scope,
  grant_types: ['authorization_code', 'refresh_token'],
  response_types: ['code'],
  token_endpoint_auth_method: 'none',
  application_type: 'web',
  dpop_bound_access_tokens: true,
}
mkdirSync('client-meta/public', { recursive: true })
writeFileSync('client-meta/public/oauth-client-metadata.json', JSON.stringify(metadata, null, 2))
writeFileSync('.local/ext.json', JSON.stringify({ extId, key: der.toString('base64'), scope, metadata }, null, 2))
console.log({ extId, client_id: metadata.client_id })
