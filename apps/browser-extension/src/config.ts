/**
 * Build-time configuration, injected by `scripts/build.ts`. Development
 * builds read `dev.config.json` (from `mise run dev:setup`); without it the
 * build is unconfigured, because the production client metadata isn't hosted
 * yet.
 */
export interface VaultConfig {
  readonly configured: boolean;
  /** URL of the OAuth client metadata document. */
  readonly clientId: string;
  readonly plcUrl: string;
  readonly handleResolverUrl: string;
  /** DEVELOPMENT ONLY: accept the local PDS's http: authorization server. */
  readonly allowHttpForDevelopment: boolean;
}

declare const VAULT_CONFIG: VaultConfig;

export const config: VaultConfig = VAULT_CONFIG;
