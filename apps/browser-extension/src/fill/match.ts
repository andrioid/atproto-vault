/**
 * Which saved logins to offer for a page (RFC 008, BEX-01).
 *
 * Scheme and port must match exactly. A login saved for the page's exact
 * host is an exact match; one saved for another host on the same registrable
 * domain (a subdomain or the parent domain) is a site match, offered after
 * exact matches. Registrable domains come from the Public Suffix List bundled
 * in a pinned tldts, private section included, so `alice.github.io` and
 * `bob.github.io` are different sites. IP addresses and single-label hosts
 * such as `localhost` match only exactly.
 */
import { getDomain } from "tldts";
import type { LoginEntry } from "@atproto-vault/core";
import type { MatchKind, Suggestion } from "../ui/vault-client.ts";

const FILLABLE_SCHEMES = new Set(["https:", "http:"]);

/** Parses a URL a user saved, reading a bare host as https. */
const parseSaved = (saved: string): URL | undefined => {
  const trimmed = saved.trim();
  return URL.parse(trimmed.includes("://") ? trimmed : `https://${trimmed}`) ?? undefined;
};

const registrableDomain = (host: string): string | undefined =>
  getDomain(host, { allowPrivateDomains: true }) ?? undefined;

/** How `saved` matches `page`, or undefined if it must not be offered there. */
export const matchKind = (saved: string, page: string): MatchKind | undefined => {
  const savedUrl = parseSaved(saved);
  const pageUrl = URL.parse(page);
  if (
    savedUrl === undefined ||
    pageUrl === null ||
    !FILLABLE_SCHEMES.has(pageUrl.protocol) ||
    savedUrl.protocol !== pageUrl.protocol ||
    savedUrl.port !== pageUrl.port
  ) {
    return undefined;
  }
  if (savedUrl.hostname === pageUrl.hostname) {
    return "exact";
  }
  const site = registrableDomain(pageUrl.hostname);
  return site !== undefined && site === registrableDomain(savedUrl.hostname) ? "site" : undefined;
};

/** The best match among a login's saved URLs. */
const bestMatch = (urls: readonly string[], page: string): MatchKind | undefined => {
  const kinds = new Set(urls.map((url) => matchKind(url, page)));
  if (kinds.has("exact")) {
    return "exact";
  }
  return kinds.has("site") ? "site" : undefined;
};

/** The logins to offer for `page`: exact matches first, then by title. */
export const suggestionsFor = (entries: readonly LoginEntry[], page: string): Suggestion[] =>
  entries
    .flatMap((entry): Suggestion[] => {
      const match = bestMatch(entry.login.urls, page);
      return match === undefined
        ? []
        : [
            {
              secret: entry.secret,
              title: entry.login.title,
              username: entry.login.username,
              match,
            },
          ];
    })
    .toSorted((a, b) =>
      a.match === b.match ? a.title.localeCompare(b.title) : a.match === "exact" ? -1 : 1,
    );
