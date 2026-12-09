/**
 * The headless client core (RFC 001 §6, ARC-02).
 *
 * Holds all protocol logic. It must not import DOM, browser-extension or Node
 * APIs: this package compiles with `lib: ["ES2023"]` and no ambient types, so
 * such imports fail the type check. Platform capabilities arrive through
 * adapters (RFC 001 §3.1).
 */

/** Where a piece of client state may be stored (RFC 008). */
export type StorageLocation = "memory" | "session" | "disk";

export * from "./account.ts";
export * from "./crypto.ts";
export * from "./errors/account-exists-error.ts";
export * from "./errors/integrity-error.ts";
export * from "./errors/record-exists-error.ts";
export * from "./errors/unlock-error.ts";
export * from "./errors/unsupported-suite-error.ts";
export * from "./key-store-cache.ts";
export * from "./login.ts";
export * from "./memory-vault-repository.ts";
export * from "./secret-key.ts";
export * from "./vault.ts";
export * from "./vault-cache.ts";
