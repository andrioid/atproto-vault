# Spikes

Throwaway experiments that inform the RFCs. They are not part of the reference
implementation. They are not npm workspace members, and lint and format skip
them.

- **Test-only crypto and dummy data.** Never use these with real secrets
  (SEC-08).
- **Local only.** They run against a local PLC and PDS, never public ATProto
  infrastructure.
- **Findings live in the RFCs.** This code is kept as a reference for how they
  were obtained.

| Spike | What it tests | Findings |
|---|---|---|
| `offscreen-keys/` | Chromium offscreen document as the vault key holder | RFC 008 |
| `firefox-keys/` | Firefox key holder: background unload, keep-alive, `storage.session`, MV2 | RFC 008 |
| `atproto-oauth/` | Local PLC and PDS, extension OAuth with atcute, Spaces | RFC 001 §10, RFC 005, RFC 008 |

## Re-running

`offscreen-keys/` needs Google Chrome:

```sh
cd spikes/offscreen-keys
npm install --no-workspaces
node verify.mjs                       # about 60 s
SKIP_NATURAL_IDLE=1 node verify.mjs   # skips the 40 s idle wait
```

`firefox-keys/` downloads its own Firefox:

```sh
cd spikes/firefox-keys
npm install --no-workspaces
npx @puppeteer/browsers install firefox@stable --path .browsers
node verify.mjs                       # about 2 min
SKIP_NATURAL_IDLE=1 node verify.mjs   # skips the 30 s idle wait
```

`atproto-oauth/` needs Docker and Google Chrome:

```sh
cd spikes/atproto-oauth
npm install --no-workspaces
node setup.mjs                # local CA, extension key, client metadata (in .local/)
docker compose up -d --build  # PLC, PDS 0.6.0, client-metadata host
node spaces-smoke.mjs         # Spaces write/read with password sessions
node build.mjs && node e2e.mjs
docker compose down
```
