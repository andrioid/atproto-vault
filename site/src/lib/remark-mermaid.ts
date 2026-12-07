import type { Html, Root } from "mdast";
import { render } from "pele";
import { visit } from "unist-util-visit";

/**
 * Renders ```mermaid code blocks to inline SVG at build time with Pele, so the
 * site ships no diagram JavaScript. An invalid diagram fails the build.
 * Colours come from CSS variables (see styles/diagrams.css), so diagrams follow
 * the light/dark theme without re-rendering.
 */
export function remarkMermaid() {
  let count = 0;
  return (tree: Root): void => {
    visit(tree, "code", (node, index, parent) => {
      if (node.lang !== "mermaid" || parent === undefined || index === undefined) return;
      count += 1;
      const { svg } = render(node.value, { idPrefix: `diagram-${String(count)}-` });
      const html: Html = {
        type: "html",
        value: `<figure class="diagram not-content">${svg}</figure>`,
      };
      parent.children[index] = html;
    });
  };
}
