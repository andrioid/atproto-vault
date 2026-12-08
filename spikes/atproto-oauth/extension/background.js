// MV3 service worker: no keys, no tokens. It opens the offscreen document and runs
// launchWebAuthFlow, then hands the redirect URL to the offscreen document.
async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument()) return
  await chrome.offscreen.createDocument({
    url: 'offscreen.html', reasons: ['WORKERS'], justification: 'holds session and vault keys',
  })
}
const toOffscreen = async (msg) => {
  await ensureOffscreen()
  const r = await chrome.runtime.sendMessage({ target: 'offscreen', ...msg })
  if (!r?.ok) throw new Error(r?.error ?? 'no response from offscreen')
  return r
}

self.login = async (identifier) => {
  const { url } = await toOffscreen({ type: 'authorize', identifier })
  const redirectUrl = await chrome.identity.launchWebAuthFlow({ url, interactive: true })
  const { did } = await toOffscreen({ type: 'callback', redirectUrl })
  return { did, redirectUrl: redirectUrl.replace(/code=[^&]+/, 'code=REDACTED') }
}
self.roundTrip = async (did) => toOffscreen({ type: 'spaceRoundTrip', did })
self.restartOffscreenAndRefresh = async (did) => {
  await chrome.offscreen.closeDocument()
  return toOffscreen({ type: 'refresh', did })
}
