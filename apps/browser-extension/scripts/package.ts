// Zips the production build (dist-production/, from `node scripts/build.ts
// --production`) for upload to the Chrome Web Store, or with --preview the
// preview build (dist-preview/) for testers to load unpacked. Source maps stay
// out. Run with `mise run ext:package` or `mise run ext:preview`.
import { readFile, readdir, stat, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { zipSync } from "fflate";

const root = fileURLToPath(new URL("..", import.meta.url));
const preview = process.argv.includes("--preview");
const source = `${root}${preview ? "dist-preview" : "dist-production"}`;
const manifest: unknown = JSON.parse(await readFile(`${root}static/manifest.json`, "utf8"));
if (typeof manifest !== "object" || manifest === null || !("version" in manifest)) {
  throw new Error("static/manifest.json has no version");
}
const version = String(manifest.version);

const names = await readdir(source, { recursive: true });
const contents = await Promise.all(
  names.map(async (name) => {
    const path = `${source}/${name}`;
    return (await stat(path)).isFile() && !name.endsWith(".map")
      ? ([[name, await readFile(path)]] as const)
      : [];
  }),
);
const files: Record<string, Uint8Array> = Object.fromEntries(contents.flat());
const target = `${root}atproto-vault-${preview ? "preview-" : ""}${version}.zip`;
await writeFile(target, zipSync(files, { level: 9 }));
process.stdout.write(`Wrote ${target} (${Object.keys(files).length} files)\n`);
