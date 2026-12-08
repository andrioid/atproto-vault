// Offscreen document: owns the OAuth client, the DPoP key and the session, and makes
// all PDS calls. The service worker only drives chrome.identity.launchWebAuthFlow,
// which offscreen documents cannot call.
import { Client } from '@atcute/client'
import {
  CompositeDidDocumentResolver, LocalActorResolver, PlcDidDocumentResolver, XrpcHandleResolver,
} from '@atcute/identity-resolver'
import { OAuthClient } from '@atcute/oauth-node-client'
import { idbStore } from './idb-store.js'

/* global __CONFIG__ */
const cfg = __CONFIG__

const oauth = new OAuthClient({
  metadata: { client_id: cfg.metadata.client_id, redirect_uris: cfg.metadata.redirect_uris, scope: cfg.scope },
  stores: { sessions: idbStore('sessions'), states: idbStore('states') },
  requestLock: (name, fn) => navigator.locks.request(name, fn),
  actorResolver: new LocalActorResolver({
    handleResolver: new XrpcHandleResolver({ serviceUrl: cfg.pdsUrl }),
    didDocumentResolver: new CompositeDidDocumentResolver({
      methods: { plc: new PlcDidDocumentResolver({ apiUrl: cfg.plcUrl }) },
    }),
  }),
})
// SPIKE HACK: atcute's OAuthClient doesn't expose allowHttp, and the dev PDS issuer is http://localhost.
oauth.resolver.protectedResourceResolver.allowHttp = true
oauth.resolver.authorizationServerResolver.allowHttp = true

const handlers = {
  async authorize({ identifier }) {
    const { url } = await oauth.authorize({ target: { type: 'account', identifier }, scope: cfg.scope })
    return { url: url.toString() }
  },
  async callback({ redirectUrl }) {
    const { session } = await oauth.callback(new URL(redirectUrl).searchParams)
    return { did: session.did }
  },
  async spaceRoundTrip({ did }) {
    const session = await oauth.restore(did) // restored from IndexedDB, refreshed if needed
    const rpc = new Client({ handler: session })
    const space = `at:space/${did}/org.scrolls.vault.space/main`
    const out = {}
    const ok = (r) => ({ ok: r.ok, status: r.status, data: r.data })
    out.createSpace = ok(await rpc.post('com.atproto.space.createSpace', {
      input: { spaceType: 'org.scrolls.vault.space', skey: 'main', policy: { $type: 'com.atproto.personalspace.policy' } },
    }))
    out.putRecord = ok(await rpc.post('com.atproto.space.putRecord', {
      input: { space, repo: did, collection: 'org.scrolls.vault.revision', rkey: 'secret1',
        record: { $type: 'org.scrolls.vault.revision', ciphertext: 'FAKE-CIPHERTEXT', createdAt: new Date().toISOString() } },
    }))
    out.getRecord = ok(await rpc.get('com.atproto.space.getRecord', {
      params: { space, repo: did, collection: 'org.scrolls.vault.revision', rkey: 'secret1' },
    }))
    // Out of scope: collection not granted -> expect a scope error.
    out.putOtherCollection = ok(await rpc.post('com.atproto.space.putRecord', {
      input: { space, repo: did, collection: 'org.scrolls.vault.other', rkey: 'x', record: { $type: 'org.scrolls.vault.other' } },
    }))
    // Public repo write was never granted -> expect a scope error.
    out.publicRepoWrite = ok(await rpc.post('com.atproto.repo.createRecord', {
      input: { repo: did, collection: 'org.scrolls.vault.revision', record: { $type: 'org.scrolls.vault.revision' } },
    }))
    const info = await session.getTokenInfo(false)
    out.tokenInfo = { scope: info.scope, expiresAt: info.expiresAt, iss: info.iss }
    const stored = await idbStore('sessions').get(did)
    out.storedSessionShape = { dpopKeyType: typeof stored?.dpopKey, dpopKeyHasD: !!stored?.dpopKey?.d, keys: Object.keys(stored ?? {}) }
    return out
  },
  async refresh({ did }) {
    // Called after the offscreen document was closed and recreated: proves the session
    // survives in IndexedDB, then forces a refresh-token rotation and makes a call.
    const session = await oauth.restore(did, { refresh: false })
    const before = await session.getTokenInfo(false)
    const after = await session.getTokenInfo(true)
    const r = await new Client({ handler: session }).get('com.atproto.space.listSpaces', { params: { spaceType: 'org.scrolls.vault.space', spaceDid: did } })
    return { expiresBefore: before.expiresAt, expiresAfter: after.expiresAt, listSpaces: { status: r.status, n: r.data?.spaces?.length } }
  },
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.target !== 'offscreen') return false
  handlers[msg.type](msg).then(
    (r) => sendResponse({ ok: true, ...r }),
    (e) => sendResponse({ ok: false, error: String(e?.stack ?? e) }),
  )
  return true
})
