// Local PLC directory with an in-memory database, for development only.
// Mirrors @atproto/dev-env's TestPlc: DID documents are rendered as Multikeys
// (like plc.directory) and everything else is served by @did-plc/server.
import { validateOperationLog } from "@did-plc/lib";
import * as plc from "@did-plc/server";
import express from "express";

const port = Number(process.env.PORT ?? 2582);
const server = plc.PlcServer.create({ db: plc.Database.mock(), port });
const app = express();
app.get("/:did", async (req, res, next) => {
  try {
    const log = await server.ctx.db.opsForDid(req.params.did);
    if (log.length === 0) return next();
    const d = await validateOperationLog(req.params.did, log);
    if (!d) return next();
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.type("application/did+ld+json").send(
      JSON.stringify({
        "@context": ["https://www.w3.org/ns/did/v1", "https://w3id.org/security/multikey/v1"],
        id: d.did,
        alsoKnownAs: d.alsoKnownAs,
        verificationMethod: Object.entries(d.verificationMethods).map(([id, k]) => ({
          id: `#${id}`,
          type: "Multikey",
          controller: d.did,
          publicKeyMultibase: k.slice("did:key:".length),
        })),
        service: Object.entries(d.services).map(([id, s]) => ({
          id: `#${id}`,
          type: s.type,
          serviceEndpoint: s.endpoint,
        })),
      }),
    );
  } catch (err) {
    next(err);
  }
});
app.use(server.app);
app.listen(port, () => console.log(`local PLC listening on :${port}`));
