// Which logins are offered for a page (RFC 008, BEX-01).
import { describe, expect, test } from "vitest";
import type { LoginEntry } from "@atproto-vault/core";
import { matchKind, suggestionsFor } from "../src/fill/match.ts";

describe("BEX-01: matching a saved URL to a page", () => {
  test.each([
    ["https://example.com/login", "https://example.com/account", "exact"],
    ["example.com", "https://example.com/", "exact"],
    ["https://EXAMPLE.com", "https://example.com/", "exact"],
    ["https://example.com", "https://login.example.com/", "site"],
    ["https://login.example.com", "https://example.com/", "site"],
    ["https://a.example.co.uk", "https://b.example.co.uk/", "site"],
    ["http://localhost:8080/", "http://localhost:8080/login", "exact"],
  ] as const)("%s is offered on %s as %s", (saved, page, kind) => {
    expect(matchKind(saved, page)).toBe(kind);
  });

  test.each([
    ["https://example.com", "http://example.com/", "an https login on http"],
    ["http://example.com", "https://example.com/", "an http login on https"],
    ["https://example.com:8443", "https://example.com/", "another port"],
    ["https://example.com", "https://example.com.evil.test/", "a look-alike suffix"],
    ["https://example.com", "https://examp1e.com/", "a look-alike domain"],
    ["https://alice.github.io", "https://bob.github.io/", "another private-suffix site"],
    ["https://example.co.uk", "https://other.co.uk/", "another site under a public suffix"],
    ["http://localhost:8080", "http://other.localhost:8080/", "a single-label host's subdomain"],
    ["https://10.0.0.1", "https://10.0.0.2/", "another IP address"],
    ["https://example.com", "file:///etc/passwd", "a file URL"],
    ["https://example.com", "chrome-extension://abc/popup.html", "an extension page"],
    ["not a url at all", "https://example.com/", "an unparseable URL"],
  ] as const)("%s is not offered on %s (%s)", (saved, page, _reason) => {
    expect(matchKind(saved, page)).toBeUndefined();
  });
});

const entry = (secret: string, title: string, urls: readonly string[]): LoginEntry => ({
  secret,
  revision: `r-${secret}`,
  updatedAt: "2026-01-01T00:00:00Z",
  login: { title, username: `${title}-user`, password: "never offered", urls, notes: "" },
});

describe("BEX-01: suggestions for a page", () => {
  test("exact matches come first, then site matches, each by title; no passwords", () => {
    const entries = [
      entry("1", "Zeta exact", ["https://example.com"]),
      entry("2", "Alpha site", ["https://www.example.com"]),
      entry("3", "Other site", ["https://example.org"]),
      entry("4", "Beta exact", ["https://www.example.com", "https://example.com/login"]),
    ];
    const suggestions = suggestionsFor(entries, "https://example.com/login");
    expect(suggestions).toEqual([
      { secret: "4", title: "Beta exact", username: "Beta exact-user", match: "exact" },
      { secret: "1", title: "Zeta exact", username: "Zeta exact-user", match: "exact" },
      { secret: "2", title: "Alpha site", username: "Alpha site-user", match: "site" },
    ]);
    expect(JSON.stringify(suggestions)).not.toContain("never offered");
  });
});
