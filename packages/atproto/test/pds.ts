// Test helpers for the local development PDS (`mise run dev:up`). Accounts use
// password sessions, which are for tests only: the clients sign in with OAuth.
import type { PdsSession } from "../src/index.ts";

export const pdsUrl = process.env["ATPROTO_VAULT_PDS_URL"];

/** The PDS base URL; empty when tests are skipped. */
export const pdsService = pdsUrl ?? "";

export const plcUrl = process.env["ATPROTO_VAULT_PLC_URL"] ?? "http://localhost:2582";

interface CreatedAccount {
  readonly did: string;
  readonly accessJwt: string;
}

const isCreatedAccount = (value: unknown): value is CreatedAccount =>
  typeof value === "object" &&
  value !== null &&
  "did" in value &&
  typeof value.did === "string" &&
  "accessJwt" in value &&
  typeof value.accessJwt === "string";

/** Creates a throwaway account on the local PDS and returns its session. */
export const createTestAccount = async (name: string): Promise<PdsSession> => {
  const service = pdsService;
  const suffix = crypto.randomUUID().slice(0, 8);
  const response = await fetch(`${service}/xrpc/com.atproto.server.createAccount`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      handle: `${name}-${suffix}.test`,
      email: `${name}-${suffix}@example.invalid`,
      password: "dev-only-password",
    }),
  });
  const body: unknown = await response.json();
  if (!isCreatedAccount(body)) {
    throw new Error(`createAccount failed: ${JSON.stringify(body)}`);
  }
  const { did, accessJwt } = body;
  return {
    did,
    handle: (pathname, init) => {
      const headers = new Headers(init.headers);
      headers.set("authorization", `Bearer ${accessJwt}`);
      return fetch(`${service}${pathname}`, { ...init, headers });
    },
  };
};

/** Fetches a URL without authentication and returns its body as text. */
export const publicText = async (url: string): Promise<string> => (await fetch(url)).text();
