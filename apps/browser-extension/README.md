# @atproto-vault/browser-extension

The reference browser extension (PLT-01). Prototype only: never use it with
real secrets (SEC-08, SEC-09).

Chromium works today: sign in with ATProto OAuth, create a vault (shows the
secret key once), lock and unlock, add and edit logins, fill them into pages,
and use the vault offline with sync. Firefox needs its own key holder
(`storage.session`, RFC 008), which isn't built yet.

## Development

```sh
mise run dev:up      # local PLC, PDS and OAuth client metadata (Docker)
mise run ext:build   # dev build into dist/, using dev.config.json from dev:setup
mise run test:e2e    # signs in, creates, locks and unlocks in headless Chrome
```

Load `dist/` unpacked at `chrome://extensions` (developer mode). Sign in with
a handle on the local PDS, such as one created with
`com.atproto.server.createAccount` on `http://localhost:2583`.

Without `dev.config.json`, `ext:build` makes a production build.

## Publishing (Chrome Web Store)

The production client ID is `https://vault.scrolls.org/oauth-client-metadata.json`
(RFC 008). Its redirect URI needs the extension ID, which the store assigns.

1. `mise run ext:package` builds into `dist-production/` and writes
   `atproto-vault-<version>.zip`.
2. Upload the zip to the Chrome Web Store and note the extension ID.
3. `mise run ext:metadata -- <extension-id>` writes
   `site/public/oauth-client-metadata.json`. Commit it; the site deploys it.

Sign-in fails until step 3 is live. Later releases repeat steps 1 and 2 only.

## Files

| File | Role (RFC 008) |
|---|---|
| `src/background.ts` | Service worker: authorization flow, relay to the key holder, auto-lock. Holds no secrets. |
| `src/offscreen.ts` | Chromium key holder: unlocked keys and the ATProto session, in memory. Closing it locks. |
| `src/popup.ts` | Sign-in, create and unlock UI. Sends the master password straight to the key holder. |
| `src/messages.ts` | Message types, reply validation and sender checks. |
| `src/vault-storage.ts`, `src/local-db.ts` | IndexedDB: cached key store, secret key, sealed OAuth session. |
