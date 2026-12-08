// End-to-end: load the built extension in Chrome, create a throwaway account on the
// local PDS, run OAuth via chrome.identity.launchWebAuthFlow, drive the PDS consent UI,
// then do a Spaces write/read from the offscreen document.
import { resolve } from 'node:path'
import puppeteer from 'puppeteer-core'

const PDS = 'http://localhost:2583'
const rnd = Math.random().toString(36).slice(2, 8)
const handle = `carol-${rnd}.test`
const password = 'dev-only-pass'
const acct = await (await fetch(`${PDS}/xrpc/com.atproto.server.createAccount`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ handle, email: `${rnd}@example.invalid`, password }),
})).json()
console.log('account', acct.did, handle)

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  headless: !process.env.HEADFUL,
  pipe: true,
  enableExtensions: true,
  args: ['--no-first-run', '--no-default-browser-check'],
})
try {
  const extId = await browser.installExtension(resolve('dist'))
  console.log('installed extension', extId)
  const swTarget = await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().includes(extId))
  const sw = await swTarget.worker()

  // Kick off login; it resolves only after the consent flow completes.
  const loginP = sw.evaluate((id) => self.login(id), acct.did)
  const loginFailed = loginP.then(() => new Promise(() => {}), (e) => { throw e })

  const authTarget = await Promise.race([
    browser.waitForTarget((t) => t.url().startsWith(`${PDS}/oauth/authorize`), { timeout: 20000 }),
    loginFailed,
  ])
  const page = await authTarget.asPage()
  const shot = async (n) => {
    if (process.env.SHOTS) await page.screenshot({ path: `.local/${n}.png` })
  }
  await page.waitForNetworkIdle({ idleTime: 500 }).catch(() => {})
  await shot('1-login')

  // PDS authorization UI: password (identifier pre-filled from login_hint), then consent.
  await page.waitForSelector('input[type=password]', { timeout: 15000 })
  await page.type('input[type=password]', password)
  await page.keyboard.press('Enter')
  const clickButton = async (re) => {
    for (let i = 0; i < 40; i++) {
      for (const b of await page.$$('button')) {
        const t = await b.evaluate((e) => e.textContent?.trim() ?? '')
        if (re.test(t)) {
          await shot('2-consent')
          await b.click()
          return t
        }
      }
      await new Promise((r) => setTimeout(r, 250))
    }
    throw new Error(`no button matching ${re}`)
  }
  console.log('clicked', await clickButton(/^(Accept|Authorize|Allow)/i))

  const login = await loginP
  console.log('login result', login)
  const rt = await sw.evaluate((did) => self.roundTrip(did), login.did)
  console.log(JSON.stringify(rt, null, 2))
  const rf = await sw.evaluate((did) => self.restartOffscreenAndRefresh(did), login.did)
  console.log('after offscreen restart + forced refresh', JSON.stringify(rf))
} finally {
  await browser.close()
}
