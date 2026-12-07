import { fileURLToPath } from "node:url";

/** Repository root, two levels up from site/src/lib. */
export const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
export const rfcsDir = `${repoRoot}rfcs/`;
export const requirementsFile = `${repoRoot}requirements.yaml`;

/** Joins a site-relative path onto the configured base URL. */
export function sitePath(path: string): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/u, "");
  return `${base}/${path.replace(/^\//u, "")}`;
}
