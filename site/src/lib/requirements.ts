import { parse } from "yaml";

type Lines = Readonly<Record<string, string>>;

export interface Requirements {
  readonly goals: readonly string[];
  readonly non_goals: readonly string[];
  readonly roles: Readonly<Record<string, string>>;
  readonly functional: Readonly<Record<string, Readonly<Record<string, Lines>>>>;
  readonly non_functional: Readonly<Record<string, Lines>>;
  readonly deferred: Readonly<Record<string, Lines>>;
  readonly docs: Readonly<Record<string, string>>;
}

/** Parses the text of requirements.yaml. */
export function parseRequirements(text: string): Requirements {
  const raw: unknown = parse(text);
  const doc = (raw ?? {}) as Partial<Requirements>;
  return {
    goals: doc.goals ?? [],
    non_goals: doc.non_goals ?? [],
    roles: doc.roles ?? {},
    functional: doc.functional ?? {},
    non_functional: doc.non_functional ?? {},
    deferred: doc.deferred ?? {},
    docs: doc.docs ?? {},
  };
}

/** Strips the "[deferred] " prefix used on deferred IDs. */
export function bareId(key: string): string {
  return key.replace(/^\[deferred\]\s*/u, "");
}

/** HTML anchor for a requirement ID, e.g. XYZ-01 -> xyz-01. */
export function requirementAnchor(id: string): string {
  return bareId(id).toLowerCase();
}

/** Every requirement ID in the file, deferred included. */
export function allRequirementIds(req: Requirements): Set<string> {
  const ids = new Set<string>();
  for (const roles of Object.values(req.functional)) {
    for (const lines of Object.values(roles)) {
      for (const id of Object.keys(lines)) ids.add(bareId(id));
    }
  }
  for (const group of [req.non_functional, req.deferred]) {
    for (const lines of Object.values(group)) {
      for (const id of Object.keys(lines)) ids.add(bareId(id));
    }
  }
  return ids;
}

/** Splits "capability; so that value." into its two clauses. */
export function splitLine(line: string): { capability: string; value: string } {
  const [capability = line, value = ""] = line.split(/; so that /u, 2);
  return { capability, value: value.replace(/\.$/u, "") };
}

const ACRONYMS: Record<string, string> = { cli: "CLI", ux: "UX" };

export function humanize(key: string): string {
  const acronym = ACRONYMS[key];
  if (acronym !== undefined) return acronym;
  const words = key.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
