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

/**
 * The preview build, for sideloading before the Chrome Web Store listing
 * exists (RFC 008). Its manifest carries this public key, which fixes the
 * extension ID, so its OAuth redirect URI is known in advance. The private
 * key was discarded: loading unpacked doesn't need it.
 */
export const PREVIEW_MANIFEST_KEY =
  "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA3DQ+JRli3x8PmEUthLhpfMo9uyDziUzq5ESBO/ZEgrvE+VyQKQRFp6qM9NtPKFTKHN4I5A8E5P9DQ0Zy4MCWkgR6lU/8q/dqao49deRmHGHTa95jTceJpzAtniyToS65RdAYw4Y4Yt1Zp2U29kQKb8kF2QhWwnxjHbX7Z0OXnapVL88MjNGLrOTaUDGjEKWoc7HYNARRJQs8Js0QjJrVGE5Z3WAAjhECr4EMfN/u6sXkrBdoGPt0yD/8WEMrD6zFv9mROff0d2Rpx6WaPog9+6hEWpK9XEwdnPEnMnGvzGpNQBMnC9LiVcbdswClgwlBvaHzx/k2IcUHJ2VwNQf7BwIDAQAB";
export const PREVIEW_EXTENSION_ID = "clmgodbaijimggkjanamkpikbfafbkal";
