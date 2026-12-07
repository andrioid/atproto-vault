import starlight from "@astrojs/starlight";
import { unified } from "@astrojs/markdown-remark";
import { defineConfig } from "astro/config";

import { remarkMermaid } from "./src/lib/remark-mermaid.ts";
import { remarkRequirementLinks } from "./src/lib/remark-requirement-links.ts";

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
        { label: "RFCs", items: [{ autogenerate: { directory: "rfcs" } }] },
      ],
    }),
  ],
});
