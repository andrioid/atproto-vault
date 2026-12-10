# RFC 008: Client conformance and security requirements

| Field    | Value      |
|----------|------------|
| Status   | Stub       |
| Created  | 2026-12-07 |
| Requires | 001       |

## Scope

Normative client requirements, the conformance test-suite, test vectors, extension isolation (no decrypted keys in content scripts, origin-checked autofill), and the rule that test-only cryptography must be excluded from production.

## Decisions

Browser extension:

- On Chromium, decrypted keys are held only in an offscreen document. They
  never reach content scripts or page contexts. The service worker does not
  hold keys, because the browser can stop it at any time. (SEC-07, BEX-03)
- On Firefox, the unlocked vault key is a non-extractable `CryptoKey` held in
  `storage.session`. Firefox keeps that storage in memory, never writes it to
  disk and clears it when the browser closes. Content scripts cannot reach
  it. The background script holds no state: it reads the key for each
  request and may unload. Firefox has no offscreen API and unloads background
  scripts after about 30 seconds idle, and nothing reliably keeps them alive.
  Idle auto-lock removes the key from `storage.session` explicitly, because an
  unloading background no longer locks anything. (SEC-07, BEX-03, PLT-01)
- On Firefox, every extension page (popup or sidebar) can read
  `storage.session`. That is a wider trusted area than Chromium's single
  offscreen document, so every listener must check the sender.
- Only the service worker and the extension's unlock UI may message the key
  holder. The key holder accepts a message only if `sender.id` is the
  extension's own ID, `sender.url` exactly matches an allowlist (the service
  worker and the unlock page), `sender.origin` is the extension's own origin,
  and a page sender has `frameId` 0. The `frameId` check matters because any
  website can embed a web-accessible extension page in an iframe. Chromium
  sets no `sender.origin` for the service worker, so the origin is checked
  only when present; the exact URL match already pins the extension's
  origin. The master
  password goes straight from the unlock page to the key holder and never
  passes through the service worker. `runtime.sendMessage` reaches every
  extension context, content scripts can reach the key holder directly, and
  every listener must check the sender. (SEC-07)
- The browser-supplied sender is attached to each message where it enters the
  extension, and handlers use only that sender. A frame's URL comes from the
  browser (`webNavigation.getFrame`), never from the message. (SEC-07, BEX-01)
- A page's origin is taken from `sender.origin`, never from the message body.
  Extension pages and content scripts are told apart by `sender.origin`, not
  by `sender.tab`. (BEX-01)
- The extension's content security policy allows `'wasm-unsafe-eval'`, which
  WASM key derivation such as Argon2id needs. The offscreen document is created
  with the `WORKERS` reason, on the basis that key derivation runs in a Worker.
  Chromium allows one offscreen document per extension, so the key holder also
  handles clipboard access.
- Secrets and key material are never written to `storage.local` or any other
  disk-backed storage. Deleting from Chromium's `storage.local` does not erase
  the data on disk. Every piece of extension state declares where it may be
  stored (memory, session or disk), and key material is declared memory or
  session only. (SEC-01, SEC-07)
- A credential is offered for a page based on how its saved origin matches the
  page. Exact-origin matches are offered first. Matches on the same registrable
  domain (a subdomain, or the parent domain) are offered too, ranked below
  exact matches. Scheme and port must always match exactly. A credential saved
  on `https` is never offered on `http`. (BEX-01)
- Registrable domains come from a bundled, pinned copy of the Public Suffix
  List with its private section included, so hosts such as `*.github.io` count
  as separate sites. A maintained exclusion list keeps registrable-domain
  matching off for hosts that serve user content under a shared domain. The
  list is updated with releases. (BEX-01)
- Every frame is matched on its own origin. A cross-origin iframe gets a
  credential only if the iframe's origin matches it. Sandboxed and
  opaque-origin frames are never filled. (BEX-01)
- Just before filling, the extension re-checks that the target is in the
  active tab of the focused window, and that the frame still holds the same
  document (`documentId`) at the same URL. If anything changed, the fill is
  dropped. (BEX-01, SEC-07)
- In milestone 1 the extension injects no UI into pages. The user picks a
  credential in the toolbar popup or uses a keyboard shortcut. Any later inline
  UI must be an extension-origin iframe inside a closed shadow root, shown in
  the top layer, closed when the page makes itself transparent (to defend
  against clickjacking), and given only the data it displays. (SEC-07)
- A credential is filled only when the user acts, by choosing a suggestion or
  using a shortcut. Nothing is filled when a page loads. Synthetic events
  (`isTrusted` false) never trigger a fill. (BEX-01, SEC-07)
- The extension has no standing access to websites. It uses `activeTab`: the
  browser grants access to the current tab only when the user clicks the
  toolbar icon or presses the shortcut, and the fill script is injected then
  (`scripting.executeScript`). The install prompt shows no "read and change
  all your data on all websites" warning. In exchange, the extension can't
  fill logins inside cross-origin iframes, offer to save a login after
  sign-in, or badge sites with saved logins. Asking for broader access as an
  optional permission stays possible later. (BEX-01, SEC-07)
- Only the top frame is filled. The page's URL comes from the browser
  (`tabs.get`), never from the page. The service worker probes the frame for
  its `documentId`, asks the key holder for the credential, and injects the
  fill into that `documentId` only. The fill script checks that the URL is
  unchanged and that the document doesn't have an opaque origin. The key
  holder releases a credential for filling only if it matches the page URL,
  and only to the service worker. The username and password pass through the
  service worker during a fill; it keeps no copy. (BEX-01, SEC-07)
- The fill shortcut fills directly only when exactly one saved login matches
  the page's exact origin. Otherwise it opens the popup, which lists the
  matching logins first, so the user chooses. (BEX-01)

First run (browser extension):

- Setup starts with ATProto sign-in. The extension then looks on the user's
  PDS for an existing account key store. If it finds none, it creates the
  master password and secret key and shows the offline backup (REC-01). If it
  finds one, it asks for the master password and secret key, or offers
  enrollment from another device (REC-02). New and returning users go through
  the same flow (UX-01).
- Creating the account also creates the user's first personal vault, so a
  new user lands in an empty vault, ready to add logins. There is no separate
  "create vault" step on first run.
- In milestone 1, users list, search, add and edit logins in the toolbar
  popup. A full-page view may come later. The site's demo reuses the popup UI
  and grows with it.

ATProto session (browser extension):

- The extension is a public OAuth client. Its client metadata is hosted under
  `vault.scrolls.org`, and its redirect URIs are the browser's extension
  redirect URLs (`https://<id>.chromiumapp.org/` on Chromium,
  `https://<id>.extensions.allizom.org/` on Firefox). There is no
  confidential-client backend (ARC-01).
- Production client ID: `https://vault.scrolls.org/oauth-client-metadata.json`.
  The Chrome Web Store assigns the extension's ID, so the metadata (with its
  `chromiumapp.org` redirect URI) is generated and published only after the
  first upload. Development builds pin their own ID with a manifest key and
  use the local client metadata server.
- Until the store listing exists, testers sideload a preview build: the
  production build with a manifest key that pins its ID, which the published
  metadata lists as a second redirect URI. Only the public key is kept;
  loading unpacked doesn't need the private one. Anyone can load an unpacked
  extension with the same key, but only into their own browser, where an
  unpacked extension of their choosing could do worse anyway.
- The extension resolves handles itself, with no resolver service of ours:
  DNS `_atproto` TXT records over DNS-over-HTTPS (Cloudflare,
  `cloudflare-dns.com`) raced against HTTPS `/.well-known/atproto-did`. DIDs
  resolve through `plc.directory` or `did:web`. Cloudflare sees which handles
  are looked up and when. The well-known lookup needs the handle's host to
  allow cross-origin requests; when it doesn't, the DNS method still works.
- The client requests only `space:` scopes limited to the vault's space type
  and collections, never public repository writes.
- The service worker only starts the authorization flow
  (`identity.launchWebAuthFlow`, which the offscreen document cannot call).
  The OAuth session, its DPoP key and its tokens live in the key holder on
  Chromium and in the background script on Firefox.
- The OAuth session never unlocks anything (SEC-02). Between browser
  restarts it is stored only encrypted, under a key derived from the unlocked
  key store, so disk holds no plaintext tokens or DPoP key. The client also
  caches the key store itself (ciphertext) locally, so unlocking doesn't need
  the PDS. Sync runs only while the vault is unlocked. OAuth sign-in is needed
  on a device's first use and when the session expires; until then the vault
  stays usable offline (SYN-01): logins are read from and saved to a local
  cache, which syncs with the PDS (RFC 005).
- The secret key is stored on the enrolled device (RFC 003), so after the
  first unlock a device asks only for the master password.
- The reference implementation uses atcute (`@atcute/*`) as its ATProto
  client library.

Accepted risks (prototype):

- **Extractable DPoP key.** atcute generates the DPoP private key as
  extractable and handles it as a JWK, which includes the private part. At
  rest it is encrypted under the vault (see above), but while the vault is
  unlocked it sits in the key holder's memory, where code running in the
  extension could copy it and use the ATProto session elsewhere until it
  expires. With it, an attacker could withhold, delete or replay ciphertext,
  but could not read or forge vault content (SEC-01, SEC-02, SEC-03). This is
  accepted while prototyping. Revisit it before any recommendation for real
  use (SEC-09), and consider raising CryptoKey-backed DPoP keys with atcute.

## Open questions

- The exclusion list for hosts that serve user content under a shared
  domain isn't built yet. Until it is, only the Public Suffix List (with its
  private section) separates sites. The reference client pins the list
  through an exact tldts version.
- The fill shortcut can't be exercised by the automated tests: headless
  Chrome can't press extension shortcuts or click the toolbar icon. The
  end-to-end test fills from the popup, using the development build's
  localhost access in place of the `activeTab` grant.

- Whether `storage.session` contents can reach disk through swap or crash
  dumps on Firefox. A clean close was tested; crashes and swap were not.
- **Detecting screen lock.** Firefox's `idle` API never reports `locked`, so
  Firefox relies on the idle period and browser close (RFC 003). Whether
  Chromium reports `locked` on Linux is not confirmed.
- Whether Chrome Web Store review accepts the `WORKERS` offscreen reason for a
  long-lived key holder. No published policy covers this.
- How long a public client's ATProto OAuth session lasts. Reported to be at
  most two weeks; this is not yet checked against the spec.

- Conformance levels: core-only clients versus full clients.
- Format and publication of test vectors.
