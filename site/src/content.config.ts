import { docsSchema } from "@astrojs/starlight/schema";
import { defineCollection } from "astro:content";

import { rfcsLoader } from "./lib/rfcs-loader.ts";

export const collections = {
  docs: defineCollection({ loader: rfcsLoader(), schema: docsSchema() }),
};
