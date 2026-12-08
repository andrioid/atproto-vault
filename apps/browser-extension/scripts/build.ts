// Bundles the extension into dist/, which loads unpacked in Chromium. Run with
// `mise run ext:build`.
//
// If dev.config.json exists (from `mise run dev:setup`), this is a development
// build for the local PDS: it pins the extension ID with a manifest key,
// allows the local http: PDS, and grants host access to localhost. Otherwise
// the build is unconfigured, since the production client metadata isn't
// hosted yet.
import { existsSync } from "node:fs";
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { VaultConfig } from "../src/config.ts";

interface DevConfig {
  readonly manifestKey: string;
  readonly clientId: string;
  readonly pdsUrl: string;
  readonly plcUrl: string;
}

const root = fileURLToPath(new URL("..", import.meta.url));
const outdir = `${root}dist`;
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

const dev = existsSync(devConfigPath)
  ? parseDevConfig(await readFile(devConfigPath, "utf8"))
  : undefined;

const config: VaultConfig =
  dev === undefined
    ? {
        configured: false,
        clientId: "",
        plcUrl: "",
        handleResolverUrl: "",
        allowHttpForDevelopment: false,
      }
    : {
        configured: true,
        clientId: dev.clientId,
        plcUrl: dev.plcUrl,
        handleResolverUrl: dev.pdsUrl,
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
await writeFile(
  `${outdir}/manifest.json`,
  `${JSON.stringify({ ...manifest, ...devManifest }, undefined, 2)}\n`,
);
