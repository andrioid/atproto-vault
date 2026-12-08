// Bundles the extension into dist/, which loads unpacked in Chromium and
// Firefox. Run with `mise run ext:build`.
import { cp, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("..", import.meta.url));
const outdir = `${root}dist`;

await rm(outdir, { recursive: true, force: true });
await build({
  absWorkingDir: root,
  entryPoints: ["src/background.ts", "src/popup.ts"],
  outdir,
  bundle: true,
  format: "esm",
  target: ["chrome120", "firefox128"],
  sourcemap: true,
  logLevel: "warning",
});
await cp(`${root}static`, outdir, { recursive: true });
