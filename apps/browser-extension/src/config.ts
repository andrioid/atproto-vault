/**
 * Build-time configuration, injected by `scripts/build.ts`: the production
 * settings (`scripts/production.ts`), or development settings from
 * `dev.config.json` (written by `mise run dev:setup`).
 */
import type { HandleResolution } from "@atproto-vault/atproto";

export interface VaultConfig {
  /** URL of the OAuth client metadata document. */
  readonly clientId: string;
  readonly plcUrl: string;
  readonly handles: HandleResolution;
  /** DEVELOPMENT ONLY: accept the local PDS's http: authorization server. */
  readonly allowHttpForDevelopment: boolean;
}

declare const VAULT_CONFIG: VaultConfig;

export const config: VaultConfig = VAULT_CONFIG;
