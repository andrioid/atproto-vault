import type { VaultConfig } from "../src/config.ts";

/** Where the site serves the production OAuth client metadata (RFC 008). */
export const PRODUCTION_CLIENT_ID = "https://vault.scrolls.org/oauth-client-metadata.json";

/**
 * Production settings: the public PLC directory, and handles looked up by
 * the extension itself (DNS over HTTPS via Cloudflare, and HTTPS
 * well-known), so no ATProto service learns who signs in (RFC 008).
 */
export const PRODUCTION_CONFIG: VaultConfig = {
  clientId: PRODUCTION_CLIENT_ID,
  plcUrl: "https://plc.directory",
  handles: { method: "dns-and-https", dohUrl: "https://cloudflare-dns.com/dns-query" },
  allowHttpForDevelopment: false,
};
