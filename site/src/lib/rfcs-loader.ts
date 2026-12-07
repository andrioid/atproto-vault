import { readdirSync, readFileSync } from "node:fs";

import type { Loader } from "astro/loaders";

import { rfcsDir, sitePath } from "./paths.ts";

/** Files outside the site that RFCs link to, and where those links go. */
const EXTERNAL_LINKS: Record<string, string> = {
  LICENSE: "https://creativecommons.org/licenses/by/4.0/",
};

function rewriteLinks(markdown: string): string {
  return markdown.replaceAll(/\]\(([^)\s]+)\)/gu, (whole, target: string) => {
    if (/^[a-z]+:|^#/u.test(target)) return whole;
    const [path = "", hash] = target.split("#", 2);
    const anchor = hash === undefined ? "" : `#${hash}`;
    let url: string | undefined;
    if (path === "../requirements.yaml") url = sitePath("requirements/");
    else if (path === "README.md") url = sitePath("/");
    else if (/^\d{4}-[\w-]+\.md$/u.test(path))
      url = sitePath(`rfcs/${path.replace(/\.md$/u, "")}/`);
    else url = EXTERNAL_LINKS[path];
    return url === undefined ? whole : `](${url}${anchor})`;
  });
}

/** Splits off the leading "# Title" line, which Starlight renders itself. */
function splitTitle(markdown: string, fallback: string): { title: string; body: string } {
  const match = /^#\s+(.+)\n/u.exec(markdown);
  if (match?.[1] === undefined) return { title: fallback, body: markdown };
  return { title: match[1].trim(), body: markdown.slice(match[0].length) };
}

/**
 * Loads the RFCs straight from the repository's rfcs/ directory, so the site
 * never holds a second copy. rfcs/README.md becomes the home page.
 */
export function rfcsLoader(): Loader {
  return {
    name: "rfcs-loader",
    load: async (context) => {
      const files = readdirSync(rfcsDir).filter((f) => f.endsWith(".md"));
      const entries = await Promise.all(
        files.map(async (file) => {
          const source = readFileSync(`${rfcsDir}${file}`, "utf8");
          const id = file === "README.md" ? "index" : `rfcs/${file.replace(/\.md$/u, "")}`;
          const { title, body } = splitTitle(source, file);
          const linked = rewriteLinks(body);
          return {
            id,
            data: await context.parseData({ id, data: { title } }),
            body: linked,
            filePath: `../rfcs/${file}`,
            digest: context.generateDigest(source),
            rendered: await context.renderMarkdown(linked),
          };
        }),
      );
      context.store.clear();
      for (const entry of entries) context.store.set(entry);
      context.watcher?.add(rfcsDir);
    },
  };
}
