// Deleting a login (ITM-04), for the end-to-end test.
import type { Page } from "puppeteer-core";
import { log, waitForText } from "./helpers.ts";

interface PdsLogin {
  readonly pds: string;
  readonly identifier: string;
  readonly password: string;
}

const xrpc = async (
  pds: string,
  method: string,
  params: Readonly<Record<string, string>>,
  token: string,
): Promise<Record<string, unknown>> => {
  const response = await fetch(`${pds}/xrpc/${method}?${new URLSearchParams(params).toString()}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const body: unknown = await response.json();
  if (!response.ok || typeof body !== "object" || body === null) {
    throw new Error(`${method} failed: ${JSON.stringify(body)}`);
  }
  return { ...body };
};

/** How many revision records the account's vault Spaces hold, read with the account password. */
const revisionsOnPds = async ({ pds, identifier, password }: PdsLogin): Promise<number> => {
  const response = await fetch(`${pds}/xrpc/com.atproto.server.createSession`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ identifier, password }),
  });
  const session: unknown = await response.json();
  if (typeof session !== "object" || session === null || !("accessJwt" in session)) {
    throw new Error("createSession failed");
  }
  const token = String(session.accessJwt);
  const did = "did" in session ? String(session.did) : "";
  const { spaces } = await xrpc(
    pds,
    "com.atproto.space.listSpaces",
    { spaceType: "org.scrolls.vault.vault", spaceDid: did },
    token,
  );
  const counts = await Promise.all(
    (Array.isArray(spaces) ? spaces : []).map(async (view: unknown) => {
      const space = typeof view === "object" && view !== null && "space" in view ? view.space : "";
      const { records } = await xrpc(
        pds,
        "com.atproto.space.listRecords",
        { space: String(space), repo: did, collection: "org.scrolls.vault.revision" },
        token,
      );
      return Array.isArray(records) ? records.length : 0;
    }),
  );
  return counts.reduce((sum, count) => sum + count, 0);
};

/**
 * 8. Delete the login from the popup, confirming first (ITM-04). The PDS then
 *    holds only the signed deletion: the OAuth session may delete records.
 */
export const deleteLogin = async (popup: Page, account: PdsLogin): Promise<void> => {
  await popup.reload();
  await waitForText(popup, "Synced with your PDS.");
  const before = await revisionsOnPds(account);
  await popup.click("button.login");
  await popup.waitForSelector("form.editor");
  await popup.click("button::-p-text(Delete)");
  await popup.click("button::-p-text(Delete login)");
  await waitForText(popup, "No logins yet.");
  await popup.reload();
  await waitForText(popup, "Synced with your PDS.");
  await waitForText(popup, "No logins yet.");
  const after = await revisionsOnPds(account);
  if (before < 2 || after !== 1) {
    throw new Error(`Expected only the deletion on the PDS: ${before} revisions, then ${after}`);
  }
  log(`login deleted: ${before} revisions on the PDS, then ${after}`);
};
