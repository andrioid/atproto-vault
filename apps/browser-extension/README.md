# @atproto-vault/browser-extension

The reference browser extension for Chromium and Firefox (PLT-01). One
Manifest V3 build serves both browsers. Chromium runs `background.js` as a
service worker and Firefox as a background script.

Prototype only: never use it with real secrets (SEC-08, SEC-09).

```sh
mise run ext:build   # bundles into apps/browser-extension/dist
```

Load `dist/` unpacked: at `chrome://extensions` with developer mode on, or at
`about:debugging` in Firefox ("Load Temporary Add-on", then pick
`manifest.json`).

| File | Role (RFC 008) |
|---|---|
| `src/background.ts` | Relay, authorization flow and auto-lock. Holds no secrets. |
| `src/popup.ts` | Unlock, search and fill UI. |

The Chromium key holder (an offscreen document) arrives with unlock.
