import starlight from "@astrojs/starlight";
import { unified } from "@astrojs/markdown-remark";
import { defineConfig } from "astro/config";
import { readdirSync, readFileSync } from "node:fs";

import { remarkMermaid } from "./src/lib/remark-mermaid.ts";
import { remarkRequirementLinks } from "./src/lib/remark-requirement-links.ts";

const rfcsDir = new URL("../rfcs/", import.meta.url);

/** One sidebar link per RFC, labelled from its first heading ("RFC 001: …" -> "001: …"). */
const rfcSidebarItems = readdirSync(rfcsDir)
  .filter((file) => /^\d{3}-.+\.md$/u.test(file))
  .toSorted()
  .map((file) => {
    const heading = /^#\s+(.+)$/mu.exec(readFileSync(new URL(file, rfcsDir), "utf8"))?.[1] ?? file;
    return { label: heading.replace(/^RFC\s+/u, ""), link: `/rfcs/${file.replace(/\.md$/u, "")}/` };
  });

export default defineConfig({
  site: "https://vault.scrolls.org",
  markdown: {
    processor: unified({ remarkPlugins: [remarkMermaid, remarkRequirementLinks] }),
  },
  integrations: [
    starlight({
      title: "atproto-vault",
      description: "Requirements and RFCs for the atproto-vault protocol.",
      customCss: ["./src/styles/diagrams.css"],
      sidebar: [
        { label: "Overview", link: "/" },
        { label: "Requirements", link: "/requirements/" },
        { label: "Demo", link: "/demo/" },
        { label: "RFCs", items: rfcSidebarItems },
      ],
    }),
  ],
});
