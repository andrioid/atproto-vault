// End-to-end check in Chrome against the local PDS:
//   mise run dev:up && mise run test:e2e
// Signs in with OAuth, creates a vault, adds and edits a login, locks,
// unlocks with the stored secret key, fills the login into a page, and
// deletes it (UNL-01, BEX-03, SEC-07, VLT-01, ITM-01, BEX-01, SYN-01, ITM-04).
import { fileURLToPath } from "node:url";
import { type Browser, type Page, launch } from "puppeteer-core";
import { deleteLogin } from "./delete.ts";
import { fillOnPage, serveLoginPage } from "./fill.ts";
import { log, sleep, textOf, waitForText } from "./helpers.ts";
import { editOffline } from "./offline.ts";

const PDS = process.env["ATPROTO_VAULT_PDS_URL"] ?? "http://localhost:2583";
const CHROME = process.env["CHROME"] ?? "/usr/bin/google-chrome";
const extensionDir = fileURLToPath(new URL("../dist", import.meta.url));
const accountPassword = "dev-only-account-password";
const masterPassword = "correct horse battery staple";

const createPdsAccount = async (): Promise<{ handle: string; did: string }> => {
  const suffix = crypto.randomUUID().slice(0, 8);
  const handle = `e2e-${suffix}.test`;
  const response = await fetch(`${PDS}/xrpc/com.atproto.server.createAccount`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ handle, email: `${suffix}@example.invalid`, password: accountPassword }),
  });
  const body: unknown = await response.json();
  if (
    typeof body !== "object" ||
    body === null ||
    !("did" in body) ||
    typeof body.did !== "string"
  ) {
    throw new Error(`createAccount failed: ${JSON.stringify(body)}`);
  }
  return { handle, did: body.did };
};

/**
 * Opens the popup page in a tab. Headless Chrome can't reliably open the
 * toolbar popup; the page and its messaging are the same.
 */
const openPopup = async (browser: Browser, extensionId: string): Promise<Page> => {
  const page = await browser.newPage();
  page.on("console", (message) => {
    log(`popup console: ${message.text()}`);
  });
  page.on("pageerror", (error) => {
    log(`popup error: ${error instanceof Error ? error.message : String(error)}`);
  });
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await page.waitForSelector("#app > *").catch(async (error: unknown) => {
    log(`popup text: ${await textOf(page)}`);
    throw error;
  });
  return page;
};

/**
 * Calls `attempt` until it returns a value, at most `tries` times, waiting
 * `delayMs` between calls. Returns undefined if every attempt does.
 */
const poll = async <T>(
  tries: number,
  delayMs: number,
  attempt: () => Promise<T | undefined>,
): Promise<T | undefined> => {
  const result = await attempt();
  if (result !== undefined || tries <= 1) {
    return result;
  }
  await sleep(delayMs);
  return poll(tries - 1, delayMs, attempt);
};

const submit = async (page: Page, values: Readonly<Record<string, string>>): Promise<void> => {
  // Type one field at a time: typing focuses the field.
  await Object.entries(values).reduce(
    async (typed: Promise<void>, [name, value]: readonly [string, string]) => {
      await typed;
      await page.type(`input[name=${name}]`, value);
    },
    Promise.resolve(),
  );
  await page.click("button[type=submit]");
};

const approveOnPds = async (browser: Browser): Promise<void> => {
  const target = await browser.waitForTarget((t) => t.url().startsWith(`${PDS}/oauth/authorize`), {
    timeout: 20_000,
  });
  const page = await target.asPage();
  await page.waitForSelector("input[type=password]", { timeout: 15_000 });
  await page.type("input[type=password]", accountPassword);
  await page.keyboard.press("Enter");
  const clicked = await poll(40, 250, async () => {
    const found = await page.evaluate(() => {
      for (const button of document.querySelectorAll("button")) {
        if (/^(Accept|Authorize|Allow)/iu.test(button.textContent?.trim() ?? "")) {
          button.click();
          return true;
        }
      }
      return false;
    });
    return found ? true : undefined;
  });
  if (clicked === undefined) {
    throw new Error("No consent button on the PDS");
  }
};

/** Reopens the popup until it shows `text` (the popup closes during sign-in). */
const reopenUntil = async (browser: Browser, extensionId: string, text: string): Promise<Page> => {
  const shown = await poll(60, 500, async () => {
    const page = await openPopup(browser, extensionId);
    const shows = (await textOf(page)).includes(text);
    if (!shows) {
      await page.close();
    }
    return shows ? page : undefined;
  });
  if (shown === undefined) {
    throw new Error(`Popup never showed "${text}"`);
  }
  return shown;
};

/** 1. Sign in. The popup closes when the auth window opens, as in real use. */
const signIn = async (browser: Browser, extensionId: string, handle: string): Promise<void> => {
  const popup = await openPopup(browser, extensionId);
  await submit(popup, { handle });
  await approveOnPds(browser);
};

/** 2. Create the vault and read the secret key once. */
const createVault = async (browser: Browser, extensionId: string): Promise<Page> => {
  const popup = await reopenUntil(browser, extensionId, "Create vault");
  await submit(popup, { password: masterPassword, confirm: masterPassword });
  await waitForText(popup, "Your secret key");
  const secretKey = await popup.evaluate(() => document.querySelector("code")?.textContent ?? "");
  log(`secret key shown (${secretKey.length} characters)`);
  await popup.click("button");
  await waitForText(popup, "Unlocked");
  await waitForText(popup, "Synced with your PDS");
  await waitForText(popup, "No logins yet.");
  return popup;
};

const login = { title: "Example login", username: "alice", password: "s3cret-e2e" };

/** 3. Add a login to the vault that came with the account (VLT-01, ITM-01). */
const addLogin = async (popup: Page, siteUrl: string): Promise<void> => {
  await popup.click("button::-p-text(Add login)");
  await popup.waitForSelector("form.editor");
  await popup.type("input[name=title]", login.title);
  await popup.type("input[name=username]", login.username);
  await popup.type("input[name=password]", login.password);
  await popup.type("textarea[name=urls]", siteUrl);
  await popup.click("button[type=submit]");
  await waitForText(popup, login.title);
  log("login added");
};

/** 5. Edit the login; the list shows one entry with the new password (ITM-01). */
const editLogin = async (popup: Page): Promise<void> => {
  await waitForText(popup, login.title);
  await popup.click("button.login");
  await popup.waitForSelector("form.editor");
  const shown = await popup.$eval("input[name=password]", (input) => input.value);
  if (shown !== login.password) {
    throw new Error("The saved password didn't come back after unlocking");
  }
  await popup.$eval("input[name=password]", (input) => {
    input.value = "";
  });
  await popup.type("input[name=password]", "edited-password");
  await popup.click("button[type=submit]");
  await waitForText(popup, login.title);
  const count = (await popup.$$("button.login")).length;
  await popup.click("button.login");
  await popup.waitForSelector("form.editor");
  const edited = await popup.$eval("input[name=password]", (input) => input.value);
  if (count !== 1 || edited !== "edited-password") {
    throw new Error(`Expected one edited login, got ${count} with "${edited}"`);
  }
  log("login edited");
};

/**
 * 4. Lock, then unlock with only the password: the secret key is stored on
 *    this device. A wrong password fails first.
 */
const lockAndUnlock = async (popup: Page): Promise<void> => {
  await popup.click("button::-p-text(Lock)");
  await popup.waitForSelector("input[name=password]");
  const fields = await popup.evaluate(() => {
    const names: string[] = [];
    for (const input of document.querySelectorAll("input")) {
      names.push(input.name);
    }
    return names.join(",");
  });
  if (fields !== "password") {
    throw new Error(`Expected only a password field, got "${fields}"`);
  }
  await submit(popup, { password: "wrong password" });
  await waitForText(popup, "Unlock failed");
  await popup.evaluate(() => {
    const input = document.querySelector<HTMLInputElement>("input[name=password]");
    if (input !== null) {
      input.value = "";
    }
  });
  await submit(popup, { password: masterPassword });
  await waitForText(popup, "Unlocked");
  await waitForText(popup, "Synced with your PDS");
  log(`final popup: ${await popup.evaluate(() => document.body.innerText)}`);
};

/** 6. On disk, the OAuth session is ciphertext only (RFC 008). */
const checkSessionSealed = async (popup: Page): Promise<void> => {
  const stored = await popup.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open("atproto-vault");
      open.addEventListener("success", () => {
        resolve(open.result);
      });
      open.addEventListener("error", () => {
        reject(open.error ?? new Error("open failed"));
      });
    });
    const values = await new Promise<unknown[]>((resolve, reject) => {
      const request = db.transaction("sessions").objectStore("sessions").getAll();
      request.addEventListener("success", () => {
        resolve(request.result);
      });
      request.addEventListener("error", () => {
        reject(request.error ?? new Error("read failed"));
      });
    });
    return values.map((value) =>
      value instanceof Uint8Array ? new TextDecoder().decode(value) : `not bytes: ${typeof value}`,
    );
  });
  if (stored.length === 0 || stored.some((text) => /refresh|access_token|dpop|"d"/iu.test(text))) {
    throw new Error(`OAuth session not sealed on disk: ${stored.length} entries`);
  }
  log(`sealed sessions on disk: ${stored.length}`);
};

const run = async (browser: Browser, handle: string): Promise<void> => {
  const extensionId = await browser.installExtension(extensionDir);
  await signIn(browser, extensionId, handle);
  const popup = await createVault(browser, extensionId);
  const loginPage = await serveLoginPage();
  await addLogin(popup, new URL(loginPage.url).origin);
  await lockAndUnlock(popup);
  await editLogin(popup);
  await editOffline(browser, extensionId, popup);
  await checkSessionSealed(popup);
  await popup.close();
  try {
    await fillOnPage(browser, extensionId, loginPage.url, {
      username: login.username,
      password: "edited-password",
    });
  } finally {
    loginPage.close();
  }
  const again = await openPopup(browser, extensionId);
  await deleteLogin(again, { pds: PDS, identifier: handle, password: accountPassword });
};

const account = await createPdsAccount();
log(`PDS account ${account.did}`);
const browser = await launch({
  executablePath: CHROME,
  headless: process.env["HEADFUL"] === undefined,
  pipe: true,
  enableExtensions: true,
});
try {
  await run(browser, account.handle);
  log("PASS");
} finally {
  await browser.close();
}
