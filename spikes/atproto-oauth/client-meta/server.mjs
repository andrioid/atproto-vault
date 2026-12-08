// Serves the OAuth client metadata over HTTPS inside the Docker network only.
import { readFileSync } from 'node:fs'
import { createServer } from 'node:https'
const tls = { key: readFileSync('/certs/key.pem'), cert: readFileSync('/certs/cert.pem') }
createServer(tls, (req, res) => {
  console.log(req.method, req.url)
  if (req.url === '/oauth-client-metadata.json') {
    res.writeHead(200, { 'content-type': 'application/json' })
    return res.end(readFileSync('/srv/public/oauth-client-metadata.json'))
  }
  res.writeHead(404).end()
}).listen(443, () => console.log('client metadata on :443'))
