// Editing while the PDS is unreachable, then syncing (SYN-01), for the
// end-to-end test.
import type { Browser, CDPSession, Page } from "puppeteer-core";
import { log, waitForText } from "./helpers.ts";

/** Cuts or restores the key holder's network; the PDS traffic goes from there. */
const setOffline = (session: CDPSession, offline: boolean): Promise<unknown> =>
  session.send("Network.emulateNetworkConditions", {
    offline,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });

/**
 * With the login's editor open in `popup`: goes offline, saves a change,
 * checks it waits to upload, then comes back online and checks it synced.
 */
export const editOffline = async (
  browser: Browser,
  extensionId: string,
  popup: Page,
): Promise<void> => {
  const keyHolder = await browser.waitForTarget(
    (t) => t.url() === `chrome-extension://${extensionId}/offscreen.html`,
  );
  const session = await keyHolder.createCDPSession();
  await session.send("Network.enable");
  await setOffline(session, true);
  await popup.type("textarea[name=notes]", "edited offline");
  await popup.click("button[type=submit]");
  await waitForText(popup, "Offline: 1 change waiting to upload.");
  log("edit saved offline");

  await setOffline(session, false);
  await popup.reload();
  await waitForText(popup, "Synced with your PDS.");
  await popup.click("button.login");
  await popup.waitForSelector("form.editor");
  const notes = await popup.$eval("textarea[name=notes]", (input) => input.value);
  if (notes !== "edited offline") {
    throw new Error(`Offline edit lost: "${notes}"`);
  }
  await popup.click("button::-p-text(Cancel)");
  log("offline edit synced");
};
