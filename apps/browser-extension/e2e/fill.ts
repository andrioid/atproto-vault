// Filling a login into a page (BEX-01), for the end-to-end test.
import { createServer } from "node:http";
import { type Browser, TargetType } from "puppeteer-core";
import { log, waitForText } from "./helpers.ts";

const LOGIN_PAGE = `<!doctype html>
<title>Sign in</title>
<form>
  <input type="search" name="q">
  <input name="user" autocomplete="username">
  <input name="pass" type="password">
  <button>Sign in</button>
</form>`;

/**
 * Serves a login page on localhost. The development build has host access to
 * localhost, which stands in for the activeTab grant: headless Chrome can't
 * click the toolbar icon.
 */
export const serveLoginPage = async (): Promise<{ url: string; close: () => void }> => {
  const server = createServer((_request, response) => {
    response.setHeader("content-type", "text/html");
    response.end(LOGIN_PAGE);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (typeof address !== "object" || address === null) {
    throw new Error("The login page server has no port");
  }
  const { port } = address;
  return {
    url: `http://localhost:${port}/login`,
    close: () => {
      server.close();
    },
  };
};

/**
 * 7. Fill the login into the page from the popup (BEX-01). The popup opens
 *    in its own window, as the toolbar popup sits outside the page's tab.
 */
export const fillOnPage = async (
  browser: Browser,
  extensionId: string,
  siteUrl: string,
  expected: { readonly username: string; readonly password: string },
): Promise<void> => {
  const site = await browser.newPage();
  await site.goto(siteUrl);
  await site.bringToFront();
  const worker = await (
    await browser.waitForTarget(
      (t) =>
        t.type() === TargetType.SERVICE_WORKER &&
        t.url().startsWith(`chrome-extension://${extensionId}/`),
    )
  ).worker();
  await worker?.evaluate(
    'chrome.windows.create({ url: chrome.runtime.getURL("popup.html"), type: "popup", focused: true })',
  );
  const popup = await (
    await browser.waitForTarget((t) => t.url() === `chrome-extension://${extensionId}/popup.html`)
  ).asPage();
  // A window the extension creates doesn't render under puppeteer until it is
  // reloaded (its first load stalls while puppeteer attaches).
  await popup.reload();
  await waitForText(popup, "For this site");
  // A real key press, so the event is trusted (synthetic clicks never fill).
  // Puppeteer's mouse clicks don't reach this window, and the popup closes
  // itself after filling, so the key press isn't awaited.
  await popup.focus("button.fill");
  void popup.keyboard.press("Enter").catch((error: unknown) => {
    log(`key press: ${String(error)}`);
  });
  await site.waitForFunction(
    (password: string) =>
      document.querySelector<HTMLInputElement>("input[name=pass]")?.value === password,
    { timeout: 15_000, polling: 250 },
    expected.password,
  );
  const filled = await site.evaluate(() => ({
    search: document.querySelector<HTMLInputElement>("input[name=q]")?.value,
    user: document.querySelector<HTMLInputElement>("input[name=user]")?.value,
  }));
  if (filled.user !== expected.username || filled.search !== "") {
    throw new Error(`Filled the wrong fields: ${JSON.stringify(filled)}`);
  }
  log("login filled into the page");
};
