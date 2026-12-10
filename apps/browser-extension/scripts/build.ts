// Bundles the extension, which loads unpacked in Chromium.
//
//   node scripts/build.ts               development build into dist/ if
//                                       dev.config.json exists, else production
//   node scripts/build.ts --production  production build into dist-production/
//   node scripts/build.ts --preview     production build with a fixed ID, for
//                                       sideloading, into dist-preview/
//
// A development build (dev.config.json from `mise run dev:setup`) targets the
// local PDS: it pins the extension ID with a manifest key, allows the local
// http: PDS, and grants host access to localhost. A production build uses
// scripts/production.ts and has no manifest key: the Chrome Web Store assigns
// the ID. A preview build is a production build whose manifest key pins the
// ID, so testers can load it unpacked and sign in before the store listing
// exists.
import { existsSync } from "node:fs";
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { VaultConfig } from "../src/config.ts";
import { PREVIEW_MANIFEST_KEY, PRODUCTION_CONFIG } from "./production.ts";

interface DevConfig {
  readonly manifestKey: string;
  readonly clientId: string;
  readonly pdsUrl: string;
  readonly plcUrl: string;
}

const root = fileURLToPath(new URL("..", import.meta.url));
const preview = process.argv.includes("--preview");
const production = preview || process.argv.includes("--production");
const outdirName = production ? "dist-production" : "dist";
const outdir = `${root}${preview ? "dist-preview" : outdirName}`;
const devConfigPath = `${root}dev.config.json`;

const parseDevConfig = (text: string): DevConfig => {
  const parsed: unknown = JSON.parse(text);
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("manifestKey" in parsed) ||
    typeof parsed.manifestKey !== "string" ||
    !("clientId" in parsed) ||
    typeof parsed.clientId !== "string" ||
    !("pdsUrl" in parsed) ||
    typeof parsed.pdsUrl !== "string" ||
    !("plcUrl" in parsed) ||
    typeof parsed.plcUrl !== "string"
  ) {
    throw new Error("dev.config.json is malformed; rerun `mise run dev:setup`");
  }
  return {
    manifestKey: parsed.manifestKey,
    clientId: parsed.clientId,
    pdsUrl: parsed.pdsUrl,
    plcUrl: parsed.plcUrl,
  };
};

const dev =
  !production && existsSync(devConfigPath)
    ? parseDevConfig(await readFile(devConfigPath, "utf8"))
    : undefined;

const config: VaultConfig =
  dev === undefined
    ? PRODUCTION_CONFIG
    : {
        clientId: dev.clientId,
        plcUrl: dev.plcUrl,
        handles: { method: "xrpc", serviceUrl: dev.pdsUrl },
        allowHttpForDevelopment: true,
      };

await rm(outdir, { recursive: true, force: true });
await build({
  absWorkingDir: root,
  entryPoints: ["src/background.ts", "src/offscreen.ts", "src/popup.ts"],
  outdir,
  bundle: true,
  format: "esm",
  target: ["chrome120"],
  sourcemap: true,
  logLevel: "warning",
  define: { VAULT_CONFIG: JSON.stringify(config) },
});
await cp(`${root}static`, outdir, { recursive: true });

const manifestText = await readFile(`${root}static/manifest.json`, "utf8");
const manifest: unknown = JSON.parse(manifestText);
if (typeof manifest !== "object" || manifest === null) {
  throw new Error("static/manifest.json is malformed");
}
const devManifest =
  dev === undefined
    ? {}
    : {
        name: "atproto-vault (development)",
        key: dev.manifestKey,
        host_permissions: ["http://localhost/*"],
      };
const previewManifest = preview
  ? { name: "atproto-vault (preview)", key: PREVIEW_MANIFEST_KEY }
  : {};
await writeFile(
  `${outdir}/manifest.json`,
  `${JSON.stringify({ ...manifest, ...devManifest, ...previewManifest }, undefined, 2)}\n`,
);
