import type { Link, PhrasingContent, Root, Text } from "mdast";
import { CONTINUE, SKIP, visit } from "unist-util-visit";

import { readFileSync } from "node:fs";

import { requirementsFile, sitePath } from "./paths.ts";
import { allRequirementIds, parseRequirements, requirementAnchor } from "./requirements.ts";

const ID_PATTERN = /\b[A-Z]{2,4}-\d{2}\b/gu;

/** Links every known requirement ID in prose to the requirements page. */
export function remarkRequirementLinks() {
  const ids = allRequirementIds(parseRequirements(readFileSync(requirementsFile, "utf8")));
  return (tree: Root): void => {
    visit(tree, "text", (node: Text, index, parent) => {
      if (parent === undefined || index === undefined || parent.type === "link") return CONTINUE;
      const parts: PhrasingContent[] = [];
      let last = 0;
      for (const match of node.value.matchAll(ID_PATTERN)) {
        const id = match[0];
        if (!ids.has(id)) continue;
        if (match.index > last) {
          parts.push({ type: "text", value: node.value.slice(last, match.index) });
        }
        const link: Link = {
          type: "link",
          url: sitePath(`requirements/#${requirementAnchor(id)}`),
          children: [{ type: "text", value: id }],
        };
        parts.push(link);
        last = match.index + id.length;
      }
      if (parts.length === 0) return CONTINUE;
      if (last < node.value.length) parts.push({ type: "text", value: node.value.slice(last) });
      parent.children.splice(index, 1, ...parts);
      return [SKIP, index + parts.length];
    });
  };
}
