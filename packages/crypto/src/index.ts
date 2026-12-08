/**
 * Cryptographic suites for `@atproto-vault/core` (RFC 002). Apps inject the
 * suites they support; the core picks one by the suite ID stored with each
 * object (CNF-03).
 *
 * Every suite here is experimental until cryptographers have reviewed it
 * (SEC-09).
 */
export { experimental0, SUITE_ID as EXPERIMENTAL_0 } from "./experimental-0.ts";
