// Serves the development OAuth client metadata over HTTPS, inside the Docker
// network only. The PDS fetches it to validate the extension's client_id.
import { readFileSync } from "node:fs";
import { createServer } from "node:https";

const tls = { key: readFileSync("/certs/key.pem"), cert: readFileSync("/certs/cert.pem") };
createServer(tls, (req, res) => {
  if (req.url === "/oauth-client-metadata.json") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(readFileSync("/srv/public/oauth-client-metadata.json"));
    return;
  }
  res.writeHead(404).end();
}).listen(443);
