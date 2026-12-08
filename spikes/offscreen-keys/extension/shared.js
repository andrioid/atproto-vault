// Message types shared by extension pages (SW, offscreen, popup).
// Content scripts cannot import modules, so content.js repeats the two it needs.
export const MSG = {
  // popup -> SW
  UNLOCK: 'unlock',
  LOCK: 'lock',
  STATUS: 'status',
  // content -> SW
  SUGGEST: 'suggest',
  FILL: 'fill',
  // SW -> offscreen (target: 'offscreen')
  OFF_UNLOCK: 'offscreen:unlock',
  OFF_SUGGEST: 'offscreen:suggest',
  OFF_FILL: 'offscreen:fill',
  OFF_PROBE: 'offscreen:probe',
};

// Spike-only registrable-domain approximation: last two labels.
// The real client needs the Public Suffix List (RFC 008 open question).
export function registrableDomain(hostname) {
  const labels = hostname.split('.');
  return labels.slice(-2).join('.');
}

// Rank a saved origin against the page origin. Returns 'exact', 'site', or null.
export function matchOrigin(savedOrigin, pageOrigin) {
  const s = new URL(savedOrigin);
  const p = new URL(pageOrigin);
  if (s.origin === p.origin) return 'exact';
  // Spike choice: scheme and port must match for a 'site' match (open question in RFC 008).
  if (s.protocol !== p.protocol || s.port !== p.port) return null;
  if (registrableDomain(s.hostname) === registrableDomain(p.hostname)) return 'site';
  return null;
}
