// Spaces smoke test against the local PDS using legacy password sessions.
// Plain fetch, no SDK. Run: node spaces-smoke.mjs
const PDS = process.env.PDS_URL ?? 'http://localhost:2583'
const rnd = Math.random().toString(36).slice(2, 8)

async function xrpc(method, nsid, { token, body, params } = {}) {
  const qs = params ? '?' + new URLSearchParams(params) : ''
  const res = await fetch(`${PDS}/xrpc/${nsid}${qs}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let json; try { json = JSON.parse(text) } catch { json = text }
  return { status: res.status, json }
}
const show = (label, r) => console.log(`${label}: ${r.status}`, JSON.stringify(r.json).slice(0, 300))

async function account(name) {
  const r = await xrpc('POST', 'com.atproto.server.createAccount', {
    body: { handle: `${name}-${rnd}.test`, email: `${name}-${rnd}@example.invalid`, password: 'dev-only-pass' },
  })
  if (r.status !== 200) throw new Error(JSON.stringify(r.json))
  return r.json
}

const alice = await account('alice')
const bob = await account('bob')
console.log('alice', alice.did, 'bob', bob.did)

// 1. App-password sessions vs Spaces
const ap = await xrpc('POST', 'com.atproto.server.createAppPassword', { token: alice.accessJwt, body: { name: 'spike' } })
const apSession = await xrpc('POST', 'com.atproto.server.createSession', { body: { identifier: alice.did, password: ap.json.password } })
const space = `at:space/${alice.did}/org.scrolls.vault.space/main`
show('createSpace with app password', await xrpc('POST', 'com.atproto.space.createSpace', {
  token: apSession.json.accessJwt, body: { spaceType: 'org.scrolls.vault.space', skey: 'main', policy: { $type: 'com.atproto.personalspace.policy' } },
}))

// 2. Full-access password session
show('createSpace (full session)', await xrpc('POST', 'com.atproto.space.createSpace', {
  token: alice.accessJwt, body: { spaceType: 'org.scrolls.vault.space', skey: 'main', policy: { $type: 'com.atproto.personalspace.policy' } },
}))
show('getSpace', await xrpc('GET', 'com.atproto.space.getSpace', { token: alice.accessJwt, params: { space } }))
const record = { $type: 'org.scrolls.vault.revision', ciphertext: { $bytes: Buffer.from('not-really-encrypted').toString('base64') }, createdAt: new Date().toISOString() }
show('putRecord', await xrpc('POST', 'com.atproto.space.putRecord', {
  token: alice.accessJwt, body: { space, repo: alice.did, collection: 'org.scrolls.vault.revision', rkey: 'secret1', record },
}))
show('putRecord again (overwrite, no swap param exists)', await xrpc('POST', 'com.atproto.space.putRecord', {
  token: alice.accessJwt, body: { space, repo: alice.did, collection: 'org.scrolls.vault.revision', rkey: 'secret1', record: { ...record, createdAt: new Date().toISOString() } },
}))
show('putRecord with swapRecord (unknown field)', await xrpc('POST', 'com.atproto.space.putRecord', {
  token: alice.accessJwt, body: { space, repo: alice.did, collection: 'org.scrolls.vault.revision', rkey: 'secret1', swapRecord: 'bafyreigarbage', record },
}))
show('getRecord (alice)', await xrpc('GET', 'com.atproto.space.getRecord', {
  token: alice.accessJwt, params: { space, repo: alice.did, collection: 'org.scrolls.vault.revision', rkey: 'secret1' },
}))
show('listRecords (alice)', await xrpc('GET', 'com.atproto.space.listRecords', { token: alice.accessJwt, params: { space, repo: alice.did } }))
show('getRecord unauthenticated', await xrpc('GET', 'com.atproto.space.getRecord', {
  params: { space, repo: alice.did, collection: 'org.scrolls.vault.revision', rkey: 'secret1' },
}))
show('getRecord as bob', await xrpc('GET', 'com.atproto.space.getRecord', {
  token: bob.accessJwt, params: { space, repo: alice.did, collection: 'org.scrolls.vault.revision', rkey: 'secret1' },
}))
show('public repo getRecord for same path', await xrpc('GET', 'com.atproto.repo.getRecord', {
  params: { repo: alice.did, collection: 'org.scrolls.vault.revision', rkey: 'secret1' },
}))
show('listSpaces (alice)', await xrpc('GET', 'com.atproto.space.listSpaces', { token: alice.accessJwt }))
const big = 'A'.repeat(1_100_000)
show('putRecord >1MiB', await xrpc('POST', 'com.atproto.space.putRecord', {
  token: alice.accessJwt, body: { space, repo: alice.did, collection: 'org.scrolls.vault.revision', rkey: 'big', record: { ...record, pad: big } },
}))
show('DID doc', { status: 200, json: (await (await fetch(`http://localhost:2582/${alice.did}`)).json()).verificationMethod })
